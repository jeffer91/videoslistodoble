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
  const metaFile=file+'.json';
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
    await sharp(buf).resize({ width, height: width, fit: 'inside', withoutEnlargement:true }).png().toFile(file);
    store.atomic(metaFile,{entityId:qid,property:props.find(p=>claims[p]?.[0]?.mainsnak?.datavalue?.value===name),fileName:name,source:'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(name.replace(/ /g,'_')),savedAt:new Date().toISOString()});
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
// Clubes que se nombran corto en el guion → nombre para buscar (y reconocerlos en Wikidata).
const CLUBS = { Boca: 'Boca Juniors', 'Boca Juniors': 'Boca Juniors', River: 'River Plate', 'River Plate': 'River Plate', Racing: 'Racing Club', Independiente: 'Independiente',
  'San Lorenzo': 'San Lorenzo', 'Vélez': 'Vélez Sarsfield', Velez: 'Vélez Sarsfield', Estudiantes: 'Estudiantes de La Plata', Gimnasia: 'Gimnasia y Esgrima', 'Lanús': 'Lanús', Lanus: 'Lanús',
  Banfield: 'Banfield', 'Huracán': 'Huracán', Talleres: 'Talleres', Belgrano: 'Belgrano', 'Rosario Central': 'Rosario Central', "Newell's": "Newell's Old Boys", 'Argentinos Juniors': 'Argentinos Juniors',
  'Godoy Cruz': 'Godoy Cruz', 'Colón': 'Colón', 'Unión': 'Unión de Santa Fe', 'Defensa y Justicia': 'Defensa y Justicia', Tigre: 'Tigre', Platense: 'Platense',
  Emelec: 'Emelec', 'Liga de Quito': 'LDU Quito', LDU: 'LDU Quito', 'Independiente del Valle': 'Independiente del Valle', 'Barcelona SC': 'Barcelona SC', 'Aucas': 'Aucas',
  'West Ham': 'West Ham United', 'Fenerbahçe': 'Fenerbahçe', Internacional: 'Internacional', Tigres: 'Tigres UANL', Pachuca: 'Pachuca', 'Universidad de Chile': 'Universidad de Chile',
  'Colo-Colo': 'Colo-Colo', 'Colo Colo': 'Colo-Colo', 'Alianza Lima': 'Alianza Lima', Universitario: 'Universitario', 'Sporting Cristal': 'Sporting Cristal', Flamengo: 'Flamengo',
  Palmeiras: 'Palmeiras', Peñarol: 'Peñarol', Nacional: 'Nacional', 'Olimpia': 'Olimpia', 'Cerro Porteño': 'Cerro Porteño' };
const GOALS = /\b(tres|3)\s+goles\b|hat[- ]?trick|triplete|\b(dos|2)\s+goles\b|doblete|\b(cuatro|4)\s+goles\b|p[oó]ker/i;
const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Equipos (selecciones y clubes) nombrados en un texto. */
function teamsIn(text) {
  const t = String(text || '');
  const hit = [];
  const add = (name, at) => { if (at >= 0 && !hit.some(h => h.name === name)) hit.push({ name, at }); };
  for (const c of COUNTRIES) { const m = new RegExp('(^|[^\\wáéíóúñ])(?<!copa |copa de |mundial de )' + c + '(?![\\wáéíóúñ])', 'i').exec(t); if (m && /^[A-ZÁÉÍÓÚ]/.test(t.slice(m.index + m[1].length))) add(c, m.index); }
  for (const [k, v] of Object.entries(CLUBS).sort((a, b) => b[0].length - a[0].length)) {
    const m = new RegExp('(^|[^\\wáéíóúñ])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\wáéíóúñ])').exec(t);
    if (m && !hit.some(h => h.name === v || (h.at <= m.index && m.index < h.at + h.name.length))) add(v, m.index);
  }
  for (const e of intel.entities(t)) if (e.type === 'club' && !/(copa|mundial|liga)\s+(de\s+)?$/i.test(t.slice(Math.max(0, t.indexOf(e.name) - 12), t.indexOf(e.name))) && !hit.some(h => h.name === e.name || h.name.includes(e.name) || e.name.includes(h.name.split(' ')[0]))) add(e.name, t.indexOf(e.name));
  return hit.sort((a, b) => a.at - b.at).map(h => h.name);
}
/** Nombres propios de 2 a 4 palabras («Miguel Alberto Nicolau», «Ricardo Gareca»). */
function namesIn(text) {
  const out = [];
  const stop = new Set([...COUNTRIES, ...Object.keys(CLUBS), ...Object.values(CLUBS)].map(x => plain(x)));
  for (const m of String(text || '').matchAll(/\b([A-ZÁÉÍÓÚÑ][a-záéíóúñü]+(?:\s+(?:de\s+|del\s+)?[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+){1,3})\b/g)) {
    const n = m[1].replace(/^(El|La|Los|Las|En|Con|Y|Pero|Cuando|Porque|Que|Sin|Ese|Esa|Este|Esta|Aquel|Hoy|Ayer|Copa|Liga|Mundial|Sección)\s+/, '');
    if (n.split(/\s+/).length >= 2 && !stop.has(plain(n)) && !/^(Copa|Liga|Champions|Balón|Mundial|Premier|Serie)/.test(n)) out.push(n);
  }
  return [...new Set(out)];
}
/** ¿La frase habla de su época de jugador o de entrenador? */
function roleIn(sentence) {
  const t = plain(sentence);
  if (/\b(entrenador|tecnico|\bdt\b|dirigio|dirige|banquillo|seleccionador|su equipo de trabajo)\b/.test(t)) return 'entrenador';
  if (/\b(marco|marcaba|goles?|gol|jugo|jugaba|delantero|defensor|volante|arquero|portero|camiseta|debuto|anoto|convirtio|hat.?trick|triplete)\b/.test(t)) return 'jugador';
  return null;
}
/** Etapa del jugador en un club (de su historial de Wikidata). */
const stintOf = (person, club) => (person?.teams || []).find(x => club && (plain(x.name).includes(plain(club)) || plain(club).includes(plain(x.name).replace(/^(club atletico|club|fc|cf|ca)\s+/, ''))));
/** ¿El equipo es del propio jugador? (su selección o un club por el que pasó). */
const ownTeam = (person, team) => (person?.teams || []).some(x => plain(x.name).includes(plain(team)) || plain(team).includes(plain(x.name).replace(/^(fc|cf|club)\s+/, '')));
/** Rival nombrado en la frase («contra Qatar», «ante el Barcelona», «vs Perú»). */
function opponentIn(text, person, { strict = false } = {}) {
  const t = String(text || '');
  const after = /\b(?:contra|ante|frente a|vs\.?|versus|enfrent[oó] a|le marc[oó] a|le hizo \w+ goles a|remont[oó] (?:a|ante|contra)|le remont[oó] a|venci[oó] a|le gan[oó] a|gole[oó] a|elimin[oó] a)\s+(?:el\s+|la\s+|los\s+|al\s+)?([A-ZÁÉÍÓÚÑ][\wáéíóúñ']+(?:\s+(?:del?\s+)?[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+){0,2})/.exec(t);
  if (after) { const name = CLUBS[after[1]] || CLUBS[after[1].split(' ')[0]] || after[1]; if (!ownTeam(person, name)) return name; }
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
  // Protagonista: quien aparece en las frases del hecho (goles, remontada, récord); si no, el más nombrado.
  const factText = sentencesOf(all).filter(x => GOALS.test(x.text) || /remont|r[eé]cord|racha|hat.?trick|triplete|hist[oó]ric/i.test(x.text)).map(x => x.text).join(' ');
  const inFact = p => { const w = plain(p.name.split(' ').at(-1)); return w.length > 2 && new RegExp('\\b' + w + '\\b').test(plain(factText)); };
  const who = persons.map(p => ({ p, n: count(p) + (inFact(p) ? 10 : 0) })).sort((a, b) => b.n - a.n)[0]?.p || base || null;
  const goals = GOALS.exec(all)?.[0] || null;
  const minutes = /\b(\d{1,3})\s+minutos\b/i.exec(all)?.[1] || null;
  const about = who ? sentencesOf(all).filter(x => plain(x.text).includes(plain(who.name.split(' ').at(-1))) && !namesIn(x.text).some(n => !plain(who.name).includes(plain(n.split(' ').at(-1))))).map(x => x.text).join(' ') : all;
  let year = yearIn(title, who) || yearIn(about, who) || null;
  let opponent = opponentIn(all, who, { strict: true });   // en el guion, solo si lo dices («contra X», «ante X»)
  const events = eventsIn(all);
  let competition = /\bmundial|copa del mundo/i.test(all) ? 'Mundial' : /copa am[eé]rica/i.test(all) ? 'Copa América' : /eliminatoria/i.test(all) ? 'Eliminatorias' : /champions/i.test(all) ? 'Champions League' : /premier/i.test(all) ? 'Premier League' : null;
  let source = 'guion';
  // Clubes del guion: el del jugador (aunque Wikidata aún no tenga ese fichaje) y el rival.
  const scriptTeams = teamsIn(all);
  let scriptTeam = scriptTeams.find(t => ownTeam(who, t)) || null;
  if (!scriptTeam && who) {
    const near = sentencesOf(all).filter(x => plain(x.text).includes(plain(who.name.split(' ').at(-1))));
    // Fichaje que la enciclopedia aún no tiene: el club (no selección) que aparece junto a su nombre o en las frases del hecho.
    scriptTeam = [...near, ...sentencesOf(factText)].map(x => teamsIn(x.text).find(t => t !== opponent && !COUNTRIES.includes(t))).find(Boolean) || null;
  }
  if (!opponent && scriptTeam) opponent = scriptTeams.find(t => t !== scriptTeam && !ownTeam(who, t) && !COUNTRIES.includes(t)) || null;
  let score = /\b(\d)\s*[-–a]\s*(\d)\b/.exec(all)?.slice(1, 3).join('-') || null;
  // Hecho reciente (sin año en el guion o con un club que la enciclopedia no tiene): se busca en las noticias.
  const recent = who && (!year || year >= new Date().getFullYear() - 1 || (scriptTeam && !ownTeam(who, scriptTeam)));
  if (recent && (goals || minutes || /remont|r[eé]cord|racha/i.test(all)) && (!year || !opponent || !competition)) {
    try {
      const sources = require('./image-sources.cjs');
      const q = [who.name, scriptTeam, opponent, goals ? (/dos|2|doblete/i.test(goals) ? 'doblete' : 'hat-trick') : /remont/i.test(all) ? 'remontada' : ''].filter(Boolean).join(' ');
      const items = await sources.news(q, { fetcher });
      const sur = plain(who.name.split(' ').at(-1));
      const hit = items.find(n => plain(n.title).includes(sur) && (!scriptTeam || plain(n.title).includes(plain(scriptTeam.split(' ')[0])) || teamsIn(n.title).length));
      if (hit) {
        const teams = teamsIn(hit.title).filter(t => !ownTeam(who, t) && t !== scriptTeam);
        opponent ||= teams[0] || null;
        const d = new Date(hit.date);
        if (!year && !isNaN(d)) year = d.getFullYear();
        competition ||= /copa argentina/i.test(hit.title) ? 'Copa Argentina' : /libertadores/i.test(hit.title) ? 'Libertadores' : /sudamericana/i.test(hit.title) ? 'Sudamericana' : /liga profesional|torneo/i.test(hit.title) ? 'Liga Profesional' : null;
        score ||= /\b(\d)\s*[-–]\s*(\d)\b/.exec(hit.title)?.slice(1, 3).join('-') || null;
        source = 'noticias';
      }
    } catch {}
  }
  if (who && source !== 'noticias' && (goals || minutes || events.length) && (!year || !opponent)) {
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
  const team = scriptTeam || nat || (who && year ? clubAt(who, year) : null);
  return { who, name: who?.name || '', surname: who ? who.name.split(' ').at(-1) : '', goals, minutes, year, opponent, competition, events, team, source, score,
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
  let carryPerson = topic?.who || base;
  const persons = Object.values(people).filter(p => p.birth);
  for (const s of sentencesOf(part.text)) {
    const low = plain(s.text);
    // Personas de la frase: las reconocidas + cualquier apellido de las resueltas en Wikidata (orden de aparición).
    const found = [];
    for (const p of persons) {
      const words = [p.name, p.name.split(' ').at(-1), ...(p.aliases || [])].filter(w => w && w.length > 3);
      const at = Math.min(...words.map(w => { const m = new RegExp('\\b' + plain(w) + '\\b').exec(low); return m ? m.index : Infinity; }));
      if (at < Infinity) found.push({ p, at, name: s.text.slice(at).split(/[\s,.;]/)[0] });
    }
    for (const n of namesIn(s.text)) if (!found.some(f => plain(f.p?.name || f.name).includes(plain(n.split(' ').at(-1))))) found.push({ p: people[Layout.normalize(n)] || null, at: low.indexOf(plain(n)), name: n });
    found.sort((a, b) => a.at - b.at);
    // Solo personas pueden ser el protagonista de la foto (nunca un club o una selección).
    const lead = found[0] || null;
    const person = lead?.p || (lead ? null : carryPerson);
    const year = yearIn(s.text, person || carryPerson) || null;
    if (year) carryYear = year;
    if (lead?.p) carryPerson = lead.p;
    const ev = eventsIn(s.text);
    const stat = /\b\d+\s*(goles|t[ií]tulos|partidos|asistencias|copas|champions|balones)/i.test(s.text);
    const opinion = /\b(creo que|para m[ií]|en mi opini[oó]n|me parece|honestamente|sinceramente|vamos a ver|ahora vamos|suscr[ií]bete|comenta|dale like)\b/i.test(s.text);
    const importance = (lead?.p ? 3 : lead ? 2 : 0) + (year ? 2 : 0) + ev.length + (stat ? 1 : 0) - (opinion ? 3 : 0);
    if (importance <= 0 && !person) continue;
    const who = lead?.p?.name || lead?.name || person?.name || '';
    if (!who) continue;
    const subject = lead ? lead.p : person;
    // ¿Es el hecho de la sección? Mismo protagonista y sin otro año ni otra época.
    const sameYear = !year || !topic?.year || year === topic.year;
    const onTopic = Boolean(topic?.match && topic.who && subject === topic.who && sameYear && roleIn(s.text) !== 'entrenador');
    // Época de esta frase: club nombrado (o el de su historial en ese año) y si era jugador o entrenador.
    const named = teamsIn(s.text);
    const oppHere = opponentIn(s.text, subject, { strict: true });
    const ownNamed = named.find(t => ownTeam(subject, t)) || (!subject?.teams?.length ? named.find(t => t !== oppHere && !COUNTRIES.includes(t)) || named.find(t => t !== oppHere) : null) || null;
    const stint = stintOf(subject, ownNamed);
    const role = roleIn(s.text) || (stint ? 'jugador' : null);
    const club = onTopic ? topic.team : ownNamed || clubAt(subject, year || carryYear) || null;
    const era = { role, club, from: stint?.from || null, to: stint?.to ?? null, past: Boolean((stint?.to && stint.to < new Date().getFullYear() - 2) || (year && year < new Date().getFullYear() - 2)) };
    const opp = onTopic ? topic.opponent : oppHere;
    const y = onTopic ? topic.year || year : year;
    const query = onTopic
      ? [who, club, opp ? 'vs ' + (EN_COUNTRY[opp] || opp) : '', topic.goals && /tres|3|hat|triplete/i.test(topic.goals) ? 'hat-trick' : /remont/i.test(s.text + (topic.events || []).join(' ')) ? 'remontada' : '', topic.competition && !opp ? topic.competition : '', y || ''].filter(Boolean).join(' ')
      : [who, club && !who.includes(club) ? club : '', role === 'entrenador' ? 'entrenador' : '', opp ? 'vs ' + opp : '', ...ev.filter(e => e !== 'goal' && e !== 'coach'), y || (era.past && stint?.from ? String(stint.from) : '')].filter(Boolean).join(' ');
    const mentionChar = lead ? s.index + Math.max(0, lead.at) : s.index;
    const at = timeAt(mentionChar);
    const end = timeAt(s.index + s.text.length);
    const teamId = subject?.teams?.find(t => t.name === club)?.id || stint?.id || null;
    out.push({ at: Math.min(duration, at), sentenceEnd: Math.min(duration, Math.max(at + 1, end)), query, who, year: y || null, club, clubId: teamId, events: ev, importance, opinion,
      sentence: s.text.slice(0, 160), personId: subject?.id || null, places: placesIn(s.text), stat,
      opponent: opp || null, onTopic, era, aliases: subject?.aliases || [] });
  }
  return out;
}

// ── Tiempos exactos con la transcripción ─────────────────────────────────────
const tok = text => { const out = []; for (const m of String(text || '').matchAll(/[\p{L}\p{N}]+/gu)) out.push({ w: plain(m[0]), at: m.index }); return out; };
/**
 * Guion → segundos usando la transcripción (palabras con tiempo): se alinean las palabras del guion
 * con las dichas (lo improvisado no estorba, lo saltado no recibe tiempo) e interpola entre anclas.
 */
function timelineFromWords(text, words) {
  const a = tok(text), b = (words || []).map(w => ({ w: plain(w.text).replace(/[^a-z0-9ñ ]/g, ''), start: w.start, end: w.end })).filter(x => x.w);
  if (!a.length || b.length < 3) return null;
  // Alineación por programación dinámica (como «diff»), acotada para tomas largas.
  const n = Math.min(a.length, 1500), m = Math.min(b.length, 1500);
  const near = (x, y) => x === y || (x.length > 4 && y.length > 4 && (x.startsWith(y.slice(0, 4)) && Math.abs(x.length - y.length) <= 2));
  const D = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i][j] = near(a[i].w, b[j].w) ? D[i + 1][j + 1] + 1 : Math.max(D[i + 1][j], D[i][j + 1]);
  const anchors = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (near(a[i].w, b[j].w)) { anchors.push([a[i].at, b[j].start]); i++; j++; }
    else if (D[i + 1][j] >= D[i][j + 1]) i++; else j++;
  }
  if (anchors.length < 3) return null;
  return char => {
    if (char <= anchors[0][0]) return anchors[0][1];
    for (let k = 1; k < anchors.length; k++) if (char <= anchors[k][0]) {
      const [c0, t0] = anchors[k - 1], [c1, t1] = anchors[k];
      return t0 + (t1 - t0) * (char - c0) / Math.max(1, c1 - c0);
    }
    return anchors.at(-1)[1];
  };
}
/** Frases de lo que dijiste (con su tiempo) a partir de las palabras transcritas. */
function linesFromWords(words) {
  const out = [];
  let cur = null;
  for (const w of words || []) {
    if (cur && (w.start - cur.end > 0.7 || cur.n >= 18)) { out.push(cur); cur = null; }
    cur ||= { start: w.start, end: w.end, text: '', n: 0 };
    cur.text += (cur.text ? ' ' : '') + String(w.text).trim(); cur.end = w.end; cur.n++;
    if (/[.!?…]$/.test(String(w.text).trim())) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.map(({ n, ...x }) => x);
}

/**
 * Elige y ubica las fotos de una parte: ~6 s cada una, entra `lead` s antes de la
 * mención (3 s en los dibujos), al menos `min` por sección y siempre con aire entre fotos.
 */
function place(list, { duration, kept = null, length = 6, gap = 2.5, min = 3, busy = [], exact = false } = {}) {
  const chosen = [];
  const free = (a, b) => [...busy, ...chosen].every(x => b <= x.start - 0.3 || a >= x.end + gap);
  const byImportance = [...list].filter(m => !m.opinion).sort((a, b) => b.importance - a.importance || a.at - b.at);
  // Entra en la palabra que la nombra (con tiempos exactos, 0,3 s antes; estimados, 0,9 s) y dura lo que la idea:
  // hasta el final de su frase, entre 2,5 y 7 s (o lo que sueles dejar, si es más).
  const lead = exact ? 0.3 : 0.9, cap = Math.min(8, Math.max(7, length));
  const span = m => Math.max(2.5, Math.min(cap, (m.sentenceEnd ?? m.at + length) + 0.4 - Math.max(0, m.at - lead)));
  for (const m of byImportance) {
    let start = Math.max(0, m.at - lead);
    let end = Math.min(duration, start + span(m));
    if (end - start < 2.5) continue;
    if (kept) { // si empieza en un corte, pasa a donde sigue la voz
      const r = kept.find(k => start < k.end);
      if (r && start < r.start) { start = r.start; end = Math.min(duration, start + span(m)); }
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
    const start = Math.max(0, m.at - lead), end = Math.min(duration, start + Math.min(4, span(m)));
    if ([...busy, ...chosen].every(x => end <= x.start || start >= x.end)) chosen.push({ ...m, start, end });
  }
  return chosen.sort((a, b) => a.start - b.start);
}

module.exports = { timelineFromWords, linesFromWords, CLUBS, COUNTRIES, EN_COUNTRY, namesIn, roleIn, stintOf, topicOf, teamsIn, opponentIn, wikiText, COUNTRIES, entityImage, placeOf, placesIn, resolve, clubAt, yearIn, eventsIn, sentencesOf, timeline, moments, place, speechRanges, SPORT };
