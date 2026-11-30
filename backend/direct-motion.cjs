'use strict';
const Layout = require('../renderer/direct-layout.js');
/**
 * Videos largos directos · imágenes animadas.
 *
 * Lápiz, pintura, profundidad 2.5D, jugador destacado e impacto usan el mismo
 * motor de animación de los Shorts (Python + OpenCV, empaquetado en el
 * instalador). Cada clip se guarda en caché por imagen, efecto y duración, así
 * que solo se genera una vez y la vista previa y la exportación final lo comparten.
 * Si el motor no está disponible, la imagen usa un acercamiento suave (nunca queda quieta).
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sharp = require('sharp');

const ANIMATED = new Set(['lapiz', 'pintura', 'profundidad', 'destacado', 'impacto']);
const VERSION = 1;
const cacheDir = root => path.join(root, 'Recursos', 'Directos', 'Animadas');

/** Duración del clip en décimas (se reutiliza para tramos parecidos). */
const clipSeconds = seconds => Math.max(3, Math.ceil((Number(seconds) || 3) * 2) / 2);

function keyFor(file, effect, seconds) {
  const stat = fs.statSync(file);
  return createHash('sha256').update([VERSION, file, stat.size, stat.mtimeMs, effect, clipSeconds(seconds)].join('|')).digest('hex').slice(0, 24);
}

function cached(root, file, effect, seconds) {
  if (!ANIMATED.has(effect) || !file || !fs.existsSync(file)) return null;
  const out = path.join(cacheDir(root), keyFor(file, effect, seconds) + '.mp4');
  return fs.existsSync(out) ? out : null;
}

const pending = new Map();
/**
 * Clip animado de una imagen. `runtime()` devuelve { exe, args } del motor.
 * Devuelve la ruta del MP4 o null si no se puede animar.
 */
function animate(root, file, effect, seconds, runtime, { signal, media = require('./media.cjs') } = {}) {
  if (!ANIMATED.has(effect) || !runtime || !file || !fs.existsSync(file)) return Promise.resolve(null);
  const done = cached(root, file, effect, seconds);
  if (done) return Promise.resolve(done);
  const out = path.join(cacheDir(root), keyFor(file, effect, seconds) + '.mp4');
  if (pending.has(out)) return pending.get(out);
  const task = (async () => {
    const engine = await runtime(signal);
    const temp = media.temporary(root);
    try {
      const source = path.join(temp, 'foto.png');
      const prepared = await sharp(file).rotate().resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: false }).png().toFile(source);
      const clip = path.join(temp, 'clip.mp4');
      const seconds2 = String(clipSeconds(seconds));
      if (effect === 'lapiz' || effect === 'pintura') {
        const paper = path.join(temp, 'papel.mp4');
        await media.command(engine.exe, [...engine.args, source, paper, effect, seconds2, media.toolPath('ffmpeg')], signal);
        const border = require('./drawing-border.cjs');
        await border.cropClip(paper, clip, border.drawingRect(await media.probe(paper), prepared.width, prepared.height), signal);
      } else {
        let model = null;
        if (effect === 'profundidad' || effect === 'destacado') {
          const { SUBJECT } = require('./photo-clip.cjs');
          model = await require('./verified-download.cjs').ensure(path.join(root, 'Recursos', 'Modelos', 'u2net.onnx'), SUBJECT, signal).catch(() => null);
          if (process.env.RECORDS_SUBJECT_MODEL !== undefined) model = process.env.RECORDS_SUBJECT_MODEL || null;
        }
        await media.command(engine.exe, [...engine.args, source, clip, effect, seconds2, media.toolPath('ffmpeg'), JSON.stringify({ focus: [0.5, 0.42], glow: false, model })], signal);
      }
      fs.mkdirSync(cacheDir(root), { recursive: true });
      fs.renameSync(clip, out);
      return out;
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  })().catch(error => { if (signal?.aborted) throw error; return null; }).finally(() => pending.delete(out));
  pending.set(out, task);
  return task;
}

/**
 * Prepara todos los clips animados de un proyecto (para exportar o la vista
 * previa). `imageFile(id)` resuelve la ruta de cada imagen.
 */
async function prepareProject(root, project, imageFile, runtime, { signal, send = () => {}, media } = {}) {
  const jobs = [];
  for (const section of project.sections.filter(s => s.take)) {
    for (const l of section.layouts) {
      if (!l.imageId || !ANIMATED.has(l.effect) || !Layout.usesImage(l.layout)) continue;
      const file = await imageFile(l.imageId, l);
      if (file && !cached(root, file, l.effect, l.end - l.start)) jobs.push({ file, effect: l.effect, seconds: l.end - l.start });
    }
  }
  let failed = 0;
  for (const [i, job] of jobs.entries()) {
    send({ stage: 'prepare', percent: 5, message: 'Animando imágenes (' + (i + 1) + '/' + jobs.length + ')' });
    if (!(await animate(root, job.file, job.effect, job.seconds, runtime, { signal, media }))) failed++;
  }
  return { generated: jobs.length - failed, failed };
}

module.exports = { ANIMATED, animate, cached, prepareProject, clipSeconds };
