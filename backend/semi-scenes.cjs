'use strict';
/**
 * Videos semilargos · escenas animadas: qué metáfora va con cada idea, cómo se escribe en el guion y cuándo cambia.
 *
 * En el guion van en una línea que no se lee: «ESCENA: PUERTAS | Mastantuono | Real Madrid | Fiorentina | duda».
 * El último dato es el final. Lo que no está confirmado termina en «duda»: aquí nunca se inventa un resultado.
 * El dibujo está en semi-stage.cjs.
 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawn } = require('node:child_process');
const stage = require('./semi-stage.cjs'), formats = require('./semi-formats.cjs'), { kitOf, teamIn, KITS } = require('./anime-scene.cjs');
const { fold } = formats, cut = (s, n) => String(s ?? '').replace(/[<>{}\\|]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * who: necesita protagonista · n: [mínimo, máximo] de datos · ask: qué es cada dato · num: los datos llevan cifra
 * ends: finales posibles { pick, none, doubt, yes, no } con su nombre · def: el final si el guion no lo dice
 * people: los datos suelen ser personas · tone: fondo · sound: [al empezar, al final]
 */
const S = {
  puertas: { name: 'Puertas', group: 'Fichajes', use: 'busca equipo o tiene varias opciones', who: 1, n: [2, 3], ask: ['Club'], ends: { pick: 'Entra en', none: 'Se cierran todas', doubt: 'Queda la duda' }, def: 'duda', eg: 'PUERTAS | Mastantuono | Real Madrid | Fiorentina | duda', sound: ['whoosh', 'impacto'] },
  iman: { name: 'Imán', group: 'Fichajes', use: 'varios clubes lo atraen', who: 1, n: [1, 3], ask: ['Club'], ends: { pick: 'Se lo lleva', doubt: 'Queda la duda' }, def: 'duda', eg: 'IMAN | Jugador | Club 1 | Club 2 | gana Club 2', sound: ['whoosh', 'impacto'] },
  telefono: { name: 'Teléfono', group: 'Fichajes', use: 'lo llaman o le llegan ofertas', who: 1, n: [1, 4], ask: ['Quién llama'], ends: { pick: 'Contesta a', doubt: 'Queda la duda' }, def: 'duda', eg: 'TELEFONO | Jugador | Club 1 | Club 2 | duda', sound: ['ding', 'pop'] },
  semaforo: { name: 'Semáforo', group: 'Fichajes', use: 'cómo va cada negociación', who: 0, n: [1, 4], ask: ['Nombre y color (rojo, amarillo o verde)'], eg: 'SEMAFORO | Club 1 rojo | Club 2 amarillo | Club 3 verde', sound: ['pop', 'dato'] },
  contrato: { name: 'Contrato', group: 'Fichajes', use: 'firma, renueva o rompe', who: 1, n: [1, 2], ask: ['Club', 'Detalle'], ends: { yes: 'Firma', no: 'Se rompe', doubt: 'Sin firmar' }, def: 'duda', eg: 'CONTRATO | Jugador | Club | hasta 2030 | si', sound: ['fx-papel', 'impacto'] },
  subasta: { name: 'Subasta', group: 'Fichajes', use: 'ofertas que suben de precio', who: 1, num: 1, n: [2, 4], ask: ['Club y oferta'], ends: { pick: 'Gana', doubt: 'Queda la duda' }, def: 'duda', eg: 'SUBASTA | Jugador | Chelsea 40 M | PSG 60 M | gana PSG', sound: ['dato', 'impacto'] },
  ajedrez: { name: 'Ajedrez', group: 'Fichajes', use: 'una estrategia para ganarlo', who: 1, n: [1, 3], ask: ['Quién mueve'], ends: { pick: 'Da jaque', none: 'Nadie da jaque', doubt: 'La partida sigue' }, def: 'duda', eg: 'AJEDREZ | Jugador | Club 1 | Club 2 | gana Club 1', sound: ['pop', 'impacto'] },
  avion: { name: 'Maleta y avión', group: 'Fichajes', use: 'se va de un club o país a otro', who: 1, n: [2, 2], ask: ['Desde', 'Hasta'], tone: 'cielo', eg: 'AVION | Jugador | River Plate | Real Madrid', sound: ['whoosh', 'pop'] },
  rompecabezas: { name: 'Rompecabezas', group: 'Fichajes', use: 'es la pieza que le falta a un equipo', who: 1, n: [1, 1], ask: ['Equipo'], ends: { yes: 'Encaja', no: 'No encaja', doubt: 'Queda la duda' }, def: 'duda', eg: 'ROMPECABEZAS | Jugador | Equipo | si', sound: ['whoosh', 'pop'] },
  cruce: { name: 'Cruce de caminos', group: 'Fichajes', use: 'una decisión difícil entre dos', idea: 1, who: 1, n: [2, 2], ask: ['Camino'], ends: { pick: 'Elige', doubt: 'Queda la duda' }, def: 'duda', eg: 'CRUCE | Jugador | Quedarse | Irse | duda', sound: ['whoosh', 'pop'] },
  escalera: { name: 'Escalera', group: 'Carrera', use: 'un ascenso paso a paso', idea: 1, who: 1, n: [2, 4], ask: ['Escalón'], eg: 'ESCALERA | Jugador | Cantera | Primer equipo | Selección', sound: ['pop', 'dato'] },
  montana: { name: 'Montaña', group: 'Carrera', use: 'llega a la cima con sus logros', idea: 1, who: 1, n: [2, 4], ask: ['Bandera'], tone: 'cielo', eg: 'MONTAÑA | Jugador | Liga | Champions | Mundial', sound: ['whoosh', 'dato'] },
  arbol: { name: 'Semilla y árbol', group: 'Carrera', use: 'de la cantera a figura', idea: 1, who: 1, n: [2, 4], ask: ['Etapa'], tone: 'cielo', eg: 'ARBOL | Jugador | Cantera | Debut | Figura', sound: ['pop', 'ding'] },
  caida: { name: 'Caída', group: 'Carrera', use: 'mala racha, lesión o descenso', who: 1, n: [1, 2], ask: ['Lo más alto', 'Lo que lo hizo caer'], tone: 'noche', eg: 'CAIDA | Jugador | Mejor momento | La lesión', sound: ['whoosh', 'impacto'] },
  fenix: { name: 'Ave fénix', group: 'Carrera', use: 'vuelve después de caer', who: 1, n: [1, 2], ask: ['La caída', 'El regreso'], tone: 'fuego', eg: 'FENIX | Jugador | La lesión | Volvió campeón', sound: ['whoosh', 'cinematico'] },
  bateria: { name: 'Batería', group: 'Carrera', use: 'forma física, edad o energía', who: 1, num: 1, n: [1, 3], ask: ['Qué se mide', 'Desde (%)', 'Hasta (%)'], eg: 'BATERIA | Jugador | Forma física | 100 | 30', sound: ['pop', 'dato'] },
  maletas: { name: 'Maletas', group: 'Carrera', use: 'pasó por muchos clubes', who: 1, n: [2, 4], ask: ['Club'], eg: 'MALETAS | Jugador | Club 1 | Club 2 | Club 3', sound: ['pop', 'pop'] },
  trono: { name: 'Trono', group: 'Carrera', use: 'el mejor, o quién hereda el puesto', who: 0, people: 1, n: [2, 2], ask: ['Quién está', 'Quién llega'], ends: { pick: 'Se queda con el trono', doubt: 'Queda la duda' }, def: 'duda', eg: 'TRONO | Messi | Lamine Yamal | duda', sound: ['whoosh', 'cinematico'] },
  balanza: { name: 'Balanza', group: 'Rivalidad', use: 'poner dos cosas en comparación', who: 0, num: 1, people: 1, n: [2, 2], ask: ['Lado y dato'], ends: { pick: 'Pesa más', doubt: 'Parejo' }, eg: 'BALANZA | Messi 8 | Cristiano 5', sound: ['pop', 'impacto'] },
  cuerda: { name: 'Cuerda', group: 'Rivalidad', use: 'dos equipos que tiran y uno cede', who: 0, people: 1, n: [2, 2], ask: ['Lado'], ends: { pick: 'Gana', doubt: 'Nadie cede' }, def: 'duda', eg: 'CUERDA | Equipo 1 | Equipo 2 | gana Equipo 2', sound: ['whoosh', 'impacto'] },
  ring: { name: 'Ring', group: 'Rivalidad', use: 'el cara a cara antes de un duelo', who: 0, num: 1, people: 1, n: [2, 2], ask: ['Rival'], ends: { pick: 'Gana', doubt: 'Sin ganador' }, def: 'duda', eg: 'RING | Boca Juniors | River Plate', sound: ['whoosh', 'impacto'] },
  carrera: { name: 'Carrera', group: 'Rivalidad', use: 'quién llega primero a algo', who: 0, num: 1, people: 1, n: [2, 4], ask: ['Corredor'], ends: { pick: 'Gana', doubt: 'Final abierto' }, def: 'duda', eg: 'CARRERA | Haaland | Mbappé | Kane | gana Haaland', sound: ['whoosh', 'multitud'] },
  goliat: { name: 'David y Goliat', group: 'Rivalidad', use: 'el pequeño contra el gigante', who: 0, people: 1, n: [2, 2], ask: ['El pequeño', 'El gigante'], ends: { pick: 'Gana', doubt: 'Queda la duda' }, def: 'duda', tone: 'noche', eg: 'GOLIAT | Equipo pequeño | Gigante | gana Equipo pequeño', sound: ['whoosh', 'impacto'] },
  termometro: { name: 'Termómetro', group: 'Rivalidad', use: 'la presión o la polémica sube', idea: 1, who: 0, n: [1, 4], ask: ['Nivel'], tone: 'fuego', eg: 'TERMOMETRO | Silbidos | Protestas | Crisis total', sound: ['pop', 'dato'] },
  terremoto: { name: 'Terremoto', group: 'Rivalidad', use: 'un resultado que lo cambia todo', who: 0, num: 1, n: [1, 4], ask: ['Titular corto', 'Equipo'], tone: 'noche', eg: 'TERREMOTO | 7 a 1 en casa | Alemania | Brasil', sound: ['impacto', 'cinematico'] },
  muro: { name: 'Muro', group: 'Datos', use: 'un récord o rival casi imposible', who: 1, num: 1, n: [1, 2], ask: ['La marca', 'Detalle'], ends: { yes: 'Lo rompe', no: 'El muro resiste' }, def: 'no', eg: 'MURO | Haaland | 91 goles | no', sound: ['whoosh', 'impacto'] },
  monedas: { name: 'Torre de monedas', group: 'Datos', use: 'comparar precios o sueldos', who: 0, num: 1, people: 1, n: [2, 4], ask: ['Nombre y cifra'], eg: 'MONEDAS | Neymar 222 M | Mbappé 180 M', sound: ['dato', 'dato'] },
  vitrina: { name: 'Vitrina', group: 'Datos', use: 'los trofeos, uno por uno', who: 1, num: 1, n: [1, 4], ask: ['Trofeo y cantidad'], eg: 'VITRINA | Jugador | Champions 3 | Mundial 1', sound: ['ding', 'dato'] },
  reloj: { name: 'Reloj', group: 'Datos', use: 'último minuto o plazo que se acaba', who: 0, n: [1, 2], ask: ['Qué se acaba', 'Qué pasa al final'], tone: 'noche', eg: 'RELOJ | Último minuto | Gol de Ramos', sound: ['redoble', 'impacto'] },
  domino: { name: 'Dominó', group: 'Datos', use: 'una causa y sus consecuencias', idea: 1, who: 0, n: [2, 4], ask: ['Lo que cae'], eg: 'DOMINO | La lesión | Pierde el puesto | Lo venden', sound: ['pop', 'impacto'] },
  maquina: { name: 'Máquina del tiempo', group: 'Datos', use: 'viajar a otra época', who: 0, num: 1, n: [2, 3], ask: ['Año de salida', 'Año de llegada', 'Qué pasó'], tone: 'noche', eg: 'MAQUINA | 2026 | 1986 | El gol del siglo', sound: ['cinematico', 'impacto'] },
  caja: { name: 'Caja fuerte', group: 'Misterio', use: 'un secreto que se revela', who: 0, n: [1, 2], ask: ['El secreto', 'La pregunta'], tone: 'noche', eg: 'CAJA | Jugó lesionado | ¿Qué escondía?', sound: ['redoble', 'cinematico'] },
  lupa: { name: 'Lupa', group: 'Misterio', use: 'un detalle que nadie vio', who: 0, n: [1, 2], ask: ['El detalle', 'Dónde'], eg: 'LUPA | Tenía 16 años | El acta del partido', sound: ['whoosh', 'ding'] },
  expediente: { name: 'Expediente', group: 'Misterio', use: 'reunir pistas de un caso', who: 1, n: [2, 3], ask: ['Pista'], ends: { yes: 'Caso cerrado', no: 'Sin resolver' }, def: 'no', eg: 'EXPEDIENTE | Jugador | Pista 1 | Pista 2 | no', sound: ['fx-papel', 'impacto'] }
};
const KEYS = Object.keys(S), ALIAS = { avion: ['maleta', 'maleta y avion', 'viaje'], cruce: ['cruce de caminos', 'camino', 'caminos'], fenix: ['ave fenix'], goliat: ['david y goliat', 'david'], monedas: ['torre de monedas', 'moneda'], caja: ['caja fuerte'], maquina: ['maquina del tiempo'], arbol: ['semilla y arbol', 'semilla'], maletas: ['maletas acumuladas'], puertas: ['puerta', 'tres puertas'], ajedrez: ['tablero'], domino: ['fichas de domino'] };
const byName = new Map(KEYS.flatMap(k => [[k, k], [fold(S[k].name), k], ...(ALIAS[k] || []).map(a => [a, k])]));
const keyOf = name => byName.get(fold(name)) || byName.get(fold(name).replace(/^(la|el|los|las|un|una) /, '')) || null;

// Colores de más clubes: los que faltaban para fichajes (sin escudos ni marcas).
const MORE = { Fiorentina: ['#5b2d90', '#ffffff'], Atalanta: ['#1d5fb0', '#16161d'], Lazio: ['#8fcaf0', '#ffffff'], Bologna: ['#a3202e', '#1a2f5a'], Torino: ['#8a1e2d', '#ffffff'], Como: ['#1c4c9e', '#ffffff'], Newcastle: ['#16161d', '#ffffff'], 'Aston Villa': ['#7a1f3d', '#95bfe5'], Everton: ['#1c4a9e', '#ffffff'], Brighton: ['#1f5fc0', '#ffffff'], 'Nottingham Forest': ['#d0202c', '#ffffff'], 'Leicester City': ['#1b4fa8', '#fdbe11'], Leicester: ['#1b4fa8', '#fdbe11'], Wolverhampton: ['#fdb913', '#16161d'], 'Crystal Palace': ['#1b458f', '#c4122e'], Bournemouth: ['#c8102e', '#16161d'], Sevilla: ['#ffffff', '#d0121f'], Valencia: ['#ffffff', '#16161d'], Betis: ['#0b8a4a', '#ffffff'], 'Real Betis': ['#0b8a4a', '#ffffff'], Villarreal: ['#fde100', '#1c4a9e'], 'Real Sociedad': ['#1b5fb0', '#ffffff'], 'Athletic Club': ['#d0121f', '#ffffff'], Girona: ['#d0121f', '#ffffff'], 'Bayer Leverkusen': ['#e32221', '#16161d'], 'RB Leipzig': ['#ffffff', '#dd0741'], Marsella: ['#ffffff', '#2faee0'], Lyon: ['#ffffff', '#1b3f94'], Monaco: ['#e3202c', '#ffffff'], 'Mónaco': ['#e3202c', '#ffffff'], Lille: ['#d0121f', '#1b2a5c'], Benfica: ['#e3202c', '#ffffff'], Porto: ['#1b4fa8', '#ffffff'], Sporting: ['#0b8a4a', '#ffffff'], PSV: ['#e3202c', '#ffffff'], Feyenoord: ['#e3202c', '#16161d'], Galatasaray: ['#a3202e', '#fdb913'], 'Fenerbahçe': ['#fde100', '#1b2a5c'], Besiktas: ['#16161d', '#ffffff'], 'Al Hilal': ['#1b4fa8', '#ffffff'], 'Al Ittihad': ['#fdd116', '#16161d'], 'Al Ahli': ['#0b8a4a', '#ffffff'], Racing: ['#7cc4ee', '#ffffff'], 'Independiente': ['#d0121f', '#ffffff'], 'San Lorenzo': ['#1b3f94', '#d0121f'], Estudiantes: ['#d0121f', '#ffffff'], 'Vélez': ['#ffffff', '#1b4fa8'], 'São Paulo': ['#ffffff', '#d0121f'], 'Fluminense': ['#7a1f3d', '#0b7a4a'], Botafogo: ['#16161d', '#ffffff'], Gremio: ['#2f9fe0', '#16161d'], Cruzeiro: ['#1b4fa8', '#ffffff'], 'Atlético Mineiro': ['#16161d', '#ffffff'], 'Colo-Colo': ['#ffffff', '#16161d'], 'Peñarol': ['#fdd116', '#16161d'], Nacional: ['#ffffff', '#1b3f94'], 'Atlético Nacional': ['#0b8a4a', '#ffffff'], 'América de Cali': ['#d0121f', '#ffffff'], Millonarios: ['#1b4fa8', '#ffffff'], Aucas: ['#fdd116', '#d0121f'], 'El Nacional': ['#d0121f', '#1b4fa8'], 'Deportivo Cuenca': ['#d0121f', '#fdd116'], 'América': ['#fdd116', '#1b2a5c'], Chivas: ['#d0121f', '#ffffff'], Tigres: ['#fdb913', '#1b4fa8'], Monterrey: ['#1b2a5c', '#ffffff'], 'Cruz Azul': ['#1b4fa8', '#ffffff'] };
const moreIndex = new Map(Object.keys(MORE).map(k => [fold(k), k])), NEUTRAL = [['#2b6fd6', '#ffffff'], ['#d6402b', '#ffffff'], ['#1f9d6b', '#ffffff'], ['#e08a1e', '#20243c']];
/** Club (o selección) por su nombre exacto. */
const clubOf = name => { const f = fold(name).replace(/^(el|la|los) /, ''), more = moreIndex.get(f); return kitOf(name) || kitOf(f) || (more ? MORE[more] : null); };
const allClubs = [...Object.keys(KITS), ...Object.keys(MORE)].map(n => [fold(n), n]).sort((a, b) => b[0].length - a[0].length);
/** Clubes nombrados en un texto, en el orden en que se dicen. `Nacional`, `Independiente`… solo si no son parte de otro. */
function clubsIn(value) {
  let t = ' ' + fold(value) + ' '; const out = [], loose = /^(nacional|independiente|america|racing|como|sporting|estudiantes|monaco|porto|inter|roma)$/; for (const [f, name] of allClubs) { let i; while ((i = t.indexOf(' ' + f + ' ')) >= 0) { const said = new RegExp('(?<![\\p{L}])' + name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[-\s]/g, '[-\\s]') + '(?![\\p{L}])', 'u').test(String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')); t = t.slice(0, i + 1) + '#'.repeat(f.length) + t.slice(i + 1 + f.length); if (!loose.test(f) || said) out.push([i, name]); } }
  return [...new Set(out.sort((a, b) => a[0] - b[0]).map(x => x[1]))];
}
const NOT = /\b(copa|mundial|champions|league|liga|real|balon|bota|premier|serie|san|santa|estadio|europa|supercopa|eurocopa|libertadores|sudamericana|juegos|estados|costa|gran|nueva|rio|buenos|sao|selecci\w+|club|deportivo|atletico|manchester|como|cuando|pero|donde|hoy|ese|esa|este|esta|las|los)\b/;
/** Personas nombradas con nombre y apellido. */
const peopleIn = value => [...String(value).matchAll(/(?<![\p{L}])\p{Lu}[\p{Ll}'’]+(?:\s(?:de\s|del\s|la\s|di\s|van\s|der\s|dos\s|da\s)*\p{Lu}[\p{L}'’]+){1,2}/gu)].map(m => m[0]).filter(n => !NOT.test(fold(n)) && !clubOf(n) && !clubsIn(n).length);

// ── Datos ──────────────────────────────────────────────────────────────────
const VALUE = /^(.*?\p{L}.*?)\s+(\d[\d.,]*\s*(?:%|M€|M|K|€|millones|mill\.?|mil)?)$/iu, FIRST = /^(\d[\d.,]*\s*%?)(?:\s+(.+))?$/, LIGHT = /\s*[:(–-]?\s*\b(rojo|roja|amarillo|amarilla|verde)\)?$/i;
function readItem(kind, raw, i) {
  const name = cut(raw, 46), out = { name, value: 0, label: '' };
  if (kind === 'semaforo') { const m = LIGHT.exec(name); if (m) { out.name = name.slice(0, m.index).trim() || name; out.light = { r: 'rojo', a: 'amarillo', v: 'verde' }[m[1][0].toLowerCase()]; } }
  else if (S[kind].num) { const m = VALUE.exec(name), f = FIRST.exec(name); if (f) { out.label = f[1].trim(); out.value = formats.num(f[1]); } else if (m && !(kind === 'terremoto' && !i) && !(kind === 'muro' && i)) { out.name = m[1].replace(/[:=]$/, '').trim(); out.label = m[2].trim(); out.value = formats.num(m[2]) * (/mill|M/.test(m[2]) ? 1e6 : /mil|K/i.test(m[2]) ? 1e3 : 1); if (out.value >= 1e6) out.value /= 1e6; } }
  const club = clubOf(out.name); out.colors = club || NEUTRAL[i % NEUTRAL.length]; if (S[kind].idea && !club) out.idea = String(i + 1); out.person = Boolean(S[kind].people && !club && /^\p{Lu}/u.test(out.name)); return out;
}
/** Escena saneada, o null si no se puede dibujar. `end`: 'duda' | 'nadie' | 'si' | 'no' | número de dato ('1'…). */
function clean(a) {
  if (!a || !Object.hasOwn(S, a.kind)) return null; const d = S[a.kind], items = (Array.isArray(a.items) ? a.items : String(a.items || '').split(';')).map(x => cut(x, 46)).filter(Boolean).slice(0, d.n[1]), who = cut(a.who, 40); if (items.length < d.n[0] || d.who && !who) return null;
  if (a.kind === 'maquina' && !items.slice(0, 2).every(y => /^\d{4}$/.test(y))) return null; if (a.kind === 'monedas' && !items.some(x => readItem('monedas', x, 0).value)) return null;
  const e = d.ends || {}, ok = v => v === 'duda' && e.doubt || v === 'nadie' && e.none || v === 'si' && e.yes || v === 'no' && e.no || e.pick && /^[1-4]$/.test(v) && Number(v) <= items.length; let end = ok(String(a.end)) ? String(a.end) : d.ends ? d.def || '' : '';
  if (a.kind === 'balanza' && !end) { const [x, y] = items.map((v, i) => readItem('balanza', v, i).value); end = x === y ? 'duda' : x > y ? '1' : '2'; }
  return { kind: a.kind, who, items, end };
}
/** «PUERTAS | Mastantuono | Real Madrid | Fiorentina | gana Fiorentina» → escena. */
function parse(value) {
  const f = String(value || '').split('|').map(x => cut(x, 60)).filter(Boolean), kind = keyOf(f[0]); if (!kind) return null; const d = S[kind], rest = f.slice(1); let end = '';
  if (d.ends && rest.length > d.n[0] + (d.who ? 1 : 0) - 0) { const t = fold(rest.at(-1)), pick = /^(?:gana|abre|elige|se abre|contesta a|firma con|entra en|jaque de)\s+(.+)$/.exec(t); const names = rest.slice(d.who ? 1 : 0, -1).map(fold), word = pick?.[1]; if (pick) { const same = n => n === word ? 99 : (n.startsWith(word) || word.startsWith(n) ? 10 : 0) + word.split(' ').filter(w => w.length > 2 && n.split(' ').includes(w)).length, best = Math.max(...names.map(same)), i = best && names.filter(n => same(n) === best).length === 1 ? names.findIndex(n => same(n) === best) : -1; end = i >= 0 ? String(i + 1) : 'duda'; } else if (/^(duda|queda la duda|empate|abierto)$/.test(t)) end = 'duda'; else if (/^(nadie|ninguno|ninguna|se cierran)$/.test(t)) end = 'nadie'; else if (/^(si|encaja|firma|lo rompe|cerrado|caso cerrado)$/.test(t)) end = 'si'; else if (/^(no|no encaja|se rompe|resiste|sin resolver)$/.test(t)) end = 'no'; if (end) rest.pop(); }
  return clean({ kind, who: d.who ? rest.shift() : '', items: rest, end });
}
const SCENE = /^[\s*_>\[-]*ESCENA\s*[:·]\s*(.+?)[\s*_\]]*$/i, sceneOf = l => { const m = SCENE.exec(l); return m ? m[1].split('|').map(x => cut(x, 60)).filter(Boolean).join(' | ') : null; };
/** Vuelve a escribirla como línea del guion. */
const write = a => [S[a.kind].name.toUpperCase(), ...(S[a.kind].who ? [a.who] : []), ...a.items, ...(a.end ? [/^\d$/.test(a.end) ? 'gana ' + a.items[a.end - 1] : a.end] : [])].join(' | ');

// ── Sugerir una escena por lo que se dice ──────────────────────────────────
/** Solo cuando la frase trae todo lo necesario. `text`: la frase y la siguiente; `who`: de quién se habla. */
function suggest(text, who) {
  const f = fold(text), clubs = clubsIn(text), named = peopleIn(text), hero = named[0] || who || '', short = hero.split(' ').length > 2 ? hero.split(' ').slice(-2).join(' ') : hero, make = (kind, items, end) => clean({ kind, who: short, items, end });
  if (hero && clubs.length >= 3 && /\b(paso por|jugo en|vistio las camisetas|recorrio)\b/.test(f)) return make('maletas', clubs.slice(0, 4));
  if (hero && clubs.length === 2 && /\b(paso|se fue|llego|viajo|dejo|cambio|salto|traspas\w+|fich\w+)\b/.test(f) && /\b(?:del?|desde el|desde la|dejo (?:el|al|la))\b.*\b(?:al?|hacia el|por el|para ir al)\b/.test(f)) return make('avion', clubs);
  if (hero && clubs.length >= 2 && /\b(llam(?:o|aron|an|a)|llamadas?|telefono)\b/.test(f)) return make('telefono', clubs.slice(0, 4), 'duda');
  if (hero && clubs.length >= 2 && /\b(ofertas?|opciones|pretend\w+|interesad\w+|interes de|lo (?:quieren?|buscan?|siguen?)|suena (?:para|en)|destinos?|sin (?:equipo|club)|busca (?:club|equipo)|podria (?:ir|llegar|fichar))\b/.test(f)) return make('puertas', clubs.slice(0, 3), 'duda');
  if (named.length >= 2 && /\b(hereder\w+|sucesor\w*|el nuevo rey|corona)\b/.test(f)) return clean({ kind: 'trono', items: [named[1], named[0]], end: 'duda' });
  const mark = /\b(\d{2,4}) (goles|partidos|titulos|asistencias|anos)\b/.exec(f); if (hero && mark && /\b(nadie (?:ha|pudo|podra|logro)|imposible de (?:romper|superar|igualar))\b/.test(f)) return make('muro', [mark[1] + ' ' + mark[2].replace('titulos', 'títulos').replace('anos', 'años')], 'no');
  if (hero && /\b(volvio|regreso|resurgio|renacio)\b/.test(f) && /\b(lesion\w*|retir\w+|operaci\w+|olvid\w+)\b/.test(f)) return make('fenix', [/lesion|operaci/.test(f) ? 'La lesión' : 'El olvido', 'El regreso']);
  if (hero && /\b(se lesiono|se rompio (?:la rodilla|el ligamento|los ligamentos)|grave lesion|lesion grave|toco fondo|mala racha)\b/.test(f)) return make('caida', ['Su mejor momento', /racha/.test(f) ? 'Mala racha' : /fondo/.test(f) ? 'Tocó fondo' : 'La lesión']);
  const min = /\bminuto (9\d|1[12]\d)\b/.exec(f); if (min || /\bultimo minuto\b/.test(f)) return clean({ kind: 'reloj', items: [min ? 'Minuto ' + min[1] : 'Último minuto'] });
  if (/\bcontrato\b.*\b(termina|vence|acaba|terminaba|vencia)\b|\b(termina|vence|acaba)\b.*\bcontrato\b/.test(f)) return clean({ kind: 'reloj', items: ['Fin del contrato'] });
  return null;
}
/** La misma idea con otra imagen, si la del video anterior fue esa. */
const SWAP = { puertas: 'iman', iman: 'telefono', telefono: 'puertas' }, vary = (a, used) => { let k = a.kind; for (let i = 0; i < 3 && used.includes(k) && SWAP[k]; i++) k = SWAP[k]; return k === a.kind ? a : clean({ ...a, kind: k }) || a; };

/** Escenas que mejor le van a cada formato, para el texto de la IA. */
const FOR = { historia: ['escalera', 'cruce', 'caida', 'fenix', 'avion', 'muro', 'domino', 'reloj', 'maquina', 'goliat', 'maletas', 'contrato'], top: ['vitrina', 'montana', 'muro', 'escalera', 'fenix', 'goliat', 'reloj', 'balanza', 'maletas', 'termometro'], curiosidades: ['caja', 'lupa', 'maquina', 'reloj', 'domino', 'monedas', 'goliat', 'terremoto', 'muro', 'expediente'], comparacion: ['cuerda', 'carrera', 'ring', 'montana', 'trono', 'balanza', 'vitrina', 'monedas'], record: ['muro', 'carrera', 'montana', 'maquina', 'termometro', 'vitrina', 'escalera', 'goliat'], explicacion: ['domino', 'semaforo', 'carrera', 'escalera', 'reloj', 'balanza', 'termometro', 'rompecabezas'], dia: ['maquina', 'reloj', 'terremoto', 'goliat', 'contrato', 'avion', 'domino', 'caja'], noticia: ['puertas', 'semaforo', 'telefono', 'contrato', 'iman', 'subasta', 'cruce', 'ajedrez', 'avion', 'rompecabezas', 'reloj', 'monedas'], once: ['rompecabezas', 'muro', 'vitrina', 'montana', 'trono', 'escalera', 'balanza'], quepaso: ['caida', 'bateria', 'maletas', 'fenix', 'expediente', 'cruce', 'arbol', 'montana', 'maquina', 'domino'], mito: ['lupa', 'caja', 'expediente', 'maquina', 'balanza', 'terremoto', 'domino'], adivina: [] };
/** Líneas para el prompt. `used`: escenas del video anterior, que se dejan descansar. */
function guide(format, used = []) {
  const list = (FOR[format] || FOR.historia).filter(k => !used.includes(k)).slice(0, 8); if (!list.length) return [];
  return ['ESCENAS ANIMADAS:', '- Son dibujos que representan una idea. Usa de 2 a 3 en todo el guion, como mucho una por sección, todas distintas y solo donde de verdad ayuden a entender.', '- Van en una línea propia, justo antes de la frase que representan. Esa línea no se lee. Escríbela así: ESCENA: NOMBRE | dato | dato', '- Los datos son cortos (hasta 28 letras) y tienen que nombrarse en esa frase o en la siguiente.', '- El último dato es el final: «gana X», «si», «no» o «duda». Si no está confirmado, pon siempre «duda».', '- Elige entre estas:', ...list.map(k => '  ESCENA: ' + S[k].eg + '   (' + S[k].use + ')')];
}

// ── Tiempos ────────────────────────────────────────────────────────────────
const LENGTH = { min: 2.6, best: 4.6, max: 7.5 };
/** Momento (en segundos de la escena) en que se nombra cada dato. `said`: [{ w, t }] palabras de la escena. */
function cuesOf(items, said, span) {
  const hi = Math.max(0.9, span - 1.35), found = items.map(name => { const keys = fold(name).split(' ').filter(w => w.length > 3 && !/^(real|club|atletico|deportivo|mejor|gran|para)$/.test(w) || /^\d+$/.test(w)), all = keys.length ? keys : fold(name).split(' '); return said.find(x => all.includes(x.w) || all.some(k => k.length > 5 && x.w.startsWith(k.slice(0, 6))))?.t ?? null; }), n = items.length;
  let out = found.map((t, i) => t === null ? null : Math.max(0.45, Math.min(hi, t - 0.05)));
  // Lo que no se nombra se reparte entre lo que sí.
  for (let i = 0; i < n; i++) if (out[i] === null) { const a = i ? out[i - 1] : 0.15, j = out.findIndex((v, z) => z > i && v !== null && v > a), b = j < 0 ? hi + (hi - a) / (n - i) * 0.4 : out[j]; out[i] = a + (b - a) / ((j < 0 ? n : j) - i + 1); }
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] + 0.32); if (out.at(-1) > hi + 0.01) out = out.map((_, i) => 0.5 + (hi - 0.5) * (n === 1 ? 0.4 : i / (n - 1)));
  return out.map(v => Math.round(v * 100) / 100);
}
const endOf = (cues, span) => Math.round(Math.max(0.9, Math.min(span - 0.95, Math.max((cues.at(-1) || 0) + 0.55, span * 0.6))) * 100) / 100;

/**
 * Coloca las escenas en el montaje. `list`: tramos en orden [{ beat, part, from, to }]; `asked`: por parte, lo que pide el guion;
 * `said(part)`: palabras con su segundo; `keep`: ids donde no puede ir nada (la entrada de un puesto).
 * Devuelve Map índice de tramo → { ...escena, at, span, cues, endAt, first }.
 */
function place(list, { asked = [], said, keep = new Set(), avoid = new Set(), hero = () => '', used = [], auto = true, max = 3 }) {
  const out = new Map(), taken = new Set(), removed = new Set(list.filter(x => x.beat.look?.anim === null).map(x => x.part)), free = i => list[i] && !taken.has(i) && !keep.has(list[i].beat.id) && !list[i].beat.look?.ov && list[i].beat.look?.anim !== null;
  const lay = (a, start, mine = false) => {
    if (!a || !(free(start) || mine && !taken.has(start))) return false; let i = start, j = start; const part = list[start].part, len = () => list[j].to - list[i].from, ok = k => free(k) && list[k].part === part && !(list[k].beat.look?.anim && list[k].beat.id !== list[start].beat.id);
    while (len() < LENGTH.best && ok(j + 1) && list[j + 1].to - list[i].from <= LENGTH.max) j++; // Si el último dato se nombra justo al final, espera una frase más para que se vea el desenlace.
    const names = new Set(fold(a.items.at(-1)).split(' ').filter(w => w.length > 3)), late = () => said(part).filter(x => names.has(x.w) && x.t >= list[i].from && x.t < list[j].to).some(x => list[j].to - x.t < 1.5); if (late() && ok(j + 1) && list[j + 1].to - list[i].from <= LENGTH.max + 1.5) j++;
    while (len() < LENGTH.min && i > 0 && ok(i - 1)) i--; if (len() < 1.8) return false;
    const from = list[i].from, span = Math.round(len() * 100) / 100, words = said(part).filter(x => x.t >= from - 0.05 && x.t < from + span).map(x => ({ w: x.w, t: x.t - from })), cues = cuesOf(a.items, words, span), endAt = endOf(cues, span);
    for (let k = i; k <= j; k++) { taken.add(k); out.set(k, { ...a, at: Math.round((list[k].from - from) * 100) / 100, span, cues, endAt, ...(k === i ? { first: true } : {}) }); } return true;
  };
  // 1. Las que pusiste a mano.
  list.forEach((x, i) => { if (x.beat.look?.anim && (!i || list[i - 1].beat.id !== x.beat.id) && !taken.has(i)) lay(clean(x.beat.look.anim), i, true); });
  // 2. Las del guion: donde más se nombran sus datos.
  const words = a => new Set(fold([a.who, ...a.items].join(' ')).split(' ').filter(w => w.length > 3 || /^\d+$/.test(w)));
  asked.forEach((a, part) => { if (!a || removed.has(part) || list.some((x, i) => x.part === part && out.has(i))) return; const mine = list.map((x, i) => x.part === part && free(i) ? i : -1).filter(i => i >= 0); if (!mine.length) return; const W = words(a), hit = i => list[i]?.part === part ? fold(list[i].beat.text).split(' ').filter(w => W.has(w)).length : 0, score = i => (hit(i) ? 0.5 : 0) + hit(i) + hit(i + 1) * 0.8; const best = [...mine].sort((x, y) => score(y) - score(x) || x - y); (score(best[0]) ? best : [mine[Math.floor(mine.length / 3)], ...mine]).some(i => lay(a, i)); });
  // 3. Si el guion no trae ninguna, las que la frase permite sin inventar nada.
  if (auto && !asked.some(Boolean)) { const kinds = new Set([...out.values()].map(a => a.kind)); let n = kinds.size, last = -9; const parts = new Set([...out.keys()].map(i => list[i].part)); for (let i = 1; i < list.length - 1 && n < max; i++) { const x = list[i]; if (!free(i) || avoid.has(x.beat.id) || removed.has(x.part) || parts.has(x.part) && list.filter(z => z.part === x.part).length < 9 || i - last < 4 || x.beat.id === list[i - 1].beat.id) continue; const pair = k => list[k].beat.text + (list[k + 1]?.part === list[k].part ? ' ' + list[k + 1].beat.text : ''); let a = suggest(pair(i), hero(x)); if (!a) continue;
      // Si la idea empieza en la frase siguiente, la escena espera a esa frase.
      if (list[i + 1]?.part === x.part && free(i + 1) && !suggest(x.beat.text, hero(x)) && suggest(pair(i + 1), hero(list[i + 1]))?.kind === a.kind && !clubsIn(x.beat.text).length) continue; a = vary(a, used); if (kinds.has(a.kind)) continue; if (lay(a, i)) { kinds.add(a.kind); parts.add(x.part); n++; last = i; } } }
  return out;
}
/** Escena ya colocada, saneada para guardar en el montaje. */
function placed(a) { const c = clean(a); if (!c) return null; const num = (v, lo, hi, d) => Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d, span = num(a.span, 1, 12, 4); return { ...c, at: num(a.at, 0, span, 0), span, cues: c.items.map((_, i) => num(a.cues?.[i], 0, span, 0.5 + i * 0.5)), endAt: num(a.endAt, 0.5, span, span * 0.7), ...(a.first ? { first: true } : {}), ...(a.hide ? { hide: true } : {}) }; }
const soundsOf = a => { if (!a?.first) return []; const [x, y] = S[a.kind].sound, vol = { whoosh: 0.2, pop: 0.2, dato: 0.28, ding: 0.18, impacto: 0.26, cinematico: 0.2, redoble: 0.16, multitud: 0.16, 'fx-papel': 0.28 }, end = a.endAt; return [{ name: x, volume: vol[x] }, ...(['puertas', 'iman', 'telefono', 'escalera', 'montana', 'maletas', 'vitrina', 'semaforo', 'domino', 'subasta', 'termometro'].includes(a.kind) ? a.cues.map(t => ({ name: 'pop', volume: 0.17, delay: t })) : []), { name: a.end === 'duda' ? 'dato' : y, volume: a.end === 'duda' ? 0.26 : vol[y], delay: end, length: 1.6 }].filter(s => s.name !== 'redoble' || end > 1.9).map(s => s.name === 'redoble' ? { ...s, delay: Math.max(0, end - 1.75) } : s); };

// ── Dibujo ─────────────────────────────────────────────────────────────────
const VERSION = 1, FPS = 30, sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 20), folder = root => { const d = path.join(root, 'Recursos', 'Semilargos', 'Escenas'); fs.mkdirSync(d, { recursive: true }); return d; }, crestFolder = root => { const d = path.join(root, 'Recursos', 'Semilargos', 'Escudos'); fs.mkdirSync(d, { recursive: true }); return d; };
const crestFile = (root, name) => path.join(crestFolder(root), fold(name).replace(/ /g, '-').slice(0, 60) + '.png');
const small = new Map();
async function uri(file, size, options) { const st = fs.statSync(file), key = [file, st.size, st.mtimeMs, size].join(); if (!small.has(key)) { const b = sharpOf()(file).rotate().resize(size, size, options), png = options.fit === 'contain'; small.set(key, 'data:image/' + (png ? 'png' : 'jpeg') + ';base64,' + (await (png ? b.png() : b.flatten({ background: '#17392a' }).jpeg({ quality: 84 })).toBuffer()).toString('base64')); if (small.size > 60) small.delete(small.keys().next().value); } return small.get(key); }
const sharpOf = () => require('sharp');
/** Foto del proyecto donde sale esa persona (por el título de su fuente). */
function photoOf(project, name) { const last = fold(name).split(' ').filter(w => w.length > 3 && !/^(junior|santos)$/.test(w)).at(-1) || fold(name); if (!last) return null; const told = i => ' ' + fold([i.source?.title, i.name, i.source?.query].filter(Boolean).join(' ')) + ' '; return project.images.filter(i => !['LOCAL', 'IA'].includes(i.source?.assetType) && told(i).includes(' ' + last + ' ')).sort((a, b) => told(a).length - told(b).length)[0] || null; }

const layoutOf = orient => orient === 'vertical' ? { W: 1080, H: 1080, w: 1240, zone: { x: 0, y: 222, w: 1080, h: 697 } } : { W: 1920, H: 1080, w: 1600, zone: { x: 0, y: 62, w: 1920, h: 832 } };
function contextOf(a, orient, T, faces = {}, crests = {}) {
  const items = a.items.map((raw, i) => ({ ...readItem(a.kind, raw, i), cue: a.cues[i], ...(crests[fold(readItem(a.kind, raw, i).name)] ? { crest: crests[fold(readItem(a.kind, raw, i).name)] } : {}) })), win = a.end === 'duda' || !a.end ? null : a.end === 'nadie' ? -1 : /^\d$/.test(a.end) ? Number(a.end) - 1 : null;
  return { w: layoutOf(orient).w, span: a.span, who: a.who, items, win, end: a.end, endAt: a.endAt, T, faces };
}
const pending = new Map();
/** Clip de la escena completa, dibujado una vez y guardado. */
async function clip({ root, project, media, signal }, a, orient, T, face, resolve) {
  const L = layoutOf(orient), names = [...new Set([a.who, ...a.items.map((x, i) => readItem(a.kind, x, i).name)].filter(Boolean))], faces = {}, crests = {};
  if (!a.hide) for (const n of names) { if (clubOf(n)) continue; const p = photoOf(project, n); if (p) try { faces[n] = await uri(resolve(p.file), 260, { fit: 'cover', position: 'attention' }); } catch {} }
  for (const n of names) { const f = crestFile(root, n); if (fs.existsSync(f)) try { crests[fold(n)] = await uri(f, 220, { fit: 'contain', background: '#0000' }); } catch {} }
  const tone = S[a.kind].tone || 'sala', base = contextOf(a, orient, T, faces, crests), key = sha(JSON.stringify([VERSION, a.kind, a.who, a.items, a.end, a.span, a.cues, a.endAt, orient, T, Object.entries(faces).map(([k, v]) => k + sha(v)), Object.entries(crests).map(([k, v]) => k + sha(v))])), out = path.join(folder(root), key + '.mp4');
  if (fs.existsSync(out)) return out; if (pending.has(out)) return pending.get(out).catch(error => { if (signal?.aborted || !/Cancelado/.test(error.message)) throw error; return clip({ root, project, media, signal }, a, orient, T, face, resolve); });
  const job = (async () => {
    const sharp = sharpOf(), tmp = fs.mkdtempSync(path.join(folder(root), 'tmp-')), frames = Math.ceil((a.span + 0.4) * FPS), part = path.join(tmp, 'clip.mp4'), back = path.join(tmp, 'fondo.png');
    try {
      await sharp(Buffer.from(stage.backdrop(L.W, L.H, L.zone, tone, T))).png({ compressionLevel: 1 }).toFile(back);
      const child = spawn(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', String(FPS), '-i', back, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', L.W + 'x' + L.H, '-r', String(FPS), '-i', 'pipe:0', '-filter_complex', '[0][1]overlay=shortest=1:format=yuv420,format=yuv420p[v]', '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '15', '-g', '15', part], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
      let err = ''; child.stderr.on('data', d => { err = (err + d).slice(-1500); }); child.stdin.on('error', () => {}); const closed = new Promise((ok, no) => { child.on('error', no); child.on('close', code => code ? no(Error('No se pudo dibujar la escena: ' + err)) : ok()); }); closed.catch(() => {});
      const draw = i => sharp(Buffer.from(stage.frame(a.kind, { ...base, t: i / FPS }, L.W, L.H, L.zone))).ensureAlpha().raw().toBuffer(), ahead = Math.max(2, Math.min(6, require('node:os').cpus().length - 1)), queue = [];
      try { for (let i = 0; i < frames; i++) { while (queue.length < ahead && i + queue.length < frames) { const p = draw(i + queue.length); p.catch(() => {}); queue.push(p); } if (signal?.aborted) throw Error('Cancelado'); const buffer = await queue.shift(); if (child.exitCode !== null) break; if (!child.stdin.write(buffer)) await Promise.race([new Promise(r => child.stdin.once('drain', r)), closed.catch(() => {})]); } child.stdin.end(); await closed; }
      catch (error) { child.kill('SIGKILL'); await closed.catch(() => {}); throw error; }
      fs.renameSync(part, out); return out;
    } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
  })().finally(() => pending.delete(out));
  pending.set(out, job); return job;
}
/** Borra los clips más viejos: se vuelven a dibujar si hacen falta. */
function tidy(root, keep = 90) { try { const d = folder(root); for (const f of fs.readdirSync(d).filter(f => f.endsWith('.mp4')).map(f => path.join(d, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(keep)) fs.rmSync(f, { force: true }); } catch {} }

module.exports = { SCENES: S, KEYS, FOR, LENGTH, keyOf, clubOf, clubsIn, peopleIn, readItem, clean, parse, SCENE, sceneOf, write, suggest, vary, guide, cuesOf, endOf, place, placed, soundsOf, layoutOf, contextOf, clip, photoOf, crestFile, tidy };
