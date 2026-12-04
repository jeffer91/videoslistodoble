'use strict';
/**
 * Cortar un video con muchos memes seguidos (tipo «20 plantillas de memes»)
 * en clips sueltos (Videos largos directos · Extras · fase 3).
 *
 * 1. FFmpeg busca los cortes: tramos en negro, cambios de escena y silencios.
 * 2. Se arman los tramos entre cortes; los de más de 15 s se parten por su
 *    cambio de escena más fuerte y los muy cortos (portadas «#1») se proponen
 *    desmarcados. Con IA, además se descartan portadas y al youtuber hablando.
 * 3. El usuario revisa en una cuadrícula (ver, marcar, ajustar) y guarda: cada
 *    clip pasa por el análisis de la fase 1 (nombre, emoción, fondo verde).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_LEN = 15, MIN_LEN = 0.6, SHORT = 1.2, MAX_SEGMENTS = 300;
const jobs = new Map();

/** Lee los avisos de FFmpeg: tramos negros y silencios. */
function parseLog(stderr) {
  const blacks = [], silences = [];
  for (const m of stderr.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)) blacks.push({ start: +m[1], end: +m[2] });
  let open = null;
  for (const line of stderr.split(/\r?\n/)) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line), e = /silence_end:\s*([\d.]+)/.exec(line);
    if (s) open = Math.max(0, +s[1]);
    if (e && open !== null) { silences.push({ start: open, end: +e[1] }); open = null; }
  }
  return { blacks, silences };
}

/** Cambios de escena del archivo de metadatos ({ t, score }). */
function parseScenes(text) {
  const out = [];
  let t = null;
  for (const line of String(text).split(/\r?\n/)) {
    const f = /pts_time:([\d.]+)/.exec(line);
    if (f) { t = +f[1]; continue; }
    const s = /lavfi\.scene_score=([\d.]+)/.exec(line);
    if (s && t !== null) out.push({ t, score: +s[1] });
  }
  return out;
}

/**
 * Tramos a partir de los cortes. Negro = corte seguro (y se salta el negro);
 * si casi no hay negros, un cambio de escena fuerte o uno junto a un silencio.
 */
function segment({ duration, blacks = [], scenes = [], silences = [] }) {
  const near = (t, list, pad = 0.6) => list.some(x => t >= x.start - pad && t <= x.end + pad);
  const cuts = [];
  for (const b of blacks) cuts.push({ at: b.start, skipTo: b.end, strength: 3, why: 'negro' });
  const fewBlacks = blacks.length < Math.max(2, duration / 40);
  for (const sc of scenes) {
    if (near(sc.t, blacks, 0.3)) continue;
    const quiet = near(sc.t, silences);
    if (sc.score >= 0.6 || (quiet && sc.score >= 0.3) || (fewBlacks && sc.score >= 0.45)) cuts.push({ at: sc.t, skipTo: sc.t, strength: sc.score + (quiet ? 0.5 : 0), why: quiet ? 'escena y silencio' : 'cambio de escena' });
  }
  cuts.sort((a, b) => a.at - b.at);
  // Tramos entre cortes (sin el negro).
  let pieces = [];
  let from = 0;
  for (const c of cuts) {
    if (c.at - from >= MIN_LEN) pieces.push({ start: from, end: c.at, why: c.why });
    from = Math.max(from, c.skipTo);
  }
  if (duration - from >= MIN_LEN) pieces.push({ start: from, end: duration, why: 'final' });
  // Demasiado largos: se parten por el cambio de escena más fuerte (o a los 15 s).
  const split = p => {
    if (p.end - p.start <= MAX_LEN) return [p];
    const inside = scenes.filter(s => s.t > p.start + 1.5 && s.t < p.end - 1.5).sort((a, b) => b.score - a.score)[0];
    const at = inside && inside.score >= 0.25 ? inside.t : p.start + MAX_LEN;
    return [...split({ start: p.start, end: at, why: p.why }), ...split({ start: at, end: p.end, why: 'partido por largo' })];
  };
  pieces = pieces.flatMap(split).slice(0, MAX_SEGMENTS);
  return pieces.map((p, i) => ({ i, start: round(p.start), end: round(p.end), why: p.why, keep: p.end - p.start >= SHORT, note: p.end - p.start < SHORT ? 'muy corto: ¿portada o número?' : '' }));
}
const round = n => Math.round(n * 100) / 100;

/** Analiza el video y prepara la revisión (miniaturas en base64 para la cuadrícula). */
async function analyze(file, { media, ai = null, signal, progress = () => {} }) {
  const info = await media.probe(file);
  if (!(info.duration > 2)) throw Error('El video es demasiado corto para cortarlo');
  if (info.duration > 60 * 60) throw Error('El video dura más de 1 hora: córtalo antes en partes');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-split-'));
  const id = crypto.randomUUID();
  try {
    progress({ message: 'Buscando dónde empieza y termina cada meme…', percent: 5 });
    const scenesFile = path.join(temp, 'escenas.txt');
    // Se ejecuta dentro de la carpeta temporal: así la ruta del archivo de escenas no lleva «C:\» (difícil de escapar en el filtro).
    const filter = "scale=160:-2,blackdetect=d=0.12:pix_th=0.10,select='gt(scene,0.25)',metadata=print:file=escenas.txt";
    const args = ['-hide_banner', '-nostats', '-i', path.resolve(file), '-vf', filter, ...(info.hasAudio ? ['-af', 'silencedetect=n=-38dB:d=0.35'] : ['-an']), '-f', 'null', '-'];
    const run = await media.command(media.toolPath('ffmpeg'), args, signal, null, temp);
    const { blacks, silences } = parseLog(run.stderr);
    const scenes = fs.existsSync(scenesFile) ? parseScenes(fs.readFileSync(scenesFile, 'utf8')) : [];
    const segments = segment({ duration: info.duration, blacks, scenes, silences });
    if (!segments.length) throw Error('No se encontraron cortes en ese video');
    // Miniatura del medio de cada tramo (y la IA, si hay, separa memes de portadas o presentador).
    for (const [n, s] of segments.entries()) {
      if (signal?.aborted) throw Error('Cancelado');
      progress({ message: 'Miniaturas ' + (n + 1) + ' de ' + segments.length, percent: 15 + Math.round(80 * n / segments.length) });
      const jpg = path.join(temp, 'm' + n + '.jpg');
      await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', ((s.start + s.end) / 2).toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '6', jpg], signal).catch(() => null);
      if (!fs.existsSync(jpg)) continue;
      const buffer = fs.readFileSync(jpg);
      s.thumb = 'data:image/jpeg;base64,' + buffer.toString('base64');
      if (ai?.available?.()) {
        try {
          const r = await ai.ask('Este fotograma es de un video que recopila memes. Responde SOLO JSON {"meme":true|false,"motivo":"3 palabras"}. ' +
            'Pon false si es una portada, un número de lista («#3»), un título, una pantalla de suscripción o una persona hablando a cámara que presenta los memes.', { images: [buffer] });
          if (r?.data && r.data.meme === false) { s.keep = false; s.note = 'IA: ' + String(r.data.motivo || 'no parece meme').slice(0, 40); }
        } catch { /* sin IA se queda la marca por duración */ }
      }
    }
    jobs.set(id, { file, duration: info.duration, hasAudio: info.hasAudio, created: Date.now() });
    for (const [k, j] of jobs) if (Date.now() - j.created > 6 * 3600 * 1000) jobs.delete(k);
    progress({ message: 'Revisa los cortes', percent: 100 });
    return { jobId: id, source: path.basename(file), duration: round(info.duration), segments, found: { blacks: blacks.length, scenes: scenes.length, silences: silences.length } };
  } finally {
    try { fs.rmSync(temp, { recursive: true, force: true }); } catch { /* temporal */ }
  }
}

/** Vista previa pequeña de un tramo (MP4 en base64, sin guardar nada). */
async function preview(jobId, { start, end }, { media, signal }) {
  const job = jobs.get(jobId);
  if (!job) throw Error('La revisión caducó: vuelve a abrir el video');
  const [a, b] = clamp(job, start, end);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-split-'));
  try {
    const out = path.join(temp, 'vista.mp4');
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', a.toFixed(2), '-t', (b - a).toFixed(2), '-i', job.file,
      '-vf', 'scale=360:-2,fps=24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', ...(job.hasAudio ? ['-c:a', 'aac', '-b:a', '64k'] : ['-an']), '-movflags', '+faststart', out], signal);
    return 'data:video/mp4;base64,' + fs.readFileSync(out).toString('base64');
  } finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch { /* temporal */ } }
}

function clamp(job, start, end) {
  const a = Math.max(0, Math.min(Number(start) || 0, job.duration - MIN_LEN));
  const b = Math.min(job.duration, Math.max(a + MIN_LEN, Math.min(Number(end) || 0, a + MAX_LEN)));
  return [a, b];
}

/** Corta los tramos elegidos y los manda al análisis de la fase 1 (biblioteca de memes). */
async function save(jobId, list, { media, importPack, signal, progress = () => {} }) {
  const job = jobs.get(jobId);
  if (!job) throw Error('La revisión caducó: vuelve a abrir el video');
  const chosen = (Array.isArray(list) ? list : []).slice(0, MAX_SEGMENTS);
  if (!chosen.length) throw Error('No marcaste ningún meme');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-split-'));
  try {
    const files = [];
    for (const [n, s] of chosen.entries()) {
      if (signal?.aborted) break;
      progress({ message: 'Cortando ' + (n + 1) + ' de ' + chosen.length, percent: Math.round(30 * n / chosen.length) });
      const [a, b] = clamp(job, s.start, s.end);
      const out = path.join(temp, 'clip ' + String(n + 1).padStart(3, '0') + '.mp4');
      await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', a.toFixed(3), '-t', (b - a).toFixed(3), '-i', job.file,
        '-vf', 'scale=w=min(1280\\,iw):h=min(1280\\,ih):force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...(job.hasAudio ? ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'] : ['-an']), '-movflags', '+faststart', out], signal);
      files.push(out);
    }
    return await importPack(files, (p) => progress({ message: p.message, percent: 30 + Math.round(0.7 * (p.percent || 0)) }));
  } finally {
    try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temporal */ }
  }
}

module.exports = { analyze, preview, save, segment, parseLog, parseScenes, MAX_LEN };
