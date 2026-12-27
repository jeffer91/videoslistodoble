'use strict';
/**
 * Videos semilargos · entrada de cada parte. Cada formato tiene la suya y siempre la misma: el número que golpea,
 * la tarjeta que gira, la hoja del calendario… Dura cerca de un segundo, mientras ya estás hablando: no alarga el video.
 * Se escribe como un subtítulo animado (ASS), así que casi no cuesta al exportar.
 */
const story = require('./story-cards.cjs'), formats = require('./semi-formats.cjs');
const { assTime } = require('./direct-captions.cjs');
const LENGTH = 1.25;
const bgr = hex => '&H' + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3) + '&', safe = t => String(t ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim(), up = t => safe(t).toLocaleUpperCase('es'), R = Math.round;
const rect = (w, h, r = 0) => { w = R(w); h = R(h); r = R(Math.min(r, w / 2, h / 2)); const k = R(r * 0.45); return r ? 'm ' + r + ' 0 l ' + (w - r) + ' 0 b ' + (w - k) + ' 0 ' + w + ' ' + k + ' ' + w + ' ' + r + ' l ' + w + ' ' + (h - r) + ' b ' + w + ' ' + (h - k) + ' ' + (w - k) + ' ' + h + ' ' + (w - r) + ' ' + h + ' l ' + r + ' ' + h + ' b ' + k + ' ' + h + ' 0 ' + (h - k) + ' 0 ' + (h - r) + ' l 0 ' + r + ' b 0 ' + k + ' ' + k + ' 0 ' + r + ' 0' : 'm 0 0 l ' + w + ' 0 ' + w + ' ' + h + ' 0 ' + h; };

/** Hoja de animación: `o` es lo que ya pasó del momento (un corte en medio no vuelve a empezar la entrada). */
function sheet(W, H, o, box) {
  const events = [], clip = '\\clip(' + [box.x, box.y, box.x + box.w, box.y + box.h].map(R).join(',') + ')';
  const put = (layer, a, b, tags, text, still = '') => { if (b - o < 0.03) return; const live = o < 0.04; events.push('Dialogue: ' + layer + ',' + assTime(Math.max(0, a - o)) + ',' + assTime(b - o) + ',E,,0,0,0,,{' + (live || !still ? tags : still) + clip + '}' + text); };
  return { put, doc: () => ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: ' + W, 'PlayResY: ' + H, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding', 'Style: E,Arial Black,60,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...events].join('\n') + '\n' };
}
const INK = '#0b1610';

/** Entrada animada de una parte dentro de `box`, o null si no lleva. */
function ass(fx, { W, H, box, cover = box, o = 0, span = 4, corner = null }) {
  const F = formats.FORMATS[fx.f], end = Math.min(LENGTH, span * 0.8); if (!F?.enter || o > end - 0.05) return null;
  const [A, B] = F.colors, s = sheet(W, H, o, cover), { put } = s, cx = R(box.x + box.w / 2), cy = R(box.y + box.h / 2), u = Math.min(box.w / 1000, box.h / 560), ms = t => R(t * 1000), out = ms(end) - 160;
  const pos = (x, y) => '\\an5\\pos(' + R(x) + ',' + R(y) + ')', face = (size, color, border = 0) => '\\fs' + R(size) + '\\1c' + bgr(color) + '\\bord' + R(border) + '\\3c&H000000&\\shad0', fade = (a, b = 160) => '\\fad(' + (o < 0.04 ? a : 0) + ',' + b + ')';
  const label = fx.role === 'punto' ? up(F.unit) + ' ' + fx.n : '', name = safe(fx.name), lines = (t, max, width, n = 2) => { const b = story.block(t || ' ', max, width, n); return { ...b, text: b.lines.map(safe).join('\\N'), h: b.lines.length * b.size * 1.12 }; };
  const veil = (alpha = '66') => put(0, 0, end, '\\an7\\pos(' + R(cover.x) + ',' + R(cover.y) + ')\\1c&H050A04&\\1a&H' + alpha + '&\\bord0\\shad0' + fade(70, 220) + '\\p1', rect(cover.w, cover.h));
  const plain = (y = cy, color = '#ffffff', max = 104) => { if (!name) return; const n = lines(name, max * u, box.w * 0.88); put(3, 0.08, end, pos(cx, y).replace('\\pos(' + cx + ',' + R(y) + ')', '\\move(' + cx + ',' + R(y + 46 * u) + ',' + cx + ',' + R(y) + ',0,170)') + face(n.size, color, 7 * u) + fade(90), n.text, pos(cx, y) + face(n.size, color, 7 * u) + fade(0)); };

  /** «RONDA 2» justo encima del nombre, tenga una línea o dos. */
  const tag = (y, max, size, color, at = 0) => { const n = name ? lines(name, max * u, box.w * 0.88).h / 2 + (size * 0.75 + 8) * u : 0; put(2, at, end, pos(cx, y - n) + face(size * u, color, 6 * u) + '\\fscx60\\fscy60\\t(0,160,\\fscx100\\fscy100)' + fade(60), label, pos(cx, y - n) + face(size * u, color, 6 * u) + fade(0)); };

  if (F.enter === 'golpe') {
    veil(); const size = 400 * u, ny = name ? cy - 78 * u : cy, to = corner || { x: cx, y: ny };
    put(2, 0, end, '\\an5\\move(' + [cx, R(ny), to.x, to.y, out - 60, ms(end)].join(',') + ')' + face(size, A, 14 * u) + '\\fscx270\\fscy270\\alpha&H60&\\t(0,150,\\fscx92\\fscy92\\alpha&H00&)\\t(150,240,\\fscx100\\fscy100)' + (corner ? '\\t(' + (out - 60) + ',' + ms(end) + ',\\fscx14\\fscy14)' : '') + '\\fad(0,90)', String(fx.n), pos(cx, ny) + face(size, A, 14 * u) + fade(0)); plain(cy + 176 * u);
  } else if (F.enter === 'giro') {
    // Gira como una carta: se cierra y se abre a lo ancho, todo alrededor del mismo eje.
    veil(); const w = Math.min(box.w * 0.84, 900 * u), h = 390 * u, y = cy - h / 2, turn = '\\fscx2\\t(0,190,0.7,\\fscx106)\\t(190,280,\\fscx100)\\t(' + out + ',' + ms(end) + ',1.6,\\fscx2)', t = lines(name || '¿Lo sabías?', 84 * u, w * 0.86);
    const layer = (n, yy, tags, body) => put(n, 0, end, pos(cx, yy) + tags + turn, body, pos(cx, yy) + tags + fade(0)), card = (n, yy, hh, color) => layer(n, yy + hh / 2, '\\1c' + bgr(color) + '\\bord0\\shad0\\p1', rect(w, hh, 34 * u));
    card(1, y, h, '#0c211f'); card(2, y, 112 * u, B); layer(3, y + 58 * u, face(62 * u, '#04211e'), label); layer(3, y + 112 * u + (h - 112 * u) / 2, face(t.size, '#ffffff'), t.text);
  } else if (F.enter === 'parte') {
    const C = cover, slant = 0.09 * C.h, half = C.w / 2 + slant, side = (color, from, at, shape) => put(1, 0, end, '\\an7\\move(' + [R(from), R(C.y), R(at), R(C.y), 0, 190].join(',') + ')\\1c' + bgr(color) + '\\1a&H10&\\bord0\\shad0' + fade(0, 200) + '\\p1', shape, '\\an7\\pos(' + R(at) + ',' + R(C.y) + ')\\1c' + bgr(color) + '\\1a&H10&\\bord0\\shad0' + fade(0, 200) + '\\p1');
    side('#1d5fc4', C.x - half, C.x, 'm 0 0 l ' + R(half) + ' 0 ' + R(half - 2 * slant) + ' ' + R(C.h) + ' 0 ' + R(C.h)); side('#c42b2b', C.x + C.w, C.x + C.w / 2 - slant, 'm ' + R(2 * slant) + ' 0 l ' + R(half + slant) + ' 0 ' + R(half + slant) + ' ' + R(C.h) + ' 0 ' + R(C.h));
    tag(cy + 34 * u, 132, 66, '#ffffff', 0.14); plain(cy + 34 * u, '#ffffff', 132);
  } else if (F.enter === 'cuenta') {
    veil('50'); const m = /^\d[\d.,]*/.exec(fx.data || ''), goal = m && !/^(1[89]|20)\d\d$/.test(m[0]) ? Number(m[0].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')) : 0;
    if (goal >= 3 && Number.isInteger(goal)) { const N = 14; for (let i = 0; i <= N; i++) { const a = i * 0.045, k = 1 - Math.pow(1 - i / N, 3), last = i === N; put(2, a, last ? end : a + 0.045, pos(cx, cy - 70 * u) + face(330 * u, last ? A : '#ffffff', 13 * u) + (last ? '\\t(0,90,\\fscx112\\fscy112)\\t(90,200,\\fscx100\\fscy100)' + fade(0) : ''), String(R(goal * k)), last ? pos(cx, cy - 70 * u) + face(330 * u, A, 13 * u) + fade(0) : ''); } plain(cy + 150 * u); }
    else { tag(cy + 24 * u, 128, 64, A); plain(cy + 24 * u, '#ffffff', 128); }
  } else if (F.enter === 'paso') {
    veil(); const y = cy - 96 * u, gap = Math.min(150 * u, box.w * 0.8 / Math.max(1, fx.of)), x0 = cx - gap * (fx.of - 1) / 2;
    put(1, 0, end, '\\an7\\pos(' + R(x0) + ',' + R(y - 5 * u) + ')\\1c&H8A7A5C&\\bord0' + fade(80) + '\\p1', rect(gap * (fx.of - 1), 10 * u)); if (fx.k > 1) put(2, 0, end, '\\an7\\pos(' + R(x0) + ',' + R(y - 5 * u) + ')\\1c' + bgr(B) + '\\bord0\\org(' + R(x0) + ',' + R(y) + ')\\fscx' + R(100 * (fx.k - 2) / (fx.k - 1)) + '\\t(60,380,\\fscx100)' + fade(0) + '\\p1', rect(gap * (fx.k - 1), 10 * u), '\\an7\\pos(' + R(x0) + ',' + R(y - 5 * u) + ')\\1c' + bgr(B) + '\\bord0' + fade(0) + '\\p1');
    for (let i = 0; i < fx.of; i++) { const on = i + 1 === fx.k, r = (on ? 58 : 30) * u, x = x0 + i * gap; put(3, 0, end, '\\an5\\pos(' + R(x) + ',' + R(y) + ')\\1c' + bgr(i < fx.k ? on ? A : B : '#33475a') + '\\bord0' + (on ? '\\fscx30\\fscy30\\t(260,440,\\fscx108\\fscy108)\\t(440,520,\\fscx100\\fscy100)' : '') + fade(60) + '\\p1', rect(r * 2, r * 2, r), '\\an5\\pos(' + R(x) + ',' + R(y) + ')\\1c' + bgr(i < fx.k ? on ? A : B : '#33475a') + '\\bord0' + fade(0) + '\\p1'); put(4, on ? 0.3 : 0, end, pos(x, y) + face((on ? 70 : 34) * u, i < fx.k ? '#06202f' : '#c3d3e0') + fade(60), String(i + 1)); }
    plain(cy + 84 * u);
  } else if (F.enter === 'hoja') {
    veil(); const w = 470 * u, h = 470 * u, x = cx - w / 2, y = cy - h / 2, swing = '\\org(' + cx + ',' + R(y) + ')\\frz7\\t(150,330,\\frz-3)\\t(330,470,\\frz0)', fall = (x0, y0) => '\\move(' + [R(x0), R(y0 - 260 * u), R(x0), R(y0), 0, 170].join(',') + ')' + swing + fade(60), date = /^(\d{1,2})\s+de\s+([a-záéíóú]+)/i.exec(fx.data || ''), year = /\b(1[89]\d\d|20\d\d)\b/.exec(fx.data + ' ' + fx.name)?.[1], big = date ? date[1] : year || String(fx.n || ''), top = date ? up(date[2]) : /^\d{1,2} de \p{L}+/iu.test(fx.date || '') ? up(fx.date) : 'ESE DÍA', t = name.replace(/^\s*(?:en\s+)?\d{4}\s*[·:,\-–—]*\s*/i, '');
    const part = (layer, dy, hh, color, r) => put(layer, 0, end, '\\an7' + fall(x, y + dy) + '\\1c' + bgr(color) + '\\bord0\\shad0\\p1', rect(w, hh, r), '\\an7\\pos(' + R(x) + ',' + R(y + dy) + ')\\1c' + bgr(color) + '\\bord0' + fade(0) + '\\p1');
    part(1, 0, h, '#f4ead6', 24 * u); part(2, 0, 104 * u, '#a5442f', 24 * u); const w2 = (yy, size, color, text) => put(3, 0, end, '\\an5' + fall(cx, yy) + face(size, color), text, pos(cx, yy) + face(size, color) + fade(0));
    w2(y + 54 * u, story.fit(top, 56 * u, w * 0.9), '#ffffff', top); w2(y + 104 * u + (h - 104 * u) * (t ? 0.4 : 0.5), story.fit(big, 250 * u, w * 0.88), '#3b2a1c', big); if (t) { const l = lines(t, 44 * u, w * 0.88); w2(y + h - l.h / 2 - 20 * u, l.size, '#7b5a3a', l.text); }
  } else if (F.enter === 'rotulo') {
    const h = 210 * u, y = box.y + box.h * 0.6 - h / 2, w = Math.min(box.w, 1250 * u), kick = up(fx.role === 'entrada' ? 'Noticia' : label), t = lines(name || fx.data, 88 * u, w * 0.9, 1), kw = story.widthOf(kick, 44 * u) + 60 * u;
    const bar = (layer, yy, ww, hh, color, a) => put(layer, a, end, '\\an7\\move(' + [R(box.x - ww), R(yy), R(box.x), R(yy), 0, 200].join(',') + ')\\1c' + bgr(color) + '\\bord0\\shad0' + fade(0) + '\\p1', rect(ww, hh), '\\an7\\pos(' + R(box.x) + ',' + R(yy) + ')\\1c' + bgr(color) + '\\bord0' + fade(0) + '\\p1');
    bar(1, y, w, h, '#ffffff', 0); bar(2, y, 26 * u, h, B, 0); bar(2, y - 72 * u, kw, 72 * u, B, 0.06);
    const word = (layer, x, yy, size, color, text, a) => put(layer, a, end, '\\an4\\pos(' + R(x) + ',' + R(yy) + ')' + face(size, color) + fade(90), text); word(3, box.x + 30 * u, y - 36 * u, 44 * u, '#ffffff', kick, 0.16); word(3, box.x + 60 * u, y + h / 2, t.size, '#1a1210', t.text, 0.16);
  } else if (F.enter === 'ficha') {
    veil(); const w = Math.min(box.w * 0.8, 800 * u), h = 300 * u, y = cy - h / 2, fall = (x, yy) => '\\move(' + [R(x), R(yy - 520 * u), R(x), R(yy), 0, 190].join(',') + ')', bounce = '\\t(190,260,\\fscy86)\\t(260,360,\\fscy100)', t = lines(up(name || label), 132 * u, w * 0.88, 1);
    for (const [layer, inset, color] of [[1, 0, '#ffffff'], [2, 8 * u, '#1d6b38']]) put(layer, 0, end, '\\an7' + fall(cx - w / 2 + inset, y + inset) + '\\1c' + bgr(color) + '\\bord0\\shad0\\org(' + cx + ',' + R(y + h) + ')' + bounce + fade(0) + '\\p1', rect(w - 2 * inset, h - 2 * inset, 28 * u), '\\an7\\pos(' + R(cx - w / 2 + inset) + ',' + R(y + inset) + ')\\1c' + bgr(color) + '\\bord0' + fade(0) + '\\p1');
    put(3, 0.05, end, '\\an5' + fall(cx, y + 66 * u) + face(46 * u, A) + fade(0), 'EL 11 IDEAL', pos(cx, y + 66 * u) + face(46 * u, A) + fade(0)); put(3, 0.05, end, '\\an5' + fall(cx, y + 178 * u) + face(t.size, '#ffffff') + fade(0), t.text, pos(cx, y + 178 * u) + face(t.size, '#ffffff') + fade(0));
  } else if (F.enter === 'fundido') {
    veil('58'); const t = lines(name || label, 124 * u, box.w * 0.84); put(2, 0, end, pos(cx, cy) + face(t.size, '#ffffff', 5 * u) + '\\fsp' + R(16 * u) + '\\blur8\\t(0,520,\\fsp0\\blur0)' + fade(320, 280), t.text, pos(cx, cy) + face(t.size, '#ffffff', 5 * u) + fade(0)); if (/^\d{4}$/.test(fx.data)) put(2, 0.1, end, pos(cx, cy - t.h / 2 - 54 * u) + face(66 * u, A, 5 * u) + fade(300, 280), fx.data);
  } else if (F.enter === 'sello') {
    veil(); const w = Math.min(box.w * 0.86, 920 * u), t = lines('«' + (name || 'Mito o verdad') + '»', 84 * u, w * 0.88, 3), h = Math.max(230 * u, t.h + 130 * u), y = cy - h / 2 + 24 * u, rise = (x, yy) => '\\move(' + [R(x), R(yy + 90 * u), R(x), R(yy), 0, 200].join(',') + ')';
    put(1, 0, end, '\\an7' + rise(cx - w / 2, y) + '\\1c&H2A1220&\\3c' + bgr(B) + '\\bord' + R(7 * u) + '\\shad0' + fade(110) + '\\p1', rect(w, h, 26 * u), '\\an7\\pos(' + R(cx - w / 2) + ',' + R(y) + ')\\1c&H2A1220&\\3c' + bgr(B) + '\\bord' + R(7 * u) + fade(0) + '\\p1'); put(3, 0, end, '\\an5' + rise(cx, y + h / 2) + face(t.size, '#ffffff') + fade(110), t.text, pos(cx, y + h / 2) + face(t.size, '#ffffff') + fade(0)); put(3, 0.12, end, pos(cx, y - 52 * u) + face(56 * u, A, 6 * u) + '\\fscx50\\fscy50\\t(0,150,\\fscx100\\fscy100)' + fade(60), '¿MITO O VERDAD?', pos(cx, y - 52 * u) + face(56 * u, A, 6 * u) + fade(0));
  } else if (F.enter === 'silueta') {
    veil(); put(2, 0, end, pos(cx, cy - 60 * u) + face(380 * u, A, 12 * u) + '\\frz-14\\fscx40\\fscy40\\t(0,200,\\frz6\\fscx108\\fscy108)\\t(200,330,\\frz0\\fscx100\\fscy100)' + fade(60), '?', pos(cx, cy - 60 * u) + face(380 * u, A, 12 * u) + fade(0)); put(3, 0.1, end, pos(cx, cy + 180 * u) + face(92 * u, '#ffffff', 8 * u) + fade(100), label);
  }
  return s.doc();
}

/** Sello de «Mito o verdad»: cae girado y se queda. */
function stamp(text, { W, H, box, o = 0, length }) {
  const color = text === 'VERDAD' ? '#35c46a' : text === 'MITO' ? '#ff4b4b' : '#ffc24b', s = sheet(W, H, o, { x: 0, y: 0, w: W, h: H }), size = story.fit(text, 210, box.w * 0.78), w = story.widthOf(text, size) + 110, h = size * 1.5, cx = R(box.x + box.w / 2), cy = R(box.y + box.h / 2), turn = '\\org(' + cx + ',' + cy + ')\\frz8', bang = '\\fscx240\\fscy240\\alpha&H70&\\t(0,140,\\fscx94\\fscy94\\alpha&H00&)\\t(140,220,\\fscx100\\fscy100)', end = o + length + 0.5;
  const base = '\\an5\\pos(' + cx + ',' + cy + ')\\shad0' + turn; for (const [layer, tags, body] of [[1, '\\1c&H100A05&\\1a&H38&\\3c' + bgr(color) + '\\bord16\\p1', rect(w, h, 24)], [2, '\\fs' + R(size) + '\\1c' + bgr(color) + '\\bord0', text]]) s.put(layer, 0, end, base + bang.replace(/\\alpha&H70&/, layer === 1 ? '' : '\\alpha&H70&').replace(/\\alpha&H00&/, layer === 1 ? '' : '\\alpha&H00&') + tags, body, base + tags);
  return s.doc();
}
module.exports = { ass, stamp, LENGTH };
