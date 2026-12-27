'use strict';
/** Grabador en su propio proceso (ventana oculta). Solo cámara, micrófono, compresión y disco: aquí no se dibuja nada. */
(() => {
  const MODES = [
    { id: 'gpu', mime: 'video/webm;codecs=h264,opus', bits: 16e6, w: 1920, h: 1080, name: '1080p con tarjeta de video' },
    { id: 'cpu', mime: 'video/webm;codecs=vp8,opus', bits: 10e6, w: 1920, h: 1080, name: '1080p' },
    { id: 'lite', mime: 'video/webm;codecs=vp8,opus', bits: 7e6, w: 1280, h: 720, name: '720p' }
  ];
  let stream = null, key = '', mode = MODES[1], session = null, gpu = null;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const live = () => Boolean(stream?.getVideoTracks().some(t => t.readyState === 'live') && stream.getAudioTracks().some(t => t.readyState === 'live'));
  function close() { const old = stream; stream = null; key = ''; old?.getTracks().forEach(t => t.stop()); return true; }
  async function open({ cam = '', mic = '' }) {
    if (session) throw Error('Ya hay una grabación activa');
    const wanted = cam + '|' + mic; if (live() && key === wanted) return true;
    close();
    const made = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 }, ...(cam ? { deviceId: { exact: cam } } : {}) },
      audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, ...(mic ? { deviceId: { exact: mic } } : {}) } });
    stream = made; key = wanted;
    for (const t of made.getTracks()) t.addEventListener('ended', () => { if (stream === made && session) window.capture.event({ type: 'ended', reason: (t.kind === 'audio' ? 'Micrófono' : 'Cámara') + ' desconectado' }); });
    return true;
  }
  async function hasGpu() {
    if (gpu !== null) return gpu;
    try { gpu = MediaRecorder.isTypeSupported(MODES[0].mime) && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1920, height: 1080, framerate: 30, bitrate: 16e6, hardwareAcceleration: 'prefer-hardware' })).supported === true; } catch { gpu = false; }
    return gpu;
  }
  async function use(next) { mode = next; await stream.getVideoTracks()[0].applyConstraints({ width: { ideal: mode.w }, height: { ideal: mode.h }, frameRate: { ideal: 30, max: 30 } }).catch(() => {}); }
  const recorderOf = m => new MediaRecorder(stream, { mimeType: m.mime, videoBitsPerSecond: m.bits, audioBitsPerSecond: 160000 });

  // ── Prueba antes de grabar: graba de verdad unos segundos y cuenta las imágenes ──
  async function cameraRate(seconds) {
    const track = stream.getVideoTracks()[0].clone(); let n = 0, first = null, last = null, run = true;
    try {
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      (async () => { while (run) { const r = await reader.read(); if (r.done) break; const t = r.value.timestamp / 1e6; r.value.close(); first ??= t; last = t; n++; } })().catch(() => {});
      await wait(seconds * 1000); run = false; reader.cancel().catch(() => {});
      return n > 1 && last > first ? (n - 1) / (last - first) : 0;
    } catch { await wait(Math.max(0, seconds * 1000)); return null; } finally { track.stop(); }
  }
  async function measure(m, seconds) {
    await use(m); await wait(300);
    const watch = window.TakeWatch.create(), rec = recorderOf(m); let work = Promise.resolve(), error = null;
    rec.ondataavailable = e => { work = work.then(async () => { watch.push(new Uint8Array(await e.data.arrayBuffer())); }); };
    rec.onerror = e => { error = e.error?.message || 'codificador'; };
    const stopped = new Promise(r => { rec.onstop = r; });
    rec.start(500); const camera = await cameraRate(seconds);
    if (rec.state !== 'inactive') rec.stop(); await Promise.race([stopped, wait(3000)]); await work;
    const r = watch.report();
    // El primer segundo es el arranque del codificador; la grabación real lo descarta igual.
    const bad = r.issues.filter(i => i.at > 1);
    return { mode: m.id, name: m.name, camera, fps: r.fps, ok: !error && r.readable && r.seconds > seconds * .6 && r.fps >= 27 && !bad.length, error, worst: bad.reduce((n, i) => Math.max(n, i.length || 0), 0) };
  }
  async function test({ seconds = 6 } = {}) {
    if (session) throw Error('Ya hay una grabación activa'); if (!live()) throw Error('La cámara no está activa');
    const disk = await window.capture.disk().catch(() => ({ mbps: 0 })), say = message => window.capture.event({ type: 'test', message });
    if (disk.mbps < 8) return { ok: false, cause: 'disco', disk };
    const list = (await hasGpu()) ? MODES : MODES.slice(1), tries = []; let exposure = false;
    for (let i = 0; i < list.length; i++) {
      say(i ? 'Probando en ' + list[i].name + '…' : 'Probando la grabación ' + seconds + ' segundos…');
      const r = await measure(list[i], seconds); tries.push(r);
      if (r.ok) return { ok: true, name: r.name, mode: r.mode, fps: r.fps, disk, exposure, tries };
      if (r.camera !== null && r.camera < 27) {
        // Casi siempre es poca luz: la cámara alarga cada imagen. Se intenta fijar una exposición corta una vez.
        const t = stream.getVideoTracks()[0], caps = t.getCapabilities?.() || {};
        if (!exposure && caps.exposureMode?.includes('manual') && caps.exposureTime) { exposure = true; say('La cámara va lenta: ajustando la exposición…'); await t.applyConstraints({ advanced: [{ exposureMode: 'manual', exposureTime: Math.max(caps.exposureTime.min, Math.min(caps.exposureTime.max, 300)) }] }).catch(() => {}); i--; continue; }
        if (exposure) await t.applyConstraints({ advanced: [{ exposureMode: 'continuous' }] }).catch(() => {});
        return { ok: false, cause: 'camara', camera: r.camera, disk, tries };
      }
    }
    return { ok: false, cause: 'equipo', disk, tries };
  }

  // ── Grabación ──
  // `tolerant`: los saltos pequeños se avisan sin cortar la toma; solo se detiene si la cámara se queda parada de verdad.
  const FROZEN = 4;
  function issue(s, i) { if (s.tolerant) return window.capture.event({ type: 'issue', minor: true, issue: i, text: window.TakeWatch.explain(i) }); if (s.flagged) return; s.flagged = true; window.capture.event({ type: 'issue', issue: i, text: window.TakeWatch.explain(i) }); }
  async function start({ id, takeId, tolerant = false }) {
    if (session) throw Error('Ya hay una grabación activa'); if (!live()) throw Error('La cámara no está activa');
    // El arranque del codificador puede perder alguna imagen: se comprueba el primer tramo antes de dar la señal.
    for (let attempt = 0; ; attempt++) {
      const rec = recorderOf(mode), s = { rec, id, takeId, n: 0, writes: Promise.resolve(), pending: 0, bytes: 0, watch: window.TakeWatch.create(), error: null, flagged: false, tolerant, warm: true, first: [], began: performance.now() };
      s.stopped = new Promise(r => { rec.onstop = () => { r(); if (session === s && !s.stopping) window.capture.event({ type: 'ended', reason: 'La grabación se detuvo inesperadamente' }); }; });
      rec.onerror = e => { s.error ||= e.error?.message || 'codificador'; window.capture.event({ type: 'ended', reason: 'Error de captura: ' + s.error }); };
      const save = (bytes, size) => {
        const sequence = s.n++; s.pending++; s.bytes += size;
        s.writes = s.writes.then(async () => { if (s.error) return; await window.capture.append({ id, takeId, sequence, data: bytes }); })
          .catch(e => { s.error ||= 'El disco no guardó la grabación: ' + e.message; window.capture.event({ type: 'ended', reason: s.error }); }).finally(() => { s.pending--; s.bytes -= size; });
        if (s.bytes > 64 * 1024 * 1024 && !s.error) { s.error = 'El disco no mantiene el ritmo de la grabación'; window.capture.event({ type: 'ended', reason: s.error }); }
      };
      let reading = Promise.resolve(); s.reading = () => reading;
      rec.ondataavailable = e => { if (!e.data.size || s.dropped) return; const size = e.data.size; reading = reading.then(async () => {
        const bytes = await e.data.arrayBuffer(); if (s.dropped) return;
        const found = s.watch.push(new Uint8Array(bytes)), r = s.watch.report();
        if (s.warm) { s.first.push([bytes, size]); s.early = (s.early || []).concat(found); return; }
        save(bytes, size);
        if (found.length && !s.stopping) issue(s, found[0]);
        if (s.tolerant && !s.stopping && !s.flagged && r.audioLast !== null && r.last !== null && r.audioLast - r.last > FROZEN) { s.flagged = true; window.capture.event({ type: 'ended', reason: 'La cámara dejó de enviar imagen' }); }
        window.capture.event({ type: 'live', fps: r.fps, frames: r.frames, pending: s.pending, seconds: r.last || 0 });
      }); };
      session = s; rec.start(500);
      for (let k = 0; k < 40 && !(s.watch.report().frames >= 15) && !s.error; k++) await wait(50);
      await reading;
      const r = s.watch.report();
      if (s.error || !r.readable) { s.dropped = s.stopping = true; session = null; if (rec.state !== 'inactive') rec.stop(); throw Error(s.error || 'La cámara no entregó imágenes'); }
      if (s.early?.length && attempt < 3) { s.dropped = s.stopping = true; session = null; rec.stop(); await s.stopped; continue; }
      s.warm = false; for (const x of s.first) save(...x); s.first = [];
      return { elapsed: (performance.now() - s.began) / 1000, mode: mode.name };
    }
  }
  async function stop() {
    const s = session; if (!s) return { chunks: 0 };
    s.stopping = true; if (s.rec.state !== 'inactive') s.rec.stop();
    await Promise.race([s.stopped, wait(8000)]); await s.reading(); await Promise.race([s.writes, wait(40000).then(() => { s.error ||= 'No se confirmó el guardado de los fragmentos'; })]);
    session = null; return { chunks: s.n, error: s.error, report: s.watch.report() };
  }
  const ops = { open, close, test, start, stop, pause: () => { if (session?.rec.state === 'recording') session.rec.pause(); return true; }, resume: () => { if (session?.rec.state === 'paused') session.rec.resume(); return true; } };
  window.capture.onCommand((op, data) => { if (!Object.hasOwn(ops, op)) throw Error('Orden desconocida'); return ops[op](data); });
  // Solo para las pruebas automáticas: permite simular que el grabador se cae.
  window.captureDebug = { session: () => session };
})();
