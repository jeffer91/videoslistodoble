'use strict';
// La cadencia se mide sobre los paquetes ORIGINALES, antes de que fps=30
// pueda esconder huecos. Memoria acotada: nunca se guarda una lista de frames.
const TARGET = 30, MIN_FPS = 27, GAP = 0.12, MAX_AV_SKEW = 0.35, MAX_EVENTS = 60;
function createTimingScan({ gap = GAP } = {}) {
  const tracks = new Map(), issues = [];
  let issueCount = 0;
  const issue = (kind, start, end) => {
    issueCount++;
    if (issues.length < MAX_EVENTS) issues.push({ kind, start: Math.max(0, +start.toFixed(3)), end: Math.max(0, +end.toFixed(3)) });
  };
  function packet(kind, pts, duration = 0) {
    if (!['video', 'audio'].includes(kind) || !Number.isFinite(pts)) return;
    let t = tracks.get(kind);
    if (!t) { t = { first: pts, last: pts, end: pts, count: 0, missing: 0, maxGap: 0 }; tracks.set(kind, t); }
    if (t.count) {
      const dt = pts - t.last;
      if (kind === 'video') {
        t.maxGap = Math.max(t.maxGap, dt);
        if (dt > 1.5 / TARGET) t.missing += Math.max(0, Math.round(dt * TARGET) - 1);
        if (dt > gap) {
          issue('hueco', t.last + 1 / TARGET, pts);
        }
        // VP8/VP9 de MediaRecorder se almacenan en orden de presentación.
        if (dt < -0.005) issue('tiempo', pts, t.last);
      } else if (dt > Math.max(0.2, (t.lastDuration || 0) + 0.12)) issue('audio', t.last + (t.lastDuration || 0.02), pts);
    }
    if (kind === 'video') {
      if (t.windowStart === undefined) { t.windowStart = pts; t.windowCount = 0; }
      if (pts - t.windowStart >= 1.5) {
        if (t.windowCount / (pts - t.windowStart) < 26) issue('fps', t.windowStart, pts);
        t.windowStart = pts; t.windowCount = 0;
      }
      t.windowCount++;
    }
    t.count++;
    t.first = Math.min(t.first, pts);
    t.last = Math.max(t.last, pts);
    t.lastDuration = duration > 0 ? duration : 0;
    t.end = Math.max(t.end, pts + (duration > 0 ? duration : kind === 'video' ? 1 / TARGET : 0.02));
  }
  function finish() {
    const v = tracks.get('video'), a = tracks.get('audio');
    const duration = v ? v.end - v.first : 0;
    const fps = duration > 0 ? v.count / duration : 0;
    const skew = v && a ? Math.max(Math.abs(v.first - a.first), Math.abs(v.end - a.end)) : null;
    if (!v || !a) issue('pistas', 0, duration);
    if (fps < MIN_FPS) issue('fps', 0, duration);
    if (skew !== null && skew > MAX_AV_SKEW) issue('sincronizacion', Math.min(a.end, v.end), Math.max(a.end, v.end));
    return { fps: +fps.toFixed(2), frames: v?.count || 0, duration: +duration.toFixed(3),
      missing: v?.missing || 0, maxGap: +(v?.maxGap || 0).toFixed(3), skew: skew === null ? null : +skew.toFixed(3),
      issueCount, issues, ok: issueCount === 0 };
  }
  return { packet, issue, finish };
}
/** `packets`: archivo creado por la app; la cadencia se lee de los paquetes ordenados, sin decodificar dos veces. */
async function analyze(file, media, { duration = 0, signal, fpsTarget = TARGET, until = 0, freezeFilter = null, packets = false, threads = 2, strict = false } = {}) {
  // Tomas de cámara: también cuentan las trabas cortas (dos imágenes seguidas perdidas o 0,4 s clavada).
  const scanner = createTimingScan({ gap: strict ? .09 : GAP });
  const limit = Math.max(120000, Math.ceil((until || duration) * 3000 + 30000));
  const interval = until > 0 ? ['-read_intervals', '%+' + until.toFixed(3)] : [];
  // stream_index de video/audio no se presupone (algunos archivos llevan audio primero).
  const streams = await media.command(media.toolPath('ffprobe'), ['-v', 'error', '-show_entries', 'stream=index,codec_type,has_b_frames', '-of', 'json', file], signal, null, undefined, { hardMs: 60000 });
  const kinds = new Map(JSON.parse(streams.stdout).streams.map(s => [String(s.index), s.codec_type]));
  // B-frames pueden reordenar paquetes: para esos archivos se usa el tiempo de
  // presentación de los frames decodificados, que también sirve para videos antiguos.
  const reordered = JSON.parse(streams.stdout).streams.some(s => s.codec_type === 'video' && s.has_b_frames > 0);
  const pace = async () => {
  if (packets) {
    const frames = [];
    await media.command(media.toolPath('ffprobe'), ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'compact=p=0:nk=0', file], signal, null, undefined, {
      hardMs: limit, onStdoutLine: line => {
        const f = Object.fromEntries(line.split('|').map(s => s.split('=')).filter(s => s.length === 2));
        if (f.pts_time && f.pts_time !== 'N/A') frames.push([kinds.get(f.stream_index), Number(f.pts_time), Number(f.duration_time)]);
      }
    });
    frames.sort((a, b) => a[1] - b[1]).forEach(f => scanner.packet(...f));
  } else if (!reordered) {
    await media.command(media.toolPath('ffprobe'), ['-v', 'error', ...interval, '-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'compact=p=0:nk=0', file], signal, null, undefined, {
      hardMs: limit, onStdoutLine: line => {
        const fields = Object.fromEntries(line.split('|').map(s => s.split('=')).filter(s => s.length === 2));
        if (fields.pts_time && fields.pts_time !== 'N/A') scanner.packet(kinds.get(fields.stream_index), Number(fields.pts_time), Number(fields.duration_time));
      }
    });
  } else {
    await media.command(media.toolPath('ffprobe'), ['-v', 'error', ...interval, '-show_entries', 'frame=media_type,best_effort_timestamp_time,pkt_duration_time,duration_time', '-of', 'compact=p=0:nk=0', file], signal, null, undefined, {
      hardMs: limit, onStdoutLine: line => {
        const f = Object.fromEntries(line.split('|').map(s => s.split('=')).filter(s => s.length === 2));
        if (f.best_effort_timestamp_time && f.best_effort_timestamp_time !== 'N/A') scanner.packet(f.media_type, Number(f.best_effort_timestamp_time), Number(f.duration_time || f.pkt_duration_time));
      }
    });
  }
  };
  const pacing = pace(); pacing.catch(() => {});
  let freezeStart = null, tail = '';
  const freezeIssue=(start,end)=>{if(!freezeFilter||freezeFilter(start,end))scanner.issue('congelado',start,end);};
  const freezeLine = line => {
    const start = /freeze_start:\s*(-?[\d.]+)/.exec(line);
    const end = /freeze_end:\s*(-?[\d.]+)/.exec(line);
    if (start) freezeStart = Number(start[1]);
    if (end && freezeStart !== null) { freezeIssue(freezeStart, Number(end[1])); freezeStart = null; }
  };
  try {
    // Decodificación completa: además detecta corrupción y fotogramas casi
    // idénticos durante >=1 s. Reducir resolución únicamente para el análisis.
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-nostats', '-loglevel', 'info', '-xerror', '-threads', String(threads), '-i', file,
      '-map', '0:v:0', '-map', '0:a:0', ...(until > 0 ? ['-t', until.toFixed(3)] : []), '-vf', 'scale=320:-2,' + (strict ? 'freezedetect=n=-80dB:d=0.4' : 'freezedetect=n=-55dB:d=1'), '-filter_threads', '1', '-f', 'null', '-'],
    signal, chunk => { const lines = (tail + chunk).split(/\r?\n/); tail = lines.pop(); for (const l of lines) freezeLine(l); }, undefined, { hardMs: limit });
    freezeLine(tail);
  } catch (error) {
    if (signal?.aborted) throw error;
    scanner.issue('decodificacion', 0, duration);
  }
  await pacing;
  if (freezeStart !== null) freezeIssue(freezeStart, Math.max(until || duration, freezeStart + 1));
  return { ...scanner.finish(), version: 2, target: fpsTarget };
}
const label = { hueco: 'Salto de imagen', fps: 'FPS insuficientes', congelado: 'Posible imagen congelada', sincronizacion: 'Audio y video desfasados', audio: 'Salto de audio', pistas: 'Falta imagen o sonido', tiempo: 'Tiempos de video incorrectos', decodificacion: 'Error al decodificar', interrumpida: 'Grabación interrumpida' };
function message(report) {
  if (!report) return 'Sin análisis de fluidez';
  if (report.ok) return report.fps.toFixed(1) + ' FPS · Sin interrupciones detectadas';
  const first = report.issues[0];
  return report.fps.toFixed(1) + ' FPS · ' + report.issueCount + ' alerta(s)' + (first ? ' · ' + (label[first.kind] || first.kind) + ' en ' + first.start.toFixed(2) + ' s' : '');
}
module.exports = { createTimingScan, analyze, message, TARGET, MIN_FPS, GAP, MAX_AV_SKEW };
