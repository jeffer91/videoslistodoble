'use strict';
/**
 * Búsqueda inteligente · contexto, tiempo y momentos (sin transcribir).
 *
 * 1. Wikidata dice quién es cada nombre del guion (jugador, fecha de nacimiento,
 *    clubes con años). Así «Messi» es el futbolista y nunca un mesero.
 * 2. El guion se reparte sobre la voz grabada: con el registro del teleprompter
 *    (palabra ↔ segundo) si existe; si no, en proporción a lo hablado (sin las pausas).
 * 3. Cada frase con un jugador, club, partido, año o dato es un «momento» con su
 *    búsqueda: «Lionel Messi FC Barcelona Champions League final 2009».
 * 4. Los momentos se ordenan por importancia y se colocan sin pisarse: la foto entra
 *    antes (con su efecto) y queda completa justo cuando se nombra.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store.cjs');
const Layout = require('../renderer/direct-layout.js');
const intel = require('./direct-intel.cjs');

const SPORT = /futbol|fútbol|football|soccer|club|entrenador|manager|selecci[oó]n|estadio|stadium|liga|league|copa|cup|torneo|tournament|campeonato/i;

// ── Wikidata ────────────────────────────────────────────────────────────────
const cacheFile = root => path.join(root, 'Recursos', 'Directos', 'wikidata.json');
function readCache(root) { try { return JSON.parse(fs.readFileSync(cacheFile(root), 'utf8')); } catch { return {}; } }
function writeCache(root, data) { fs.mkdirSync(path.dirname(cacheFile(root)), { recursive: true }); store.atomic(cacheFile(root), data); }

const yearOf = time => { const m = /^[+-]?(\d{4})/.exec(String(time || '')); return m ? Number(m[1]) : null; };
const label = (e, langs = ['es', 'en']) => langs.map(l => e?.labels?.[l]?.value).find(Boolean) || '';

/** Persona/club de fútbol de Wikidata para un nombre del guion (en caché). */
async function resolve(root, name, { fetcher = fetch } = {}) {
  const key = Layout.normalize(name);
  const cache = readCache(root);
  if (key in cache) return cache[key];
  const api = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
  let result = null;
  try {
    const found = await (await fetcher(api + 'action=wbsearchentities&type=item&limit=7&language=es&uselang=es&search=' + encodeURIComponent(name))).json();
    const hit = (found.search || []).find(x => SPORT.test(x.description || '')) || null;
    if (hit) {
      const data = await (await fetcher(api + 'action=wbgetentities&props=claims|labels|descriptions|aliases&languages=es|en&ids=' + hit.id)).json();
      const e = data.entities?.[hit.id] || {};
      const claims = e.claims || {};
      const teams = (claims.P54 || []).map(c => ({ id: c.mainsnak?.datavalue?.value?.id, from: yearOf(c.qualifiers?.P580?.[0]?.datavalue?.value?.time), to: yearOf(c.qualifiers?.P582?.[0]?.datavalue?.value?.time) })).filter(t => t.id);
      if (teams.length) {
        const names = await (await fetcher(api + 'action=wbgetentities&props=labels&languages=es|en&ids=' + [...new Set(teams.map(t => t.id))].slice(0, 45).join('|'))).json();
        for (const t of teams) t.name = label(names.entities?.[t.id]);
      }
      result = {
        id: hit.id, name: label(e) || hit.label || name, description: hit.description || '',
        birth: yearOf(claims.P569?.[0]?.mainsnak?.datavalue?.value?.time),
        aliases: [...(e.aliases?.es || []), ...(e.aliases?.en || [])].map(a => a.value).slice(0, 8),
        teams: teams.filter(t => t.name).map(t => ({ name: t.name, from: t.from, to: t.to, national: /selecci[oó]n|national|sub-\d+|under-\d+|olímpic|olympic/i.test(t.name) }))
      };
    }
  } catch { return null; }   // sin conexión: no se guarda en caché, se reintenta luego
  cache[key] = result;
  writeCache(root, cache);
  return result;
}

/** Club del jugador en un año (prefiere club a selección). */
function clubAt(person, year) {
  if (!person?.teams?.length || !year) return null;
  const at = person.teams.filter(t => (t.from || 0) <= year && (t.to == null || t.to >= year));
  return (at.find(t => !t.national) || at[0])?.name || null;
}

// ── Año de cada frase ───────────────────────────────────────────────────────
/** Año explícito o deducido («a los 21 años» + nacimiento; «2008-09» → 2009). */
function yearIn(sentence, person) {
  const s = String(sentence);
  const season = /\b(19[5-9]\d|20[0-4]\d)\s*[-/–]\s*(\d{2,4})\b/.exec(s);
  if (season) { const b = season[2].length === 2 ? Number(season[1].slice(0, 2) + season[2]) : Number(season[2]); return b > Number(season[1]) && b - Number(season[1]) <= 1 ? b : Number(season[1]); }
  const y = /\b(19[5-9]\d|20[0-4]\d)\b/.exec(s);
  if (y) return Number(y[1]);
  const age = /\ba\s+(?:sus\s+|los\s+)?(\d{2})\s+años\b/i.exec(s);
  if (age && person?.birth) return person.birth + Number(age[1]);
  return null;
}

// ── Palabras de evento → términos de búsqueda ───────────────────────────────
const EVENTS = [
  [/\bfinal(es)?\b/i, 'final'], [/\bchampions\b/i, 'Champions League'], [/\bmundial(es)?\b|copa del mundo/i, 'World Cup'], [/copa am[eé]rica/i, 'Copa América'],
  [/bal[oó]n de oro/i, "Ballon d'Or"], [/\bdebut/i, 'debut'], [/\bles(i[oó]n|ionado)/i, 'injury'], [/\bcelebr|festej/i, 'celebration'], [/\bllor|l[aá]grimas/i, 'crying'],
  [/\btrofeo|campe[oó]n|levant[oó]/i, 'trophy'], [/\bgol(es|azo)?\b/i, 'goal'], [/\bfichaje|fich[oó]|presentaci[oó]n/i, 'presentation'], [/\bpenal(ti)?\b/i, 'penalty'],
  [/\bclásico\b|cl[aá]sico/i, 'El Clásico'], [/\bliga\b/i, 'league'], [/\bentren(a|ó|ador)/i, 'coach'], [/\bdespedida|adi[oó]s|retir/i, 'farewell']
];
const eventsIn = s => EVENTS.filter(([re]) => re.test(s)).map(([, term]) => term).slice(0, 2);

// ── Frases con tiempo ───────────────────────────────────────────────────────
function sentencesOf(text) {
  const clean = Layout.stripMarks(String(text || ''));
  const out = [];
  const re = /[^.!?…\n]+[.!?…]*/g;
  let m;
  while ((m = re.exec(clean))) { const t = m[0].trim(); if (t.length > 2) out.push({ text: t, index: m.index + m[0].indexOf(t) }); }
  return out;
}

/** Tramos con voz de una toma a partir de sus cortes de silencio (o la toma entera). */
function speechRanges(duration, pauses = []) {
  return Layout.kept((pauses || []).map(c => ({ ...c, enabled: true })), duration);
}

/**
 * Segundo de la toma en que se dice cada carácter del guion.
 * Con registro del teleprompter [[segundo, índice de palabra], …] se interpola; si no,
 * el texto se reparte en proporción sobre el tiempo con voz.
 */
function timeline(text, duration, { prompter = null, pauses = [] } = {}) {
  const tokens = Layout.tokens(text);
  const clean = Layout.stripMarks(String(text || ''));
  if (prompter?.length >= 3 && tokens.length) {
    const log = prompter.filter(p => p[0] >= 0 && p[0] <= duration).sort((a, b) => a[0] - b[0]);
    return charIndex => {
      const found = tokens.findIndex(t => t.index >= charIndex);
      const wi = found < 0 ? tokens.length - 1 : found;
      for (let i = 1; i < log.length; i++) {
        const [t0, w0] = log[i - 1], [t1, w1] = log[i];
        if (wi <= w1) return w1 === w0 ? t0 : t0 + (t1 - t0) * Math.max(0, Math.min(1, (wi - w0) / (w1 - w0)));
      }
      return log.at(-1)[0];
    };
  }
  const ranges = speechRanges(duration, pauses);
  const spoken = ranges.reduce((n, r) => n + r.end - r.start, 0) || duration;
  const total = Math.max(1, clean.length);
  return charIndex => {
    let left = Math.max(0, Math.min(1, charIndex / total)) * spoken;
    for (const r of ranges.length ? ranges : [{ start: 0, end: duration }]) {
      const len = r.end - r.start;
      if (left <= len) return r.start + left;
      left -= len;
    }
    return duration;
  };
}

/**
 * Momentos de una parte que piden foto, con su búsqueda e importancia.
 * `people` es un mapa nombre → ficha de Wikidata (ya resuelta).
 */
function moments(part, { people = {}, base = null, timeAt, duration }) {
  const out = [];
  let carryYear = yearIn(part.title || '', base) || null;
  let carryPerson = base;
  for (const s of sentencesOf(part.text)) {
    const ents = intel.entities(s.text);
    const named = ents.map(e => ({ e, p: people[Layout.normalize(e.name)] })).filter(x => x.p || x.e.type === 'jugador' || x.e.type === 'entrenador' || x.e.type === 'nombre' || x.e.type === 'club');
    const lead = named.find(x => x.p?.birth) || named[0] || null;
    const person = lead?.p || (lead ? null : carryPerson);
    const year = yearIn(s.text, person || carryPerson) || carryYear;
    if (yearIn(s.text, person || carryPerson)) carryYear = year;
    if (lead?.p) carryPerson = lead.p;
    const ev = eventsIn(s.text);
    const stat = /\b\d+\s*(goles|t[ií]tulos|partidos|asistencias|copas|champions|balones)/i.test(s.text);
    const opinion = /\b(creo que|para m[ií]|en mi opini[oó]n|me parece|honestamente|sinceramente|vamos a ver|ahora vamos|suscr[ií]bete|comenta|dale like)\b/i.test(s.text);
    let importance = (lead?.p ? 3 : lead ? 2 : 0) + (yearIn(s.text, person || carryPerson) ? 2 : 0) + ev.length + (stat ? 1 : 0) - (opinion ? 3 : 0);
    if (importance <= 0 && !person) continue;
    const who = lead?.p?.name || lead?.e?.name || person?.name || '';
    if (!who) continue;
    const club = clubAt(lead?.p || person, year);
    const mentionChar = lead ? s.index + Math.max(0, s.text.indexOf(lead.e.name)) : s.index;
    const at = timeAt(mentionChar);
    const end = timeAt(s.index + s.text.length);
    const query = [who, club && !who.includes(club) ? club : '', ...ev, year || ''].filter(Boolean).join(' ');
    out.push({ at: Math.min(duration, at), sentenceEnd: Math.min(duration, Math.max(at + 1, end)), query, who, year, club, events: ev, importance, opinion, sentence: s.text.slice(0, 160) });
  }
  return out;
}

/**
 * Elige y ubica las fotos de una parte: ~6 s cada una, entra `lead` s antes de la
 * mención (3 s en los dibujos), al menos `min` por sección y siempre con aire entre fotos.
 */
function place(list, { duration, kept = null, length = 6, gap = 2.5, min = 3, busy = [] } = {}) {
  const chosen = [];
  const free = (a, b) => [...busy, ...chosen].every(x => b <= x.start - 0.3 || a >= x.end + gap);
  const byImportance = [...list].filter(m => !m.opinion).sort((a, b) => b.importance - a.importance || a.at - b.at);
  for (const m of byImportance) {
    const lead = 1.2;
    let start = Math.max(0, m.at - lead);
    let end = Math.min(duration, start + length);
    if (end - start < 2.5) continue;
    if (kept) { // si empieza en un corte, pasa a donde sigue la voz
      const r = kept.find(k => start < k.end);
      if (r && start < r.start) { start = r.start; end = Math.min(duration, start + length); }
    }
    if (!free(start, end)) {
      // Momento importante pegado a otra foto: la anterior se acorta (mín. 4 s) y van seguidas.
      const prev = chosen.filter(c => c.start < start && c.end > start - gap).sort((a, b) => b.start - a.start)[0];
      const clear = [...busy, ...chosen.filter(c => c !== prev)].every(x => end <= x.start - 0.3 || start >= x.end + 0.3);
      if (!(m.importance >= 4 && prev && start - prev.start >= 4 && clear)) continue;
      prev.end = start;
    }
    chosen.push({ ...m, start, end });
  }
  // Mínimo de fotos: si faltan, se reparten las más importantes que quedaron (aunque estén cerca).
  for (const m of byImportance) {
    if (chosen.length >= Math.min(min, byImportance.length)) break;
    if (chosen.includes(m) || chosen.some(c => c.query === m.query && Math.abs(c.at - m.at) < 1)) continue;
    const start = Math.max(0, m.at - 1.2), end = Math.min(duration, start + 4);
    if ([...busy, ...chosen].every(x => end <= x.start || start >= x.end)) chosen.push({ ...m, start, end });
  }
  return chosen.sort((a, b) => a.start - b.start);
}

module.exports = { resolve, clubAt, yearIn, eventsIn, sentencesOf, timeline, moments, place, speechRanges, SPORT };
