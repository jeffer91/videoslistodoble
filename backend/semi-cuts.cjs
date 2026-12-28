'use strict';
/**
 * Cortes de los videos semilargos.
 *
 *  - `silences`: lo único que se corta solo. Decide la onda, nunca el texto: si suena tu voz no se toca,
 *    aunque improvises, te repitas o el programa entienda otra palabra.
 *  - `doubts`: frases que parecen dichas dos veces seguidas. Se marcan en amarillo y NO se cortan: decides tú.
 *
 * Los cortes son los de siempre (`section.cuts`): quitan video y audio de la misma toma a la vez.
 */
const Layout = require('../renderer/direct-layout.js');
const r3 = v => Math.round(v * 1000) / 1000;
/** Cortar menos ↔ cortar más: desde qué pausa se corta, cuánto aire queda y qué tan exigente es con lo «bajo». */
const LEVELS = [
  { pause: 1.3, before: 0.24, after: 0.32, depth: 34 },
  { pause: 0.85, before: 0.18, after: 0.26, depth: 32 },
  { pause: 0.55, before: 0.13, after: 0.2, depth: 30 },
  { pause: 0.4, before: 0.1, after: 0.15, depth: 28 },
  { pause: 0.28, before: 0.07, after: 0.11, depth: 26 }
];
const DEFAULT = 2, levelOf = n => Math.min(LEVELS.length - 1, Math.max(0, Number.isInteger(n) ? n : DEFAULT));
const rank = (list, q) => list[Math.min(list.length - 1, Math.max(0, Math.floor(list.length * q)))];

/** Qué partes de la onda son voz: [{ start, end }]. `db`: nivel cada 1/perSecond de segundo. */
function voiced(db, perSecond, duration, depth) {
  const n = Math.min(db.length, Math.ceil(duration * perSecond)), at = s => Math.max(1, Math.round(s * perSecond)), env = new Array(n);
  for (let i = 0; i < n; i++) env[i] = Math.max(db[i], db[i - 1] ?? -120, db[i + 1] ?? -120);
  // Tu voz: el nivel fuerte de la toma. El fondo: lo más callado que se sostiene (−75 como mucho: hay micrófonos que callan del todo).
  const sorted = env.slice().sort((a, b) => a - b), voice = rank(sorted, 0.92), floor = Math.max(-75, rank(sorted, 0.06));
  if (!n || voice < -62) return [];
  // Con ruido de fondo el umbral sube por encima del ruido, pero nunca se acerca tanto a la voz como para comerse sílabas suaves.
  const high = Math.min(voice - 11, Math.max(voice - depth, floor + 7)), low = Math.max(floor + 4, high - 5), out = [];
  if (high <= floor + 1) return [{ start: 0, end: duration }]; // tanto ruido que no se distingue: no se corta nada
  for (let i = 0; i < n; i++) {
    if (env[i] < high) continue;
    let a = i, b = i; while (b + 1 < n && env[b + 1] >= high) b++;
    const loud = b - a + 1; while (a > 0 && env[a - 1] >= low) a--; while (b + 1 < n && env[b + 1] >= low) b++;
    const last = out.at(-1); if (last && a <= last.b + at(0.05)) { last.b = Math.max(last.b, b); last.loud += loud; } else out.push({ a, b, loud });
    i = b;
  }
  // Un clic o un golpecito suelto (muy corto y lejos de todo) no es voz.
  return out.filter((x, i) => x.loud >= at(0.09) || (i && x.a - out[i - 1].b < at(0.22)) || (i < out.length - 1 && out[i + 1].a - x.b < at(0.22))).map(x => ({ start: x.a / perSecond, end: Math.min(duration, (x.b + 1) / perSecond) }));
}
/** Los silencios de una toma, listos para cortar. */
function silences(db, perSecond, duration, level) {
  const L = LEVELS[levelOf(level)], talk = voiced(db || [], perSecond, duration, L.depth), out = [];
  if (!talk.length || talk.reduce((s, x) => s + x.end - x.start, 0) < 0.3) return []; // no se oye voz: mejor no tocar la toma
  const add = (start, end, kind, reason) => { if (end - start >= 0.12) out.push({ start: r3(start), end: r3(end), kind, reason, auto: true, enabled: true }); };
  add(0, talk[0].start - L.before, 'inicio', 'Silencio antes de hablar');
  for (let i = 1; i < talk.length; i++) { const a = talk[i - 1].end, b = talk[i].start; if (b - a >= L.pause) add(a + L.after, b - L.before, 'pausa', 'Silencio'); }
  add(talk.at(-1).end + L.after, duration, 'final', 'Silencio al terminar');
  return out;
}

/** Punto más callado cerca de `t`: así un corte no empieza a mitad de una sílaba. */
function quiet(db, perSecond, t, span = 0.18) {
  let best = t, min = Infinity; for (let i = Math.max(0, Math.floor((t - span) * perSecond)); i <= Math.min(db.length - 1, Math.ceil((t + span) * perSecond)); i++) if (db[i] < min) { min = db[i]; best = (i + 0.5) / perSecond; } return best;
}
/**
 * Frases dichas dos veces seguidas: al menos tres palabras iguales, casi pegadas, y que el guion no repite.
 * Se marca solo el primer intento, y una vez por error.
 */
function doubts(text, words, db, perSecond) {
  const heard = (words || []).filter(w => Number.isFinite(w.start) && Number.isFinite(w.end)).map(w => ({ ...w, word: Layout.normalize(w.text) })).filter(w => w.word), script = ' ' + Layout.tokens(text || '').map(t => t.word).join(' ') + ' ', out = [];
  const times = said => { let n = 0, at = -1; while ((at = script.indexOf(' ' + said + ' ', at + 1)) >= 0) n++; return n; };
  const same = (a, b) => a === b || Math.min(a.length, b.length) > 4 && Layout.similar(a, b) >= 0.8;
  for (let i = 0; i < heard.length - 5; i++) {
    let hit = null;
    for (let j = i + 3; j <= Math.min(heard.length - 3, i + 16) && !hit; j++) {
      let k = 0; while (i + k < j && j + k < heard.length && same(heard[i + k].word, heard[j + k].word)) k++;
      const said = heard.slice(i, i + k).map(x => x.word).join(' ');
      // Lo que va entre la frase y su repetición es como mucho el resto del intento fallido.
      if (k < 3 || said.length < 12 || j - i - k > 5 || heard[j].start - heard[i].start > 9 || times(said) > 1) continue;
      hit = { j, k };
    }
    if (!hit) continue;
    const start = quiet(db, perSecond, heard[i].start), end = quiet(db, perSecond, heard[hit.j].start);
    if (end - start >= 0.4) out.push({ start: r3(start), end: r3(end), kind: 'repeticion', reason: 'Parece dicho dos veces', auto: true, enabled: false, suggested: true });
    i = hit.j - 1;
  }
  return out;
}
/** Lo amarillo no pisa lo rojo: se queda con lo que aún no está cortado. */
function join(red, yellow) {
  return [...red, ...yellow.filter(y => y.end - y.start - red.reduce((s, r) => s + Math.max(0, Math.min(r.end, y.end) - Math.max(r.start, y.start)), 0) >= 0.35)].sort((a, b) => a.start - b.start);
}
module.exports = { LEVELS, DEFAULT, levelOf, voiced, silences, doubts, join };
