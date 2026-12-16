'use strict';
// Imágenes de todo el video en un solo paso (Videos largos directos):
//   1. «Copiar prompt»: instrucciones para un asistente externo con un código por parte
//      (P01, P02…) y el nombre exacto que debe tener cada archivo.
//   2. «Examinar»: fotos sueltas, una carpeta comprimida en ZIP o varias a la vez; cada
//      archivo se reparte a su parte por su nombre (P03_01.jpg, 1.2_02.png, carpeta P03/…).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const visual = require('./direct-visual-plan.cjs');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.avif']);
const LIMITS = { entries: 400, file: 60 * 1024 * 1024, total: 1536 * 1024 * 1024 };

const pad = n => String(n).padStart(2, '0');
const codeOf = index => 'P' + pad(index + 1);
const clean = value => String(value || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

/** Nombre visible de cada parte: «SECCIÓN 01 · 1.2 Título» o «Introducción». */
function describePart(section) {
  if (section.intro) return 'Introducción (gancho)';
  const number = pad(section.number);
  if (section.part) return 'SECCIÓN ' + number + ' · ' + section.part.label + ' ' + (section.part.title || section.title);
  return 'SECCIÓN ' + number + ' · ' + section.title;
}

function requirements(project) {
  const Layout = require('../renderer/direct-layout.js');
  return project.sections.map((s, i) => {
    const recorded = Number(s.take?.duration) > 0;
    const duration = recorded ? Layout.keptDuration(s.cuts || [], s.take.duration) : 0;
    const slots = recorded ? visual.slots(s) : [];
    const count = slots.filter(x=>x.kind==='image').length;
    const assigned = new Map();
    for (const id of s.imageIds || []) { const img=(project.images||[]).find(x=>x.id===id); const m=img&&matchFile(img.name||'',project.sections); if(img&&img.kind!=='video'&&m?.index===i&&m.order>0&&m.order<=count)assigned.set(m.order,id); }
    // Una foto ya encontrada y colocada por la búsqueda inteligente también cubre el intervalo.
    if(recorded){
      const kept=Layout.kept(s.cuts||[],s.take.duration);
      const used=new Set(assigned.values());
      for(const slot of slots.filter(x=>x.kind==='image'&&!assigned.has(x.order))){
        const choices=(s.layouts||[]).filter(l=>l.imageId&&!used.has(l.imageId)&&Layout.usesImage(l.layout))
          .map(l=>{const img=(project.images||[]).find(x=>x.id===l.imageId);
            const overlap=Math.min(slot.to,Layout.mapTime(kept,l.end))-Math.max(slot.from,Layout.mapTime(kept,l.start));
            return {img,overlap};})
          .filter(x=>x.img&&x.img.kind!=='video'&&x.img.source?.provider!=='tarjeta'&&!x.img.source?.stat&&!x.img.source?.graphic&&x.overlap>=(slot.to-slot.from)*0.5)
          .sort((a,b)=>b.overlap-a.overlap);
        if(choices.length){assigned.set(slot.order,choices[0].img.id);used.add(choices[0].img.id);}
      }
    }
    const have = assigned.size;
    return { sectionId: s.id, code: codeOf(i), name: describePart(s), recorded, duration, count, have, missing: Math.max(0, count - have), slots, assigned };
  });
}

// Un recurso distinto por intervalo, en orden del nombre; se respeta el tiempo final sin cortes.
function packLayouts(project, section) {
  const Layout = require('../renderer/direct-layout.js');
  const ranges = Layout.kept(section.cuts || [], section.take?.duration || 0);
  const info = requirements(project).find(x => x.sectionId === section.id);
  if (!info?.slots.length) return [];
  const byOrder = new Map([...info.assigned].map(([order,id])=>[order,project.images.find(x=>x.id===id)]));
  return info.slots.map((slot,i) => {
    const image = slot.kind==='image' ? byOrder.get(slot.order) : slot.kind==='graphic' ? project.images.find(x=>x.source?.graphic==='editorial:'+slot.graphic) : null;
    const effect = slot.kind==='graphic'?'aparecer':slot.pace==='rapido'?['aparecer','deslizar'][i%2]:slot.pace==='lento'?['aparecer','brillo'][i%2]:['aparecer','brillo','deslizar'][i%3];
    return { start: visual.toSource(ranges,slot.from), end: visual.toSource(ranges,slot.to), composed:slot.kind==='graphic'&&!!image, layout: image ? (slot.kind==='graphic'?'H2':(image.width&&image.height?Layout.FAMILIES[Layout.familyOf(image.width/image.height)]:['B','C','D'])[i%3]) : 'A', imageId: image?.id || null, source: 'auto', side: i%2 ? 'right' : 'left', effect: image?effect:'aparecer', punch: image?1:slot.kind==='camera'?1.15:i%2?1.2:1, reason: slot.kind==='camera'?'Dirección visual · primer plano':slot.kind==='graphic'?(image?'Gráfico deportivo':'Gráfico pendiente de datos o fotos'):image?'Paquete · imagen '+slot.order:'Falta imagen '+info.code+'_'+pad(slot.order) };
  });
}

/**
 * Lo que se dice en cada intervalo de 5 s del video final (con la voz alineada al guion si hay
 * transcripción, o estimado con el teleprompter/la duración). Así el asistente elige cada foto
 * según lo que de verdad suena en ese intervalo, no adivinando.
 */
function intervalTexts(section, count, duration) {
  if (!count || !section.take) return [];
  const Layout = require('../renderer/direct-layout.js');
  const auto = require('./direct-auto.cjs');
  const text = Layout.stripMarks(section.text || '');
  const tokens = Layout.tokens(section.text || '');
  if (!tokens.length) return [];
  const times = auto.wordTimes(section);
  const ranges = Layout.kept(section.cuts || [], section.take.duration);
  const frames = Math.round(duration * 30), remainder = frames % 150, balance = remainder > 0 && remainder < 15;
  const bounds = Array.from({ length: count + 1 }, (_, i) => (balance ? Math.round(frames * i / count) : Math.min(frames, i * 150)) / 30);
  const out = Array.from({ length: count }, () => []);
  tokens.forEach((t, i) => {
    const at = Layout.mapTime(ranges, times[i] ?? 0);
    let k = bounds.findIndex((b, j) => j < count && at >= b && at < bounds[j + 1]);
    if (k < 0) k = at < 0 ? 0 : count - 1;
    out[k].push(text.slice(t.index, t.index + t.length));
  });
  return out.map((words, i) => ({ from: bounds[i], to: bounds[i + 1], text: words.join(' ') }));
}
const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/**
 * Forma de cada imagen, alternada para que la composición vaya cambiando:
 * de cada 10, 4 horizontales, 3 cuadradas y 3 verticales (tipo TikTok), nunca dos iguales seguidas.
 */
const SHAPES = ['H', 'C', 'V', 'H', 'C', 'H', 'V', 'C', 'H', 'V'];
const SHAPE_TEXT = { H: 'HORIZONTAL 16:9 (1920×1080)', C: 'CUADRADA 1:1 (1080×1080)', V: 'VERTICAL 9:16 tipo TikTok (1080×1920)' };
const shapeAt = n => SHAPES[n % SHAPES.length];

function buildPrompt(project, { sectionId = null } = {}) {
  const plan = requirements(project).filter(x => !sectionId || x.sectionId === sectionId);
  // La alternancia de formas sigue el orden del video entero (también al pedir una sola parte).
  let n = 0;
  const startOf = {};
  for (const x of requirements(project)) { startOf[x.sectionId] = n; n += x.recorded ? x.count : 0; }
  const parts = plan.map(x => {
    const s = project.sections.find(s => s.id === x.sectionId);
    const slots = x.slots;
    const timed = slots.length ? '\nLo que se dice en cada intervalo (una imagen por línea, para ESA frase) y su forma:\n' +
      slots.map(t => t.kind==='graphic' ? '  ['+t.from.toFixed(1)+'–'+t.to.toFixed(1)+' s] GRÁFICO LOCAL: '+t.graphic+(project.images?.some(i=>i.source?.graphic==='editorial:'+t.graphic)?' (ya generado; no solicitar archivo)':' (pendiente: comprueba los datos o aprueba las dos fotos; no inventes recursos)') : t.kind==='camera' ? '  ['+t.from.toFixed(1)+'–'+t.to.toFixed(1)+' s] PRESENTADOR: no buscar imagen. «'+t.text+'»' : '  ' + x.code + '_' + pad(t.order) + '.jpg  [' + t.from.toFixed(1) + '–' + t.to.toFixed(1) + ' s] «' + (t.text || '(pausa)') + '»  → ' + SHAPE_TEXT[shapeAt(startOf[x.sectionId] + t.order-1)] + (t.query?' · Contexto: '+t.query:'') + (x.assigned.has(t.order)?' · YA DISPONIBLE, no solicitar':' · PENDIENTE') + ' · ritmo '+t.pace).join('\n') : '';
    return '[' + x.code + '] ' + x.name + '\n' + (x.recorded ? 'Duración real útil: ' + x.duration.toFixed(2) + ' s. Imágenes EXACTAS: ' + x.count + '. Ya asignadas: ' + x.have + '. Pendientes: '+x.missing+'. Nombres pendientes: ' + x.slots.filter(s=>s.kind==='image'&&!x.assigned.has(s.order)).map(s=>x.code+'_'+pad(s.order)+'.jpg').join(', ') : 'Sin grabación: no generar imágenes todavía.') +
      (timed || '\nNarración: ' + (clean(s.text) || '(sin texto)'));
  });
  const total = plan.reduce((k, x) => k + (x.recorded ? x.count : 0), 0);
  return [
    'Eres mi asistente de imágenes para un video de fútbol de YouTube en horizontal (1920x1080) del canal 11 Récords.',
    'Título del video: «' + clean(project.title) + '».',
    '',
    'El guion está dividido en partes. Cada parte tiene un CÓDIGO entre corchetes (P01, P02…).',
    'Trabaja UNA parte por respuesta, en orden. No cambies los códigos globales.',
    'Sigue los intervalos reales del plan: rápidos en el gancho, normalmente 4–6 s y más largos en explicaciones. No inventes intervalos ni imágenes para planos PRESENTADOR o partes sin grabar.',
    'Solicita exclusivamente archivos PENDIENTES: los YA DISPONIBLES se conservan. Respeta los códigos aunque haya huecos. No uses emojis, pegatinas ni adornos de cómic.',
    'Total de imágenes planificadas: ' + total + '. Solicita solo las ' + plan.reduce((n,x)=>n+x.missing,0) + ' pendientes.',
    '',
    'PRIMERO IMÁGENES REALES; LA IA SOLO CUANDO HACE FALTA',
    '  1. Para cada imagen, busca primero una foto REAL que exista: jugadores, entrenadores, equipos, partidos, goles,',
    '     celebraciones, trofeos, estadios y momentos históricos concretos. NO la generes ni la recrees: dame el',
    '     término de búsqueda exacto (nombre + club o selección + año + evento) y dónde buscarla (Google Imágenes, X,',
    '     prensa deportiva). Las busco y las descargo yo.',
    '  2. Usa IA solo cuando:',
    '     · no existe una foto real de eso,',
    '     · las fotos que existen no corresponden a lo que se narra (otra persona, otro equipo, otra época), o',
    '     · hace falta algo más DIDÁCTICO para que se entienda (una explicación, una comparación, un dato, un formato,',
    '       una regla, una cronología).',
    '  3. Las de IA: minimalistas, sencillas, con muy poco texto y muy didácticas (íconos, flechas, tablas simples,',
    '     mapas o esquemas claros). Si recrean un hecho o a una persona real, rotúlalas RECREACIÓN.',
    '',
    'FORMAS DISTINTAS (para que la composición del video vaya cambiando)',
    '  - Cada imagen trae su forma: HORIZONTAL 16:9, CUADRADA 1:1 o VERTICAL 9:16 (tipo TikTok). Respétala.',
    '  - Las de IA, genéralas exactamente en ese tamaño.',
    '  - Para las REALES, busca una foto de esa forma o que se pueda recortar a esa forma sin perder lo importante.',
    '    Si la mejor foto del momento tiene otra forma, dámela igual e indícalo.',
    '',
    'Para cada imagen dame una línea con:',
    '  1. Nombre de archivo EXACTO: CÓDIGO_NÚMERO.jpg (por ejemplo P03_01.jpg), de la lista de cada parte.',
    '  2. REAL o IA.',
    '  3. Forma (H, C o V).',
    '  4. Qué debe mostrar (persona, club, año, partido o momento concreto).',
    '  5. Frase de la narración y duración indicada en el plan; movimiento sugerido según ritmo (corte rápido, acercamiento o paneo suave).',
    '  6. Solo en las REALES: término de búsqueda preciso.',
    '',
    'Reglas:',
    '  - Imágenes grandes (lado mayor de 1600 px o más) y sin marcas de agua.',
    '  - La persona, el equipo y la época deben coincidir con lo que se narra; nunca otro equipo o persona parecida.',
    '    Si la frase habla de Uruguay campeón, la imagen es de Uruguay, no del rival.',
    '  - Cada intervalo PENDIENTE, una imagen distinta y relevante. No pidas fotos para los planos de cámara ni repitas las disponibles. No omitas acontecimientos históricos.',
    '  - Si puedes descargar y entregar fotografías reales verificadas, entrega los archivos de imagen pendientes con sus nombres exactos. Si no tienes esa capacidad, entrega sus referencias por separado para descarga manual. El ZIP importable debe contener archivos JPG, PNG o WEBP reales, no enlaces ni archivos TXT.',
    '  - Si solo tienes una guía de descarga, preséntala como texto, no como ZIP de imágenes. Si no has conseguido ninguna imagen, dilo expresamente. No incluyas fotos ya disponibles.',
    '  - Al final de cada parte, lista únicamente los archivos PENDIENTES con REAL o IA. No renombres los existentes.',
    '',
    'PARTES DEL GUION',
    '================',
    parts.join('\n\n')
  ].join('\n');
}

const PREFIX = /^(?:P\d{1,3}|(?:S(?:ECCI[OÓ]N)?[_\-\s]*)?\d{1,3}\.\d{1,3}|intro)(?!\d)[_\-\s.]*/i;

/** Orden y palabras clave de un nombre: «P03_01_uruguay-campeon.jpg» → { order: 1, keywords: ['uruguay', 'campeon'] }. */
function nameParts(base) {
  const stem = String(base).replace(/\.[a-z0-9]+$/i, '');
  const rest = stem.replace(PREFIX, '');
  const lead = /^(\d{1,3})(?!\d)[_\-\s.]*/.exec(rest);
  const order = lead ? Number(lead[1]) : Number((/(?:^|[_\-\s.])(\d{1,3})$/.exec(stem) || [])[1]) || 0;
  const words = (lead ? rest.slice(lead[0].length) : rest === stem ? '' : rest)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9ñ]+/).filter(w => w.length > 2 && !/^\d+$/.test(w) || /^(19|20)\d\d$/.test(w));
  return { order, keywords: [...new Set(words)].slice(0, 8) };
}

/** Parte que corresponde a un archivo según su nombre o su carpeta. Devuelve { index, order, keywords } o null. */
function matchFile(relative, sections) {
  const segments = String(relative).split(/[\\/]+/).filter(Boolean);
  const base = segments.pop() || '';
  const { order, keywords } = nameParts(base);
  for (const name of [base, ...segments.reverse()]) {
    const code = /^P(\d{1,3})(?!\d)/i.exec(name);
    if (code) {
      const index = Number(code[1]) - 1;
      if (index >= 0 && index < sections.length) return { index, order, keywords };
    }
    const label = /^(?:S(?:ECCI[OÓ]N)?[_\-\s]*)?(\d{1,3})\.(\d{1,3})(?!\d)/i.exec(name);
    if (label) {
      const wanted = Number(label[1]) + '.' + Number(label[2]);
      const index = sections.findIndex(s => s.part && s.part.label.split('.').map(Number).join('.') === wanted);
      if (index >= 0) return { index, order, keywords };
    }
    if (/^intro/i.test(name)) {
      const index = sections.findIndex(s => s.intro);
      if (index >= 0) return { index, order, keywords };
    }
  }
  return null;
}

/** Extrae solo imágenes de un ZIP a una carpeta temporal, sin rutas fuera de ella. */
function extractZip(zipFile, outDir, { exts = IMAGE_EXT, limits = LIMITS } = {}) {
  const yauzl = require('yauzl');
  return new Promise((resolve, reject) => {
    yauzl.open(zipFile, { lazyEntries: true, autoClose: true, decodeStrings: false, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(Error('ZIP dañado o ilegible: ' + error.message));
      const files = [], skipped = [];
      let total = 0, count = 0, finished = false;
      const fail = err => { if (finished) return; finished = true; try { zip.close(); } catch {} reject(err); };
      zip.on('error', fail);
      zip.on('end', () => { if (!finished) { finished = true; resolve({ files, skipped }); } });
      zip.on('entry', entry => {
        // decodeStrings:false evita que yauzl aborte todo el ZIP por un nombre peligroso;
        // se descarta solo esa entrada.
        const raw = Buffer.isBuffer(entry.fileName) ? entry.fileName : Buffer.from(String(entry.fileName));
        const name = (entry.generalPurposeBitFlag & 0x800 ? raw.toString('utf8') : raw.toString('latin1')).replace(/\\/g, '/');
        if (/\/$/.test(name)) return zip.readEntry();
        const ext = path.extname(name).toLowerCase();
        const unsafe = name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..');
        const isLink = ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
        if (unsafe || isLink || !exts.has(ext) || /(^|\/)(__MACOSX|\.)/.test(name)) {
          if (!/(^|\/)(__MACOSX\/|\.)/.test(name)) skipped.push(name + (unsafe ? ': ruta no permitida' : ': formato no admitido'));
          return zip.readEntry();
        }
        if (entry.uncompressedSize > limits.file) { skipped.push(name + ': demasiado grande'); return zip.readEntry(); }
        if (++count > limits.entries) return fail(Error('El ZIP tiene más de ' + limits.entries + ' archivos'));
        total += entry.uncompressedSize;
        if (total > limits.total) return fail(Error('El ZIP es demasiado grande'));
        zip.openReadStream(entry, (err, stream) => {
          if (err) { skipped.push(name + ': ' + err.message); return zip.readEntry(); }
          const target = path.join(outDir, crypto.randomUUID() + ext);
          const out = fs.createWriteStream(target, { flags: 'wx' });
          stream.on('error', e => { out.destroy(); skipped.push(name + ': ' + e.message); zip.readEntry(); });
          out.on('error', e => { skipped.push(name + ': ' + e.message); zip.readEntry(); });
          out.on('finish', () => { files.push({ file: target, relative: name }); zip.readEntry(); });
          stream.pipe(out);
        });
      });
      zip.readEntry();
    });
  });
}

/** Imágenes y ZIP de una carpeta (con subcarpetas P02/, 1.2/…), con su ruta relativa. */
function walkFolder(folder, max = LIMITS.entries) {
  const found = [], base = path.basename(folder);
  const visit = (dir, rel, depth) => {
    if (depth > 5 || found.length >= max) return;
    let names;
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    names.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    for (const d of names) {
      if (found.length >= max || d.name.startsWith('.') || d.isSymbolicLink()) continue;
      const full = path.join(dir, d.name), r = rel ? rel + '/' + d.name : d.name;
      if (d.isDirectory()) visit(full, r, depth + 1);
      else if (d.isFile()) {
        const ext = path.extname(d.name).toLowerCase();
        if (IMAGE_EXT.has(ext) || ext === '.zip') found.push({ file: full, relative: base + '/' + r });
      }
    }
  };
  visit(folder, '', 0);
  return found;
}

/**
 * Importa archivos (imágenes, ZIP o entradas { file, relative } de una carpeta) y los reparte por partes.
 * deps: { saveImage(input, name, tags) → image, assign(sectionId, [{ id, order }]) }
 * Se pasa el contenido en memoria: en Windows, sharp deja abierto el archivo de origen
 * y el temporal no se podría borrar (EPERM).
 */
async function importPack(project, inputs, deps, {sectionId=null}={}) {
  const sections = project.sections;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-pack-'));
  const pending = [], errors = [], unmatched = [], emptyZips=[], skippedExisting=[], outside=[], locked=[];
  const plan=sectionId?requirements(project).find(x=>x.sectionId===sectionId):null;
  const occupied=new Set(plan?[...plan.assigned.keys()]:[]);
  const selected=sectionId?sections.findIndex(s=>s.id===sectionId):-1;
  try {
    for (const entry of inputs) {
      const input = typeof entry === 'string' ? entry : entry.file;
      const relative = typeof entry === 'string' ? path.basename(input) : entry.relative;
      const ext = path.extname(input).toLowerCase();
      if (ext === '.zip') {
        try {
          const { files, skipped } = await extractZip(input, temp);
          if(!files.length)emptyZips.push(path.basename(input));
          const prefix = relative.slice(0, -ext.length);
          files.forEach(f => pending.push({ ...f, relative: prefix + '/' + f.relative }));
          errors.push(...skipped.map(s => path.basename(input) + ' › ' + s));
        } catch (error) { errors.push(path.basename(input) + ': ' + error.message); }
      } else if (IMAGE_EXT.has(ext)) pending.push({ file: input, relative });
      else errors.push(path.basename(input) + ': formato no admitido');
    }
    const bySection = new Map();
    const matched = pending.map(item => ({ ...item, match: matchFile(item.relative, sections) }));
    matched.sort((a, b) => (a.match?.index ?? 1e9) - (b.match?.index ?? 1e9) || (a.match?.order ?? 0) - (b.match?.order ?? 0) ||
      a.relative.localeCompare(b.relative, 'es', { numeric: true }));
    for (const item of matched) {
      if(sectionId){
        const name=path.basename(item.relative),m=item.match;
        if(!m||m.index!==selected){outside.push(name);continue;}
        if(sections[selected]?.approved||sections[selected]?.steps?.imagenes){locked.push(name);continue;}
        if(!m.order||m.order>plan.count){errors.push(name+': número fuera del plan de '+plan.code);continue;}
        if(occupied.has(m.order)){skippedExisting.push(name);continue;}
      }
      let image;
      try { image = await deps.saveImage(fs.readFileSync(item.file), path.basename(item.relative), item.match?.keywords || []); }
      catch (error) { errors.push(path.basename(item.relative) + ': ' + error.message); continue; }
      if (!item.match) { unmatched.push(path.basename(item.relative)); continue; }
      const id = sections[item.match.index].id;
      if (!bySection.has(id)) bySection.set(id, []);
      bySection.get(id).push({ id: image.id, order: item.match.order });
      if(sectionId)occupied.add(item.match.order);
    }
    for (const [sectionId, ids] of bySection) await deps.assign(sectionId, ids);
    const parts = [...bySection].map(([sectionId, ids]) => {
      const index = sections.findIndex(s => s.id === sectionId);
      return { sectionId, code: codeOf(index), name: describePart(sections[index]), count: ids.length };
    });
    return { parts, added: parts.reduce((n, p) => n + p.count, 0), unmatched, errors, emptyZips, skippedExisting, outside, locked, imageFiles:pending.length };
  } finally {
    // Limpieza sin bloquear el resultado: si Windows retiene un archivo, se reintenta luego.
    try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch { setTimeout(() => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch {} }, 30000).unref?.(); }
  }
}

module.exports = { SHAPES, shapeAt, requirements, packLayouts, buildPrompt, matchFile, nameParts, importPack, extractZip, walkFolder, codeOf, describePart, IMAGE_EXT };
