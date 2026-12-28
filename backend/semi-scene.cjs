'use strict';
/**
 * Videos semilargos · dibujo de cada momento, en horizontal y en vertical.
 *
 * Recibe la escena que eligió semi-director.cjs y arma el filtro de FFmpeg. Las capas (overlays, marcos, luces)
 * se dibujan una vez como PNG y se reutilizan: por eso lo nuevo casi no alarga la exportación.
 * Reglas fijas: la marca siempre libre, los subtítulos nunca bajo un overlay y tu cara nunca tapada.
 */
const fs = require('node:fs'), path = require('node:path');
const Layout = require('../renderer/direct-layout.js');
const ds = require('./direct-store.cjs'), graphics = require('./direct-graphics.cjs'), captions = require('./direct-captions.cjs'), story = require('./story-cards.cjs');
const director = require('./semi-director.cjs'), formats = require('./semi-formats.cjs'), entrance = require('./semi-entrance.cjs'), finale = require('./semi-final.cjs'), stages = require('./semi-scenes.cjs'), marcos = require('./semi-frames.cjs'), emblems = require('./semi-emblems.cjs');
const { kitOf } = require('./anime-scene.cjs');
const { FPS } = Layout;
const GOLD = '#f2d79f', DEEP = '#d4b15f', INK = '#0b1610', SOFT = '#b7cfc0';
const HEAD = "'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif", BODY = "'Segoe UI','Inter','Arial',sans-serif";
const even = n => Math.max(2, Math.round(n / 2) * 2), esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const FORMATS = { ancho: { w: 1920, h: 1080 }, vertical: { w: 1080, h: 1920 } };

// ── Dónde va cada cosa ──
/** Cajas de una composición. `zone`: dónde puede ir el overlay; `center`: va centrado en ella (si no, abajo). */
function boxes(comp, orient, ratio, ov, flip = false, fill = 0) {
  const big = ov && director.BIG.includes(ov.kind); if (director.framed(comp)) return marcos.boxes(comp, orient);
  if (orient === 'vertical') {
    const top = { x: 60, y: 230, w: 960, h: 630 }, you = { x: 40, y: 1096, w: 1000, h: 770, r: 28 };
    if (comp === 'escena') return { you, subs: 1050, zone: top };
    if (comp === 'panel') { const p = inside({ x: 40, y: 226, w: 1000, h: ratio < 0.95 ? 660 : 580 }, ratio), y = p.y + p.h; return { photo: { ...p, y: 226, r: 26 }, subs: 1500, zone: { x: 60, y: 226 + p.h + 36, w: 960, h: 1310 - 226 - p.h - 36 }, center: true }; }
    if (comp === 'duo') return { photo: { x: 40, y: 226, w: 1000, h: 530, r: 26 }, side: { x: 40, y: 780, w: 1000, h: 530, r: 26 }, cover: true, subs: 1500, zone: { x: 60, y: 226, w: 960, h: 510 } };
    // Un dibujo de impacto llena el celular; los demás dibujos, casi toda la pantalla.
    if (comp === 'foto' && !big && fill) return { photo: fill === 2 ? { x: 0, y: 0, w: 1080, h: 1920 } : { x: 0, y: 240, w: 1080, h: 1080 }, cover: true, subs: 1490, zone: { x: 60, y: 1000, w: 960, h: 290 } };
    if (comp === 'foto' && !big) { const p = inside({ x: 30, y: 300, w: 1020, h: 1000 }, ratio); return { photo: { x: 30, y: 300, w: 1020, h: 1000 }, subs: Math.min(1490, p.y + p.h + 200), zone: { x: 60, y: p.y, w: 960, h: p.h - 24 } }; }
    if (ratio < 0.95) return { photo: { x: 40, y: 220, w: 1000, h: 820 }, you: { x: 40, y: 1256, w: 1000, h: 620, r: 28 }, subs: 1220, zone: { x: 60, y: 240, w: 960, h: 780 }, center: big };
    return { photo: { x: 0, y: 226, w: 1080, h: 640 }, you, subs: 1050, zone: top, center: big };
  }
  const low = { x: 70, y: 560, w: 940, h: 290 };
  if (comp === 'escena') return { subs: 1010, zone: low };
  // Foto y dato, uno al lado del otro. Dos fotos: la segunda entra un instante después.
  if (comp === 'panel') { const tall = ratio < 0.95, w = tall ? 620 : 960, photo = { x: flip ? 1860 - w : 60, y: 150, w, h: 710, r: 26 }; return { photo, subs: 1010, zone: flip ? { x: 80, y: 170, w: 1740 - w, h: 670 } : { x: w + 100, y: 170, w: 1740 - w, h: 670 }, center: true }; }
  if (comp === 'duo') return { photo: { x: 60, y: 150, w: 885, h: 710, r: 26 }, side: { x: 975, y: 150, w: 885, h: 710, r: 26 }, cover: true, subs: 1010, zone: { x: 90, y: 560, w: 820, h: 280 } };
  if (comp === 'grafico') return { photo: { x: 0, y: 0, w: 1920, h: 1080 }, subs: 1010, zone: low };
  if (comp === 'pip') return { photo: { x: 0, y: 0, w: 1920, h: 1080 }, you: { x: ov ? 1560 : 60, y: 540, w: 300, h: 300, r: 150 }, subs: 1010, zone: low };
  if (comp === 'izquierda') return { photo: ratio < 0.95 ? { x: 200, y: 60, w: 800, h: 800, r: 26 } : { x: 60, y: 150, w: 1160, h: 710, r: 26 }, you: { x: 1280, y: 220, w: 580, h: 580, r: 40 }, subs: 1010, zone: { x: 90, y: 560, w: 860, h: 280 } };
  if (comp === 'derecha') return { photo: ratio < 0.95 ? { x: 900, y: 60, w: 560, h: 800, r: 26 } : { x: 700, y: 150, w: 1160, h: 710, r: 26 }, you: { x: 60, y: 220, w: 580, h: 580, r: 40 }, subs: 1010, zone: { x: 730, y: 560, w: 860, h: 280 } };
  return { photo: { x: 0, y: 0, w: 1920, h: 1080 }, subs: 1010, zone: big ? { x: 200, y: 170, w: 1520, h: 660 } : low, center: big };
}
const inside = (b, ratio) => { let w = b.w, h = b.w / ratio; if (h > b.h) { h = b.h; w = h * ratio; } return { ...b, x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w: even(w), h: even(h) }; };

// ── Overlays ──
const text = (x, y, size, value, { fill = '#fff', anchor = 'start', body = false, extra = '' } = {}) => '<text x="' + x + '" y="' + y + '" font-family="' + (body ? BODY : HEAD) + '" font-weight="' + (body ? 700 : 900) + '" font-size="' + size + '" fill="' + fill + '" text-anchor="' + anchor + '"' + extra + '>' + esc(value) + '</text>';
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const HALO = ' stroke="#000" stroke-opacity=".6" stroke-width="10" stroke-linejoin="round" paint-order="stroke"';
const parts = (v, n) => String(v || '').split(/\s*;\s*/).filter(Boolean).slice(0, n);
const plate = (w, h, T) => '<rect width="' + w + '" height="' + h + '" rx="14" fill="' + INK + '" fill-opacity=".93"/><rect width="12" height="' + h + '" rx="6" fill="' + T.b + '"/>';
/** Dibujo de un overlay al ancho pedido: { svg, w, h }. */
const DRAW = {
  ficha(o, W, H, T) {
    const w = Math.min(W, 900), name = story.fit(o.name, 66, w - 90), facts = [o.team, o.fact].filter(Boolean), h = facts.length ? 190 : 128;
    let x = 44; const row = facts.map((f, i) => { const width = story.widthOf(f, 36, true) + 40, out = '<rect x="' + x + '" y="114" width="' + width + '" height="54" rx="8" fill="' + (i ? T.b : '#1f3a2b') + '"/>' + text(x + 20, 153, 36, f, { body: true, fill: i ? INK : '#fff' }); x += width + 14; return x > w ? '' : out; }).join('');
    const fit = Math.min(w, Math.max(story.widthOf(o.name, name) + 90, Math.min(w, x + 30))); return { w: Math.round(fit), h, svg: plate(Math.round(fit), h, T) + text(44, facts.length ? 84 : 86, name, o.name) + row };
  },
  marcador(o, W, H, T) {
    const w = Math.min(W, 960), h = o.foot ? 190 : 138, side = (w - 230) / 2, a = story.fit(o.a, 50, side - 50), b = story.fit(o.b, 50, side - 50);
    return { w, h, svg: '<rect width="' + w + '" height="138" rx="14" fill="' + INK + '" fill-opacity=".95"/><rect x="' + side + '" width="230" height="138" fill="' + T.a + '"/>' + text(side / 2, 86, a, o.a, { anchor: 'middle' }) + text(w - side / 2, 86, b, o.b, { anchor: 'middle' }) + text(w / 2, 101, 88, o.sa + '-' + o.sb, { anchor: 'middle', fill: INK }) + (o.foot ? '<rect x="' + (w / 2 - 250) + '" y="138" width="500" height="50" fill="' + INK + '" fill-opacity=".8"/>' + text(w / 2, 174, story.fit(o.foot, 32, 470, true), o.foot, { anchor: 'middle', body: true, fill: SOFT }) : '') };
  },
  dato(o, W, H, T) {
    const n = story.fit(o.value, 400, W * 0.96), label = story.block(cap(o.label), 110, W * 0.96, 2), top = Math.round(n * 0.82), h = Math.round(top + 26 + label.lines.length * label.size * 1.08 + (o.who ? 66 : 0) + 24);
    return { w: W, h, svg: text(W / 2, top, n, o.value, { anchor: 'middle', fill: T.a, extra: HALO }) + label.lines.map((l, i) => text(W / 2, top + 20 + (i + 1) * label.size * 1.05, label.size, l, { anchor: 'middle', extra: HALO })).join('') + (o.who ? text(W / 2, h - 24, 46, o.who, { anchor: 'middle', body: true, fill: '#e4efe8', extra: HALO }) : '') };
  },
  anio(o, W, H, T) { const n = story.fit(o.now, 380, W * 0.9), h = Math.round(n * 1.02); return { w: W, h, svg: text(W / 2, Math.round(n * 0.82), n, o.now, { anchor: 'middle', fill: '#f6e7c6', extra: HALO }) + '<rect x="' + (W / 2 - 110) + '" y="' + (h - 16) + '" width="220" height="9" rx="4" fill="' + T.b + '"/>' }; },
  linea(o, W, H, T) {
    const w = Math.min(W, 960), years = o.years.split(','), step = (w - 160) / Math.max(1, years.length - 1), at = years.indexOf(o.now), x = i => years.length < 2 ? w / 2 : 80 + i * step, h = o.label ? 214 : 164;
    return { w, h, svg: '<rect width="' + w + '" height="' + h + '" rx="14" fill="' + INK + '" fill-opacity=".93"/><path d="M' + x(0) + ' 62H' + x(years.length - 1) + '" stroke="#3d5a49" stroke-width="8"/><path d="M' + x(0) + ' 62H' + x(at) + '" stroke="' + T.b + '" stroke-width="8"/>' + years.map((y, i) => '<circle cx="' + x(i) + '" cy="62" r="' + (i === at ? 21 : 11) + '" fill="' + (i <= at ? T.b : '#3d5a49') + '"/>' + text(x(i), 134, i === at ? 50 : 32, y, { anchor: 'middle', fill: i === at ? '#fff' : SOFT, body: i !== at })).join('') + (o.label ? text(w / 2, 192, story.fit(o.label, 36, w - 80, true), o.label, { anchor: 'middle', body: true, fill: T.a }) : '') };
  },
  pregunta(o, W, H, T) { const b = story.block(o.text, W > 1200 ? 118 : 92, W * 0.97, H < 500 ? 4 : 5), lh = b.size * 1.12, h = Math.round(b.lines.length * lh + 60); return { w: W, h, svg: b.lines.map((l, i) => text(W / 2, Math.round(b.size + i * lh), b.size, l, { anchor: 'middle', extra: HALO })).join('') + '<rect x="' + (W / 2 - 90) + '" y="' + (h - 20) + '" width="180" height="10" rx="5" fill="' + T.b + '"/>' }; },
  // Pantallas de cada formato: tarjeta de datos, ranking, duelo, barras, pasos y cancha.
  puntos(o, W, H, T) {
    const w = Math.min(W, 940), rows = parts(o.items, 3), title = o.title ? story.fit(o.title, 58, w - 90) : 0, top = title ? 104 : 26, size = Math.min(...rows.map(r => story.fit(r, 46, w - 120, true))), h = top + rows.length * 74 + 18, fit = Math.round(Math.min(w, Math.max(title ? story.widthOf(o.title, title) + 90 : 0, ...rows.map(r => story.widthOf(r, size, true) + 130))));
    return { w: fit, h, svg: plate(fit, h, T) + (title ? text(44, 74, title, o.title, { fill: T.a }) : '') + rows.map((r, i) => '<rect x="44" y="' + (top + i * 74 + 16) + '" width="20" height="20" rx="4" fill="' + T.b + '"/>' + text(86, top + i * 74 + 42, size, r, { body: true })).join('') };
  },
  lista(o, W, H, T) {
    const w = Math.min(W, 940), rows = parts(o.items, 5).map(r => /^(\d{1,2})\s*[·.:-]?\s*(.+)$/.exec(r) || [r, '', r]), top = o.title ? 112 : 10, h = top + rows.length * 100;
    return { w, h, svg: (o.title ? text(w / 2, 78, story.fit(o.title, 76, w * 0.9), o.title, { anchor: 'middle', fill: T.a, extra: HALO }) : '') + rows.map((r, i) => { const y = top + i * 100, first = r[1] === '1'; return '<rect y="' + y + '" width="' + w + '" height="88" rx="14" fill="' + (first ? T.b : INK) + '" fill-opacity=".95"/>' + (first ? '' : '<rect y="' + y + '" width="92" height="88" rx="14" fill="' + T.b + '" fill-opacity=".85"/>') + text(46, y + 63, 54, r[1] || String(i + 1), { anchor: 'middle', fill: INK }) + text(122, y + 60, story.fit(r[2], 46, w - 160), r[2], { fill: first ? INK : '#fff' }); }).join('') };
  },
  duelo(o, W, H, T) {
    const w = Math.min(W, 960), half = w / 2, h = o.va || o.vb ? 470 : 380, side = (x, name, score, value, color, on) => '<rect x="' + x + '" y="92" width="' + (half - 8) + '" height="' + (h - 92) + '" rx="18" fill="' + color + '" fill-opacity="' + (on ? '.96' : '.7') + '"/>' + text(x + half / 2 - 4, 158, story.fit(name, 54, half - 60), name, { anchor: 'middle' }) + text(x + half / 2 - 4, 312, 170, score, { anchor: 'middle' }) + (value ? '<rect x="' + (x + 26) + '" y="348" width="' + (half - 60) + '" height="92" rx="12" fill="#000" fill-opacity=".32"/>' + text(x + half / 2 - 4, 414, story.fit(value, 60, half - 90), value, { anchor: 'middle', fill: on ? '#fff' : '#ffffffb0' }) : '');
    const a = formats.num(o.va || o.sa), b = formats.num(o.vb || o.sb); return { w, h, svg: (o.label ? text(half, 62, story.fit(o.label, 58, w * 0.94), o.label, { anchor: 'middle', extra: HALO }) : '') + side(0, o.a, o.sa || '0', o.va, '#1d5fc4', a >= b) + side(half + 8, o.b, o.sb || '0', o.vb, '#c42b2b', b >= a) + '<circle cx="' + half + '" cy="250" r="42" fill="' + INK + '"/>' + text(half, 264, 40, '–', { anchor: 'middle' }) };
  },
  barras(o, W, H, T) {
    const w = Math.min(W, 960), rows = parts(o.items, 4).map(formats.pair).filter(Boolean), max = Math.max(...rows.map(r => formats.num(r.value)), 1), top = o.label ? 96 : 10, h = top + rows.length * 128;
    return { w, h, svg: (o.label ? text(0, 66, story.fit(o.label, 58, w), o.label, { fill: T.a, extra: HALO }) : '') + rows.map((r, i) => { const y = top + i * 128, len = Math.max(26, (w - 200) * formats.num(r.value) / max); return text(0, y + 38, story.fit(r.name, 40, w * 0.8), r.name, { extra: HALO }) + '<rect y="' + (y + 52) + '" width="' + (w - 200) + '" height="56" rx="10" fill="' + INK + '" fill-opacity=".75"/><rect y="' + (y + 52) + '" width="' + Math.round(len) + '" height="56" rx="10" fill="' + (i ? T.b : T.a) + '" fill-opacity="' + (i ? '.75' : '1') + '"/>' + text(w - 180, y + 100, story.fit(r.value, 62, 180), r.value, { fill: i ? '#fff' : T.a, extra: HALO }); }).join('') };
  },
  pasos(o, W, H, T) {
    const w = Math.min(W, 940), rows = parts(o.items, 5), now = Number(o.now) || 0, h = rows.length * 108;
    return { w, h, svg: '<path d="M46 50V' + (h - 58) + '" stroke="#3a5266" stroke-width="8"/>' + rows.map((r, i) => { const y = i * 108, on = i + 1 === now, past = i + 1 < now; return (on ? '<rect y="' + y + '" width="' + w + '" height="96" rx="48" fill="' + T.b + '"/>' : '<rect x="60" y="' + (y + 8) + '" width="' + (w - 60) + '" height="80" rx="14" fill="' + INK + '" fill-opacity=".85"/>') + '<circle cx="46" cy="' + (y + 48) + '" r="' + (on ? 40 : 34) + '" fill="' + (on ? '#fff' : past ? T.b : '#2a3c4c') + '"/>' + text(46, y + 64, 42, i + 1, { anchor: 'middle', fill: on || past ? INK : '#c3d3e0' }) + text(112, y + 64, story.fit(r, 44, w - 150), r, { fill: on ? INK : '#fff' }); }).join('') };
  },
  cancha(o, W, H, T) {
    const w = Math.min(W, 920), h = Math.round(Math.min(720, H * 1.08)), lines = [o.ataque, o.medio, o.defensa, o.portero].map(x => String(x || '').split(/\s*[,;]\s*/).filter(Boolean).slice(0, 5)), y = [0.13, 0.38, 0.63, 0.86].map(k => Math.round(k * h)), c = 'fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="5"';
    return { w, h, svg: '<rect width="' + w + '" height="' + h + '" rx="22" fill="#17602f"/>' + [0, 2, 4].map(i => '<rect y="' + (i * h / 6) + '" width="' + w + '" height="' + (h / 6) + '" ' + (i ? '' : 'rx="22" ') + 'fill="#fff" fill-opacity=".045"/>').join('') + '<rect x="18" y="18" width="' + (w - 36) + '" height="' + (h - 36) + '" rx="8" ' + c + '/><path d="M18 ' + h / 2 + 'H' + (w - 18) + '" ' + c + '/><circle cx="' + w / 2 + '" cy="' + h / 2 + '" r="74" ' + c + '/><rect x="' + (w / 2 - 170) + '" y="' + (h - 122) + '" width="340" height="104" ' + c + '/><rect x="' + (w / 2 - 170) + '" y="18" width="340" height="104" ' + c + '/>' +
      lines.map((names, r) => names.map((n, i) => { const x = Math.round(w * (i + 0.5) / names.length), size = story.fit(n, 34, w / names.length - 26), nw = story.widthOf(n, size) + 26; return '<circle cx="' + x + '" cy="' + (y[r] - 14) + '" r="25" fill="' + T.a + '" stroke="' + INK + '" stroke-width="5"/><rect x="' + (x - nw / 2) + '" y="' + (y[r] + 18) + '" width="' + nw + '" height="44" rx="8" fill="' + INK + '" fill-opacity=".9"/>' + text(x, y[r] + 52, size, n, { anchor: 'middle' }); }).join('')).join('') + (o.dt ? text(w - 34, h - 36, 28, 'DT: ' + o.dt, { anchor: 'end', body: true, extra: HALO }) : '') };
  }
};
const svg = (w, h, body, defs = '') => '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><defs>' + defs + '</defs>' + body + '</svg>';
/** PNG del overlay ya colocado dentro de su zona. */
async function overlay(root, ov, zone, center, T = { a: GOLD, b: DEEP }, more = {}) {
  if (marcos.DATA[ov.kind]) { const d = await marcos.data(root, ov, zone, T, { moving: false, ...more }); return { file: d.still, ...d }; }
  const d = ov.kind === 'video' ? finale.notice(ov, zone.w, T, finale.uri(root, ov.id), more.orient !== 'vertical') : DRAW[ov.kind](ov, zone.w, zone.h, T), k = Math.min(center ? 1.35 : 1, zone.w / d.w, zone.h / d.h), w = even(d.w * k), h = even(d.h * k), file = await graphics.cached(root, ['semi-ov', 5, center, ov, zone.w, zone.h, T, ...(ov.kind === 'video' ? [more.orient, finale.stamp(root, ov.id)] : [])], () => svg(d.w, d.h, d.svg).replace('width="' + d.w + '" height="' + d.h + '"', 'width="' + w + '" height="' + h + '"'));
  const middle = center || director.BIG.includes(ov.kind);
  return { file, w, h, x: Math.round(zone.x + (middle ? (zone.w - w) / 2 : 0)), y: Math.round(middle ? zone.y + (zone.h - h) / 2 : zone.y + zone.h - h) };
}

// ── Fondos y luces ──
const STAGES = ['estadio', 'luces', 'tunel', 'grafico', 'cesped'];
async function backdrop(root, scene, F) {
  const kit = scene.team && kitOf(scene.team); if (!kit) return graphics.background(root, STAGES[scene.bg % STAGES.length]);
  const [a, b] = kit, w = Math.round(F.w * 1.05), h = Math.round(F.h * 1.05), s = Math.round(w / 9);
  return graphics.cached(root, ['semi-club', 2, kit, w, h], () => svg(w, h, '<rect width="' + w + '" height="' + h + '" fill="' + a + '"/>' + Array.from({ length: 9 }, (_, i) => i % 2 ? '<path d="M' + (i * s * 1.3) + ' 0h' + s + 'l-' + Math.round(h * .35) + ' ' + h + 'h-' + s + 'z" fill="' + b + '" fill-opacity=".55"/>' : '').join('') + '<rect width="' + w + '" height="' + h + '" fill="#04100a" fill-opacity=".5"/><rect width="' + w + '" height="' + h + '" fill="url(#v)"/>', '<radialGradient id="v" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient>'));
}
/** Color del club para los adornos del marco, si se ve bien sobre fondo oscuro. */
const clubTone = team => (kitOf(team) || []).find(c => { const n = parseInt(c.slice(1), 16), y = (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11; return y > 95 && y < 225; }) || null;
const light = (root, name, F) => graphics.cached(root, ['semi-luz', 3, name, F.w, F.h], () => drawLight(name, F));
function drawLight(name, F) {
  const full = fill => '<rect width="' + F.w + '" height="' + F.h + '" fill="' + fill + '"/>';
  if (name === 'bordes') return svg(F.w, F.h, full('url(#g)'), '<radialGradient id="g" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>');
  if (name === 'oro') return svg(F.w, F.h, full('url(#a)') + full('url(#b)'), '<radialGradient id="a" cx="0" cy="0" r=".7"><stop offset="0" stop-color="#ffd27a" stop-opacity=".5"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="1" cy="1" r=".6"><stop offset="0" stop-color="#ffcf70" stop-opacity=".32"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient>');
  if (name === 'velo') return svg(F.w, F.h, full('#030a06').replace('/>', ' fill-opacity=".62"/>'));
  if (name === 'pie') return svg(F.w, F.h, '<rect y="' + (F.h - 420) + '" width="' + F.w + '" height="420" fill="url(#g)"/>', '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/></linearGradient>');
  if (name === 'barrido') return svg(F.w + 600, F.h, '<path d="M300 0H' + (F.w + 600) + 'V' + F.h + 'H0Z" fill="' + INK + '"/><path d="M300 0h46L46 ' + F.h + 'H0z" fill="' + DEEP + '"/><path d="M390 0h16L106 ' + F.h + 'h-16z" fill="' + DEEP + '"/>');
  // Confeti: una hoja más alta que la pantalla que cae.
  let x = 7; const r = () => (x = (x * 16807) % 2147483647) / 2147483647, h = F.h * 2;
  return svg(F.w, h, Array.from({ length: 150 }, () => { const cx = Math.round(r() * F.w), cy = Math.round(r() * h), s = 10 + r() * 16; return '<rect x="' + cx + '" y="' + cy + '" width="' + s.toFixed(0) + '" height="' + (s * .5).toFixed(0) + '" fill="' + ['#f2d79f', '#ffffff', '#31c870', '#d4b15f'][Math.floor(r() * 4)] + '" transform="rotate(' + Math.round(r() * 180) + ' ' + cx + ' ' + cy + ')"/>'; }).join(''));
}
/** Una luz lista para meter dentro de otro dibujo, sin que sus degradados choquen. */
const innerLight = (name, F) => drawLight(name, F).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(/id="(\w)"/g, 'id="' + name + '$1"').replace(/url\(#(\w)\)/g, 'url(#' + name + '$1)');
/** Número y nombre de la parte, siempre en la esquina: se sabe por dónde va el video aunque entres a la mitad. */
function badgeWide(b, T) {
  const size = b.name ? story.fit(b.name, 34, 330) : 34, w = Math.round(b.name ? Math.min(360, story.widthOf(b.name, size) + 46) : 0);
  return '<g transform="translate(44,44)">' + (w ? '<rect x="60" width="' + (w + 22) + '" height="70" rx="12" fill="' + INK + '" fill-opacity=".88"/>' : '') + '<rect width="82" height="70" rx="12" fill="' + T.b + '"/>' + text(41, 53, 50, b.n, { anchor: 'middle', fill: INK }) + (w ? text(104, 47, size, b.name) : '') + '</g>';
}
/** Marco fijo: filo dorado, marcos de las cajas, marca y pista de la barra. */
let mark = null;
/** Tu logo oficial, listo para ir dentro de un dibujo. */
const logoArt = async () => mark ||= 'data:image/png;base64,' + (await require('sharp')(fs.readFileSync(path.join(__dirname, '..', 'assets', 'logo-11-records.png'))).resize(200, 200).png().toBuffer()).toString('base64');
async function chrome(root, F, orient, B, { frame, title, bar, done, slot, logo = true, lights = [], T = { a: GOLD, b: DEEP }, badge = null, ticks = 0, front = null, frontKey = '' }) {
  const art = await logoArt();
  return graphics.cached(root, ['semi-marco', 10, F, frontKey, orient, logo, lights, B.photo?.r ? B.photo : 0, B.you, B.line || 0, frame, title, bar && [done, slot], T, badge, ticks], () => {
    const wide = orient === 'ancho', out = [...lights.map(l => innerLight(l, F)), ...(front ? [front.body] : [])], ring = b => '<rect x="' + (b.x - 3) + '" y="' + (b.y - 3) + '" width="' + (b.w + 6) + '" height="' + (b.h + 6) + '" rx="' + (b.r + 3) + '" fill="none" stroke="' + T.b + '" stroke-width="6"/>';
    if (wide) for (const b of [B.photo, B.side]) if (b?.r) out.push(ring(b));
    // Los bordes de tu toma se oscurecen: se mira tu cara, no la pared.
    if (!front && B.you?.r) out.push('<rect x="' + B.you.x + '" y="' + B.you.y + '" width="' + B.you.w + '" height="' + B.you.h + '" rx="' + B.you.r + '" fill="url(#tuyo)"/>', ring(B.you));
    if (!wide && B.line) out.push('<rect y="' + (B.line - 3) + '" width="' + F.w + '" height="6" fill="' + T.b + '"/>');
    if (frame) { const m = 16, c = wide ? 110 : 90; out.push(wide ? '<rect x="' + m + '" y="' + m + '" width="' + (F.w - 2 * m) + '" height="' + (F.h - 2 * m) + '" rx="10" fill="none" stroke="' + DEEP + '" stroke-opacity=".55" stroke-width="3"/>' : '', ...[[m, m, 1, 1], [F.w - m, m, -1, 1], [m, F.h - m, 1, -1], [F.w - m, F.h - m, -1, -1]].map(([x, y, a, b]) => '<path d="M' + x + ' ' + (y + b * c) + 'V' + y + 'H' + (x + a * c) + '" fill="none" stroke="' + DEEP + '" stroke-width="8"/>')); }
    if (wide && logo) out.push('<rect x="' + (F.w - 452) + '" y="40" width="410" height="92" rx="46" fill="#04100a" fill-opacity=".55"/>' + text(F.w - 152, 96, 26, 'ONCE RÉCORDS', { anchor: 'end', extra: ' letter-spacing="3"' }) + '<image x="' + (F.w - 142) + '" y="34" width="104" height="104" href="' + art + '"/>');
    if (!wide) out.push('<rect x="370" y="136" width="400" height="76" rx="38" fill="#04100a" fill-opacity=".62"/>' + text(462, 185, 31, 'ONCE RÉCORDS', { extra: ' letter-spacing="1"' }) + '<image x="346" y="122" width="104" height="104" href="' + art + '"/>');
    if (wide && title) { const size = story.fit(title, 34, 700), w = Math.round(story.widthOf(title, size) + 64); out.push('<g transform="translate(44,44)"><rect width="' + w + '" height="66" rx="10" fill="' + INK + '" fill-opacity=".88"/><rect width="9" height="66" rx="4" fill="' + DEEP + '"/>' + text(34, 45, size, title) + '</g>'); }
    if (bar) out.push('<rect y="' + (wide ? F.h - 10 : 0) + '" width="' + F.w + '" height="10" fill="#000" fill-opacity=".45"/><rect y="' + (wide ? F.h - 10 : 0) + '" width="' + Math.round(done) + '" height="10" fill="' + T.b + '"/>' + Array.from({ length: ticks }, (_, i) => '<rect x="' + Math.round(F.w * (i + 1) / (ticks + 1) - 3) + '" y="' + (wide ? F.h - 10 : 0) + '" width="6" height="10" fill="#04100a"/>').join(''));
    if (badge) out.push(wide ? badgeWide(badge, T) : '<rect x="60" y="132" width="' + (badge.n > 9 ? 116 : 92) + '" height="76" rx="16" fill="' + T.b + '"/>' + text(badge.n > 9 ? 118 : 106, 190, 58, badge.n, { anchor: 'middle', fill: INK }));
    return svg(F.w, F.h, out.join(''), front?.defs || '<radialGradient id="tuyo" cx=".5" cy=".42" r=".72"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#020604" stop-opacity=".85"/></radialGradient>');
  });
}

/** Foto que no se puede reconocer: muy desenfocada, oscura y violeta. */
const blurred = (root, file) => { const stat = fs.statSync(file); return graphics.cached(root, ['semi-oculta', 2, file, stat.size, stat.mtimeMs], async sharp => sharp(await sharp(file).resize(60, 60, { fit: 'inside' }).blur(3.2).png().toBuffer()).resize(1400, 1400, { fit: 'inside', kernel: 'cubic' }).tint('#7d62d8').modulate({ brightness: 0.62 })); };
/** Tu propio overlay (PNG transparente o animación) para un formato, si lo agregaste. */
const ownFile = (root, name) => { if (!/^[a-z0-9-]+\.(png|webm|mov|gif)$/.test(String(name || ''))) return null; const f = path.join(root, 'Recursos', 'Semilargos', 'Overlays', name); return fs.existsSync(f) ? f : null; };

// ── Escena ──
/** Filtro de FFmpeg de un tramo. Devuelve { inputs, graph, last }; `last` es la etiqueta de la imagen terminada. */
async function build(ctx, section, part, { orient = 'ancho', start, length, frames, ctas = [], outStart = 0 }) {
  const { root, project, temp, media } = ctx, F = FORMATS[orient], { w: W, h: H } = F, render = require('./direct-render.cjs');
  const anim = part.scene?.comp === 'escena' ? stages.placed(part.scene.anim) : null, visual = part.imageId && !anim ? await render.visualFor(root, project, part) : null;
  const scene = director.clean(part.scene) || { mood: 'historia', comp: visual ? 'foto' : 'transmision', move: visual ? 'acercar' : '', force: 1, punch: Number(part.punch) || 1, team: '', bg: 0, word: '' };
  if (!visual && (scene.comp === 'grafico' || director.COMPS[scene.comp]?.photo)) scene.comp = 'transmision';
  const design = project.semi?.design || {}, ov = scene.ov || null, ratio = visual?.ratio || 1.5, flip = Boolean((part.index || 0) % 2), B = boxes(scene.comp, orient, ratio, ov, flip, scene.fill), marco = director.framed(scene.comp) ? scene.comp : null, big = ov && director.BIG.includes(ov.kind);
  const fx = scene.fx || null, look = fx && formats.FORMATS[fx.f], T = look ? { a: look.colors[0], b: look.colors[1] } : { a: GOLD, b: DEEP }, badge = fx?.role === 'punto' ? { n: fx.n, name: fx.f === 'adivina' ? 'Pista ' + fx.n + ' de ' + fx.of : fx.name } : null;
  // Segunda foto: la otra mitad de «Dos fotos» o lo que acompaña a tu marco.
  const beside = scene.side && !fx?.hide ? await render.visualFor(root, project, { imageId: scene.side }).catch(() => null) : null; if (scene.comp === 'duo' && !beside) { scene.comp = 'foto'; Object.assign(B, { side: undefined, cover: false }, boxes('foto', orient, ratio, ov)); }
  const side = marco && beside && !ov ? { ...marcos.boxes(marco, orient).zone, r: 22 } : scene.comp === 'duo' ? B.side : null, card = ov?.kind === 'jugador' && visual && !marco, face = ov?.kind === 'jugador' ? visual?.image?.source?.assetType === 'IA' || !visual ? beside : visual : null;
  if (badge && orient === 'ancho' && B.photo?.r && B.photo.y < 130) B.photo = { ...B.photo, y: 130, h: B.photo.h - 70 };
  // «Adivina quién»: hasta la respuesta, las fotos no se reconocen.
  const hidden = visual && (fx?.hide || fx?.reveal) ? await blurred(root, visual.still) : null, picture = fx?.hide ? hidden : visual?.still;
  const inputs = [], graph = []; let n = 0, last = 'base';
  const add = args => { inputs.push(...args); return inputs.filter(x => x === '-i').length - 1; };
  const still = (file, more = '') => '[' + add(['-i', file]) + ':v]' + (more ? more + ',' : '') + 'loop=loop=-1:size=1:start=0,setpts=N/' + FPS + '/TB';
  const lay = (src, x, y, more = '') => { const a = 'c' + n, b = 'l' + n++; graph.push(src + '[' + a + ']', '[' + last + '][' + a + ']overlay=x=' + x + ':y=' + y + more + '[' + b + ']'); last = b; };
  // Tiempo dentro del momento completo: un corte de silencio en medio no reinicia las animaciones.
  const ranges = Layout.kept(section.cuts, section.take.duration), at = t => Layout.mapTime(ranges, t), o = Math.max(0, at(start) - at(part.start ?? start)), span = Math.max(length, at(part.end ?? start + length) - at(part.start ?? start)), at0 = '(t+' + o.toFixed(3) + ')', fresh = o < 0.04;
  const p0 = Math.min(1, o / span), p1 = Math.min(1, (o + length) / span), whole = Math.max(0.1, Layout.keptDuration(section.cuts, section.take.duration));

  // 1. Fondo: siempre estadio o cancha. La misma foto desenfocada detrás se veía repetida; solo queda bajo la tarjeta del jugador.
  const covers = B.you && B.you.w >= W && B.you.h >= H, own = fx || !scene.team ? T : { a: T.a, b: clubTone(scene.team) || T.b };
  if (marco || ['panel', 'duo'].includes(scene.comp)) graph.push(still(await marcos.background(root, marco || marcos.choose(scene.mood), orient, own), 'format=yuv420p') + ',crop=' + W + ':' + H + ":x='(iw-ow)/2*(1+0.9*sin((t+" + start.toFixed(3) + ")*0.5))':y='(ih-oh)/2*(1+0.9*cos((t+" + start.toFixed(3) + ")*0.4))'[base]");
  else if (visual && !card && (orient === 'vertical' || !B.photo?.r)) { const q = B.photo && (B.cover ? B.photo : inside(B.photo, ratio)); graph.push(q && q.x <= 0 && q.y <= 0 && q.w >= W && q.h >= H ? 'color=c=black:s=' + W + 'x' + H + ':r=' + FPS + ':d=' + (length + 0.5).toFixed(3) + '[base]' : still(await marcos.background(root, { drama: 'vestuario', epica: 'estadio', gancho: 'estadio' }[scene.mood] || 'transmision', orient, own), 'format=yuv420p') + ',crop=' + W + ':' + H + ':(iw-ow)/2:(ih-oh)/2[base]'); }
  else if (visual && (orient === 'vertical' || !B.photo?.r)) {
    const stat = fs.statSync(picture), file = await graphics.cached(root, ['semi-fondo', picture, stat.size, stat.mtimeMs, W, H], sharp => sharp(picture).resize(Math.round(W / 4), Math.round(H / 4), { fit: 'cover' }).blur(11).modulate({ brightness: 0.55, saturation: 1.15 }).resize(W, H));
    graph.push(still(file, 'format=yuv420p') + '[base]');
  } else if (covers) graph.push('color=c=black:s=' + W + 'x' + H + ':r=' + FPS + ':d=' + (length + 0.5).toFixed(3) + '[base]');
  else graph.push(still(await backdrop(root, scene, F), 'scale=' + even(W * 1.05) + ':' + even(H * 1.05) + ':force_original_aspect_ratio=increase,crop=' + even(W * 1.05) + ':' + even(H * 1.05) + ',format=yuv420p') + ',crop=' + W + ':' + H + ":x='(iw-ow)/2*(1+0.9*sin((t+" + start.toFixed(3) + ")*0.21))':y='(ih-oh)/2*(1+0.9*cos((t+" + start.toFixed(3) + ")*0.17))'[base]");

  // Escena animada: se dibuja completa una vez y cada tramo toma su pedazo.
  if (anim) { const file = await stages.clip(ctx, anim, orient, T, null, f => ds.resolveFile(root, project.id, f)); lay('[' + add(['-ss', Math.min(anim.at + o, anim.span + 0.25).toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', file]) + ':v]fps=' + FPS + ',setsar=1', 0, 0, ':eof_action=repeat'); }

  // 2. La foto, con su movimiento según la emoción.
  if (B.photo && visual && !card) {
    const b = B.photo = B.cover ? B.photo : inside(B.photo, ratio), moving = !visual.clip && !fx?.hide ? await render.animatedClip(ctx, visual, part, span) : null, f = scene.force, entry = 'min(1,' + at0 + '/0.45)', soft = '(1-pow(1-' + entry + ',3))'; let src;
    if (moving || visual.clip && !fx?.hide) {
      const file = moving || visual.clip, total = moving ? (await media.probe(moving)).duration : 0, from = moving ? Math.max(0, Math.min(o, total - length - 0.05)) : o % Math.max(0.3, visual.duration || 4), c = visual.crop;
      src = '[' + add([...(moving ? [] : ['-stream_loop', '-1']), '-ss', from.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', file]) + ':v]fps=' + FPS + (moving ? '' : ',crop=iw*' + c.w.toFixed(4) + ':ih*' + c.h.toFixed(4) + ':iw*' + c.x.toFixed(4) + ':ih*' + c.y.toFixed(4)) + ',scale=' + b.w + ':' + b.h + ':force_original_aspect_ratio=increase,crop=' + b.w + ':' + b.h + ',setsar=1';
    } else if (scene.move || scene.detail) {
      const p = '(' + p0.toFixed(5) + '+' + (p1 - p0).toFixed(5) + '*on/' + frames + ')', s = '(' + o.toFixed(3) + '+on/' + FPS + ')', a = (({ empuje: 0.17, acercar: 0.08, alejar: 0.07, golpe: 0.06, pasear: 0.1 })[scene.move] * f || 0.05).toFixed(4), near = scene.detail ? 'crop=iw/1.6:ih/1.6:(iw-ow)/2:(ih-oh)*0.24,' : ''; // Detalle: la misma foto, más cerca.
      const z = scene.move === 'alejar' ? '1+' + a + '*(1-' + p + ')' : scene.move === 'golpe' ? '1+0.24*exp(-7*' + s + ')+' + a + '*' + p : scene.move === 'pasear' ? '1+' + a : '1+' + a + '*' + p;
      src = '[' + add(['-i', picture]) + ':v]' + near + 'scale=' + even(b.w * 1.5) + ':' + even(b.h * 1.5) + ":force_original_aspect_ratio=increase,crop=" + even(b.w * 1.5) + ':' + even(b.h * 1.5) + ",setsar=1,zoompan=z='" + z + "':x='" + (scene.move === 'pasear' ? '(iw-iw/zoom)*' + p : 'iw/2-(iw/zoom/2)') + "':y='ih*0.42-(ih/zoom*0.42)':d=" + (frames + 2) + ':s=' + b.w + 'x' + b.h + ':fps=' + FPS;
    } else src = still(picture, 'scale=' + b.w + ':' + b.h + ':force_original_aspect_ratio=increase,crop=' + b.w + ':' + b.h + ',setsar=1');
    // «¿Qué pasó con…?»: cada etapa empieza en gris y recupera el color.
    if (look?.enter === 'fundido' && fx.enter && o < 1.2) src += ",hue=s='min(1,0.05+" + '(t+' + o.toFixed(3) + ')' + "/1.3)'";
    if (scene.old) src += ',colorchannelmixer=.42:.72:.17:0:.36:.62:.15:0:.26:.46:.11,eq=contrast=1.06:brightness=-0.02,noise=alls=9:allf=t';
    // Entra ya visible: solo se acomoda.
    const slide = fresh || o < 0.45, dx = B.photo.r && orient === 'ancho' ? (scene.comp === 'derecha' ? 70 : -70) : 0, x = slide && dx ? "'" + b.x + (dx > 0 ? '+' : '') + dx + '*(1-' + soft + ")'" : b.x;
    if (b.r) { const m = n; graph.push(src + ',format=yuva420p[f' + m + ']', still(await graphics.mask(root, b.w, b.h, b.r), 'format=gray') + '[m' + m + ']'); lay('[f' + m + '][m' + m + ']alphamerge', x, b.y); } else lay(src, x, b.y);
    if (fx?.reveal && fresh) lay(still(hidden, 'scale=' + b.w + ':' + b.h + ':force_original_aspect_ratio=increase,crop=' + b.w + ':' + b.h + ',format=yuva420p') + ',fade=t=out:st=0.25:d=0.9:alpha=1', b.x, b.y, ":enable='lt(t,1.2)'");
  }
  // 2b. La segunda foto: en su sitio, con un acercamiento suave.
  if (side && beside) {
    const b = side, z = "'1+0.09*(" + p0.toFixed(5) + '+' + (p1 - p0).toFixed(5) + '*on/' + frames + ")'", late = scene.comp === 'duo' && fresh ? 0.3 : 0, m = n;
    graph.push('[' + add(['-i', beside.still]) + ':v]scale=' + even(b.w * 1.3) + ':' + even(b.h * 1.3) + ':force_original_aspect_ratio=increase,crop=' + even(b.w * 1.3) + ':' + even(b.h * 1.3) + ':(iw-ow)/2:(ih-oh)*0.3,setsar=1,zoompan=z=' + z + ":x='iw/2-(iw/zoom/2)':y='ih*0.42-(ih/zoom*0.42)':d=" + (frames + 2) + ':s=' + even(b.w) + 'x' + even(b.h) + ':fps=' + FPS + ',format=yuva420p[f' + m + ']', still(await graphics.mask(root, even(b.w), even(b.h), b.r), 'format=gray') + '[m' + m + ']');
    lay('[f' + m + '][m' + m + ']alphamerge' + (late ? ',fade=t=in:st=' + late + ':d=0.2:alpha=1' : ''), b.x, b.y);
  }
  if (big && scene.comp === 'foto' || card || big && orient === 'vertical' && visual && scene.comp !== 'panel' && !marco) { const z = orient === 'vertical' && B.you && !card ? B.photo : null; lay(still(await light(root, 'velo', F), z ? 'crop=' + z.w + ':' + z.h + ':0:0,format=yuva420p' : 'format=yuva420p'), z ? z.x : 0, z ? z.y : 0); }

  // 3. Tú.
  if (B.you) {
    const y = B.you, wide = y.wide && section.take.wide && ds.resolveFile(root, project.id, section.take.wide), useWide = wide && fs.existsSync(wide), file = useWide ? wide : ds.resolveFile(root, project.id, section.take.master);
    const slow = ['tension', 'drama'].includes(scene.mood) && covers, k = Math.max(marco ? 1.16 : 1.12, scene.punch), punch = orient === 'vertical' && covers ? 1 + (k - 1) * 0.5 : k, crop = punch > 1.001 ? 'crop=iw/' + punch.toFixed(3) + ':ih/' + punch.toFixed(3) + ':(iw-ow)/2:(ih-oh)*0.3,' : '';
    let src = '[' + add(['-ss', start.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', file]) + ':v]fps=' + FPS + ',' + crop;
    // Acercamiento lento en los momentos de tensión y emoción.
    if (slow) src += 'scale=' + even(y.w * 1.12) + ':' + even(y.h * 1.12) + ':force_original_aspect_ratio=increase,crop=' + even(y.w * 1.12) + ':' + even(y.h * 1.12) + ":(iw-ow)/2:(ih-oh)*0.3,zoompan=z='1+0.1*(" + p0.toFixed(5) + '+' + (p1 - p0).toFixed(5) + '*on/' + frames + ")':x='iw/2-(iw/zoom/2)':y='ih*0.34-(ih/zoom*0.34)':d=1:s=" + even(y.w) + 'x' + even(y.h) + ':fps=' + FPS + ',setsar=1';
    else src += 'scale=' + even(y.w) + ':' + even(y.h) + ':force_original_aspect_ratio=increase,crop=' + even(y.w) + ':' + even(y.h) + ':(iw-ow)/2:(ih-oh)*0.3,setsar=1';
    if (y.r) { const m = n; graph.push(src + ',format=yuva420p[f' + m + ']', still(await graphics.mask(root, y.w, y.h, y.r), 'format=gray') + '[m' + m + ']'); lay('[f' + m + '][m' + m + ']alphamerge', y.x, y.y, ':eof_action=repeat'); } else lay(src, y.x, y.y, ':eof_action=repeat');
  }

  // 4. Color y luz de la emoción.
  const grade = { gancho: 'eq=contrast=1.06:saturation=1.12', tension: 'eq=contrast=1.08:saturation=0.82:brightness=-0.02', drama: 'eq=saturation=0.78:brightness=-0.015', epica: 'eq=contrast=1.05:saturation=1.15' }[scene.mood];
  if (grade && !anim) { graph.push('[' + last + ']' + grade + '[g' + n + ']'); last = 'g' + n++; }
  // Las luces fijas van dentro del marco: una sola capa por fotograma.
  const lights = [...(scene.mood === 'tension' || scene.old ? ['bordes'] : []), ...(scene.mood === 'epica' ? ['oro'] : []), ...(covers || !marco && !B.photo?.r && orient === 'ancho' ? ['pie'] : [])];
  if (scene.joy) lay(still(await light(root, 'confeti', F), 'format=yuva420p'), "'14*sin(" + at0 + "*2)'", "'-h+" + H + "*0.35+mod(" + at0 + '*330,' + H + ")'");
  // Golpe de cámara al llegar la gloria.
  if (scene.move === 'golpe' && o < 0.6 && !scene.ov && !anim) { const s = k => "'(iw-ow)/2+" + k + '*exp(-8*' + at0 + ')*sin(' + (k > 15 ? 47 : 61) + '*' + at0 + ")'"; graph.push('[' + last + ']scale=' + even(W * 1.03) + ':' + even(H * 1.03) + ',crop=' + W + ':' + H + ':' + s(22) + ':' + s(13).replace('(iw-ow)', '(ih-oh)') + '[g' + n + ']'); last = 'g' + n++; }

  // Entrada de la parte: debajo de la marca, fuera de tu cara y de los subtítulos.
  const write = (doc, name) => { const file = name + '-' + orient + '-' + ctx.counter++ + '.ass'; fs.writeFileSync(path.join(temp, file), doc, 'utf8'); graph.push('[' + last + ']ass=' + file + '[e' + n + ']'); last = 'e' + n++; };
  if (fx?.enter && !ov) {
    const wide = orient === 'ancho', open = !B.you || scene.comp === 'pip', box = B.photo && (open || !wide || B.photo.r) ? wide && open ? { x: 200, y: 130, w: 1520, h: 720 } : B.photo.h > 900 ? { x: 40, y: 300, w: 1000, h: Math.min(900, B.subs - 470) } : B.photo : marco ? B.zone : null;
    const doc = box && entrance.ass(fx, { W, H, box, cover: open ? { x: 0, y: 0, w: W, h: H } : box, o, span, corner: open && badge ? wide ? { x: 85, y: 79 } : { x: 106, y: 170 } : null }); if (doc) write(doc, 'entrada');
  }

  // 5. Marco, marca y barra.
  const total = project.sections.length, order = Math.max(0, project.sections.findIndex(s => s.id === section.id)), slot = W / total, bar = design.bar !== false && total > 0, first = at(part.start ?? start) < 0.05 && order > 0 && !ctas.length;
  lay(still(await chrome(root, F, orient, B, { frame: design.frame !== false, title: first && !fx && design.frame !== false ? section.title : '', bar, done: order * slot, slot, lights, T, badge, ticks: fx ? total - 1 : 0, ...(marco ? { front: marcos.over(marco, orient, { ...B, zone: side }, own, { photo: Boolean(side) }), frontKey: [marco, Boolean(side), own] } : {}), logo: ov?.kind !== 'video' && scene.comp !== 'grafico' || ov?.kind !== 'video' && ['mapa', 'titular'].includes(visual?.image.source?.graphicKind) }), 'format=yuva420p'), 0, 0);
  if (bar) lay('color=c=0x' + T.b.slice(1) + ':s=' + even(slot) + 'x10:r=' + FPS + ':d=' + (length + 0.5).toFixed(3), "'" + (order * slot - even(slot)).toFixed(2) + '+' + slot.toFixed(3) + '*min(1,(t+' + at(start).toFixed(3) + ')/' + whole.toFixed(3) + ")'", orient === 'ancho' ? H - 10 : 0, ':eval=frame:eof_action=repeat');

  // 6. El overlay del momento: entra deslizándose y se queda.
  if (ov?.kind === 'sello') write(entrance.stamp(ov.text, { W, H, box: B.zone, o, length }), 'sello');
  else if (ov && marcos.DATA[ov.kind]) {
    // Los datos se dibujan en movimiento: el anillo se llena, las barras crecen, la cifra sube.
    const d = await marcos.data(root, ov, B.zone, T, { media, photo: face?.still || null, moving: o < marcos.ENTER / FPS });
    if (d.clip && o < marcos.ENTER / FPS - 0.04) lay('[' + add([...(o ? ['-ss', o.toFixed(3)] : []), '-i', d.clip]) + ':v]fps=' + FPS + ',format=yuva420p' + (fresh ? ',fade=t=in:st=0:d=0.12:alpha=1' : ''), d.x, d.y, ':eof_action=repeat'); else lay(still(d.still, 'format=yuva420p'), d.x, d.y);
  } else if (ov) {
    const d = await overlay(root, ov, B.zone, B.center, T, { orient }), pop = big || B.center, ease = 'pow(1-min(1,' + at0 + '/0.4),3)';
    lay(still(d.file, 'format=yuva420p') + (fresh && !ov.keep ? ',fade=t=in:st=0:d=0.2:alpha=1' : ''), pop || ov.keep || !(o < 0.4) ? d.x : "'" + d.x + '-160*' + ease + "'", pop && o < 0.4 ? "'" + d.y + '+50*' + ease + "'" : d.y);
  }

  // Emblemas que caen al nombrarlos, en la esquina de la foto.
  if (scene.tags?.length && !ctas.length && B.photo && !ov?.kind?.match(/pregunta/)) {
    let x = B.photo.r || orient === 'vertical' ? B.photo.x + 22 : 70; const y = B.photo.r || orient === 'vertical' ? Math.max(B.photo.y + 22, orient === 'ancho' ? 134 : 234) : 146;
    for (const [i, t] of scene.tags.entries()) { const d = await marcos.tag(root, t, T), at = 0.12 + i * 0.16, live = o < at + 0.45, q = 'max(0,min(1,(' + at0 + '-' + at.toFixed(2) + ')/0.4))'; if (x + d.w > (orient === 'ancho' ? 1400 : 1040)) break; lay(still(d.file, 'format=yuva420p') + (live && fresh ? ',fade=t=in:st=' + at.toFixed(2) + ':d=0.1:alpha=1' : ''), x, live ? "'" + y + '-120*pow(1-' + q + ',2)*cos(' + q + "*7.5)'" : y); x += d.w + 16; }
  }

  // 7. Subtítulos (la pregunta o la frase en pantalla los reemplaza).
  const words = ov?.kind === 'pregunta' || scene.quiet && ov?.kind === 'frase' ? null : ctx.subtitles(section);
  if (words) {
    const name = 'sub-' + orient + '-' + ctx.counter++ + '.ass', st = project.settings.subtitles, tall = orient === 'vertical';
    fs.writeFileSync(path.join(temp, name), captions.ass(words, { ...st, position: 'bottom', size: Math.round((st.size || 56) * (tall ? 1.15 : 1)), marginV: H - B.subs, marginH: tall ? 90 : 120, emphasis: scene.word, gold: director.goldOf(section.text) }, W, H, { from: start, to: start + length }), 'utf8');
    graph.push('[' + last + ']ass=' + name + '[s' + n + ']'); last = 's' + n++;
  }

  // 8. Llamados a la acción: entran, se «pulsan» a los 2,2 s y salen.
  for (const cta of ctas) {
    const a = cta.localStart, b = cta.localEnd, pos = orient === 'vertical' ? { x: 338, y: 232, from: -W, k: 0.86 } : { ...(B.you && B.you.x < 400 && !covers ? { x: W - 514, from: W } : { x: 44, from: -470 }), y: 150, k: 1 };
    const x = "'" + pos.x + '+(' + (pos.from - pos.x) + ')*(max(0,1-(t-(' + a.toFixed(3) + '))/0.35)+max(0,(t-(' + (b - 0.35).toFixed(3) + "))/0.35))'";
    for (const pressed of cta.type === 'comentar' ? [false] : [false, true]) lay(still(await graphics.ctaCard(root, pressed ? { type: cta.type, pressed } : { type: cta.type, text: cta.text }), 'scale=iw*' + pos.k + ':-1') + ',format=rgba', x, pos.y, ":eval=frame:enable='between(t," + (a + (pressed ? 2.2 : 0)).toFixed(3) + ',' + b.toFixed(3) + ")'");
  }

  // 9. Tu overlay propio, encima de todo.
  const mine = ownFile(root, design.own?.[orient]);
  if (mine) {
    if (/\.png$/.test(mine)) lay(still(mine, 'scale=' + W + ':' + H + ',format=yuva420p'), 0, 0);
    else { const len = Math.max(0.2, Number(design.own[orient + 'Seconds']) || 5); lay('[' + add([...(/\.webm$/.test(mine) ? ['-c:v', 'libvpx-vp9'] : []), '-stream_loop', '-1', '-ss', (outStart % len).toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', mine]) + ':v]fps=' + FPS + ',scale=' + W + ':' + H + ',format=yuva420p', 0, 0, ':eof_action=repeat'); }
  }

  // 10. Cambio de escena.
  if (scene.cut && fresh) {
    if (scene.cut === 'barrido') { const file = await light(root, 'barrido', F); lay(still(file, 'format=yuva420p'), "'-300+" + (W + 320) + "*pow(min(1,t/0.42),1.25)'", 0, ":enable='lt(t,0.44)'"); }
    else { graph.push('[' + last + ']fade=t=in:st=0:d=' + (scene.cut === 'negro' ? 0.4 : 0.28) + ':color=' + (scene.cut === 'negro' ? 'black' : 'white') + '[z' + n + ']'); last = 'z' + n++; }
  }
  return { inputs, graph, last };
}

/** Sonidos suaves que acompañan una escena: { name, volume }. */
function soundsOf(scene) {
  if (!scene) return []; const out = []; if (scene.comp === 'escena' && scene.anim) return stages.soundsOf(scene.anim);
  const enter = scene.fx?.enter && { golpe: ['impacto', 0.26, 1.4], giro: ['whoosh', 0.24, 0.9], parte: ['whoosh', 0.26, 0.9], cuenta: ['dato', 0.3], paso: ['pop', 0.2], hoja: ['fx-papel', 0.3, 1.2], rotulo: ['whoosh', 0.22, 0.8], ficha: ['pop', 0.22], sello: ['pop', 0.2], silueta: ['dato', 0.26] }[formats.FORMATS[scene.fx.f]?.enter];
  if (enter) out.push({ name: enter[0], volume: enter[1], ...(enter[2] ? { length: enter[2] } : {}) });
  // Estadio de fondo, siempre por debajo de tu voz.
  if (scene.snd) out.push(scene.snd === 'red' ? { name: 'red', volume: 0.3 } : scene.snd === 'silbato' ? { name: 'silbato', volume: 0.13 } : { name: 'estadio', volume: 0.12, length: 3.2 });
  if (scene.hit) out.push({ name: 'impacto', volume: 0.22, length: 1.3 });
  if (scene.joy) out.push({ name: 'multitud', volume: 0.16, length: 3.4 });
  if (scene.tags?.length) out.push({ name: 'pop', volume: 0.12, delay: 0.14 });
  if (scene.ov?.kind === 'sello') { out.push({ name: 'impacto', volume: 0.3, length: 1.4 }); return out; }
  if (scene.cut === 'destello') out.push({ name: 'impacto', volume: 0.3, length: 1.6 }); else if (scene.cut === 'barrido') out.push({ name: 'whoosh', volume: 0.22, length: 0.9 });
  if (['dato', 'marcador', ...director.FIGURES].includes(scene.ov?.kind)) out.push({ name: 'dato', volume: 0.32 }); else if (scene.ov && scene.ov.kind !== 'frase') out.push({ name: 'pop', volume: 0.16 });
  return out;
}

/** Vista rápida de un momento, antes de armar el video: una imagen o un clip corto. */
async function preview(ctx, section, part, { orient, output, moving = false }) {
  const F = FORMATS[orient], frames = Math.max(1, part.frames), b = await build(ctx, section, part, { orient, start: part.srcStart, length: frames / FPS, frames }), at = part.scene?.comp === 'escena' ? frames / FPS * 0.75 : part.scene?.fx?.enter && !part.scene.ov ? Math.min(frames / FPS * 0.4, 0.6) : Math.min(frames / FPS * 0.8, 1.3), size = 'scale=' + (orient === 'ancho' ? '960:540' : '540:960');
  await ctx.media.command(ctx.media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...b.inputs, '-filter_complex', b.graph.join(';') + ';[' + b.last + ']' + (moving ? '' : "select='gte(t," + at.toFixed(3) + ")',") + size + ',format=yuv420p[out]', '-map', '[out]', '-an', ...(moving ? ['-frames:v', String(frames), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-movflags', '+faststart'] : ['-frames:v', '1', '-q:v', '4']), output], ctx.signal, null, ctx.temp);
  return output;
}

module.exports = { blurred, FORMATS, DRAW, boxes, inside, build, preview, soundsOf, ownFile, overlay };
