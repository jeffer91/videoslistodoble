'use strict';
/**
 * ⚽ Partidos · transmisión en vivo a YouTube (fase 4).
 *
 * Igual que Streamlabs: con el permiso de Google que la app ya guarda cifrado
 * (el mismo canal de «Publicar»), crea el live en el canal y lo deja listo:
 *  1. Clave de transmisión reutilizable (liveStreams.insert, una sola vez; su id
 *     queda en <raíz>/Recursos/Partidos/youtube-live.json).
 *  2. El live (liveBroadcasts.insert) con título, descripción, privacidad,
 *     latencia, «no es para niños», inicio automático cuando llega la señal y
 *     sin fin automático (si se corta el internet el live no se cierra).
 *  3. Une los dos (liveBroadcasts.bind) y sube la miniatura (thumbnails.set; si el
 *     canal no está verificado para miniaturas solo avisa).
 * La señal: el lienzo «al aire» llega en WebM por fragmentos y FFmpeg la
 * convierte a H.264 + AAC (codificador de la tarjeta gráfica si existe: NVIDIA,
 * Intel o AMD; si no, x264) con fotograma clave cada 2 s, y la envía por RTMPS.
 * «Terminar» corta la señal y pasa el live a «complete».
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const QUALITY = { '1080p': { scale: null, bitrate: 6000 }, '720p': { scale: '1280:720', bitrate: 3500 } };
const LATENCY = ['normal', 'low', 'ultraLow'];
const PRIVACY = ['public', 'unlisted', 'private'];
const STALL = Number(process.env.RECORDS_LIVE_STALL_MS) || 12000;

/** Codificadores H.264 por orden de preferencia; se prueba cada uno con un clip mínimo. */
const ENCODERS = [
  ['h264_nvenc', ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-rc', 'cbr']],
  ['h264_qsv', ['-c:v', 'h264_qsv', '-preset', 'veryfast']],
  ['h264_amf', ['-c:v', 'h264_amf', '-usage', 'lowlatency', '-rc', 'cbr']],
  ['libx264', ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-sc_threshold', '0']],
];
let encoderCache = null;
function pickEncoder(ffmpeg) {
  if (encoderCache) return encoderCache;
  const forced = process.env.RECORDS_LIVE_ENCODER;
  const list = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true }).stdout || '';
  for (const [name, args] of ENCODERS) {
    if (forced && forced !== name) continue;
    if (!list.includes(' ' + name + ' ')) continue;
    if (name === 'libx264') return (encoderCache = { name, args });
    const test = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=1280x720:r=30:d=0.2', ...args, '-f', 'null', '-'], { windowsHide: true, timeout: 15000 });
    if (test.status === 0) return (encoderCache = { name, args });
  }
  throw Error('Tu FFmpeg no tiene un codificador H.264 para transmitir');
}

function createLive({ root, token, fetcher = fetch, base = process.env.RECORDS_YT_API || 'https://www.googleapis.com', ffmpeg, send = () => {} }) {
  const configFile = path.join(root, 'Recursos', 'Partidos', 'youtube-live.json');
  const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { return {}; } };
  const saveConfig = c => { fs.mkdirSync(path.dirname(configFile), { recursive: true }); fs.writeFileSync(configFile, JSON.stringify(c, null, 2)); };
  let live = null; // { broadcastId, streamId, ingest, watchUrl, liveChatId, startedAt, reconnects, child, stats, stopping }

  async function api(method, url, body, retry = true) {
    const response = await fetcher(base + url, { method, headers: { Authorization: 'Bearer ' + await token(false), ...(body ? { 'Content-Type': Buffer.isBuffer(body) ? body.type || 'image/jpeg' : 'application/json; charset=UTF-8' } : {}) }, body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined });
    if (response.status === 401 && retry) { await token(true); return api(method, url, body, false); }
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      const hints = {
        liveStreamingNotEnabled: 'Tu canal todavía no tiene activados los directos. Actívalos en YouTube Studio (la primera vez tarda hasta 24 h).',
        insufficientPermissions: 'Falta el permiso de YouTube. Vuelve a conectar el canal.', quotaExceeded: 'Se agotó la cuota diaria de la API de YouTube. Inténtalo mañana.',
        invalidTransition: 'YouTube todavía no recibe la señal: espera unos segundos y vuelve a intentarlo.', redundantTransition: 'El live ya estaba en ese estado.',
      };
      const error = Error(hints[reason] || 'YouTube respondió ' + response.status + (reason ? ' · ' + reason : '') + (data?.error?.message ? ' · ' + data.error.message : ''));
      error.reason = reason;
      throw error;
    }
    return data;
  }

  /** La clave de transmisión reutilizable del canal (se crea una sola vez). */
  async function ensureStream(quality) {
    const config = readConfig();
    const key = 'stream' + quality;
    if (config[key]) {
      const found = await api('GET', '/youtube/v3/liveStreams?part=id,cdn,status&id=' + encodeURIComponent(config[key]));
      if (found.items?.length) return found.items[0];
    }
    const created = await api('POST', '/youtube/v3/liveStreams?part=id,snippet,cdn,contentDetails,status', {
      snippet: { title: '11 Récords Studio · ' + quality }, cdn: { frameRate: '30fps', ingestionType: 'rtmp', resolution: quality }, contentDetails: { isReusable: true },
    });
    saveConfig({ ...config, [key]: created.id });
    return created;
  }

  async function prepare({ title, description = '', privacy = 'unlisted', latency = 'normal', quality = '1080p', thumbnail = null }) {
    if (live?.child) throw Error('Ya hay una transmisión en curso');
    title = String(title || '').replace(/[<>]/g, '').trim().slice(0, 100);
    if (!title) throw Error('Escribe el título del live');
    if (!QUALITY[quality]) quality = '1080p';
    const stream = await ensureStream(quality);
    const info = stream.cdn?.ingestionInfo || {};
    const address = info.rtmpsIngestionAddress || info.ingestionAddress;
    if (!address || !info.streamName) throw Error('YouTube no entregó la dirección de transmisión');
    const broadcast = await api('POST', '/youtube/v3/liveBroadcasts?part=id,snippet,status,contentDetails', {
      snippet: { title, description: String(description).replace(/[<>]/g, '').slice(0, 4900), scheduledStartTime: new Date(Date.now() + 60000).toISOString() },
      status: { privacyStatus: PRIVACY.includes(privacy) ? privacy : 'unlisted', selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: true, enableAutoStop: false, enableDvr: true, latencyPreference: LATENCY.includes(latency) ? latency : 'normal', monitorStream: { enableMonitorStream: false } },
    });
    await api('POST', '/youtube/v3/liveBroadcasts/bind?part=id,contentDetails&id=' + encodeURIComponent(broadcast.id) + '&streamId=' + encodeURIComponent(stream.id));
    const warnings = [];
    if (thumbnail?.length) {
      try { const img = Buffer.from(thumbnail); img.type = 'image/jpeg'; await api('POST', '/upload/youtube/v3/thumbnails/set?videoId=' + encodeURIComponent(broadcast.id), img); }
      catch (error) { warnings.push('No se pudo poner la miniatura: ' + error.message + ' (para miniaturas propias el canal debe estar verificado por teléfono)'); }
    }
    live = { broadcastId: broadcast.id, streamId: stream.id, quality, ingest: address.replace(/\/$/, '') + '/' + info.streamName, watchUrl: 'https://youtu.be/' + broadcast.id,
      studioUrl: 'https://studio.youtube.com/video/' + broadcast.id + '/livestreaming', liveChatId: broadcast.snippet?.liveChatId || null, title, reconnects: 0, child: null, stats: {}, startedAt: null };
    return { ...publicState(), warnings };
  }

  const publicState = () => live ? { broadcastId: live.broadcastId, watchUrl: live.watchUrl, studioUrl: live.studioUrl, liveChatId: live.liveChatId, title: live.title, sending: Boolean(live.child), reconnects: live.reconnects, startedAt: live.startedAt, encoder: live.encoder || null, stats: live.stats } : null;

  /** Arranca FFmpeg (WebM por stdin → H.264/AAC → RTMPS). Se llama otra vez para reconectar. */
  function start() {
    if (!live) throw Error('Primero pulsa «Preparar live»');
    if (live.child) return publicState();
    const encoder = pickEncoder(ffmpeg);
    const q = QUALITY[live.quality];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:2', '-fflags', '+genpts+nobuffer', '-probesize', '1M', '-analyzeduration', '1000000', '-f', 'matroska,webm', '-i', 'pipe:0',
      ...(q.scale ? ['-vf', 'scale=' + q.scale] : []), '-r', '30', ...encoder.args, '-b:v', q.bitrate + 'k', '-maxrate', q.bitrate + 'k', '-bufsize', (q.bitrate * 2) + 'k',
      '-g', '60', '-keyint_min', '60', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-flvflags', 'no_duration_filesize', '-f', 'flv', live.ingest];
    const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    live.child = child; live.encoder = encoder.name; live.startedAt ||= new Date().toISOString(); live.stopping = false;
    let errors = '';
    // Vigilante: si llegan fragmentos pero FFmpeg deja de sacar video 12 s (internet caído
    // sin cortar la conexión), se reinicia la señal.
    const watch = { out: null, at: Date.now() };
    live.lastWrite = 0;
    const watchdog = setInterval(() => {
      if (!live || live.child !== child) return clearInterval(watchdog);
      if (live.stats.out_time_ms !== watch.out) { watch.out = live.stats.out_time_ms; watch.at = Date.now(); return; }
      if (Date.now() - watch.at > STALL && Date.now() - live.lastWrite < 3000) { errors += 'La señal no avanza (sin conexión)\n'; child.kill('SIGKILL'); }
    }, 1000);
    child.stdin.on('error', () => {});
    child.stderr.on('data', chunk => {
      const textChunk = chunk.toString();
      for (const line of textChunk.split('\n')) {
        const m = /^(fps|bitrate|drop_frames|speed|out_time_ms)=(.*)$/.exec(line.trim());
        if (m) live && (live.stats[m[1]] = m[2]);
        else if (line.trim()) errors = (errors + line + '\n').slice(-1500);
      }
    });
    child.on('close', code => {
      clearInterval(watchdog);
      if (!live || live.child !== child) return;
      live.child = null;
      if (live.stopping) return;
      // Se cortó (internet, YouTube): la pantalla vuelve a empezar la señal sola.
      live.reconnects++;
      send({ kind: 'stream', state: 'reconnecting', code, reconnects: live.reconnects, message: errors.trim().split('\n').at(-1) || 'Se perdió la conexión' });
    });
    send({ kind: 'stream', state: 'sending', encoder: encoder.name });
    return publicState();
  }

  function write(data) {
    if (!live?.child) return false;
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'base64');
    live.child.stdin.write(buffer);
    live.lastWrite = Date.now();
    return true;
  }

  async function stopSending() {
    if (!live?.child) return;
    const child = live.child;
    live.stopping = true;
    await new Promise(resolve => { const t = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 8000); child.once('close', () => { clearTimeout(t); resolve(); }); child.stdin.end(); });
    live.child = null;
  }

  async function status() {
    if (!live) return { live: null };
    const [s, b] = await Promise.all([
      api('GET', '/youtube/v3/liveStreams?part=id,status&id=' + encodeURIComponent(live.streamId)).catch(e => ({ error: e.message })),
      api('GET', '/youtube/v3/liveBroadcasts?part=id,status,snippet&id=' + encodeURIComponent(live.broadcastId)).catch(e => ({ error: e.message })),
    ]);
    const st = s.items?.[0]?.status || {}, bs = b.items?.[0] || {};
    if (bs.snippet?.liveChatId) live.liveChatId = bs.snippet.liveChatId;
    return { live: publicState(), stream: st.streamStatus || 'desconocido', health: st.healthStatus?.status || 'noData', issues: (st.healthStatus?.configurationIssues || []).map(i => i.description || i.reason).slice(0, 3), lifeCycle: bs.status?.lifeCycleStatus || 'desconocido', error: s.error || b.error || null };
  }

  // ── Chat del live (fase 5) ─────────────────────────────────────────────────
  let chatTarget = null; // liveChatId de otro live (pegado por enlace) cuando no se transmite desde la app
  const ytId = s => { const m = /(?:youtu\.be\/|v=|\/live\/|\/shorts\/|^)([\w-]{11})(?:[?&#/]|$)/.exec(String(s || '').trim()); return m ? m[1] : null; };
  /** Lee el chat de cualquier live tuyo o público pegando su enlace (si transmites con OBS u otro programa). */
  async function attachChat(url) {
    const id = ytId(url);
    if (!id) throw Error('Pega el enlace del live (youtube.com/watch?v=… o youtu.be/…)');
    const data = await api('GET', '/youtube/v3/videos?part=liveStreamingDetails,snippet&id=' + encodeURIComponent(id));
    const chat = data.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
    if (!chat) throw Error('Ese video no tiene un chat en vivo activo');
    chatTarget = chat;
    return { liveChatId: chat, title: data.items[0].snippet?.title || '' };
  }
  const chatMessage = m => {
    const s = m.snippet || {}, a = m.authorDetails || {};
    const money = s.superChatDetails || s.superStickerDetails || null;
    return { id: m.id, at: s.publishedAt || null, type: s.type || 'textMessageEvent', text: String(s.displayMessage || s.textMessageDetails?.messageText || money?.userComment || '').slice(0, 300),
      author: String(a.displayName || 'Anónimo').slice(0, 60), avatar: a.profileImageUrl || '', owner: !!a.isChatOwner, mod: !!a.isChatModerator, member: !!a.isChatSponsor, verified: !!a.isVerified,
      amount: money?.amountDisplayString || null, micros: Number(money?.amountMicros) || 0, tier: Number(money?.tier) || 0,
      ...(s.newSponsorDetails || s.type === 'newSponsorEvent' ? { member: true, newMember: true } : {}) };
  };
  /** Mensajes nuevos del chat. Devuelve también cuánto esperar antes de volver a pedir (lo marca YouTube). */
  async function chat({ pageToken = '' } = {}) {
    let id = live?.liveChatId || chatTarget;
    if (!id && live) { try { await status(); } catch {} id = live?.liveChatId; }
    if (!id) return { ready: false, messages: [], wait: 5000, next: '' };
    const data = await api('GET', '/youtube/v3/liveChat/messages?part=id,snippet,authorDetails&maxResults=200&liveChatId=' + encodeURIComponent(id) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    return { ready: true, messages: (data.items || []).map(chatMessage), next: data.nextPageToken || '', wait: Math.max(2000, Math.min(20000, Number(data.pollingIntervalMillis) || 5000)), ended: !!data.offlineAt };
  }

  /** Corta la señal y cierra el live en YouTube. */
  async function end() {
    if (!live) return { ended: false };
    await stopSending();
    let closed = true, message = '';
    try { await api('POST', '/youtube/v3/liveBroadcasts/transition?part=id,status&broadcastStatus=complete&id=' + encodeURIComponent(live.broadcastId)); }
    catch (error) { closed = false; message = error.reason === 'invalidTransition' ? 'El live nunca llegó a salir al aire; puedes borrarlo en YouTube Studio.' : error.message; }
    const done = { ended: true, closed, message, watchUrl: live.watchUrl, reconnects: live.reconnects };
    live = null;
    return done;
  }

  return { prepare, start, write, stopSending, status, end, state: publicState, ensureStream, chat, attachChat, chatMessage, detachChat: () => { chatTarget = null; return true; } };
}

module.exports = { createLive, pickEncoder, ENCODERS, QUALITY };
