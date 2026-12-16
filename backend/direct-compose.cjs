'use strict';
/**
 * Compositor por imagen (videos largos directos).
 *
 * Elige la composición de cada foto mirando la propia foto:
 *  1. Su forma (cuadrada, horizontal o vertical): la foto se ve entera, sin recortes.
 *  2. Dónde está lo importante (texto, caras, escudos): un mapa de detalle de 20 × 20
 *     calculado una vez por imagen. El presentador nunca se pone encima de eso.
 *  3. Variedad: aunque haya dos fotos iguales seguidas, la composición cambia
 *     (no se repite la anterior y se reparten todas las de la forma).
 * Solo toca bloques automáticos sin componer: lo que el usuario eligió a mano no se mueve.
 */
const L = require('../renderer/direct-layout.js');

const GRID = 20;
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const CUTTING = ['B', 'C', 'D'];
const SMALL = ['S2', 'H1', 'V3']; // presentador pequeño en una esquina: se prueba cada esquina
const CORNERS = ['br', 'bl', 'tr', 'tl'];

/** Mapa de detalle de una imagen (texto y caras tienen muchos bordes; cielo y césped, pocos). */
async function focusMap(file) {
  const sharp = require('sharp');
  const N = 200;
  const { data } = await sharp(file, { limitInputPixels: 120e6 }).rotate().resize(N, N, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => (Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))) * 3;
  const grey = (x, y) => { const i = at(x, y); return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
  const cell = N / GRID;
  const edges = new Array(GRID * GRID).fill(0), color = new Array(GRID * GRID).fill(0);
  // Color medio de la foto: lo que se aparta mucho de él (un mapa amarillo, un escudo) también es importante.
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < data.length; i += 3) { mr += data[i]; mg += data[i + 1]; mb += data[i + 2]; }
  const n = data.length / 3; mr /= n; mg /= n; mb /= n;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = Math.floor(y / cell) * GRID + Math.floor(x / cell), i = at(x, y);
    edges[c] += Math.abs(grey(x + 1, y) - grey(x - 1, y)) + Math.abs(grey(x, y + 1) - grey(x, y - 1));
    const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
    color[c] += Math.hypot(data[i] - mr, data[i + 1] - mg, data[i + 2] - mb) * (0.4 + 0.6 * (mx ? (mx - mn) / mx : 0));
  }
  // Se resta el «ruido» común (texturas como el público o el césped) para que destaque lo distinto.
  const lift = list => {
    const sorted = [...list].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.3)];
    const up = list.map(v => Math.max(0, v - floor)), max = Math.max(1e-9, ...up);
    return up.map(v => v / max);
  };
  const e = lift(edges), k = lift(color);
  const mixed = e.map((v, i) => Math.max(v, 0.85 * k[i]));
  return mixed.map(v => DIGITS[Math.round(35 * v)]).join('');
}

const parsed = new Map();
function parseFocus(text) {
  if (typeof text !== 'string' || text.length !== GRID * GRID) return null;
  if (!parsed.has(text)) parsed.set(text, [...text].map(c => Math.max(0, DIGITS.indexOf(c)) / 35));
  return parsed.get(text);
}

/** Sin mapa todavía: se supone lo importante en el centro. */
const CENTER = Array.from({ length: GRID * GRID }, (_, i) => {
  const x = (i % GRID + 0.5) / GRID - 0.5, y = (Math.floor(i / GRID) + 0.5) / GRID - 0.5;
  return Math.exp(-(x * x + y * y) / 0.08);
});

/** Peso de lo importante dentro de un rectángulo (coordenadas 0–1 de la imagen completa). */
function weigh(map, r) {
  let sum = 0, peak = 0;
  for (let i = 0; i < map.length; i++) {
    const cx = (i % GRID) / GRID, cy = Math.floor(i / GRID) / GRID, s = 1 / GRID;
    const ox = Math.max(0, Math.min(cx + s, r.x + r.w) - Math.max(cx, r.x));
    const oy = Math.max(0, Math.min(cy + s, r.y + r.h) - Math.max(cy, r.y));
    const part = (ox * oy) / (s * s);
    if (part <= 0) continue;
    sum += map[i] * part;
    if (part > 0.3) peak = Math.max(peak, map[i]);
  }
  return { sum, peak };
}

function candidates() {
  const list = [];
  for (const o of L.choices('cuadrada')) {
    if (SMALL.includes(o.layout)) for (const corner of CORNERS) list.push({ layout: o.layout, side: o.side, corner });
    else list.push({ layout: o.layout, side: o.side, corner: 'br' });
  }
  return list;
}
const CANDIDATES = candidates();

/** Cuánto tapa el presentador de lo importante de la foto (0 = nada, 1 = todo). */
function covered(box, map, crop) {
  const p = box.presenter, im = box.image;
  if (!p || !im) return { frac: 0, peak: 0 };
  // Con un margen de seguridad alrededor del presentador: tampoco debe quedar pegado al texto.
  const pad = 40, pw = (p.w || p.size) + 2 * pad, ph = (p.h || p.size) + 2 * pad, px = p.x - pad, py = p.y - pad;
  const x0 = Math.max(px, im.x), y0 = Math.max(py, im.y), x1 = Math.min(px + pw, im.x + im.w), y1 = Math.min(py + ph, im.y + im.h);
  if (x1 <= x0 || y1 <= y0) return { frac: 0, peak: 0 };
  // Del rectángulo en pantalla a la parte recortada de la foto y de ahí a la foto completa.
  const u = (x0 - im.x) / im.w, v = (y0 - im.y) / im.h, uw = (x1 - x0) / im.w, vh = (y1 - y0) / im.h;
  const region = { x: crop.x + u * crop.w, y: crop.y + v * crop.h, w: uw * crop.w, h: vh * crop.h };
  const all = weigh(map, crop), hit = weigh(map, region);
  return { frac: all.sum > 0 ? hit.sum / all.sum : 0, peak: all.peak > 0 ? hit.peak / all.peak : 0 };
}

/** Puntuación de una composición para una foto, teniendo en cuenta las anteriores. */
function score(c, { ratio, map, crop }, recent, uses) {
  const box = L.boxes(c, true, ratio);
  if (!box.image) return -Infinity;
  const area = (box.image.w * box.image.h) / (L.W * L.H);
  let s = Math.sqrt(area);
  if (area < 0.2) s -= 0.5; // la foto quedaría muy pequeña
  if (box.presenter) {
    s += 0.35; // es tu video: mejor si sales
    const cov = covered(box, map, crop);
    // Encima de la foto solo si esa esquina está realmente vacía.
    if (cov.frac > 0.002) s -= (cov.frac > 0.02 ? 0.4 : 0.15) + 3.2 * cov.frac + (cov.peak > 0.45 ? 0.9 : 0);
  }
  // La foto se ve mejor en las composiciones de su forma.
  if (L.familyOfLayout(c.layout) !== L.familyOf(ratio)) s -= 0.45;
  const [a, b] = recent;
  if (a) {
    // La misma composición seguida no; en espejo (tú al otro lado) cuenta como un cambio menor.
    if (a.layout === c.layout) s -= a.side === c.side && a.corner === c.corner ? 1.7 : 0.6;
    if (!box.presenter && a.solo) s -= 0.4;
  }
  if (b && b.layout === c.layout) s -= 0.4;
  s -= 0.1 * (uses[c.layout] || 0);
  // Variar también el lado y la esquina del presentador entre usos de la misma composición.
  s -= 0.12 * (uses[c.layout + '|' + c.side + '|' + c.corner] || 0);
  return { s, solo: !box.presenter };
}

/** La mejor composición para una foto. */
function choose(image, block, recent = [], uses = {}) {
  const crop = L.cropOf(block.crop || image.crop);
  const ratio = L.cropRatio(image.width, image.height, block.crop || image.crop);
  const map = parseFocus(image.focus) || CENTER;
  let best = null;
  for (const c of CANDIDATES) {
    const r = score(c, { ratio, map, crop }, recent, uses);
    if (r !== -Infinity && (!best || r.s > best.s + 1e-9)) best = { ...c, s: r.s, solo: r.solo };
  }
  return best;
}

/**
 * Compone los bloques automáticos con foto que aún no tienen composición propia.
 * `composed: true` = ya elegida con el mapa de la foto; 'aprox' = sin mapa todavía (se rehace al tenerlo).
 */
function composeList(images, layouts) {
  const byId = new Map((images || []).map(i => [i.id, i]));
  const recent = [];
  const uses = {};
  let changed = false;
  const out = [...layouts].sort((a, b) => a.start - b.start).map(l => {
    const image = l.imageId && L.usesImage(l.layout) ? byId.get(l.imageId) : null;
    if (!image) return l;
    let next = l;
    // Las composiciones antiguas (B, C, D) recortaban la foto para llenar su hueco: se cambian siempre, también si eran a mano.
    if(image.source?.graphic&&l.source==='auto'){const next={...l,layout:'H2',composed:true,effect:'aparecer'};if(l.layout!=='H2'||l.composed!==true||l.effect!=='aparecer')changed=true;return next;}
    const pending = CUTTING.includes(l.layout) || (l.source === 'auto' && (!l.composed || (l.composed === 'aprox' && parseFocus(image.focus))));
    if (pending) {
      const pick = choose(image, l, recent, uses);
      if (pick) {
        next = { ...l, layout: pick.layout, side: pick.side, corner: pick.corner, scale: 1, offsetX: 0, offsetY: 0, composed: parseFocus(image.focus) ? true : 'aprox' };
        changed = true;
      }
    }
    const box = L.boxes(next, true, L.cropRatio(image.width, image.height, next.crop || image.crop));
    recent.unshift({ layout: next.layout, side: next.side || 'left', corner: next.corner || 'br', solo: !box.presenter });
    recent.length = Math.min(recent.length, 2);
    uses[next.layout] = (uses[next.layout] || 0) + 1;
    const where = next.layout + '|' + (next.side || 'left') + '|' + (next.corner || 'br');
    uses[where] = (uses[where] || 0) + 1;
    return next;
  });
  return { layouts: out, changed };
}

/**
 * Los efectos que agrandan la foto (acercar, alejar, paneos) sacaban de cuadro lo importante.
 * Se cambian por los suaves, que la dejan entera, alternándolos para que no se repitan seguidos.
 */
const ZOOMS = ['in', 'out', 'pan', 'pan-r'];
// Los que se cambian por uno suave: los de zoom y «profundidad 2.5D» (sin acercar ya no se movía).
const REPLACED = [...ZOOMS, 'profundidad'];
const GENTLE = ['aparecer', 'deslizar', 'brillo'];
function gentleEffects(layouts) {
  let changed = false, prev = null, k = 0;
  const out = [...layouts].sort((a, b) => a.start - b.start).map(l => {
    if (!l.imageId || !L.usesImage(l.layout)) return l;
    let effect = l.effect;
    if (REPLACED.includes(effect) || !effect) {
      effect = GENTLE[k++ % GENTLE.length];
      if (effect === prev) effect = GENTLE[k++ % GENTLE.length];
      changed = true;
    }
    prev = effect;
    return effect === l.effect ? l : { ...l, effect };
  });
  return { layouts: out, changed };
}

module.exports = { CUTTING, ZOOMS, REPLACED, GENTLE, gentleEffects, focusMap, parseFocus, choose, composeList, covered, GRID, CANDIDATES };
