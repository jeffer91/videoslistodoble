'use strict';
/**
 * Gráficos del relato: una sola familia visual para cifras, resultados, trayectorias, duelos, citas y fechas.
 * Regla de oro: solo se dibuja lo que la frase dice. Si falta un dato, no hay gráfico.
 */
const L = require('../renderer/direct-layout.js');
const scene = require('./image-scene.cjs');
const { numbersIn } = require('./image-cards.cjs');
const W = 1920, H = 1080;
const GOLD = '#f2d79f', GOLD_DEEP = '#d4b15f', GREEN = '#31c870', SOFT = '#a9cdb9', PANEL = '#12291f';
const HEAD = "'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif", BODY = "'Segoe UI','Inter','Arial',sans-serif";
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const LABEL = { dato: 'Número grande', datos: 'Cifras', trofeos: 'Trofeos', marcador: 'Marcador', versus: 'Cara a cara', trayectoria: 'Trayectoria', cita: 'Cita', fecha: 'Fecha' };

// ── Qué gráfico pide la frase ────────────────────────────────────────────────
const VAGUE = /\b(?:no|sin|casi|menos de|mas de|o mas|o menos|al menos|por lo menos|hasta|aproximadamente|cerca de|entre|podria|quizas?|si llega|si marca|supera|supero|unos|unas|falt\w+|necesit\w+|recibi\w+|encaj\w+|le marcaron|les marcaron|sum\w+|entre los dos|cada|otros|otras|solo le|\d+ de (?:los |las |sus )?\d+|de (?:los|las|sus) \d+|si (?:gana|marca|llega|anota|logra)|quiere|busca|sueña|suena)\b/;
const COUNTS = /goles?|partidos|asistencias|titulos|trofeos|copas|champions|balon(?:es)? de oro|ligas|mundiales/;
const NUM = { cero: 0, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };
const MONTHS = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
function scoreOf(text) {
  const m = /\b(\d{1,2}|cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\s*(?:-|–|a)\s*(\d{1,2}|cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/.exec(text.toLowerCase());
  if (!m || /\b(años|minutos|millones|meses|metros|edad|horas)\b/.test(text.toLowerCase().slice(m.index, m.index + m[0].length + 12))) return null;
  const n = x => NUM[x] ?? Number(x), a = n(m[1]), b = n(m[2]);
  return a <= 15 && b <= 15 ? [a, b] : null;
}
/** Gráfico exacto que sostiene la frase, o null. `strong`: conviene más que una foto. */
function specFor(slot, u) {
  const text = L.stripMarks(String(slot.text || '')).replace(/\s+/g, ' ').trim(), f = scene.fold(text);
  if (!text || slot.query) return null;
  // El nombre solo acompaña a la cifra cuando no hay duda de quién es.
  const quote = /[«"“]([^»"”]{8,140})[»"”]/.exec(text), inside = quote ? scene.fold(quote[1]) : '';
  const people = u.people.filter(n => !quote || !inside.includes(scene.fold(n))); // «Vengo a ganar…»: la mayúscula de la cita no es un nombre
  const who = people.length === 1 && (u.scope === 'frase' || !u.teams.length && u.scope !== 'general') ? people[0] : '';
  const score = scoreOf(text), own = u.scope === 'frase' || u.scope === 'contexto' ? u.teams[0] : null, rival = u.rivals?.[0] || (u.teams.length > 1 ? u.teams[1] : null);
  if (score && own && rival && own !== rival) {
    const hi = Math.max(...score), lo = Math.min(...score);
    const lost = /\b(perdio|perdieron|cayo|cayeron|derrotad[oa]s?|eliminad[oa]s?)\b/.test(f), won = /\b(gano|ganaron|vencio|vencieron|derroto|derrotaron|goleo|golearon|supero|eliminaron|elimino|impuso|triunfo)\b/.test(f);
    // Sin saber quién ganó no se adivina el orden del marcador.
    if (hi === lo || lost !== won) return { kind: 'marcador', strong: true, data: { a: own, b: rival, sa: hi === lo ? hi : won ? hi : lo, sb: hi === lo ? lo : won ? lo : hi, comp: scene.COMPETITIONS.find(c => scene.present(f, c)) || '', year: u.year || '' } };
  }
  if (quote && who) return { kind: 'cita', strong: true, data: { quote: quote[1].trim(), who } };
  const nums = numbersIn(text).filter(n => COUNTS.test(scene.fold(n.label)));
  if (nums.length && !VAGUE.test(f) && !score) {
    const items = nums.map(n => ({ value: String(n.n), label: n.label }));
    if (new Set(items.map(x => x.label)).size !== items.length) return null; // «tres goles… y cinco goles»: no se sabe de quién es cada cifra
    if (items.length > 1) return { kind: 'datos', strong: true, data: { items: items.slice(0, 4), who } };
    const n = nums[0];
    if (n.n < 2) return null;
    if (n.n <= 8 && /titulos|trofeos|copas|champions|balon|ligas|mundiales/.test(scene.fold(n.label))) return { kind: 'trofeos', strong: true, data: { n: n.n, label: n.label, who } };
    return { kind: 'dato', strong: true, data: { ...items[0], who } };
  }
  const named = [...u.teams, ...(u.places || [])].filter((x, i, a) => a.indexOf(x) === i);
  if (who && u.scope !== 'guia' && named.length >= 2 && !u.rivals?.length && /\b(paso por|pasando por|jugo en|ficho|fichaje|traspas\w+|dejo|cambio|salto|salio de|llego al?|de \w+ al?)\b/.test(f)) {
    const at = t => { const i = f.indexOf(scene.fold(t)); return i < 0 ? 999 : i; }, order = [...named].sort((a, b) => at(a) - at(b));
    // «Llegó al Chelsea desde Independiente»: el origen va primero.
    const from = order.find(t => /\b(desde|procedente de|proveniente de)( el| la)? $/.test(f.slice(0, at(t))));
    return { kind: 'trayectoria', strong: false, data: { who, teams: (from ? [from, ...order.filter(x => x !== from)] : order).slice(0, 5) } };
  }
  if (/\b(ante|contra|frente a|vs|versus|duelo|cara a cara|rival)\b/.test(f)) {
    if (u.scope === 'frase' && u.people.length >= 2) return { kind: 'versus', strong: false, data: { a: u.people[0], b: u.people[1], people: true } };
    if (own && rival && own !== rival) return { kind: 'versus', strong: false, data: { a: own, b: rival } };
  }
  const day = new RegExp('\\b(\\d{1,2}) de (' + MONTHS.join('|') + ')(?: de (\\d{4}))?\\b').exec(f);
  if (day && Number(day[1]) >= 1 && Number(day[1]) <= 31) return { kind: 'fecha', strong: false, data: { day: Number(day[1]), month: day[2], year: day[3] || '' } };
  return null;
}

// ── Dibujo ───────────────────────────────────────────────────────────────────
const WIDE = /[MWÑ@%mw]/, THIN = /[IJ1.,:;'!|íi l]/;
/** Ancho estimado por lo alto: nunca se queda corto, así el texto no se sale. */
const widthOf = (text, size, body = false) => [...String(text)].reduce((n, c) => n + (c === ' ' ? .34 : WIDE.test(c) ? 1 : THIN.test(c) ? .48 : /\p{Lu}|\d/u.test(c) ? .83 : .7) * (body ? .82 : 1), 0) * size;
function fit(text, max, width, body) { let s = max; while (s > 22 && widthOf(text, s, body) > width) s -= 2; return s; }
function split(text, size, width, body) {
  const out = []; for (const w of String(text).split(/\s+/)) { const last = out.at(-1); if (last && widthOf(last + ' ' + w, size, body) <= width) out[out.length - 1] = last + ' ' + w; else out.push(w); } return out;
}
/** El texto más grande que cabe en el ancho y en las líneas dadas, sin cortar palabras. */
function block(text, max, width, lines, body) { for (let s = max; s >= 24; s -= 2) { const l = split(text, s, width, body); if (l.length <= lines && l.every(x => widthOf(x, s, body) <= width)) return { size: s, lines: l }; } return { size: 24, lines: split(text, 24, width, body).slice(0, lines) }; }
const say = (x, y, size, text, { fill = '#fff', anchor = 'start', body = false, spacing = 0 } = {}) => '<text x="' + x + '" y="' + y + '" font-family="' + (body ? BODY : HEAD) + '" font-weight="' + (body ? 700 : 900) + '" font-size="' + size + '" fill="' + fill + '" text-anchor="' + anchor + '"' + (spacing ? ' letter-spacing="' + spacing + '"' : '') + '>' + esc(text) + '</text>';
const pic = (uri, x, y, w, h, mode = 'meet', more = '') => uri ? '<image xlink:href="' + uri + '" href="' + uri + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid ' + mode + '"' + more + '/>' : '';
const cup = (x, y, s) => '<g transform="translate(' + x + ',' + y + ') scale(' + s / 100 + ')" fill="' + GOLD + '"><path d="M28 8h44v26c0 17-9 29-22 31-13-2-22-14-22-31z"/><path d="M28 14H12c0 18 9 27 20 29l1-8c-7-2-11-7-12-13h7zM72 14h16c0 18-9 27-20 29l-1-8c7-2 11-7 12-13h-7z"/><rect x="45" y="62" width="10" height="16"/><rect x="30" y="78" width="40" height="12" rx="3"/></g>';
/** Marco común. Con foto, va a la derecha y se funde con el fondo. */
function frame(inner, { photo = null } = {}) {
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d241a"/><stop offset="1" stop-color="#050d09"/></linearGradient>' +
    '<linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="#0b1f16"/><stop offset=".55" stop-color="#0b1f16" stop-opacity=".35"/><stop offset="1" stop-color="#0b1f16" stop-opacity=".05"/></linearGradient></defs>' +
    '<rect width="' + W + '" height="' + H + '" fill="url(#bg)"/><path d="M1180 0 L1920 0 L1920 1080 L820 1080 Z" fill="#fff" fill-opacity=".022"/><path d="M1500 0 L1920 0 L1920 1080 L1140 1080 Z" fill="#fff" fill-opacity=".022"/>' +
    (photo ? pic(photo, 1000, 0, 920, H, 'slice') + '<rect x="999" y="0" width="922" height="' + H + '" fill="url(#fade)"/>' : '') +
    inner +
    '<g transform="translate(1810,108)"><circle r="46" fill="#07120c" stroke="' + GOLD_DEEP + '" stroke-width="5"/>' + say(0, 17, 48, '11', { fill: GOLD, anchor: 'middle' }) + '</g><rect y="' + (H - 12) + '" width="' + W + '" height="12" fill="' + GREEN + '"/></svg>';
}
// Animación: `t` son los segundos desde que aparece; sin `t`, el gráfico ya terminado.
const ANIMATED = 1.5, ease = x => { const p = Math.max(0, Math.min(1, x)); return 1 - (1 - p) ** 3; };
const show = (t, delay, inner, dx = 0, dy = 40) => { if (t == null) return inner; const p = ease((t - delay) / .45); return p >= 1 ? inner : '<g opacity="' + p.toFixed(3) + '" transform="translate(' + ((1 - p) * dx).toFixed(1) + ',' + ((1 - p) * dy).toFixed(1) + ')">' + inner + '</g>'; };
/** Cuenta desde cero hasta la cifra exacta, con el mismo separador de miles. */
const count = (t, value, delay = .1) => { const raw = String(value), n = Number(raw.replace(/[.\s]/g, '')), p = t == null ? 1 : ease((t - delay) / 1); if (p >= 1 || !Number.isInteger(n)) return raw; const x = String(Math.round(n * p)); return /\d\.\d{3}/.test(raw) ? x.replace(/\B(?=(\d{3})+$)/g, '.') : x; };
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const emblem = (uri, name, cx, cy, size) => uri ? pic(uri, cx - size / 2, cy - size / 2, size, size) : '<circle cx="' + cx + '" cy="' + cy + '" r="' + size / 2 + '" fill="' + PANEL + '" stroke="' + GOLD_DEEP + '" stroke-width="5"/>' + say(cx, cy + size * .12, size * .32, String(name).replace(/^(Club|FC|CD|Real|Deportivo)\s+/i, '').slice(0, 3).toUpperCase(), { fill: GOLD, anchor: 'middle' });
const DRAW = {
  dato(d, a) {
    const wide = a.photo ? 900 : 1640, size = fit(d.value, 460, wide), label = block(cap(d.label), 120, wide, 2);
    return frame(say(104, 620, size, count(a.t, d.value), { fill: GOLD }) + show(a.t, .35, label.lines.map((l, i) => say(112, 770 + i * label.size * 1.05, label.size, l)).join('')) + (d.who ? show(a.t, .6, say(112, 960, fit(d.who, 52, wide, true), d.who, { fill: SOFT, body: true })) : ''), a);
  },
  datos(d, a) {
    const wide = a.photo ? 850 : 1700, cols = d.items.length > 2 ? 2 : d.items.length, gap = 36, w = (wide - gap * (cols - 1)) / cols, rows = Math.ceil(d.items.length / cols), h = rows > 1 ? 330 : 430, top = rows > 1 ? 180 : 300;
    return frame(d.items.map((x, i) => { const left = 110 + (i % cols) * (w + gap), y = top + Math.floor(i / cols) * (h + gap), n = fit(x.value, h * .56, w - 80), l = fit(cap(x.label), 62, w - 80);
      return show(a.t, i * .12, '<rect x="' + left + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="20" fill="' + PANEL + '"/>' + say(left + 40, y + h * .6, n, count(a.t, x.value, .1 + i * .12), { fill: GOLD }) + say(left + 40, y + h - 52, l, cap(x.label))); }).join('') + (d.who ? show(a.t, .7, say(112, 970, fit(d.who, 52, wide, true), d.who, { fill: SOFT, body: true })) : ''), a);
  },
  trofeos(d, a) {
    const wide = a.photo ? 900 : 1700, per = d.n > 4 ? Math.ceil(d.n / 2) : d.n, size = Math.min(d.n > 4 ? 230 : 330, wide / per - 10), head = block(d.n + ' ' + d.label, 130, wide, 2);
    return frame(Array.from({ length: d.n }, (_, i) => show(a.t, i * Math.min(.14, .8 / d.n), cup(110 + (i % per) * (size + 10), (d.n > 4 ? 190 : 260) + Math.floor(i / per) * (size + 16), size), 0, -70)).join('') + show(a.t, .6, head.lines.map((l, i) => say(112, 810 + i * head.size * 1.02 - (head.lines.length - 1) * 40, head.size, l, { fill: GOLD })).join('')) + (d.who ? show(a.t, .8, say(112, 975, fit(d.who, 52, wide, true), d.who, { fill: SOFT, body: true })) : ''), a);
  },
  marcador(d, a) {
    const side = (name, uri, cx) => { const b = block(name, 72, 520, 2); return emblem(uri, name, cx, 420, 280) + b.lines.map((l, i) => say(cx, 680 + i * b.size * 1.05, b.size, l, { anchor: 'middle' })).join(''); };
    const foot = [d.comp, d.year].filter(Boolean).join(' · '), ink = { fill: '#0b1a12', anchor: 'middle' };
    return frame('<g transform="translate(0,70)">' + show(a.t, 0, side(d.a, a.imgA, 390), -160, 0) + show(a.t, 0, side(d.b, a.imgB, 1530), 160, 0) + show(a.t, .25, '<rect x="690" y="290" width="540" height="270" rx="24" fill="#f4f1e4"/>' + say(960, 478, 130, '-', ink)) + show(a.t, .6, say(820, 500, 220, d.sa, ink) + say(1100, 500, 220, d.sb, ink), 0, 30) + (foot ? show(a.t, .85, say(960, 900, fit(foot, 60, 1500), foot, { fill: GOLD, anchor: 'middle' })) : '') + '</g>', { ...a, photo: null });
  },
  versus(d, a) {
    const side = (name, uri, x, flip) => { const b = block(name, 92, 690, d.people && uri ? 1 : 2); return show(a.t, 0, '<rect x="' + x + '" y="190" width="760" height="720" rx="24" fill="' + PANEL + '"/>' + (d.people && uri ? '<clipPath id="c' + x + '"><rect x="' + x + '" y="190" width="760" height="520" rx="24"/></clipPath>' + pic(uri, x, 190, 760, 520, 'slice', ' clip-path="url(#c' + x + ')"') : uri || !d.people ? emblem(uri, name, x + 380, 450, 380) : '') +
      b.lines.map((l, i) => say(x + 380, (d.people && !uri ? 560 : 815) + i * b.size * 1.02 - (b.lines.length - 1) * 34, b.size, l, { anchor: 'middle', fill: flip ? '#fff' : GOLD })).join(''), flip ? 220 : -220, 0); };
    return frame(side(d.a, a.imgA, 110, false) + side(d.b, a.imgB, 1050, true) + show(a.t, .45, '<circle cx="960" cy="550" r="92" fill="#07120c" stroke="' + GOLD_DEEP + '" stroke-width="6"/>' + say(960, 578, 76, 'VS', { fill: GOLD, anchor: 'middle' }), 0, 0), { ...a, photo: null });
  },
  trayectoria(d, a) {
    const n = d.teams.length, step = 1640 / n, head = block(d.who, 104, 1500, 1), logos = a.logos || [], from = 140 + step / 2, to = 140 + step * (n - .5), p = a.t == null ? 1 : ease((a.t - .2) / .9);
    return frame(show(a.t, 0, head.lines.map(l => say(112, 270, head.size, l)).join('')) + (p ? '<path d="M' + from + ' 560 H' + (from + (to - from) * p).toFixed(1) + '" stroke="' + GREEN + '" stroke-width="10"/>' : '') +
      d.teams.map((t, i) => { const cx = 140 + step * (i + .5), b = block(t, 60, step - 40, 3); return show(a.t, .15 + i * (.75 / n), '<circle cx="' + cx + '" cy="560" r="138" fill="#0a1a12"/>' + emblem(logos[i], t, cx, 560, 230) + b.lines.map((l, k) => say(cx, 775 + k * b.size * 1.08, b.size, l, { anchor: 'middle', fill: i === n - 1 ? GOLD : '#fff' })).join('')); }).join(''), { ...a, photo: null });
  },
  cita(d, a) {
    const wide = a.photo ? 860 : 1600, b = block(d.quote, 104, wide, 6), lh = b.size * 1.16, top = 560 - (b.lines.length * lh) / 2 + b.size * .4;
    return frame(show(a.t, 0, say(100, Math.max(330, top - b.size * .75), 260, '“', { fill: GREEN })) + b.lines.map((l, i) => show(a.t, .15 + i * Math.min(.15, .7 / b.lines.length), say(112, top + 60 + i * lh, b.size, l), -60, 0)).join('') + show(a.t, .95, say(112, 975, fit(d.who, 56, wide, true), d.who, { fill: GOLD, body: true })), a);
  },
  fecha(d, a) {
    const wide = a.photo ? 880 : 1640, month = cap(d.month);
    return frame(show(a.t, 0, say(104, 590, 440, d.day, { fill: GOLD })) + show(a.t, .25, say(112, 770, fit(month, 150, wide), month)) + (d.year ? show(a.t, .45, say(112, 930, 110, d.year, { fill: SOFT })) : ''), a);
  }
};
/** SVG del gráfico. `art`: { photo, imgA, imgB, logos } como data URI. */
function svg(kind, data, art = {}) { if (!DRAW[kind]) throw Error('Gráfico desconocido: ' + kind); return DRAW[kind](data, art); }
async function uri(input, { w = 1000, h = 1100, cover = false } = {}) {
  if (!input) return null;
  try {
    const sharp = require('sharp'), x = sharp(input, { limitInputPixels: 120e6 }).rotate();
    return cover ? 'data:image/jpeg;base64,' + (await x.resize(w, h, { fit: 'cover', position: sharp.strategy.attention }).flatten({ background: '#0b1f16' }).jpeg({ quality: 88 }).toBuffer()).toString('base64')
      : 'data:image/png;base64,' + (await x.resize(w, h, { fit: 'inside' }).png().toBuffer()).toString('base64');
  } catch { return null; }
}
const render = async (kind, data, art) => require('sharp')(Buffer.from(svg(kind, data, art))).png({ compressionLevel: 6 }).toBuffer();
// ── Clip animado para el video ──
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const folder = root => { const dir = path.join(root, 'Recursos', 'Directos', 'Graficos', 'Relato'); fs.mkdirSync(dir, { recursive: true }); return dir; };
/** Guarda con qué se dibujó (datos, foto, escudos) para animarlo idéntico al exportar. */
function remember(root, kind, data, art) {
  const body = JSON.stringify({ kind, data, art }), id = crypto.createHash('sha256').update(body).digest('hex').slice(0, 24), file = path.join(folder(root), id + '.json');
  if (!fs.existsSync(file)) fs.writeFileSync(file, body);
  return id;
}
const pending = new Map();
/** Clip del gráfico: entra en 1,5 s y queda quieto. null si ya no existe la receta (se usa la imagen fija). */
async function clip(root, id, duration, media, signal) {
  if (!/^[a-f0-9]{24}$/.test(String(id))) return null;
  const dir = folder(root), recipe = path.join(dir, id + '.json'), seconds = Math.max(2, Math.ceil(duration + 1)), out = path.join(dir, id + '-v1-' + seconds + '.mp4');
  if (!fs.existsSync(recipe)) return null;
  if (fs.existsSync(out)) return out;
  if (pending.has(out)) return pending.get(out);
  const job = (async () => {
    const { kind, data, art } = JSON.parse(fs.readFileSync(recipe, 'utf8')), tmp = fs.mkdtempSync(path.join(dir, 'tmp-')), sharp = require('sharp'), last = Math.round(ANIMATED * 30);
    try {
      for (let i = 0; i <= last; i++) {
        if (signal?.aborted) throw Error('Animación cancelada');
        await sharp(Buffer.from(svg(kind, data, i === last ? art : { ...art, t: i / 30 }))).png({ compressionLevel: 1 }).toFile(path.join(tmp, String(i).padStart(3, '0') + '.png'));
      }
      const target = path.join(tmp, 'clip.mp4');
      await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '30', '-i', path.join(tmp, '%03d.png'), '-vf', 'tpad=stop_mode=clone:stop_duration=' + seconds, '-t', String(seconds), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', target], signal);
      fs.renameSync(target, out); return out;
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  })().finally(() => pending.delete(out));
  pending.set(out, job); return job;
}
module.exports = { remember, clip, ANIMATED, specFor, svg, render, uri, frame, widthOf, fit, block, LABEL, W, H };
