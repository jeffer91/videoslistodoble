'use strict';
/**
 * Videos semilargos · formatos. Todo lo que cambia entre un top, unas curiosidades o una comparación vive aquí:
 * cómo se reconoce, qué guion se pide a la IA, cuánto mide, qué tono tiene y a qué listas de YouTube va.
 * El resto de la app solo pregunta «¿qué formato es?» y usa la ficha.
 *
 * En el guion, cada parte puede traer una línea que no se lee: «PANTALLA: dato | dato». De ahí salen las
 * pantallas de cada formato: así nada se adivina ni se inventa.
 */
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const short = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const WPS = 2.55, MAX = 5;

/**
 * unit: cómo se llama cada parte · desc: cuenta hacia atrás · intro/each/close: palabras de cada tramo
 * colors: [claro, fuerte] · enter: animación al empezar cada parte · moods: energía de cada parte, en orden
 * tone: tempo y modo de la música · words: textos de miniatura
 */
const F = {
  historia: { name: 'Historia', hint: 'Un jugador, un club o un partido contado como un relato', colors: ['#f2d79f', '#d4b15f'], style: 'epico' },
  top: { name: 'Top', hint: 'Los mejores, los peores, los más…', unit: 'Puesto', desc: true, count: 5, intro: 45, each: 90, close: 30, colors: ['#ffdf8a', '#e0ac35'], enter: 'golpe', moods: ['historia', 'historia', 'tension', 'tension', 'epica'], style: 'epico', words: n => ['TOP ' + n, 'EL NÚMERO 1', '¿QUIÉN ES EL 1?'] },
  curiosidades: { name: 'Curiosidades', hint: 'Datos que casi nadie sabe', unit: 'Dato', count: 5, intro: 40, each: 90, close: 30, colors: ['#8ff0e4', '#1fb8a8'], enter: 'giro', moods: ['historia', 'tension', 'historia', 'tension', 'epica'], tone: { major: true, bpm: 1.08 }, style: 'rapido', words: n => ['¿LO SABÍAS?', n + ' DATOS', 'NADIE LO CUENTA'] },
  comparacion: { name: 'Comparación', hint: 'Dos jugadores o equipos, cara a cara', unit: 'Ronda', count: 5, intro: 45, each: 85, close: 45, colors: ['#8fc3ff', '#3d8bf0'], enter: 'parte', moods: ['tension', 'historia', 'tension', 'historia', 'epica'], tone: { bpm: 1.06 }, style: 'rapido', words: () => ['¿QUIÉN GANA?', 'CARA A CARA', 'EL DUELO'] },
  record: { name: 'Récord', hint: 'Una marca y quién puede romperla', unit: 'Clave', count: 4, intro: 45, each: 105, close: 35, colors: ['#ffc08a', '#f07f2a'], enter: 'cuenta', moods: ['historia', 'tension', 'epica', 'tension'], style: 'epico', words: () => ['RÉCORD', 'IMPOSIBLE', 'NADIE MÁS'] },
  explicacion: { name: 'Explicación', hint: 'Cómo funciona un torneo, una regla o un sorteo', unit: 'Paso', count: 5, intro: 40, each: 85, close: 40, colors: ['#a9dcff', '#4aa8e8'], enter: 'paso', moods: ['historia'], tone: { major: true, bpm: 0.98 }, style: 'emotivo', words: () => ['ASÍ FUNCIONA', 'EXPLICADO', 'FÁCIL Y RÁPIDO'] },
  dia: { name: 'Un día como hoy', hint: 'Lo que pasó en esta fecha', unit: 'Hecho', count: 4, intro: 40, each: 105, close: 35, colors: ['#ecd3a6', '#b98a4e'], enter: 'hoja', moods: ['historia', 'drama', 'historia', 'epica'], tone: { bpm: 0.95 }, style: 'emotivo', words: () => ['UN DÍA COMO HOY', 'HOY EN LA HISTORIA', 'PASÓ HOY'] },
  noticia: { name: 'Noticia', hint: 'Fichajes, resultados y previas', unit: 'Clave', count: 4, intro: 45, each: 85, close: 35, colors: ['#ff9a90', '#e03a2f'], enter: 'rotulo', moods: ['tension', 'historia', 'tension', 'historia'], tone: { bpm: 1.1 }, style: 'rapido', words: () => ['ATENCIÓN', 'LO QUE SE SABE', '¿QUÉ VIENE?'] },
  once: { name: 'El 11 ideal', hint: 'Una alineación, línea por línea', unit: 'Línea', count: 5, fixed: true, intro: 40, each: 90, close: 35, colors: ['#a8f0b8', '#35b85c'], enter: 'ficha', moods: ['historia', 'tension', 'historia', 'epica', 'epica'], tone: { major: true }, style: 'epico', words: () => ['11 IDEAL', '¿FALTA ALGUIEN?', 'EL ONCE'] },
  quepaso: { name: '¿Qué pasó con…?', hint: 'La gloria, la caída y el presente', unit: 'Etapa', count: 4, intro: 45, each: 105, close: 35, colors: ['#d7dee6', '#8fa3b5'], enter: 'fundido', moods: ['epica', 'drama', 'drama', 'historia'], tone: { bpm: 0.92 }, style: 'emotivo', words: () => ['¿QUÉ PASÓ?', 'DESAPARECIÓ', '¿DÓNDE ESTÁ?'] },
  mito: { name: 'Mito o verdad', hint: 'Frases famosas, comprobadas una por una', unit: 'Frase', count: 5, intro: 40, each: 85, close: 30, colors: ['#dcb8ff', '#9a55e0'], enter: 'sello', moods: ['tension', 'historia', 'tension', 'historia', 'epica'], tone: { bpm: 1.04 }, style: 'rapido', words: () => ['¿MITO O VERDAD?', 'TE MINTIERON', '¿ES CIERTO?'] },
  adivina: { name: 'Adivina quién', hint: 'Pistas y la respuesta al final', unit: 'Pista', count: 5, intro: 40, each: 75, close: 70, colors: ['#cbb6ff', '#6a4be0'], enter: 'silueta', moods: ['tension'], style: 'rapido', words: () => ['¿QUIÉN ES?', 'ADIVINA', '5 PISTAS'] }
};
const KEYS = Object.keys(F), is = k => Object.hasOwn(F, k);
const countOf = (k, n) => !F[k]?.unit ? 0 : F[k].fixed ? F[k].count : Math.max(3, Math.min(MAX, Math.round(Number(n)) || F[k].count));

// ── Reconocer el formato ───────────────────────────────────────────────────
const NUM = { tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const MONTHS = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
const CUES = [
  ['adivina', 5, /\b(adivina\w*|quien (?:es|soy) (?:este|esta|el jugador|la jugadora|yo)|reconoces a)\b/],
  ['mito', 5, /\b(mitos?|verdad o (?:mito|mentira|falso)|es (?:cierto|verdad) que|mentiras? (?:del|de la|sobre))\b/],
  ['quepaso', 5, /\b(que (?:paso|fue|sucedio|ocurrio) (?:con|de)|que fue de|donde (?:esta|quedo|termino)|como (?:termino|acabo)|desaparecio)\b/],
  ['once', 6, /\b((?:once|11) (?:ideal|historico|perfecto|de todos)|mejor (?:once|11)|equipo ideal|dream team|alineacion (?:ideal|historica|perfecta))\b/],
  ['dia', 6, /\b(dia como hoy|como hoy|efemerides?)\b/], ['dia', 3, new RegExp('^(?:el )?\\d{1,2} de (?:' + MONTHS + ')\\b')],
  ['comparacion', 6, /\b(vs|versus|comparaci\w+|comparamos|cara a cara|duelo entre)\b/], ['comparacion', 5, /\bquien (?:es|fue|era) mejor\b/], ['comparacion', 4, /^(?!.*\bmito\b)[a-zñ]+(?: [a-zñ]+)? o [a-zñ]+(?: [a-zñ]+)?$/],
  ['explicacion', 5, /\b(como (?:funcionan?|se (?:juega|clasifica\w*|sortea|define|decide)|es el formato)|por que (?:existe|hay)|reglas?|reglamento|explicad\w|explicamos|sorteo|sistema de)\b/], ['explicacion', 3.5, /\b(formato|clasificacion(?:es)?|cupos)\b/],
  ['noticia', 5, /\b(ultima hora|oficial|fichaje\w*|ficha por|rumor\w*|traspaso|renueva|renovacion|previa|noticias?|se va (?:al|del)|nuevo (?:jugador|tecnico|entrenador))\b/], ['noticia', 3, /\b(resultado|goleada de (?:hoy|ayer)|hoy juega|alineaciones|lesion de)\b/],
  ['top', 6, /\b(top|ranking)\b/], ['top', 5, /\b(?:l[oa]s) (?:\w+ )?(?:mejores|peores|mas \w+)\b/], ['top', 5, /\b(?:mejores|peores) \w+/], ['comparacion', 3, /\bcontra\b/], ['noticia', 2.5, /\bcontra\b/], ['top', 3, /\b(?:[3-9]|10|15|20|25|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) (?:\w+ )?(?:jugadores|futbolistas|arqueros|porteros|defensas|delanteros|goleadores|equipos|clubes|estadios|goles|finales|partidos|tecnicos|entrenadores|selecciones|records|remontadas|camisetas|fichajes)\b/], ['top', 2.5, /\brecords\b/],
  ['curiosidades', 7, /\b((?:que )?(?:casi )?(?:no|nadie) (?:sabias|sabe|conoces|conoce|te (?:han )?conta\w+)|curiosidad\w*|sabias que|cosas (?:que|de|sobre)|secretos?|datos?)\b/],
  ['record', 5, /\b(el record|record de|nadie (?:ha|pudo|logro|podra)|maximo goleador|imposible de (?:romper|superar|igualar)|unico (?:jugador|futbolista|equipo|club|hombre)|marca historica)\b/],
  ['historia', 5, /\b(la (?:historia|vida|leyenda|infancia) (?:de|del)|biografia|el (?:nino|dia|hombre|heroe) que|como (?:llego|nacio|empezo|surgio))\b/]
];
/** Cantidad que pide el tema («los 10 mejores» → 5: es el máximo del formato). */
function amount(topic) { const t = fold(topic), m = /\btop (\d{1,2})\b/.exec(t) || /\b(\d{1,2}|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) (?!de |anos|goles en|ideal|historico|titular|a \d)[a-zñ]/.exec(t); const n = m ? Number(m[1]) || NUM[m[1]] : 0; return n >= 3 && n <= 25 ? n : 0; }
/** El título dice los mismos que hay en el video: «Los 10 mejores» con un Top 5 pasa a «Los 5 mejores». */
function renumber(title, key, count) { const n = amount(title); if (!n || n === count || !['top', 'curiosidades', 'mito'].includes(key)) return title; const word = Object.keys(NUM).find(w => NUM[w] === n); return String(title).replace(new RegExp('(?<![\\p{L}\\d])(?:' + n + (word ? '|' + word : '') + ')(?![\\p{L}\\d])', 'iu'), String(count)); }
/** Formatos que parecen encajar, del más claro al menos. Sin pistas: Historia. */
function detect(topic) {
  const t = fold(topic), score = {}; for (const [k, w, re] of CUES) if (re.test(t)) score[k] = Math.max(score[k] || 0, w) + (score[k] ? 0.5 : 0);
  const list = Object.entries(score).sort((a, b) => b[1] - a[1]), best = list[0], asked = amount(topic);
  const key = best?.[0] || 'historia', others = list.slice(1).filter(x => x[1] >= best[1] * 0.6).map(x => x[0]);
  return { key, sure: Boolean(best) && !others.length, count: countOf(key, asked), capped: Boolean(F[key].unit && !F[key].fixed && asked > MAX), options: [key, ...others, ...(best ? [] : ['curiosidades'])].slice(0, 3).filter((x, i, a) => a.indexOf(x) === i) };
}
/** Etiqueta corta: «Top 5», «Curiosidades». */
const label = (k, n) => k === 'top' ? 'Top ' + countOf(k, n) : (F[k] || F.historia).name;

// ── Leer el guion ──────────────────────────────────────────────────────────
const UNITS = 'puesto|n[uú]mero|top|dato|curiosidad|ronda|criterio|clave|paso|hecho|l[ií]nea|etapa|frase|mito|afirmaci[oó]n|pista';
const ITEM = new RegExp('^(?:' + UNITS + ')\\s*(?:n[.º°]*\\s*)?#?(\\d{1,2})\\s*(?:[·•:.|\\-–—]+\\s*(.*))?$', 'i'), PLAIN = /^(\d{1,2})\s*[·•:.)|\-–—]+\s*(.+)$/;
const OPEN = /^(entrada|introducci[oó]n|intro|gancho|inicio|la cifra)\b/i, CLOSE = /^(cierre|final|despedida|conclusi[oó]n|veredicto|respuesta|la respuesta|resumen|el once completo)\b/i;
/** «PUESTO 5 · Casillas» escrito solo en una línea. Devuelve el título o null. */
function headOf(line) {
  const t = String(line).replace(/[*_#]/g, '').trim(); if (!t || t.length > 90 || /[.!?…]$/.test(t)) return null;
  if (/^(entrada|cierre|veredicto|respuesta)\s*:?$/i.test(t)) return t.replace(/\s*:$/, '');
  if (/^(?:ENTRADA|CIERRE|VEREDICTO|RESPUESTA|(?:entrada|cierre|veredicto|respuesta)(?=\s*[·•|–—]))\s*[·•|:–—-]\s*\S/i.test(t) && (/^[A-Z]{6,}/.test(t) || /^\w+\s*[·•|–—]/.test(t))) return t;
  const m = new RegExp('^(?:' + UNITS + ')\\s*(?:n[.º°]*\\s*)?#?\\d{1,2}\\s*(?:[·•|\\-–—:]+\\s*\\S.*)?$', 'i').exec(t); return m ? t.replace(/:$/, '') : null;
}
const SCREEN = /^[\s*_>\[-]*PANTALLA\s*[:·]\s*(.+?)[\s*_\]]*$/i, FORMAT = /^[\s*_#>\[-]*FORMATO\s*[:·]\s*(.+?)[\s*_\]]*$/im;
/** «MINIATURA A: …», al final del guion: no se lee; es el texto de cada miniatura. */
const MINI = /^[\s*_>\[-]*MINIATURA(?:\s*([AB12]))?\s*[:·]\s*(.+?)[\s*_\]]*$/i;
const minisOf = text => { const out = {}; for (const line of String(text || '').split('\n')) { const m = MINI.exec(line); if (!m) continue; const k = /[B2]/i.test(m[1] || '') || !m[1] && out.a ? 'b' : 'a', t = short(m[2].replace(/[<>|«»"]/g, ' '), 40); if (t && !/^TEXTO CORTO$/i.test(t)) out[k] = t; } return out; };
const screenOf = line => { const m = SCREEN.exec(line); return m ? m[1].split('|').map(x => short(x.replace(/[<>;*]/g, ''), 60)).filter(Boolean).slice(0, 6) : null; };
/** Formato escrito en el guion («FORMATO: TOP 5») o deducido de sus títulos. */
function declared(text) {
  const m = FORMAT.exec(String(text || '')); if (m) { const t = fold(m[1]), n = Number(/\d+/.exec(t)?.[0]) || 0, key = KEYS.find(k => t.startsWith(fold(F[k].name)) || t.startsWith(k)) || (/^(comparativa|duelo)/.test(t) ? 'comparacion' : /^(efemeride|dia)/.test(t) ? 'dia' : /^(once|11|el 11|el once)/.test(t) ? 'once' : /que paso/.test(t) ? 'quepaso' : /^ranking/.test(t) ? 'top' : /^datos/.test(t) ? 'curiosidades' : null); if (key) return { key, count: n, said: true }; }
  const units = { puesto: 'top', curiosidad: 'curiosidades', dato: 'curiosidades', ronda: 'comparacion', paso: 'explicacion', hecho: 'dia', linea: 'once', etapa: 'quepaso', frase: 'mito', mito: 'mito', pista: 'adivina' }, found = {};
  for (const line of String(text || '').split('\n')) { const u = /^\W*(?:seccion \d+ )?([a-z]+) \d{1,2}\b/.exec(fold(line))?.[1]; if (units[u] && line.trim().length < 100) found[units[u]] = (found[units[u]] || 0) + 1; }
  const best = Object.entries(found).sort((a, b) => b[1] - a[1])[0]; return best?.[1] >= 3 ? { key: best[0], count: best[1], said: false } : null;
}
/**
 * Un título en mayúsculas, escrito normal. Los nombres propios se reconocen porque el guion los escribe con mayúscula;
 * con `names` (un ranking de jugadores) van todos así.
 */
function nice(s, text = '', names = false) {
  const t = String(s || '').trim(); if (t.length < 2 || t !== t.toLocaleUpperCase('es') || !/\p{L}{2}/u.test(t)) return t;
  const raw = String(text), minor = /^(de|del|la|el|los|las|y|e|o|en|a|con|por|que|un|una|al|se|van|von|da|dos)$/, up = w => w.charAt(0).toLocaleUpperCase('es') + w.slice(1); let start = true;
  return t.split(/(\s+)/).map(part => {
    if (!part.trim()) return part; const core = part.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''), low = core.toLocaleLowerCase('es'), first = start; start = /[.:?!]$/.test(part); if (!core) return part;
    const esc = low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), seen = (w, flags = 'u') => new RegExp('(?<![\\p{L}\\d])' + w + '(?![\\p{L}\\d])', flags).test(raw), cap = up(low), proper = new RegExp('[\\p{Ll},;]\\s+' + up(esc) + '(?![\\p{L}\\d])', 'u').test(raw) || seen(up(esc)) && !seen(esc) && !/^(ahora|hoy|entonces|cuando|nadie|todos?|todas?|nunca|solo|este|esta|ese|esa|aquel|as[ií]|primero|despu[eé]s|antes|luego|su|sus|qu[eé]|qui[eé]n|c[oó]mo|cu[aá]l|d[oó]nde|era|fue|es|hay|no|s[ií])$/.test(low);
    const out = core.length > 1 && core.length < 5 && seen(core) && (!names || !/[aeiouáéíóú]/i.test(core)) ? core : minor.test(low) ? first ? cap : low : names || proper || first ? cap : low; return part.replace(core, out);
  }).join('');
}
/**
 * Papel de cada parte del video: entrada, punto (con su número y su nombre) o cierre.
 * `list`: [{ title, screen, cont }]. En Historia todo queda igual que siempre.
 */
function rolesOf(key, list) {
  const all = list.map(x => x.text || '').join(' '), clean = t => nice(t, all, ['top', 'once', 'adivina'].includes(key));
  if (!F[key]?.unit) return list.map(x => ({ role: '', n: 0, name: '', screen: x.screen || [] }));
  const heads = list.filter(x => !x.cont), raw = heads.map(x => { const t = x.title.trim(), m = ITEM.exec(t) || PLAIN.exec(t); return m ? { role: 'punto', n: Number(m[1]), name: clean(m[2]) } : { role: CLOSE.test(t) ? 'cierre' : OPEN.test(t) ? 'entrada' : '', n: 0, name: clean(t.replace(/^(?:cierre|respuesta|la respuesta|veredicto)\s*[·•:|\-–—]*\s*/i, '')) }; });
  // Sin números en los títulos: la primera es la entrada, la última el cierre y el resto, los puntos en orden.
  if (!raw.some(x => x.role === 'punto')) raw.forEach((x, i) => { if (x.role) return; if (!i && raw.length > 2) x.role = 'entrada'; else if (i === raw.length - 1 && raw.length > 3) x.role = 'cierre'; else { x.role = 'punto'; if (/^parte \d+$/i.test(x.name)) x.name = ''; } });
  raw.forEach((x, i) => { if (!x.role) x.role = i < raw.findIndex(y => y.role === 'punto') ? 'entrada' : 'cierre'; });
  const points = raw.filter(x => x.role === 'punto'), used = new Set(points.map(x => x.n)); if (used.size !== points.length || used.has(0)) points.forEach((x, i) => { x.n = F[key].desc ? points.length - i : i + 1; });
  points.forEach((x, i) => { x.k = i + 1; x.of = points.length; });
  let h = -1; return list.map(x => { if (!x.cont) h++; return { ...raw[Math.max(0, h)], screen: x.screen || [], ...(x.cont ? { cont: true } : {}) }; });
}
/** Título visible de una parte: «Puesto 5 · Iker Casillas». La respuesta de «Adivina quién» no se delata. */
const titleOf = (key, r, title) => r.role === 'punto' ? F[key].unit + ' ' + r.n + (r.name ? ' · ' + r.name : '') : r.role === 'cierre' && key === 'adivina' ? 'Respuesta' : F[key]?.unit && r.role ? nice(title) : title;

/** Palabras que pide cada formato. */
function goalOf(key, count) { if (!F[key]?.unit) return { min: 480, best: 600, max: 720 }; const f = F[key], best = f.intro + f.close + f.each * countOf(key, count); return { min: Math.round(best * 0.78 / 10) * 10, best, max: Math.round(best * 1.25 / 10) * 10 }; }

// ── Datos de pantalla ──────────────────────────────────────────────────────
const pair = s => { const m = /^(.*?\p{L}[^\d]*?)\s*[:=]?\s+([\d][\d.,]*\s*%?)(?:\s.*)?$/u.exec(String(s || '').trim()); return m ? { name: m[1].replace(/[:=]$/, '').trim(), value: m[2].trim() } : null; };
const number = v => { const t = String(v).replace(/[^\d.,]/g, ''); return Number(/^\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, '') : t.replace(',', '.')) || 0; };
/** Resultado de las rondas hasta la parte `upto`: { a, b, sa, sb, rounds }. */
function duel(roles, upto = Infinity) {
  let a = '', b = '', sa = 0, sb = 0; const rounds = [];
  for (const [i, r] of roles.entries()) {
    if (r.role !== 'punto' || r.cont || i > upto) continue; const pairs = r.screen.map(pair), at = pairs.findIndex((p, j) => p && pairs[j + 1]); if (at < 0) continue;
    let x = pairs[at], y = pairs[at + 1]; a ||= x.name; b ||= y.name; if (fold(x.name) === fold(b)) [x, y] = [y, x];
    const won = r.screen.map(s => /^gana\s+(.+)$/i.exec(s)?.[1]).find(Boolean), draw = r.screen.some(s => /^empate/i.test(s)), w = draw ? 0 : won ? fold(won).split(' ').some(k => k.length > 2 && fold(a).split(' ').includes(k)) ? 1 : 2 : number(x.value) === number(y.value) ? 0 : number(x.value) > number(y.value) ? 1 : 2;
    if (w === 1) sa++; if (w === 2) sb++; rounds.push({ label: r.screen.slice(0, at).join(' ') || r.name, va: x.value, vb: y.value, w, part: i });
  }
  return a && b ? { a, b, sa, sb, rounds } : null;
}
const LINES = ['portero', 'defensa', 'medio', 'ataque', 'dt'];
/** Overlays propios del formato para una parte: { kind, data, at }, donde `at` es 'dato' (cuando lo dices) o 'fin'. */
function screensOf(key, roles, i) {
  const r = roles[i], out = [], full = roles.filter(x => !x.cont), points = full.filter(x => x.role === 'punto'); if (!r || r.cont || !F[key]?.unit) return out;
  const facts = r.screen.filter(s => !(fold(r.name) && (' ' + fold(r.name) + ' ').includes(' ' + fold(s) + ' ')) && !/^(mito|verdad|falso|a medias|empate|gana .*)$/i.test(s));
  if (key === 'comparacion') {
    const d = duel(roles, i); if (!d) return out; const last = d.rounds.at(-1);
    if (r.role === 'punto' && last.part === i) out.push({ kind: 'duelo', at: 'fin', data: { a: d.a, b: d.b, sa: String(d.sa), sb: String(d.sb), va: last.va, vb: last.vb, label: last.label } });
    if (r.role === 'cierre') out.push({ kind: 'duelo', at: 'dato', data: { a: d.a, b: d.b, sa: String(d.sa), sb: String(d.sb), va: '', vb: '', label: 'Resultado final' } }); return out;
  }
  if (key === 'once') {
    const squad = {}; for (const x of roles.slice(0, i + 1)) if (x.role === 'punto' && !x.cont) squad[LINES[x.k - 1]] = x.screen.join(', '); if (r.role !== 'entrada' && Object.values(squad).some(Boolean)) out.push({ kind: 'cancha', at: r.role === 'cierre' ? 'dato' : 'fin', data: squad }); return out;
  }
  if (r.role === 'cierre') {
    const names = points.filter(x => x.name); if (key === 'top' && names.length > 2) out.push({ kind: 'lista', at: 'dato', data: { title: 'Top ' + points.length, items: [...names].sort((a, b) => a.n - b.n).map(x => x.n + ' ' + x.name).join('; ') } });
    if (key === 'explicacion' && names.length > 2) out.push({ kind: 'pasos', at: 'dato', data: { items: names.map(x => x.name).join('; '), now: String(names.length) } });
    return out;
  }
  if (r.role !== 'punto') return out;
  if (key === 'mito') { const v = r.screen.map(s => /^(mito|falso|verdad|a medias)$/i.exec(s)?.[1]).find(Boolean); if (v) out.push({ kind: 'sello', at: 'fallo', data: { text: /falso|mito/i.test(v) ? 'MITO' : v.toUpperCase() } }); }
  const bars = facts.map(pair).filter(Boolean); if (key === 'record' && bars.length > 1 && bars.length >= facts.length - 1) { out.push({ kind: 'barras', at: 'fin', data: { label: facts.find(s => !pair(s)) || r.name, items: bars.map(b => b.name + ' ' + b.value).join('; ') } }); return out; }
  if (facts.length) out.push({ kind: 'puntos', at: 'dato', data: { title: key === 'adivina' ? 'Pista ' + r.n : r.name, items: facts.slice(0, 3).join('; ') } });
  return out;
}

// ── Texto para la IA ───────────────────────────────────────────────────────
const nth = (key, n) => Array.from({ length: n }, (_, i) => F[key].desc ? n - i : i + 1);
const RECIPE = {
  top: n => ({ what: 'un Top ' + n, open: 'La primera frase es la afirmación más discutible del ranking. Deja claro el criterio en una frase. No nombres al número 1.', name: 'NOMBRE', each: ['Empieza por el nombre, sin rodeos.', 'Por qué está en ese puesto: un argumento, no una biografía.', 'El momento exacto que lo demuestra: rival, año y qué pasó.', 'Una frase final que haga dudar o que empuje al siguiente puesto.'], screen: ['país o club', 'dato clave', 'segundo dato'], eg: 'PANTALLA: España | 3 Champions | Mundial 2010', close: 'Recuerda quién quedó fuera y pregunta a quién pondría la gente de número 1.', more: ['El orden va del ' + n + ' al 1 y cada puesto tiene que sentirse más grande que el anterior.'] }),
  curiosidades: n => ({ what: n + ' curiosidades', open: 'La primera frase es una curiosidad que parezca mentira. Promete que la última es la mejor, sin contarla.', name: 'TÍTULO QUE INTRIGUE', each: ['Empieza con la pregunta o con la situación, nunca con la respuesta.', 'Da la respuesta en una frase clara.', 'Cuenta el detalle que la hace increíble, con nombres y año.'], screen: ['el dato en 3 a 6 palabras', 'año o cifra'], eg: 'PANTALLA: Jugó con la mano rota | 1986', close: 'Pregunta cuál sorprendió más y pide otra curiosidad en los comentarios.', more: ['El título de cada dato no puede revelar la respuesta.', 'La mejor curiosidad va al final. No uses las que todo el mundo conoce.'] }),
  comparacion: n => ({ what: 'una comparación en ' + n + ' rondas', open: 'Presenta a los dos con su argumento más fuerte y plantea la pregunta. No digas quién gana.', name: 'CRITERIO', each: ['Di el criterio en la primera frase (goles, títulos, finales, regularidad, legado…).', 'El argumento de uno y el argumento del otro, con cifras.', 'Quién gana la ronda y por qué, en una frase.'], screen: ['criterio', 'Nombre1 cifra', 'Nombre2 cifra', 'gana Nombre (o empate)'], eg: 'PANTALLA: Balones de Oro | Messi 8 | Cristiano 5 | gana Messi', close: 'Di cómo quedó el marcador de rondas, da tu veredicto y pregunta a quién elegiría la gente.', more: ['Sé justo: los dos tienen que ganar alguna ronda si los datos lo permiten.', 'En PANTALLA usa siempre los mismos dos nombres, cortos y en el mismo orden, seguidos de un número.'] }),
  record: n => ({ what: 'la historia de un récord', open: 'La primera frase es la cifra, dicha sola. Después, de quién es y por qué parece imposible.', name: 'TÍTULO', parts: ['Cómo estaba la marca antes y de quién era.', 'Cómo se rompió: el año, el camino y el momento clave.', 'Por qué es tan difícil de igualar, puesto en perspectiva.', 'Quién podría romperlo y cuánto le falta.'], each: ['Una idea por parte, con cifras y nombres.'], screen: ['qué se compara', 'Nombre1 cifra', 'Nombre2 cifra', 'Nombre3 cifra'], eg: 'PANTALLA: Goles en un año | Messi 91 | Müller 85 | Pelé 75', close: 'Pregunta si alguien lo romperá y quién.', more: [] }),
  explicacion: n => ({ what: 'una explicación en ' + n + ' pasos', open: 'La primera frase es la duda que tiene todo el mundo. Promete que en 3 minutos quedará clara.', name: 'QUÉ PASA, EN 2 A 4 PALABRAS', each: ['Una sola idea por paso, en palabras de la calle.', 'Un ejemplo con equipos reales.', 'Si hay una trampa o una excepción, dila al final del paso.'], screen: ['idea en 3 a 6 palabras', 'número clave'], eg: 'PANTALLA: 36 equipos, una sola tabla | 8 partidos cada uno', close: 'Resume todo en dos frases y pregunta si la gente prefiere el formato de antes.', more: ['Nada de lenguaje de reglamento. Si hay que elegir, claro antes que completo.', 'Comprueba que el formato y las cifras son los de la edición actual.'] }),
  dia: n => ({ what: n + ' hechos ocurridos en esta fecha', open: 'La primera frase dice la fecha y el hecho más fuerte, sin resolverlo.', name: 'AÑO Y HECHO', each: ['Empieza por el año.', 'Cuenta la escena como si estuviera pasando.', 'Di qué cambió después de ese día.'], screen: ['año', 'hecho en 3 a 6 palabras'], eg: 'PANTALLA: 1986 | El gol del siglo', close: 'Conecta la fecha con el presente y pregunta cuál de esos días habría querido vivir la gente.', more: ['Todos los hechos tienen que haber ocurrido exactamente en ese día y mes. Si no estás seguro de uno, cámbialo.', 'En la ENTRADA pon la fecha así: PANTALLA: 27 de diciembre'] }),
  noticia: n => ({ what: 'una noticia explicada', open: 'La primera frase es la noticia completa: quién, qué y dónde. Después, por qué importa.', name: 'TITULAR DE 2 A 5 PALABRAS', parts: ['Qué pasó exactamente.', 'Por qué pasó.', 'Los datos que ayudan a entenderlo.', 'Qué viene ahora.'], each: ['Separa lo confirmado de lo que es un rumor, y dilo con esas palabras.'], screen: ['titular corto', 'dato clave'], eg: 'PANTALLA: Contrato hasta 2030 | 80 millones', close: 'Pregunta qué opina la gente de esta noticia.', more: ['Usa solo información confirmada y actual. Si algo no está confirmado, di quién lo publica.'] }),
  once: () => ({ what: 'un 11 ideal', open: 'La primera frase defiende la elección más discutible, sin decir el nombre. Explica el criterio.', name: 'LÍNEA', parts: ['ARQUERO: 1 jugador.', 'DEFENSA: 4 jugadores.', 'MEDIO: 3 jugadores.', 'ATAQUE: 3 jugadores.', 'TÉCNICO: 1 entrenador.'], each: ['Nombra a todos los de la línea.', 'Explica a fondo la elección más importante y despacha las demás en una frase cada una.', 'Di quién se quedó fuera y por qué.'], screen: ['Apellido1', 'Apellido2', 'Apellido3'], eg: 'PANTALLA: Cafú | Beckenbauer | Maldini | Roberto Carlos', close: 'Pregunta a quién cambiaría la gente y por quién.', more: ['En PANTALLA escribe a los jugadores de esa línea, de izquierda a derecha.'] }),
  quepaso: n => ({ what: 'qué pasó con un futbolista', open: 'Preséntalo en su mejor momento y termina con la pregunta: ¿qué pasó con él?', name: 'TÍTULO', parts: ['La gloria: por qué todo el mundo hablaba de él.', 'El quiebre: cuándo empezó a torcerse.', 'La caída: lo que casi nadie vio.', 'Hoy: dónde está y a qué se dedica.'], each: ['Cuenta con respeto: es una persona real. Nada de burlas ni de rumores.'], screen: ['año', 'club o situación'], eg: 'PANTALLA: 2009 | Fichaje récord', close: 'Una reflexión corta y la pregunta: ¿qué habría pasado si…?', more: ['Sobre su vida privada, su salud o problemas legales, usa solo lo que él mismo contó o lo que esté confirmado.'] }),
  mito: n => ({ what: n + ' frases para comprobar', open: 'La primera frase es la más famosa de todas. Pregunta si es mito o verdad y no lo digas aún.', name: 'LA FRASE EN POCAS PALABRAS', each: ['Di la frase tal como la repite la gente.', 'Da un motivo para creerla.', 'Resuelve con las palabras «es mito» o «es verdad» y explica la prueba.'], screen: ['MITO o VERDAD', 'prueba en 3 a 6 palabras'], eg: 'PANTALLA: MITO | El acta dice otra cosa', close: 'Pregunta cuántas acertó la gente y qué otra frase quiere comprobar.', more: ['Mezcla mitos y verdades: que no se pueda adivinar por el orden.', 'El título de cada frase no revela si es mito o verdad.'] }),
  adivina: n => ({ what: n + ' pistas para adivinar a un futbolista', open: 'Reta a la gente: casi nadie acierta antes de la pista 3. Pide que escriba en qué pista lo supo.', name: 'TEMA DE LA PISTA', each: ['Una pista por sección, de la más difícil a la más fácil.', 'Cuenta la pista como una mini historia, sin decir su nombre ni su apodo.', 'Termina con una pregunta: ¿ya lo tienes?'], screen: ['pista en 3 a 6 palabras'], eg: 'PANTALLA: Debutó con 16 años', close: 'Di el nombre completo, explica en dos frases cómo encajan las pistas y pregunta en qué pista lo adivinó la gente.', closeName: 'RESPUESTA · NOMBRE COMPLETO', more: ['El nombre del futbolista solo aparece en la sección de la respuesta.'] })
};
/** Instrucciones para pedir el guion de cualquier formato con partes. `next`: { list, video } para cerrar invitando a otro video. */
function prompt(key, topic, count, next = {}) {
  const f = F[key], n = countOf(key, count), R = RECIPE[key](n), g = goalOf(key, n), U = f.unit.toUpperCase(), order = nth(key, n), lo = Math.round(f.each * 0.9 / 5) * 5, hi = Math.round(f.each * 1.1 / 5) * 5, mid = order[Math.floor(n / 2)], late = order[n - 2];
  const time = Math.round(g.best / WPS / 6) / 10;
  return ['Eres guionista de YouTube y escribes para el canal de fútbol 11 Récords. Escribe el guion de ' + R.what + ' sobre: ' + (short(topic, 200) || '<ESCRIBE AQUÍ EL TEMA>') + '.', '',
    'Dura unos ' + String(time).replace('.', ',') + ' minutos. Se lee a cámara, con energía. Va directo al grano: ninguna frase de relleno.', '',
    'FORMATO (respétalo exactamente, empezando por la primera línea):', 'FORMATO: ' + (key === 'top' ? 'TOP ' + n : f.name.toUpperCase()), '', 'ENTRADA', '(el texto que se lee, unas ' + f.intro + ' palabras)', '',
    U + ' ' + order[0] + ' · ' + R.name, R.eg, '(el texto que se lee, de ' + lo + ' a ' + hi + ' palabras)', '', '… y así ' + (f.desc ? 'hasta el ' + U + ' 1' : 'hasta ' + U + ' ' + n) + ' …', '', R.closeName || 'CIERRE', '(el texto que se lee, unas ' + f.close + ' palabras)', '',
    '- Exactamente ' + n + ' secciones de tipo ' + U + ', más la entrada y el ' + (R.closeName ? 'final con la respuesta' : 'cierre') + '. Entre ' + Math.round(g.best * 0.95 / 5) * 5 + ' y ' + Math.round(g.best * 1.08 / 5) * 5 + ' palabras en total.',
    '- La línea PANTALLA no se lee: es lo que aparece escrito en el video. Lleva ' + R.screen.join(' | ') + '. Cada dato, de 32 letras como mucho, y tiene que ser algo que digas en esa sección.',
    '- La app anuncia cada sección con una voz («' + f.unit + ' número…»): no empieces diciendo el número ni «' + U.toLowerCase() + '». Entra directo con la historia.',
    '- Los títulos tampoco se leen. Debajo va solo el texto, en frases normales: sin viñetas, sin negritas y sin indicaciones de escena.',
    '- Cada sección se graba por separado: empieza y termina con una frase completa y se entiende sola.', '',
    'ENTRADA:', '- ' + R.open, '- Sin saludo, sin presentarte y sin «en este video».', '',
    ...(R.parts ? ['LAS SECCIONES, EN ORDEN:', ...R.parts.slice(0, n).map((x, i) => (i + 1) + '. ' + x), ''] : []), 'EN CADA ' + U + ':', ...R.each.map(x => '- ' + x), '',
    (R.closeName ? 'RESPUESTA:' : 'CIERRE:'), '- ' + R.close, ...(next.video ? ['- La última frase invita, sin sonar a anuncio, a ver este otro video del canal: «' + short(next.video, 100) + '».'] : next.list ? ['- La última frase despierta curiosidad por otro video de la serie «' + short(next.list, 80) + '».'] : []), '',
    'LLAMADOS A LA ACCIÓN (naturales, de una sola frase):', '- Suscribirse: en ' + U + ' ' + mid + ', justo después de un momento fuerte y conectado con él. Usa la palabra «suscríbete».', '- Like: en ' + U + ' ' + late + ', pegado a la emoción del momento. Usa la palabra «like».', '- Comentarios: en el ' + (R.closeName ? 'final' : 'cierre') + ', con la pregunta. Usa la palabra «comentarios».', '- Prohibido: «no olvides», «dale a la campanita» y «si te gustó el video».', '',
    'REGLAS:', ...R.more.map(x => '- ' + x), '- Frases cortas, de menos de 18 palabras. Habla de «tú». No repitas ideas ni la misma forma de empezar en todas las secciones.', ...(key === 'adivina' ? [] : ['- Nombra siempre al jugador, al club y el año: así las fotos salen correctas.']),
    '- Datos reales y comprobados. Si no estás seguro de una cifra, no la pongas.', CLEAN, ...(key === 'adivina' ? [] : ['- Opcional: [IMAGEN: qué foto exacta quieres] justo antes de una frase, solo si necesitas una foto muy concreta. Esas marcas no se leen.']), '- Responde solo con el guion, empezando por «FORMATO:».'].join('\n');
}

// ── Listas de YouTube ──────────────────────────────────────────────────────
/** Qué va en cada lista. `f`: formatos · `t`: palabras del tema. Sirve para las tuyas y para las que se proponen crear. */
const LISTS = [
  { title: 'Rankings y estadísticas del fútbol mundial', f: ['top', 'comparacion'], why: 'porque es un ranking' }, { title: 'Historias y curiosidades del fútbol mundial', f: ['curiosidades', 'historia', 'mito', 'adivina', 'quepaso'], why: 'por el tipo de video' },
  { title: 'Récords del fútbol mundial', f: ['record'], t: /\brecords?\b/, why: 'porque habla de un récord' }, { title: 'Un día como hoy: efemérides del fútbol mundial', f: ['dia'], why: 'porque cuenta una fecha' },
  { title: 'Torneos de fútbol: formatos y clasificaciones', f: ['explicacion'], t: /\b(formato|clasificaci\w+|sorteo|reglamento)\b/, why: 'porque explica cómo funciona' }, { title: 'Noticias del fútbol mundial', f: ['noticia'], why: 'porque es actualidad' },
  { title: 'Fichajes y mercado de transferencias del fútbol mundial', t: /\b(fichaj\w*|ficho|transferencias?|traspasos?|mercado)\b/, why: 'porque habla de fichajes' }, { title: 'Fútbol en vivo: previas, debates y análisis de partidos', t: /\b(previa|en vivo|debate)\b/, why: 'porque es una previa o un debate' },
  { title: 'Leyendas del fútbol mundial', f: ['once', 'quepaso'], t: /\b(leyendas?|maradona|pele|cruyff|ronaldo nazario|ronaldinho|zidane|di stefano|messi|cristiano|beckenbauer|maldini|garrincha|puskas|eusebio|platini|romario)\b/, why: 'porque habla de una leyenda' },
  { title: 'UEFA Champions League: noticias, récords e historia', t: /\b(champions|copa de europa|liga de campeones)\b/, why: 'porque habla de la Champions' }, { title: 'Copa Libertadores y Sudamericana: noticias, récords e historia', t: /\b(libertadores|copa sudamericana)\b/, why: 'porque habla de la Libertadores o la Sudamericana' },
  { title: 'Premier League: noticias, récords e historia', t: /\b(premier league|premier|manchester|liverpool|arsenal|chelsea|tottenham|newcastle|aston villa)\b/, why: 'porque habla de la Premier' }, { title: 'LaLiga de España: noticias, récords e historia', t: /\b(la ?liga|real madrid|atletico de madrid|sevilla|valencia|real betis|athletic|barca|fc barcelona|futbol club barcelona|camp nou|bernabeu)\b/, why: 'porque habla del fútbol español' },
  { title: 'Ligas europeas: Bundesliga, Serie A, Ligue 1 y más', t: /\b(bundesliga|serie a|ligue 1|eredivisie|bayern|dortmund|juventus|milan|inter de milan|napoli|psg|paris saint germain|ajax|benfica|oporto)\b/, why: 'porque habla de una liga europea' },
  { title: 'Fútbol sudamericano: noticias, récords e historia', t: /\b(sudamerican\w+|boca juniors|boca|river plate|flamengo|palmeiras|santos|corinthians|penarol|colo colo|atletico nacional|brasileirao)\b/, why: 'porque habla del fútbol sudamericano' },
  { title: 'Fútbol ecuatoriano: LigaPro, La Tri y ecuatorianos en el exterior', t: /\b(ecuador|ecuatorian\w+|ligapro|la tri|emelec|barcelona sc|liga de quito|ldu|independiente del valle|aucas|el nacional|deportivo cuenca|moises caicedo|enner valencia|piero hincapie|willian pacho|kendry paez)\b/, why: 'porque habla de Ecuador' },
  { title: 'Mundial de Clubes y Copa Intercontinental: noticias, récords e historia', t: /\b(mundial de clubes|intercontinental)\b/, why: 'porque habla del Mundial de Clubes' }, { title: 'Copa Mundial de la FIFA: noticias, récords e historia', t: /\b(copa del mundo|copa mundial|mundial(?:es)?(?! de clubes| sub)|mundialista)\b/, why: 'porque habla del Mundial' },
  { title: 'Copa América y Eliminatorias Sudamericanas: noticias e historia', t: /\b(copa america|eliminatorias?)\b/, why: 'porque habla de la Copa América o las Eliminatorias' }, { title: 'Eurocopa y selecciones internacionales: noticias, récords e historia', t: /\b(eurocopa|nations league|copa africana|copa asiatica|copa oro)\b/, why: 'porque habla de un torneo de selecciones' },
  { title: 'Fútbol juvenil: Mundiales Sub-17, Sub-20 y Sub-23', t: /\b(sub ?(?:15|17|19|20|21|23)|juvenil\w*|promesas?|olimpic\w+)\b/, why: 'porque habla de fútbol juvenil' }
];
const FRESH = [
  { title: 'Duelos del fútbol: ¿quién es mejor?', f: ['comparacion'], why: 'para tus comparaciones' }, { title: '¿Qué pasó con…? Futbolistas que desaparecieron', f: ['quepaso'], why: 'para esta serie' }, { title: 'Mito o verdad del fútbol', f: ['mito'], why: 'para esta serie' }, { title: 'Adivina el futbolista', f: ['adivina'], why: 'para esta serie' }, { title: 'El 11 ideal', f: ['once'], why: 'para esta serie' },
  { title: 'Estadios del fútbol mundial', t: /\b(estadios?|maracana|wembley|bernabeu|camp nou|bombonera|azteca)\b/, why: 'porque habla de estadios' }, { title: 'Partidos y finales inolvidables', t: /\b(finales?|remontadas?|partidos?|goleadas?)\b/, why: 'porque revive un partido' },
  { title: 'Los mejores del mundo, posición por posición', was: 'Arqueros, defensas y goleadores: los mejores por posición', t: /\b(arqueros?|porteros?|defensas?|laterales?|mediocampistas?|delanteros?|goleadores?)\b/, why: 'porque habla de una posición' }, { title: 'Clubes de fútbol: historia y grandeza', t: /\b(clubes?|club|equipos?)\b/, why: 'porque habla de clubes' }, { title: 'Entrenadores que cambiaron el fútbol', t: /\b(entrenador\w*|tecnicos?|guardiola|mourinho|ancelotti|ferguson|bielsa|simeone)\b/, why: 'porque habla de entrenadores' }
];
const LOOSE = new Set('futbol mundial noticias historia historias records record videos video mejores mejor sobre todos todas para como desde entre lista copa liga jugadores futbolistas'.split(' '));
/** Cuánto encaja un video en una lista: 0 nada · 1 lo menciona · 3 es su tema o su formato. */
function fit(rule, video) {
  const title = fold(video.title), text = fold(video.text), all = new RegExp(rule.t?.source || '(?!)', 'g'), named = rule.t?.test(title), times = rule.t ? (text.match(all) || []).length : 0;
  return (rule.f?.includes(video.format) ? 3 : 0) + (named ? 3 : times >= 3 ? 2 : times ? 0.6 : 0);
}
/** Regla de una lista cualquiera del canal; las que no conocemos se entienden por las palabras de su título. */
function ruleOf(title) {
  const t = fold(title), known = [...LISTS, ...FRESH].find(x => fold(x.title) === t || x.was && fold(x.was) === t); if (known) return known;
  const words = t.split(' ').filter(w => w.length > 4 && !LOOSE.has(w)), d = detect(title), like = [...LISTS, ...FRESH].find(x => { const own = fold(x.title).split(' ').filter(w => w.length > 4 && !LOOSE.has(w)); return own.length && own.filter(w => words.includes(w)).length >= Math.min(2, own.length); });
  if (like) return like; return { title, f: d.key !== 'historia' && d.sure ? [d.key] : [], t: words.length ? new RegExp('\\b(' + words.map(w => w.replace(/s$/, '') + 's?').join('|') + ')\\b') : null, why: 'por el nombre de la lista' };
}
/**
 * Listas para un video. `lists`: las del canal [{ id, title, count }]; sin conexión se usan las que ya conocemos.
 * `others`: otros videos de la app, para proponer una lista nueva cuando ya hay tres que irían en ella.
 */
function suggest(video, lists = null, others = []) {
  const own = (lists || LISTS.map(x => ({ id: null, title: x.title }))).map(l => { const rule = ruleOf(l.title); return { id: l.id, title: l.title, count: l.count ?? null, score: fit(rule, video), why: rule.why, form: Boolean(rule.f?.includes(video.format)) }; }).filter(x => x.score >= 2).sort((a, b) => b.score - a.score);
  // Marcadas de entrada: la del formato y la del tema principal.
  const form = own.find(x => x.form), theme = own.find(x => x !== form && x.score >= 2), mine = own.slice(0, 5).map(x => ({ id: x.id, title: x.title, count: x.count, why: x.why, on: x === form || x === theme || !form && x === own[0] }));
  const has = t => (lists || []).some(l => fold(l.title) === fold(t)), fresh = FRESH.filter(x => !has(x.title) && !(x.was && has(x.was))).map(x => ({ title: x.title, why: x.why, fits: fit(x, video) >= 3, times: [video, ...others].filter(v => fit(x, v) >= 3).length })).filter(x => x.fits).sort((a, b) => b.times - a.times);
  return { lists: mine, fresh: fresh.slice(0, 2).map(x => ({ title: x.title, why: x.times >= 3 ? 'ya tienes ' + x.times + ' videos que irían aquí' : x.why, ready: x.times >= 3 })) };
}
/** Descripción de una lista nueva. */
const listText = title => short(title, 100) + '. Historias, datos y momentos del fútbol mundial en 11 Récords. Suscríbete para no perderte ningún video. #Fútbol #11Records';

// ── Ideas de temas ─────────────────────────────────────────────────────────
const IDEAS = `Los 5 mejores arqueros de la historia del fútbol|Los 5 estadios más impresionantes del mundo|Los 5 goles más importantes en finales de la Champions|Las 5 remontadas más increíbles de la Champions|Los 5 mejores jugadores ecuatorianos de la historia|Los 5 fichajes más caros que fracasaron|Las 5 finales más dramáticas de la Copa Libertadores|Los 5 mejores entrenadores de la historia|Los 5 campeones más sorprendentes de la Premier League|Los 5 goleadores históricos de la Copa América|Los 5 mejores laterales de la historia
5 cosas que no sabías del Mundial de 1930|5 curiosidades de la Copa Libertadores|5 datos que no sabías de Lionel Messi|5 curiosidades del estadio Maracaná|5 secretos del Real Madrid|5 curiosidades de la Eurocopa|5 datos que no sabías del fútbol ecuatoriano
Messi vs Cristiano Ronaldo: el duelo definitivo|Pelé vs Maradona: quién fue mejor|Boca Juniors vs River Plate en números|Zidane vs Ronaldinho|Real Madrid vs Barcelona en la Champions
El récord de 91 goles de Messi en un año|El récord de goles en un solo Mundial|El récord de Champions del Real Madrid|El récord de partidos de un jugador en Mundiales
Cómo funciona la Champions League|Cómo se clasifica al Mundial desde Sudamérica|Cómo funciona el Mundial de Clubes|Cómo se juega la Copa Libertadores|Cómo funciona la regla del fuera de juego|Cómo funciona el Mundial Sub-20
Un día como hoy en el fútbol
El 11 ideal de la historia de los Mundiales|El 11 ideal del fútbol sudamericano|El 11 ideal de la historia de Ecuador|El 11 ideal de la Champions League
Qué pasó con Adriano, el Emperador|Qué pasó con Freddy Adu|Qué pasó con Alexandre Pato
Mito o verdad: 5 frases sobre los Mundiales|Mito o verdad: 5 leyendas de Maradona|Mito o verdad: 5 historias de la Libertadores
Adivina quién: el goleador que nadie quería|Adivina quién: el campeón del mundo olvidado
La historia del Maracanazo|La historia de Liga de Quito campeona de América|La historia del Leicester campeón de la Premier League|La vida de Garrincha|La historia de la Copa del Mundo robada`.split('\n').map(x => x.split('|'));
/** Temas propuestos: primero los que llenan listas vacías, sin repetir lo que ya hiciste ni el formato. */
function ideas({ done = [], lists = [], seed = 0, n = 5, date = '' } = {}) {
  const made = done.map(fold), empty = lists.filter(l => !l.count).map(l => ({ title: l.title, rule: ruleOf(l.title) })); let x = (Number(seed) || 0) * 7919 + 13; const rnd = () => (x = (x * 16807 + 11) % 2147483647) / 2147483647;
  const all = IDEAS.flat().map(t => t === 'Un día como hoy en el fútbol' && date ? 'Un día como hoy: ' + date : t).filter(t => !made.some(m => m === fold(t))).map(title => { const d = detect(title), hit = empty.find(l => fit(l.rule, { title, text: '', format: d.key }) >= 3); return { title, format: d.key, label: label(d.key, d.count), list: hit?.title || '', rank: (hit ? 0.55 : 0) + rnd() }; }).sort((a, b) => b.rank - a.rank);
  const out = []; for (const i of all) if (out.length < n && !out.some(o => o.format === i.format)) out.push(i); return out.map(({ rank, ...i }) => i);
}

const CLEAN = '- Entrega el texto limpio: sin fuentes, enlaces, nombres de páginas web ni números como [1]. Se lee en voz alta tal cual.';
module.exports = { CLEAN, amount, renumber, FORMATS: F, KEYS, MAX, UNITS, is, countOf, detect, label, headOf, screenOf, SCREEN, FORMAT, MINI, minisOf, declared, rolesOf, titleOf, goalOf, num: number, duel, pair, screensOf, prompt, suggest, ruleOf, fit, LISTS, FRESH, listText, ideas, fold };
