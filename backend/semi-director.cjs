'use strict';
/**
 * Videos semilargos · dirección visual. Decide cómo se ve cada momento según lo que cuentas:
 * emoción, composición, movimiento, fondo, cambio de escena y un overlay como mucho.
 *
 * Solo elige: no toca los tiempos ni dibuja (eso es semi-scene.cjs). Los overlays salen de datos que
 * están escritos en el guion; si falta uno, no se inventa.
 */
const L = require('../renderer/direct-layout.js');
const story = require('./story-cards.cjs');
const music = require('./semi-music.cjs');
const formats = require('./semi-formats.cjs'), stages = require('./semi-scenes.cjs');
const { KITS, teamIn } = require('./anime-scene.cjs'), heroes = require('./anime-hero.cjs');
const facts = require('./semi-facts.cjs'), emblems = require('./semi-emblems.cjs'), frames = require('./semi-frames.cjs');
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

const STYLES = { epico: { name: 'Épico', force: 1, full: 1 }, emotivo: { name: 'Emotivo', force: 0.6, full: 0 }, rapido: { name: 'Rápido', force: 1.45, full: 2 } };
const MOODS = ['gancho', 'tension', 'historia', 'drama', 'epica', 'cierre'];
/** Composiciones que se pueden elegir a mano, según haya foto o no. */
const COMPS = {
  ...Object.fromEntries(Object.entries(frames.MARCOS).map(([k, m]) => [k, { name: 'Tú · ' + m.name, photo: false }])),
  foto: { name: 'Solo la foto', photo: true }, pip: { name: 'Foto y tú pequeño', photo: true }, izquierda: { name: 'Foto a la izquierda', photo: true }, derecha: { name: 'Foto a la derecha', photo: true }, panel: { name: 'Foto y dato', photo: true }, duo: { name: 'Dos fotos', photo: true }
};
/** Composiciones de versiones anteriores: tú solo con tu fondo. Ahora siempre vas dentro de un marco. */
const LEGACY = { lleno: 'estadio', tu: 'transmision', lado: 'transmision' }, framed = comp => Boolean(frames.MARCOS[comp]);
const OVERLAYS = { ficha: 'Ficha', marcador: 'Marcador', dato: 'Dato gigante', linea: 'Línea de tiempo', anio: 'Año', pregunta: 'Pregunta', puntos: 'Datos clave', lista: 'Ranking', duelo: 'Duelo', barras: 'Barras', pasos: 'Pasos', cancha: 'Cancha', sello: 'Sello', anillo: 'Porcentaje', cifras: 'Dos cifras', precio: 'Precio', altura: 'Altura', copas: 'Copas', tiempo: 'Tiempo', jugador: 'Tarjeta del jugador', emblema: 'Escudo o trofeo', frase: 'Frase grande', video: 'Otro video tuyo' };
/** Los que llenan su espacio: sobre una foto van centrados y la foto se oscurece. */
const BIG = ['dato', 'pregunta', 'anio', 'lista', 'duelo', 'barras', 'pasos', 'cancha', 'sello', ...frames.KINDS];
/** Overlays propios de cada formato; los demás sirven para todos. */
const ONLY = { puntos: null, lista: ['top'], duelo: ['comparacion'], barras: ['record', 'comparacion', 'top'], pasos: ['explicacion'], cancha: ['once'], sello: ['mito'], video: [] };
const namesFor = key => Object.fromEntries(Object.entries(OVERLAYS).filter(([k]) => !ONLY[k] || ONLY[k].includes(key)));
/** Campos de texto de cada overlay: nombre visible y largo máximo. */
const FIELDS = { ficha: { name: ['Nombre', 40], team: ['Equipo', 40], fact: ['Dato', 40] }, marcador: { a: ['Equipo 1', 28], sa: ['Goles', 2], b: ['Equipo 2', 28], sb: ['Goles', 2], foot: ['Detalle', 40] }, dato: { value: ['Número', 12], label: ['Qué es', 40], who: ['De quién', 40] }, linea: { now: ['Año', 4], label: ['Texto', 40] }, anio: { now: ['Año', 4] }, pregunta: { text: ['Pregunta', 110] },
  puntos: { title: ['Título', 40], items: ['Datos, separados por ;', 160] }, lista: { title: ['Título', 30], items: ['Puestos, separados por ;', 220] }, duelo: { a: ['Lado 1', 24], b: ['Lado 2', 24], sa: ['Rondas', 2], sb: ['Rondas', 2], label: ['Criterio', 40], va: ['Valor 1', 12], vb: ['Valor 2', 12] }, barras: { label: ['Qué se compara', 40], items: ['Nombre y cifra, separados por ;', 160] }, pasos: { items: ['Pasos, separados por ;', 220], now: ['Paso actual', 1] },
  cancha: { portero: ['Arquero', 40], defensa: ['Defensa', 110], medio: ['Medio', 110], ataque: ['Ataque', 110], dt: ['Técnico', 40] }, sello: { text: ['MITO, VERDAD o A MEDIAS', 10] },
  anillo: { value: ['Porcentaje', 6], label: ['De qué', 40] }, cifras: { items: ['Nombre y cifra, separados por ;', 160] }, precio: { value: ['Cifra', 10], unit: ['Unidad', 30], note: ['Detalle', 30] }, altura: { value: ['Metros', 5] }, copas: { value: ['Cuántas', 2], label: ['De qué', 40] }, tiempo: { value: ['Cuánto', 6], unit: ['Unidad', 12], label: ['Detalle', 40] },
  jugador: { name: ['Nombre', 40], team: ['Equipo', 40], country: ['Selección', 30], fact: ['Dato', 40], n: ['Puesto', 2] }, emblema: { name: ['Club, selección o trofeo', 40] }, frase: { text: ['Frase', 90] }, video: { title: ['Título del video', 100], id: ['Código del video', 11] } };

// ── Lugares (para el mapa): ciudades y países del fútbol, con sus coordenadas ──
const PLACES = {};
for (const row of `Rosario,-32.95,-60.65|Buenos Aires,-34.6,-58.4|Argentina,-34.6,-64|Montevideo,-34.9,-56.2|Uruguay,-33,-56|Santiago de Chile,-33.45,-70.65|Chile,-33.45,-70.65|Lima,-12.05,-77.05|Perú,-12.05,-77.05|Quito,-0.2,-78.5|Guayaquil,-2.2,-79.9|Ecuador,-1.5,-78.5|Bogotá,4.7,-74.1|Medellín,6.25,-75.6|Cali,3.45,-76.5|Barranquilla,10.97,-74.8|Colombia,4.6,-74.1|Caracas,10.5,-66.9|Venezuela,8,-66|La Paz,-16.5,-68.15|Bolivia,-17,-65|Asunción,-25.3,-57.6|Paraguay,-25.3,-57.6|São Paulo,-23.55,-46.6|Santos,-23.96,-46.33|Río de Janeiro,-22.9,-43.2|Porto Alegre,-30,-51.2|Belo Horizonte,-19.9,-43.9|Bauru,-22.3,-49.1|Brasil,-14.2,-51.9|Ciudad de México,19.4,-99.1|Guadalajara,20.7,-103.35|Monterrey,25.7,-100.3|México,23.6,-102.5|Miami,25.8,-80.2|Nueva York,40.7,-74|Los Ángeles,34.05,-118.25|Estados Unidos,39,-98|Madrid,40.4,-3.7|Barcelona,41.4,2.17|Sevilla,37.4,-6|Valencia,39.5,-0.4|Bilbao,43.26,-2.93|España,40.4,-3.7|Lisboa,38.7,-9.1|Oporto,41.15,-8.6|Madeira,32.65,-16.9|Portugal,39.4,-8.2|París,48.85,2.35|Marsella,43.3,5.4|Lyon,45.75,4.85|Mónaco,43.73,7.42|Francia,46.6,2.2|Londres,51.5,-0.12|Mánchester,53.48,-2.24|Liverpool,53.4,-2.98|Birmingham,52.5,-1.9|Inglaterra,52.5,-1.5|Glasgow,55.86,-4.25|Escocia,56.5,-4|Ámsterdam,52.37,4.9|Róterdam,51.9,4.5|Eindhoven,51.44,5.47|Holanda,52.1,5.3|Países Bajos,52.1,5.3|Bruselas,50.85,4.35|Bélgica,50.5,4.5|Múnich,48.14,11.58|Dortmund,51.5,7.47|Berlín,52.5,13.4|Hamburgo,53.55,10|Alemania,51.2,10.4|Turín,45.07,7.69|Milán,45.46,9.19|Roma,41.9,12.5|Nápoles,40.85,14.27|Italia,42.8,12.6|Zagreb,45.8,16|Croacia,45.1,15.2|Belgrado,44.8,20.5|Serbia,44,21|Varsovia,52.2,21|Polonia,52,19|Budapest,47.5,19|Hungría,47.2,19.5|Estambul,41,29|Turquía,39,35|Atenas,38,23.7|Grecia,39,22|Moscú,55.75,37.6|Rusia,55.75,37.6|Kiev,50.45,30.5|Ucrania,49,32|Oslo,59.9,10.75|Noruega,61,9|Estocolmo,59.3,18.07|Suecia,60,15|Copenhague,55.7,12.6|Dinamarca,56,9.5|Casablanca,33.6,-7.6|Marruecos,31.8,-7.1|El Cairo,30,31.2|Egipto,27,30|Dakar,14.7,-17.45|Senegal,14.5,-14.5|Costa de Marfil,7.5,-5.5|Camerún,5.7,12.7|Nigeria,9,8|Ghana,7.9,-1|Sudáfrica,-29,25|Johannesburgo,-26.2,28|Qatar,25.3,51.5|Catar,25.3,51.5|Doha,25.3,51.5|Arabia Saudita,24.7,46.7|Riad,24.7,46.7|Tokio,35.7,139.7|Japón,36.2,138.3|Seúl,37.55,127|Corea del Sur,36.5,127.8|China,35,103|Australia,-25,134`.split('|')) { const [name, lat, lon] = row.split(','); PLACES[fold(name)] = { name, lat: +lat, lon: +lon }; }
const CLUB_CITY = { 'real madrid': 'madrid', 'atletico de madrid': 'madrid', 'newell s': 'rosario', 'rosario central': 'rosario', 'boca juniors': 'buenos aires', 'river plate': 'buenos aires', 'manchester united': 'manchester', 'manchester city': 'manchester', chelsea: 'londres', arsenal: 'londres', tottenham: 'londres', juventus: 'turin', milan: 'milan', inter: 'milan', napoli: 'napoles', psg: 'paris', bayern: 'munich', 'borussia dortmund': 'dortmund', ajax: 'amsterdam', benfica: 'lisboa', 'sporting de lisboa': 'lisboa', porto: 'oporto', santos: 'santos', flamengo: 'rio de janeiro', palmeiras: 'sao paulo', corinthians: 'sao paulo', 'inter miami': 'miami', 'barcelona sc': 'guayaquil', emelec: 'guayaquil' };
/** Lugares nombrados en un texto, en el orden en que se dicen. Un nombre largo tapa al corto que lleva dentro. */
function placesIn(text) {
  let t = ' ' + fold(text) + ' '; const found = [];
  for (const key of [...Object.keys(CLUB_CITY), ...Object.keys(PLACES)].sort((a, b) => b.length - a.length)) {
    const i = t.indexOf(' ' + key + ' '); if (i < 0) continue;
    const place = PLACES[CLUB_CITY[key] || key]; t = t.slice(0, i + 1) + '#'.repeat(key.length) + t.slice(i + 1 + key.length);
    if (!found.some(f => f.place.lat === place.lat && f.place.lon === place.lon)) found.push({ at: i, key, place });
  }
  return found.sort((a, b) => a.at - b.at);
}
const km = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const TRAVEL = /\b(viaj\w*|mud(?:o|a|aron|arse)|fich(?:o|a|aje|aron|ado)|traspas\w*|lleg(?:o|a|aron|ar) (?:al?|desde)|cruz(?:o|a|aron|ar)|emigr\w*|fue a|fueron a|marcho|rumbo|dejo|partio|volo|regres\w*|volvio|avion|salio de)\b/;
/** El viaje que cuenta una frase, o null. */
function tripOf(text) {
  const f = fold(text), p = placesIn(text); if (!TRAVEL.test(f) || p.length < 2) return null;
  let [a, b] = p; const origin = x => /\b(?:desde|dejo|salio de|partio de|procedente de|abandono)(?: el| la| los| las)?$/.test(f.slice(0, Math.max(0, f.indexOf(x.key))).trim());
  if (!origin(a) && origin(b)) [a, b] = [b, a];
  return km(a.place, b.place) > 250 ? { kind: 'mapa', strong: true, data: { from: a.place, to: b.place } } : null;
}
/** Un titular o una frase publicada: solo si el guion trae las palabras exactas entre comillas. */
function headlineOf(text) {
  const m = /[«"“]([^»"”]{8,110})[»"”]/.exec(text); if (!m || !/\b(titul\w*|portada\w*|diario\w*|periodico\w*|prensa|revista\w*|publico|noticia\w*|escribi\w*)\b/.test(fold(text.replace(m[0], ' ')))) return null;
  const paper = /\b(Marca|Olé|Mundo Deportivo|Sport|L['’]Équipe|Gazzetta dello Sport|El País|As|The Sun|Globo|El Gráfico)\b/.exec(text.replace(m[0], ' '));
  return { kind: 'titular', strong: true, data: { quote: m[1].trim(), paper: paper?.[1] || '', year: yearOf(text) || '' } };
}
const yearOf = text => { const m = /\b(19[0-9]{2}|20[0-4][0-9])\b/.exec(String(text)); return m ? Number(m[1]) : null; };

/**
 * Gráfico de pantalla completa que reemplaza a la foto: mapa, titular, cita, cifras juntas, cara a cara o trayectoria.
 * Un número o un marcador no: van encima de la foto.
 */
function graphicOf(beat, sentence, spec) {
  const own = headlineOf(beat.text) || /[«"“]/.test(beat.text) && headlineOf(sentence) || tripOf(beat.text) || (TRAVEL.test(fold(beat.text)) ? tripOf(sentence) : null); if (own) return own;
  if (!spec || ['dato', 'trofeos', 'marcador', 'fecha'].includes(spec.kind)) return null;
  return spec.strong || spec.kind === 'versus' || spec.kind === 'trayectoria' ? spec : null;
}

// ── Overlays ───────────────────────────────────────────────────────────────
const CTA = /\b(suscrib\w*|like|comentario\w*|comentar\w*|dejame|campanita)\b/;
const AGE = /\b(?:con|a los|tenia|de)\s+(\d{1,2}|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve|veinte)\s+anos\b/, AGES = { diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20 };
/** Qué overlay admite cada golpe, con los datos que dice el guion. `anchors(beat)`: personas y equipos nombrados. */
function overlaysOf(beats, sentences, anchors) {
  const years = [...new Set(beats.map(b => yearOf(b.text)).filter(Boolean))].sort((a, b) => a - b), met = new Set();
  return beats.map((b, i) => {
    const out = {}, f = fold(b.text), u = anchors(b) || {}, s = sentences[i] || b.text; if (CTA.test(f)) return out;
    const spec = story.specFor({ text: b.text }, { scope: 'general', people: [], teams: [], ...u });
    if (spec?.kind === 'marcador') out.marcador = { a: spec.data.a, b: spec.data.b, sa: String(spec.data.sa), sb: String(spec.data.sb), foot: [spec.data.comp, spec.data.year].filter(Boolean).join(' · ') };
    if (spec?.kind === 'dato') out.dato = { value: spec.data.value, label: spec.data.label, who: spec.data.who || '' };
    if (spec?.kind === 'trofeos') out.dato = { value: String(spec.data.n), label: spec.data.label, who: spec.data.who || '' };
    for (const name of u.scope === 'frase' ? u.people || [] : []) {
      const key = fold(name); if (key.split(' ').length < 2 || PLACES[key] || !f.includes(key) || [...met].some(k => k.includes(key) || key.includes(k))) continue;
      met.add(key); const m = AGE.exec(f), age = m ? AGES[m[1]] || Number(m[1]) : 0, team = (u.teams || []).length === 1 ? u.teams[0] : '';
      out.ficha = { name, team, fact: age ? age + ' años' : yearOf(b.text) ? String(yearOf(b.text)) : '' }; break;
    }
    // Cifras del guion, dibujadas según lo que son: anillo, barras, precio, altura, copas, calendario.
    const d = facts.overlayOf(b.text, s); if (d && !(out.ficha && d.label === 'de edad') && !(d.kind === 'dato' && out.dato)) { const { kind, ...data } = d; out[kind] = kind === 'dato' ? { who: '', ...data } : data; if (kind !== 'dato') delete out.dato; }
    const y = yearOf(b.text);
    if (y) { if (years.length >= 3) { const at = years.indexOf(y), from = Math.max(0, Math.min(years.length - 5, at - 2)); out.linea = { now: String(y), years: years.slice(from, from + 5).join(','), label: '' }; } out.anio = { now: String(y) }; }
    const q = /¿[^?]{8,110}\?/.exec(s); if (q && fold(q[0]).includes(f.slice(0, 24))) out.pregunta = { text: q[0].replace(/\s+/g, ' ') };
    return out;
  });
}
const FIGURES = ['anillo', 'cifras', 'precio', 'altura', 'copas', 'tiempo'], ORDER = ['marcador', ...FIGURES, 'dato', 'pregunta', 'ficha', 'linea', 'anio'];
/** Elige como mucho uno por golpe, sin ponerlos pegados. Lo que decidiste a mano manda. */
function pickOverlays(beats, offers, own = new Map(), quiet = new Set()) {
  const out = []; let last = -9; const count = {};
  for (const [i, b] of beats.entries()) {
    const mine = b.look?.ov; if (mine !== undefined) { out.push(mine && OVERLAYS[mine.kind] ? mine : null); if (mine) last = i; continue; }
    // Lo que pide el formato (su pantalla) manda sobre lo que se deduce de la frase; al entrar a una parte solo se ve su entrada.
    if (own.has(i)) { out.push(own.get(i)); last = i; continue; } if (quiet.has(i) || own.has(i + 1) && ![...FIGURES, 'marcador', 'dato'].some(k => offers[i][k])) { out.push(null); continue; }
    const prev = out[i - 1], same = prev?.kind === 'pregunta' && offers[i].pregunta?.text === prev.text, kind = same ? 'pregunta' : ORDER.find(k => offers[i][k] && (count[k] || 0) < (k === 'ficha' || k === 'pregunta' ? 4 : ['linea', 'anio'].includes(k) ? 5 : 12));
    if (!kind || !same && (i - last < (['marcador', 'dato', ...FIGURES].includes(kind) ? 1 : 3) || out.slice(-2).some(o => o?.kind === kind && JSON.stringify(o) === JSON.stringify({ kind, ...offers[i][kind] })))) { out.push(null); continue; }
    if (kind === 'anio' && !isPast(b.text, offers[i].anio.now)) { out.push(null); continue; }
    if (!same) count[kind] = (count[kind] || 0) + 1; out.push({ kind, ...offers[i][kind] }); last = i;
  }
  return out;
}
/**
 * Lo propio del formato, golpe a golpe: `own` (índice → overlay), `quiet` (golpes donde entra una parte) y `offers` ampliado.
 * Cada dato sale cuando lo dices; si no se reconoce el momento, al terminar la parte.
 */
function formatOverlays(beats, offers, key, roles) {
  const own = new Map(), quiet = new Set(), words = t => new Set(fold(t).split(' ').filter(w => w.length > 2 || /\d/.test(w)));
  for (const [i, r] of roles.entries()) {
    const mine = beats.map((b, k) => (b.part || 0) === i ? k : -1).filter(k => k >= 0); if (!mine.length || !r.role || r.cont) continue;
    if (r.role === 'punto' || key === 'dia' && r.role === 'entrada' && r.screen?.length) quiet.add(mine[0]); const tail = mine.slice(r.role === 'punto' ? 1 : 0), open = tail.filter(k => !CTA.test(fold(beats[k].text)) && !own.has(k)); if (!open.length) continue;
    for (const s of formats.screensOf(key, roles, i)) {
      const data = overlay({ kind: s.kind, ...s.data }), told = key === 'mito' && s.kind === 'puntos' ? [...own].filter(([k, o]) => o.kind === 'sello' && mine.includes(k)).map(([k]) => k)[0] ?? Infinity : -1, spare = open.filter(k => !own.has(k) && k > told), calm = spare.filter(k => ![...FIGURES, 'marcador'].some(f => offers[k][f])), free = s.at === 'dato' && calm.length ? calm : spare; if (!data || !free.length) continue; const want = words(Object.values(s.data).join(' ')), hits = k => { const w = words(beats[k].text); return [...want].filter(x => w.has(x)).length; };
      const verdict = k => /\b(es (?:un )?mito|es (?:verdad|cierto|falso|mentira)|falso|mentira|mito|verdad)\b/.test(fold(beats[k].text)), late = free.slice(Math.min(free.length - 1, Math.floor(free.length * 0.35)));
      const at = s.at === 'inicio' ? free[0] : s.at === 'fallo' ? late.find(verdict) ?? free.at(-1) : s.at === 'dato' && r.role === 'punto' ? [...late].sort((a, b) => hits(b) - hits(a) || b - a)[0] : r.role === 'cierre' ? free[0] : free.at(-1);
      for (const k of mine) offers[k][s.kind] ||= data; own.set(at, data);
    }
  }
  return { own, quiet };
}
const isPast = (text, year = yearOf(text)) => Boolean(year && Number(year) < new Date().getFullYear() - 12) || /\b(cuando era (?:un )?nin[oa]|de nin[oa]|infancia|nacio|en aquellos anos|decada|hace (?:mas de )?(?:veinte|treinta|cuarenta|\d{2}) anos)\b/.test(fold(text));

// ── Dirección ──────────────────────────────────────────────────────────────
/** Palabra que merece verse grande al decirla. */
function wordOf(text, mood) {
  const words = String(text).split(/\s+/), hits = words.filter(w => { const f = music.feel(w.replace(/[?!¿¡]/g, '')); return fold(w).length > 3 && f.drama + f.epica + f.tension > 0.9; });
  const strong = hits[0] || (mood === 'gancho' ? words.find(w => /^(?:nunca|nadie|jamás|jamas|imposible|todo)$/i.test(w.replace(/[^\p{L}]/gu, ''))) : null);
  return strong ? fold(strong) : '';
}
/**
 * Escena de cada tramo. `items`: tramos del montaje en orden, con `beat`, `imageId`, `extra`, `from`, `to`, `part`.
 * `moments`: emociones de la música. `images`: Map de imágenes del proyecto. Devuelve una escena por tramo.
 */
function direct(items, { moments = [], images = new Map(), style = 'epico', overlays = new Map(), teamOf = () => null, format = 'historia', roles = [], anims = new Map(), carded = new Set(), pool = () => [], tagsOf = () => [] } = {}) {
  const parts = Boolean(formats.FORMATS[format]?.unit);
  const S = STYLES[style] || STYLES.epico, out = [], recent = [], seen = new Map(), turn = new Map(); let cheered = 0, heard = -9;
  const once = (part, key) => { const k = part + '|' + key; if (seen.has(k)) return false; seen.set(k, true); return true; };
  const other = (part, not) => { const id = part ? pool(part).find(id => !not.includes(id) && !turn.has(id) && images.get(id)?.source?.assetType !== 'IA') : ''; if (!id) return ''; turn.set(id, true); return id; }; // una foto acompaña una sola vez; en el inicio, ninguna se repite
  const moodAt = t => { const m = moments.find(x => t >= x.from - 0.01 && t < x.to - 0.01) || moments.at(-1); return m?.intent === 'silencio' ? 'epica' : MOODS.includes(m?.intent) ? m.intent : 'historia'; };
  for (const [i, x] of items.entries()) {
    const b = x.beat, mood = moodAt((x.from + x.to) / 2), prev = out[i - 1], firstOf = !i || items[i - 1].part !== x.part, image = x.imageId ? images.get(x.imageId) : null, asked = x.extra ? null : b.look?.comp, own = LEGACY[asked] || asked, feel = music.feel(b.text);
    const anim = anims.get(i) || null, told = x.extra || anim ? null : overlays.get(b.id) || null, graphic = image?.source?.assetType === 'LOCAL', portrait = image && image.height > image.width * 1.05, n = b.order + (x.extra ? 1 : 0);
    let ov = told, side = '', quiet = false; const near = [items[i - 1]?.imageId, items[i + 1]?.imageId, out.at(-1)?.side].filter(Boolean);
    const r = parts ? roles[x.part] || null : null, secret = format === 'adivina' && r?.role !== 'cierre' || format === 'top' && r?.role === 'entrada', enter = Boolean(r && !r.cont && firstOf && !carded.has(x.part) && (r.role === 'punto' || r.role === 'entrada' && r.screen?.length && ['dia', 'noticia'].includes(format)) && !ov && !anim);
    let comp;
    if (graphic) comp = 'grafico';
    else if (image) {
      comp = own && COMPS[own]?.photo ? own : ov?.kind === 'jugador' ? 'foto' : x.extra ? 'foto' : ov && BIG.includes(ov.kind) && !['pregunta', 'sello'].includes(ov.kind) ? 'panel' : enter || ov && BIG.includes(ov.kind) ? 'foto' : mood === 'historia' || mood === 'cierre' ? ['izquierda', 'foto', 'derecha', 'pip'][n % 4] : mood === 'tension' ? ['foto', 'pip', 'izquierda'][n % 3] : mood === 'gancho' ? ['foto', 'foto', 'derecha'][n % 3] : mood === 'drama' ? ['foto', 'izquierda', 'foto', 'derecha'][n % 4] : ['foto', 'foto', 'pip'][n % 3];
      if (!own && !ov && !enter && !x.extra && comp === 'foto' && !secret && n % 5 === 3 && !out.slice(-4).some(s => s.comp === 'duo')) comp = 'duo';
      if (comp === 'duo') { side = secret ? '' : other(x.part, [x.imageId, ...near]); if (!side) comp = 'foto'; }
      if (ov?.kind === 'jugador' && image.source?.assetType === 'IA') side = pool(x.part).find(id => images.get(id)?.source?.assetType !== 'IA') || '';
      if (portrait && comp === 'pip' && !own) comp = 'derecha';
    } else {
      // Contigo en cámara siempre hay un marco, y el resto de la pantalla trabaja: el dato, un emblema, una foto o la idea.
      comp = own && framed(own) ? own : frames.choose(mood, recent); recent.push(comp);
      if (ov?.kind === 'jugador') side = pool(x.part).find(id => images.get(id)?.source?.assetType !== 'IA') || '';
      if (!ov && !enter && !anim) {
        const mark = secret ? null : tagsOf(b)[0], text = String(b.text).replace(/\s+/g, ' ').slice(0, 90).replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, ''), key = JSON.stringify(mark);
        if (!x.extra && mark && b.look?.ov !== null && once(x.part, 'grande' + key)) { ov = { kind: 'emblema', ...mark }; once(x.part, key); }
        else if ((x.extra || n % 2 || text.length > 60) && (side = other(x.part, near))) { /* foto de la misma parte */ }
        else if (text && b.look?.ov !== null) { ov = { kind: 'frase', text: text.charAt(0).toUpperCase() + text.slice(1).replace(/\.$/, ''), gold: [...goldOf(b.text)].join(' ') }; quiet = fold(text) === fold(b.text) && !x.extra; }
      }
    }
    // Imagen de impacto: pantalla completa, con golpe. Los dibujos llenan el alto del celular.
    const hero = image?.source?.hero && !anim ? image.source.hero : '', drawn = image?.source?.assetType === 'IA' && !anim, start = !x.part && b.order <= 8;
    if (hero && start && !own && !ov && !enter) comp = 'foto';
    const strike = Boolean(hero && start && comp === 'foto' && !x.extra && !out.at(-1)?.hit);
    if (anim) comp = 'escena';
    const move = hero && start ? 'golpe' : image ? { gancho: 'empuje', tension: 'acercar', drama: 'alejar', epica: 'golpe', cierre: 'alejar', historia: ['acercar', 'pasear', 'alejar'][n % 3] }[mood] : mood === 'tension' || mood === 'drama' ? 'acercar' : '';
    const punch = image ? 1 : { gancho: [1.18, 1, 1.1], epica: [1.14, 1], tension: [1.06, 1.12], drama: [1.1], historia: [1, 1.1, 1.05], cierre: [1, 1.06] }[mood][n % (mood === 'gancho' || mood === 'historia' ? 3 : mood === 'drama' ? 1 : 2)];
    const change = prev && prev.mood !== mood, cut = !i || parts ? '' : mood === 'epica' && change ? 'destello' : firstOf ? mood === 'drama' || style === 'emotivo' ? 'negro' : mood === 'epica' ? 'destello' : 'barrido' : change && mood === 'drama' ? 'negro' : '';
    if (ov?.kind === 'jugador') for (const [t, name] of [['club', ov.team], ['seleccion', ov.country], ['pais', ov.country]]) if (name) once(x.part, JSON.stringify({ t, name }));
    // Emblemas que caen sobre la foto al nombrarlos: cada uno una vez por parte.
    const tags = !image || graphic || anim || secret || x.extra || b.look?.tags === false || ov && BIG.includes(ov.kind) ? [] : tagsOf(b).filter(t => once(x.part, JSON.stringify(t))).slice(0, 2);
    const snd = !x.extra && !anim && i - heard > 5 ? soundFor(b.text) : ''; if (snd) heard = i;
    const joy = mood === 'epica' && feel.epica > 0.9 && cheered < 3 && !ov && !anim && (!parts || !enter && r?.role === 'punto' && r.k === r.of && ['top', 'once', 'record'].includes(format)); if (joy) cheered++;
    out.push({ v: 1, mood, comp, move, force: S.force, punch: Math.round((1 + (punch - 1) * Math.min(1.25, S.force)) * 1000) / 1000, ...(image && !graphic && (parts && !['dia', 'quepaso'].includes(format) ? (yearOf(b.text) || 9999) < 1970 && !enter : isPast(b.text)) ? { old: true } : {}), ...(joy ? { joy: true } : {}), ...(cut ? { cut } : {}), team: teamOf(x.part) || '', bg: x.part % 5, ...(ov ? { ov } : {}), ...(side ? { side } : {}), ...(tags.length ? { tags } : {}), ...(x.extra && image ? { detail: true } : {}), ...(drawn && comp === 'foto' ? { fill: heroes.HEROES[hero]?.full ? 2 : 1 } : {}), ...(strike ? { hit: true } : {}), ...(quiet ? { quiet: true } : {}), ...(snd ? { snd } : {}), ...(anim ? { anim: { ...anim, ...(format === 'adivina' && r?.role !== 'cierre' ? { hide: true } : {}) } } : {}), ...(r?.role ? { fx: { f: format, role: r.role, n: r.n, k: r.k || 0, of: r.of || 0, name: r.role === 'entrada' || r.role === 'cierre' && format === 'adivina' ? '' : r.name, data: r.screen?.[0] || '', ...(format === 'dia' ? { date: roles.find(z => z.role === 'entrada')?.screen?.[0] || '' } : {}), ...(enter ? { enter: true } : {}), ...(format === 'adivina' && r.role !== 'cierre' && image ? { hide: true } : {}), ...(format === 'adivina' && r.role === 'cierre' && image && !out.some(s => s.fx?.reveal) ? { reveal: true } : {}) } } : {}), word: ov?.kind === 'pregunta' ? '' : wordOf(b.text, mood) });
  }
  return out;
}

/** Palabras que se ven en dorado al leerlas: cifras, nombres propios y las que cargan la emoción. */
const DULL = new Set('el la los las un una y o pero si no en de con por para que como cuando donde este esta ese esa su sus yo tu es fue hay puesto numero'.split(' ')), NUMS = /^(?:\+?\d[\d.,]*%?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|cincuenta|cien|mil|millon(?:es)?)$/;
function goldOf(text) {
  const out = new Set(); let start = true;
  for (const raw of String(text || '').split(/\s+/)) {
    const w = frames.plain(raw), bare = raw.replace(/[^\p{L}\d+.,%]/gu, ''), f = w.length > 3 ? music.feel(raw.replace(/[^\p{L}]/gu, '')) : null;
    if (w && !DULL.has(w) && (NUMS.test(fold(bare).replace(/ /g, '')) || /\d/.test(w) || !start && /^\p{Lu}\p{Ll}/u.test(bare) || f && f.drama + f.epica + f.tension > 0.9 || /^(?:nunca|nadie|jamas|imposible|record|historia|mejor|peor)$/.test(w))) out.add(w);
    start = /[.!?…:]["»”')\]]*$/.test(raw);
  }
  return out;
}
/** Sonido de estadio que le va a lo que se cuenta. Siempre bajo la voz. */
const soundFor = text => { const f = fold(text); return /\b(gol|golazo|goles|anoto|marco el)\b/.test(f) ? 'red' : /\b(arbitro|penal|penalti|pitazo|expuls\w*|tarjeta roja|comenzo el partido|final del partido)\b/.test(f) ? 'silbato' : /\b(hinch\w*|aficion\w*|estadio|multitud|grader\w*|ovacion\w*)\b/.test(f) ? 'estadio' : ''; };

/** Escena lista para guardar: solo campos conocidos y textos cortos. */
function clean(s) {
  if (!s || typeof s !== 'object') return undefined;
  const pick = (v, list, d) => list.includes(v) ? v : d, num = (v, a, b, d) => Number.isFinite(Number(v)) ? Math.max(a, Math.min(b, Number(v))) : d;
  const tags = (Array.isArray(s.tags) ? s.tags : []).filter(t => emblems.KINDS[t?.t] && cut(t.name, 40)).slice(0, 2).map(t => ({ t: t.t, name: cut(t.name, 40) }));
  return { v: 1, mood: pick(s.mood, MOODS, 'historia'), comp: pick(LEGACY[s.comp] || s.comp, [...Object.keys(COMPS), 'grafico', ...(stages.placed(s.anim) ? ['escena'] : [])], 'transmision'), move: pick(s.move, ['empuje', 'acercar', 'alejar', 'golpe', 'pasear'], ''), force: num(s.force, 0.3, 2, 1), punch: num(s.punch, 1, 1.4, 1),
    ...(/^[\w-]{1,80}$/.test(s.side || '') ? { side: s.side } : {}), ...(tags.length ? { tags } : {}), ...(s.detail ? { detail: true } : {}), ...(s.quiet ? { quiet: true } : {}), ...([1, 2].includes(s.fill) ? { fill: s.fill } : {}), ...(s.hit ? { hit: true } : {}), ...(['red', 'silbato', 'estadio'].includes(s.snd) ? { snd: s.snd } : {}),
    ...(s.old ? { old: true } : {}), ...(s.joy ? { joy: true } : {}), ...(['destello', 'negro', 'barrido'].includes(s.cut) ? { cut: s.cut } : {}), team: cut(s.team, 40), bg: num(s.bg, 0, 9, 0), ...(overlay(s.ov) ? { ov: overlay(s.ov) } : {}), ...(stages.placed(s.anim) ? { anim: stages.placed(s.anim) } : {}), ...(effect(s.fx) ? { fx: effect(s.fx) } : {}), word: cut(s.word, 30) };
}
/** Parte del formato a la que pertenece un tramo, saneada. */
function effect(x) {
  if (!x || !formats.FORMATS[x.f]?.unit || !['entrada', 'punto', 'cierre'].includes(x.role)) return null; const int = v => Math.max(0, Math.min(99, Math.round(Number(v)) || 0)), plain = (v, n) => cut(v, n).replace(/[<>{}\\]/g, '');
  return { f: x.f, role: x.role, n: int(x.n), k: int(x.k), of: int(x.of), name: plain(x.name, 60), data: plain(x.data, 60), ...(x.date ? { date: plain(x.date, 30) } : {}), ...(x.enter ? { enter: true } : {}), ...(x.hide ? { hide: true } : {}), ...(x.reveal ? { reveal: true } : {}) };
}
/** Overlay saneado, o null si le falta lo esencial. */
function overlay(o) {
  if (!o || !OVERLAYS[o.kind]) return null; const out = { kind: o.kind }, F = FIELDS[o.kind];
  for (const [k, [, max]] of Object.entries(F)) out[k] = cut(o[k], max).replace(/[<>]/g, '');
  if (o.kind === 'linea') { out.years = String(o.years || '').split(',').filter(y => /^\d{4}$/.test(y)).slice(0, 5).join(','); if (/^\d{4}$/.test(out.now) && !out.years.split(',').includes(out.now)) out.years = [...out.years.split(',').filter(Boolean), out.now].sort().slice(0, 5).join(','); }
  if (o.kind === 'video' && o.keep) out.keep = true;
  if (o.kind === 'emblema') { const t = emblems.KINDS[o.t] ? o.t : emblems.kindOf(out.name); out.t = t; if (['pais', 'seleccion'].includes(t)) out.name = emblems.countryOf(out.name) || out.name; } if (o.kind === 'frase') out.gold = cut(o.gold ?? [...goldOf(out.text)].join(' '), 200).replace(/[^\p{L}\d ]/gu, '');
  if (o.kind === 'anillo' && !(parseFloat(out.value.replace(',', '.')) > 0) || o.kind === 'copas' && !(parseInt(out.value, 10) > 0) || o.kind === 'altura' && !/^[12][.,]\d{1,2}$/.test(out.value) || o.kind === 'cifras' && out.items.split(';').filter(x => formats.pair(x)).length < 2) return null;
  const need = { anillo: ['value'], cifras: ['items'], precio: ['value'], altura: ['value'], copas: ['value'], tiempo: ['value'], jugador: ['name'], emblema: ['name'], frase: ['text'], video: ['title'], ficha: ['name'], marcador: ['a', 'b', 'sa', 'sb'], dato: ['value'], linea: ['now', 'years'], anio: ['now'], pregunta: ['text'], puntos: ['items'], lista: ['items'], duelo: ['a', 'b'], barras: ['items'], pasos: ['items'], cancha: [], sello: ['text'] }[o.kind];
  if (o.kind === 'cancha' && !Object.keys(F).some(k => out[k])) return null; if (o.kind === 'barras' && out.items.split(';').filter(x => formats.pair(x)).length < 2) return null; if (o.kind === 'sello' && !/^(MITO|VERDAD|A MEDIAS)$/.test(out.text = out.text.toUpperCase())) return null;
  return need.every(k => out[k]) ? out : null;
}
/** Color del club del que se habla, para el fondo. */
function teamOfText(text) { const t = ' ' + fold(text) + ' ', times = k => t.split(' ' + fold(k) + ' ').length - 1, best = Object.keys(KITS).map(k => [k, times(k)]).sort((a, b) => b[1] - a[1])[0]; return best?.[1] ? best[0] === 'Barcelona' && t.includes(' barcelona sc ') ? 'Barcelona SC' : best[0] : teamIn(text); }

module.exports = { LEGACY, framed, FIGURES, goldOf, BIG, namesFor, formatOverlays, STYLES, MOODS, COMPS, OVERLAYS, FIELDS, PLACES, placesIn, tripOf, headlineOf, graphicOf, overlaysOf, pickOverlays, direct, clean, overlay, teamOfText, yearOf, isPast, fold };
