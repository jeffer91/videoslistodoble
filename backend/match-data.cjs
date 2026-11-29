'use strict';
/**
 * ⚽ Partidos · lectura de los formatos que pega el usuario y datos derivados.
 *
 * Tres bloques de texto (los genera ChatGPT u otra IA con «Copiar formato»):
 *  - Alineaciones: datos del partido + los dos equipos (color, formación, titulares, suplentes).
 *  - Eventos: «12' GOL · Equipo · 9 Apellido (asist. 19 Otro)», cambios, tarjetas, VAR, jugadas clave.
 *  - Estadísticas: «POSESIÓN: 62 - 38».
 * Es tolerante (acentos, mayúsculas, separadores · | - —) y devuelve avisos claros en
 * lugar de fallar. Todo es puro: sin disco ni Electron, para poder probarlo.
 */

const EVENT_TYPES = {
  GOL: { icon: '⚽', key: true, goal: true },
  AUTOGOL: { icon: '⚽', key: true, goal: true, own: true },
  'PENAL FALLADO': { icon: '❌', key: false },
  AMARILLA: { icon: '🟨', key: false },
  'SEGUNDA AMARILLA': { icon: '🟨🟥', key: true, off: true },
  ROJA: { icon: '🟥', key: true, off: true },
  CAMBIO: { icon: '🔁', key: false },
  VAR: { icon: '📺', key: false },
  LESION: { icon: '🚑', key: false },
  CLAVE: { icon: '⭐', key: false },
};
const TYPE_ALIASES = { 'GOL EN PROPIA': 'AUTOGOL', 'GOL EN CONTRA': 'AUTOGOL', 'PENALTI FALLADO': 'PENAL FALLADO', 'PENAL ERRADO': 'PENAL FALLADO', 'DOBLE AMARILLA': 'SEGUNDA AMARILLA', 'TARJETA AMARILLA': 'AMARILLA', 'TARJETA ROJA': 'ROJA', EXPULSION: 'ROJA', SUSTITUCION: 'CAMBIO', LESIONADO: 'LESION', JUGADA: 'CLAVE', OCASION: 'CLAVE', ATAJADA: 'CLAVE', PALO: 'CLAVE' };

const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const SEP = /\s*[·|—–]\s*|\s+-\s+/;

/** «45+2'» → { label: "45+2'", value: 45.02 } (el añadido ordena dentro de su parte). */
function minute(raw) {
  const m = /^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?\s*['’´]?$/.exec(clean(raw));
  if (!m) return null;
  const base = Number(m[1]), extra = m[2] ? Number(m[2]) : 0;
  if (base > 130) return null;
  return { label: base + (extra ? '+' + extra : '') + "'", value: base + extra / 100, base, extra };
}

// ── Alineaciones ────────────────────────────────────────────────────────────
function parseColor(raw) {
  const colors = String(raw || '').match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || [];
  const full = c => c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c;
  return colors.map(c => full(c).toLowerCase());
}

function parsePlayer(line) {
  // «9 Lewandowski · DC», «9. Robert Lewandowski (DC)», «9 - Lewandowski - DC»
  const m = /^(\d{1,2})\s*[.)\-–·]?\s+(.+)$/.exec(clean(line));
  if (!m) return null;
  const captain = /\((c|cap\.?|capit[aá]n)\)|\bcapit[aá]n\b/i.test(m[2]);
  let rest = m[2].replace(/\((c|cap\.?|capit[aá]n)\)|\bcapit[aá]n\b/gi, ' '), position = '';
  const paren = /\(([^)]{1,12})\)\s*$/.exec(rest);
  if (paren) { position = paren[1]; rest = rest.slice(0, paren.index); }
  else {
    const parts = rest.split(SEP).filter(Boolean);
    if (parts.length > 1 && parts.at(-1).length <= 12) { position = parts.pop(); rest = parts.join(' '); }
  }
  const name = clean(rest);
  if (!name) return null;
  const words = name.split(' ');
  return { number: Number(m[1]), name, short: shortName(words), position: fold(position).replace(/[^A-Z]/g, '').slice(0, 5), captain };
}

/** Apellido para la cancha: «Lamine Yamal» → «Lamine Yamal», «Robert Lewandowski» → «Lewandowski», «Vinícius Jr.» → «Vinícius Jr.» */
function shortName(words) {
  if (words.length <= 1) return words.join(' ');
  const last = words.at(-1);
  if (/^(jr\.?|júnior|junior|filho|neto)$/i.test(last)) return words.slice(-2).join(' ');
  if (words.length === 2 && words[0].length <= 6 && /^(lamine|de|van|da|di|del|ter)$/i.test(words[0])) return words.join(' ');
  if (/^(de|van|da|di|del|ter|dos|le|la)$/i.test(words.at(-2))) return words.slice(-2).join(' ');
  return last;
}

function parseLineups(text) {
  const warnings = [], info = { league: '', date: '', stadium: '', referee: '' };
  const teams = [];
  let team = null, list = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = clean(raw.replace(/\*\*|__/g, '').replace(/^[-*•]\s*/, ''));
    if (!line) continue;
    const head = /^([A-ZÁÉÍÓÚÑ ]{3,30}?)\s*:\s*(.*)$/i.exec(line);
    const key = head ? fold(head[1]) : '';
    if (head && /^(EQUIPO( LOCAL| VISITANTE)?|LOCAL|VISITANTE)$/.test(key)) {
      team = { name: clean(head[2]).slice(0, 60), side: /VISITANTE/.test(key) ? 'away' : /LOCAL/.test(key) ? 'home' : (teams.length ? 'away' : 'home'), colors: [], formation: '', coach: '', starters: [], bench: [] };
      teams.push(team); list = null; continue;
    }
    if (head && !team && /^(PARTIDO|LIGA|COMPETICION|TORNEO)$/.test(key)) { info.league = clean(head[2]).slice(0, 80); continue; }
    if (head && !team && key === 'FECHA') { info.date = clean(head[2]).slice(0, 40); continue; }
    if (head && !team && key === 'ESTADIO') { info.stadium = clean(head[2]).slice(0, 80); continue; }
    if (head && !team && key === 'ARBITRO') { info.referee = clean(head[2]).slice(0, 60); continue; }
    if (!team) continue;
    if (head && key === 'COLOR' || head && key === 'COLORES') { team.colors = parseColor(head[2]); continue; }
    if (head && (key === 'FORMACION' || key === 'SISTEMA')) { team.formation = (head[2].match(/\d(?:\s*-\s*\d){2,4}/) || [''])[0].replace(/\s/g, ''); continue; }
    if (head && (key === 'ENTRENADOR' || key === 'DT' || key === 'TECNICO')) { team.coach = clean(head[2]).slice(0, 60); continue; }
    if (/^TITULARES\b/.test(fold(line))) { list = team.starters; continue; }
    if (/^(SUPLENTES|BANCO|RESERVAS)\b/.test(fold(line))) { list = team.bench; continue; }
    if (list) { const p = parsePlayer(line); if (p) list.push(p); else warnings.push('No entendí la línea «' + line.slice(0, 50) + '» de ' + team.name); }
  }
  if (teams.length !== 2) warnings.unshift(teams.length < 2 ? 'Faltan equipos: deben venir los dos (EQUIPO LOCAL y EQUIPO VISITANTE)' : 'Hay más de dos equipos; se usan los dos primeros');
  for (const t of teams.slice(0, 2)) {
    if (t.starters.length !== 11) warnings.push(t.name + ': ' + t.starters.length + ' titulares (deben ser 11)');
    const nums = [...t.starters, ...t.bench].map(p => p.number);
    const dup = nums.filter((n, i) => nums.indexOf(n) !== i);
    if (dup.length) warnings.push(t.name + ': dorsal repetido ' + [...new Set(dup)].join(', '));
    const sum = t.formation ? t.formation.split('-').reduce((n, x) => n + Number(x), 0) : 0;
    if (!t.formation) warnings.push(t.name + ': falta la FORMACIÓN (por ejemplo 4-3-3)');
    else if (sum !== 10) warnings.push(t.name + ': la formación ' + t.formation + ' suma ' + sum + ' jugadores de campo (deben ser 10)');
    if (!t.colors.length) warnings.push(t.name + ': falta el COLOR (por ejemplo #A50044)');
  }
  const [home, away] = teams;
  if (home && away && home.side === away.side) { home.side = 'home'; away.side = 'away'; }
  const ordered = teams.slice(0, 2).sort((a, b) => (a.side === 'home' ? 0 : 1) - (b.side === 'home' ? 0 : 1));
  for (const t of ordered) if (!t.colors.length) t.colors = [t.side === 'home' ? '#1f6feb' : '#d73a49'];
  return { info, teams: ordered, warnings };
}

// ── Eventos ─────────────────────────────────────────────────────────────────
function findTeam(teams, raw) {
  const f = fold(raw);
  if (!f) return null;
  if (f === 'LOCAL') return teams.find(t => t.side === 'home') || null;
  if (f === 'VISITANTE') return teams.find(t => t.side === 'away') || null;
  return teams.find(t => fold(t.name) === f) || teams.find(t => fold(t.name).includes(f) || f.includes(fold(t.name))) ||
    teams.find(t => fold(t.name).split(' ').some(w => w.length > 3 && f.split(' ').includes(w))) || null;
}

function findPlayer(team, raw) {
  if (!team) return null;
  const s = clean(raw);
  const m = /^(\d{1,2})\b\s*(.*)$/.exec(s);
  const all = [...team.starters, ...team.bench];
  if (m) { const byNum = all.find(p => p.number === Number(m[1])); if (byNum) return byNum; }
  const name = fold(m ? m[2] : s);
  if (!name) return null;
  return all.find(p => fold(p.name) === name) || all.find(p => fold(p.name).includes(name) || name.includes(fold(p.short))) || null;
}

function parseEvents(text, teams) {
  const events = [], warnings = [];
  let final = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = clean(raw.replace(/\*\*|__/g, '').replace(/^[-*•]\s*/, ''));
    if (!line) continue;
    const fin = /^FINAL\s*:?\s*(.+?)\s+(\d{1,2})\s*[-–:]\s*(\d{1,2})\s+(.+)$/i.exec(line);
    if (fin) { final = { home: Number(fin[2]), away: Number(fin[3]), homeName: clean(fin[1]), awayName: clean(fin[4]) }; continue; }
    const m = /^(\d{1,3}(?:\s*\+\s*\d{1,2})?\s*['’´]?)\s*(?:[·|—–-]\s*)?(.+)$/.exec(line);
    if (!m) { if (!/^(EVENTOS|ESTADISTICAS)/.test(fold(line))) warnings.push('Sin minuto: «' + line.slice(0, 60) + '»'); continue; }
    const at = minute(m[1]);
    if (!at) { warnings.push('Minuto raro: «' + line.slice(0, 60) + '»'); continue; }
    const parts = m[2].split(SEP).map(clean).filter(Boolean);
    let type = fold(parts.shift() || '').replace(/[^A-Z ]/g, '').trim();
    type = TYPE_ALIASES[type] || type;
    if (!EVENT_TYPES[type]) { warnings.push(at.label + ': tipo «' + type + '» desconocido, lo guardo como jugada clave'); parts.unshift(type); type = 'CLAVE'; }
    const team = findTeam(teams, parts[0]);
    if (team) parts.shift(); else if (type !== 'CLAVE' && type !== 'VAR') warnings.push(at.label + ' ' + type + ': no reconozco el equipo «' + (parts[0] || '') + '»');
    const event = { minute: at.label, value: at.value, type, icon: EVENT_TYPES[type].icon, team: team ? team.side : null, text: '', player: null, assist: null, out: null, in: null, detail: '' };
    const restText = parts.join(' · ');
    if (type === 'CAMBIO') {
      const out = /sale\s+([^·|]+?)(?=\s*(?:[·|,]|\s+entra\b|$))/i.exec(restText), inn = /entra\s+([^·|,]+)/i.exec(restText);
      event.out = out ? findPlayer(team, out[1]) : null;
      event.in = inn ? findPlayer(team, inn[1]) : null;
      if (!event.out || !event.in) warnings.push(at.label + ' CAMBIO: escribe «sale 19 Apellido · entra 11 Apellido» con jugadores de la alineación');
      event.text = 'Sale ' + (event.out?.short || '?') + ', entra ' + (event.in?.short || '?');
    } else if (['GOL', 'AUTOGOL', 'AMARILLA', 'SEGUNDA AMARILLA', 'ROJA', 'PENAL FALLADO', 'LESION'].includes(type)) {
      const assist = /\(\s*asist(?:encia)?\.?\s*:?\s*([^)]+)\)/i.exec(restText);
      const detail = /\(([^)]+)\)/.exec(restText.replace(assist?.[0] || '', ''));
      const who = clean(restText.replace(assist?.[0] || '', '').replace(detail?.[0] || '', ''));
      event.player = findPlayer(team, who);
      if (!event.player && who) event.player = { number: null, name: who, short: shortName(who.replace(/^\d+\s*/, '').split(' ')), position: '' };
      if (assist) event.assist = findPlayer(team, assist[1]) || { number: null, name: clean(assist[1]), short: clean(assist[1]), position: '' };
      event.detail = detail ? clean(detail[1]) : '';
      event.text = (event.player?.short || who || '') + (event.assist ? ' (asist. ' + event.assist.short + ')' : '') + (event.detail ? ' (' + event.detail + ')' : '');
    } else { event.text = restText; }
    // El autogol suma para el rival.
    if (type === 'AUTOGOL' && team) event.scorer = teams.find(t => t !== team)?.side || null; else if (type === 'GOL') event.scorer = event.team;
    events.push(event);
  }
  events.sort((a, b) => a.value - b.value);
  return { events, final, warnings };
}

// ── Estadísticas ────────────────────────────────────────────────────────────
function parseStats(text) {
  const stats = [], warnings = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = clean(raw.replace(/\*\*|__/g, '').replace(/^[-*•]\s*/, ''));
    if (!line || /^ESTADISTICAS\b/.test(fold(line))) continue;
    const m = /^(.{2,40}?)\s*:\s*([\d.,]+)\s*(%?)\s*[-–:|/]\s*([\d.,]+)\s*%?$/.exec(line);
    if (!m) { warnings.push('No entendí «' + line.slice(0, 60) + '» (usa «NOMBRE: 62 - 38»)'); continue; }
    const num = s => Number(s.replace(',', '.'));
    const raw1 = clean(m[1]);
    const label = raw1.length <= 3 ? raw1.toUpperCase() : raw1.toLowerCase().replace(/^./, c => c.toUpperCase());
    stats.push({ label, home: num(m[2]), away: num(m[4]), percent: Boolean(m[3]) || /posesi|precisi|%/i.test(m[1]) });
  }
  return { stats, warnings };
}

// ── Datos derivados ─────────────────────────────────────────────────────────
/** Marcador tras cada gol y el final; compara con la línea FINAL si vino. */
function scoreline(events, final) {
  const score = { home: 0, away: 0 }, goals = [];
  for (const e of events) {
    if (!EVENT_TYPES[e.type]?.goal || !e.scorer) continue;
    score[e.scorer]++;
    goals.push({ ...e, score: { ...score } });
  }
  const warnings = [];
  if (final && (final.home !== score.home || final.away !== score.away)) warnings.push('La línea FINAL dice ' + final.home + '-' + final.away + ' pero los goles suman ' + score.home + '-' + score.away);
  return { score, goals, warnings };
}

/** Quién está en la cancha en un minuto (cambios y expulsiones aplicados). */
function onField(team, events, at = 200) {
  const field = new Map(team.starters.map((p, i) => [p.number, { ...p, slot: i }]));
  const gone = [];
  for (const e of events) {
    if (e.value > at || e.team !== team.side) continue;
    if (e.type === 'CAMBIO' && e.out && e.in && field.has(e.out.number)) {
      const slot = field.get(e.out.number).slot;
      field.delete(e.out.number);
      field.set(e.in.number, { ...e.in, slot });
      gone.push({ ...e.out, reason: 'cambio', minute: e.minute });
    }
    if (EVENT_TYPES[e.type]?.off && e.player?.number && field.has(e.player.number)) {
      field.delete(e.player.number);
      gone.push({ ...e.player, reason: 'roja', minute: e.minute });
    }
  }
  return { players: [...field.values()].sort((a, b) => a.slot - b.slot), gone };
}

/**
 * Posición de cada titular en la cancha (0–1, el equipo ataca hacia la derecha):
 * el portero atrás y cada línea de la formación en orden. En el formato, cada línea
 * va de izquierda a derecha según ataca el equipo.
 */
function positions(formation, count = 11) {
  const lines = String(formation || '4-4-2').split('-').map(Number).filter(n => n > 0);
  const spots = [{ x: 0.06, y: 0.5 }];
  const depth = lines.length;
  lines.forEach((n, li) => {
    const x = 0.18 + (li / Math.max(1, depth - 1)) * 0.24;
    for (let k = 0; k < n; k++) spots.push({ x, y: n === 1 ? 0.5 : 0.12 + (k / (n - 1)) * 0.76 });
  });
  while (spots.length < count) spots.push({ x: 0.3, y: 0.5 });
  return spots.slice(0, Math.max(count, 11));
}

/**
 * Momentos clave para el live: Previa, un bloque por cada gol o expulsión (con lo que
 * pasó desde el anterior) y Conclusión.
 */
function keyMoments(events, teams) {
  const name = side => teams.find(t => t.side === side)?.name || '';
  const blocks = [{ id: 'previa', kind: 'previa', title: 'Previa · alineaciones', from: 0, to: 0, events: [] }];
  let from = 0, score = { home: 0, away: 0 };
  for (const e of events) {
    if (!EVENT_TYPES[e.type]?.key) continue;
    const inside = events.filter(x => x.value > from && x.value <= e.value);
    if (EVENT_TYPES[e.type].goal && e.scorer) score = { ...score, [e.scorer]: score[e.scorer] + 1 };
    const title = EVENT_TYPES[e.type].goal
      ? e.minute + ' ⚽ ' + (e.player?.short || 'Gol') + (e.type === 'AUTOGOL' ? ' (en propia)' : '') + ' · ' + score.home + '-' + score.away
      : e.minute + ' 🟥 Expulsión de ' + (e.player?.short || name(e.team));
    blocks.push({ id: 'b' + blocks.length, kind: 'momento', title, from, to: e.value, events: inside, score: { ...score } });
    from = e.value;
  }
  const rest = events.filter(x => x.value > from);
  if (rest.length || blocks.length === 1) blocks.push({ id: 'b' + blocks.length, kind: 'momento', title: (from ? Math.floor(from) + "'" : "1'") + ' → final', from, to: 200, events: rest, score: { ...score } });
  blocks.push({ id: 'conclusion', kind: 'conclusion', title: 'Conclusión · figuras y veredicto', from: 200, to: 200, events: [], score: { ...score } });
  return blocks;
}

/** Todo junto: lo que guarda el proyecto y usa la pantalla. */
function analyze({ lineups = '', events = '', stats = '' } = {}) {
  const L = parseLineups(lineups);
  const E = parseEvents(events, L.teams);
  const S = parseStats(stats);
  const sc = scoreline(E.events, E.final);
  // Cambios: el que sale debe estar en la cancha y el que entra en el banco.
  for (const t of L.teams) {
    const field = new Set(t.starters.map(p => p.number)), bench = new Set(t.bench.map(p => p.number));
    for (const e of E.events.filter(x => x.team === t.side && x.type === 'CAMBIO' && x.out && x.in)) {
      if (!field.has(e.out.number)) E.warnings.push(e.minute + ' ' + t.name + ': sale ' + e.out.short + ', que no estaba en la cancha');
      if (!bench.has(e.in.number)) E.warnings.push(e.minute + ' ' + t.name + ': entra ' + e.in.short + ', que no estaba en el banco');
      field.delete(e.out.number); field.add(e.in.number); bench.delete(e.in.number);
    }
  }
  const home = L.teams.find(t => t.side === 'home'), away = L.teams.find(t => t.side === 'away');
  const title = home && away ? home.name + ' ' + sc.score.home + '-' + sc.score.away + ' ' + away.name : '';
  return {
    info: L.info, teams: L.teams, events: E.events, final: E.final, stats: S.stats, score: sc.score, goals: sc.goals,
    moments: L.teams.length === 2 ? keyMoments(E.events, L.teams) : [], title,
    warnings: { lineups: L.warnings, events: [...E.warnings, ...sc.warnings], stats: S.warnings },
  };
}

// ── Formatos para copiar (instrucciones para la IA) ────────────────────────
const FORMATS = {
  lineups: `Dame las alineaciones del partido EXACTAMENTE en este formato de texto, sin tablas ni comentarios.
Cada línea (portero, defensas, medios, delanteros) va de IZQUIERDA a DERECHA según ataca el equipo.
COLOR: el color principal de la camiseta en hexadecimal (y el secundario si quieres).

PARTIDO: LaLiga · Jornada 15
FECHA: 2026-11-29
ESTADIO: Estadi Olímpic Lluís Companys
ÁRBITRO: Nombre Apellido

EQUIPO LOCAL: Barcelona
COLOR: #A50044 / #004D98
FORMACIÓN: 4-3-3
ENTRENADOR: Hansi Flick
TITULARES:
1 Wojciech Szczęsny · POR
3 Alejandro Balde · LI
5 Pau Cubarsí · DFC
2 Pau Casadó · DFC
23 Jules Koundé · LD
21 Frenkie de Jong · MC
8 Pedri · MC (c)
20 Dani Olmo · MCO
11 Raphinha · EI
9 Robert Lewandowski · DC
19 Lamine Yamal · ED
SUPLENTES:
13 Iñaki Peña · POR
7 Ferran Torres · DC

EQUIPO VISITANTE: Real Madrid
COLOR: #FFFFFF / #FEBE10
FORMACIÓN: 4-4-2
ENTRENADOR: Nombre Apellido
TITULARES:
(11 jugadores igual que arriba)
SUPLENTES:
(todos los suplentes)`,
  events: `Dame TODOS los eventos importantes del partido EXACTAMENTE en este formato, uno por línea, en orden de minuto, sin comentarios.
Tipos permitidos: GOL, AUTOGOL, PENAL FALLADO, AMARILLA, SEGUNDA AMARILLA, ROJA, CAMBIO, VAR, LESION, CLAVE.
Usa el nombre del equipo tal como en las alineaciones y el dorsal + apellido de cada jugador.
El tiempo añadido va así: 45+2' o 90+4'.

12' GOL · Barcelona · 9 Lewandowski (asist. 19 Lamine Yamal)
34' AMARILLA · Real Madrid · 8 Valverde
45+2' GOL · Real Madrid · 7 Vinícius Jr. (penal)
60' CAMBIO · Barcelona · sale 19 Lamine Yamal · entra 7 Ferran Torres
71' VAR · Barcelona · Gol anulado a Raphinha por fuera de juego
78' CLAVE · Real Madrid · Atajada de Courtois a Raphinha en el mano a mano
85' ROJA · Real Madrid · 22 Rüdiger
FINAL: Barcelona 2-1 Real Madrid`,
  stats: `Dame las estadísticas del partido EXACTAMENTE en este formato (local - visitante), una por línea, sin comentarios:

POSESIÓN: 62 - 38
TIROS: 18 - 9
TIROS A PUERTA: 7 - 3
XG: 2.31 - 0.87
CÓRNERS: 8 - 2
PASES: 640 - 390
PRECISIÓN DE PASES: 89 - 81
FALTAS: 11 - 15
FUERAS DE JUEGO: 2 - 4
AMARILLAS: 1 - 3
ROJAS: 0 - 1`,
};

module.exports = { EVENT_TYPES, FORMATS, minute, parseLineups, parseEvents, parseStats, scoreline, onField, positions, keyMoments, analyze, shortName, fold };
