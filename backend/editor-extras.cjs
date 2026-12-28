'use strict';
/**
 * Cierre del editor: revisión final antes de exportar, enganche de los primeros 5 s
 * y miniaturas sugeridas para el video largo (3 opciones, 1280 × 720).
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const Layout = require('../renderer/direct-layout.js');

/** Avisos antes de exportar, con la sección a la que ir. */
function review(project, { photoFxVolume = null } = {}) {
  const out = [];
  const name = s => (s.number ? s.number + (s.part ? '.' + (s.part.index + 1) : '') + ' · ' : '') + s.title;
  for (const s of project.sections) {
    if (!s.take) { if (!s.intro) out.push({ level: 'info', sectionId: s.id, text: 'Sin grabar: ' + name(s) }); continue; }
    const steps = s.steps || {};
    const missing = ['limpiar', 'imagenes', 'extras'].filter(k => !steps[k]);
    if (missing.length) out.push({ level: 'warn', sectionId: s.id, text: name(s) + ': falta aprobar ' + missing.map(k => ({ limpiar: '✂ Limpiar', imagenes: '🖼 Imágenes', extras: '⭐ Extras' })[k]).join(', ') });
    const doubtful = (s.autoImages || []).filter(a => a.confidence === 'media' && (s.layouts || []).some(l => l.autoId === a.id && l.imageId === a.imageId));
    if (doubtful.length) out.push({ level: 'warn', sectionId: s.id, text: name(s) + ': ' + doubtful.length + ' foto' + (doubtful.length > 1 ? 's' : '') + ' ⚠ por revisar (puede ser otra época o persona)' });
    for (const l of (s.layouts || []).filter(x => x.imageId)) {
      const img = project.images.find(i => i.id === l.imageId);
      if (img && !img.duration && Math.max(img.width || 0, img.height || 0) < 900) out.push({ level: 'warn', sectionId: s.id, at: l.start, text: name(s) + ': foto pequeña (' + img.width + '×' + img.height + ') en ' + l.start.toFixed(1) + ' s, se verá borrosa' });
    }
    // Aburrimiento: tramos de más de 6 s (en lo que queda tras los cortes) sin ningún cambio.
    const kept = Layout.kept(s.cuts, s.take.duration);
    const marks = [...new Set([...(s.layouts || []).flatMap(l => [l.start, l.end]), ...(s.reactions || []).filter(r => r.enabled !== false).map(r => r.start), ...kept.flatMap(r => [r.start, r.end])])].sort((a, b) => a - b);
    let still = 0;
    for (let i = 1; i < marks.length; i++) {
      const len = kept.reduce((a, r) => a + Math.max(0, Math.min(r.end, marks[i]) - Math.max(r.start, marks[i - 1])), 0);
      if (len > 6) still++;
    }
    if (still) out.push({ level: 'warn', sectionId: s.id, text: name(s) + ': ' + still + ' tramo' + (still > 1 ? 's' : '') + ' de más de 6 s sin cambios (barra roja en la pista)' });
  }
  if (photoFxVolume != null && photoFxVolume > 1.4) out.push({ level: 'warn', text: 'Los sonidos de las fotos están altos (' + Math.round(photoFxVolume * 100) + '%): pueden tapar tu voz' });
  const clips = project.settings.clips || {};
  if (!clips.intro) out.push({ level: 'info', text: 'Sin intro: elígela arriba, en «Intro y ending del canal»' });
  if (!clips.ending) out.push({ level: 'info', text: 'Sin cierre propio: se usa la pantalla final con los huecos para los elementos de YouTube (suscribirse y videos sugeridos)' });
  if (!project.youtube?.title) out.push({ level: 'info', text: 'Falta el título de YouTube' });
  return { ok: !out.some(x => x.level === 'warn'), items: out };
}

/** El momento más fuerte del video (para abrir con él): foto verificada + frase con cifra o hecho. */
function strongest(project) {
  let best = null;
  for (const s of project.sections.filter(x => x.take)) {
    for (const a of s.autoImages || []) {
      if (!a.imageId || a.confidence === 'media') continue;
      const score = (/\d/.test(a.sentence || '') ? 2 : 0) + (/hist[oó]ric|r[eé]cord|remont|hat|final|nadie|incre[ií]ble/i.test(a.sentence || '') ? 3 : 0) + (a.onTopic ? 1 : 0);
      if (!best || score > best.score) best = { score, section: s, item: a };
    }
  }
  return best;
}

/** Enganche de los primeros 5 s: con IA, frase + texto en pantalla; sin IA, el momento más fuerte. */
async function hook(project, ai = null) {
  const best = strongest(project);
  let text = null, line = null, provider = null;
  if (ai?.available()) {
    const script = project.sections.filter(s => s.take).map(s => '## ' + s.title + '\n' + String(s.text).slice(0, 900)).join('\n').slice(0, 6000);
    const r = await ai.ask('Video de YouTube de fútbol en español: «' + project.title + '».\n' + script + '\n\nPropón el ENGANCHE de los primeros 5 segundos para que nadie se vaya: ' +
      'una frase corta para decir a cámara (máx. 20 palabras) y un texto de pantalla de máx. 5 palabras en mayúsculas. Responde SOLO JSON: {"frase":"","texto":""}').catch(() => null);
    if (r?.data?.texto) { text = String(r.data.texto).toUpperCase().slice(0, 40); line = String(r.data.frase || '').slice(0, 200); provider = r.provider; }
  }
  if (!text) {
    const nums = /(\d+)\s+(goles|t[ií]tulos|partidos|minutos|a[nñ]os)/i.exec(best?.item.sentence || '');
    text = (nums ? nums[1] + ' ' + nums[2] : (best?.item.who ? best.item.who.split(' ').at(-1) : project.title.split(/\s+/).slice(0, 3).join(' '))).toUpperCase().slice(0, 40);
    line = best?.item.sentence ? 'Empieza con: «' + best.item.sentence + '»' : 'Empieza con la cifra o el hecho más fuerte del video.';
  }
  return { text, line, provider, imageId: best?.item.imageId || null, sectionId: best?.section.id || null };
}

/** Aplica el enganche: rótulo con impacto al inicio de la primera parte grabada y la foto fuerte de 0,2 a 3,6 s si ese tramo está libre. */
function applyHook(project, h) {
  const first = project.sections.find(s => s.take && !s.intro);
  if (!first) throw Error('Graba primero alguna sección');
  const reactions = [...(first.reactions || []).filter(r => r.trigger !== 'enganche'), { kind: 'texto', text: h.text, sound: 'impacto', start: 0.3, length: 2.8, source: 'auto', trigger: 'enganche' }];
  let layouts = first.layouts || [];
  if (h.imageId && !layouts.some(l => l.start < 3.6 && l.end > 0.2 && l.imageId)) layouts = [...layouts, { start: 0.2, end: 3.6, layout: 'D', imageId: h.imageId, effect: 'impacto', source: 'auto', reason: 'Enganche' }];
  return { sectionId: first.id, patch: { reactions, layouts } };
}

/**
 * Miniaturas: foto fuerte (verificada) + tu cara (fotograma de la toma) + texto grande.
 * Tres estilos de color; devuelve los nombres de archivo en Recursos/Directos/Miniaturas.
 */
async function thumbnails(root, project, { media, text, resolve, logo = null }) {
  const sharp = require('sharp');
  const W = 1280, H = 720;
  const dir = path.join(root, 'Recursos', 'Directos', 'Miniaturas');
  fs.mkdirSync(dir, { recursive: true });
  const best = strongest(project);
  const img = best && project.images.find(i => i.id === best.item.imageId);
  const photoFile = img ? resolve(img.file) : null;
  // Tu cara: un fotograma de la primera toma (al 35 %), recortado al centro.
  let face = null;
  const take = project.sections.find(s => s.take)?.take;
  if (take && media) {
    const temp = path.join(dir, 'cara-' + Date.now() + '.jpg');
    try {
      await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(Math.max(0.5, take.duration * 0.35)), '-i', resolve(take.master || take.original), '-frames:v', '1', '-q:v', '3', temp]);
      // Se lee a memoria: en Windows sharp deja el archivo abierto y no se podría borrar.
      face = await sharp(fs.readFileSync(temp)).resize(560, 720, { fit: 'cover', position: 'attention' }).modulate({ brightness: 1.08, saturation: 1.15 }).toBuffer();
    } catch {} finally { try { fs.rmSync(temp, { force: true }); } catch {} }
  }
  const words = String(text || project.title).toUpperCase().split(/\s+/).filter(Boolean).slice(0, 5);
  const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [words.join(' ')];
  const styles = [['#ffd600', '#111111'], ['#ffffff', '#c4161c'], ['#00e676', '#0b1d12']];
  const out = [];
  for (const [i, [fill, stroke]] of styles.entries()) {
    const base = photoFile && fs.existsSync(photoFile)
      ? await sharp(fs.readFileSync(photoFile)).resize(W, H, { fit: 'cover', position: 'attention' }).modulate({ brightness: 0.9, saturation: 1.25 }).toBuffer()
      : await sharp({ create: { width: W, height: H, channels: 3, background: '#0b1d12' } }).png().toBuffer();
    const size = lines[0].length > 12 ? 92 : 118;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".78"/><stop offset=".6" stop-color="#000" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>' +
      '<rect width="' + W + '" height="' + H + '" fill="url(#g)"/>' +
      lines.map((l, k) => '<text x="48" y="' + (H - 90 - (lines.length - 1 - k) * (size + 12)) + '" font-family="Arial Black,Impact,Segoe UI Black,Arial" font-weight="900" font-size="' + size + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="10" paint-order="stroke">' + l.replace(/[&<>]/g, '') + '</text>').join('') + '</svg>';
    const layers = [{ input: Buffer.from(svg) }];
    if (face) layers.unshift({ input: face, left: W - 560 + (i === 1 ? 30 : 0), top: 0 });
    if (logo && fs.existsSync(logo)) layers.push({ input: await sharp(fs.readFileSync(logo)).resize(132, 132).png().toBuffer(), left: 34, top: 30 });
    const buf = await sharp(base).composite(layers).jpeg({ quality: 88 }).toBuffer();
    const name = createHash('sha1').update(buf).digest('hex').slice(0, 24) + '.jpg';
    fs.writeFileSync(path.join(dir, name), buf);
    out.push(name);
  }
  return out;
}

module.exports = { review, hook, applyHook, thumbnails, strongest };
