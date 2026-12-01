'use strict';
/**
 * Cuando no hay la foto exacta: tarjetas propias dibujadas en SVG (0 MB de descargas).
 *
 * Dato, versus, fecha y lugar, mapa, pizarra táctica, cita, marcador de TV,
 * trayectoria, comparativa, vitrina de trofeos, carta del jugador, camiseta y silueta
 * misteriosa. Usan lo que se sabe del momento (guion + Wikidata) y, si hay, el escudo,
 * la bandera o el retrato bajados al momento desde Wikimedia (pequeños, en caché).
 */
const fs = require('node:fs');
const path = require('node:path');

const W = 1920, H = 1080;
const GOLD = '#d4b15f', GOLD_LIGHT = '#f2d79f', GREEN = '#31c870', DARK = '#060c09', INK = '#0d1714';
const FONT = "'Arial Black','Segoe UI Black','Montserrat','Inter','Arial',sans-serif";
const FONT_TEXT = "'Segoe UI','Inter','Arial',sans-serif";
const KINDS = ['datos', 'versus', 'fecha', 'mapa', 'pizarra', 'cita', 'marcador', 'trayectoria', 'comparativa', 'vitrina', 'carta', 'camiseta', 'misterio'];
const LABELS = { datos: '📊 Dato', versus: '⚔️ Versus', fecha: '📅 Fecha y lugar', mapa: '🗺️ Mapa', pizarra: '📋 Pizarra táctica', cita: '💬 Cita', marcador: '📺 Marcador',
  trayectoria: '🛤️ Trayectoria', comparativa: '📈 Comparativa', vitrina: '🏆 Vitrina', carta: '🃏 Carta del jugador', camiseta: '👕 Camiseta', misterio: '❓ Silueta misteriosa',
  'foto:cabezon': '🎈 Cabezón', 'foto:anime': '✨ Anime', 'foto:habla': '🗣️ Cabeza que habla' };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const NUM_WORDS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, cien: 100 };

/** Cifras del guion: «672 goles», «tres Champions», «ocho Balones de Oro». */
function numbersIn(sentence) {
  const out = [];
  const re = /\b(\d{1,4}(?:[.,]\d{3})?|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|cien)\s+(goles|gol|t[ií]tulos|partidos|asistencias|copas|champions|balones de oro|bal[oó]n de oro|ligas|mundiales|temporadas|a[nñ]os|millones|trofeos|hat-?tricks|penaltis|minutos)\b/gi;
  let m;
  while ((m = re.exec(String(sentence)))) {
    const raw = m[1].toLowerCase();
    const n = NUM_WORDS[raw] ?? Number(raw.replace(/[.,]/g, ''));
    if (Number.isFinite(n) && !(n >= 1950 && n <= 2049 && !/goles|partidos|minutos/i.test(m[2]))) out.push({ n, label: m[2].toLowerCase() });
  }
  return out.slice(0, 4);
}
const scoreIn = s => { const m = /\b(\d{1,2})\s*(?:-|–|a)\s*(\d{1,2})\b/.exec(String(s)); return m && !/\b(19|20)\d{2}\b/.test(m[0]) ? [Number(m[1]), Number(m[2])] : null; };
const shirtIn = s => { const m = /\b(?:el|la|dorsal|camiseta|n[uú]mero)\s+(\d{1,2})\b/i.exec(String(s)); return m ? Number(m[1]) : null; };
const quoteIn = s => { const m = /[«"“]([^»"”]{8,140})[»"”]/.exec(String(s)); return m ? m[1] : null; };
const TROPHY = [[/bal[oó]n(es)? de oro/i, 'Balón de Oro'], [/champions/i, 'Champions'], [/mundial|copa del mundo/i, 'Mundial'], [/copa am[eé]rica/i, 'Copa América'],
  [/\bligas?\b/i, 'Liga'], [/\bcopa del rey\b/i, 'Copa del Rey'], [/eurocopa/i, 'Eurocopa'], [/bota de oro/i, 'Bota de Oro'], [/libertadores/i, 'Libertadores'], [/\bcopa\b/i, 'Copa']];
const trophiesIn = s => { const l = TROPHY.filter(([re]) => re.test(String(s))).map(([, n]) => n); return l.some(n => /^Copa /.test(n)) ? l.filter(n => n !== 'Copa') : l; };

/** Emoción de la frase (para los símbolos de anime y el orden de alternativas). */
function emotionOf(s) {
  const t = String(s).toLowerCase();
  if (/llor|l[aá]grima|triste|derrota|perdi[oó]|lesi[oó]n|lesionad|despedida|adi[oó]s|duelo|fracas/.test(t)) return 'triste';
  if (/expuls|tarjeta roja|furi|enoj|enfad|pelea|bronca|pol[eé]mic|insult/.test(t)) return 'enojado';
  if (/nadie (lo )?esperaba|sorpres|de repente|impresionante|incre[ií]ble|no lo pod[ií]a creer|incre[ií]ble/.test(t)) return 'sorpresa';
  if (/[¿?]|quiz[aá]s|dudas?|misterio|nadie sabe|qui[eé]n sabe/.test(t)) return 'duda';
  if (/amor|[ií]dolo|cari[nñ]o|coraz[oó]n|afici[oó]n|hinchada|lo aman/.test(t)) return 'amor';
  if (/gan[oó]|campe[oó]n|celebr|festej|t[ií]tulo|alegr|feliz|sonri/.test(t)) return 'feliz';
  return null;
}

/** Efecto animado que pide la frase (fiesta, racha, choque). */
function overlayOf(s) {
  const t = String(s).toLowerCase();
  if (/campe[oó]n|levant[oó]|t[ií]tulo|trofeo|celebr|festej|copa/.test(t)) return 'confeti';
  if (/racha|en llamas|imparable|r[eé]cord|on fire|hist[oó]ric/.test(t)) return 'fuego';
  if (/pol[eé]mic|choque|rivalidad|cl[aá]sico|pelea|duelo|tormenta|expuls/.test(t)) return 'rayos';
  return null;
}

/** Orden automático de alternativas para un momento sin foto (la primera se pone; 🔄 recorre las demás). */
function alternatives(m, { hasPerson = false } = {}) {
  const s = m.sentence || '';
  const nums = numbersIn(s);
  const list = [];
  if (scoreIn(s)) list.push('marcador');
  if (nums.length >= 2) list.push('comparativa');
  if (nums.length) list.push('datos');
  if (trophiesIn(s).length && /gan|levant|campe|t[ií]tulo|conquist|suma|tiene/i.test(s)) list.push('vitrina');
  if (/\b(vs\.?|contra|frente a|ante|rival|duelo|cara a cara)\b/i.test(s) && (m.rival || m.club)) list.push('versus');
  if (quoteIn(s) || /\b(dijo|declar[oó]|afirm[oó]|confes[oó]|asegur[oó])\b/i.test(s)) list.push('cita');
  if (/t[aá]ctic|sistema|\b\d-\d-\d\b|presi[oó]n|contragolpe|jugada|esquema|pizarra/i.test(s)) list.push('pizarra');
  if (m.places?.length) list.push('mapa');
  if (m.year || m.events?.length || m.places?.length) list.push('fecha');
  if (/trayectoria|carrera|pas[oó] por|clubes|fich[oó]|lleg[oó] al|debut/i.test(s)) list.push('trayectoria');
  if (hasPerson) {
    const e = emotionOf(s);
    if (e) list.push('foto:anime');
    list.push('foto:cabezon', 'foto:habla');
    if (!e) list.push('foto:anime');
  }
  list.push('carta', 'trayectoria', 'camiseta', 'datos', 'fecha', 'misterio');
  return [...new Set(list)];
}

// ── piezas de dibujo ─────────────────────────────────────────────────────────
function backdrop(seed = 1, tone = GREEN) {
  let x = seed >>> 0 || 1;
  const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  const stripes = Array.from({ length: 9 }, (_, i) => '<rect x="' + (i * 240 - 120) + '" y="-200" width="120" height="1500" fill="#ffffff" opacity="' + (0.012 + rnd() * 0.02).toFixed(3) + '" transform="rotate(18 960 540)"/>').join('');
  return '<defs><radialGradient id="bg" cx="0.3" cy="0.25" r="1.1"><stop offset="0" stop-color="#16302a"/><stop offset="0.55" stop-color="' + INK + '"/><stop offset="1" stop-color="#020504"/></radialGradient>' +
    '<linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="' + GOLD + '"/><stop offset="1" stop-color="' + GOLD_LIGHT + '"/></linearGradient>' +
    '<filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-opacity="0.55"/></filter></defs>' +
    '<rect width="' + W + '" height="' + H + '" fill="url(#bg)"/>' + stripes +
    '<rect x="0" y="' + (H - 14) + '" width="' + W + '" height="14" fill="' + tone + '"/>';
}
const svg = body => '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + body + '</svg>';
const t = (x, y, size, str, { fill = '#fff', anchor = 'start', font = FONT, weight = 900, spacing = 0, opacity = 1 } = {}) =>
  '<text x="' + x + '" y="' + y + '" font-family="' + font + '" font-weight="' + weight + '" font-size="' + size + '" fill="' + fill + '" text-anchor="' + anchor + '"' + (spacing ? ' letter-spacing="' + spacing + '"' : '') + (opacity < 1 ? ' opacity="' + opacity + '"' : '') + '>' + esc(str) + '</text>';
const fitSize = (str, max, width, k = 0.62) => Math.max(28, Math.min(max, Math.floor(width / Math.max(1, String(str).length * k))));
/** Parte un texto en líneas de hasta n caracteres. */
function wrap(str, n, maxLines = 4) {
  const out = [];
  let line = '';
  for (const w of String(str).split(/\s+/)) {
    if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) out.push(line);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return out;
}
const dataUri = file => { try { return file && fs.existsSync(file) ? 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') : null; } catch { return null; } };
const img = (uri, x, y, w, h, extra = '') => uri ? '<image href="' + uri + '" xlink:href="' + uri + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid meet"' + extra + '/>' : '';

const ICONS = {
  trofeo: (x, y, s, c = 'url(#gold)') => '<g transform="translate(' + x + ',' + y + ') scale(' + s / 100 + ')" fill="' + c + '"><path d="M30 8h40v28c0 16-9 28-20 30-11-2-20-14-20-30z"/><path d="M30 14H14c0 18 8 26 18 28l2-8c-6-2-10-8-10-14h6zM70 14h16c0 18-8 26-18 28l-2-8c6-2 10-8 10-14h-6z"/><rect x="45" y="64" width="10" height="14"/><rect x="32" y="78" width="36" height="8" rx="2"/><rect x="26" y="86" width="48" height="10" rx="3"/></g>',
  balon: (x, y, s) => '<g transform="translate(' + x + ',' + y + ') scale(' + s / 100 + ')"><circle cx="50" cy="50" r="46" fill="#fff" stroke="#111" stroke-width="4"/><path d="M50 30l17 12-6 20H39l-6-20z" fill="#111"/><path d="M50 30V6M67 42l22-8M61 62l14 20M39 62L25 82M33 42l-22-8" stroke="#111" stroke-width="4"/></g>',
  pin: (x, y, s, c = '#ff4d4d') => '<g transform="translate(' + x + ',' + y + ') scale(' + s / 100 + ')"><path d="M50 98C30 66 14 52 14 34a36 36 0 0 1 72 0c0 18-16 32-36 64z" fill="' + c + '" stroke="#fff" stroke-width="5"/><circle cx="50" cy="34" r="13" fill="#fff"/></g>',
  silueta: (x, y, s, c = '#0b0f0e') => '<g transform="translate(' + x + ',' + y + ') scale(' + s / 100 + ')" fill="' + c + '"><circle cx="50" cy="22" r="17"/><path d="M22 46c4-6 14-9 28-9s24 3 28 9l8 34c1 5-5 7-8 3l-8-20-2 40 8 46c1 6-8 8-10 2l-14-40-14 40c-2 6-11 4-10-2l8-46-2-40-8 20c-3 4-9 2-8-3z"/></g>'
};
const panel = (x, y, w, h, r = 28, fill = '#0b1512', stroke = GOLD) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="4" filter="url(#sh)"/>';
const tag = (x, y, str) => { const w = 48 + str.length * 30; return '<rect x="' + x + '" y="' + (y - 48) + '" width="' + w + '" height="64" rx="32" fill="' + GREEN + '"/>' + t(x + w / 2, y - 4, 34, str.toUpperCase(), { anchor: 'middle', fill: DARK, spacing: 3 }); };
const surname = name => String(name || '').trim().split(/\s+/).at(-1) || '';

// ── cada tarjeta ─────────────────────────────────────────────────────────────
const BUILD = {
  datos(d) {
    const nums = d.numbers?.length ? d.numbers : d.birth ? [{ n: d.year && d.birth ? d.year - d.birth : new Date().getFullYear() - d.birth, label: d.year ? 'años en ' + d.year : 'años' }] : [{ n: d.teams?.length || 1, label: 'clubes' }];
    const big = nums[0];
    return backdrop(3) + tag(120, 190, d.year ? 'Dato · ' + d.year : 'Dato') +
      t(120, 640, fitSize(String(big.n), 420, 900, 0.7), String(big.n), { fill: 'url(#gold)' }) +
      t(130, 760, 86, big.label.toUpperCase(), { spacing: 4 }) +
      t(130, 870, 54, d.who || '', { font: FONT_TEXT, weight: 700, fill: '#cfe9dc' }) +
      nums.slice(1, 3).map((x, i) => panel(1180, 250 + i * 300, 600, 240) + t(1480, 400 + i * 300, 120, String(x.n), { anchor: 'middle', fill: GOLD_LIGHT }) + t(1480, 455 + i * 300, 40, x.label.toUpperCase(), { anchor: 'middle', font: FONT_TEXT, weight: 700, spacing: 3 })).join('') +
      (nums.length < 2 ? ICONS.balon(1300, 300, 420) : '');
  },
  versus(d) {
    const left = d.who || 'Jugador', right = d.rival || d.club || 'Rival';
    const side = (x, name, uri, color) => panel(x, 200, 720, 660, 40, '#0b1512', color) + (uri ? img(uri, x + 160, 250, 400, 400) : ICONS.silueta(x + 230, 260, 260, '#1d2a26')) +
      t(x + 360, 760, fitSize(surname(name).toUpperCase(), 92, 640), surname(name).toUpperCase(), { anchor: 'middle' }) + t(x + 360, 820, 36, name, { anchor: 'middle', font: FONT_TEXT, weight: 600, fill: '#a9cbbd' });
    return backdrop(5) + side(140, left, d.portrait || d.crest, GREEN) + side(1060, right, d.rivalImage, '#e05a4d') +
      '<polygon points="960,330 1010,500 970,500 1020,700 900,470 945,470 910,330" fill="url(#gold)" filter="url(#sh)"/>' + t(960, 980, 120, 'VS', { anchor: 'middle', fill: 'url(#gold)' });
  },
  fecha(d) {
    const year = d.year ? String(d.year) : '';
    const ev = (d.events || [])[0] || '';
    const place = d.place?.name || (d.places || [])[0] || '';
    return backdrop(7) + panel(160, 170, 760, 740, 46) +
      '<rect x="160" y="170" width="760" height="170" rx="46" fill="' + GREEN + '"/><rect x="160" y="290" width="760" height="50" fill="' + GREEN + '"/>' +
      t(540, 285, 84, ev ? ev.toUpperCase() : 'MOMENTO', { anchor: 'middle', fill: DARK }) +
      t(540, 700, fitSize(year || '—', 300, 680, 0.62), year || '—', { anchor: 'middle', fill: 'url(#gold)' }) +
      t(540, 830, 46, d.who || '', { anchor: 'middle', font: FONT_TEXT, weight: 700, fill: '#cfe9dc' }) +
      (place ? ICONS.pin(1120, 300, 230) + t(1380, 470, fitSize(place, 110, 560), place, { fill: '#fff' }) + t(1380, 545, 44, d.place?.countryName || '', { font: FONT_TEXT, weight: 600, fill: '#a9cbbd' }) : ICONS.trofeo(1240, 280, 460)) +
      (d.club ? t(1120, 840, 52, d.club, { font: FONT_TEXT, weight: 700, fill: GOLD_LIGHT }) : '');
  },
  mapa(d) {
    const map = worldMap();
    const p = d.place;
    const mx = 60, my = 120, mw = 1800, mh = 900;
    const px = p ? mx + (p.lon + 180) / 360 * mw : null, py = p ? my + (90 - p.lat) / 180 * mh : null;
    const countries = map ? map.paises.map(c => '<path d="' + c.d + '" fill="' + (p?.iso && c.id === p.iso ? GREEN : '#22332d') + '" stroke="#0b1512" stroke-width="1.2"/>').join('') : '';
    const label = p?.name || (d.places || [])[0] || 'Lugar';
    return backdrop(9) + '<g transform="translate(' + mx + ',' + my + ') scale(' + mw / 2000 + ',' + mh / 1000 + ')">' + countries + '</g>' +
      (p ? '<circle cx="' + px + '" cy="' + py + '" r="60" fill="' + GREEN + '" opacity="0.25"/>' + ICONS.pin(px - 45, py - 98, 90) : '') +
      panel(80, 60, Math.min(1100, 120 + label.length * 46), 120, 60) + t(130, 145, 66, label) + (d.year ? t(1840, 145, 66, String(d.year), { anchor: 'end', fill: 'url(#gold)' }) : '');
  },
  pizarra(d) {
    const chalk = 'stroke="#f4f7f2" stroke-width="6" fill="none" stroke-linecap="round" opacity="0.9"';
    const X = (x, y) => '<path d="M' + (x - 26) + ' ' + (y - 26) + 'l52 52M' + (x + 26) + ' ' + (y - 26) + 'l-52 52" ' + chalk + '/>';
    const O = (x, y) => '<circle cx="' + x + '" cy="' + y + '" r="28" ' + chalk + '/>';
    return '<defs><filter id="sh"><feDropShadow dx="0" dy="10" stdDeviation="14" flood-opacity="0.5"/></filter></defs><rect width="' + W + '" height="' + H + '" fill="#4a3424"/>' +
      '<rect x="60" y="60" width="1800" height="960" rx="24" fill="#1f5a33"/>' +
      Array.from({ length: 10 }, (_, i) => '<rect x="' + (60 + i * 180) + '" y="60" width="90" height="960" fill="#ffffff" opacity="0.035"/>').join('') +
      '<g ' + chalk + '><rect x="120" y="120" width="1680" height="840"/><line x1="960" y1="120" x2="960" y2="960"/><circle cx="960" cy="540" r="120"/><rect x="120" y="330" width="230" height="420"/><rect x="1570" y="330" width="230" height="420"/></g>' +
      [[480, 300], [520, 540], [480, 780], [760, 420], [760, 660]].map(([x, y]) => O(x, y)).join('') +
      [[1240, 360], [1200, 600], [1420, 480], [1160, 800]].map(([x, y]) => X(x, y)).join('') +
      '<path d="M790 420 C 950 300, 1080 330, 1180 360" ' + chalk + ' stroke-dasharray="18 16"/><path d="M1180 360 l-34 -6 m34 6 l-18 28" ' + chalk + '/>' +
      '<path d="M790 660 C 980 760, 1250 700, 1400 520" ' + chalk + '/><path d="M1400 520 l-6 36 m6 -36 l-32 14" ' + chalk + '/>' +
      '<rect x="120" y="840" width="' + Math.min(1100, 80 + ((d.events || [])[0] || d.who || 'Jugada').length * 40) + '" height="96" rx="12" fill="#163f25" opacity="0.85"/>' +
      t(150, 908, 56, ((d.events || [])[0] || d.who || 'Jugada').toUpperCase(), { fill: '#f4f7f2', font: "'Comic Sans MS','Segoe Print','Arial',sans-serif", weight: 700 });
  },
  cita(d) {
    const q = quoteIn(d.sentence) || d.sentence || '';
    const lines = wrap(q, 34, 4);
    const size = lines.length > 3 ? 70 : 82;
    return backdrop(11) + t(120, 360, 400, '“', { fill: 'url(#gold)', opacity: 0.9 }) +
      lines.map((l, i) => t(220, 380 + i * (size + 26), size, l, { font: FONT_TEXT, weight: 800 })).join('') +
      '<rect x="220" y="' + (420 + lines.length * (size + 26)) + '" width="120" height="8" fill="' + GREEN + '"/>' +
      t(220, 500 + lines.length * (size + 26), 56, '— ' + (d.who || ''), { font: FONT_TEXT, weight: 700, fill: GOLD_LIGHT }) +
      (d.portrait ? '<clipPath id="pc"><circle cx="1600" cy="300" r="190"/></clipPath><circle cx="1600" cy="300" r="200" fill="' + GOLD + '"/>' + img(d.portrait, 1410, 110, 380, 380, ' clip-path="url(#pc)" preserveAspectRatio="xMidYMid slice"') : '');
  },
  marcador(d) {
    const [a, b] = scoreIn(d.sentence) || [1, 0];
    const home = d.club || d.who || 'Local', away = d.rival || 'Rival';
    const abbr = n => surname(n).slice(0, 3).toUpperCase() || '???';
    return backdrop(13) + '<rect x="260" y="380" width="1400" height="240" rx="20" fill="#0a0f0d" filter="url(#sh)"/>' +
      '<rect x="260" y="380" width="560" height="240" rx="20" fill="#13392a"/><rect x="1100" y="380" width="560" height="240" rx="20" fill="#3a1714"/>' +
      (d.crest ? img(d.crest, 290, 410, 180, 180) : '') + (d.rivalImage ? img(d.rivalImage, 1450, 410, 180, 180) : '') +
      t(650, 545, 110, abbr(home), { anchor: 'middle' }) + t(1270, 545, 110, abbr(away), { anchor: 'middle' }) +
      '<rect x="820" y="400" width="280" height="200" fill="#f4f1e6"/>' + t(960, 555, 150, a + '-' + b, { anchor: 'middle', fill: DARK }) +
      '<rect x="760" y="640" width="400" height="70" rx="10" fill="' + GREEN + '"/>' + t(960, 692, 44, d.year ? 'FINAL · ' + d.year : 'FINAL', { anchor: 'middle', fill: DARK, spacing: 4 }) +
      t(960, 300, 52, ((d.events || [])[0] || '').toUpperCase(), { anchor: 'middle', fill: GOLD_LIGHT, spacing: 6 });
  },
  trayectoria(d) {
    const teams = (d.teams || []).filter(x => !x.national).slice(0, 7);
    const list = teams.length ? teams : [{ name: d.club || 'Club', from: d.year || null }];
    const step = 1600 / Math.max(1, list.length);
    return backdrop(15) + tag(120, 190, 'Trayectoria') + t(120, 300, 84, d.who || '') +
      '<line x1="160" y1="620" x2="1760" y2="620" stroke="url(#gold)" stroke-width="10" stroke-linecap="round"/>' +
      list.map((x, i) => {
        const cx = 160 + step * (i + 0.5);
        const cur = d.club && x.name === d.club;
        return '<circle cx="' + cx + '" cy="620" r="' + (cur ? 42 : 30) + '" fill="' + (cur ? GREEN : INK) + '" stroke="' + GOLD + '" stroke-width="6"/>' +
          t(cx, 540, 44, (x.from || '') + (x.to ? '–' + String(x.to).slice(-2) : x.from ? '–' : ''), { anchor: 'middle', fill: GOLD_LIGHT }) +
          wrap(x.name, 14, 2).map((l, k) => t(cx, 720 + k * 48, 38, l, { anchor: 'middle', font: FONT_TEXT, weight: cur ? 800 : 600, fill: cur ? '#fff' : '#b9d6ca' })).join('');
      }).join('') + (d.crest ? img(d.crest, 1560, 120, 220, 220) : '');
  },
  comparativa(d) {
    const nums = (d.numbers || []).slice(0, 4);
    const max = Math.max(1, ...nums.map(x => x.n));
    return backdrop(17) + tag(120, 190, 'Comparativa') + t(120, 300, 72, d.who || '') +
      nums.map((x, i) => {
        const y = 400 + i * 150, w = Math.max(30, 1250 * x.n / max);
        return '<rect x="420" y="' + y + '" width="' + w + '" height="96" rx="14" fill="' + (i ? '#2e5a4a' : 'url(#gold)') + '"/>' +
          t(390, y + 66, 48, x.label.toUpperCase(), { anchor: 'end', font: FONT_TEXT, weight: 800 }) + t(440 + w, y + 70, 64, String(x.n), { fill: i ? '#fff' : GOLD_LIGHT });
      }).join('');
  },
  vitrina(d) {
    const names = trophiesIn(d.sentence);
    const nums = numbersIn(d.sentence);
    const items = (names.length ? names : ['Títulos']).slice(0, 3);
    return backdrop(19) + '<rect x="140" y="140" width="1640" height="760" rx="30" fill="#0e1d18" stroke="' + GOLD + '" stroke-width="6"/>' +
      '<rect x="140" y="760" width="1640" height="30" fill="#2a1d12"/><rect x="140" y="470" width="1640" height="20" fill="#2a1d12" opacity="0.8"/>' +
      items.map((n, i) => {
        const cx = 140 + 1640 / items.length * (i + 0.5);
        const key = n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 4);
        const count = Math.min(8, nums.find(x => x.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').startsWith(key))?.n || (items.length === 1 && nums[0]?.n) || 1);
        const s = count > 4 ? 90 : 150;
        return Array.from({ length: count }, (_, k) => ICONS.trofeo(cx - (count * s * 0.7) / 2 + k * s * 0.7 - s * 0.15, 760 - s * (count > 4 && k % 2 ? 2.9 : 1) - 10, s)).join('') +
          t(cx, 860, 52, (count > 1 ? count + '× ' : '') + n.toUpperCase(), { anchor: 'middle', fill: GOLD_LIGHT });
      }).join('') + t(960, 1010, 50, d.who || '', { anchor: 'middle', font: FONT_TEXT, weight: 700 });
  },
  carta(d) {
    const name = surname(d.who).toUpperCase();
    return backdrop(21) + '<g filter="url(#sh)"><path d="M660 90h600l60 80v700l-360 140-360-140V170z" fill="url(#gold)"/><path d="M690 125h540l45 60v668l-315 123-315-123V185z" fill="#101b17"/></g>' +
      (d.portrait ? '<clipPath id="cc"><path d="M700 140h520l40 50v380H660V190z"/></clipPath>' + img(d.portrait, 660, 140, 600, 430, ' clip-path="url(#cc)" preserveAspectRatio="xMidYMin slice"') : ICONS.silueta(820, 170, 280, '#24352f')) +
      t(960, 660, fitSize(name, 100, 520), name, { anchor: 'middle', fill: GOLD_LIGHT }) +
      '<line x1="740" y1="690" x2="1180" y2="690" stroke="' + GOLD + '" stroke-width="3"/>' +
      t(960, 760, 40, d.club || '', { anchor: 'middle', font: FONT_TEXT, weight: 700 }) +
      t(960, 830, 36, [d.birth ? 'Nacido en ' + d.birth : '', d.height ? Math.round(d.height * (d.height < 3 ? 100 : 1)) + ' cm' : ''].filter(Boolean).join(' · '), { anchor: 'middle', font: FONT_TEXT, weight: 600, fill: '#a9cbbd' }) +
      (d.crest ? img(d.crest, 1080, 860, 110, 110) : '') + (d.flag ? img(d.flag, 730, 880, 130, 80) : '');
  },
  camiseta(d) {
    const [c1, c2] = d.colors || ['#1e4fbf', '#c4162a'];
    const num = shirtIn(d.sentence) || 10;
    const name = surname(d.who).toUpperCase();
    return backdrop(23) + '<g filter="url(#sh)" transform="translate(560,120)"><path d="M200 0h400l200 120-90 150-70-40v600H160V230l-70 40L0 120z" fill="' + c1 + '" stroke="#0005" stroke-width="6"/>' +
      '<path d="M330 0q70 70 140 0" fill="none" stroke="' + c2 + '" stroke-width="22"/><path d="M200 0l-200 120 30 50 190-110zM600 0l200 120-30 50-190-110z" fill="' + c2 + '" opacity="0.85"/></g>' +
      t(960, 400, fitSize(name, 110, 560), name, { anchor: 'middle', fill: '#fff' }) + t(960, 760, 380, String(num), { anchor: 'middle', fill: '#fff' }) +
      (d.crest ? img(d.crest, 1400, 760, 180, 180) : '');
  },
  misterio(d) {
    return '<defs><radialGradient id="sp" cx="0.5" cy="0.45" r="0.6"><stop offset="0" stop-color="#2fb0e8"/><stop offset="1" stop-color="#03141c"/></radialGradient></defs>' +
      '<rect width="' + W + '" height="' + H + '" fill="url(#sp)"/>' + ICONS.silueta(760, 150, 400, '#05090b') +
      t(1440, 560, 420, '?', { fill: '#0a0f12', anchor: 'middle' }) + t(960, 1000, 64, '¿QUIÉN ES?', { anchor: 'middle', fill: '#e8f6ff', spacing: 8 });
  }
};

let MAP = null;
function worldMap() {
  if (MAP) return MAP;
  try { MAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'mapa-mundo.json'), 'utf8')); } catch { MAP = null; }
  return MAP;
}

/** Colores dominantes de un escudo (para la camiseta). */
async function colorsOf(file) {
  try {
    const sharp = require('sharp');
    const { data, info } = await sharp(file).resize(48, 48, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bins = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn < 40 && (mx > 225 || mx < 30)) continue;        // sin blancos ni negros puros
      const k = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5);
      bins.set(k, (bins.get(k) || 0) + 1);
    }
    const top = [...bins].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => '#' + k.split(',').map(v => ((Number(v) << 5) + 16).toString(16).padStart(2, '0')).join(''));
    void info;
    return top.length ? [top[0], top[1] || '#ffffff'] : null;
  } catch { return null; }
}

/** PNG 1920×1080 de una tarjeta. `data` = momento + persona + archivos de escudo/bandera/retrato. */
async function render(kind, data) {
  const build = BUILD[kind];
  if (!build) throw Error('Tarjeta desconocida: ' + kind);
  const d = { ...data, portrait: dataUri(data.portraitFile), crest: dataUri(data.crestFile), flag: dataUri(data.flagFile), rivalImage: dataUri(data.rivalFile),
    numbers: data.numbers || numbersIn(data.sentence) };
  if (kind === 'camiseta' && !d.colors && data.crestFile) d.colors = await colorsOf(data.crestFile);
  const sharp = require('sharp');
  return sharp(Buffer.from(svg(build(d)))).png({ compressionLevel: 6 }).toBuffer();
}

// ── Tarjetas «al lado» (1080 × 1080): van en el hueco libre mientras tú pasas a un lado ──
const EMOJI_DIR = path.join(__dirname, '..', 'assets', 'emoji');
const EMOJI_OF = { sorpresa: '1f631', fuego: '1f525', triste: '1f62d', goat: '1f410', rey: '1f451', gol: '26bd', explota: '1f92f', risa: '1f602', enojado: '1f621', duda: '1f914',
  amor: '1f60d', fiesta: '1f973', trofeo: '1f3c6', ojos: '1f440', cien: '1f4af', muerto: '1f480', pena: '1f622', aplauso: '1f44f', wow: '1f62e', furia: '1f92c', arquero: '1f9e4',
  alerta: '1f6a8', estrella: '2b50', boom: '1f4a5', crack: '1f60e', carcajada: '1f923', verguenza: '1f633', fuerza: '1f4aa', manos: '1f64c' };
const EMOJI_CHAR = { '😱': 'sorpresa', '🔥': 'fuego', '😭': 'triste', '🐐': 'goat', '👑': 'rey', '⚽': 'gol', '🤯': 'explota', '😂': 'risa', '😡': 'enojado', '🤔': 'duda', '😍': 'amor',
  '🥳': 'fiesta', '🏆': 'trofeo', '👀': 'ojos', '💯': 'cien', '💀': 'muerto', '😢': 'pena', '👏': 'aplauso', '😮': 'wow', '🤬': 'furia', '🧤': 'arquero', '🚨': 'alerta', '⭐': 'estrella',
  '💥': 'boom', '😎': 'crack', '🤣': 'carcajada', '😳': 'verguenza', '💪': 'fuerza', '🙌': 'manos' };
/** Emoji para una frase (por su emoción o palabras). */
function emojiFor(sentence) {
  const t = String(sentence).toLowerCase();
  if (/golazo|\bgol\b|goles/.test(t)) return 'gol';
  if (/r[eé]cord|hist[oó]ric|incre[ií]ble|nunca antes/.test(t)) return 'explota';
  if (/racha|imparable|en llamas|on fire/.test(t)) return 'fuego';
  if (/el mejor|leyenda|goat|m[aá]s grande/.test(t)) return 'goat';
  if (/campe[oó]n|t[ií]tulo|copa|trofeo/.test(t)) return 'trofeo';
  if (/arquero|portero|atajad/.test(t)) return 'arquero';
  if (/var|pol[eé]mic|alerta|ojo con/.test(t)) return 'alerta';
  return { sorpresa: 'sorpresa', triste: 'triste', enojado: 'enojado', duda: 'duda', amor: 'amor', feliz: 'fiesta' }[emotionOf(t)] || null;
}
/** Pegatina (palabra grande) si la frase la pide. */
function stickerFor(sentence) {
  const t = String(sentence).toLowerCase();
  if (/golazo/.test(t)) return '¡GOLAZO!';
  if (/remont/.test(t)) return '¡REMONTADA!';
  if (/hist[oó]ric|r[eé]cord/.test(t)) return '¡HISTÓRICO!';
  if (/hat.?trick|triplete|tres goles/.test(t)) return '¡HAT-TRICK!';
  if (/pol[eé]mic|var\b/.test(t)) return '¡POLÉMICA!';
  if (/campe[oó]n/.test(t)) return '¡CAMPEONES!';
  return null;
}
async function side(kind, d = {}) {
  const sharp = require('sharp');
  const S = 1080;
  const bg = '<defs><radialGradient id="r" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#1b3a2e"/><stop offset="1" stop-color="#050b08"/></radialGradient></defs><rect width="' + S + '" height="' + S + '" fill="url(#r)"/>';
  let body = '';
  if (kind === 'dato') {
    const n = String(d.number ?? '').slice(0, 6), label = String(d.label || '').toUpperCase().slice(0, 22), extra = String(d.extra || '').toUpperCase().slice(0, 26);
    body = t(S / 2, 560, fitSize(n, 420, 900, 0.62), n, { anchor: 'middle', fill: 'url(#gold)' }) + t(S / 2, 690, fitSize(label, 96, 940), label, { anchor: 'middle' }) +
      (extra ? t(S / 2, 800, 58, extra, { anchor: 'middle', font: FONT_TEXT, weight: 800, fill: GREEN }) : '');
  } else if (kind === 'pegatina') {
    const pts = Array.from({ length: 32 }, (_, i) => { const r = i % 2 ? 330 : 500, a = Math.PI * 2 * i / 32; return (S / 2 + r * Math.cos(a)).toFixed(0) + ',' + (S / 2 + r * 0.8 * Math.sin(a)).toFixed(0); }).join(' ');
    const w = String(d.text || '¡WOW!').toUpperCase().slice(0, 14);
    body = '<g transform="rotate(-8 540 540)"><polygon points="' + pts + '" fill="#e4002b" stroke="#fff" stroke-width="14"/>' + t(S / 2, 590, fitSize(w, 170, 820, 0.66), w, { anchor: 'middle', fill: '#ffd400' }) + '</g>';
  } else if (kind === 'escudo' || kind === 'emoji') {
    const file = kind === 'emoji' ? path.join(EMOJI_DIR, (EMOJI_OF[d.name] || EMOJI_OF[EMOJI_CHAR[d.name]] || EMOJI_OF.sorpresa) + '.svg') : d.crestFile;
    const icon = file && fs.existsSync(file) ? await sharp(fs.readFileSync(file), { density: 300 }).resize(kind === 'emoji' ? 720 : 620, kind === 'emoji' ? 720 : 620, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer() : null;
    const glow = '<circle cx="540" cy="' + (kind === 'emoji' ? 540 : 470) + '" r="400" fill="' + (kind === 'emoji' ? '#ffd76a' : GREEN) + '" opacity=".16"/>';
    const name = kind === 'escudo' ? t(S / 2, 960, fitSize(String(d.name || '').toUpperCase(), 92, 980), String(d.name || '').toUpperCase(), { anchor: 'middle' }) : '';
    const base = await sharp(Buffer.from(svg2(S, backdropDefs() + bg + glow + name))).png().toBuffer();
    if (!icon) return kind === 'escudo' ? side('pegatina', { text: d.name }) : base;
    const size = kind === 'emoji' ? 720 : 620;
    return sharp(base).composite([{ input: icon, left: (S - size) / 2, top: kind === 'emoji' ? 180 : 160 }]).png().toBuffer();
  }
  return sharp(Buffer.from(svg2(S, backdropDefs() + bg + body))).png().toBuffer();
}
const backdropDefs = () => '<defs><linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="' + GOLD + '"/><stop offset="1" stop-color="' + GOLD_LIGHT + '"/></linearGradient></defs>';
const svg2 = (S, body) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + S + '" height="' + S + '" viewBox="0 0 ' + S + ' ' + S + '">' + body + '</svg>';

module.exports = { side, emojiFor, stickerFor, EMOJI_OF, EMOJI_CHAR, KINDS, LABELS, render, alternatives, numbersIn, scoreIn, quoteIn, trophiesIn, emotionOf, overlayOf, colorsOf, W, H };
