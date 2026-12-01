'use strict';
/**
 * YouTube falso para las pruebas de la transmisión: responde a liveStreams,
 * liveBroadcasts (insert, bind, transition, list) y thumbnails.set, y apunta la
 * clave a un servidor RTMP local (FFmpeg escuchando) que guarda lo que llega.
 */
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function freePort() { return new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }); }

async function fakeYouTube({ dir, ffmpeg }) {
  const rtmpPort = await freePort();
  const calls = [];
  const state = { stream: null, broadcast: null, received: path.join(dir, 'recibido.flv'), status: 'ready', streamStatus: 'inactive' };
  let rtmp = null;
  const listen = () => { rtmp = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-listen', '1', '-f', 'flv', '-i', 'rtmp://127.0.0.1:' + rtmpPort + '/live2/clave-secreta', '-c', 'copy', state.received], { stdio: 'ignore' }); };
  listen();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization, type: req.headers['content-type'], body: /json/.test(req.headers['content-type'] || '') ? JSON.parse(body.toString() || '{}') : body.length });
      const json = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (req.headers.authorization !== 'Bearer token-ok') return json(401, { error: { message: 'bad token' } });
      const p = url.pathname;
      if (p === '/youtube/v3/liveStreams' && req.method === 'POST') {
        state.stream = { id: 'stream1', cdn: { ingestionInfo: { ingestionAddress: 'rtmp://127.0.0.1:' + rtmpPort + '/live2', streamName: 'clave-secreta' } } };
        return json(200, state.stream);
      }
      if (p === '/youtube/v3/liveStreams' && req.method === 'GET') return json(200, { items: state.stream && url.searchParams.get('id') === state.stream.id ? [{ ...state.stream, status: { streamStatus: state.streamStatus, healthStatus: { status: state.streamStatus === 'active' ? 'good' : 'noData' } } }] : [] });
      if (p === '/youtube/v3/liveBroadcasts' && req.method === 'POST') { state.broadcast = { id: 'bc' + calls.length, snippet: { liveChatId: 'chat1' } }; return json(200, state.broadcast); }
      if (p === '/youtube/v3/liveBroadcasts' && req.method === 'GET') return json(200, { items: [{ id: state.broadcast?.id, status: { lifeCycleStatus: state.status }, snippet: { liveChatId: 'chat1' } }] });
      if (p === '/youtube/v3/liveBroadcasts/bind') return json(200, { id: url.searchParams.get('id') });
      if (p === '/youtube/v3/liveBroadcasts/transition') { if (state.status !== 'live') return json(403, { error: { errors: [{ reason: 'invalidTransition' }] } }); state.status = 'complete'; return json(200, { id: url.searchParams.get('id'), status: { lifeCycleStatus: 'complete' } }); }
      if (p === '/upload/youtube/v3/thumbnails/set') return json(200, { items: [{}] });
      // Chat del live: devuelve los mensajes desde el pageToken (posición) y pide volver en 1 s.
      if (p === '/youtube/v3/liveChat/messages') {
        const from = Number(url.searchParams.get('pageToken') || 0), list = state.chat || [];
        return json(200, { items: list.slice(from), nextPageToken: String(list.length), pollingIntervalMillis: 1000 });
      }
      if (p === '/youtube/v3/videos') return json(200, { items: url.searchParams.get('id') === 'abcdefghijk' ? [{ id: 'abcdefghijk', snippet: { title: 'Live de OBS' }, liveStreamingDetails: { activeLiveChatId: 'chat-obs' } }] : [] });
      json(404, { error: { message: 'no' } });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    base: 'http://127.0.0.1:' + server.address().port, calls, state, rtmpPort, relisten: listen,
    waitRtmp: () => new Promise(r => { if (rtmp.exitCode !== null) return r(); rtmp.once('close', r); }),
    // En Windows no existe SIGCONT (lanzaría ENOSYS y el FFmpeg de escucha dejaría la prueba colgada).
    close: async () => {
      server.close(); server.closeAllConnections?.();
      if (!rtmp || rtmp.exitCode !== null || rtmp.signalCode) return;
      if (process.platform !== 'win32') try { rtmp.kill('SIGCONT'); } catch {}
      try { rtmp.kill('SIGKILL'); } catch {}
    },
    /** Congela el servidor RTMP sin cortar la conexión (internet colgado). Solo Linux/macOS. */
    freeze: () => rtmp.kill('SIGSTOP'),
  };
}

module.exports = { fakeYouTube };
