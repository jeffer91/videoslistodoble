'use strict';
/**
 * ⚽ Partidos (lives de análisis post-partido) · proyectos y datos del partido.
 *
 * Cada partido vive en <raíz>/Partidos/<id>/partido.json con los tres textos que
 * pega el usuario (alineaciones, eventos, estadísticas). Lo derivado (marcador,
 * quién está en la cancha, momentos clave) se calcula al leer con match-data.
 * Los escudos se guardan una vez por equipo en <raíz>/Recursos/Partidos/Escudos
 * y se reutilizan en todos los partidos de ese equipo.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store.cjs');
const data = require('./match-data.cjs');

const FIELDS = ['lineups', 'events', 'stats'];
const ID = /^[a-f0-9]{12}$/;
const dir = root => path.join(root, 'Partidos');
const fileOf = (root, id) => { if (!ID.test(String(id))) throw Error('Partido desconocido'); return path.join(dir(root), id, 'partido.json'); };
const crestDir = root => path.join(root, 'Recursos', 'Partidos', 'Escudos');
const slug = name => data.fold(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'equipo';

function read(root, id) {
  const project = JSON.parse(fs.readFileSync(fileOf(root, id), 'utf8'));
  project.texts = { lineups: '', events: '', stats: '', ...(project.texts || {}) };
  project.plays ||= [];
  project.ratings ||= {};
  return project;
}

function write(root, project) {
  project.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(fileOf(root, project.id)), { recursive: true });
  store.atomic(fileOf(root, project.id), project);
  return project;
}

function crestUrl(root, name) {
  const s = slug(name);
  return fs.existsSync(path.join(crestDir(root), s + '.png')) ? 'records://direct/crest/' + s + '.png?v=' + Math.round(fs.statSync(path.join(crestDir(root), s + '.png')).mtimeMs) : null;
}

/** Proyecto + lo calculado (marcador, momentos, avisos) + escudos. */
function view(root, project) {
  const analysis = data.analyze(project.texts);
  for (const t of analysis.teams) t.crest = crestUrl(root, t.name);
  return { project, analysis };
}

function list(root) {
  if (!fs.existsSync(dir(root))) return [];
  return fs.readdirSync(dir(root)).filter(id => ID.test(id) && fs.existsSync(fileOf(root, id))).map(id => {
    try {
      const p = read(root, id), a = data.analyze(p.texts);
      return { id, title: a.title || p.title || 'Partido sin datos', league: a.info.league, date: a.info.date, updatedAt: p.updatedAt, teams: a.teams.map(t => ({ name: t.name, color: t.colors[0], crest: crestUrl(root, t.name) })), score: a.teams.length === 2 ? a.score : null };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function create(root) {
  const id = crypto.randomBytes(6).toString('hex');
  const now = new Date().toISOString();
  return view(root, write(root, { id, version: 1, title: 'Partido nuevo', createdAt: now, updatedAt: now, texts: { lineups: '', events: '', stats: '' }, live: {} }));
}

function save(root, { id, field, text }) {
  if (!FIELDS.includes(field)) throw Error('Dato desconocido');
  const project = read(root, id);
  project.texts[field] = String(text ?? '').replace(/\r\n?/g, '\n').slice(0, 40000);
  const a = data.analyze(project.texts);
  if (a.title) project.title = a.title;
  return view(root, write(root, project));
}

// ── Lo del live que se guarda en el partido: jugadas de pizarra y notas ─────
const num = (v, lo, hi, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const u01 = v => Math.round(num(v, 0, 1, 0.5) * 10000) / 10000;
const LINE_TYPES = ['pase', 'desmarque', 'defensa'];
/** Pizarra en coordenadas de la cancha completa (0–1 a lo largo y a lo ancho). */
function cleanBoard(b = {}) {
  const players = {};
  for (const [k, p] of Object.entries(b.players || {}).slice(0, 60)) if (/^(home|away):\d{1,2}$/.test(k)) players[k] = { x: u01(p.x), y: u01(p.y) };
  return {
    view: ['full', 'left', 'right'].includes(b.view) ? b.view : 'full',
    teams: ['both', 'home', 'away'].includes(b.teams) ? b.teams : 'both',
    minute: Math.round(num(b.minute, 1, 130, 1)),
    players,
    ball: b.ball ? { x: u01(b.ball.x), y: u01(b.ball.y) } : null,
    lines: (b.lines || []).slice(0, 40).filter(l => LINE_TYPES.includes(l.type)).map(l => ({ type: l.type, x1: u01(l.x1), y1: u01(l.y1), x2: u01(l.x2), y2: u01(l.y2) })),
    zones: (b.zones || []).slice(0, 20).map(z => ({ shape: z.shape === 'oval' ? 'oval' : 'rect', x: u01(z.x), y: u01(z.y), w: u01(z.w), h: u01(z.h), color: z.color === 'red' ? 'red' : 'yellow' })),
    highlight: (b.highlight || []).filter(k => /^(home|away):\d{1,2}$/.test(k)).slice(0, 22),
  };
}
function saveLive(root, { id, plays, ratings }) {
  const project = read(root, id);
  if (plays !== undefined) project.plays = (Array.isArray(plays) ? plays : []).slice(0, 50).map(p => ({ id: typeof p.id === 'string' && /^[a-z0-9]{6,16}$/.test(p.id) ? p.id : crypto.randomBytes(4).toString('hex'), name: String(p.name || 'Jugada').replace(/[<>]/g, '').slice(0, 60), board: cleanBoard(p.board) }));
  if (ratings !== undefined) {
    project.ratings = {};
    for (const [k, v] of Object.entries(ratings || {})) if (/^(home|away):\d{1,2}$/.test(k) && v !== null && v !== '' && Number.isFinite(Number(v))) project.ratings[k] = Math.round(num(v, 1, 10) * 2) / 2;
  }
  return view(root, write(root, project));
}

function remove(root, id) {
  const folder = path.dirname(fileOf(root, id));
  fs.rmSync(folder, { recursive: true, force: true });
  return list(root);
}

/** Guarda el escudo de un equipo (PNG con transparencia, 256 px) a partir de una imagen. */
async function saveCrest(root, name, input) {
  if (!String(name || '').trim()) throw Error('Equipo desconocido');
  fs.mkdirSync(crestDir(root), { recursive: true });
  const target = path.join(crestDir(root), slug(name) + '.png');
  await require('sharp')(input).resize({ width: 256, height: 256, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(target);
  return crestUrl(root, name);
}

function crestFile(root, name) {
  return /^[a-z0-9-]{1,40}\.png$/.test(String(name)) ? path.join(crestDir(root), name) : null;
}

function install({ root, register, clipboard, dialog, window }) {
  const pick = async options => { const r = await dialog.showOpenDialog(window?.() || undefined, options); return r.canceled ? [] : r.filePaths; };
  const handlers = {
    list: () => list(root),
    create: () => create(root),
    get: ({ id }) => view(root, read(root, id)),
    save: x => save(root, x),
    delete: ({ id }) => remove(root, id),
    'live.save': x => saveLive(root, x),
    /** Copia las instrucciones del formato para pedírselo a ChatGPT (u otra IA). */
    format: ({ field }) => { if (!data.FORMATS[field]) throw Error('Formato desconocido'); clipboard.writeText(data.FORMATS[field]); return true; },
    /** Pega lo copiado de la IA en ese bloque y lo analiza. */
    paste: ({ id, field }) => {
      const text = clipboard.readText();
      if (!text.trim()) throw Error('El portapapeles está vacío: copia primero la respuesta de la IA');
      return save(root, { id, field, text });
    },
    'crest.paste': async ({ id, team }) => {
      const image = clipboard.readImage();
      if (image.isEmpty()) throw Error('No hay una imagen copiada');
      await saveCrest(root, team, image.toPNG());
      return view(root, read(root, id));
    },
    'crest.pick': async ({ id, team }) => {
      const [file] = await pick({ title: 'Escudo de ' + team, properties: ['openFile'], filters: [{ name: 'Imagen', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] });
      if (!file) return null;
      await saveCrest(root, team, fs.readFileSync(file));
      return view(root, read(root, id));
    },
  };
  register('match:call', ({ action, data: payload }) => {
    if (!Object.hasOwn(handlers, action)) throw Error('Acción desconocida');
    return handlers[action](payload || {});
  });
  return handlers;
}

module.exports = { cleanBoard, saveLive, FIELDS, list, create, read, save, remove, saveCrest, crestFile, crestUrl, view, install, slug };
