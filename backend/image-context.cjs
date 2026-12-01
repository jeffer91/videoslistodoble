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
  if (key in cache && (cache[key] === null || cache[key]?.v >= 2)) return cache[key];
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
      const val = p => claims[p]?.[0]?.mainsnak?.datavalue?.value;
      result = {
        v: 2, id: hit.id, name: label(e) || hit.label || name, description: hit.description || '',
        image: typeof val('P18') === 'string' ? val('P18') : null, logo: typeof val('P154') === 'string' ? val('P154') : null,
        country: val('P27')?.id || val('P17')?.id || null, height: Number(val('P2048')?.amount) || null,
        birth: yearOf(claims.P569?.[0]?.mainsnak?.datavalue?.value?.time),
        aliases: [...(e.aliases?.es || []), ...(e.aliases?.en || [])].map(a => a.value).slice(0, 8),
        teams: teams.filter(t => t.name).map(t => ({ id: t.id, name: t.name, from: t.from, to: t.to, national: /selecci[oó]n|national|sub-\d+|under-\d+|olímpic|olympic/i.test(t.name) }))
      };
    }
  } catch { return null; }   // sin conexión: no se guarda en caché, se reintenta luego
  cache[key] = result;
  writeCache(root, cache);
  return result;
}

/** Imagen de una entidad de Wikidata desde Commons (escudo P154, bandera P41, retrato P18), en caché. */
async function entityImage(root, qid, props = ['P154', 'P41'], { fetcher = fetch, width = 500 } = {}) {
  if (!/^Q\d+$/.test(String(qid || ''))) return null;
  const dir = path.join(root, 'Recursos', 'Directos', 'Escudos');
  const file = path.join(dir, qid + '-' + props.join('') + '.png');
  if (fs.existsSync(file)) return file;
  try {
    const api = 'https://www.wikidata.org/w/api.php?format=json&origin=*&action=wbgetentities&props=claims&ids=' + qid;
    const claims = (await (await fetcher(api)).json()).entities?.[qid]?.claims || {};
    const name = props.map(p => claims[p]?.[0]?.mainsnak?.datavalue?.value).find(v => typeof v === 'string');
    if (!name) return null;
    const res = await fetcher('https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(name.replace(/ /g, '_')) + '?width=' + width);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const sharp = require('sharp');
    fs.mkdirSync(dir, { recursive: true });
    await sharp(buf).resize({ width, height: width, fit: 'inside' }).png().toFile(file);
    return file;
  } catch { return null; }
}

/** Lugar (ciudad, estadio, país) con coordenadas y código de país, en caché. */
async function placeOf(root, name, { fetcher = fetch } = {}) {
  const key = 'lugar:' + Layout.normalize(name);
  const cache = readCache(root);
  if (key in cache) return cache[key];
  const api = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
  let result = null;
  try {
    const found = await (await fetcher(api + 'action=wbsearchentities&type=item&limit=5&language=es&uselang=es&search=' + encodeURIComponent(name))).json();
    for (const hit of (found.search || []).slice(0, 3)) {
      const e = (await (await fetcher(api + 'action=wbgetentities&props=claims|labels&languages=es|en&ids=' + hit.id)).json()).entities?.[hit.id];
      const c = e?.claims || {};
      const geo = c.P625?.[0]?.mainsnak?.datavalue?.value;
      if (!geo) continue;
      const country = c.P17?.[0]?.mainsnak?.datavalue?.value?.id || null;
      let iso = c.P299?.[0]?.mainsnak?.datavalue?.value || null;
      let countryName = '';
      if (country && !iso) {
        const ce = (await (await fetcher(api + 'action=wbgetentities&props=claims|labels&languages=es|en&ids=' + country)).json()).entities?.[country];
        iso = ce?.claims?.P299?.[0]?.mainsnak?.datavalue?.value || null;
        countryName = label(ce);
      }
      result = { id: hit.id, name: label(e) || hit.label || name, lat: geo.latitude, lon: geo.longitude, country, iso: iso ? String(iso).padStart(3, '0') : null, countryName };
      break;
    }
  } catch { return null; }
  cache[key] = result;
  writeCache(root, cache);
  return result;
}

/** Lugares nombrados en una frase («en Wembley», «en Roma», «en Qatar 2022»). */
function placesIn(sentence) {
  const out = [];
  const re = /\b(?:en|desde|hacia|de)\s+(?:el\s+|la\s+)?((?:[A-ZÁÉÍÓÚÑ][\wáéíóúñü]+)(?:\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][\wáéíóúñü]+){0,2})/g;
  let m;
  while ((m = re.exec(String(sentence)))) if (!/^(La|El|Los|Las|Champions|Liga|Copa|Mundial|Balón|Bal[oó]n)$/.test(m[1])) out.push(m[1]);
  return [...new Set(out)].slice(0, 2);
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

// ── Tema de la sección: de quién y de qué partido habla ──────────────────────
const COUNTRIES = ['Alemania', 'Arabia Saudita', 'Argelia', 'Argentina', 'Australia', 'Austria', 'Bélgica', 'Bolivia', 'Brasil', 'Camerún', 'Canadá', 'Catar', 'Qatar', 'Chile', 'Colombia',
  'Corea del Sur', 'Costa Rica', 'Croacia', 'Dinamarca', 'Ecuador', 'Egipto', 'Escocia', 'España', 'Estados Unidos', 'Francia', 'Gales', 'Ghana', 'Grecia', 'Honduras', 'Holanda',
  'Países Bajos', 'Hungría', 'Inglaterra', 'Irán', 'Irlanda', 'Islandia', 'Italia', 'Jamaica', 'Japón', 'Marruecos', 'México', 'Nigeria', 'Noruega', 'Nueva Zelanda', 'Panamá',
  'Paraguay', 'Perú', 'Polonia', 'Portugal', 'Rusia', 'Senegal', 'Serbia', 'Suecia', 'Suiza', 'Túnez', 'Turquía', 'Ucrania', 'Uruguay', 'Venezuela', 'Haití', 'Guatemala', 'El Salvador'];
const EN_COUNTRY = { Qatar: 'Qatar', Catar: 'Qatar', Alemania: 'Germany', Brasil: 'Brazil', 'Países Bajos': 'Netherlands', Holanda: 'Netherlands', Inglaterra: 'England', Francia: 'France',
  España: 'Spain', Italia: 'Italy', Japón: 'Japan', 'Estados Unidos': 'USA', Perú: 'Peru', México: 'Mexico', Bélgica: 'Belgium', Suiza: 'Switzerland', Honduras: 'Honduras', Senegal: 'Senegal' };
const GOALS = /\b(tres|3)\s+goles\b|hat[- ]?trick|triplete|\b(dos|2)\s+goles\b|doblete|\b(cuatro|4)\s+goles\b|p[oó]ker/i;
const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Equipos (selecciones y clubes) nombrados en un texto. */
function teamsIn(text) {
  const t = String(text || '');
  const out = COUNTRIES.filter(c => new RegExp('\\b' + c + '\\b', 'i').test(t));
  for (const e of intel.entities(t)) if (e.type === 'club' && !out.includes(e.name)) out.push(e.name);
  return out;
}
/** ¿El equipo es del propio jugador? (su selección o un club por el que pasó). */
const ownTeam = (person, team) => (person?.teams || []).some(x => plain(x.name).includes(plain(team)) || plain(team).includes(plain(x.name).replace(/^(fc|cf|club)\s+/, '')));
/** Rival nombrado en la frase («contra Qatar», «ante el Barcelona», «vs Perú»). */
function opponentIn(text, person, { strict = false } = {}) {
  const t = String(text || '');
  const after = /\b(?:contra|ante|frente a|vs\.?|versus|enfrent[oó] a|le marc[oó] a|le hizo \w+ goles a)\s+(?:el\s+|la\s+|los\s+)?([A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+(?:del?\s+)?[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+){0,2})/.exec(t);
  if (after && !ownTeam(person, after[1])) return after[1];
  return strict ? null : teamsIn(t).find(x => !ownTeam(person, x)) || null;
}

/** Texto del artículo de Wikipedia del jugador (en caché), para saber de qué partido se habla. */
async function wikiText(root, person, { fetcher = fetch } = {}) {
  if (!person?.name) return '';
  const key = 'wiki:' + (person.id || Layout.normalize(person.name));
  const cache = readCache(root);
  if (key in cache) return cache[key] || '';
  let text = '';
  try {
    const url = 'https://es.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=extracts&explaintext=1&redirects=1&titles=' + encodeURIComponent(person.name);
    const pages = (await (await fetcher(url)).json()).query?.pages || {};
    text = String(Object.values(pages)[0]?.extract || '').slice(0, 80000);
  } catch { return ''; }
  cache[key] = text;
  writeCache(root, cache);
  return text;
}

/**
 * Tema de la sección: el protagonista (persona más nombrada, preferida la del título),
 * el hecho (3 goles, final, debut…), el rival y el año. Si el guion no los dice, se
 * buscan en el artículo de Wikipedia del jugador la frase que encaja con el hecho.
 */
async function topicOf(root, { title = '', text = '', people = {}, base = null, fetcher = fetch } = {}) {
  const all = title + '. ' + text;
  const persons = Object.values(people).filter(p => p.birth);
  const count = p => {
    const names = [p.name.split(' ').at(-1), ...(p.aliases || []).map(a => a.split(' ').at(-1))].filter(x => x && x.length > 2);
    return names.reduce((n, w) => n + (plain(all).match(new RegExp('\\b' + plain(w) + '\\b', 'g')) || []).length, 0) + (names.some(w => plain(title).includes(plain(w))) ? 5 : 0);
  };
  const who = persons.map(p => ({ p, n: count(p) })).sort((a, b) => b.n - a.n)[0]?.p || base || null;
  const goals = GOALS.exec(all)?.[0] || null;
  const minutes = /\b(\d{1,3})\s+minutos\b/i.exec(all)?.[1] || null;
  let year = yearIn(title, who) || yearIn(text, who) || null;
  let opponent = opponentIn(all, who, { strict: true });   // en el guion, solo si lo dices («contra X», «ante X»)
  const events = eventsIn(all);
  let competition = /\bmundial|copa del mundo/i.test(all) ? 'Mundial' : /copa am[eé]rica/i.test(all) ? 'Copa América' : /eliminatoria/i.test(all) ? 'Eliminatorias' : /champions/i.test(all) ? 'Champions League' : /premier/i.test(all) ? 'Premier League' : null;
  let source = 'guion';
  if (who && (goals || minutes || events.length) && (!year || !opponent)) {
    const wiki = await wikiText(root, who, { fetcher });
    const best = sentencesOf(wiki).map(x => {
      const t = x.text;
      let sc = 0;
      if (goals && GOALS.test(t)) sc += 3;
      if (minutes && new RegExp('\\b' + minutes + '\\s+minutos').test(t)) sc += 3;
      if (year && t.includes(String(year))) sc += 2;
      if (opponent && plain(t).includes(plain(opponent))) sc += 2;
      if (competition && plain(t).includes(plain(competition).split(' ')[0])) sc += 1;
      return { t, sc };
    }).filter(x => x.sc >= 3).sort((a, b) => b.sc - a.sc)[0];
    if (best) {
      year ||= yearIn(best.t, who);
      opponent ||= opponentIn(best.t, who, { strict: true }) || opponentIn(best.t, who);
      competition ||= /\bmundial|copa (mundial|del mundo)/i.test(best.t) ? 'Mundial' : /copa am[eé]rica/i.test(best.t) ? 'Copa América' : /eliminatoria/i.test(best.t) ? 'Eliminatorias' : null;
      source = 'wikipedia';
    }
  }
  const short = n => String(n || '').replace(/^selecci[oó]n (de f[uú]tbol |absoluta )?(de |del )?/i, '').replace(/\s+sub-\d+.*$/i, '').trim();
  const nat = who ? (who.teams || []).filter(t => t.national && !/sub-?\d/i.test(t.name) && (!year || ((t.from || 0) <= year && (!t.to || t.to >= year)))).map(t => short(t.name))[0] : null;
  const team = nat || (who && year ? clubAt(who, year) : null);
  return { who, name: who?.name || '', surname: who ? who.name.split(' ').at(-1) : '', goals, minutes, year, opponent, competition, events, team, source,
    match: Boolean(goals || minutes || opponent || competition) };
}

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
function moments(part, { people = {}, base = null, timeAt, duration, topic = null }) {
  const out = [];
  let carryYear = yearIn(part.title || '', base) || null;
  let carryPerson = base;
  for (const s of sentencesOf(part.text)) {
    const ents = intel.entities(s.text);
    // Solo personas pueden ser el protagonista de la foto (nunca un club o una selección: así no sale Messi por «Argentina»).
    const named = ents.map(e => ({ e, p: people[Layout.normalize(e.name)] })).filter(x => x.p?.birth || (!topic?.who && (x.e.type === 'jugador' || x.e.type === 'entrenador' || x.e.type === 'nombre')));
    const lead = named.find(x => x.p?.birth) || (topic?.who ? { e: { name: topic.surname }, p: topic.who } : named[0]) || null;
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
    // Si la frase sigue con el tema de la sección (mismo jugador, sin otro año), la foto es la de ese partido.
    const onTopic = topic?.match && topic.who && (lead?.p || person) === topic.who && (!yearIn(s.text, person || carryPerson) || yearIn(s.text, person || carryPerson) === topic.year);
    const opp = onTopic ? topic.opponent : opponentIn(s.text, lead?.p || person);
    const query = onTopic
      ? [who, topic.team || club, opp ? 'vs ' + (EN_COUNTRY[opp] || opp) : '', topic.goals && /tres|3|hat|triplete/i.test(topic.goals) ? 'hat-trick' : '', topic.competition && !opp ? topic.competition : '', topic.year || year || ''].filter(Boolean).join(' ')
      : [who, club && !who.includes(club) ? club : '', opp ? 'vs ' + opp : '', ...ev, year || ''].filter(Boolean).join(' ');
    const teamId = (lead?.p || person)?.teams?.find(t => t.name === club)?.id || null;
    out.push({ at: Math.min(duration, at), sentenceEnd: Math.min(duration, Math.max(at + 1, end)), query, who, year, club, clubId: teamId, events: ev, importance, opinion,
      sentence: s.text.slice(0, 160), personId: (lead?.p || person)?.id || null, places: placesIn(s.text), stat,
      opponent: opp || null, onTopic: Boolean(onTopic), aliases: (lead?.p || person)?.aliases || [] });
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

module.exports = { topicOf, teamsIn, opponentIn, wikiText, COUNTRIES, entityImage, placeOf, placesIn, resolve, clubAt, yearIn, eventsIn, sentencesOf, timeline, moments, place, speechRanges, SPORT };
