'use strict';
const Layout = require('../renderer/direct-layout.js');
/**
 * Videos largos directos · imágenes animadas.
 *
 * Lápiz, pintura, profundidad 2.5D, jugador destacado e impacto usan el mismo
 * motor de animación de los Shorts (Python + OpenCV, empaquetado en el
 * instalador). Cada clip se guarda en caché por imagen, efecto y duración, así
 * que solo se genera una vez y la vista previa y la exportación final lo comparten.
 * La foto se ve siempre entera: los efectos animan lo de encima, nunca la agrandan ni la recortan.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sharp = require('sharp');

// Efectos que hace el motor (los suaves —acercar, alejar, paneo— los hace FFmpeg directamente).
const DRAWN = ['lapiz', 'pintura'];
const FANCY = ['pegatina', 'foco', 'marcador', 'periodico', 'polaroid', 'cromo', 'var', 'sale', 'duotono', 'pelicula', 'tinta', 'mosaico'];
// Divertidos (cuando no hay la foto exacta), estilos de dibujo y animaciones encima: todo OpenCV, 0 MB extra.
const FUN = ['cabezon', 'habla', 'anime', 'misterio'];
const STYLE = ['comic', 'popart', 'acuarela', 'boceto'];
const OVERLAY = ['confeti', 'fuego', 'rayos'];
const EMOTIONS = ['feliz', 'triste', 'enojado', 'sorpresa', 'duda', 'amor'];
const ANIMATED = new Set([...DRAWN, 'profundidad', 'destacado', 'impacto', ...FANCY, ...FUN, ...STYLE, ...OVERLAY]);
// Los que necesitan separar al jugador del fondo (modelo de recorte).
const SUBJECT = new Set(['profundidad', 'destacado', 'pegatina', 'foco', 'marcador', 'var', 'sale', ...FUN, 'rayos']);
/** Opciones propias de un tramo (p. ej. los colores del duotono). */
const optionsOf = layout => layout?.effect === 'duotono' ? { duo1: layout.duo1 || '#0a1c5a', duo2: layout.duo2 || '#f5c83c' }
  : layout?.effect === 'anime' ? { emotion: EMOTIONS.includes(layout.emotion) ? layout.emotion : 'sorpresa' }
  : layout?.effect === 'habla' && layout.voice ? { voice: String(layout.voice) } : {};
const VERSION = 3; // 2: lápiz realista y lápices de colores · 3: la foto siempre entera (sin acercar ni recortar)
const cacheDir = root => path.join(root, 'Recursos', 'Directos', 'Animadas');

/** Duración del clip en décimas (se reutiliza para tramos parecidos). */
const clipSeconds = seconds => Math.max(3, Math.ceil((Number(seconds) || 3) * 2) / 2);

function keyFor(file, effect, seconds, opts = {}) {
  const stat = fs.statSync(file);
  return createHash('sha256').update([VERSION, file, stat.size, stat.mtimeMs, effect, clipSeconds(seconds), JSON.stringify(opts)].join('|')).digest('hex').slice(0, 24);
}

function cached(root, file, effect, seconds, opts = {}) {
  if (!ANIMATED.has(effect) || !file || !fs.existsSync(file)) return null;
  const out = path.join(cacheDir(root), keyFor(file, effect, seconds, opts) + '.mp4');
  return fs.existsSync(out) ? out : null;
}

const pending = new Map();
/**
 * Clip animado de una imagen. `runtime()` devuelve { exe, args } del motor.
 * Devuelve la ruta del MP4 o null si no se puede animar.
 */
function animate(root, file, effect, seconds, runtime, { signal, media = require('./media.cjs'), opts = {} } = {}) {
  if (!ANIMATED.has(effect) || !runtime || !file || !fs.existsSync(file)) return Promise.resolve(null);
  const done = cached(root, file, effect, seconds, opts);
  if (done) return Promise.resolve(done);
  const out = path.join(cacheDir(root), keyFor(file, effect, seconds, opts) + '.mp4');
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
        // «Pintura» se dibuja con varios lápices de colores a la vez (estilo «colores» del motor).
        await media.command(engine.exe, [...engine.args, source, paper, effect === 'pintura' ? 'colores' : effect, seconds2, media.toolPath('ffmpeg')], signal);
        const border = require('./drawing-border.cjs');
        await border.cropClip(paper, clip, border.drawingRect(await media.probe(paper), prepared.width, prepared.height), signal);
      } else {
        let model = null;
        if (SUBJECT.has(effect)) {
          const { SUBJECT } = require('./photo-clip.cjs');
          model = await require('./verified-download.cjs').ensure(path.join(root, 'Recursos', 'Modelos', 'u2net.onnx'), SUBJECT, signal).catch(() => null);
          if (process.env.RECORDS_SUBJECT_MODEL !== undefined) model = process.env.RECORDS_SUBJECT_MODEL || null;
        }
        await media.command(engine.exe, [...engine.args, source, clip, effect, seconds2, media.toolPath('ffmpeg'), JSON.stringify({ focus: [0.5, 0.42], glow: false, model, whole: true, ...opts })], signal);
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
      if (file && !cached(root, file, l.effect, l.end - l.start, optionsOf(l))) jobs.push({ file, effect: l.effect, seconds: l.end - l.start, opts: optionsOf(l) });
    }
  }
  let failed = 0;
  for (const [i, job] of jobs.entries()) {
    send({ stage: 'prepare', percent: 5, message: 'Animando imágenes (' + (i + 1) + '/' + jobs.length + ')' });
    if (!(await animate(root, job.file, job.effect, job.seconds, runtime, { signal, media, opts: job.opts }))) failed++;
  }
  return { generated: jobs.length - failed, failed };
}

module.exports = { ANIMATED, FANCY, FUN, STYLE, OVERLAY, EMOTIONS, DRAWN, SUBJECT, optionsOf, animate, cached, prepareProject, clipSeconds };
