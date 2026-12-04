'use strict';
/**
 * Videos largos directos · voz ↔ guion.
 *
 * El presentador LEE el guion, así que la app sabe qué debía decir. Con las
 * palabras oídas (Whisper, con el guion como pista) se alinea cada palabra del
 * guion con su segundo exacto y, a partir de ahí:
 *   - errores de lectura: lo leído dos veces (o empezado y cortado) se quita y
 *     se queda la última lectura, cortando en el hueco entre palabras;
 *   - palabras fuera del guion («perdón», «otra vez»): se proponen para quitar;
 *   - protección: ningún corte (pausa, respiración…) se come una palabra leída;
 *     una respiración pegada a una palabra queda como sugerencia, nunca sola.
 * Los cortes de errores de lectura llevan medidas de la onda para que el
 * aprendizaje (direct-learn) los use como cualquier otro.
 */
const Layout = require('../renderer/direct-layout.js');
const auto = require('./direct-auto.cjs');

const FILLER = /^(e+h*|e+m+|m+|a+h*|este+|o sea|eh+m*|uh+m*|hm+)$/;
const OUT_OF_SCRIPT = /^(perdon|perdona|otra vez|de nuevo|vamos|repito|repetimos|corta|corten|ya|ok|okey|bueno|a ver|espera|uy|ups|mierda|joder|no no)$/;
const r3 = v => Math.round(v * 1000) / 1000;

/** Pista para Whisper: los nombres propios, cifras y palabras raras del guion (mejor reconocimiento). */
function promptOf(text) {
  const clean = Layout.stripMarks(String(text || '')).replace(/\s+/g, ' ').trim();
  const rare = [...new Set((clean.match(/\b[\p{Lu}][\p{L}'’-]+(?:\s+[\p{Lu}][\p{L}'’-]+)*|\b\d[\d.,]*\b/gu) || []).map(x => x.trim()))].slice(0, 40);
  const first = clean.split(/(?<=[.!?…])\s+/)[0] || '';
  return (first + ' ' + rare.join(', ')).slice(0, 600).trim();
}

/**
 * Alinea guion y voz. Devuelve, por palabra oída, si es lectura buena (`script` = índice
 * del guion), un intento fallido (`attempt`), algo fuera del guion (`extra`) o muletilla (`filler`).
 */
function align(text, words) {
  const tokens = Layout.tokens(text);
  const heard = (words || []).filter(w => Number.isFinite(w.start) && Number.isFinite(w.end) && String(w.text || '').trim());
  if (!tokens.length || !heard.length) return { tokens, heard, roles: [], coverage: 0 };
  // alignWords reconstruye desde el final: con dos lecturas iguales se queda con la última (la buena).
  const { map } = auto.alignWords(tokens, heard);
  const roles = heard.map(() => ({ role: 'extra' }));
  map.forEach((j, i) => { if (j >= 0) roles[j] = { role: 'script', index: i }; });
  const scriptAt = j => roles[j]?.role === 'script' ? roles[j].index : null;
  for (let j = 0; j < heard.length;) {
    if (roles[j].role === 'script') { j++; continue; }
    let k = j;
    while (k < heard.length && roles[k].role !== 'script') k++;
    const run = heard.slice(j, k);
    const next = k < heard.length ? scriptAt(k) : null;
    const prev = j > 0 ? scriptAt(j - 1) : null;
    // Ventana del guion alrededor: lo que se acababa de leer y lo que venía.
    const from = Math.max(0, (prev ?? next ?? 0) - 25), to = Math.min(tokens.length, (next ?? prev ?? 0) + 8);
    const windowWords = tokens.slice(from, to).map(t => t.word);
    const nextWord = next !== null ? tokens[next].word : '';
    for (let x = j; x < k; x++) {
      const w = Layout.normalize(heard[x].text);
      if (!w) { roles[x] = { role: 'filler' }; continue; }
      if (FILLER.test(w)) { roles[x] = { role: 'filler' }; continue; }
      const inScript = windowWords.some(s => Layout.similar(w, s) >= 0.75);
      // Palabra cortada a medias («Har-» antes de «Harry»).
      const stutter = nextWord && w.length >= 2 && w.length < nextWord.length && nextWord.startsWith(w);
      roles[x] = inScript || stutter ? { role: 'attempt' } : { role: OUT_OF_SCRIPT.test(w) ? 'extra-known' : 'extra' };
    }
    // Un tramo con mayoría de palabras del guion es un intento fallido entero.
    const attempts = run.filter((_, i) => roles[j + i].role === 'attempt').length;
    if (attempts && attempts / run.length >= 0.5) for (let x = j; x < k; x++) if (roles[x].role !== 'filler') roles[x] = { role: 'attempt' };
    j = k;
  }
  const coverage = map.filter(j => j >= 0).length / tokens.length;
  return { tokens, heard, roles, coverage };
}

/** Tramos seguidos de palabras con el mismo papel (para cortar de una vez). */
function groups(heard, roles, wanted) {
  const out = [];
  for (let j = 0; j < heard.length; j++) {
    if (!wanted.includes(roles[j].role)) continue;
    const last = out.at(-1);
    if (last && last.to === j - 1 && last.role === roles[j].role) { last.to = j; last.end = heard[j].end; last.text += ' ' + heard[j].text; }
    else out.push({ from: j, to: j, start: heard[j].start, end: heard[j].end, role: roles[j].role, text: String(heard[j].text) });
  }
  return out;
}

/**
 * Mejora los cortes del detector con la alineación:
 *  - quita lo que corta una palabra leída (o lo encoge al hueco entre palabras);
 *  - respiraciones pegadas a una palabra → sugerencia;
 *  - sustituye las «frases repetidas» por parecido de onda por las de texto;
 *  - añade errores de lectura y palabras fuera del guion.
 * `measure(start, end)` (opcional) da las medidas de la onda para aprender.
 */
function refineCuts(cuts, { text, words, duration, pad = { before: 0.16, after: 0.24 }, measure = null } = {}) {
  const { heard, roles, coverage } = align(text, words);
  if (!heard.length || coverage < 0.35) return { cuts, stats: { aligned: false, coverage: r3(coverage || 0) } };
  const keep = heard.map((w, j) => ({ start: w.start, end: w.end, role: roles[j].role })).filter(w => w.role === 'script' || w.role === 'extra');
  const stats = { aligned: true, coverage: r3(coverage), protectedCuts: 0, dropped: 0, attempts: 0, extras: 0, softened: 0 };
  const out = [];
  // 1. Cortes del detector, sin tocar palabras que se quedan.
  for (const c of cuts) {
    if (c.kind === 'repeticion') { stats.dropped++; continue; } // la repetición por texto es más fiable
    let segs = [{ start: c.start, end: c.end }];
    for (const w of keep) {
      const a = w.start + 0.03, b = w.end - 0.03;
      if (b <= a) continue;
      segs = segs.flatMap(s => (s.end <= a || s.start >= b) ? [s] : [{ start: s.start, end: Math.min(s.end, a) }, { start: Math.max(s.start, b), end: s.end }]).filter(s => s.end - s.start >= 0.12);
    }
    if (!segs.length) { stats.dropped++; continue; }
    const best = segs.sort((x, y) => (y.end - y.start) - (x.end - x.start))[0];
    const changed = Math.abs(best.start - c.start) > 0.01 || Math.abs(best.end - c.end) > 0.01;
    if (changed) stats.protectedCuts++;
    let item = { ...c, start: r3(best.start), end: r3(best.end) };
    if (changed && measure) item.f = { ...c.f, ...measure(item.start, item.end) };
    // Respiración a menos de 0,12 s de una palabra: puede ser el final suave de la palabra → solo sugerencia.
    if (c.kind === 'respiracion' && keep.some(w => Math.abs(w.end - item.start) < 0.12 || Math.abs(item.end - w.start) < 0.12)) {
      if (item.enabled) stats.softened++;
      item = { ...item, enabled: false, suggested: true, p: Math.min(item.p ?? 0.45, 0.45), reason: (item.reason || 'Respiración') + ' · pegada a una palabra' };
    }
    out.push(item);
  }
  // 2. Errores de lectura y palabras fuera del guion.
  const scriptWords = heard.map((w, j) => roles[j].role === 'script' ? w : null);
  const before = j => { for (let x = j - 1; x >= 0; x--) if (scriptWords[x]) return scriptWords[x]; return null; };
  const after = j => { for (let x = j + 1; x < heard.length; x++) if (scriptWords[x]) return scriptWords[x]; return null; };
  for (const g of groups(heard, roles, ['attempt', 'extra-known', 'filler'])) {
    const prev = before(g.from), next = after(g.to);
    // Desde justo después de lo bueno anterior hasta justo antes de lo bueno siguiente (los huecos van con el error).
    // Margen con lo bueno: como mucho la mitad del hueco, para no comerse la palabra buena ni dejar parte del error.
    const start = prev ? Math.max(prev.end + Math.min(pad.after, 0.12, (g.start - prev.end) / 2), g.start - 0.25) : Math.max(0, g.start - 0.25);
    const end = next ? Math.min(next.start - Math.min(pad.before, 0.1, (next.start - g.end) / 2), Math.max(g.end + 0.25, next.start - 0.1)) : Math.min(duration, g.end + 0.25);
    if (end - start < 0.15) continue;
    const words = g.text.replace(/\s+/g, ' ').trim();
    const attempt = g.role === 'attempt';
    if (attempt) stats.attempts++; else stats.extras++;
    out.push({ start: r3(start), end: r3(end), kind: attempt ? 'repeticion' : 'muletilla',
      reason: attempt ? 'Error de lectura «' + words.slice(0, 40) + '»: se queda la lectura buena' : g.role === 'filler' ? 'Muletilla «' + words.slice(0, 24) + '»' : 'Fuera del guion «' + words.slice(0, 30) + '»',
      f: { ...(measure ? measure(start, end) : {}), sim: attempt ? 0.9 : 0 }, p: attempt ? 0.93 : 0.72, auto: true, enabled: true, suggested: false, source: 'guion' });
  }
  // 3. Sin solapes: los errores de lectura mandan; el resto se encoge o se va.
  out.sort((a, b) => a.start - b.start);
  const strong = out.filter(c => c.source === 'guion');
  const result = [];
  for (const c of out) {
    if (c.source === 'guion') { result.push(c); continue; }
    let segs = [{ start: c.start, end: c.end }];
    for (const s of strong) segs = segs.flatMap(x => (x.end <= s.start || x.start >= s.end) ? [x] : [{ start: x.start, end: s.start }, { start: s.end, end: x.end }]).filter(x => x.end - x.start >= 0.12);
    if (!segs.length) continue;
    const best = segs.sort((x, y) => (y.end - y.start) - (x.end - x.start))[0];
    result.push({ ...c, start: r3(best.start), end: r3(best.end) });
  }
  return { cuts: result.sort((a, b) => a.start - b.start), stats };
}

/**
 * Sin Whisper: el registro del teleprompter ([segundo, palabra] cada ~0,5 s) delata las relecturas.
 * Si el texto retrocede 3 palabras o más, lo leído desde que se pasó por ese punto la primera vez
 * hasta el retroceso es el intento fallido. Se ajusta a las pausas cercanas y queda como sugerencia.
 */
function prompterRepeats(prompter, { duration, pauses = [] } = {}) {
  const log = (Array.isArray(prompter) ? prompter : []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).sort((a, b) => a[0] - b[0]);
  const out = [];
  let peak = log[0]?.[1] ?? 0;
  for (let i = 1; i < log.length; i++) {
    const [t, w] = log[i];
    peak = Math.max(peak, log[i - 1][1]);
    if (peak - w < 3) continue;
    const first = log.find(p => p[1] >= w);
    if (!first || t - first[0] < 0.8) { peak = w; continue; }
    // Bordes en la pausa más cercana (±1 s), si la hay.
    const near = x => { const p = pauses.map(c => (c.start + c.end) / 2).filter(m => Math.abs(m - x) <= 1).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0]; return p ?? x; };
    const start = Math.max(0, near(first[0] - 0.3)), end = Math.min(duration || t, near(t));
    if (end - start >= 0.6) out.push({ start: r3(start), end: r3(end), words: peak - w });
    peak = w;
  }
  return out;
}

module.exports = { align, refineCuts, promptOf, groups, prompterRepeats };
