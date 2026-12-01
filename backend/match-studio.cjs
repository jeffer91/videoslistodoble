'use strict';
/**
 * ⚽ Partidos · estudio en vivo (fase 2, sin transmitir).
 *
 * - Marca del canal (común a todos los partidos): @canal, logo, overlay PNG de
 *   pantalla completa, banner de patrocinador, minutos de cuenta atrás y la
 *   cámara y el micrófono elegidos. <raíz>/Recursos/Partidos/estudio.json + Marca/.
 * - Grabación local del live por fragmentos (como las tomas):
 *   <raíz>/Partidos/<id>/Lives/<fecha>.webm y, al terminar, <fecha>.json con
 *   duración y ⭐ momentos marcados.
 * - Las imágenes para el lienzo del live se entregan como data: URL para que el
 *   lienzo no quede «contaminado» (con records:// la grabación se bloquearía).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store.cjs');
const match = require('./match.cjs');

const BRAND_IMAGES = ['logo', 'overlay', 'sponsor'];
const brandDir = root => path.join(root, 'Recursos', 'Partidos', 'Marca');
const brandFile = root => path.join(root, 'Recursos', 'Partidos', 'estudio.json');
const DEFAULT = { handle: '', sponsorText: '', countdown: 5, camera: null, mic: null, logo: null, overlay: null, sponsor: null, labels: [] };
const LABELS = ['🌟 Mejor jugador de la cancha', '👶 El más joven', '🪵 El tronco', '🏆 Figura del partido', '😞 Decepción', '⚽ Gol del partido'];

function readBrand(root) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(brandFile(root), 'utf8')); } catch { saved = {}; }
  const brand = { ...DEFAULT, ...saved };
  for (const k of BRAND_IMAGES) if (brand[k] && !fs.existsSync(path.join(brandDir(root), brand[k]))) brand[k] = null;
  return brand;
}

function saveBrand(root, patch = {}) {
  const brand = readBrand(root);
  if ('handle' in patch) brand.handle = String(patch.handle || '').replace(/[<>]/g, '').trim().slice(0, 40);
  if ('sponsorText' in patch) brand.sponsorText = String(patch.sponsorText || '').replace(/[<>]/g, '').trim().slice(0, 60);
  if ('countdown' in patch) brand.countdown = Math.max(1, Math.min(30, Math.round(Number(patch.countdown) || 5)));
  if ('labels' in patch) brand.labels = [...new Set((Array.isArray(patch.labels) ? patch.labels : []).map(x => String(x || '').replace(/[<>]/g, '').trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
  const device = d => d && typeof d === 'object' ? { id: String(d.id || '').slice(0, 200), label: String(d.label || '').slice(0, 120) } : null;
  if ('camera' in patch) brand.camera = device(patch.camera);
  if ('mic' in patch) brand.mic = device(patch.mic);
  fs.mkdirSync(path.dirname(brandFile(root)), { recursive: true });
  store.atomic(brandFile(root), brand);
  return brand;
}

/** Guarda logo, overlay o banner (PNG; el overlay a 1920 × 1080 con su transparencia). */
async function saveBrandImage(root, kind, input) {
  if (!BRAND_IMAGES.includes(kind)) throw Error('Imagen de marca desconocida');
  fs.mkdirSync(brandDir(root), { recursive: true });
  const name = kind + '-' + crypto.randomBytes(4).toString('hex') + '.png';
  const sharp = require('sharp');
  const img = sharp(input);
  if (kind === 'overlay') await img.resize({ width: 1920, height: 1080, fit: 'fill' }).png().toFile(path.join(brandDir(root), name));
  else await img.resize({ width: kind === 'logo' ? 400 : 900, height: kind === 'logo' ? 400 : 300, fit: 'inside', withoutEnlargement: true }).png().toFile(path.join(brandDir(root), name));
  const brand = readBrand(root);
  if (brand[kind]) fs.rmSync(path.join(brandDir(root), brand[kind]), { force: true });
  brand[kind] = name;
  store.atomic(brandFile(root), brand);
  return brand;
}

function removeBrandImage(root, kind) {
  if (!BRAND_IMAGES.includes(kind)) throw Error('Imagen de marca desconocida');
  const brand = readBrand(root);
  if (brand[kind]) fs.rmSync(path.join(brandDir(root), brand[kind]), { force: true });
  brand[kind] = null;
  store.atomic(brandFile(root), brand);
  return brand;
}

const dataUrl = file => fs.existsSync(file) ? 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') : null;

/** Todo lo que el lienzo necesita como data: URL (escudos y marca). */
function canvasImages(root, id) {
  const { analysis } = match.view(root, match.read(root, id));
  const brand = readBrand(root);
  const crests = {};
  for (const t of analysis.teams) {
    const file = match.crestFile(root, match.slug(t.name) + '.png');
    crests[t.side] = file ? dataUrl(file) : null;
  }
  const out = { crests };
  for (const k of BRAND_IMAGES) out[k] = brand[k] ? dataUrl(path.join(brandDir(root), brand[k])) : null;
  return out;
}

// ── Biblioteca de fotos de jugadores (una por jugador y equipo, para todos los partidos) ──
const playersDir = root => path.join(root, 'Recursos', 'Partidos', 'Jugadores');
const playerFile = (root, team, name) => path.join(playersDir(root), match.slug(team) + '--' + match.slug(name) + '.png');
async function savePlayerPhoto(root, { team, name }, input) {
  if (!String(team || '').trim() || !String(name || '').trim()) throw Error('Elige el jugador');
  fs.mkdirSync(playersDir(root), { recursive: true });
  await require('sharp')(input).rotate().resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).png().toFile(playerFile(root, team, name));
  return playerPhoto(root, { team, name });
}
function playerPhoto(root, { team, name }) { return dataUrl(playerFile(root, team, name)); }
function playerPhotos(root, id) {
  const { analysis } = match.view(root, match.read(root, id));
  const out = {};
  for (const t of analysis.teams) for (const p of [...t.starters, ...t.bench]) if (fs.existsSync(playerFile(root, t.name, p.name))) out[t.side + ':' + p.number] = true;
  return out;
}

// ── Grabación local del live ────────────────────────────────────────────────
const livesDir = (root, id) => path.join(path.dirname(path.join(root, 'Partidos', id, 'partido.json')), 'Lives');
const REC = /^\d{8}-\d{6}$/;
const active = new Map();

function recBegin(root, { id }) {
  match.read(root, id); // valida el partido
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const name = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
  fs.mkdirSync(livesDir(root, id), { recursive: true });
  const file = path.join(livesDir(root, id), name + '.webm');
  fs.writeFileSync(file, Buffer.alloc(0));
  active.set(id + '/' + name, { file, chunks: 0, bytes: 0, startedAt: now.toISOString() });
  return { rec: name };
}

function recAppend(root, { id, rec, sequence, data }) {
  const state = active.get(id + '/' + rec);
  if (!state || !REC.test(rec)) throw Error('Grabación desconocida');
  if (!Number.isSafeInteger(sequence) || sequence !== state.chunks || typeof data !== 'string' || data.length > 60 * 1024 * 1024) throw Error('Fragmento inválido');
  const buffer = Buffer.from(data, 'base64');
  fs.appendFileSync(state.file, buffer);
  state.chunks++; state.bytes += buffer.length;
  return { chunks: state.chunks, bytes: state.bytes };
}

function recEnd(root, { id, rec, duration, markers }) {
  const state = active.get(id + '/' + rec);
  if (!state) throw Error('Grabación desconocida');
  active.delete(id + '/' + rec);
  const clean = (Array.isArray(markers) ? markers : []).slice(0, 500).map(m => ({ at: Math.max(0, Math.round(Number(m.at) * 10) / 10 || 0), scene: String(m.scene || '').slice(0, 20), note: String(m.note || '').slice(0, 80) }));
  const meta = { file: path.basename(state.file), startedAt: state.startedAt, endedAt: new Date().toISOString(), duration: Math.max(0, Number(duration) || 0), bytes: state.bytes, markers: clean };
  store.atomic(state.file.replace(/\.webm$/, '.json'), meta);
  return { ...meta, folder: livesDir(root, id) };
}

function recordings(root, id) {
  const dir = livesDir(root, id);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /^\d{8}-\d{6}\.json$/.test(f)).map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(Boolean).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

function install({ root, register, clipboard, dialog, shell, window, safeStorage }) {
  // ── YouTube: el mismo canal y permiso cifrado que «Publicar» (Videos largos directos) ──
  const clients = require('./network-clients.cjs');
  const send = detail => { const win = window?.(); if (win && !win.isDestroyed()) win.webContents.send('match:progress', detail); };
  const testToken = process.env.RECORDS_TEST_ROOT && process.env.RECORDS_YT_TEST_TOKEN; // solo en pruebas automáticas
  let account = null;
  const channel = () => {
    if (testToken) return { status: () => ({ connected: true, channel: { label: 'Canal de prueba' } }), connect: async () => ({ connected: true }) };
    if (!account) {
      const { createPublishing } = require('./publishing.cjs');
      const { createYouTube } = require('./direct-youtube.cjs');
      const publishing = createPublishing(root, safeStorage, clients);
      account = { publishing, yt: createYouTube(root, publishing, { open: url => shell.openExternal(url), oauth: clients.googleOAuth }) };
    }
    return account.yt;
  };
  const token = async force => {
    if (testToken) return testToken;
    channel();
    const acc = await account.publishing.accountFor('youtube');
    if (force && acc.refreshToken) return (await clients.refresh('youtube', acc)).accessToken;
    return acc.accessToken;
  };
  const media = require('./media.cjs');
  const liveYT = require('./match-youtube.cjs').createLive({ root, token, ffmpeg: media.toolPath('ffmpeg'), send });
  const pick = async options => { const r = await dialog.showOpenDialog(window?.() || undefined, options); return r.canceled ? [] : r.filePaths; };
  const handlers = {
    brand: () => readBrand(root),
    'brand.save': patch => saveBrand(root, patch),
    'brand.paste': async ({ kind }) => { const image = clipboard.readImage(); if (image.isEmpty()) throw Error('No hay una imagen copiada'); return saveBrandImage(root, kind, image.toPNG()); },
    'brand.pick': async ({ kind }) => {
      const [file] = await pick({ title: kind === 'logo' ? 'Tu logo' : kind === 'overlay' ? 'Overlay (PNG con transparencia, 1920 × 1080)' : 'Banner del patrocinador', properties: ['openFile'], filters: [{ name: 'Imagen', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return file ? saveBrandImage(root, kind, fs.readFileSync(file)) : null;
    },
    'brand.remove': ({ kind }) => removeBrandImage(root, kind),
    images: ({ id }) => canvasImages(root, id),
    'rec.begin': x => recBegin(root, x),
    'rec.append': x => recAppend(root, x),
    'rec.end': x => recEnd(root, x),
    'rec.list': ({ id }) => recordings(root, id),
    /** Mientras el estudio está abierto la ventana no se ralentiza en segundo plano (el live no se congela). */
    'live.active': ({ on }) => { const win = window?.(); if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(!on); return Boolean(on); },
    labels: () => ({ defaults: LABELS, custom: readBrand(root).labels }),
    'player.photo': x => playerPhoto(root, x),
    'player.photos': ({ id }) => playerPhotos(root, id),
    'player.paste': async x => { const image = clipboard.readImage(); if (image.isEmpty()) throw Error('No hay una imagen copiada'); return savePlayerPhoto(root, x, image.toPNG()); },
    'player.pick': async x => {
      const [file] = await pick({ title: 'Foto de ' + (x.name || 'jugador'), properties: ['openFile'], filters: [{ name: 'Imagen', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return file ? savePlayerPhoto(root, x, fs.readFileSync(file)) : null;
    },
    'yt.account': () => channel().status(),
    'yt.connect': x => channel().connect(x),
    'yt.prepare': x => liveYT.prepare({ ...x, thumbnail: x.thumbnail ? Buffer.from(String(x.thumbnail), 'base64') : null }),
    'yt.start': () => liveYT.start(),
    'yt.chunk': ({ data }) => liveYT.write(data),
    'yt.restart': async () => { await liveYT.stopSending(); return liveYT.start(); },
    'yt.status': () => liveYT.status(),
    'yt.state': () => liveYT.state(),
    'yt.end': () => liveYT.end(),
    // Fase 5 · chat (leído con el intervalo que pide YouTube) y fase 6 · música y sonidos gratis.
    'yt.chat': x => liveYT.chat(x),
    'yt.chat.attach': ({ url }) => liveYT.attachChat(url),
    'yt.chat.detach': () => liveYT.detachChat(),
    /** Audio creado por la app (música para la cuenta atrás y el descanso, sonidos de donación) en base64 para mezclarlo en el live. */
    'audio.data': async ({ kind, name }) => {
      const audio = require('./direct-audio.cjs');
      const k = kind === 'music' ? 'music' : 'sfx';
      await audio.ensure(root, k, name, media);
      return { mime: 'audio/mp4', data: fs.readFileSync(audio.fileFor(root, k, name)).toString('base64') };
    },
    /** Guarda la miniatura (JPEG) junto a las grabaciones del partido. */
    'thumb.save': ({ id, data }) => {
      const dir = livesDir(root, id); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'miniatura-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.jpg');
      fs.writeFileSync(file, Buffer.from(String(data || ''), 'base64'));
      return { file: path.basename(file) };
    },
    /** Abre en el navegador solo enlaces de YouTube (el live y YouTube Studio). */
    'yt.open': ({ url }) => {
      const u = new URL(String(url));
      if (u.protocol !== 'https:' || !['youtu.be', 'www.youtube.com', 'studio.youtube.com'].includes(u.hostname)) throw Error('Enlace no permitido');
      return shell.openExternal(u.href);
    },
    'rec.open': ({ id }) => { const dir = livesDir(root, id); fs.mkdirSync(dir, { recursive: true }); return shell?.openPath(dir); },
  };
  register('match-live:call', ({ action, data }) => {
    if (!Object.hasOwn(handlers, action)) throw Error('Acción desconocida');
    return handlers[action](data || {});
  });
  return handlers;
}

module.exports = { LABELS, savePlayerPhoto, playerPhoto, playerPhotos, readBrand, saveBrand, saveBrandImage, removeBrandImage, canvasImages, recBegin, recAppend, recEnd, recordings, install };
