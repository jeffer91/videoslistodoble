'use strict';
/**
 * Comprensión de una frase sin IA: de quién habla, qué equipo es el protagonista (no el rival ni el lugar),
 * qué escena describe y con qué palabras buscarla. Acepta además la «guía» que escribe cualquier IA por chat.
 */
const L = require('../renderer/direct-layout.js');
const context = require('./image-context.cjs');
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const present = (text, name) => { const k = fold(name); return k.length > 2 && (' ' + text + ' ').includes(' ' + k + ' '); };
const strip = x => L.stripMarks(String(x || '')).replace(/\s+/g, ' ').trim();

const EN = { ...context.EN_COUNTRY, 'Corea del Sur': 'South Korea', Croacia: 'Croatia', Dinamarca: 'Denmark', Escocia: 'Scotland', Gales: 'Wales', Marruecos: 'Morocco', Noruega: 'Norway', Polonia: 'Poland', Suecia: 'Sweden', Turquía: 'Turkey' };
// Apodos y gentilicios → equipo.
const NICK = [[/\bla tri(color)?\b(?! de m[eé]xico)/i, 'Ecuador'], [/\bel tri\b/i, 'México'], [/\b(la )?albiceleste\b/i, 'Argentina'], [/\b(la )?(canarinha|verdeamarel[ao])\b/i, 'Brasil'], [/\b(la )?vinotinto\b/i, 'Venezuela'],
  [/\b(la celeste|charr[uú]as?)\b/i, 'Uruguay'], [/\b(la )?albirroja\b/i, 'Paraguay'], [/\b(la )?(blanquirroja|bicolor)\b/i, 'Perú'], [/\b(los |la selecci[oó]n )?cafeter[oa]s?\b/i, 'Colombia'], [/\bla verde\b/i, 'Bolivia']];
const DEMONYM = { Ecuador: 'ecuatorian', Argentina: 'argentin', Brasil: 'brasile[nñ]|brasiler', Chile: 'chilen', Colombia: 'colombian', Uruguay: 'uruguay', Paraguay: 'paraguay', Perú: 'peruan', Bolivia: 'bolivian', Venezuela: 'venezolan',
  México: 'mexican', España: 'espa[nñ]ol', Francia: 'frances|franc[eé]s', Inglaterra: 'ingles|ingl[eé]s', Alemania: 'aleman|alem[aá]n', Italia: 'italian', Portugal: 'portugues|portugu[eé]s', Croacia: 'croat', Marruecos: 'marroqu[ií]', Noruega: 'norueg', Polonia: 'polac', Senegal: 'senegales|senegal[eé]s', Japón: 'japones|japon[eé]s' };
const DEMO = Object.entries(DEMONYM).map(([team, stem]) => [new RegExp('(?<![\\p{L}])(?:' + stem + ')(?:o|a|os|as|e|es|s)?(?![\\p{L}])', 'iu'), team]);
const FAMOUS = { Messi: 'Lionel Messi', Neymar: 'Neymar', Maradona: 'Diego Maradona', Mbappé: 'Kylian Mbappé', Mbappe: 'Kylian Mbappé', Haaland: 'Erling Haaland', Cristiano: 'Cristiano Ronaldo', Ronaldinho: 'Ronaldinho', Pelé: 'Pelé', Kaká: 'Kaká', Vinícius: 'Vinícius Júnior', Vinicius: 'Vinícius Júnior', Endrick: 'Endrick', Yamal: 'Lamine Yamal', Modric: 'Luka Modric', Zidane: 'Zinedine Zidane', Riquelme: 'Juan Román Riquelme', Caicedo: 'Moisés Caicedo', Hincapié: 'Piero Hincapié', Pacho: 'Willian Pacho', Echeverri: 'Claudio Echeverri', Falcao: 'Radamel Falcao', Agüero: 'Sergio Agüero', Suárez: 'Luis Suárez', Cavani: 'Edinson Cavani', Valderrama: 'Carlos Valderrama' };
const COMPETITIONS = ['Copa Sudamericana', 'Sudamericano', 'Libertadores', 'Champions League', 'Copa América', 'Eliminatorias', 'Eurocopa', 'Mundial'];
const VERB = /^(?:\S+(?:ó|aba|ía|aron|ieron)|es|era|fue|será|tiene|tenía|hizo|dijo|quiso|pudo|puso|supo|vino|juega|llega|marca|gana|brilla|sueña|busca|quiere|va|iba|empieza|debuta)$/i;
const START = new Set(('el la los las lo un una unos unas y o pero cuando porque que sin ese esa esos esas este esta estos estas aquel aquella hoy ayer manana entonces luego despues antes ahora asi tambien ademas incluso nadie nada todo todos toda todas algunos algunas alguno alguien muchos muchas pocos pocas varios ninguno ninguna cada otro otra otros otras quien quienes cual donde como si no solo tras durante desde hasta para por con en al del de su sus tu mi mis ellos ellas ella nosotros usted ustedes aquello eso esto aqui alli alla ese mas menos casi siempre nunca jamas mientras aunque sino pues bueno bien mal gracias segun cuanto cuantos uno dos tres cuatro cinco seis siete ocho nueve diez quince veinte treinta cuarenta cincuenta cien mil primero segundo tercero finalmente por fin').split(' '));
const NOT_PERSON = new Set(('sudamericano sudamerica suramerica america europa africa asia mundial copa liga champions libertadores sudamericana eliminatorias eurocopa premier serie final sub seleccion dios internet youtube futbol madrid londres paris roma quito guayaquil cuenca lima bogota cali santiago montevideo asuncion caracas buenos aires doha miami barcelona inglaterra estadio club balon oro grupo fase continente enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre navidad').split(' ').concat(context.COUNTRIES.map(x => fold(x))));

// Escenas: cómo se cuentan, cómo se buscan y cómo las describe una fuente.
const SCENES = [
  ['trofeo', /\b(levant\w+ (la|el) (copa|trofeo|t[ií]tulo)|trofeos?|campe[oó]n(es|a|as)?|se coron\w+|alz[oó] la copa|medallas?|t[ií]tulos?)\b/i, 'campeón trofeo', /\b(trofeo|copa levanta|campeon\w*|champions? trophy|trophy|celebra titulo|levanta|lift\w*|winners?|medalla)\b/],
  ['penal', /\bpenal(es|ti|tis)?\b/i, 'penal', /\b(penal\w*|penalty|shootout)\b/],
  ['gol', /\b(gol(es|azo|eador)?|marc[oó]|anot[oó]|convirti[oó])\b/i, 'celebración gol', /\b(gol\w*|goal\w*|scor\w*|marca|anota|celebra\w*|festej\w*)\b/],
  ['festejo', /\b(celebr\w+|festej\w+|alegr[ií]a|abraz\w+)\b/i, 'celebración', /\b(celebra\w*|festej\w*|abraz\w*)\b/],
  ['fichaje', /\b(fich([oó]|aje|ajes|ado)|firm[oó]|traspas\w+|presentaci[oó]n|presentad[oa]|contrat\w+|millones)\b/i, 'presentación fichaje', /\b(fich\w*|firma\w*|signs?|signing|transfer|presenta\w*|unveil\w*|nuevo jugador)\b/],
  ['estadio', /\b(estadios?|tribunas?|hinchas?|hinchada|afici[oó]n|aficionados|gradas?|p[uú]blico)\b/i, 'estadio hinchas', /\b(estadio|stadium|hinch\w*|aficion\w*|fans?|tribuna\w*|crowd|grada\w*)\b/],
  ['lesion', /\b(lesi[oó]n\w*|lesion\w+|rodilla|operaci[oó]n|camilla)\b/i, 'lesión', /\b(lesi\w*|injur\w*|camilla)\b/],
  ['tristeza', /\b(llor\w+|l[aá]grimas|tristeza|derrota\w*|eliminad[oa]s?|fracas\w+)\b/i, 'lamento derrota', /\b(llora\w*|lagrimas|triste|crying|tears|dejected|lament\w*|derrota)\b/],
  ['entreno', /\b(entren(a|aba|[oó]|amientos?|aban|ando)|pr[aá]cticas?|preparaci[oó]n|concentraci[oó]n|convoc\w+)\b/i, 'entrenamiento', /\b(entrena\w*|training|practica|convoca\w*)\b/],
  ['tecnico', /\b(entrenador(es)?|t[eé]cnicos?|director t[eé]cnico|dt|banquillo)\b/i, 'entrenador', /\b(entrenador|tecnico|coach|manager|dt)\b/],
  ['portero', /\b(porteros?|arqueros?|guardameta|ataj\w+|parad[oó]n)\b/i, 'portero atajada', /\b(porter\w*|arquer\w*|goalkeeper|ataj\w*|save)\b/],
  ['debut', /\b(debut\w*|primer partido|estren\w+)\b/i, 'debut', /\b(debut\w*|estren\w*|first match)\b/],
  ['infancia', /\b(de ni[nñ]o|infancia|inferiores|cantera|academia|desde peque[nñ]o|barrio)\b/i, 'inferiores juvenil', /\b(nino|infancia|inferiores|cantera|academy|youth|juvenil)\b/],
  ['prensa', /\b(dijo|declar\w+|conferencia|entrevista\w*|rueda de prensa|asegur[oó])\b/i, 'rueda de prensa', /\b(rueda de prensa|conferencia|entrevista|press|interview)\b/]
];
// Sin tildes: en JavaScript \b y \w no reconocen «ó» («marcó», «levantó»).
const scenesIn = text => SCENES.filter(([, re]) => re.test(fold(text))).map(([k]) => k);
const sceneHits = folded => SCENES.filter(([, , , hit]) => hit.test(folded)).map(([k]) => k);
const sceneWords = k => SCENES.find(x => x[0] === k)?.[2] || '';

/** Lo que no es una fotografía: logos, tablas, calendarios, miniaturas, videojuegos. */
const NOT_PHOTO = /\b(logos?|logotipo|escudos?|crest|badge|emblema|bandera|flag|tablas? de posiciones|tabla|posiciones|standings|fixtures?|calendario|clasificacion|vector|clipart|png|icono?s?|wallpapers?|fondo de pantalla|infografia|infographic|plantilla editable|template|miniatura|thumbnail|portada|poster|afiche|meme|sticker|cromo|panini|dibujo|caricatura|fifa 2\d|ea fc|efootball|pes 20\d\d|gameplay|highlights?|resumen y goles|en vivo|donde ver|horario|pronosticos?|apuestas|odds|alineaciones|mapa|quiz|camiseta kit|kits?)\b/;
const notPhoto = text => NOT_PHOTO.test(fold(text));

/** Nombres completos sin la palabra con que empieza la frase («Entonces Harry Kane»). */
function fullNames(text) {
  const out = [];
  // Propio de aquí: el \b de JavaScript corta los nombres que terminan en tilde («Hincapié»).
  const found = [...String(text || '').matchAll(/(?<![\p{L}])\p{Lu}\p{Ll}+(?:\s+(?:de\s+|del\s+)?\p{Lu}\p{Ll}+){1,3}(?![\p{L}])/gu)].map(m => m[0]);
  // «el Fenerbahçe de Jorge Jesus»: equipo y persona, no un solo nombre.
  for (const n of found.flatMap(x => / del? /.test(x) && teamsOf(x).length ? x.split(/ del? /) : [x])) {
    const w = n.split(/\s+/);
    while (w.length && START.has(fold(w[0]))) w.shift();
    // «llegó al Chelsea Moisés Caicedo»: se separa el equipo que quedó pegado.
    const stuck = teamsOf(w.join(' ')).find(t => fold(w.join(' ')).startsWith(fold(t) + ' ') && w.length - t.split(' ').length >= 2);
    if (stuck) w.splice(0, stuck.split(' ').length);
    const name = w.join(' ');
    if (w.length < 2 || w.some(x => NOT_PERSON.has(fold(x))) || teamsOf(name).length) { if (w.length === 1 && FAMOUS[w[0]]) out.push(FAMOUS[w[0]]); continue; }
    out.push(name);
  }
  return [...new Set(out)];
}
function teamsOf(text) { return context.teamsIn(text).filter(t => !/^sub\b/i.test(t)); }
const within = (names, word) => names.some(n => fold(n).split(' ').includes(fold(word)));
/** Nombres sueltos: «Messi», «Páez» (si el guion lo presentó completo) o uno desconocido que actúa como persona. */
function singles(text, full) {
  const out = [], known = fullNames(full), teams = teamsOf(full), here = fullNames(text);
  for (const m of text.matchAll(/(?<![\p{L}])\p{Lu}[\p{L}']{2,}/gu)) {
    const w = m[0], f = fold(w), before = text.slice(0, m.index);
    if (START.has(f) || NOT_PERSON.has(f) || within(here, w) || within(teams, w) || NICK.some(([re]) => re.test('la ' + w) || re.test(w)) || DEMO.some(([re]) => re.test(w)) || w === w.toUpperCase()) continue;
    const whole = known.find(n => fold(n).split(' ').at(-1) === f) || known.find(n => fold(n).split(' ')[0] === f);
    if (whole) { out.push(whole); continue; }
    if (FAMOUS[w]) { out.push(FAMOUS[w]); continue; }
    if (/\b(en|desde|hacia|hasta)\s+(el\s+|la\s+)?$/i.test(before)) continue; // un lugar
    const first = !before.trim() || /[.!?¡¿:»"”]\s*$/.test(before);
    if (/\b(el|la|los|las|del|al)\s+$/i.test(before)) continue; // «el Brighton»: un club, no una persona
    if (!first) { out.push(w); continue; }
    const next = /^\s+(?:ya |no |se |lo |le |también )*([\p{L}]+)/u.exec(text.slice(m.index + w.length))?.[1] || '';
    const common = new RegExp('(?<![\\p{L}])' + w.toLowerCase() + '(?![\\p{L}])', 'u').test(full);
    if (!common && VERB.test(next) && !/(mente|ción|dad|es|os|as)$/i.test(w)) out.push(w);
  }
  return [...new Set(out)];
}
/** Equipos de una frase, separados en protagonista, rival y lugar. */
function sides(text) {
  const all = [];
  for (const t of teamsOf(text)) {
    const at = text.search(new RegExp('(?<![\\p{L}])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}])', 'iu'));
    all.push({ name: t, at: at < 0 ? 0 : at });
  }
  for (const [re, t] of [...NICK, ...DEMO]) { const m = re.exec(text); if (m && !all.some(x => x.name === t)) all.push({ name: t, at: m.index }); }
  all.sort((a, b) => a.at - b.at);
  const teams = [], rivals = [], places = [];
  for (const x of all) {
    const before = text.slice(0, x.at);
    // «el Mundial de Brasil», «Catar 2022»: es el torneo, no el equipo que juega.
    if (/\b(?:(?:mundial|eurocopa|sudamericano|ol[ií]mpicos)(?: sub-?\d+)?(?: de| en)?|(?:copa|torneo|juegos) de)(?: el| la)?\s+$/i.test(before) || /^\s+(19|20)\d\d\b/.test(text.slice(x.at + x.name.length))) continue;
    if (/\b(ante|contra|frente a|versus|vs\.?|sobre|venci\w+ a|derrot\w+ a|gan\w+ a|gole\w+ a|elimin\w+ a)\s+(el |la |los |las |un |una |su |selecci[oó]n (de )?)*$/i.test(before)) rivals.push(x.name);
    else if (/\b(en|desde|hacia|rumbo a|(?:llev|lleg|viaj|volv|regres|march)\S+ a|(?:fue|fueron|ir) a)\s+$/i.test(before)) places.push(x.name);
    else teams.push(x.name);
  }
  // «Debutó en Boca»: si no hay otro equipo, ese es el tema.
  const own = teams.length > 0;
  if (!teams.length && places.length) teams.push(places.shift());
  if (!teams.length && rivals.length) teams.push(rivals.shift());
  return { teams, rivals, places, own };
}
const ROLE = '(?:joven |gran |propio |mismo )?(?:delantero|mediocampista|volante|defensa|defensor|extremo|portero|arquero|jugador|futbolista|crack|astro|capit[aá]n|goleador|muchacho|chico|juvenil|atacante|campe[oó]n|brasile[nñ]o|argentino)';
const ABOUT_PERSON = new RegExp('(?<![\\p{L}])(?:él|ella)(?![\\p{L}])|\\b(?:el|este|ese|aquel) ' + ROLE + '\\b|^(?:de|cuando era|siendo) (?:muy )?(?:niño|joven|chico|pequeño)', 'iu');
// «su», «lo», «le»: solo si la frase no nombra un equipo («Olimpia lloró en su estadio» es de Olimpia).
const HINTS_PERSON = /(?<![\p{L}])sus?\s|(?<![\p{L}])(?:lo|le)\s\S+(?:ó|aba|ía|aron|ieron|aban)(?![\p{L}])/iu;
const LEADS_VERB = /^(?:y |pero |luego |después |entonces |allí |ahí |ya |todavía |también |no |se |lo |le )*(?!todavía|había|día|mayoría)\S+(?:ó|ía|aba)(?![\p{L}])/iu;

const category = x => [...fold(x).matchAll(/\b(?:sub|u|under)\s?(1[5-9]|2[0-3])\b/g)].map(m => m[1]);

/** Qué cuenta este intervalo. `scope`: guia | frase | contexto (deducido de lo anterior) | general. */
function understand(p, s, slot, guide = null) {
  const text = strip(slot.text), note = strip(slot.query), said = [note, text].filter(Boolean).join('. ');
  const body = strip(s.text), title = [s.part?.title, s.title].map(strip).filter(Boolean).join('. '), full = [p.title, title, body].map(strip).join('. ');
  const scenes = scenesIn(said), year = context.yearIn(text), comp = COMPETITIONS.filter(c => present(fold(text), c))[0] || COMPETITIONS.filter(c => present(fold(p.title + ' ' + title), c))[0] || COMPETITIONS.filter(c => present(fold(body), c))[0] || '';
  const cat = category(said)[0] || category(p.title + ' ' + title + ' ' + body)[0] || '';
  const base = { scenes, year, comp, category: cat, rivals: [], places: [], avoid: [] };
  if (guide) {
    const subjects = (guide.subjects || []).map(strip).filter(Boolean), teams = [...new Set(subjects.flatMap(x => sides(x).teams))];
    return { ...base, scope: 'guia', people: subjects.filter(x => !teams.some(t => present(fold(x), t))), teams, avoid: guide.avoid || [], scenes: [...new Set([...scenes, ...scenesIn(guide.query || '')])] };
  }
  const people = [...new Set([...fullNames(said), ...singles(said, full)])], side = sides(said);
  if (people.length) return { ...base, ...side, scope: 'frase', people };
  // La frase viene empezada, o habla de «él»: el protagonista está justo antes.
  const at = text ? body.indexOf(text) : -1, prior = at > 0 ? body.slice(0, at) : '', open = prior && !/[.!?»"”]\s*$/.test(prior) ? prior.split(/(?<=[.!?])\s/).at(-1) : '';
  const lastPerson = t => { const names = [...new Set([...fullNames(t), ...singles(t, full)])]; return names.map(n => ({ n, at: Math.max(fold(t).lastIndexOf(fold(n)), fold(t).lastIndexOf(fold(n).split(' ').at(-1))) })).sort((a, b) => b.at - a.at)[0]?.n; };
  const before = (open && lastPerson(open)) || ((ABOUT_PERSON.test(text) || (!side.own && HINTS_PERSON.test(text)) || (!side.teams.length && LEADS_VERB.test(text))) && lastPerson(prior));
  if (before) return { ...base, ...side, scope: 'contexto', people: [before] };
  if (side.teams.length) return { ...base, ...side, scope: 'frase', people: [] };
  if (open) { const o = sides(open); if (o.teams.length) return { ...base, ...o, scope: 'contexto', people: [] }; }
  // Frase general: se reparte entre los protagonistas de la parte para no pedir siempre lo mismo.
  const n = Math.max(0, Number(slot.order || 1) - 1);
  for (const source of [fullNames(p.title).length ? strip(p.title) : '', title, body, strip(p.title)]) {
    const names = fullNames(source), teams = [...new Set([...sides(source).teams, ...sides(source).rivals])];
    if (!names.length && !teams.length) continue;
    if (scenes.includes('estadio') && teams.length) return { ...base, scope: 'general', people: [], teams: [teams[n % teams.length]] };
    const mix = [...names.map(x => ({ people: [x], teams: [] })), ...teams.map(x => ({ people: [], teams: [x] }))];
    return { ...base, scope: 'general', ...mix[n % mix.length] };
  }
  return { ...base, scope: 'general', people: [], teams: [] };
}

/** De la más precisa a la más abierta; la tercera va en inglés, donde hay más fotografía deportiva. */
function queries(p, s, slot, u, guide = null) {
  const join = list => [...new Set(list.filter(Boolean))].join(' ').replace(/\s+/g, ' ').trim();
  const who = [...u.people.slice(0, 2), ...u.teams.slice(0, u.people.length ? 1 : 2)], scene = sceneWords(u.scenes[0]), cat = u.category && 'Sub-' + u.category;
  const list = [];
  if (guide?.query) list.push(guide.query, ...(guide.alternatives || []));
  if (who.length) list.push(join([...who, scene, u.rivals[0] && 'vs ' + u.rivals[0], u.people.length && u.scope !== 'general' ? '' : u.comp, cat, u.year, 'fútbol']), join([...who, u.comp, cat, u.year]));
  const en = { trofeo: 'trophy', penal: 'penalty', gol: 'goal celebration', festejo: 'celebration', fichaje: 'signing', estadio: 'fans stadium', lesion: 'injury', tristeza: 'dejected', entreno: 'training', tecnico: 'coach', portero: 'goalkeeper save', debut: 'debut', infancia: 'youth', prensa: 'press conference' }[u.scenes[0]] || 'match';
  if (who.length) list.push(join([...u.people.slice(0, 1), ...u.teams.slice(0, 1).map(t => EN[t] || t), u.category && 'U' + u.category, en, u.year, 'football']));
  if (!list.length) list.push(join([strip(slot.query) || strip(slot.text).slice(0, 90), strip(s.part?.title || s.title), strip(p.title)]));
  return [...new Set(list.map(x => x.slice(0, 200)))].slice(0, 4);
}

// ── Guías: las escribe cualquier IA por chat (Gemini, Grok, Claude, ChatGPT) y se pegan en la app ──
function guidePrompt(p, rows) {
  const lines = [];
  for (const r of rows) { lines.push('', '### ' + r.code + ' · ' + r.name); for (const x of r.slots) lines.push(x.code + ' | ' + strip(x.text || x.query) + (x.query && x.text ? ' | nota: ' + strip(x.query) : '')); }
  return ['Eres investigador de imágenes para un video de fútbol del canal 11 Récords. NO generes imágenes: solo escribe qué FOTOGRAFÍA REAL hay que buscar en internet para cada momento de la narración.', '',
    'VIDEO: ' + strip(p.title), '',
    'REGLAS',
    '- Lee todo el guion antes de responder: resuelve «él», «el delantero», apodos («La Tri» es Ecuador) y de qué época se habla.',
    '- "buscar": 4 a 9 palabras, como las escribirías en Google Imágenes: protagonista + equipo o selección + acción o momento + año si importa.',
    '- "tambien": una búsqueda distinta para lo mismo (otra acción, otro partido o en inglés).',
    '- "sujeto": los nombres que DEBEN aparecer en el título de la foto (jugador, selección, estadio). Lista vacía si la frase es general.',
    '- "evitar": palabras que delatarían una foto equivocada (otro club, otra época, femenino o masculino según corresponda).',
    '- Si el hecho aún no ocurrió, pide una foto real anterior del protagonista; no inventes partidos ni datos.',
    '- Varía: no repitas la misma búsqueda en momentos seguidos.',
    '- Responde SOLO con JSON válido, con todos los códigos y sin explicación:',
    '{"P01_01":{"buscar":"Kendry Páez Ecuador celebración gol 2023","tambien":"Kendry Paez Ecuador goal celebration","sujeto":["Kendry Páez"],"evitar":["Chelsea"]}}',
    '', 'MOMENTOS (código | lo que digo en ese momento)', ...lines].join('\n');
}
function parseGuides(text) {
  const raw = String(text || '').replace(/[“”]/g, '"').slice(0, 2000000), out = {};
  const blocks = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]);
  if (!blocks.length) { const a = raw.search(/[{[]/), b = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']')); if (a >= 0 && b > a) blocks.push(raw.slice(a, b + 1)); }
  const words = v => (Array.isArray(v) ? v : v ? String(v).split(/\s*[,;]\s*/) : []).map(x => strip(x).slice(0, 80)).filter(Boolean).slice(0, 6);
  const put = (code, v) => {
    const k = /P(\d{1,3})_(\d{1,3})/i.exec(String(code || '')); if (!k || !v || typeof v !== 'object') return;
    const query = strip(v.buscar || v.query || '').slice(0, 200); if (!query) return;
    out['P' + k[1].padStart(2, '0') + '_' + k[2].padStart(2, '0')] = { query, alternatives: (Array.isArray(v.tambien) ? v.tambien : [v.tambien]).map(x => strip(x).slice(0, 200)).filter(Boolean).slice(0, 2), subjects: words(v.sujeto), avoid: words(v.evitar) };
  };
  for (const b of blocks) {
    let data = null; for (const t of [b, b.replace(/,\s*([}\]])/g, '$1')]) { try { data = JSON.parse(t); break; } catch {} }
    if (data) { for (const [k, v] of Array.isArray(data) ? data.map(x => [x?.codigo || x?.code, x]) : Object.entries(data.imagenes || data.momentos || data)) Array.isArray(data.imagenes || data.momentos) ? put(v?.codigo || v?.code, v) : put(k, v); continue; }
    // Respuesta cortada a la mitad: se rescata cada momento completo.
    for (const m of b.matchAll(/"(P\d{1,3}_\d{1,3})"\s*:\s*(\{[^{}]*\})/gi)) { try { put(m[1], JSON.parse(m[2])); } catch {} }
  }
  return out;
}

module.exports = { fold, present, strip, EN, COMPETITIONS, understand, queries, scenesIn, sceneHits, notPhoto, category, sides, guidePrompt, parseGuides };
