'use strict';
/**
 * 🔎 Búsqueda inteligente de imágenes de una sección.
 *
 * Por cada parte grabada: entiende quién y cuándo (Wikidata + guion), ubica los
 * momentos en la voz, busca en varias fuentes, puntúa (persona, año, tamaño, sin
 * marca de agua, sin repetir), baja la mejor foto grande, la recorta si es muy
 * panorámica o muy alta (recorte por atención: cara/sujeto) y la pone en la pista con
 * su composición y un efecto que va variando. Los demás candidatos quedan para «🔄 Otra».
 */
const Layout = require('../renderer/direct-layout.js');
const intel = require('./direct-intel.cjs');
const auto = require('./direct-auto.cjs');
const sources = require('./image-sources.cjs');
const ctx = require('./image-context.cjs');
const cards = require('./image-cards.cjs');

const SOFT = ['aparecer', 'deslizar', 'brillo']; // suaves: la foto siempre entera (sin agrandarla)
const FANCY = ['foco', 'marcador', 'periodico', 'polaroid', 'cromo', 'var', 'sale', 'duotono', 'pelicula', 'tinta', 'mosaico', 'lapiz', 'pintura', 'destacado', 'impacto'];
const DRAWN = ['lapiz', 'pintura'];
const BAD_WORDS = /\b(logo|escudo|crest|badge|vector|clipart|icon|icono|png ?transparent|silhouette|cartoon|drawing|dibujo|fifa ?\d{2}|efootball|pes ?20\d\d|wallpaper ?hd ?4k ?free)\b/i;
const norm = s => Layout.normalize(String(s || '').replace(/[_\-./]+/g, ' ')).replace(/\s+/g, ' ');
const words = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9ñ]+/).filter(Boolean);

// ── Cuando no hay la foto exacta ────────────────────────────────────────────
const momentOf = item => ({ who: item.who, year: item.year, club: item.club, clubId: item.clubId, events: item.events || [], sentence: item.sentence || '', places: item.places || [], personId: item.personId, rival: item.rival });

/** Rival nombrado en la frase (otro jugador o club distinto del protagonista). */
function rivalIn(m) {
  const own = [m.who, m.club].filter(Boolean).map(x => Layout.normalize(x));
  return intel.entities(m.sentence || '').map(e => e.name).find(n => !own.some(o => o.includes(Layout.normalize(n)) || Layout.normalize(n).includes(o.split(' ').at(-1)))) || null;
}

/** Foto ya conseguida del jugador (para cabezón, anime o cabeza que habla) o su retrato de Wikimedia. */
async function personPhoto(deps, m, people) {
  const { root, directStore, id } = deps;
  const project = directStore.read(root, id);
  const sur = Layout.normalize(m.who || '').split(' ').at(-1);
  const own = project.images.filter(i => i.source?.provider !== 'tarjeta' && sur && Layout.normalize([i.name, i.source?.query].join(' ')).includes(sur)).at(-1);
  if (own) return own;
  const person = Object.values(people || {}).find(p => p.name === m.who) || (m.personId ? { id: m.personId } : null);
  if (!person?.id) return null;
  const file = await ctx.entityImage(root, person.id, ['P18'], { fetcher: deps.fetcher, width: 1400 });
  if (!file) return null;
  const saved = await directStore.saveImage(root, id, require('node:fs').readFileSync(file), { name: (m.who + ' · retrato').slice(0, 120),
    source: { provider: 'commons', title: m.who, pageUrl: 'https://www.wikidata.org/wiki/' + person.id, url: '', license: 'Sin verificar', attribution: '', query: m.who } });
  return saved.image;
}

/** ¿Hay con qué hacer cabezón/anime? (foto del jugador ya bajada o retrato en Wikidata), sin descargar nada. */
function canPerson(deps, m, people) {
  const sur = Layout.normalize(m.who || '').split(' ').at(-1);
  if (!sur) return false;
  const project = deps.directStore.read(deps.root, deps.id);
  if (project.images.some(i => i.source?.provider !== 'tarjeta' && Layout.normalize([i.name, i.source?.query].join(' ')).includes(sur))) return true;
  return !!Object.values(people || {}).find(p => p.name === m.who)?.image;
}

/** Datos y archivos (escudo, bandera, retrato, lugar) para una tarjeta. */
async function cardData(deps, kind, m, people) {
  const { root, fetcher } = deps;
  const person = Object.values(people || {}).find(p => p.name === m.who) || null;
  const d = { ...m, birth: person?.birth, height: person?.height, teams: person?.teams || [], rival: m.rival || rivalIn(m) };
  const need = k => ({ crest: ['carta', 'trayectoria', 'camiseta', 'marcador', 'versus'], portrait: ['carta', 'cita', 'versus'], flag: ['carta'], place: ['mapa', 'fecha'] })[k].includes(kind);
  const clubId = m.clubId || person?.teams?.find(t => t.name === m.club)?.id;
  if (need('crest') && clubId) d.crestFile = await ctx.entityImage(root, clubId, ['P154'], { fetcher }).catch(() => null);
  if (need('portrait') && person?.image) d.portraitFile = await ctx.entityImage(root, person.id, ['P18'], { fetcher, width: 900 }).catch(() => null);
  if (need('flag') && person?.country) d.flagFile = await ctx.entityImage(root, person.country, ['P41'], { fetcher, width: 300 }).catch(() => null);
  if (need('place') && m.places?.length) d.place = await ctx.placeOf(root, m.places[0], { fetcher }).catch(() => null);
  if (kind === 'versus' && d.rival) {
    const r = await ctx.resolve(root, d.rival, { fetcher }).catch(() => null);
    if (r) d.rivalFile = await ctx.entityImage(root, r.id, r.logo ? ['P154'] : ['P18', 'P154'], { fetcher, width: 600 }).catch(() => null);
  }
  return d;
}

/**
 * Pone la alternativa `kind` de un momento: tarjeta dibujada o el jugador con efecto divertido.
 * Devuelve { image, effect, emotion? } o null si no se puede (p. ej. no hay foto del jugador).
 */
async function makeAlternative(deps, kind, m, people) {
  const { root, directStore, id } = deps;
  if (kind.startsWith('foto:')) {
    const image = await personPhoto(deps, m, people).catch(() => null);
    if (!image) return null;
    const effect = kind.slice(5);
    return { image, effect, ...(effect === 'anime' ? { emotion: cards.emotionOf(m.sentence) || 'sorpresa' } : {}) };
  }
  const data = await cardData(deps, kind, m, people);
  if (kind === 'mapa' && !data.place) return null;
  if (kind === 'versus' && !data.rival) return null;
  if (kind === 'comparativa' && cards.numbersIn(m.sentence).length < 2) return null;
  if (kind === 'marcador' && !cards.scoreIn(m.sentence)) return null;
  const buffer = await cards.render(kind, data);
  const saved = await directStore.saveImage(root, id, buffer, { name: (cards.LABELS[kind] || kind).replace(/^\S+\s/, '') + ' · ' + (m.who || '').slice(0, 80),
    source: { provider: 'tarjeta', kind, title: cards.LABELS[kind] || kind, license: 'Diseño propio', attribution: '', query: m.who || '' } });
  const effect = { vitrina: 'confeti', versus: 'rayos', marcador: 'impacto', misterio: 'in' }[kind] || cards.overlayOf(m.sentence) || (kind === 'datos' && /r[eé]cord|hist[oó]ric/i.test(m.sentence) ? 'fuego' : Math.random() < 0.5 ? 'in' : 'out');
  return { image: saved.image, effect };
}

/** Prueba las alternativas desde `from` hasta que una funcione. */
async function firstAlternative(deps, list, from, m, people) {
  for (let k = 0; k < list.length; k++) {
    const i = (from + k) % list.length;
    const got = await makeAlternative(deps, list[i], m, people).catch(() => null);
    if (got) return { ...got, index: i };
  }
  return null;
}

/** Efecto que va variando: no repite los dos anteriores, uno llamativo cada ~3 fotos, nunca dos dibujos seguidos. */
function nextEffect(before, rnd = Math.random) {
  const recent = before.slice(-2), last = before.at(-1);
  const gapFancy = before.length - before.map(e => FANCY.includes(e)).lastIndexOf(true) - 1;
  const wantFancy = before.length ? gapFancy >= 2 : rnd() < 0.34;
  let pool = (wantFancy ? FANCY : SOFT).filter(e => !recent.includes(e) && !(DRAWN.includes(last) && DRAWN.includes(e)));
  if (!pool.length) pool = SOFT.filter(e => e !== last);
  return pool[Math.floor(rnd() * pool.length)];
}

/** Puntuación de un candidato para un momento (persona, año, club, evento, tamaño, forma). */
function score(c, m, people = []) {
  const text = words([c.title, c.url, c.page].join(' ')).join(' ');
  const has = w => w && text.includes(words(w).join(' '));
  let s = 0;
  const big = Math.max(c.width || 0, c.height || 0);
  if (big) s += big >= 1600 ? 2 : big >= 1200 ? 1 : big < 800 ? -4 : -1;
  const who = words(m.who);
  const surname = who.at(-1);
  const aliases = (people.find(p => p.name === m.who)?.aliases || []).map(a => words(a).at(-1));
  if (surname && (text.includes(surname) || aliases.some(a => a && text.includes(a)))) s += 3;
  else if (text.length > 12) s -= 2;
  if (m.year) {
    const years = [...text.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(x => Number(x[1]));
    if (years.includes(m.year)) s += 2;
    else if (years.some(y => Math.abs(y - m.year) <= 1)) s += 1;
    else if (years.length) s -= 2;
  }
  if (m.club && has(m.club.split(' ').slice(-1)[0])) s += 1;
  for (const ev of m.events || []) if (has(ev)) s += 1;
  if (BAD_WORDS.test([c.title, c.url].join(' '))) s -= 4;
  const r = c.width && c.height ? c.width / c.height : 1.5;
  if (r > 3 || r < 0.33) s -= 2;
  if (c.engine === 'commons' && m.year && !text.includes(String(m.year))) s -= 1; // Commons acierta persona, no siempre la época
  const where = [c.page, c.url].join(' ');
  if (PRESS.test(where)) s += 2;
  else if (SOCIAL.test(where)) s -= 2;
  if (/\b(video|reels?|shorts|en vivo|live|reaccion|reaccionando|podcast)\b/i.test(c.title || '')) s -= 2;
  return s + (c.agree || 0);
}

// Apellidos que también son ciudades, clubes o muy comunes: con ellos solos no basta.
const AMBIGUOUS = new Set(['valencia', 'sevilla', 'granada', 'paris', 'milan', 'roma', 'santos', 'junior', 'silva', 'rodriguez', 'gonzalez', 'martinez', 'fernandez', 'lopez', 'garcia',
  'perez', 'sanchez', 'gomez', 'diaz', 'torres', 'ramos', 'castro', 'reyes', 'cruz', 'herrera', 'mendez', 'vargas', 'romero', 'alvarez', 'ruiz', 'hernandez', 'jimenez', 'moreno',
  'munoz', 'alonso', 'costa', 'pereira', 'souza', 'oliveira', 'quintero', 'ramirez', 'flores', 'rojas', 'navarro', 'molina', 'ortiz', 'leon', 'campos', 'cabrera', 'medina']);
const EN_TEAM = { qatar: ['qatar', 'catar'], catar: ['qatar', 'catar'], alemania: ['germany', 'alemania'], brasil: ['brazil', 'brasil'], 'paises bajos': ['netherlands', 'holanda', 'dutch'],
  holanda: ['netherlands', 'holanda', 'dutch'], inglaterra: ['england', 'inglaterra'], francia: ['france', 'francia'], espana: ['spain', 'espana'], italia: ['italy', 'italia'],
  japon: ['japan', 'japon'], 'estados unidos': ['usa', 'united states', 'estados unidos'], peru: ['peru'], mexico: ['mexico'], belgica: ['belgium', 'belgica'], suiza: ['switzerland', 'suiza'] };
const variants = name => {
  const k = words(name).join(' ');
  if (EN_TEAM[k]) return EN_TEAM[k];
  const core = words(name).filter(w => !['club', 'atletico', 'fc', 'cf', 'ca', 'de', 'la', 'sc', 'united', 'juniors', 'plate', 'sarsfield', 'uanl'].includes(w));
  return [...new Set([k, core[0], core.join(' ')].filter(x => x && x.length > 2))];
};
// Fuentes: prensa y archivos históricos suben; miniaturas de redes (con caras de otros y titulares encima) bajan.
const PRESS = /(espn|tycsports|ole\.com|clarin|lanacion|infobae|marca\.com|as\.com|mundodeportivo|elgrafico|bolavip|goal\.com|transfermarkt|wikipedia|wikimedia|historiadeboca|tntsports|dsports|eluniverso|elcomercio|primicias|expreso|depor|ovacion|futbolred|sport\.es|elpais|reuters|apnews|afp|efe|fifa\.com|conmebol|copaargentina|ligaprofesional|bocajuniors|cariverplate|racingclub)/i;
const SOCIAL = /(tiktok|instagram|cdninstagram|fbcdn|facebook|ytimg|youtube|threads\.net|twimg|x\.com|kwai|snapchat|reel)/i;
const COACH = /\b(entrenador|tecnico|\bdt\b|coach|manager|seleccionador|head coach|conferencia de prensa)\b/;

/**
 * ¿La foto es de lo que hablas? Obligatorio: su texto (título, página o enlace) nombra
 * al protagonista; con apellidos ambiguos («Valencia») además el nombre, un alias o su equipo/rival.
 * Devuelve { ok, confidence: 'alta'|'media', why }.
 */
function relevance(c, m, people = []) {
  const text = words([c.title, c.url, c.page].join(' ')).join(' ');
  const has = w => { const k = words(w).join(' '); return k.length > 2 && (' ' + text + ' ').includes(' ' + k + ' '); };
  // Foto del partido: no hace falta el jugador, pero sí los dos equipos (o el equipo y el torneo).
  if (m.kind === 'partido') {
    const a = m.team && variants(m.team).some(has), b = m.opponent && variants(m.opponent).some(has), comp = m.competition && words(m.competition).some(w => w.length > 4 && text.includes(w));
    if (!a || !(b || comp)) return { ok: false, confidence: null, why: 'no es de ese partido' };
    const yearHit = m.year && text.includes(String(m.year));
    return { ok: true, confidence: b && (yearHit || comp) ? 'alta' : 'media', why: 'del partido ' + m.team + (b ? ' vs ' + m.opponent : '') + (yearHit ? ' ' + m.year : '') };
  }
  const tokens = words(m.who);
  const surname = tokens.at(-1), first = tokens.length > 1 ? tokens[0] : null;
  const person = people.find(p => p.name === m.who);
  const aliases = [...(m.aliases || []), ...(person?.aliases || [])].map(a => words(a)).filter(a => a.length).map(a => a.join(' '));
  const team = m.team || m.club;
  const opp = m.opponent;
  const teamHit = team && variants(team).some(has), oppHit = opp && variants(opp).some(has);
  const yearHit = m.year && text.includes(String(m.year));
  const eventHit = /hat ?trick|triplete|tres goles|three goals|doblete|brace|poker/.test(text);
  const nameHit = surname && has(surname) && (!AMBIGUOUS.has(surname) || (first && has(first)) || aliases.some(has) || teamHit || oppHit);
  if (!nameHit && !aliases.some(a => a.split(' ').length > 1 && has(a))) return { ok: false, confidence: null, why: 'no nombra a ' + (m.who || 'el protagonista') };
  const why = ['nombra a ' + (surname ? surname[0].toUpperCase() + surname.slice(1) : m.who)];
  if (oppHit) why.push('al rival (' + opp + ')');
  if (yearHit) why.push('el año ' + m.year);
  if (eventHit) why.push('el hat-trick');
  // Época: si hablas de cuando jugaba (hace años), fuera las de entrenador y las de años que no encajan.
  const era = m.era || {};
  const years = [...text.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(x => Number(x[1]));
  const lo = era.from ? era.from - 1 : m.year ? m.year - 2 : null, hi = era.to ? era.to + 1 : m.year ? m.year + 2 : null;
  const inEra = lo != null && years.some(y => y >= lo && y <= (hi ?? 9999));
  if (era.role === 'jugador' && era.past) {
    if (COACH.test(text)) return { ok: false, confidence: null, why: 'es de su época de entrenador' };
    if (years.length && lo != null && !inEra) return { ok: false, confidence: null, why: 'es de otra época (' + years[0] + ')' };
    // De hace años y sin su club ni su época en el texto: puede ser otra persona o él de mayor; fuera.
    if (!teamHit && !inEra && !oppHit && !eventHit) return { ok: false, confidence: null, why: 'no dice su club ni su época' };
  }
  if (era.role === 'entrenador' && COACH.test(text)) why.push('como entrenador');
  if (teamHit && !oppHit) why.push('con ' + team);
  if (inEra && !yearHit) why.push('de su época');
  // Foto del partido del que hablas: tiene que coincidir rival, año o el hecho; si no, queda «a revisar».
  const strong = m.onTopic ? Boolean(oppHit || yearHit || eventHit)
    : era.past ? Boolean(teamHit || inEra)
    : Boolean(yearHit || teamHit || !m.year);
  return { ok: true, confidence: strong ? 'alta' : 'media', why: why.join(', ') };
}

/** Huella perceptual (dHash 64 bits) para no repetir la misma foto aunque cambie de tamaño. */
async function dhash(buffer) {
  const sharp = require('sharp');
  const px = await sharp(buffer).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
  return BigInt('0b' + bits).toString(16).padStart(16, '0');
}
const distance = (a, b) => { if (!a || !b) return 64; let x = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

/** Baja un candidato y comprueba que es una foto real y grande. */
async function download(c, { fetcher, min = 1600 } = {}) {
  const sharp = require('sharp');
  const res = await fetcher(c.url, { headers: { Referer: c.page || new URL(c.url).origin + '/', Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } });
  if (!res.ok) throw Error('HTTP ' + res.status);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 15000) throw Error('Muy pequeña');
  const meta = await sharp(buffer, { limitInputPixels: 120e6 }).metadata();
  if (!meta.width || !meta.height) throw Error('No es una imagen');
  const big = Math.max(meta.width, meta.height);
  if (big < Math.min(min, 1000)) throw Error('Pequeña (' + meta.width + '×' + meta.height + ')');
  return { buffer, width: meta.width, height: meta.height, big, hash: await dhash(buffer) };
}

/**
 * Recorte inteligente: solo si la foto es muy panorámica (> 2:1) o muy alta (< 1:2).
 * Usa la estrategia «attention» de sharp (zonas con piel, contraste y color: la cara/jugador).
 */
async function smartCrop(buffer, width, height) {
  const r = width / height;
  const target = r > 2 ? 16 / 9 : r < 0.5 ? 9 / 16 : null;
  if (!target) return null;
  const sharp = require('sharp');
  const W = target > 1 ? 800 : Math.round(800 * target), H = target > 1 ? Math.round(800 / target) : 800;
  const { info } = await sharp(buffer).resize(W, H, { fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
  const scale = Math.max(W / width, H / height);
  const x = Math.abs(info.cropOffsetLeft || 0) / (width * scale), y = Math.abs(info.cropOffsetTop || 0) / (height * scale);
  return Layout.cropOf({ x, y, w: W / (width * scale), h: H / (height * scale) });
}

/** Une los resultados de varias búsquedas, premia las fotos que salen en varios buscadores. */
function merge(lists) {
  const byKey = new Map();
  for (const list of lists) for (const c of list) {
    const key = (c.url.split('?')[0].split('/').pop() || c.url).toLowerCase();
    const prev = byKey.get(key);
    if (prev) { prev.agree = Math.min(2, (prev.agree || 0) + 1); if ((c.width || 0) > (prev.width || 0)) Object.assign(prev, { url: c.url, width: c.width, height: c.height }); }
    else byKey.set(key, { ...c });
  }
  return [...byKey.values()];
}

/**
 * Busca, baja y ubica las fotos de toda una sección (todas sus partes grabadas).
 * deps: { root, directStore, media, fetcher, searchFn, send, signal }
 */
async function fillSection(deps, { id, groupKey, sectionId }) {
  const { root, directStore, media } = deps;
  const fetcher = deps.fetcher || sources.browserFetch();
  const searchFn = deps.searchFn || ((q, o) => sources.search(q, { fetcher, ...o }));
  const send = deps.send || (() => {});
  let project = directStore.read(root, id);
  const target = project.sections.find(s => s.id === sectionId);
  const key = groupKey || target?.group || sectionId;
  const parts = project.sections.filter(s => s.take && !s.approved && !s.steps?.imagenes && (sectionId?s.id===sectionId:(s.id===key||s.group===key)));
  if (!parts.length) throw Error('Graba esta sección antes de buscar imágenes');
  // Personas de todo el guion de la sección (+ título del proyecto) en Wikidata.
  const names = new Map();
  const allText = [project.title, ...parts.map(p => p.title + '. ' + p.text)].join('. ');
  for (const n of ctx.namesIn(allText)) names.set(Layout.normalize(n), n);   // nombres completos primero («Miguel Alberto Nicolau»)
  for (const e of intel.entities(allText)) if (['jugador', 'entrenador', 'nombre'].includes(e.type) && ![...names.keys()].some(k => k.includes(Layout.normalize(e.name)))) names.set(Layout.normalize(e.name), e.name);
  const people = {};
  for (const [k, name] of [...names].slice(0, 12)) { const r = await ctx.resolve(root, name, { fetcher }); if (r) people[k] = r; }
  const base = Object.values(people).find(p => p.birth && (project.title || '').toLowerCase().includes(p.name.split(' ').at(-1).toLowerCase())) || Object.values(people).find(p => p.birth) || null;
  // Tema de toda la sección: protagonista y partido (rival, año, torneo), del guion o de su Wikipedia.
  const topic = await ctx.topicOf(root, { title: parts.map(p => p.title).filter(Boolean).join('. '), text: parts.map(p => p.text).join(' '), people, base, fetcher }).catch(() => null);
  if (topic?.who) send({ stage: 'Tema: ' + [topic.name, topic.opponent && 'vs ' + topic.opponent, topic.year].filter(Boolean).join(' · '), percent: 2 });
  const known = new Set(project.images.map(i => i.source?.hash).filter(Boolean));
  const usedUrls = new Set(project.images.map(i => i.source?.url).filter(Boolean));
  const notes = [], placed = [], planned = [];
  let effects = [], timing = 'guion', aiUsed = null;
  const info = m => ({ start: m.start, end: m.end, query: m.query, sentence: m.sentence, who: m.who, year: m.year, club: m.club, clubId: m.clubId, events: m.events, places: m.places, personId: m.personId,
    opponent: m.opponent, team: m.team, onTopic: m.onTopic, era: m.era, aliases: m.aliases });
  const addToPart = (partId, imageId) => {
    const pr = directStore.read(root, id);
    const sec = pr.sections.find(x => x.id === partId);
    if (!sec.imageIds.includes(imageId)) { sec.imageIds.push(imageId); directStore.write(root, pr); }
  };
  for (const [pi, part] of parts.entries()) {
    send({ stage: 'Buscando fotos · ' + (part.title || 'parte ' + (pi + 1)), percent: Math.round(100 * pi / parts.length) });
    // Pausas de la toma (para repartir el guion solo sobre lo hablado).
    let pauses = [];
    try {
      const file = directStore.resolveFile(root, id, part.take.master || part.take.original);
      const levels = await media.levels(file, { seconds: part.take.duration + 1, perSecond: 100 });
      pauses = auto.voiceCuts(levels, 100, part.take.duration, { mode: 'normal' });
    } catch {}
    const duration = part.take.duration;
    // 1) Escuchar: transcripción de la toma (Whisper en tu PC) → tiempos exactos de cada palabra.
    let words = part.transcript?.takeId === part.take.id ? part.transcript.words : null;
    if (!words?.length && deps.transcribe) {
      send({ stage: 'Escuchando lo que dijiste · ' + (part.title || 'parte ' + (pi + 1)), percent: Math.round(100 * pi / parts.length) });
      words = await deps.transcribe(part).catch(error => { notes.push('Sin transcripción: ' + error.message); return null; });
    }
    const exact = words?.length ? ctx.timelineFromWords(part.text, words) : null;
    const timeAt = exact || ctx.timeline(part.text, duration, { prompter: part.take.prompter, pauses });
    if (exact) timing = 'transcripción';
    const manual = (part.layouts || []).filter(l => l.imageId && Layout.usesImage(l.layout) && !l.autoId);
    const kept = Layout.kept(part.cuts, duration);
    const camera = require('./direct-visual-plan.cjs').cameraRanges(part);
    const busy = [...manual.map(l => ({ start: l.start, end: l.end })), ...camera];
    // 2) Entender: plan del director con IA (si hay); si no, las reglas.
    let plan = null;
    if (deps.ai?.available()) {
      send({ stage: 'La IA está leyendo la sección · ' + (part.title || 'parte ' + (pi + 1)), percent: Math.round(100 * pi / parts.length) });
      const lines = words?.length ? ctx.linesFromWords(words) : ctx.sentencesOf(part.text).map(x => ({ start: timeAt(x.index), end: timeAt(x.index + x.text.length), text: x.text }));
      const group = project.sections.find(x => x.part?.group === part.part?.group && !(x.part?.index > 0));
      const facts = topic?.who ? [topic.name, topic.team && 'equipo ' + topic.team, topic.opponent && 'rival ' + topic.opponent, topic.competition, topic.year, topic.score && 'resultado ' + topic.score].filter(Boolean).join(', ') : '';
      plan = await deps.ai.plan({ project, section: { ...part, groupTitle: group?.title }, lines, rhythm: deps.brain?.rhythm(project.settings?.editorialProfile==='auto'||!project.settings?.editorialProfile?require('../renderer/direct-profiles.js').detect(project.title):project.settings.editorialProfile) || 5, examples: deps.brain?.examplesFor(part.text) || [], prefs: deps.brain?.prefs(project.settings?.editorialProfile==='auto'||!project.settings?.editorialProfile?require('../renderer/direct-profiles.js').detect(project.title):project.settings.editorialProfile) || '', facts }).catch(error => { notes.push(error.message); return null; });
      if (plan) { aiUsed = plan.provider; for(const m of plan.moments.filter(x=>x.kind==='camara')) if(m.end>m.start)busy.push({start:m.start,end:m.end}); }
    }
    const rules = ctx.moments(part, { people, base: topic?.who || base, timeAt, duration, topic }).map(m => ({ ...m, team: m.onTopic ? topic.team : null }));
    const length = part.intro ? 2.6 : Math.max(4,Math.min(7,deps.brain?.photoLength() || 5));
    // Fotos del partido (sin persona): una o dos por sección cuando se habla de un partido concreto.
    if (topic?.match && topic.team && topic.opponent) {
      const mid = rules.filter(r => r.onTopic).map(r => r.at);
      for (const at of [mid[1] ?? duration * 0.45, mid[3] ?? duration * 0.8].slice(0, pi === 0 ? 2 : 1)) rules.push({ at, sentenceEnd: at + 4, kind: 'partido', who: '', team: topic.team, opponent: topic.opponent, competition: topic.competition, year: topic.year,
        query: [topic.team, 'vs', topic.opponent, topic.competition || '', topic.year || ''].filter(Boolean).join(' '), importance: 4, events: [], sentence: 'Partido ' + topic.team + ' vs ' + topic.opponent, onTopic: true, aliases: [], places: [] });
    }
    const fromPlan = plan ? await planMoments(plan.moments.filter(x => ['foto', 'tarjeta', 'partido'].includes(x.kind)), { root, fetcher, people, rules, busy, duration, length }) : null;
    const suggested=fromPlan?.length?fromPlan:ctx.place(rules,{duration,kept,busy,length,exact:Boolean(exact)||(part.take.prompter?.length>=3)});
    const pack=require('./direct-image-pack.cjs'),fresh=directStore.read(root,id);if(pack.freezePlan(fresh,part.id))directStore.write(root,fresh);
    const spec=pack.requirements(fresh).find(x=>x.sectionId===part.id);
    const chosen=spec.slots.filter(s=>s.kind==='image'&&!spec.assigned.has(s.order)).flatMap(s=>{
      const start=s.sourceStart,end=s.sourceEnd,mid=(start+end)/2;
      const candidate=suggested.filter(m=>m.start<end&&m.end>start).sort((a,b)=>Math.min(b.end,end)-Math.max(b.start,start)-(Math.min(a.end,end)-Math.max(a.start,start)))[0]||rules.filter(m=>m.at>=start&&m.at<end).sort((a,b)=>Math.abs(a.at-mid)-Math.abs(b.at-mid))[0];
      // No unrelated default player for a slot with no identifiable context.
      const query=s.query||candidate?.query;if(!query)return [];
      return [{...(candidate||{}),kind:candidate?.kind==='partido'?'partido':'foto',query,who:candidate?.who||'',sentence:s.text||candidate?.sentence||query,start,end,slotOrder:s.order,events:candidate?.events||[],aliases:candidate?.aliases||[],places:candidate?.places||[],onTopic:Boolean(candidate?.onTopic)}];
    });
    if (plan) planned.push({ part: part.id, moments: plan.moments });
    if (!chosen.length) notes.push('Sin momentos con foto en «' + (part.title || '') + '»');
    const autoList = [];
    const layouts = pack.mergeLayouts(fresh,fresh.sections.find(s=>s.id===part.id)).filter(l=>l.imageId||l.source==='manual'); // lo de una búsqueda anterior se reemplaza
    effects = layouts.filter(l => l.imageId).map(l => l.effect);
    for (const m of chosen) {
      const queries = m.kind === 'partido' ? [m.query, [m.team, m.opponent, m.year].filter(Boolean).join(' '), [m.team, m.opponent].join(' ')].filter((q, i, a) => q && a.indexOf(q) === i) : (m.onTopic
        ? [m.query, [m.who, m.opponent, m.year].filter(Boolean).join(' '), [m.who, m.team, topic?.goals ? 'goles' : '', m.year].filter(Boolean).join(' '), [m.who, m.team, m.year].filter(Boolean).join(' ')]
        : [m.query, [m.who, m.club].filter(Boolean).join(' '), [m.who, m.club, m.era?.past && m.era.from ? m.era.from : m.year].filter(Boolean).join(' '), m.era?.role === 'entrenador' ? m.who + ' entrenador' : m.who]).filter((q, i, a) => q && a.indexOf(q) === i);
      const localLibrary=require('./direct-library.cjs'),V=require('./direct-visual-plan.cjs');
      const local=localLibrary.list(root).filter(x=>x.approved&&V.matchesTag(x.tags,m.query)&&!usedUrls.has('biblioteca:'+x.id)).slice(0,2)
        .map(x=>({url:'biblioteca:'+x.id,file:localLibrary.resolve(root,x.id),title:x.name,engine:'biblioteca',ok:true,confidence:'alta',why:'foto aprobada, contexto exacto',score:100}));
      const banked = [...local,...(deps.brain?.bankFind({who:m.who,club:m.club||m.team,year:m.year,role:m.era?.role,from:m.era?.from,to:m.era?.to})||[])
        .filter(x=>!usedUrls.has('banco:'+x.hash)).slice(0,2)
        .map(x=>({url:'banco:'+x.hash,file:x.path,title:x.title||x.whoName,page:x.url,engine:'banco',ok:true,confidence:'alta',why:'de tu banco de fotos aprobadas',score:99}))];
      const lists = [];
      for (const q of m.kind === 'tarjeta' || banked.some(x=>require('node:fs').existsSync(x.file)) ? [] : queries) {
        const r = await searchFn(q, { want: 24 });
        lists.push(r.results);
        for (const p of r.problems || []) if (p.captcha) notes.push('captcha:' + p.engine + ':' + p.url);
        if (lists.flat().filter(c => relevance(c, m, Object.values(people)).confidence === 'alta').length >= 6) break;
      }
      // Solo fotos que nombran al protagonista; primero las que además coinciden con el partido.
      const cands = merge(lists).filter(c => !usedUrls.has(c.url)).map(c => ({ ...c, ...relevance(c, m, Object.values(people)) })).filter(c => c.ok)
        .map(c => ({ ...c, score: score(c, m, Object.values(people)) + (c.confidence === 'alta' ? 4 : 0) })).sort((a, b) => b.score - a.score).slice(0, 14);
      // Banco: fotos que ya aprobaste de esa persona y época van primero.
      for (const c of cands) c.score += deps.brain?.sourceBonus(c.page || c.url) || 0;
      cands.sort((a, b) => b.score - a.score);
      // Ojo de la IA: mira las mejores miniaturas y elige la que encaja (o ninguna).
      if (!banked.length && deps.ai?.available() && cands.length > 1) {
        const top = cands.slice(0, 6);
        const thumbs = [];
        for (const c of top) thumbs.push(await thumbOf(c, fetcher).catch(() => null));
        const ok = top.filter((_, i) => thumbs[i]);
        if (ok.length > 1) {
          const verdict = await deps.ai.judge({ moment: m, thumbs: thumbs.filter(Boolean) }).catch(() => null);
          if (verdict && verdict.index >= 0) { const pickC = ok[verdict.index]; pickC.score += 50; pickC.why = (pickC.why ? pickC.why + ' · ' : '') + 'IA: ' + verdict.why; pickC.confidence = 'alta'; }
          else if (verdict && verdict.index === -1) ok.forEach(c => { c.score -= 6; c.confidence = 'media'; });
          cands.sort((a, b) => b.score - a.score);
        }
      }
      cands.unshift(...banked);
      let got = null, tried = 0;
      for (const c of cands) {
        if (tried >= 6) break;
        tried++;
        try {
          const d = c.file ? await localImage(c.file) : await download(c, { fetcher });
          if ([...known].some(h => distance(h, d.hash) <= 6)) continue;
          if (c.file) { got = { c, d }; break; }
          if (!got || (got.d.big < 1600 && d.big > got.d.big)) got = { c, d };
          if (d.big >= 1600) break;
        } catch {}
      }
      if(!got&&banked.length&&!lists.length&&m.kind!=='tarjeta'){
        for(const q of queries.slice(0,2)){const r=await searchFn(q,{want:24});for(const candidate of (r.results||[]).map(c=>({...c,...relevance(c,m,Object.values(people))})).filter(c=>c.ok&&!usedUrls.has(c.url)).slice(0,4)){try{const d=await download(candidate,{fetcher});if([...known].some(h=>distance(h,d.hash)<=6))continue;got={c:candidate,d};break;}catch{}}if(got)break;}
      }
      if(got){const check=await require('./direct-image-check.cjs').inspect(deps.ai,got.d.buffer,{query:m.query,text:m.sentence});if(check.status==='mismatch'){notes.push('Foto incompatible: '+m.query);got=null;}else got.visualCheck=check;}
      const autoId = 'ai' + Math.random().toString(36).slice(2, 10);
      if (!got && m.kind === 'partido') { notes.push('Sin foto del partido: ' + m.query); continue; }
      if (!got) {
        if(m.slotOrder){notes.push('Sin foto compatible para «'+m.query+'»');autoList.push({id:autoId,...info(m),candidates:cands.slice(0,10),imageId:null});continue;}
        // Sin foto buena: tarjeta propia o el jugador con gracia, en orden según la frase.
        const hasPerson = canPerson({ ...deps, id }, m, people);
        const list = cards.alternatives({ ...m, rival: rivalIn(m) }, { hasPerson });
        const alt = await firstAlternative({ ...deps, id, fetcher }, list, 0, m, people);
        if (!alt) { notes.push('Sin foto para «' + m.query + '»'); autoList.push({ id: autoId, ...info(m), candidates: cands.slice(0, 10), imageId: null }); continue; }
        const fam = Layout.familyOf(Layout.cropRatio(alt.image.width, alt.image.height, alt.image.crop));
        const prevLayout = layouts.filter(l => l.imageId).at(-1)?.layout;
        const layout = Layout.FAMILIES[fam].find(o => o !== prevLayout) || Layout.FAMILIES[fam][0];
        effects.push(alt.effect);
        layouts.push({ start: m.start, end: m.end, layout, side: Math.random() < 0.5 ? 'left' : 'right', corner: 'br', scale: 1, imageId: alt.image.id, effect: alt.effect, ...(alt.emotion ? { emotion: alt.emotion } : {}),
          intensity: 'normal', source: 'auto', reason: m.sentence.slice(0, 150), autoId });
        autoList.push({ id: autoId, ...info(m), imageId: alt.image.id, candidates: cands.slice(0, 10), alternatives: list, alt: alt.index });
        placed.push({ part: part.id, query: m.query, start: m.start, engine: 'alternativa', kind: list[alt.index] });
        addToPart(part.id, alt.image.id);
        continue;
      }
      known.add(got.d.hash); usedUrls.add(got.c.url);
      const saved = await directStore.saveImage(root, id, got.d.buffer, { name: m.slotOrder?spec.code+'_'+String(m.slotOrder).padStart(2,'0')+'.jpg':(m.who + (m.year ? ' ' + m.year : '')).slice(0, 120),
        source: { provider: got.c.engine, slotOrigin:'search',visualCheck:got.visualCheck,title: got.c.title, pageUrl: got.c.page, url: got.c.url, license: 'Sin verificar', attribution: '', query: m.query, year: m.year, hash: got.d.hash } });
      const image = saved.image;
      const crop = await smartCrop(got.d.buffer, image.width, image.height).catch(() => null);
      if (crop) directStore.setImageCrop(root, { id, imageId: image.id, crop });
      const fam = Layout.familyOf(Layout.cropRatio(image.width, image.height, crop));
      const options = Layout.FAMILIES[fam];
      const prevLayout = layouts.filter(l => l.imageId).at(-1)?.layout;
      const layout = options.find(o => o !== prevLayout) || options[0];
      // La frase manda a veces: fiesta → confeti, racha → fuego, polémica → rayos, emoción → anime.
      const mood = cards.overlayOf(m.sentence), feel = cards.emotionOf(m.sentence);
      const lastFx = effects.at(-1);
      let effect = nextEffect(effects), emotion = null;
      if (m.end-m.start<=3) effect = lastFx==='aparecer'?'deslizar':'aparecer';
      else if (m.end-m.start>=6) effect = lastFx==='in'?'pan':'in';
      effects.push(effect);
      layouts.push({ start: m.start, end: m.end, layout, side: Math.random() < 0.5 ? 'left' : 'right', corner: 'br', scale: 1, imageId: image.id, effect, ...(emotion ? { emotion } : {}), intensity: 'normal', source: 'auto', reason: m.sentence.slice(0, 150), autoId });
      autoList.push({ id: autoId, ...info(m), imageId: image.id, confidence: got.c.confidence, why: got.c.why, candidates: cands.filter(c => c.url !== got.c.url).slice(0, 14) });
      placed.push({ part: part.id, query: m.query, start: m.start, engine: got.c.engine, size: got.d.width + '×' + got.d.height });
      addToPart(part.id, image.id);
    }
    // 3) Ritmo: datos dichos en rótulo, redoble antes de revelaciones y zooms a tu cara en los huecos largos.
    const extra={layouts:[],reactions:[]}; // The shared plan owns all visual intervals; extras are edited separately.
    directStore.updateSection(root, { id, sectionId: part.id, patch: { layouts: [...layouts, ...extra.layouts].sort((a, b) => a.start - b.start),
      reactions: [...(directStore.read(root, id).sections.find(x => x.id === part.id).reactions || []).filter(r => !(r.source === 'auto' && /^(dato|tension|orquesta|meme)/.test(r.trigger || ''))), ...extra.reactions] } });
    const after=directStore.read(root,id),sec=after.sections.find(x=>x.id===part.id);directStore.updateSection(root,{id,sectionId:part.id,patch:{layouts:pack.mergeLayouts(after,sec)}});
    directStore.setAutoImages(root, { id, sectionId: part.id, list: [...(part.autoImages||[]).filter(x=>layouts.some(l=>l.autoId===x.id)),...autoList] });
  }
  send({ stage: 'Fotos listas', percent: 100 });
  return { project: directStore.read(root, id), placed, notes: [...new Set(notes)], people: Object.values(people).map(p => ({ name: p.name, birth: p.birth })),
    topic: topic ? { name: topic.name, opponent: topic.opponent, year: topic.year, competition: topic.competition, source: topic.source } : null, timing, ai: aiUsed, plan: planned };
}

/**
 * Orquestador de lo que no es foto: dato, emoji, pegatina, escudo, marcador y meme.
 * Cada cosa recompone la pantalla (tú a un lado, la tarjeta en el hueco: nunca sobre tu cara) y lleva su
 * sonido; redoble antes de las revelaciones; zooms a tu cara en los huecos largos. Reglas duras:
 * nada encima de otra foto, mismo tipo separado (emoji 8 s, meme 25 s), algo nuevo cada ~`every` s.
 */
async function orchestrate(deps, { id, part, words, timeAt, plan, layouts, duration, kept, every = 5, topic = null, first = false, camera = [] }) {
  const { root, directStore, fetcher, memes } = deps;
  const lines = words?.length ? ctx.linesFromWords(words) : ctx.sentencesOf(part.text).map(x => ({ start: timeAt(x.index), end: timeAt(x.index + x.text.length), text: x.text }));
  const wants = [];
  // 1) Lo que pide el plan de la IA.
  for (const m of plan.filter(x => ['dato', 'escudo', 'marcador', 'meme'].includes(x.kind))) wants.push({ at: m.start, kind: m.kind, text: m.text, team: m.club || m.opponent, why: m.why || 'plan de la IA', prio: 3 });
  // 2) Reglas sobre lo que dijiste.
  const seenTeams = new Set();
  for (const l of lines) {
    const nums = cards.numbersIn(l.text);
    if (nums.length) { const mins = /\ben (apenas |solo )?(\d+) minutos/i.exec(l.text); wants.push({ at: l.start + 0.5, kind: 'dato', number: nums[0].n, label: nums[0].label, extra: mins ? 'en ' + mins[2] + "'" : '', why: 'dijiste una cifra', prio: 2 }); }
    for (const team of ctx.teamsIn(l.text).filter(x => !ctx.COUNTRIES.includes(x) || /selecci[oó]n/i.test(l.text))) if (!seenTeams.has(team)) { seenTeams.add(team); wants.push({ at: l.start + 0.4, kind: 'escudo', team, why: 'nombraste a ' + team, prio: 1 }); }
    if (memes && (/\bjaja|rid[ií]cul|se cay[oó]|fall[oó]|verg[uü]enza|pap[eé]l[oó]n|no puede ser|nadie lo esperaba|imag[ií]nate|incre[ií]ble|lloraron|se burl/i.test(l.text) || cards.emotionOf(l.text) === 'sorpresa')) wants.push({ at: l.end, kind: 'meme', sentence: l.text, why: 'momento para meme', prio: 1 });
  }
  if (first && topic?.match && topic.opponent && topic.team) wants.push({ at: Math.max(0.5, (lines.find(l => /\d\s*[-–a]\s*\d|gan[oó]|remont|venci/i.test(l.text)) || lines[0] || { start: 1 }).start), kind: 'marcador', why: 'el partido de la sección', prio: 4 });
  const LEN = { dato: 3, emoji: 2.4, pegatina: 2.4, escudo: 2.8, marcador: 4.5, meme: 3.5 };
  const GAP = { dato: 8, emoji: 8, pegatina: 10, escudo: 6, marcador: 30, meme: 25 };
  const SOUND = { dato: 'dato', emoji: 'pop', pegatina: 'impacto', escudo: 'whoosh', marcador: 'impacto' };
  const outL = [], outR = [];
  const busy = () => [...layouts.filter(l => l.imageId), ...camera, ...outL];
  const fits = (a, b) => !busy().some(x => a < x.end - 0.15 && b > x.start + 0.15) && kept.some(r => a >= r.start - 0.05 && a < r.end);
  const spaced = (kind, a) => ![...outL, ...outR].some(x => (x.kind === kind && Math.abs(x.start - a) < GAP[kind]) || Math.abs(x.start - a) < 2.5);
  for (const w of wants.sort((a, b) => b.prio - a.prio || a.at - b.at)) {
    const len = LEN[w.kind];
    let at = null;
    for (const d of [0, 0.6, -0.6, 1.2, -1.2, 2, -2]) { const a = Math.max(0, w.at + d); if (a + len <= duration && fits(a, a + len) && spaced(w.kind, a)) { at = a; break; } }
    if (at == null) continue;
    try {
      if (w.kind === 'meme') {
        const meme = await memes.pick({ sentence: w.sentence || w.text || '', emotion: cards.emotionOf(w.sentence || w.text || '') });
        if (!meme) continue;
        const r = await directStore.importMemes(root, { id, files: [meme.path] }, deps.media);
        const origin = require('node:path').resolve(meme.path) + '|' + require('node:fs').statSync(meme.path).size;
        const pm = r.project.memes.find(x => x.origin === origin);
        if (!pm) continue;
        outR.push({ kind: 'meme', memeId: pm.id, start: at, length: Math.min(4, Math.max(1.5, pm.duration || 3)), sound: 'ninguno', source: 'auto', trigger: 'meme', why: meme.situationName });
        continue;
      }
      let buffer, layout = 'S1';
      if (w.kind === 'marcador') {
        const crest = async name => { const r = await ctx.resolve(root, name, { fetcher }).catch(() => null); return r ? ctx.entityImage(root, r.id, ['P154'], { fetcher }).catch(() => null) : null; };
        buffer = await cards.render('marcador', { who: topic.name, club: topic.team, rival: topic.opponent, year: topic.year, events: [topic.competition || ''], sentence: topic.score ? topic.score.replace('-', '-') : '',
          crestFile: await crest(topic.team), rivalFile: await crest(topic.opponent) });
        layout = 'H2';
      } else if (w.kind === 'escudo') {
        const r = await ctx.resolve(root, w.team, { fetcher }).catch(() => null);
        const crestFile = r ? await ctx.entityImage(root, r.id, ['P154'], { fetcher }).catch(() => null) : null;
        buffer = await cards.side('escudo', { name: w.team, crestFile });
      } else if (w.kind === 'dato') {
        const n = w.number ?? (/\d+/.exec(w.text || '') || [''])[0];
        const label = w.label || String(w.text || '').replace(/\d+/, '').trim();
        buffer = await cards.side('dato', { number: n, label, extra: w.extra });
      } else buffer = await cards.side(w.kind, { name: w.text, text: w.text });
      const saved = await directStore.saveImage(root, id, buffer, { name: ({ dato: 'Dato', emoji: 'Emoji', pegatina: 'Pegatina', escudo: 'Escudo', marcador: 'Marcador' })[w.kind] + ' · ' + String(w.text || w.team || w.number || topic?.opponent || '').slice(0, 40),
        source: { provider: 'tarjeta', kind: w.kind, license: 'Diseño propio · emojis Twemoji CC-BY 4.0', attribution: '' } });
      const pr = directStore.read(root, id), sec = pr.sections.find(x => x.id === part.id);
      if (!sec.imageIds.includes(saved.image.id)) { sec.imageIds.push(saved.image.id); directStore.write(root, pr); }
      outL.push({ kind: w.kind, start: at, end: at + len, layout, side: Math.random() < 0.5 ? 'left' : 'right', corner: 'br', scale: 1, imageId: saved.image.id, effect: w.kind === 'pegatina' || w.kind === 'marcador' ? 'impacto' : 'in',
        intensity: 'normal', mute: true, source: 'auto', rhythm: true, composed: true, reason: (w.why || w.kind) }); // tarjeta diseñada para su composición
      if (SOUND[w.kind]) outR.push({ kind: 'sonido', text: '', sound: SOUND[w.kind], start: at + 0.05, length: 1.2, source: 'auto', trigger: 'orquesta-' + w.kind });
    } catch {}
  }
  // Redoble antes de una revelación.
  for (const l of lines) if (/\b(y entonces|pero ojo|atenci[oó]n|lo incre[ií]ble|el r[eé]cord (era|lo ten[ií]a)|nadie (lo )?esperaba|adivin[ae]|y lo que pas[oó]|hasta que)\b/i.test(l.text) && !outR.some(r => r.trigger === 'tension' && Math.abs(r.start - l.start) < 6))
    outR.push({ kind: 'sonido', text: '', sound: 'redoble', start: Math.max(0, l.start - 0.2), length: 1.8, source: 'auto', trigger: 'tension' });
  // Huecos largos sin cambios: plano / zoom alternados.
  const all = [...layouts.filter(l => l.imageId || l.layout !== 'A'), ...camera, ...outL].sort((a, b) => a.start - b.start);
  let cursor = 0, k = 0;
  const gaps = [];
  for (const l of [...all, { start: duration, end: duration }]) { if (l.start - cursor > every + 1.5) gaps.push([cursor, l.start]); cursor = Math.max(cursor, l.end); }
  for (const [a, b] of gaps) for (let t0 = a + every; t0 < b - 1.5; t0 += every) {
    if (!kept.some(x => t0 >= x.start && t0 < x.end)) continue;
    outL.push({ start: t0, end: Math.min(b, t0 + every), layout: 'A', imageId: null, punch: k++ % 2 ? 1 : 1.25, zoom: true, source: 'auto', rhythm: true, effect: 'in', reason: 'Ritmo · zoom a la cara' });
  }
  return { layouts: outL.map(({ kind, ...l }) => l), reactions: outR.filter(r => r.start < duration - 0.5).map(({ why, ...r }) => r) };
}

/** Miniatura pequeña (para que la IA mire varias a la vez). */
async function thumbOf(c, fetcher) {
  const res = await fetcher(c.url, { headers: { Referer: c.page || new URL(c.url).origin + '/', Accept: 'image/*' } });
  if (!res.ok) throw Error('HTTP ' + res.status);
  return require('sharp')(Buffer.from(await res.arrayBuffer())).resize(384, 384, { fit: 'inside' }).jpeg({ quality: 70 }).toBuffer();
}
/** Foto del banco (archivo local) con el mismo formato que una descarga. */
async function localImage(file) {
  const buffer = require('node:fs').readFileSync(file);
  const meta = await require('sharp')(buffer).metadata();
  return { buffer, width: meta.width, height: meta.height, big: Math.max(meta.width, meta.height), hash: await dhash(buffer) };
}
/**
 * Momentos del plan de la IA → momentos de búsqueda: resuelve a la persona (Wikidata) para su época,
 * respeta tus fotos puestas a mano y evita que se pisen.
 */
async function planMoments(list, { root, fetcher, people, rules, busy, duration, length }) {
  const out = [];
  for (const p of list) {
    let start = Math.max(0, p.start), end = Math.min(duration, Math.max(p.end, start + Math.min(length, 1.5)));
    if (end - start > 8) end = start + 8;
    if ([...busy, ...out].some(x => start < x.end - 0.2 && end > x.start + 0.2)) continue;
    const key = Layout.normalize(p.who || '');
    let person = people[key] || Object.values(people).find(x => p.who && Layout.normalize(x.name).endsWith(key.split(' ').at(-1) || '#')) || null;
    if (!person && p.who && p.kind !== 'partido') { person = await ctx.resolve(root, p.who, { fetcher }).catch(() => null); if (person) people[Layout.normalize(person.name)] = person; }
    const years = [...String(p.years).matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(x => Number(x[1]));
    const stint = ctx.stintOf(person, p.club);
    const from = years[0] || stint?.from || null, to = years[1] || (years[0] ? years[0] : stint?.to ?? null);
    const year = years.length === 1 ? years[0] : null;
    const near = rules.find(r => Math.abs(r.at - (start + 1.2)) < 3);
    out.push({ at: start + 1.2, start, end, sentenceEnd: end, query: p.query || [p.who, p.club, p.opponent, year].filter(Boolean).join(' '), who: person?.name || p.who, year,
      club: p.club || null, team: p.club || null, opponent: p.opponent || null, events: p.event ? [p.event] : [], importance: 5, opinion: false, onTopic: Boolean(p.opponent || /partido|hat|gol|remont/i.test(p.event)),
      sentence: near?.sentence || p.why || p.query, personId: person?.id || null, places: [], aliases: person?.aliases || [], kind: p.kind, sound: p.sound, why: p.why,
      competition: null, ...(p.kind === 'partido' ? { kind: 'partido', who: '', team: p.club || null } : {}),
      era: { role: p.role || null, club: p.club || null, from, to, past: Boolean((to || from) && (to || from) < new Date().getFullYear() - 2) } });
  }
  return out;
}

/** Pone una foto ya bajada en el momento `autoId` (mismo tiempo): guarda, recorta si hace falta y cambia el bloque. */
async function useImage(deps, { id, sectionId, autoId, buffer, source, confidence = 'alta', why = 'elegida por ti' }) {
  const { root, directStore } = deps;
  const sharp = require('sharp');
  const meta = await sharp(buffer).metadata();
  if (!meta.width) throw Error('No es una imagen');
  const project = directStore.read(root, id);
  const sec = project.sections.find(s => s.id === sectionId);
  const item = (sec?.autoImages || []).find(a => a.id === autoId);
  const layout0 = sec?.layouts.find(l => l.autoId === autoId);
  if (!layout0) throw Error('Ese momento ya no existe: vuelve a buscar la sección');
  const saved = await directStore.saveImage(root, id, buffer, { name: (item?.who || item?.query || 'Foto').slice(0, 120), source: { license: 'Sin verificar', attribution: '', ...source, hash: await dhash(buffer).catch(() => null) } });
  const crop = await smartCrop(buffer, saved.image.width, saved.image.height).catch(() => null);
  if (crop) directStore.setImageCrop(root, { id, imageId: saved.image.id, crop });
  const pr = directStore.read(root, id);
  const s2 = pr.sections.find(s => s.id === sectionId);
  if (!s2.imageIds.includes(saved.image.id)) { s2.imageIds.push(saved.image.id); directStore.write(root, pr); }
  const fam = Layout.familyOf(Layout.cropRatio(saved.image.width, saved.image.height, crop));
  const layouts = s2.layouts.map(l => l.autoId === autoId ? { ...l, imageId: saved.image.id, crop: null, layout: Layout.familyOfLayout(l.layout) === fam ? l.layout : Layout.FAMILIES[fam][0] } : l);
  directStore.updateSection(root, { id, sectionId, patch: { layouts } });
  if (item) {
    Object.assign(item, { imageId: saved.image.id, confidence, why });
    directStore.setAutoImages(root, { id, sectionId, list: directStore.read(root, id).sections.find(s => s.id === sectionId).autoImages.map(a => a.id === autoId ? item : a) });
  }
  return { project: directStore.read(root, id), image: saved.image, small: Math.max(meta.width, meta.height) < 900 };
}

/** «Elegir»: pone la candidata número `index` de la tira. */
async function pick(deps, { id, sectionId, autoId, index }) {
  const fetcher = deps.fetcher || sources.browserFetch();
  const sec = deps.directStore.read(deps.root, id).sections.find(s => s.id === sectionId);
  const item = (sec?.autoImages || []).find(a => a.id === autoId);
  const c = item?.candidates?.[index];
  if (!c) throw Error('Esa foto ya no está en la lista');
  const d = await download(c, { fetcher, min: 0 }).catch(error => { throw Error('No se pudo bajar esa foto (' + error.message + '): prueba con otra'); });
  item.candidates.splice(index, 1);
  deps.directStore.setAutoImages(deps.root, { id, sectionId, list: sec.autoImages.map(a => a.id === autoId ? item : a) });
  const rel = relevance(c, item, []);
  return useImage(deps, { id, sectionId, autoId, buffer: d.buffer, confidence: 'alta', why: 'elegida por ti' + (rel.ok ? ' · ' + rel.why : ''),
    source: { provider: c.engine, title: c.title, pageUrl: c.page, url: c.url, query: item.query, year: item.year } });
}

/** Miniatura (240 px) de una candidata, para la tira de «Elegir». En memoria. */
const thumbs = new Map();
async function candidateThumb(deps, { id, sectionId, autoId, index }) {
  const key = [id, sectionId, autoId, index].join('/');
  if (thumbs.has(key)) return thumbs.get(key);
  const sec = deps.directStore.read(deps.root, id).sections.find(s => s.id === sectionId);
  const c = (sec?.autoImages || []).find(a => a.id === autoId)?.candidates?.[index];
  if (!c) return null;
  const fetcher = deps.fetcher || sources.browserFetch();
  const res = await fetcher(c.url, { headers: { Referer: c.page || new URL(c.url).origin + '/', Accept: 'image/*' } });
  if (!res.ok) return null;
  const buf = await require('sharp')(Buffer.from(await res.arrayBuffer())).resize(240, 160, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
  thumbs.set(key, buf);
  if (thumbs.size > 400) thumbs.delete(thumbs.keys().next().value);
  return buf;
}

/** «🔄 Otra»: cambia la foto de un momento por el siguiente mejor candidato (mismo tiempo). */
async function another(deps, { id, sectionId, autoId }) {
  const { root, directStore } = deps;
  const fetcher = deps.fetcher || sources.browserFetch();
  let project = directStore.read(root, id);
  const part = project.sections.find(s => s.id === sectionId);
  const item = (part?.autoImages || []).find(a => a.id === autoId);
  if (!item) throw Error('Esta foto no viene de la búsqueda inteligente');
  const known = new Set(project.images.map(i => i.source?.hash).filter(Boolean));
  const swap = (imageId, effect, emotion) => {
    const pr = directStore.read(root, id);
    const sec = pr.sections.find(s => s.id === sectionId);
    if (!sec.imageIds.includes(imageId)) { sec.imageIds.push(imageId); directStore.write(root, pr); }
    const image = pr.images.find(i => i.id === imageId);
    const fam = Layout.familyOf(Layout.cropRatio(image.width, image.height, image.crop));
    const layouts = sec.layouts.map(l => l.autoId === autoId ? { ...l, imageId, crop: null, layout: Layout.familyOfLayout(l.layout) === fam ? l.layout : Layout.FAMILIES[fam][0],
      ...(effect ? { effect } : {}), ...(emotion ? { emotion } : {}) } : l);
    directStore.updateSection(root, { id, sectionId, patch: { layouts } });
    item.imageId = imageId;
    directStore.setAutoImages(root, { id, sectionId, list: directStore.read(root, id).sections.find(s => s.id === sectionId).autoImages.map(a => a.id === autoId ? item : a) });
    return { project: directStore.read(root, id), image };
  };
  const who = item.who ? await ctx.resolve(root, item.who, { fetcher }).catch(() => null) : null;
  const people = who ? { [Layout.normalize(who.name)]: who } : {};
  // Ya va por alternativas (tarjetas, cabezón…): pasa a la siguiente.
  if (Array.isArray(item.alternatives) && item.alt != null) {
    const alt = await firstAlternative({ ...deps, id, fetcher }, item.alternatives, item.alt + 1, momentOf(item), people);
    if (alt) { item.alt = alt.index; return { ...swap(alt.image.id, alt.effect, alt.emotion), kind: item.alternatives[alt.index] }; }
  }
  while (item.candidates.length) {
    const c = item.candidates.shift();
    const rel = relevance(c, item, Object.values(people));
    if (!rel.ok) continue; // candidatos de búsquedas viejas que no nombran al protagonista
    try {
      const d = await download(c, { fetcher });
      if ([...known].some(h => distance(h, d.hash) <= 6)) continue;
      const saved = await directStore.saveImage(root, id, d.buffer, { name: (item.who || item.query).slice(0, 120),
        source: { provider: c.engine, title: c.title, pageUrl: c.page, url: c.url, license: 'Sin verificar', attribution: '', query: item.query, year: item.year, hash: d.hash } });
      const crop = await smartCrop(d.buffer, saved.image.width, saved.image.height).catch(() => null);
      if (crop) directStore.setImageCrop(root, { id, imageId: saved.image.id, crop });
      project = directStore.read(root, id);
      const sec = project.sections.find(s => s.id === sectionId);
      if (!sec.imageIds.includes(saved.image.id)) sec.imageIds.push(saved.image.id);
      directStore.write(root, project);
      const fam = Layout.familyOf(Layout.cropRatio(saved.image.width, saved.image.height, crop));
      const layouts = sec.layouts.map(l => l.autoId === autoId ? { ...l, imageId: saved.image.id, crop: null, layout: Layout.familyOfLayout(l.layout) === fam ? l.layout : Layout.FAMILIES[fam][0] } : l);
      directStore.updateSection(root, { id, sectionId, patch: { layouts } });
      item.imageId = saved.image.id; item.confidence = rel.confidence; item.why = rel.why;
      directStore.setAutoImages(root, { id, sectionId, list: directStore.read(root, id).sections.find(s => s.id === sectionId).autoImages.map(a => a.id === autoId ? item : a) });
      return { project: directStore.read(root, id), image: saved.image, confidence: rel.confidence, why: rel.why };
    } catch {}
  }
  // Sin más fotos: tarjetas propias y el jugador con gracia.
  item.alternatives = cards.alternatives({ ...momentOf(item), rival: rivalIn(momentOf(item)) }, { hasPerson: canPerson({ ...deps, id }, momentOf(item), people) });
  const alt = await firstAlternative({ ...deps, id, fetcher }, item.alternatives, 0, momentOf(item), people);
  if (alt) { item.alt = alt.index; return { ...swap(alt.image.id, alt.effect, alt.emotion), kind: item.alternatives[alt.index] }; }
  directStore.setAutoImages(root, { id, sectionId, list: part.autoImages.map(a => a.id === autoId ? item : a) });
  throw Error('No quedan más fotos para este momento: busca a mano o vuelve a buscar la sección');
}

module.exports = { thumbOf, useImage, pick, candidateThumb, relevance, fillSection, another, makeAlternative, rivalIn, score, merge, dhash, distance, smartCrop, download, nextEffect };
