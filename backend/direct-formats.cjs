'use strict';
/**
 * Videos largos directos · otros formatos (TikTok 9:16 y Facebook 1:1).
 *
 * Toma el MP4 de YouTube ya exportado y produce la MISMA edición en otros
 * tamaños: mismos cortes, fotos, memes, música, subtítulos y audio (se copia
 * tal cual del MP4 de YouTube, así que todo queda sincronizado fotograma a
 * fotograma). Solo cambian las composiciones:
 *   - 11 por formato, que se alternan solas cada 5 s;
 *   - elegidas según haya foto o no, su forma (vertical, cuadrada, horizontal)
 *     y la intención de YouTube (si allí era «solo foto», aquí también);
 *   - nunca la misma dos veces seguidas, y siempre igual para el mismo
 *     momento (la vista previa coincide con el video);
 *   - con zonas seguras (los botones de TikTok no tapan nada importante);
 *   - y cambiables a mano por bloque, solo en ese formato.
 * Las cartelas, la intro, el ending y la pantalla final se reencuadran del MP4
 * de YouTube sobre un fondo desenfocado.
 */
const fs = require('node:fs');
const path = require('node:path');
const Layout = require('../renderer/direct-layout.js');
const compose = require('./direct-compose.cjs');
const directStore = require('./direct-store.cjs');
const graphics = require('./direct-graphics.cjs');
const captions = require('./direct-captions.cjs');
const render = require('./direct-render.cjs');
const memeTimeline=require('./direct-meme-timeline.cjs');
const auto = require('./direct-auto.cjs');

const FPS = Layout.FPS;
const engineLib = require('./render-engine.cjs');
const SLOT = 5;

const FORMATS = {
  tiktok: { id: 'tiktok', name: 'TikTok', label: 'TikTok · vertical 9:16', w: 1080, h: 1920, safe: { top: 150, bottom: 420, left: 50, right: 160 },
    subs: { marginV: 560, marginH: 90, scale: 1.15 }, meme: { w: 640, h: 480, x: '(W-w)/2', y: 170 }, cta: { scale: 0.78, x: 50, y: 1310 } },
  facebook: { id: 'facebook', name: 'Facebook', label: 'Facebook · cuadrado 1:1', w: 1080, h: 1080, safe: { top: 40, bottom: 70, left: 40, right: 40 },
    subs: { marginV: 60, marginH: 70, scale: 0.92 }, meme: { w: 440, h: 330, x: 'W-w-40', y: 40 }, cta: { scale: 0.62, x: 40, y: 40 } },
  // Semilargos: el mismo video de YouTube, con los mismos tiempos. Solo cambia dónde va cada cosa, y solo
  // cuando cambia allí (`steady`): la marca arriba, la foto entera, los subtítulos en su franja y tú abajo.
  vertical: { id: 'vertical', name: 'Vertical', label: 'Vertical 9:16', w: 1080, h: 1920, steady: true, brand: { x: 330, y: 132 }, safe: { top: 130, bottom: 420, left: 50, right: 160 },
    subs: { marginV: 560, marginH: 90, scale: 1.15 }, meme: { w: 640, h: 480, x: '(W-w)/2', y: 170 }, cta: { scale: 0.86, x: 338, y: 232, move: true } }
};

/**
 * Catálogo: kind = 'yo' (sin foto) · 'mixta' (foto + presentador) · 'foto' (la foto manda).
 * suits = formas de foto que mejor quedan. build(W, H) → cajas.
 * presenter/photo: { x, y, w, h, shape: 'rect'|'round'|'circle', fit: 'cover'|'contain', frame, tilt, zoom }
 */
const R = 30;
const CATALOG = {
  tiktok: {
    T1: { name: 'Tú a pantalla completa', kind: 'yo', build: (W, H) => ({ presenter: { x: 0, y: 0, w: W, h: H } }) },
    T2: { name: 'Tú con zoom suave', kind: 'yo', build: (W, H) => ({ presenter: { x: 0, y: 0, w: W, h: H, zoom: true } }) },
    T3: { name: 'Foto arriba, tú abajo', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: H / 2 }, presenter: { x: 0, y: H / 2, w: W, h: H / 2 } }) },
    T4: { name: 'Foto grande arriba, tú en franja', kind: 'mixta', suits: ['horizontal', 'cuadrada', 'vertical'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: 1240 }, presenter: { x: 0, y: 1240, w: W, h: H - 1240 } }) },
    T5: { name: 'Tú arriba, foto abajo', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ presenter: { x: 0, y: 0, w: W, h: H / 2 }, photo: { x: 0, y: H / 2, w: W, h: H / 2 } }) },
    T6: { name: 'Foto completa + tú en círculo', kind: 'foto', suits: ['vertical'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: H }, presenter: { x: 50, y: 170, w: 360, h: 360, shape: 'circle' } }) },
    T7: { name: 'Foto con fondo desenfocado + tú abajo', kind: 'mixta', suits: ['horizontal', 'cuadrada', 'vertical'], build: (W, H) => ({ bg: 'photo', photo: { x: 40, y: 150, w: W - 80, h: 900, fit: 'contain', shape: 'round' }, presenter: { x: 160, y: 1090, w: 760, h: 760, shape: 'round' } }) },
    T8: { name: 'Solo foto con fondo desenfocado', kind: 'foto', suits: ['horizontal', 'cuadrada', 'vertical'], build: (W, H) => ({ bg: 'photo', photo: { x: 40, y: 150, w: W - 80, h: H - 600, fit: 'contain', shape: 'round' } }) },
    T9: { name: 'Foto en tarjeta inclinada', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ order: 'presenter', presenter: { x: 0, y: 0, w: W, h: H, dim: true }, photo: { x: 110, y: 260, w: 860, h: 700, fit: 'contain', frame: true, tilt: -4 } }) },
    T10: { name: 'Foto de fondo + tú en círculo grande', kind: 'foto', suits: ['vertical', 'cuadrada'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: H }, presenter: { x: 280, y: 1020, w: 520, h: 520, shape: 'circle' } }) },
    T11: { name: 'Foto con marco + tú', kind: 'mixta', suits: ['cuadrada', 'horizontal', 'vertical'], build: (W, H) => ({ bg: 'stadium', photo: { x: 90, y: 170, w: W - 180, h: 860, fit: 'contain', frame: true }, presenter: { x: 190, y: 1090, w: 700, h: 700, shape: 'round' } }) }
  },
  facebook: {
    F1: { name: 'Tú completo', kind: 'yo', build: (W, H) => ({ presenter: { x: 0, y: 0, w: W, h: H } }) },
    F2: { name: 'Tú con zoom suave', kind: 'yo', build: (W, H) => ({ presenter: { x: 0, y: 0, w: W, h: H, zoom: true } }) },
    F3: { name: 'Foto a la izquierda, tú a la derecha', kind: 'mixta', suits: ['vertical', 'cuadrada'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W / 2, h: H }, presenter: { x: W / 2, y: 0, w: W / 2, h: H } }) },
    F4: { name: 'Tú a la izquierda, foto a la derecha', kind: 'mixta', suits: ['vertical', 'cuadrada'], build: (W, H) => ({ presenter: { x: 0, y: 0, w: W / 2, h: H }, photo: { x: W / 2, y: 0, w: W / 2, h: H } }) },
    F5: { name: 'Foto arriba, tú en franja', kind: 'mixta', suits: ['horizontal'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: 620 }, presenter: { x: 0, y: 620, w: W, h: H - 620 } }) },
    F6: { name: 'Foto completa + tú en la esquina', kind: 'foto', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: H }, presenter: { x: W - 340, y: H - 340, w: 300, h: 300, shape: 'round' } }) },
    F7: { name: 'Foto completa + tú en círculo', kind: 'foto', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ photo: { x: 0, y: 0, w: W, h: H }, presenter: { x: 40, y: H - 360, w: 320, h: 320, shape: 'circle' } }) },
    F8: { name: 'Solo foto con fondo desenfocado', kind: 'foto', suits: ['vertical', 'horizontal', 'cuadrada'], build: (W, H) => ({ bg: 'photo', photo: { x: 40, y: 40, w: W - 80, h: H - 80, fit: 'contain', shape: 'round' } }) },
    F9: { name: 'Foto en tarjeta inclinada', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ order: 'presenter', presenter: { x: 0, y: 0, w: W, h: H, dim: true }, photo: { x: 150, y: 120, w: 780, h: 600, fit: 'contain', frame: true, tilt: -4 } }) },
    F10: { name: 'Tú completo + foto en la esquina', kind: 'mixta', suits: ['horizontal', 'cuadrada', 'vertical'], build: (W, H) => ({ order: 'presenter', presenter: { x: 0, y: 0, w: W, h: H }, photo: { x: W - 480, y: 40, w: 440, h: 440, fit: 'contain', frame: true } }) },
    F11: { name: 'Foto con marco + tú en círculo', kind: 'mixta', suits: ['cuadrada', 'horizontal', 'vertical'], build: (W, H) => ({ bg: 'stadium', photo: { x: 70, y: 60, w: W - 140, h: 700, fit: 'contain', frame: true }, presenter: { x: W / 2 - 150, y: H - 330, w: 300, h: 300, shape: 'circle' } }) }
  }
};

// `subs`: altura a la que termina la franja de los subtítulos. Nunca caen sobre tu cara ni sobre la foto.
CATALOG.vertical = {
  V1: { name: 'Tú a pantalla completa', kind: 'yo', build: (W, H) => ({ subs: 1400, presenter: { x: 0, y: 0, w: W, h: H, punch: true } }) },
  V2: { name: 'Foto arriba, tú abajo', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: (W, H) => ({ bg: 'photo', subs: 1050, photo: { x: 0, y: 226, w: W, h: 640, fit: 'contain' }, presenter: { x: 0, y: 1080, w: W, h: H - 1080 } }) },
  V3: { name: 'Foto con marco, tú en tarjeta', kind: 'mixta', suits: ['horizontal', 'cuadrada'], build: W => ({ bg: 'stadium', subs: 1050, photo: { x: 60, y: 236, w: W - 120, h: 610, fit: 'contain', frame: true }, presenter: { x: 140, y: 1080, w: 800, h: 800, shape: 'round' } }) },
  V4: { name: 'Foto vertical grande, tú abajo', kind: 'mixta', suits: ['vertical'], build: (W, H) => ({ bg: 'photo', subs: 1220, photo: { x: 40, y: 220, w: W - 80, h: 820, fit: 'contain', shape: 'round' }, presenter: { x: 0, y: 1240, w: W, h: H - 1240 } }) },
  V5: { name: 'Solo la foto', kind: 'foto', suits: ['horizontal', 'cuadrada', 'vertical'], build: W => ({ bg: 'photo', subs: 1440, photo: { x: 30, y: 230, w: W - 60, h: 1020, fit: 'contain', shape: 'round' } }) }
};
/** Vertical: la composición sale de la que ya tiene el video de YouTube en ese momento. */
function mirror({ hasPhoto, solo, family }, history) {
  if (!hasPhoto) return 'V1'; if (solo) return 'V5'; if (family === 'vertical') return 'V4';
  return history.filter(x => x === 'V2' || x === 'V3').at(-1) === 'V2' ? 'V3' : 'V2';
}

/** Número estable a partir de un texto (misma clave → misma elección). */
function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

/** Composición para un bloque: la manual si la hay; si no, la mejor del catálogo sin repetir las últimas. */
/** Parte de la foto que se pierde al llenar una caja (0 = nada; 0,7 = se ve menos de un tercio). */
function cropLoss(box, ratio) {
  if (!box || !ratio || box.fit === 'contain') return 0;
  const r = box.w / box.h;
  return 1 - Math.min(r / ratio, ratio / r);
}

/**
 * La foto entera (sin recortar) en su hueco: que se vea grande y sin el presentador encima de lo importante.
 * Con el mapa de la foto (texto, caras) se mira qué tapa de verdad; sin mapa, que apenas se toquen.
 * `loose`: más permisivo, solo para no repetir la misma composición dos bloques seguidos.
 */
function photoFits(spec, ratio, w, h, focus = null, loose = false, crop = null) {
  if (!spec.photo) return false;
  const box = ratio ? fitInside(spec.photo, ratio) : spec.photo;
  if ((box.w * box.h) / (w * h) < 0.12) return false;
  const p = spec.presenter;
  if (!p || spec.order === 'presenter') return true;
  const ox = Math.max(0, Math.min(p.x + p.w, box.x + box.w) - Math.max(p.x, box.x));
  const oy = Math.max(0, Math.min(p.y + p.h, box.y + box.h) - Math.max(p.y, box.y));
  if (!ox || !oy) return true;
  const map = compose.parseFocus(focus);
  if (map) {
    const cov = compose.covered({ presenter: p, image: box }, map, Layout.cropOf(crop));
    return cov.frac < (loose ? 0.08 : 0.03) && cov.peak < (loose ? 0.7 : 0.45);
  }
  return (ox * oy) / (box.w * box.h) < (loose ? 0.12 : 0.04);
}

function choose(format, { hasPhoto, solo, family, ratio = null, focus = null, crop = null }, history, key, override = null) {
  const cat = CATALOG[format];
  if (override && cat[override] && (hasPhoto || cat[override].kind === 'yo')) return override;
  if (FORMATS[format].steady) return mirror({ hasPhoto, solo, family }, history);
  const { w, h } = FORMATS[format];
  let pool = Object.entries(cat).filter(([, c]) => {
    if (!hasPhoto) return c.kind === 'yo';
    if (c.kind === 'yo' || (solo && c.kind !== 'foto')) return false;
    const spec = c.build(w, h);
    // Si en YouTube sales con la foto, aquí también sales (nada de «solo foto»).
    if (!solo && !spec.presenter) return false;
    // La foto se ve siempre entera: que no quede diminuta ni con el presentador encima de lo importante.
    return photoFits(spec, ratio, w, h, focus, false, crop);
  });
  // Si así solo queda la misma de antes, se admiten las que tapan muy poco (para que cambie cada bloque).
  if (hasPhoto && pool.filter(([id]) => id !== history.at(-1)).length === 0) {
    const loose = Object.entries(cat).filter(([id, c]) => c.kind !== 'yo' && !(solo && c.kind !== 'foto') && id !== history.at(-1) &&
      (solo || c.build(w, h).presenter) && photoFits(c.build(w, h), ratio, w, h, focus, true, crop));
    pool = [...pool, ...loose];
  }
  if (!pool.length) pool = Object.entries(cat).filter(([, c]) => hasPhoto ? c.kind !== 'yo' && c.build(w, h).photo?.fit === 'contain' : c.kind === 'yo');
  const recent = history.slice(-2);
  const fresh = pool.filter(([id]) => !recent.includes(id));
  if (fresh.length) pool = fresh;
  if (pool.length > 1) pool = pool.filter(([id]) => id !== history.at(-1));
  const weighted = pool.map(([id, c]) => [id, c.suits?.includes(family) ? (c.suits[0] === family ? 3 : 2) : 1]);
  const total = weighted.reduce((n, [, w]) => n + w, 0);
  let r = seedOf(format + '|' + key) * total;
  for (const [id, w] of weighted) { if ((r -= w) < 0) return id; }
  return weighted.at(-1)[0];
}

/**
 * Bloques de 5 s de una sección (en tiempo de salida) con su composición.
 * Mismos tramos y fotogramas que el MP4 de YouTube: la suma de fotogramas es idéntica.
 */
function slots(project, section, format, history = [], overrides = {}) {
  const duration = section.take.duration, every = FORMATS[format].steady ? Infinity : SLOT;
  const ranges = Layout.kept(section.cuts, duration);
  const parts = Layout.pieces(Layout.fill(section.layouts, duration), ranges);
  const chunks = [];
  let out = 0;
  for (const part of parts) {
    const blockOut = Layout.mapTime(ranges, Math.max(part.start ?? part.srcStart, ranges[0]?.start ?? 0));
    let f = 0;
    while (f < part.frames) {
      const t = out + f / FPS;
      const slot = Math.max(0, Math.floor((t - blockOut + 1e-6) / every));
      const boundary = blockOut + (slot + 1) * every;
      const n = Math.min(part.frames - f, Math.max(1, Math.round((boundary - t) * FPS)));
      chunks.push({ part, srcStart: part.srcStart + f / FPS, frames: n, outStart: t, key: section.id + '#' + part.index + '#' + slot, offset: f });
      f += n;
    }
    out += part.frames / FPS;
  }
  // Una composición por bloque (los trozos del mismo bloque comparten composición).
  const decided = new Map();
  for (const c of chunks) {
    if (!decided.has(c.key)) {
      const image = Layout.usesImage(c.part.layout) && c.part.imageId ? project.images.find(i => i.id === c.part.imageId) : null;
      const ratio = image ? Layout.cropRatio(image.width, image.height, c.part.crop || image.crop) : null;
      const hasPhoto = Boolean(image && ratio);
      const box = hasPhoto ? Layout.boxes(c.part, true, ratio) : null;
      const intent = { hasPhoto, solo: Boolean(hasPhoto && !box?.presenter), family: hasPhoto ? Layout.familyOf(ratio) : null, ratio, focus: image?.focus || null, crop: image ? (c.part.crop || image.crop || null) : null };
      const comp = choose(format, intent, history, c.key, overrides[c.key]);
      history.push(comp);
      decided.set(c.key, { comp, intent, imageId: hasPhoto ? image.id : null, manual: Boolean(overrides[c.key] && overrides[c.key] === comp) });
    }
    Object.assign(c, decided.get(c.key));
  }
  return chunks;
}

/** Lista de bloques de todo el video para la pantalla de formatos (sin renderizar). */
function plan(project, format) {
  const overrides = project.formats?.[format]?.overrides || {};
  const history = [];
  const out = [];
  let cursor = 0;
  for (const piece of render.plan(project).pieces) {
    if (piece.kind !== 'section') { cursor += Math.round(piece.duration * FPS) / FPS; continue; }
    const list = slots(project, piece.section, format, history, overrides);
    const seen = new Set();
    for (const c of list) {
      if (seen.has(c.key)) continue;
      seen.add(c.key);
      const same = list.filter(x => x.key === c.key);
      out.push({ key: c.key, sectionId: piece.section.id, section: piece.section.part ? piece.section.part.label + ' ' + (piece.section.part.title || piece.section.title) : piece.section.title,
        start: cursor + memeTimeline.shift(piece.insertions||[],c.outStart), duration: same.reduce((n, x) => n + x.frames, 0) / FPS, comp: c.comp, name: CATALOG[format][c.comp].name, imageId: c.imageId, manual: c.manual, kind: c.intent.hasPhoto ? (c.intent.solo ? 'foto' : 'mixta') : 'yo' });
    }
    cursor += list.reduce((n, x) => n + x.frames, 0) / FPS + memeTimeline.addedFrames(piece.insertions||[])/FPS;
  }
  return out;
}

/** Composiciones posibles para un bloque (para cambiarlo a mano). */
function options(format, kind) {
  return Object.entries(CATALOG[format]).filter(([, c]) => kind === 'yo' ? c.kind === 'yo' : c.kind !== 'yo').map(([id, c]) => ({ id, name: c.name, kind: c.kind }));
}

// ── Render ──────────────────────────────────────────────────────────────────

const even = n => Math.max(2, Math.round(n / 2) * 2);
const video = (quality, frames) => ['-frames:v', String(frames), '-an', '-r', String(FPS), '-c:v', 'libx264', '-preset', quality === 'draft' ? 'ultrafast' : 'veryfast', '-crf', quality === 'draft' ? '30' : '20',
  '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '60', '-video_track_timescale', '15360'];

/** Caja de la foto ajustada a su proporción (sin deformar) dentro del espacio disponible. */
function fitInside(box, ratio) {
  let w = box.w, h = box.w / ratio;
  if (h > box.h) { h = box.h; w = box.h * ratio; }
  return { x: Math.round(box.x + (box.w - w) / 2), y: Math.round(box.y + (box.h - h) / 2), w: even(w), h: even(h) };
}

/** Cartela, intro, ending o pantalla final: el trozo del MP4 de YouTube sobre su propio fondo desenfocado. */
async function reframe(ctx, piece, output) {
  const { media, signal, format, source, quality } = ctx;
  const F = FORMATS[format];
  const frames = Math.max(1, Math.round(piece.duration * FPS));
  if (piece.semi && F.steady) {
    const card = await require('./semi-cards.cjs').clip(ctx, piece.semi, 'vertical');
    await engineLib.encode(ctx, ['-i', card, '-filter_complex', '[0:v]fps=' + FPS + ',setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1[out]', '-map', '[out]', ...video(quality, frames)], output, frames, [F.w, F.h], ctx.frameProgress);
    return frames;
  }
  const fitH = even(F.w * 9 / 16);
  const graph = '[0:v]fps=' + FPS + ',split=2[a][b];' +
    '[a]scale=' + F.w + ':' + F.h + ':force_original_aspect_ratio=increase,crop=' + F.w + ':' + F.h + ',boxblur=28:2,eq=brightness=-0.18[bg];' +
    '[b]scale=' + F.w + ':' + fitH + '[fg];[bg][fg]overlay=0:' + Math.round((F.h - fitH) / 2 - (format === 'tiktok' ? 120 : 0)) + ',setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1[out]';
  await engineLib.encode(ctx, ['-ss', piece.start.toFixed(4), '-t', (piece.duration + 0.5).toFixed(4), '-i', source, '-filter_complex', graph, '-map', '[out]', ...video(quality, frames)], output, frames, [F.w,F.h], ctx.frameProgress);
  return frames;
}

/** Un bloque de una sección en el formato elegido. */
async function renderChunk(ctx, section, chunk, output, { ctas = [], fun = [] } = {}) {
  const { root, project, media, signal, format, temp, quality } = ctx;
  const F = FORMATS[format], W = F.w, H = F.h;
  if (F.steady) {
    const b = await require('./semi-scene.cjs').build(ctx, section, chunk.part, { orient: 'vertical', start: chunk.srcStart, length: chunk.frames / FPS, frames: chunk.frames, ctas, outStart: chunk.at || 0 });
    b.graph.push('[' + b.last + ']setsar=1,format=yuv420p[out]');
    return engineLib.encode(ctx, [...b.inputs, '-filter_complex', b.graph.join(';'), '-map', '[out]', ...video(quality, chunk.frames)], output, chunk.frames, [W, H], ctx.frameProgress);
  }
  const spec = CATALOG[format][chunk.comp].build(W, H);
  const length = chunk.frames / FPS;
  const inputs = [], graph = [];
  const add = args => { inputs.push(...args); return inputs.filter(x => x === '-i').length - 1; };
  const still = (file, before = '') => '[' + add(['-i', file]) + ':v]' + (before ? before + ',' : '') + 'loop=loop=-1:size=1:start=0,setpts=N/' + FPS + '/TB';
  const visual = chunk.imageId ? await render.visualFor(root, project, chunk.part) : null;
  const master = directStore.resolveFile(root, project.id, section.take.master);
  const presenterSource = (w, h, zoom, dim, punch = 1) => {
    const take = add(['-ss', chunk.srcStart.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', master]);
    // Recorte a la proporción de la caja, con la cara algo arriba del centro.
    const fill = (punch > 1.001 ? 'crop=iw/' + punch.toFixed(3) + ':ih/' + punch.toFixed(3) + ':(iw-ow)/2:(ih-oh)*0.3,' : '') + 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ':(iw-ow)/2:(ih-oh)*0.3';
    const z = zoom ? ',zoompan=z=\'1+0.10*on/' + chunk.frames + '\':x=\'iw/2-(iw/zoom/2)\':y=\'ih*0.3-(ih/zoom*0.3)\':d=1:s=' + w + 'x' + h + ':fps=' + FPS : '';
    return '[' + take + ':v]fps=' + FPS + ',' + fill + z + (dim ? ',eq=brightness=-0.12:saturation=0.85' : '') + ',setsar=1';
  };
  // Fondo.
  let last;
  // Si la foto entera no llena su hueco, detrás va la misma foto difuminada (nada de franjas negras).
  const gaps = visual && spec.photo && !spec.bg && (() => { const b = fitInside(spec.photo, visual.ratio); return b.w < spec.photo.w - 4 || b.h < spec.photo.h - 4; })();
  if ((spec.bg === 'photo' || gaps) && visual) graph.push(still(visual.still, 'scale=' + W + ':' + H + ':force_original_aspect_ratio=increase,crop=' + W + ':' + H + ',boxblur=30:2,eq=brightness=-0.2:saturation=1.1') + '[base]');
  else if (spec.bg === 'stadium' || !spec.presenter || spec.presenter.w < W || spec.presenter.h < H) {
    const bg = await graphics.background(root, project.settings.background.style || 'estadio');
    graph.push(still(bg, 'scale=' + W + ':' + H + ':force_original_aspect_ratio=increase,crop=' + W + ':' + H + (spec.bg === 'stadium' ? '' : ',boxblur=18:2,eq=brightness=-0.15')) + '[base]');
  } else graph.push('color=c=black:s=' + W + 'x' + H + ':r=' + FPS + ':d=' + (length + 0.5).toFixed(3) + '[base]');
  last = 'base';
  let n = 0;
  const layerPhoto = async () => {
    const p = spec.photo;
    if (!p || !visual) return;
    // Siempre entera: la foto se ajusta dentro de su hueco, nunca se recorta para llenarlo.
    const box = fitInside(p, visual.ratio);
    const span = Math.max(0.1, (chunk.part.end ?? chunk.srcStart + length) - (chunk.part.start ?? chunk.srcStart));
    const p0 = Math.min(1, Math.max(0, (chunk.srcStart - (chunk.part.start ?? chunk.srcStart)) / span)), p1 = Math.min(1, p0 + length / span);
    let src, gentle = null;
    // En vertical las imágenes se mueven igual que en el video de YouTube.
    const moving = F.steady && !visual.clip ? await render.animatedClip(ctx, visual, chunk.part, span) : null;
    if (moving) {
      const from = Math.max(0, Math.min(p0 * span, (await media.probe(moving)).duration - length - 0.05));
      src = '[' + add(['-ss', from.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', moving]) + ':v]fps=' + FPS + ',scale=' + box.w + ':' + box.h + ':force_original_aspect_ratio=increase,crop=' + box.w + ':' + box.h + ',setsar=1';
    } else if (visual.clip) {
      const c = visual.crop, into = (p0 * span) % Math.max(0.3, visual.duration || 4);
      src = '[' + add(['-stream_loop', '-1', '-ss', into.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', visual.clip]) + ':v]fps=' + FPS +
        ',crop=iw*' + c.w.toFixed(4) + ':ih*' + c.h.toFixed(4) + ':iw*' + c.x.toFixed(4) + ':ih*' + c.y.toFixed(4) + ',scale=' + box.w + ':' + box.h + ':force_original_aspect_ratio=increase,crop=' + box.w + ':' + box.h + ',setsar=1';
    } else if (render.GENTLE.includes(chunk.part.effect)) {
      gentle = await render.gentleLayer({ effect: chunk.part.effect, w: box.w, h: box.h, x: box.x, y: box.y, offset: p0 * span, fromRight: true, dir: ctx.temp, add, still, tag: String(n) });
      src = still(visual.still, gentle.filter);
      if (gentle.prefix) { graph.push(src + '[raw' + n + ']', gentle.prefix.shine); src = '[raw' + n + '][sh' + n + ']' + gentle.prefix.over; }
    } else src = '[' + add(['-i', visual.still]) + ':v]' + render.cameraMove(chunk.part.effect, box.w, box.h, p0, p1, chunk.frames, n, chunk.part.intensity);
    let label = 'ph' + n;
    let x = box.x, y = box.y;
    if (p.shape === 'round') {
      graph.push(src + ',format=yuva420p[phc' + n + ']', still(await graphics.mask(root, box.w, box.h, R), 'format=gray,scale=' + box.w + ':' + box.h) + '[phm' + n + ']', '[phc' + n + '][phm' + n + ']alphamerge[' + label + ']');
    } else if (p.frame || p.tilt) {
      const b = 16;
      graph.push(src + ',pad=iw+' + 2 * b + ':ih+' + 2 * b + ':' + b + ':' + b + ':white,format=rgba' + (p.tilt ? ',rotate=' + (p.tilt * Math.PI / 180).toFixed(5) + ':ow=rotw(' + (p.tilt * Math.PI / 180).toFixed(5) + '):oh=roth(' + (p.tilt * Math.PI / 180).toFixed(5) + '):c=none' : '') + '[' + label + ']');
      const grow = p.tilt ? Math.round(Math.abs(Math.sin(p.tilt * Math.PI / 180)) * (box.w + box.h) / 2) : 0;
      x -= b + grow; y -= b + grow;
    } else graph.push(src + '[' + label + ']');
    // Efecto suave: la foto (ya con su forma) entra fundiéndose.
    if (gentle?.after) { graph.push('[' + label + ']format=yuva420p' + gentle.after + '[' + label + 'f]'); label += 'f'; }
    // Entrada suave en vertical/cuadrado: misma animación, desplazada con la foto.
    const gx = gentle && gentle.x !== String(box.x) ? gentle.x.replace(String(box.x), String(x)) : x;
    const gy = gentle && gentle.y !== String(box.y) ? gentle.y.replace(String(box.y), String(y)) : y;
    graph.push('[' + last + '][' + label + ']overlay=x=' + gx + ':y=' + gy + ':shortest=0[l' + n + ']');
    last = 'l' + n++;
  };
  const layerPresenter = async () => {
    const p = spec.presenter;
    if (!p) return;
    const w = even(p.w), h = even(p.h);
    const src = presenterSource(w, h, p.zoom, p.dim, p.punch ? 1 + (Math.min(1.5, Math.max(1, Number(chunk.part.punch) || 1)) - 1) * 0.5 : 1);
    if (p.shape === 'round' || p.shape === 'circle') {
      graph.push(src + ',format=yuva420p[pv' + n + ']', still(await graphics.mask(root, w, h, p.shape === 'circle' ? Math.floor(w / 2) : R), 'format=gray,scale=' + w + ':' + h) + '[pm' + n + ']', '[pv' + n + '][pm' + n + ']alphamerge[pr' + n + ']');
      graph.push('[' + last + '][pr' + n + ']overlay=' + Math.round(p.x) + ':' + Math.round(p.y) + ':eof_action=repeat[l' + n + ']');
    } else {
      graph.push(src + '[pr' + n + ']', '[' + last + '][pr' + n + ']overlay=' + Math.round(p.x) + ':' + Math.round(p.y) + ':eof_action=repeat[l' + n + ']');
    }
    last = 'l' + n++;
  };
  if (spec.order === 'presenter') { await layerPresenter(); await layerPhoto(); }
  else { await layerPhoto(); await layerPresenter(); }
  // Subtítulos (los mismos del video), fuera de las zonas que tapan los botones.
  const subs = ctx.subtitles(section);
  if (subs) {
    const name = 'sub-' + format + '-' + ctx.counter++ + '.ass';
    const st = project.settings.subtitles;
    fs.writeFileSync(path.join(temp, name), captions.ass(subs, { ...st, position: 'bottom', size: Math.round((st.size || 58) * F.subs.scale), marginV: spec.subs ? H - spec.subs : F.subs.marginV, marginH: F.subs.marginH }, W, H,
      { from: chunk.srcStart, to: chunk.srcStart + length }), 'utf8');
    graph.push('[' + last + ']ass=' + name + '[subs]');
    last = 'subs';
  }
  if (F.brand) { graph.push(still(await graphics.brandMark(root), 'format=yuva420p') + '[marca]', '[' + last + '][marca]overlay=' + F.brand.x + ':' + F.brand.y + '[conmarca]'); last = 'conmarca'; }
  // Llamados a la acción, más pequeños y en su zona segura.
  for (const [i, cta] of F.cta.move ? ctas.entries() : []) {
    // Igual que en YouTube: entra deslizándose, se «pulsa» a los 2,2 s y sale.
    const a = cta.localStart, b = cta.localEnd, x = '\'' + F.cta.x + '-' + W + '*(max(0,1-(t-(' + a.toFixed(3) + '))/0.35)+max(0,(t-(' + (b - 0.35).toFixed(3) + '))/0.35))\'';
    for (const pressed of cta.type === 'comentar' ? [false] : [false, true]) {
      const tag = i + (pressed ? 'p' : 'n'), card = await graphics.ctaCard(root, pressed ? { type: cta.type, pressed } : { type: cta.type, text: cta.text });
      graph.push(still(card, 'scale=iw*' + F.cta.scale + ':-1') + ',format=rgba[cta' + tag + ']', '[' + last + '][cta' + tag + ']overlay=x=' + x + ':y=' + F.cta.y + ':eval=frame:enable=\'between(t,' + (a + (pressed ? 2.2 : 0)).toFixed(3) + ',' + b.toFixed(3) + ')\'[ctal' + tag + ']');
      last = 'ctal' + tag;
    }
  }
  for (const [i, cta] of F.cta.move ? [] : ctas.entries()) {
    const card = await graphics.ctaCard(root, { type: cta.type, text: cta.text });
    const a = Math.max(0, cta.localStart), b = cta.localEnd;
    graph.push(still(card, 'scale=iw*' + F.cta.scale + ':-1') + ',format=rgba,fade=t=in:st=' + a.toFixed(3) + ':d=0.25:alpha=1,fade=t=out:st=' + Math.max(0, b - 0.3).toFixed(3) + ':d=0.3:alpha=1[cta' + i + ']',
      '[' + last + '][cta' + i + ']overlay=' + F.cta.x + ':' + F.cta.y + ':enable=\'between(t,' + a.toFixed(3) + ',' + b.toFixed(3) + ')\'[ctal' + i + ']');
    last = 'ctal' + i;
  }
  // Memes y textos de reacción, arriba y sin tapar la cara.
  for (const [i, r] of fun.entries()) {
    const a = Math.max(0, r.localStart), b = r.localEnd;
    const enable = ':enable=\'between(t,' + a.toFixed(3) + ',' + b.toFixed(3) + ')\'';
    const meme = r.memeId ? project.memes.find(m => m.id === r.memeId) : null;
    const file = meme && directStore.resolveFile(root, project.id, meme.file);
    if(r.kind==='meme'&&meme&&fs.existsSync(file)){
      const split=r.layout==='split',stacked=format==='tiktok',w=split&&!stacked?even(W/2):W,h=split&&stacked?even(H/2):H;
      const fit='scale='+w+':'+h+':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:black,setsar=1';
      const duration=Math.max(1/FPS,b-a);
      if(meme.kind==='video'){
        const clip=add(['-ss',Math.max(0,-r.localStart).toFixed(3),'-t',(duration+.1).toFixed(3),'-i',file]);
        graph.push('['+clip+':v]fps='+FPS+','+fit+',tpad=stop_mode=clone:stop_duration='+duration.toFixed(3)+',trim=duration='+duration.toFixed(3)+',setpts=PTS-STARTPTS+'+a.toFixed(3)+'/TB[fun'+i+']');
      }else graph.push(still(file,fit)+'[fun'+i+']');
      if(split){
        graph.push(presenterSource(w,h,false,false)+'[funpres'+i+']',
          '['+last+'][funpres'+i+']overlay=0:0:eof_action=pass'+enable+'[funleft'+i+']',
          '[funleft'+i+'][fun'+i+']overlay='+(stacked?'0:'+h:w+':0')+':eof_action=pass'+enable+'[funl'+i+']');
      }else graph.push('['+last+'][fun'+i+']overlay=0:0:eof_action=pass'+enable+'[funl'+i+']');
    } else if (r.kind === 'texto' && r.text) {
      const card = await graphics.reactionCard(root, { text: r.text, seed: r.seed || 0 });
      graph.push(still(card, 'scale=' + Math.round(W * 0.7) + ':-1') + ',format=rgba[fun' + i + ']', '[' + last + '][fun' + i + ']overlay=x=(W-w)/2:y=' + Math.round(H * (format === 'tiktok' ? 0.42 : 0.55)) + enable + '[funl' + i + ']');
    } else continue;
    last = 'funl' + i;
  }
  graph.push('[' + last + ']setsar=1,format=yuv420p[out]');
  await engineLib.encode(ctx, [...inputs, '-filter_complex', graph.join(';'), '-map', '[out]', ...video(quality, chunk.frames)], output, chunk.frames, [W,H], ctx.frameProgress);
}

/** Última exportación final de YouTube y si sigue al día con la edición. */
function sourceExport(root, project) {
  const entry = [...(project.exports || [])].reverse().find(e => e.quality === 'final' && !e.format);
  if (!entry) return { error: 'Primero exporta el MP4 final de YouTube: los otros formatos usan su audio y sus tiempos.' };
  const file = directStore.resolveFile(root, project.id, entry.file);
  if (!fs.existsSync(file)) return { error: 'No se encontró el MP4 de YouTube exportado. Vuelve a exportarlo.' };
  // La edición debe ser la misma que la del MP4 (mismas piezas y mismos fotogramas).
  const now = render.plan(project).pieces;
  const frames = p => p.kind === 'section' ? Layout.pieces(Layout.fill(p.section.layouts, p.section.take.duration), Layout.kept(p.section.cuts, p.section.take.duration)).reduce((n, x) => n + x.frames, 0) : Math.max(1, Math.round(p.duration * FPS));
  const hasMontage=now.some(p=>p.insertions?.length)||entry.pieces?.some(p=>p.kind==='meme');
  const same = hasMontage ? entry.fingerprint===require('./direct-rhythm.cjs').fingerprint(project) : entry.pieces?.length === now.length && now.every((p, i) => entry.pieces[i].kind === p.kind && Math.abs(Math.round(entry.pieces[i].duration * FPS) - frames(p)) <= 1);
  if (!same) return { error: 'La edición cambió desde el último MP4 de YouTube. Exporta otra vez el MP4 final y luego los otros formatos.', entry };
  return { entry, file };
}

/** Exporta los formatos pedidos (TikTok, Facebook) desde el MP4 final de YouTube. */
async function exportFormats(root,id,options={},media=require('./media.cjs')){
  const signal=options.signal||new AbortController().signal,send=options.send||(()=>{});
  const engine=await engineLib.select(media,options.quality||'final',options.mode,signal,send);
  try{return await exportFormatsOnce(root,id,{...options,signal,send,engine},media);}
  catch(error){if(signal.aborted||error.code!=='RENDER_HARDWARE_FAILED')throw error;const diagnostics=[...(engine.diagnostics||[]),'Fallo durante la exportación: '+String(error.message).slice(-350),'Se reinicia con CPU.'];send({stage:'prepare',percent:0,message:'La GPU falló; reiniciando con CPU compatible',retrying:true,diagnostics});return exportFormatsOnce(root,id,{...options,signal,send,engine:{...engineLib.profile('safe'),diagnostics}},media);}
  finally{try{engineLib.prune(root,engineLib.cacheLimit(),true)}catch{}}
}
async function exportFormatsOnce(root, id, { formats = ['tiktok', 'facebook'], quality = 'final', signal = new AbortController().signal, send = () => {}, engine } = {}, media = require('./media.cjs')) {
  let project = directStore.read(root, id);
  const src = sourceExport(root, project);
  if (src.error) throw Error(src.error);
  directStore.ensureSpace(root, 1.5 * 1024 * 1024 * 1024);
  const { entry, file: source } = src;
  const results = [];
  // El vertical de los semilargos va directo al contenido: sin intro, sin ending y sin pantalla final.
  const direct = formats.every(f => FORMATS[f]?.steady), body = direct ? entry.pieces.filter(p => p.kind === 'section' || p.semi) : entry.pieces, duration = direct ? body.reduce((n, p) => n + p.duration, 0) : entry.duration;
  const perFormatFrames = body.reduce((n, p) => n + Math.max(1, Math.round(p.duration * FPS)), 0);
  const allFrames = perFormatFrames * formats.length;
  engine.scheduler=engineLib.createScheduler(engine);
  for (const [fi, format] of formats.entries()) {
    if (!FORMATS[format]) continue;
    const F = FORMATS[format];
    const temp = media.temporary(root);
    const ctx = { root, project, media, signal, format, temp, quality, source, counter: 0, engine,
      subtitles: section => project.settings.subtitles.enabled && project.settings.subtitles.burn && section.transcript?.takeId === section.take.id ? section.transcript.words : null };
    try {
      const files = [];
      const overrides = project.formats?.[format]?.overrides || {};
      const history = [], slotsBySection=new Map();
      const outputStarts = {};
      for (const p of entry.pieces) if (p.kind === 'section' && outputStarts[p.sectionId]===undefined) outputStarts[p.sectionId] = p.start;
      const plannedCtas = auto.plannedCtas(project, outputStarts);
      let completedFrames = 0, cpuAt=Date.now(),cpuBase=engineLib.cpuSample(),cpuLoad=null;
      const progress = (label, key, frame = 0, maximum = 0, cached=false) => {
        if(Date.now()-cpuAt>=1000){const next=engineLib.cpuSample();cpuLoad=engineLib.cpuPercent(cpuBase,next);cpuBase=next;cpuAt=Date.now();}
        const renderedFrames = fi * perFormatFrames + Math.min(perFormatFrames, completedFrames + Math.min(frame, maximum));
        const workPercent = Math.min(94, 94 * renderedFrames / Math.max(1, allFrames));
        send({ stage: 'formats', format, percent: Math.round(workPercent), workPercent, renderedFrames, totalFrames: allFrames, progressKey: key, monitored: true, message: label, ...engineLib.monitor(root,engine),cacheHit:cached,cpuPercent:cpuLoad });
      };
      for (const [pi, piece] of body.entries()) {
        if (piece.kind !== 'section') {
          const label = F.name + ' · ' + ({ transition: 'cartela', clip: 'intro/ending', endscreen: 'pantalla final' }[piece.kind] || piece.kind);
          const maximum = Math.max(1, Math.round(piece.duration * FPS)), key = format + ':' + pi;
          progress(label, key);
          ctx.frameProgress = (frame,cached) => progress(label + ' · ' + frame + '/' + maximum + ' fotogramas', key, frame, maximum,cached);
          const out = path.join(temp, 'f' + files.length + '.mp4');
          completedFrames += await reframe(ctx, piece, out);
          files.push(out);
          continue;
        }
        const section = project.sections.find(s => s.id === piece.sectionId);
        const ranges = Layout.kept(section.cuts, section.take.duration);
        if(!slotsBySection.has(section.id))slotsBySection.set(section.id,slots(project, section, format, history, overrides));
        const allChunks=slotsBySection.get(section.id);
        const chunks=piece.baseStart===undefined?allChunks:memeTimeline.sliceChunks(allChunks,piece.baseStart,piece.duration);
        const ctas = (plannedCtas[section.id] || []).map(c => { const s = Layout.mapTime(ranges, c.start); return { ...c, outStart: s, outEnd: s + (c.end - c.start) }; });
        const fun = (section.reactions || []).filter(r => r.enabled !== false && ranges.some(x => r.start >= x.start && r.start < x.end))
          .map((r, i) => { const s = Layout.mapTime(ranges, r.start); return { ...r, seed: i + section.number, outStart: s, outEnd: s + r.length }; });
        const activeFrames=new Map(),total=chunks.reduce((n,x)=>n+x.frames,0);
        const outputs=await engineLib.batch(chunks,engine.scheduler,async (chunk,ci)=>{
          const label=F.name+' · «'+section.title+'» '+(ci+1)+'/'+chunks.length,key=format+':'+pi+':'+ci;
          const out=path.join(temp,'f'+(files.length+ci)+'.mp4'),localTemp=path.join(temp,'chunk-'+(files.length+ci));
          fs.mkdirSync(localTemp,{recursive:true});
          let reused=false;
          const report=(frame,cached=false)=>{
            reused ||= cached;activeFrames.set(ci,frame);
            progress(label+' · '+frame+'/'+chunk.frames+' fotogramas',key,[...activeFrames.values()].reduce((n,x)=>n+x,0),total,reused);
          };
          report(0);
          const len=chunk.frames/FPS,a=chunk.outStart;
          const local=list=>list.filter(x=>x.outEnd>a&&x.outStart<a+len).map(x=>({...x,localStart:x.outStart-a,localEnd:Math.min(len,x.outEnd-a)}));
          await renderChunk({...ctx,temp:localTemp,counter:0,frameProgress:report},section,chunk,out,{ctas:local(ctas),fun:local(fun)});
          report(chunk.frames);engine.scheduler.record(chunk.frames,reused);return out;
        });
        files.push(...outputs);completedFrames+=total;
      }
      ctx.frameProgress = null;
      send({ stage: 'mux', format, percent: Math.round((fi + 1) / formats.length * 94), message: F.name + ' · uniendo y poniendo el audio' });
      const list = path.join(temp, 'lista.txt');
      fs.writeFileSync(list, files.map(f => "file '" + f.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
      const silent = path.join(temp, 'video.mp4');
      await engineLib.finalStage(media,['-f','concat','-safe','0','-i',list,'-c','copy',silent],signal,duration,()=>{});
      const relative = entry.file.replace(/\.mp4$/i, '') + '-' + format + '.mp4';
      const destination = directStore.resolveFile(root, id, relative);
      const partial = destination.replace(/\.mp4$/, '.parcial.mp4');
      // El audio es el del MP4 de YouTube, sin tocar: voz, música, efectos y memes idénticos.
      const cut = body.length < entry.pieces.length, runs = [];
      if (cut) for (const p of body) { const last = runs.at(-1); if (last && Math.abs(last.end - p.start) < 0.001) last.end = p.start + p.duration; else runs.push({ start: p.start, end: p.start + p.duration }); }
      const trim = runs.map((r, i) => '[1:a]atrim=start=' + r.start.toFixed(5) + ':end=' + r.end.toFixed(5) + ',asetpts=N/SR/TB,afade=t=in:d=0.01,afade=t=out:st=' + (r.end - r.start - 0.01).toFixed(4) + ':d=0.01[r' + i + ']').join(';') + ';' + runs.map((_, i) => '[r' + i + ']').join('') + 'concat=n=' + runs.length + ':v=0:a=1[aud]';
      await engineLib.finalStage(media,['-i',silent,'-i',source,...(cut ? ['-filter_complex',trim,'-map','0:v:0','-map','[aud]','-c:v','copy','-c:a','aac','-b:a','192k'] : ['-map','0:v:0','-map','1:a:0','-c','copy']),'-t',duration.toFixed(4),'-movflags','+faststart',partial],signal,duration,()=>{});
      const info = await media.probe(partial);
      if (info.width !== F.w || info.height !== F.h || !info.hasAudio || Math.abs(info.duration - duration) > 0.6) {
        throw Error('La verificación del MP4 de ' + F.name + ' falló (' + info.width + '×' + info.height + ', ' + info.duration.toFixed(1) + ' s)');
      }
      fs.renameSync(partial, destination);
      results.push({ format, file: relative, at: new Date().toISOString(), duration: info.duration, width: info.width, height: info.height, size: fs.statSync(destination).size, from: entry.file, quality, resourceUsage:entry.resourceUsage||[] });
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  const latest = directStore.read(root, id);
  latest.formats ||= {};
  for (const r of results) {
    latest.formats[r.format] ||= {};
    latest.formats[r.format].last = r;
  }
  directStore.write(root, latest);
  send({ stage: 'done', percent: 100, message: 'Formatos listos' });
  return results;
}

/** Cambiar a mano la composición de un bloque (solo en ese formato). null = volver a automático. */
function setOverride(root, id, format, key, comp) {
  if (!FORMATS[format]) throw Error('Formato desconocido');
  const project = directStore.read(root, id);
  project.formats ||= {};
  project.formats[format] ||= {};
  const map = { ...(project.formats[format].overrides || {}) };
  if (comp && CATALOG[format][comp]) map[String(key).slice(0, 80)] = comp; else delete map[key];
  project.formats[format].overrides = map;
  directStore.write(root, project);
  return project;
}

/** Fotograma de un bloque para verlo antes de exportar (JPG en base64). */
async function still(root, id, format, key, media = require('./media.cjs')) {
  const project = directStore.read(root, id);
  const piece = render.plan(project).pieces.find(p => p.kind === 'section' && String(key).startsWith(p.section.id + '#'));
  if (!piece) throw Error('Bloque no encontrado');
  // Mismo historial que en el video: se recorre desde el principio.
  const history = [];
  let found = null;
  for (const p of render.plan(project).pieces.filter(x => x.kind === 'section')) {
    const list = slots(project, p.section, format, history, project.formats?.[format]?.overrides || {});
    if (p === piece || p.section.id === piece.section.id) { found = list.filter(c => c.key === key); break; }
  }
  if (!found?.length) throw Error('Bloque no encontrado');
  const mid = found[Math.floor(found.length / 2)];
  const temp = media.temporary(root);
  try {
    const ctx = { root, project, media, signal: new AbortController().signal, format, temp, quality: 'draft', counter: 0, subtitles: () => null };
    const one = { ...mid, frames: 1, srcStart: mid.srcStart + (mid.frames / FPS) / 2 };
    const out = path.join(temp, 'frame.mp4');
    await renderChunk(ctx, piece.section, one, out);
    const jpg = path.join(temp, 'frame.jpg');
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', out, '-frames:v', '1', '-vf', 'scale=-2:480', '-q:v', '4', jpg]);
    return 'data:image/jpeg;base64,' + fs.readFileSync(jpg).toString('base64');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

module.exports = { FORMATS, CATALOG, SLOT, choose, cropLoss, photoFits, slots, plan, options, exportFormats, sourceExport, setOverride, still, fitInside, reframe };
