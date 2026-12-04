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
    const count = recorded ? Math.ceil(Math.round(duration * 30) / 150) : 0;
    const have = new Set((s.imageIds || []).filter(id => (project.images || []).some(x => x.id === id && x.kind !== 'video'))).size;
    return { sectionId: s.id, code: codeOf(i), name: describePart(s), recorded, duration, count, have, missing: Math.max(0, count - have) };
  });
}

// Un recurso distinto por intervalo, en orden del nombre; se respeta el tiempo final sin cortes.
function packLayouts(project, section) {
  const Layout = require('../renderer/direct-layout.js');
  const ranges = Layout.kept(section.cuts || [], section.take?.duration || 0);
  const info = requirements(project).find(x => x.sectionId === section.id);
  if (!info?.count) return [];
  const index = project.sections.indexOf(section);
  const pool = (section.imageIds || []).map(id => project.images.find(x => x.id === id)).filter(Boolean)
    .map(image => ({ image, match: matchFile(image.name || '', project.sections) }))
    .filter(x => x.image.kind !== 'video' && x.match?.index === index && x.match.order > 0)
    .sort((a,b) => a.match.order - b.match.order);
  const byOrder = new Map(pool.map(x => [x.match.order, x.image]));
  const toSource = t => { let at = 0; for (const r of ranges) { const len = r.end-r.start; if (t <= at+len+1e-7) return r.start + Math.max(0, Math.min(len,t-at)); at+=len; } return ranges.at(-1).end; };
  const frames = Math.round(info.duration * 30);
  // Intervalos de cinco segundos; si sobra menos de medio segundo, redistribuye
  // los intervalos para que el normalizador no descarte el último recurso.
  const remainder = frames % 150;
  const balance = remainder > 0 && remainder < 15;
  const boundaries = Array.from({length:info.count+1}, (_,i) => (balance ? Math.round(frames*i/info.count) : Math.min(frames,i*150))/30);
  return boundaries.slice(0,-1).map((t,i) => {
    const image = byOrder.get(i+1);
    return { start: toSource(t), end: toSource(boundaries[i+1]), layout: image ? ['B','C','D'][i%3] : 'A', imageId: image?.id || null, source: 'auto', side: i%2 ? 'right' : 'left', effect: ['aparecer','deslizar','brillo'][i%3], punch: image ? 1 : i%2 ? 1.2 : 1, reason: image ? 'Paquete · imagen '+(i+1) : 'Falta imagen '+info.code+'_'+pad(i+1) };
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

function buildPrompt(project, { sectionId = null } = {}) {
  const plan = requirements(project).filter(x => !sectionId || x.sectionId === sectionId);
  const parts = plan.map(x => {
    const s = project.sections.find(s => s.id === x.sectionId);
    const slots = x.recorded ? intervalTexts(s, x.count, x.duration) : [];
    const timed = slots.length ? '\nLo que se dice en cada intervalo (una imagen por línea, para ESA frase):\n' +
      slots.map((t, i) => '  ' + x.code + '_' + pad(i + 1) + '.jpg  [' + mmss(t.from) + '–' + mmss(t.to) + ']  «' + (t.text || '(pausa)') + '»').join('\n') : '';
    return '[' + x.code + '] ' + x.name + '\n' + (x.recorded ? 'Duración real útil: ' + x.duration.toFixed(2) + ' s. Imágenes EXACTAS: ' + x.count + '. Ya asignadas: ' + x.have + '. Nombres: ' + Array.from({length:x.count}, (_,i) => x.code+'_'+pad(i+1)+'.jpg').join(', ') : 'Sin grabación: no generar imágenes todavía.') +
      (timed || '\nNarración: ' + (clean(s.text) || '(sin texto)'));
  });
  return [
    'Eres mi asistente de imágenes para un video de fútbol de YouTube en horizontal (1920x1080) del canal 11 Récords.',
    'Título del video: «' + clean(project.title) + '».',
    '',
    'El guion está dividido en partes. Cada parte tiene un CÓDIGO entre corchetes (P01, P02…).',
    'Trabaja UNA parte por respuesta, en orden, y entrega su ZIP antes de pasar a la siguiente. No cambies los códigos globales.',
    'Genera exactamente la cantidad indicada por parte (una imagen nueva cada 5 segundos de grabación útil, redondeando hacia arriba). No inventes cantidades para partes sin grabación.',
    'Total de imágenes requeridas en este prompt: ' + plan.reduce((n,x)=>n+x.count,0) + '. Distribuye los temas en orden cronológico de narración, sin repetir imágenes.',
    '',
    'Para cada imagen indícame:',
    '  1. Nombre de archivo EXACTO: CÓDIGO_NÚMERO.jpg, por ejemplo P03_01.jpg. Usa la lista de nombres de cada parte.',
    '     · El número marca el orden dentro de la parte. La app admite nombres antiguos como P03_01_uruguay-campeon.jpg, pero usa los nombres exactos solicitados.',
    '     · Cada nombre trae lo que se dice EXACTAMENTE en sus 5 segundos (medido en la grabación): la imagen debe mostrar eso.',
    '  2. Qué debe mostrar (persona, club, año, partido o momento concreto).',
    '  3. Frase de la narración donde debe aparecer.',
    '  4. Término de búsqueda preciso para encontrarla (nombre + año + evento).',
    '  5. Si no encuentras foto real histórica adecuada, crea una ilustración anime fiel a la época y rotúlala RECREACIÓN. Para conceptos complejos crea una infografía minimalista, con poco texto, flechas o tablas.',
    '',
    'Reglas:',
    '  - Fotos reales y grandes (lado mayor de 1600 px o más), sin marcas de agua.',
    '  - Sirve cualquier forma: horizontal, cuadrada o vertical (tipo TikTok 9:16). La app tiene',
    '    composiciones para cada una y nunca deforma la foto: elige la imagen que mejor muestre',
    '    el momento, no la que tenga cierta forma. Indica la forma de cada una (H, C o V).',
    '  - La persona, el equipo y la época deben coincidir con lo que se narra; nunca otro equipo o persona parecida.',
    '  - Cada intervalo debe tener una imagen distinta y relevante. No omitas acontecimientos históricos; si la frase habla de Uruguay campeón, la foto es de Uruguay, no del rival.',
    '  - Si generas imágenes tú mismo, usa exactamente los mismos nombres de archivo.',
    '  - Al final, dame la lista completa de nombres agrupada por código para guardar los archivos',
    '    en una carpeta (o un ZIP) que luego subiré de una sola vez.',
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
async function importPack(project, inputs, deps) {
  const sections = project.sections;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-pack-'));
  const pending = [], errors = [], unmatched = [];
  try {
    for (const entry of inputs) {
      const input = typeof entry === 'string' ? entry : entry.file;
      const relative = typeof entry === 'string' ? path.basename(input) : entry.relative;
      const ext = path.extname(input).toLowerCase();
      if (ext === '.zip') {
        try {
          const { files, skipped } = await extractZip(input, temp);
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
      let image;
      try { image = await deps.saveImage(fs.readFileSync(item.file), path.basename(item.relative), item.match?.keywords || []); }
      catch (error) { errors.push(path.basename(item.relative) + ': ' + error.message); continue; }
      if (!item.match) { unmatched.push(path.basename(item.relative)); continue; }
      const id = sections[item.match.index].id;
      if (!bySection.has(id)) bySection.set(id, []);
      bySection.get(id).push({ id: image.id, order: item.match.order });
    }
    for (const [sectionId, ids] of bySection) await deps.assign(sectionId, ids);
    const parts = [...bySection].map(([sectionId, ids]) => {
      const index = sections.findIndex(s => s.id === sectionId);
      return { sectionId, code: codeOf(index), name: describePart(sections[index]), count: ids.length };
    });
    return { parts, added: parts.reduce((n, p) => n + p.count, 0), unmatched, errors };
  } finally {
    // Limpieza sin bloquear el resultado: si Windows retiene un archivo, se reintenta luego.
    try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch { setTimeout(() => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch {} }, 30000).unref?.(); }
  }
}

module.exports = { requirements, packLayouts, buildPrompt, matchFile, nameParts, importPack, extractZip, walkFolder, codeOf, describePart, IMAGE_EXT };
