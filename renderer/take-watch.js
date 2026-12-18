'use strict';
/**
 * Vigilante de la grabación. Lee los fragmentos reales que produce MediaRecorder (WebM/Matroska) mientras se graba
 * y mide los tiempos de cada imagen: es lo que de verdad queda en el archivo, no lo que se ve en la pantalla.
 */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.TakeWatch = api; })(typeof window !== 'undefined' ? window : globalThis, () => {
  // Más de 90 ms sin imagen = se perdieron al menos dos seguidas: ya se nota.
  const GAP = .09, MIN_FPS = 27;
  const SEGMENT = 0x18538067, CLUSTER = 0x1F43B675, TRACKS = 0x1654AE6B, ENTRY = 0xAE, GROUP = 0xA0;
  const INSIDE = new Set([SEGMENT, CLUSTER, TRACKS, ENTRY, GROUP]);
  function vint(b, i, id) {
    if (i >= b.length) return null;
    let n = 1; for (let m = 0x80; n <= 8 && !(b[i] & m); m >>= 1) n++;
    if (n > 8) return { bad: true }; if (i + n > b.length) return null;
    let v = id ? b[i] : b[i] & (0xFF >> n), all = !id && v === (0xFF >> n);
    for (let k = 1; k < n; k++) { v = v * 256 + b[i + k]; if (b[i + k] !== 0xFF) all = false; }
    return { v, n, unknown: all };
  }
  const uint = (b, i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[i + k]; return v; };
  function create({ gap = GAP, minFps = MIN_FPS } = {}) {
    let rest = new Uint8Array(0), cluster = 0, scale = 1e6, track = {}, broken = false;
    const video = { track: null, last: null, first: null, stuck: false, frames: 0, maxGap: 0, win: [], issues: [] }; let audioLast = null;
    function frame(t) {
      if (video.last !== null) {
        const d = t - video.last; if (d <= 0) return;
        video.maxGap = Math.max(video.maxGap, d);
        if (d > gap) video.issues.push({ kind: 'hueco', at: video.last, length: d });
      } else video.first = t;
      video.last = t; video.stuck = false; video.frames++; video.win.push(t);
      while (video.win.length && t - video.win[0] > 2) video.win.shift();
      if (t - video.first >= 2.5 && (video.win.length - 1) / (t - video.win[0]) < minFps && !video.issues.some(x => x.kind === 'fps' && t - x.at < 2)) video.issues.push({ kind: 'fps', at: video.win[0], fps: (video.win.length - 1) / (t - video.win[0]) });
    }
    function block(b, i) { const n = vint(b, i); if (!n || n.bad || i + n.n + 2 > b.length) return; let rel = b[i + n.n] * 256 + b[i + n.n + 1]; if (rel > 32767) rel -= 65536; const t = (cluster + rel) * scale / 1e9; if (n.v === video.track) frame(t); else audioLast = t; }
    /** Añade un fragmento; devuelve los problemas nuevos. */
    function push(bytes) {
      if (broken) return [];
      const seen = video.issues.length, b = new Uint8Array(rest.length + bytes.length); b.set(rest); b.set(bytes, rest.length);
      let i = 0;
      while (i < b.length) {
        const id = vint(b, i, true); if (!id) break; if (id.bad) { broken = true; break; }
        const size = vint(b, i + id.n); if (!size) break; if (size.bad) { broken = true; break; }
        const at = i + id.n + size.n;
        if (INSIDE.has(id.v)) { if (id.v === ENTRY) track = {}; i = at; continue; }
        if (at + size.v > b.length) break;
        if (id.v === 0xE7) cluster = uint(b, at, size.v);
        else if (id.v === 0x2AD7B1) scale = uint(b, at, size.v);
        else if (id.v === 0xD7) track.number = uint(b, at, size.v);
        else if (id.v === 0x83) track.type = uint(b, at, size.v);
        else if (id.v === 0xA3 || id.v === 0xA1) block(b, at);
        if (video.track === null && track.type === 1 && track.number) video.track = track.number;
        i = at + size.v;
      }
      rest = b.slice(i);
      // El sonido avanza y la imagen no: la cámara se quedó parada.
      if (audioLast !== null && video.last !== null && !video.stuck && audioLast - video.last > .6) { video.stuck = true; video.issues.push({ kind: 'hueco', at: video.last, length: audioLast - video.last }); }
      return video.issues.slice(seen);
    }
    const report = () => ({ frames: video.frames, seconds: video.last === null ? 0 : video.last - video.first, fps: video.frames > 1 ? (video.frames - 1) / (video.last - video.first) : 0, maxGap: video.maxGap, issues: video.issues.slice(), last: video.last, audioLast, readable: !broken && video.frames > 0 });
    return { push, report };
  }
  const explain = i => i.kind === 'hueco' ? 'El video se trabó ' + i.length.toFixed(2).replace('.', ',') + ' s' : 'El video bajó a ' + Math.round(i.fps) + ' imágenes por segundo';
  return { create, explain, GAP, MIN_FPS };
});
