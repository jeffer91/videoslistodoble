'use strict';
/**
 * Videos largos directos · exportación final 1920 × 1080 MP4 (H.264 + AAC).
 *
 * 1. Cartela de transición por sección (fondo animado, título, destello).
 * 2. Cada sección se compone por tramos según su línea de tiempo (A–E) desde
 *    la copia MP4 de la toma; las grabaciones originales nunca se modifican.
 * 3. Una sola pista de audio: voz continua, música por sección con fundidos
 *    cruzados y ducking (la música baja cuando habla el presentador) y efectos.
 * 4. Capítulos de YouTube y SRT calculados con la duración real de cada pieza.
 */
const fs = require('node:fs');
const path = require('node:path');
const Layout = require('../renderer/direct-layout.js');
const graphics = require('./direct-graphics.cjs');
const clipsLib = require('./direct-clips.cjs');
const audio = require('./direct-audio.cjs');
const narrator = require('./direct-narrator.cjs');
const motion = require('./direct-motion.cjs');
const captions = require('./direct-captions.cjs');
const intel = require('./direct-intel.cjs');
const directStore = require('./direct-store.cjs');
const auto = require('./direct-auto.cjs');
const engineLib = require('./render-engine.cjs');
const memeTimeline = require('./direct-meme-timeline.cjs');

const FPS = Layout.FPS;
const QUALITY = {
  final: { preset: 'veryfast', crf: '20', scale: null, label: 'Final 1920 × 1080' },
  draft: { preset: 'ultrafast', crf: '30', scale: '960:540', label: 'Borrador rápido 960 × 540' }
};

function videoArgs(quality, frames) {
  const q = QUALITY[quality] || QUALITY.final;
  return ['-frames:v', String(frames), '-an', '-r', String(FPS), '-c:v', 'libx264', '-preset', q.preset, '-crf', q.crf, '-profile:v', 'high',
    '-pix_fmt', 'yuv420p', '-g', '60', '-video_track_timescale', '15360'];
}

function finish(label, quality) {
  const q = QUALITY[quality] || QUALITY.final;
  return (q.scale ? ';[' + label + ']scale=' + q.scale + ':flags=bicubic,setsar=1,format=yuv420p[out]' : ';[' + label + ']setsar=1,format=yuv420p[out]');
}

function sectionLabel(section) {
  return section.intro ? 'Introducción' : 'Sección ' + String(section.number).padStart(2, '0');
}

/** Piezas del video en orden: transición + sección para cada sección grabada. */
/** Las subsecciones de una misma sección comparten capítulo, música y transición. */
const groupKey = section => section?.part?.group || section?.id;

function plan(project, library = null, only = null) {
  const insertions = memeTimeline.collect(project, library, only);
  const styles = intel.resolvedStyles(project);
  const pieces = [];
  const missing = [];
  project.sections.forEach((section, index) => {
    if (!section.take) { missing.push(section.part ? section.title + ' · ' + section.part.label : section.title); return; }
    // Las subsecciones se unen a la anterior sin cartela: la transición es solo la de la primera.
    const transition = !section.intro && project.settings.transitions.enabled && section.transition.enabled && !(section.part?.index > 0);
    if (transition) {
      // Con narrador, la cartela dura lo necesario para que la voz quepa entera.
      const base = section.transition.duration || project.settings.transitions.duration;
      const narration = narrator.current(null, project, section);
      pieces.push({ kind: 'transition', section, style: styles[index], duration: narrator.transitionLength(base, narration), narration });
    }
    // Semilargos: su propia cartela («Puesto número cinco»), ya medida con la voz.
    const card = project.format === 'semilargo' ? (project.semi?.cards || []).find(c => c.sectionId === section.id) : null;
    if (card) pieces.push({ kind: 'transition', semi: card, section, duration: card.duration, narration: card.narration || null });
    const memes=insertions.get(section.id)||[];
    pieces.push({ kind: 'section', section, insertions:memes, duration: Layout.keptDuration(section.cuts, section.take.duration)+memeTimeline.addedFrames(memes)/FPS });
  });
  const cta = project.settings.cta || {};
  const clips = project.settings.clips || {};
  // Ending del canal (biblioteca de clips): va al final y ocupa el lugar de la pantalla final generada.
  // Semilargos: antes del ending va la invitación a otro video, si hay uno que mostrar.
  const final = project.format === 'semilargo' && project.semi?.final?.video && cta.endscreen !== false ? project.semi.final : null;
  if (pieces.length && final && clips.ending) pieces.push({ kind: 'endscreen', section: pieces.at(-1).section, duration: cta.endscreenDuration || 8, narration: final.narration || null });
  if (pieces.length && clips.ending) pieces.push({ kind: 'clip', role: 'ending', clip: clips.ending, section: pieces.at(-1).section, duration: clips.ending.duration });
  else if (pieces.length && cta.enabled !== false && cta.endscreen !== false) {
    pieces.push({ kind: 'endscreen', section: pieces.at(-1).section, duration: cta.endscreenDuration || 20, ...(final?.narration ? { narration: final.narration } : {}) });
  }
  // Primero habla el presentador; la intro de marca aparece una sola vez tras el gancho.
  if (pieces.length && clips.intro) {
    let lastIntro=pieces.findLastIndex(p=>p.kind==='section'&&p.section.intro);
    // Semilargos: la primera parte es el gancho.
    if(project.format==='semilargo'&&lastIntro<0&&pieces.filter(p=>p.kind==='section').length>1)lastIntro=0;
    pieces.splice(lastIntro+1,0,{kind:'clip',role:'intro',clip:clips.intro,section:pieces[Math.max(0,lastIntro)].section,duration:clips.intro.duration});
  }
  return { pieces, missing };
}

/**
 * Foto de fondo de la cartela: la elegida, o en automático la primera foto de la
 * sección (sin contar los gráficos de datos). null = fondo gráfico.
 */
function transitionImage(root, project, section) {
  if(project.settings.transitions?.cardPhoto===false)return null;
  const choice = section.transition?.image || 'auto';
  if (choice === 'none') return null;
  const usable = image => {
    if (!image) return false;
    const file = directStore.resolveFile(root, project.id, image.file);
    return fs.existsSync(file);
  };
  if (choice !== 'auto') { const chosen = project.images.find(i => i.id === choice); return require('./direct-image-pack.cjs').visiblePhoto(project,chosen)&&usable(chosen) ? chosen : null; }
  for (const imageId of section.imageIds || []) {
    const image = project.images.find(i => i.id === imageId);
    if (image && !image.source?.stat && require('./direct-image-pack.cjs').externalPhoto(image) && usable(image)) return image;
  }
  return null;
}

/** Fondo de la cartela: foto (si hay) o el fondo gráfico del estilo. */
async function transitionBackground(root, project, section, style) {
  const image = transitionImage(root, project, section);
  const file = image ? await graphics.photoBackground(root, directStore.resolveFile(root, project.id, image.file)) : await graphics.background(root, style);
  return { file, image };
}

async function renderTransition(ctx, piece, output) {
  const { root, media, signal, quality } = ctx;
  const frames = Math.round(piece.duration * FPS);
  if (piece.semi) {
    const card = await require('./semi-cards.cjs').clip(ctx, piece.semi, 'ancho');
    await engineLib.encode(ctx, ['-i', card, '-filter_complex', '[0:v]fps=' + FPS + ',setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1[v]' + finish('v', quality), '-map', '[out]', ...videoArgs(quality, frames)], output, frames, quality === 'draft' ? [960,540] : [1920,1080], ctx.pieceProgress, ctx.pieceRetry);
    return frames;
  }
  const d = frames / FPS;
  const section = piece.section;
  const { file: bg } = await transitionBackground(root, ctx.project, section, piece.style);
  const intro = section.intro;
  const title = await graphics.titleCard(root, { label: intro ? 'Once Records presenta' : sectionLabel(section),
    title: section.transition.title || (intro ? ctx.project.title : section.title), anime:require('./direct-anime.cjs').resolve(ctx.project,section) });
  const sweep = await graphics.sweep(root);
  const still = 'loop=loop=-1:size=1:start=0,setpts=N/' + FPS + '/TB,';
  const anime=require('./direct-anime.cjs').resolve(ctx.project,section);
  const move=require('./direct-anime.cjs').motion(anime.style,anime.intensity,d);
  const ease=move.x;
  const graph = '[0:v]scale=2016:1134,zoompan=z=\'1+' + move.zoom + '*on/' + frames + '\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=' + (frames + 5) + ':s=1920x1080:fps=' + FPS + '[bg];' +
    '[1:v]' + still + 'format=rgba,fade=t=in:st=0.18:d=0.5:alpha=1,fade=t=out:st=' + Math.max(0.9, d - 0.85).toFixed(3) + ':d=0.5:alpha=1[title];' +
    '[2:v]' + still + 'format=rgba,colorchannelmixer=aa='+(anime.intensity/100).toFixed(2)+'[sw];' +
    '[bg][title]overlay=x=\'' + ease + '\':y=\'' + move.y + '\':eval=frame[t1];' +
    '[t1][sw]overlay=x=\''+move.sweep+'\':y=0:eval=frame[t2];' +
    '[t2]fade=t=in:st=0:d=0.3,fade=t=out:st=' + (d - 0.35).toFixed(3) + ':d=0.35[v]' + finish('v', quality);
  await engineLib.encode(ctx, ['-i', bg, '-i', title, '-i', sweep, '-filter_complex', graph, '-map', '[out]', ...videoArgs(quality, frames)], output, frames, quality === 'draft' ? [960,540] : [1920,1080], ctx.pieceProgress, ctx.pieceRetry);
  return frames;
}

/**
 * Foto de fondo de la pantalla final: la elegida o, en «auto», la mejor del video
 * (la más grande de la última sección con fotos; las tarjetas dibujadas no cuentan).
 */
function endscreenPhoto(root, project) {
  const pick = project.settings.cta?.endscreenImage || 'auto';
  if (pick === 'estadio') return null;
  const fileOf = img => { try { const f = directStore.resolveFile(root, project.id, img.file); return fs.existsSync(f) ? f : null; } catch { return null; } };
  if (pick !== 'auto') { const img = project.images.find(i => i.id === pick); return require('./direct-image-pack.cjs').visiblePhoto(project,img) ? fileOf(img) : null; }
  const used = project.sections.filter(s => s.take).flatMap(s => (s.layouts || []).filter(l => l.imageId).map(l => l.imageId));
  const photos = [...new Set(used)].map(id => project.images.find(i => i.id === id)).filter(i => i && require('./direct-image-pack.cjs').externalPhoto(i) && i.source?.assetType !== 'LOCAL' && Math.max(i.width || 0, i.height || 0) >= 900);
  const best = photos.slice(-6).sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
  return best ? fileOf(best) : null;
}

async function renderEndscreen(ctx, piece, output) {
  const { root, media, signal, quality, project } = ctx;
  const frames = Math.round(piece.duration * FPS);
  const photo = endscreenPhoto(root, project);
  const bg = photo ? await graphics.imageBackground(root, photo) : await graphics.background(root, 'estadio');
  const card = project.format === 'semilargo' ? await require('./semi-final.cjs').card(root, project.semi?.final || {}) : await graphics.endscreen(root, { title: project.title });
  const graph = '[0:v]scale=2016:1134,zoompan=z=\'1+0.04*on/' + frames + '\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=' + (frames + 5) + ':s=1920x1080:fps=' + FPS + '[bg];' +
    '[1:v]loop=loop=-1:size=1:start=0,setpts=N/' + FPS + '/TB,format=rgba,fade=t=in:st=0.2:d=0.6:alpha=1[card];[bg][card]overlay=0:0,fade=t=in:st=0:d=0.4,fade=t=out:st=' + (frames / FPS - 0.6).toFixed(3) + ':d=0.6[v]' + finish('v', quality);
  await engineLib.encode(ctx, ['-i', bg, '-i', card, '-filter_complex', graph, '-map', '[out]', ...videoArgs(quality, frames)], output, frames, quality === 'draft' ? [960,540] : [1920,1080], ctx.pieceProgress, ctx.pieceRetry);
  return frames;
}

/** Intro o ending del canal: ya viene a 1920 × 1080 y 30 fps; se ajusta a la calidad y al número exacto de fotogramas. */
async function renderClip(ctx, piece, output) {
  const { root, media, signal, quality } = ctx;
  const frames = Math.max(1, Math.round(piece.duration * FPS));
  const graph = '[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,fps=' + FPS + ',tpad=stop_mode=clone:stop_duration=1[v]' + finish('v', quality);
  await engineLib.encode(ctx, ['-i', path.join(root, piece.clip.file), '-filter_complex', graph, '-map', '[out]', ...videoArgs(quality, frames)], output, frames, quality === 'draft' ? [960,540] : [1920,1080], ctx.pieceProgress, ctx.pieceRetry);
  return frames;
}

/** An independent clip: split mode freezes the presenter, never advances the narration. */
async function renderMeme(ctx, section, insert, output) {
  const {root,project,quality}=ctx,frames=insert.frames,d=frames/FPS;
  const split=insert.draft.layout==='split',w=split?960:1920;
  const fit='scale='+w+':1080:force_original_aspect_ratio=decrease,pad='+w+':1080:(ow-iw)/2:(oh-ih)/2:black,setsar=1';
  let graph='[0:v]fps='+FPS+','+fit+',tpad=stop_mode=clone:stop_duration='+d.toFixed(4)+'[m]';
  const inputs=['-i',path.join(root,insert.clip.file)];
  if(split){
    inputs.push('-ss',Math.max(0,(insert.sourceFrame-1)/FPS).toFixed(6),'-i',directStore.resolveFile(root,project.id,section.take.master));
    graph+=';[1:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=960:1080:force_original_aspect_ratio=increase,crop=960:1080,setsar=1,tpad=stop_mode=clone:stop_duration='+d.toFixed(4)+'[p];[p][m]hstack=inputs=2[v]';
  }
  graph+=finish(split?'v':'m',quality);
  await engineLib.encode(ctx,[...inputs,'-filter_complex',graph,'-map','[out]',...videoArgs(quality,frames)],output,frames,quality==='draft'?[960,540]:[1920,1080],ctx.pieceProgress,ctx.pieceRetry);
  return frames;
}

function imageFile(root, project, imageId) {
  const image = project.images.find(i => i.id === imageId);
  return require("./direct-image-pack.cjs").visiblePhoto(project,image) ? directStore.resolveFile(root, project.id, image.file) : null;
}

/**
 * Movimiento de cámara sobre una foto (acercar, alejar, paneo) continuo entre
 * los trozos de un mismo tramo: p0→p1 es el avance dentro del tramo completo.
 * Se amplía al doble antes de zoompan para evitar temblores.
 */
const AMPLITUDE = { suave: 0.08, normal: 0.16, fuerte: 0.3 };
/**
 * Efectos suaves: la foto se ve siempre entera, sin agrandarla (lo importante nunca se sale).
 *  aparecer · se funde y sube un poco · deslizar · entra desde un lado · brillo · una luz la recorre.
 */
const GENTLE = ['aparecer', 'deslizar', 'brillo'];
const ZOOMS = ['in', 'out', 'pan', 'pan-r'];

/** Banda de luz diagonal (PNG con transparencia) para «brillo». */
async function shineFile(dir, h) {
  const w = Math.max(40, Math.round(h * 0.55));
  const file = path.join(dir, 'brillo-' + h + '.png');
  if (!fs.existsSync(file)) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
      '<polygon points="' + Math.round(w * 0.35) + ',0 ' + w + ',0 ' + Math.round(w * 0.65) + ',' + h + ' 0,' + h + '" fill="url(#g)"/></svg>';
    await require('sharp')(Buffer.from(svg)).png().toFile(file);
  }
  return file;
}

/**
 * Foto con efecto suave dentro de una composición. `offset`: segundos ya pasados del bloque
 * (la entrada solo se ve al empezar el bloque). Devuelve el filtro de la foto, lo que va después
 * de su máscara y la posición (expresiones de FFmpeg) para el overlay.
 */
async function gentleLayer({ effect, w, h, x, y, offset = 0, fromRight = true, dir, add, still, tag = '' }) {
  const fit = 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1';
  const fresh = offset < 0.05;
  const ease = d => 'pow(1-min(1,t/' + d + '),3)';
  const out = { prefix: null, filter: fit, after: '', x: String(x), y: String(y) };
  if (!fresh) return out;
  if (effect === 'aparecer') { out.after = ',fade=t=in:st=0:d=0.6:alpha=1'; out.y = "'" + y + '+36*' + ease(0.7) + "'"; }
  else if (effect === 'deslizar') { out.after = ',fade=t=in:st=0:d=0.4:alpha=1'; out.x = "'" + x + (fromRight ? '+' : '-') + '140*' + ease(0.65) + "'"; }
  else if (effect === 'brillo') {
    out.after = ',fade=t=in:st=0:d=0.3:alpha=1';
    const shine = await shineFile(dir, h);
    // La foto y la luz que la cruza una vez (de izquierda a derecha) se unen antes de la máscara.
    out.prefix = { shine: still(shine) + '[sh' + tag + ']', over: "overlay=x='-overlay_w+(main_w+overlay_w)*min(1,max(0,(t-0.35)/1.1))':y=0:shortest=1" };
  }
  return out;
}

function cameraMove(effect, w, h, p0, p1, frames, index = 0, intensity = 'normal') {
  // Sin efecto de movimiento conocido: la foto quieta y entera (nunca se agranda por defecto).
  if (!ZOOMS.includes(effect)) return 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1,fps=' + FPS;
  const kind = effect;
  const n = Math.max(1, frames);
  const a = AMPLITUDE[intensity] || AMPLITUDE.normal;
  const p = '(' + p0.toFixed(5) + '+' + (p1 - p0).toFixed(5) + '*on/' + n + ')';
  const zoom = kind === 'in' ? '1+' + a + '*' + p : kind === 'out' ? (1 + a).toFixed(3) + '-' + a + '*' + p : (1 + a * 0.875).toFixed(3);
  const x = kind === 'pan' ? '(iw-iw/zoom)*' + p : kind === 'pan-r' ? '(iw-iw/zoom)*(1-' + p + ')' : 'iw/2-(iw/zoom/2)';
  return 'scale=' + 2 * w + ':' + 2 * h + ':force_original_aspect_ratio=increase,crop=' + 2 * w + ':' + 2 * h + ',setsar=1,' +
    "zoompan=z='" + zoom + "':x='" + x + "':y='ih/2-(ih/zoom/2)':d=" + (n + 2) + ':s=' + w + 'x' + h + ':fps=' + FPS;
}

/**
 * Lo que se ve de una foto o clip en un tramo: el recorte manual (del tramo o
 * el de la imagen), su proporción y, si es un clip, el video sin sonido.
 */
async function visualFor(root, project, layout) {
  const image = layout?.imageId ? project.images.find(i => i.id === layout.imageId) : null;
  const file = image&&!image.source?.visualRejected&&!["review-search","reserve-search"].includes(image.source?.slotOrigin)&&image.source?.visualCheck?.status!=="mismatch" ? directStore.resolveFile(root, project.id, image.file) : null;
  if (!file || !fs.existsSync(file)) return null;
  const crop = layout.crop || image.crop || null;
  const c = Layout.cropOf(crop);
  const ratio = Layout.cropRatio(image.width, image.height, crop);
  const clip = image.kind === 'video' && image.clip ? directStore.resolveFile(root, project.id, image.clip) : null;
  return { image, still: await graphics.cropped(root, file, crop), crop: c, ratio, clip: clip && fs.existsSync(clip) ? clip : null, duration: image.duration || 0 };
}

async function backgroundFor(root, project, segment) {
  const style = segment.background || project.settings.background.style;
  const own = !segment.background && project.settings.background.imageId && imageFile(root, project, project.settings.background.imageId);
  return own && fs.existsSync(own) ? graphics.imageBackground(root, own) : graphics.background(root, style);
}

/** Versión en movimiento de una imagen (gráfico animado, tarjeta de historia o animación guardada), si la tiene. */
async function animatedClip({ root, media, signal }, visual, segment, span) {
  const image = visual.still, quiet = error => { if (signal?.aborted) throw error; return null; };
  const editorial = visual.image.source?.editorial || (visual.image.source?.graphic?.startsWith('editorial:') ? graphics.parseEditorial(visual.image.source.graphic.slice(10)) : null);
  const editorialClip = editorial && editorial.kind !== 'tactica' ? await require('./direct-editorial-motion.cjs').clip(root, image, editorial, span, media, signal).catch(quiet) : null;
  const whole = visual.crop.x === 0 && visual.crop.y === 0 && visual.crop.w === 1 && visual.crop.h === 1;
  const storyClip = visual.image.source?.story && whole ? await require('./story-cards.cjs').clip(root, visual.image.source.story, span, media, signal).catch(quiet) : null;
  return editorialClip || storyClip || (visual.clip ? null : motion.cached(root, image, segment.effect, span, motion.optionsOf(segment)));
}

async function renderSegment(ctx, section, segment, index, output, outStart = null, ctas = [], fun = []) {
  const { root, project, media, signal, quality, temp } = ctx;
  if (project.format === 'semilargo') {
    const b = await require('./semi-scene.cjs').build(ctx, section, segment, { start: segment.srcStart, length: segment.frames / FPS, frames: segment.frames, ctas, outStart: outStart || 0 });
    return engineLib.encode(ctx, [...b.inputs, '-filter_complex', b.graph.join(';') + finish(b.last, quality), '-map', '[out]', ...videoArgs(quality, segment.frames)], output, segment.frames, quality === 'draft' ? [960, 540] : [1920, 1080], (frame, cached) => ctx.segmentProgress?.(frame, segment.frames, cached), () => ctx.segmentRetry?.());
  }
  const visual = Layout.usesImage(segment.layout) ? await visualFor(root, project, segment) : null;
  const image = visual?.still || null;
  const hasImage = Boolean(image);
  const box = Layout.boxes(segment, hasImage, visual?.ratio);
  const master = directStore.resolveFile(root, project.id, section.take.master);
  const start = segment.srcStart ?? segment.startFrame / FPS, length = segment.frames / FPS;
  const phase = outStart ?? start;
  const inputs = [], graph = [];
  const add = (args) => { inputs.push(...args); return inputs.filter(x => x === '-i').length - 1; };
  // Las imágenes fijas se decodifican una sola vez y se repiten con el filtro loop.
  const still = (file, before = '') => '[' + add(['-i', file]) + ':v]' + (before ? before + ',' : '') + 'loop=loop=-1:size=1:start=0,setpts=N/' + FPS + '/TB';
  const blur = box.blurBack && hasImage ? await graphics.blurFill(root, image) : null;
  const opaqueBlur = blur && !(await require('sharp')(blur).metadata()).hasAlpha;
  let last = 'base';
  if (opaqueBlur) {
    // El fondo desenfocado opaco tapa completamente el estadio: no calcularlo.
    graph.push(still(blur, 'format=yuv420p') + '[base]');
  } else {
    const bg = await backgroundFor(root, project, segment);
    graph.push(still(bg, 'scale=2016:1134,format=yuv420p') + ',crop=1920:1080:x=\'48+44*sin((t+' + phase.toFixed(3) + ')*0.21)\':y=\'27+24*cos((t+' + phase.toFixed(3) + ')*0.17)\'[base]');
    if (blur) { graph.push(still(blur) + '[blurb]', '[' + last + '][blurb]overlay=0:0[blurred]'); last = 'blurred'; }
  }
  if (box.image && hasImage) {
    const w = box.image.w, h = box.image.h;
    // Ninguna imagen queda quieta: clip animado (lápiz, pintura, profundidad…) o movimiento de cámara.
    const span = Math.max(0.1, (segment.end ?? start + length) - (segment.start ?? start));
    const p0 = Math.min(1, Math.max(0, (start - (segment.start ?? start)) / span)), p1 = Math.min(1, p0 + length / span);
    const clip = await animatedClip(ctx, visual, segment, span);
    let source, gentle = null;
    if (visual.clip) {
      // Clip de video: siempre sin sonido (solo se toma su imagen) y sin deformar.
      const c = visual.crop, into = (p0 * span) % Math.max(0.3, visual.duration || 4);
      source = '[' + add(['-stream_loop', '-1', '-ss', into.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', visual.clip]) + ':v]fps=' + FPS +
        ',crop=iw*' + c.w.toFixed(4) + ':ih*' + c.h.toFixed(4) + ':iw*' + c.x.toFixed(4) + ':ih*' + c.y.toFixed(4) +
        ',scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1';
    } else if (clip) {
      const offset = Math.max(0, Math.min(p0 * span, (await media.probe(clip)).duration - length - 0.05));
      source = '[' + add(['-ss', offset.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', clip]) + ':v]fps=' + FPS + ',scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1';
    } else if (GENTLE.includes(segment.effect)) {
      gentle = await gentleLayer({ effect: segment.effect, w, h, x: box.image.x, y: box.image.y, offset: p0 * span,
        fromRight: !box.presenter || box.presenter.x < box.image.x, dir: temp, add, still });
      source = still(image, gentle.filter);
      if (gentle.prefix) { graph.push(source + '[raw]', gentle.prefix.shine); source = '[raw][sh]' + gentle.prefix.over; }
    } else source = '[' + add(['-i', image]) + ':v]' + cameraMove(segment.effect, w, h, p0, p1, segment.frames ?? Math.round(length * FPS), index, segment.intensity);
    const after = gentle?.after || '';
    graph.push(source + (box.image.radius ? ',format=yuva420p[imgc];' + still(await graphics.mask(root, w, h, box.image.radius), 'format=gray,scale=' + w + ':' + h) + '[imgm];[imgc][imgm]alphamerge' + after + '[img]' : (after ? ',format=yuva420p' + after : '') + '[img]'));
    graph.push('[' + last + '][img]overlay=x=' + (gentle?.x ?? box.image.x) + ':y=' + (gentle?.y ?? box.image.y) + ':shortest=0[withimg]');
    last = 'withimg';
  }
  if (box.presenter) {
    const p = box.presenter;
    const take = add(['-ss', start.toFixed(3), '-t', (length + 0.5).toFixed(3), '-i', master]);
    const pw = p.w || p.size, ph = p.h || p.size;
    const maskFile = await graphics.mask(root, pw, ph, box.radius);
    // Zoom a la cara: recorte centrado algo arriba (donde está el rostro).
    const punch = Math.min(1.5, Math.max(1, Number(segment.punch) || 1));
    const zoomFace = punch > 1.001 ? 'crop=iw/' + punch.toFixed(3) + ':ih/' + punch.toFixed(3) + ':(iw-iw/' + punch.toFixed(3) + ')/2:(ih-ih/' + punch.toFixed(3) + ')*0.3,' : '';
    graph.push('[' + take + ':v]fps=' + FPS + ',' + zoomFace + (pw === ph ? 'scale=' + pw + ':' + ph : 'scale=' + pw + ':' + ph + ':force_original_aspect_ratio=increase,crop=' + pw + ':' + ph) + ',setsar=1,format=yuva420p[pv]',
      still(maskFile, 'format=gray,scale=' + pw + ':' + ph) + '[pm]', '[pv][pm]alphamerge[pres]',
      '[' + last + '][pres]overlay=' + p.x + ':' + p.y + ':eof_action=repeat[withp]');
    last = 'withp';
  }
  const caption = segment.caption || '';
  const fg = await graphics.foreground(root, segment, hasImage, { sectionLabel: sectionLabel(section), sectionTitle: section.title, caption, ratio: visual?.ratio });
  graph.push(still(fg, 'format=yuva420p') + '[fgl]', '[' + last + '][fgl]overlay=0:0[comp]');
  last = 'comp';
  const subs = ctx.subtitles(section);
  if (subs) {
    const name = 'sub-' + ctx.counter++ + '.ass';
    fs.writeFileSync(path.join(temp, name), captions.ass(subs, project.settings.subtitles, 1920, 1080, { from: start, to: start + length }), 'utf8');
    graph.push('[' + last + ']ass=' + name + '[subbed]');
    last = 'subbed';
  }
  // Llamados a la acción: entran deslizándose, se «pulsan» a los 2,2 s y salen.
  for (const [n, cta] of ctas.entries()) {
    const a = cta.localStart, b = cta.localEnd;
    const pos = Layout.ctaBox(segment, hasImage, cta.type);
    const x = '\'' + pos.x + '+(' + (pos.from - pos.x) + ')*(max(0,1-(t-(' + a.toFixed(3) + '))/0.35)+max(0,(t-(' + (b - 0.35).toFixed(3) + '))/0.35))\'';
    const normal = await graphics.ctaCard(root, { type: cta.type, text: cta.text });
    graph.push(still(normal) + ',format=rgba[cta' + n + ']', '[' + last + '][cta' + n + ']overlay=x=' + x + ':y=' + pos.y + ':eval=frame:enable=\'between(t,' + a.toFixed(3) + ',' + b.toFixed(3) + ')\'[ctal' + n + ']');
    last = 'ctal' + n;
    if (cta.type !== 'comentar') {
      const pressed = await graphics.ctaCard(root, { type: cta.type, pressed: true });
      graph.push(still(pressed) + ',format=rgba[ctp' + n + ']', '[' + last + '][ctp' + n + ']overlay=x=' + x + ':y=' + pos.y + ':eval=frame:enable=\'between(t,' + (a + 2.2).toFixed(3) + ',' + b.toFixed(3) + ')\'[ctpl' + n + ']');
      last = 'ctpl' + n;
    }
  }
  // Diversión: textos de cómic que saltan y memes de tu carpeta, del lado contrario al presentador.
  const memeX = box.presenter && box.presenter.x + (box.presenter.w || box.presenter.size) / 2 > 960 ? '80' : 'W-w-80';
  for (const [n, r] of fun.entries()) {
    const a = r.localStart, b = r.localEnd;
    const fades = ',fade=t=in:st=' + Math.max(0, a).toFixed(3) + ':d=0.12:alpha=1,fade=t=out:st=' + Math.max(0, b - 0.25).toFixed(3) + ':d=0.25:alpha=1';
    const enable = ':enable=\'between(t,' + Math.max(0, a).toFixed(3) + ',' + b.toFixed(3) + ')\'';
    const meme = r.memeId ? project.memes.find(m => m.id === r.memeId) : null;
    const memeFile = meme && directStore.resolveFile(root, project.id, meme.file);
    if (r.kind==='meme'&&meme&&fs.existsSync(memeFile)) {
      const split=r.layout==='split',w=split?960:1920,offset=Math.max(0,-a),from=Math.max(0,a),duration=Math.max(1/FPS,b-from);
      const fit='scale='+w+':1080:force_original_aspect_ratio=decrease,pad='+w+':1080:(ow-iw)/2:(oh-ih)/2:black,setsar=1';
      if(meme.kind==='video'){
        const input=add(['-ss',offset.toFixed(3),'-t',(duration+.1).toFixed(3),'-i',memeFile]);
        graph.push('['+input+':v]fps='+FPS+','+fit+',tpad=stop_mode=clone:stop_duration='+duration.toFixed(3)+',trim=duration='+duration.toFixed(3)+',setpts=PTS-STARTPTS+'+from.toFixed(3)+'/TB[fun'+n+']');
      }else graph.push(still(memeFile,fit)+'[fun'+n+']');
      if(split){
        const take=add(['-ss',start.toFixed(3),'-t',(length+.1).toFixed(3),'-i',master]);
        graph.push('['+take+':v]fps='+FPS+',scale=960:1080:force_original_aspect_ratio=increase,crop=960:1080,setsar=1,setpts=PTS-STARTPTS[funpres'+n+']',
          '['+last+'][funpres'+n+']overlay=0:0:eof_action=pass'+enable+'[funleft'+n+']',
          '[funleft'+n+'][fun'+n+']overlay=960:0:eof_action=pass'+enable+'[funl'+n+']');
      }else graph.push('['+last+'][fun'+n+']overlay=0:0:eof_action=pass'+enable+'[funl'+n+']');
    } else if (r.kind === 'texto' && r.text) {
      const card = await graphics.reactionCard(root, { text: r.text, seed: r.seed || 0 });
      // Entra cayendo con un pequeño rebote.
      // A la altura del pecho: no tapa la cara ni los subtítulos.
      const y = '\'560-90*exp(-9*max(0,t-' + Math.max(0, a).toFixed(3) + '))*cos(14*max(0,t-' + Math.max(0, a).toFixed(3) + '))\'';
      graph.push(still(card, 'scale=700:-1') + ',format=rgba' + fades + '[fun' + n + ']', '[' + last + '][fun' + n + ']overlay=x=(W-w)/2:y=' + y + ':eval=frame' + enable + '[funl' + n + ']');
    } else continue;
    last = 'funl' + n;
  }
  await engineLib.encode(ctx, [...inputs, '-filter_complex', graph.join(';') + finish(last, quality), '-map', '[out]', ...videoArgs(quality, segment.frames)], output, segment.frames, quality === 'draft' ? [960,540] : [1920,1080],
    (frame,cached) => ctx.segmentProgress?.(frame, segment.frames, cached), () => ctx.segmentRetry?.());
}

/** Limpia por adelantado la voz de cada toma (queda en la caché de voz-limpia). */
async function prepareVoices(ctx, sections) {
  const { root, project, signal } = ctx, seen = new Set();
  for (const s of sections) {
    const profile = s.voice && s.voice !== 'auto' ? s.voice : project.settings.voice.profile || 'natural', master = directStore.resolveFile(root, project.id, s.take.master), key = master + '|' + profile;
    if (profile === 'original' || seen.has(key) || signal?.aborted) continue;
    seen.add(key); await require('./voice-audio.cjs').cleanVoice(root, master, profile, signal).catch(() => {});
  }
}

/** Construye la pista de audio completa. */
/** Tramos de la pista de un semilargo: calla mientras suena la intro o el ending y sigue donde iba. */
function songSpans(items) {
  const out = []; let at = 0;
  for (const x of items) {
    const quiet = x.kind === 'clip' && Boolean(x.clip.hasAudio), last = out.at(-1);
    if (last && last.quiet === quiet) last.length += x.duration; else out.push({ quiet, from: at, length: x.duration });
    if (!quiet) at += x.duration;
  }
  return out;
}

async function renderAudio(ctx, timeline, total, output) {
  const { root, project, media, signal, temp } = ctx;
  const inputs = [], graph = [];
  const add = args => { inputs.push(...args); return inputs.filter(x => x === '-i').length - 1; };
  const voices = [];
  const gain = project.settings.voice.gain || 1;
  const voiceItems=timeline.filter(x=>x.kind==='section').length;
  let prepared=0;
  const preparedVoices=new Map(),voiceJobs=timeline.filter(x=>x.kind==='section');
  const voiceWorkers=process.env.NODE_TEST_CONTEXT||require('node:os').freemem()<8*1024**3?1:2;
  const pending=new Map();
  await engineLib.batch(voiceJobs,voiceWorkers,async item=>{
    if(signal?.aborted)throw Error('Cancelado.');
    const profile=item.section.voice&&item.section.voice!=='auto'?item.section.voice:project.settings.voice.profile||'natural';
    const master=directStore.resolveFile(root,project.id,item.section.take.master),key=master+'|'+profile;
    if(!pending.has(key))pending.set(key,profile==='original'?Promise.resolve({file:master,fallback:false}):require('./voice-audio.cjs').cleanVoice(root,master,profile,signal).catch(e=>{if(signal?.aborted)throw e;return {file:master,fallback:true};}));
    preparedVoices.set(item,await pending.get(key));
    prepared++;
    ctx.audioPrepare?.('Voces preparadas: '+prepared+'/'+voiceItems,prepared/Math.max(1,voiceItems));
  });
  for (const item of timeline) {
    if(signal?.aborted)throw Error('Cancelado.');
    if(item.kind==='transition'&&!item.semi&&item.narration&&!fs.existsSync(narrator.fileFor(root,item.narration.hash)))throw Error('Falta la locución de «'+item.section.title+'». Reintenta la exportación.');
    if (['transition', 'endscreen'].includes(item.kind) && item.narration && fs.existsSync(narrator.fileFor(root, item.narration.hash))) {
      // El narrador entra tras el golpe inicial y va en la pista de voz: la música baja sola (ducking).
      const index = add(['-i', narrator.fileFor(root, item.narration.hash)]);
      const delay = Math.round((item.semi?.at ?? narrator.START) * 1000);
      graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo,volume=1.25,adelay=' + delay + '|' + delay +
        ',apad=whole_dur=' + item.duration.toFixed(4) + ',atrim=0:' + item.duration.toFixed(4) + ',asetpts=N/SR/TB[nar' + voices.length + ']');
      voices.push('[nar' + voices.length + ']');
    } else if (item.kind === 'transition') {
      voices.push('[sil' + voices.length + ']');
      graph.push('anullsrc=r=48000:cl=stereo,atrim=0:' + item.duration.toFixed(4) + ',asetpts=N/SR/TB[sil' + (voices.length - 1) + ']');
    } else if ((item.kind === 'clip' || item.kind === 'meme') && item.clip.hasAudio && item.memeAudio !== false &&
      !(item.kind === 'clip' && item.role === 'intro' && project.settings.clips?.introAudio !== true)) {
      // Audio original del ending y los memes; la intro de marca se silencia por defecto.
      const index = add(['-i', path.join(root, item.clip.file)]);
      graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=' + item.duration.toFixed(4) + ',atrim=0:' + item.duration.toFixed(4) + ',asetpts=N/SR/TB[clip' + voices.length + ']');
      voices.push('[clip' + voices.length + ']');
    } else if (item.kind === 'endscreen' || item.kind === 'clip' || item.kind === 'meme') {
      voices.push('[sil' + voices.length + ']');
      graph.push('anullsrc=r=48000:cl=stereo,atrim=0:' + item.duration.toFixed(4) + ',asetpts=N/SR/TB[sil' + (voices.length - 1) + ']');
    } else {
      // Voz limpia (IA si está disponible, si no filtros clásicos) y solo los tramos conservados.
      // Voz por sección (o la del proyecto si la sección usa «auto»).
      const own = item.section.voice && item.section.voice !== 'auto' ? item.section.voice : null;
      const profile = own || project.settings.voice.profile || 'natural';
        const cleaned=preparedVoices.get(item);
      const editing = require('./editing.cjs');
      const chain = editing.voiceFilter(profile, cleaned.fallback) + (project.settings.voice.enhance !== false && profile !== 'original' ? editing.ENHANCE : '');
      const index = add(['-i', cleaned.file]);
      const label = 'voz' + voices.length;
      const ranges = item.ranges;
      const parts = ranges.map((r, k) => label + 'r' + k);
      graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo' + (parts.length > 1 ? ',asplit=' + parts.length : '') + parts.map(x => '[' + x + 'in]').join(''));
      ranges.forEach((r, k) => graph.push('[' + parts[k] + 'in]atrim=start=' + r.start.toFixed(4) + ':duration=' + (r.frames / FPS).toFixed(4) + ',asetpts=N/SR/TB,apad=whole_dur=' + (r.frames / FPS).toFixed(4) +
        (ranges.length > 1 ? ',afade=t=in:d=0.008,afade=t=out:st=' + Math.max(0, r.frames / FPS - 0.01).toFixed(4) + ':d=0.008' : '') + '[' + parts[k] + ']'));
      graph.push(parts.map(x => '[' + x + ']').join('') + (parts.length > 1 ? 'concat=n=' + parts.length + ':v=0:a=1,' : '') + 'anull' + chain + ',volume=' + gain + ',atrim=0:' + item.duration.toFixed(4) + ',apad=whole_dur=' + item.duration.toFixed(4) + '[' + label + ']');
      voices.push('[' + label + ']');
    }
  }
  ctx.audioPrepare?.('Preparando música y efectos',1);
  const backgroundMusic = false; // Voz sin música de fondo, también en proyectos anteriores.
  const transitionMusic = project.settings.music.transitionEnabled !== false;
  const hasNarratedTransition = timeline.some(x => x.kind === 'transition' && !x.semi && x.narration);
  const ducking = (backgroundMusic && project.settings.music.ducking) || (transitionMusic && hasNarratedTransition);
  // Los sonidos de los efectos de foto bajan solos cuando hablas (no tapan la narración).
  const photoFx = (ctx.sounds || []).some(x => x.photo);
  // Videos semilargos: una pista original compuesta para este video, del largo exacto (semi-music.cjs).
  const songFile = project.format === 'semilargo' && project.semi?.music?.enabled !== false && project.semi?.music?.file ? directStore.resolveFile(root, project.id, project.semi.music.file) : null;
  const song = songFile && fs.existsSync(songFile) ? songFile : null;
  const splits = ['[voice]', ...(ducking ? ['[side]'] : []), ...(photoFx ? ['[side2]'] : []), ...(song ? ['[side3]'] : [])];
  graph.push(voices.join('') + 'concat=n=' + voices.length + ':v=0:a=1' + (splits.length > 1 ? ',asplit=' + splits.length + splits.join('') : '[voice]'));
  // Música: una pista por sección, desde su transición hasta el final, con fundido cruzado.
  const music = [];
  if (transitionMusic) {
    // Las cartelas tienen música propia, independiente de la música bajo la voz.
    for (const item of timeline) {
      if (item.kind !== 'transition' || item.semi || item.section.intro || item.section.transition.music === 'ninguna') continue;
      const file = await audio.sting(root, item.duration, media);
      const index = add(['-i', file]);
      const offset = Math.round(item.start * 1000);
      const len = item.duration;
      const volume = project.settings.music.transitionVolume ?? 0.25;
      graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:' + len.toFixed(4) + ',asetpts=N/SR/TB,afade=t=out:st=' + (len - 1.1).toFixed(3) + ':d=1.1,volume=' + volume.toFixed(3) +
        ',adelay=' + offset + '|' + offset + '[sting' + music.length + ']');
      music.push('[sting' + music.length + ']');
      const group = ctx.sectionsOnTimeline.find(g => groupKey(g.section) === groupKey(item.section));
      if (group && group.start === item.start) group.start = item.start + item.duration - 0.3;
    }
  }
  if (backgroundMusic) {
    const sources = new Map();
    for (const group of ctx.sectionsOnTimeline) {
      const sec = group.section;
      if (sec.audio.mood === 'ninguna') continue;
      let file;
      if (sec.audio.musicId) {
        const item = project.audio.find(a => a.id === sec.audio.musicId);
        if (item) file = directStore.resolveFile(root, project.id, item.file);
      }
      if (!file) {
        const mood = sec.audio.mood === 'auto' ? (intel.mood(sec) === 'ambiental' ? project.settings.music.defaultMood || 'ambiental' : intel.mood(sec)) : sec.audio.mood;
        file = await audio.ensure(root, 'music', mood, media);
      }
      if(signal?.aborted)throw Error('Cancelado.');
      const begin=group.start, nextClip=timeline.find(x=>x.kind==='clip'&&x.start>=group.end-0.001);
      const end=Math.min(total,group.end+1.2,nextClip?.start??total),len=end-begin;
      if(len<=0)continue;
      const seek=(begin*0.37)%7;
      if(!sources.has(file))sources.set(file,Math.max(0.001,(await media.probe(file)).duration||30));
      const length=sources.get(file),needed=seek+len;
      const index=add(['-stream_loop',String(Math.min(500,Math.ceil(needed/length)+1)),'-t',(needed+0.1).toFixed(4),'-i',file]);
      const label='music'+music.length;
      const volume=sec.audio.volume??project.settings.music.volume,offset=Math.round(begin*1000);
      // Entrada independiente y finita: evita el asplit de pistas de larga duración.
      graph.push('['+index+':a]aresample=48000,aformat=channel_layouts=stereo,atrim=start='+seek.toFixed(3)+':duration='+len.toFixed(4)+',asetpts=N/SR/TB,'+
        'afade=t=in:d='+Math.min(1.5,len/3).toFixed(3)+',afade=t=out:st='+Math.max(0,len-1.6).toFixed(3)+':d='+Math.min(1.6,len/3).toFixed(3)+
        ',volume='+Number(volume).toFixed(3)+',adelay='+offset+'|'+offset+'['+label+']');
      music.push('['+label+']');
    }
  }
  // Efectos de las transiciones.
  const effects = [];
  for (const item of timeline) {
    if (item.kind !== 'transition' || item.semi || item.section.transition.sound === 'ninguno') continue;
    const file = await audio.ensure(root, 'sfx', item.section.transition.sound, media);
    const index = add(['-i', file]);
    const offset = Math.round(item.start * 1000);
    graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo,volume=' + Number(item.section.transition.volume * (item.narration?0.45:1)).toFixed(3) + ',adelay=' + offset + '|' + offset + '[fx' + effects.length + ']');
    effects.push('[fx' + effects.length + ']');
  }
  for (const click of ctx.clicks || []) {
    const file = await audio.ensure(root, 'sfx', 'clic', media);
    const index = add(['-i', file]);
    const offset = Math.round(click * 1000);
    graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo,volume=0.7,adelay=' + offset + '|' + offset + '[fx' + effects.length + ']');
    effects.push('[fx' + effects.length + ']');
  }
  const photoEffects = [];
  for (const sound of ctx.sounds || []) {
    const file = sound.file || await audio.ensure(root, 'sfx', sound.name, media);
    const index = add(['-i', file]);
    const offset = Math.round(sound.at * 1000);
    graph.push('[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo' + (sound.length ? ',atrim=0:' + sound.length.toFixed(3) + ',afade=t=out:st=' + Math.max(0, sound.length - 0.3).toFixed(3) + ':d=0.3' : '') +
      ',volume=' + sound.volume.toFixed(3) + (sound.photo ? ',lowpass=f=6500' : '') + ',adelay=' + offset + '|' + offset + '[fx' + (effects.length + photoEffects.length) + ']');
    (sound.photo ? photoEffects : effects).push('[fx' + (effects.length + photoEffects.length) + ']');
  }
  if (photoEffects.length) {
    graph.push(photoEffects.join('') + (photoEffects.length > 1 ? 'amix=inputs=' + photoEffects.length + ':normalize=0:duration=longest' : 'anull') + ',apad=whole_dur=' + total.toFixed(4) + '[photofx]');
    graph.push('[photofx][side2]sidechaincompress=threshold=0.03:ratio=4:attack=15:release=350:makeup=1[photoducked]');
  }
  const mixInputs = ['[voice]'];
  if (music.length) {
    const quiet=timeline.filter(x=>x.kind==='meme').map(x=>",volume=0.18:enable='gte(t,"+x.start.toFixed(6)+")*lt(t,"+(x.start+x.duration).toFixed(6)+")'").join('');
    graph.push(music.join('') + (music.length > 1 ? 'amix=inputs=' + music.length + ':normalize=0:duration=longest' : 'anull') + ',apad=whole_dur=' + total.toFixed(4) + quiet + '[musicbed]');
    if (ducking) {
      graph.push('[musicbed][side]sidechaincompress=threshold=0.025:ratio=9:attack=25:release=420:makeup=1[ducked]');
      mixInputs.push('[ducked]');
    } else mixInputs.push('[musicbed]');
  } else if (ducking) graph.push('[side]anullsink');
  if (effects.length) {
    graph.push(effects.join('') + (effects.length > 1 ? 'amix=inputs=' + effects.length + ':normalize=0:duration=longest' : 'anull') + ',apad=whole_dur=' + total.toFixed(4) + '[fxbed]');
    mixInputs.push('[fxbed]');
  }
  if (photoEffects.length) mixInputs.push('[photoducked]');
  if (song) {
    // Hueco donde está la voz (1–4 kHz) y bajada automática cuando hablas: acompaña, nunca tapa.
    const index = add(['-i', song]), level = Math.max(0.01, Math.min(2, Number(project.semi.music.gain) || 0.2)), floor = Math.max(0.001, Math.min(0.5, Number(project.semi.music.threshold) || 0.025));
    const spans = songSpans(timeline), loud = spans.filter(x => !x.quiet), sec = n => n.toFixed(4); let track = '[' + index + ':a]aresample=48000,aformat=channel_layouts=stereo';
    if (spans.length > 1) {
      graph.push(track + ',asplit=' + loud.length + loud.map((_, i) => '[sg' + i + ']').join('')); let k = 0;
      spans.forEach((x, i) => graph.push((x.quiet ? 'anullsrc=r=48000:cl=stereo,atrim=0:' + sec(x.length) : '[sg' + k++ + ']atrim=start=' + sec(x.from) + ':duration=' + sec(x.length) + ',asetpts=N/SR/TB,apad=whole_dur=' + sec(x.length) + (x.from ? ',afade=t=in:d=0.15' : '') + (i < spans.length - 1 ? ',afade=t=out:st=' + sec(Math.max(0, x.length - 0.15)) + ':d=0.15' : '')) + ',asetpts=N/SR/TB[sp' + i + ']'));
      track = spans.map((_, i) => '[sp' + i + ']').join('') + 'concat=n=' + spans.length + ':v=0:a=1';
    }
    graph.push(track + ',atrim=0:' + total.toFixed(4) + ',asetpts=N/SR/TB,highpass=f=45,equalizer=f=2200:t=q:w=0.7:g=-7,equalizer=f=350:t=q:w=1:g=-3,volume=' + level.toFixed(4) + ',apad=whole_dur=' + total.toFixed(4) + '[song]');
    graph.push('[song][side3]sidechaincompress=threshold=' + floor.toFixed(5) + ':ratio=2:attack=25:release=420:makeup=1[songbed]');
    mixInputs.push('[songbed]');
  }
  graph.push(mixInputs.join('') + (mixInputs.length > 1 ? 'amix=inputs=' + mixInputs.length + ':normalize=0:duration=first' : 'anull') +
    ',atrim=0:' + total.toFixed(4) + ',loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[mix]');
  const script = path.join(temp, 'audio.txt');
  fs.writeFileSync(script, graph.join(';\n'), 'utf8');
  ctx.audioProgress?.(0);
  const mixed=await require('./direct-audio-cache.cjs').mix({root,media,signal,inputs,graph:graph.join(';\n'),total,output,script,progress:ctx.audioProgress});
  return mixed;
}

function chapterList(timeline, project) {
  const chapters = [];
  for (const item of timeline) {
    if (item.kind==='clip'||item.kind==='endscreen'||chapters.some(c => c.group === groupKey(item.section))) continue;
    chapters.push({ sectionId: item.section.id, group: groupKey(item.section), start: item.start, title: item.section.transition.title || item.section.title });
  }
  if (chapters.length) chapters[0].start = 0;
  const end = timeline.at(-1) ? timeline.at(-1).start + timeline.at(-1).duration : 0;
  const problems = [];
  if (chapters.length < 3) problems.push('YouTube necesita al menos 3 capítulos');
  chapters.forEach((c, i) => { if ((chapters[i + 1]?.start ?? end) - c.start < 10) problems.push('«' + c.title + '» dura menos de 10 s'); });
  const text = chapters.map(c => Layout.stamp(c.start) + ' ' + c.title).join('\n');
  return { chapters, text, valid: problems.length === 0, problems, project: project.id };
}

function safeName(title) {
  return String(title || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'video';
}

/** Exporta el proyecto completo. `send` recibe el progreso. */
/**
 * Exporta el video. Con `preview` se hace un borrador rápido para revisar en la
 * edición: no cuenta como exportación ni se publica (se reemplaza cada vez).
 * `animation` es el motor de las imágenes animadas (lápiz, pintura, profundidad…).
 */
async function exportProject(root, id, options = {}, media = require('./media.cjs')) {
  const signal = options.signal || new AbortController().signal, send = options.send || (()=>{});
  const quality = options.preview || options.only ? 'draft' : options.quality || 'final';
  const engine = await engineLib.select(media, quality, options.mode, signal, send);
  try { return await exportProjectOnce(root,id,{...options,signal,send,engine},media); }
  catch(error) {
    if(signal.aborted || error.code !== 'RENDER_HARDWARE_FAILED')throw error;
    const diagnostics=[...(engine.diagnostics||[]),'Fallo durante la exportación: '+String(error.message).slice(-350),'Se reinicia el montaje con CPU para mantener un único codificador.'];
    send({stage:'prepare',percent:0,message:'La GPU falló; reiniciando con CPU compatible',retrying:true,diagnostics});
    return exportProjectOnce(root,id,{...options,signal,send,engine:{...engineLib.profile('safe'),diagnostics}},media);
  } finally { try { engineLib.prune(root,engineLib.cacheLimit(),true); }catch{} }
}
async function exportProjectOnce(root, id, { quality = 'final', signal = new AbortController().signal, send = () => {}, animation = null, preview = false, only = null, engine, verifyFinal = false } = {}, media = require('./media.cjs')) {
  let voicesAhead=null;
  // `only`: vista previa de una sola sección (con sus subsecciones y su intro).
  if (preview || only) { quality = 'draft'; preview = true; }
  let project = directStore.read(root, id);
  const inGroup = piece => !only || (piece.kind !== 'endscreen' && piece.kind !== 'clip' && groupKey(piece.section) === only);
  for (const warning of clipsLib.usable(root, project)) send({ stage: 'prepare', percent: 1, message: warning, warning });
  const montageLibrary=clipsLib.list(root);
  const { pieces: planned, missing } = plan(project, montageLibrary, only);
  if(!preview&&quality==='final'&&project.memeMontage){
    // Los video memes son opcionales: su falta nunca impide exportar.
    require('./channel-library.cjs').syncMontage(root,project);
  }
  const pieces = planned.filter(inGroup);
  if (!pieces.length) throw Error('Graba al menos una sección para exportar');
  directStore.ensureSpace(root, 1.5 * 1024 * 1024 * 1024);
  const recorded = pieces.filter(p => p.kind === 'section');
  if(!preview){const duplicate=require('./channel-library.cjs').duplicates(project)[0];if(duplicate){const warning='Meme repetido: '+duplicate.name+'. Puedes quitarlo en Extras.';send({stage:'prepare',percent:2,message:warning,warning});}}
  const narration = await narrator.prepare(root,id,{signal,send,sectionIds:only?recorded.map(p=>p.section.id):null},media);
  if(narration.warning){
    send({stage:'prepare',percent:5,message:narration.warning,warning:narration.warning});
    if(process.env.RECORDS_PIPER!=='off')throw Error(narration.warning+' Reintenta o desactiva expresamente el narrador en la configuración.');
  }
  for (const [i, piece] of recorded.entries()) {
    send({ stage: 'prepare', percent: Math.round(5 * i / recorded.length), message: 'Preparando la toma de «' + piece.section.title + '»' });
    await directStore.prepareMaster(root, { id, sectionId: piece.section.id }, signal, media);
  }
  // Narrador de las transiciones (Piper, local). Sin él se exporta igual y se avisa.

  project = directStore.read(root, id);
  if (animation) await motion.prepareProject(root, project, async (imageId, layout) => (await visualFor(root, project, layout || { imageId }))?.clip ? null : (await visualFor(root, project, layout || { imageId }))?.still, animation, { signal, send, media });
  clipsLib.usable(root, project);
  const fresh = plan(project, clipsLib.list(root), only).pieces.filter(inGroup);
  const temp = media.temporary(root);
  engine.scheduler=engineLib.createScheduler(engine);
  const ctx = { root, project, media, signal, quality, temp, counter: 0, engine,
    subtitles: section => project.settings.subtitles.enabled && project.settings.subtitles.burn && section.transcript?.takeId === section.take.id ? section.transcript.words : null };
  try {
    const files = [];
    const timeline = [];
    let frames = 0;
    const totalFrames = fresh.reduce((n, p) => n + (p.kind === 'section' ? Layout.pieces(Layout.fill(p.section.layouts, p.section.take.duration), Layout.kept(p.section.cuts, p.section.take.duration)).reduce((sum, x) => sum + x.frames, 0) + memeTimeline.addedFrames(p.insertions||[]) : Math.max(1, Math.round(p.duration * FPS))), 0);
    let done = 0, cpuAt = Date.now(), cpuBase = engineLib.cpuSample(), cpuLoad = null;
    const step = (message, currentFrames = 0, meta = {}) => {
      if(Date.now()-cpuAt>=1000){const next=engineLib.cpuSample();cpuLoad=engineLib.cpuPercent(cpuBase,next);cpuBase=next;cpuAt=Date.now();}
      const renderedFrames = frames + currentFrames;
      const workPercent = Math.min(80, 5 + 75 * renderedFrames / Math.max(1, totalFrames));
      send({ stage: 'video', percent: Math.round(workPercent), workPercent, renderedFrames, totalFrames, message, ...engineLib.monitor(root,engine), cpuPercent:cpuLoad, ...meta });
    };
    // Tiempos de salida previstos (para los recordatorios automáticos de los llamados a la acción).
    const outputStarts = {};
    let cursor = 0;
    for (const piece of fresh) {
      if (piece.kind === 'section') outputStarts[piece.section.id] = cursor;
      cursor += piece.kind === 'section' ? piece.duration : Math.round(piece.duration * FPS) / FPS;
    }
    // En la vista previa de una sección no hay recordatorios automáticos (dependen del video entero).
    const plannedCtas = auto.plannedCtas(project, only ? null : outputStarts);
    ctx.clicks = [];
    ctx.sounds = [];
    // La voz se limpia mientras se arma la imagen; al llegar a la mezcla ya está lista en caché.
    if(!process.env.NODE_TEST_CONTEXT)voicesAhead=prepareVoices(ctx,fresh.filter(x=>x.kind==='section').map(x=>x.section)).catch(()=>{});
    let ctaCount = 0, funCount = 0;
    const usedResources=[];
    for (const piece of fresh) {
      if (piece.kind === 'transition' || piece.kind === 'endscreen' || piece.kind === 'clip') {
        const label = piece.kind === 'transition' ? 'Transición · ' + piece.section.title : piece.kind === 'clip' ? (piece.role === 'intro' ? 'Intro del canal' : 'Ending del canal') : 'Pantalla final';
        step(label);
        const file = path.join(temp, 'p' + files.length + '.mp4');
        const special = {...ctx,pieceProgress:(frame,cached)=>step(label + (cached?' · reutilizado':''),frame,{progressKey:label,cacheHit:cached}),pieceRetry:()=>step(label+' · modo seguro',0,{retrying:true})};
        const count = piece.kind === 'transition' ? await renderTransition(special, piece, file) : piece.kind === 'clip' ? await renderClip(special, piece, file) : await renderEndscreen(special, piece, file);
        files.push(file);
        // Los sonidos de la cartela bajan solos cuando entra la voz.
        if (piece.semi) for (const s of require('./semi-cards.cjs').soundsOf(piece.semi)) ctx.sounds.push({ ...s, at: frames / FPS + (s.delay || 0), length: Math.min(s.length || 9, audio.SOUNDS[s.name].seconds), photo: true });
        timeline.push({ kind: piece.kind, semi: piece.semi || null, section: piece.section, start: frames / FPS, duration: count / FPS, narration: piece.narration || null, clip: piece.clip || null, role: piece.role || null });
        frames += count;
        done++;
        continue;
      }
      const section = piece.section;
      const ranges = Layout.kept(section.cuts, section.take.duration);
      const parts = Layout.pieces(Layout.fill(section.layouts, section.take.duration), ranges);
      const sectionStart = frames, inserts=piece.insertions||[];
      const shifted=t=>sectionStart/FPS+memeTimeline.shift(inserts,t);
      const soundStart=ctx.sounds.length;
      // Llamados a la acción en tiempo de salida de la sección.
      const ctas = (plannedCtas[section.id] || []).map(c => {
        const startOut = Layout.mapTime(ranges, c.start);
        const length = c.end - c.start;
        return { ...c, outStart: startOut, outEnd: startOut + length };
      });
      for (const c of ctas) { ctx.clicks.push(shifted(c.outStart + (c.type === 'comentar' ? 0.1 : 2.2))); ctaCount++; }
      // Reacciones en tiempo de salida de la sección y sus sonidos para la mezcla.
      const fun = (section.reactions || []).filter(r => r.enabled !== false && ranges.some(x => r.start >= x.start && r.start < x.end)).map((r, i) => {
        const startOut = Layout.mapTime(ranges, r.start);
        return { ...r, seed: i + section.number, outStart: startOut, outEnd: startOut + r.length };
      });
      for (const r of fun) {
        const meme = r.memeId ? project.memes.find(m => m.id === r.memeId) : null;
        if(r.kind==='meme'&&meme&&fs.existsSync(directStore.resolveFile(root,id,meme.file))){
          const clipId=meme.libraryId||r.clipId||String(meme.origin||'').match(/(?:[/\\])([a-f0-9]{16})\.[a-z0-9]+\|/i)?.[1];
          if(clipId){const actualLength=Math.min(r.length,Math.max(0,parts.reduce((n,p)=>n+p.frames/FPS,0)-r.outStart));if(actualLength>0)usedResources.push({clipId,sectionId:section.id,start:shifted(r.outStart),length:memeTimeline.beforeNext(inserts,r.outStart,actualLength),layout:r.layout||'full',context:r.contextQuote?require('./meme-learning.cjs').context({quote:r.contextQuote,title:section.title,emotion:r.contextEmotion}):null});}
          if(meme.kind==='video'&&meme.hasAudio&&r.memeAudio!==false)ctx.sounds.push({file:directStore.resolveFile(root,id,meme.file),at:sectionStart / FPS+r.outStart,length:r.length,volume:.45});
        }
        if (r.sound && r.sound !== 'ninguno') ctx.sounds.push({ name: r.sound, at: sectionStart / FPS + r.outStart + 0.05, volume: 0.75 });
        funCount++;
      }
      // Sonido de cada efecto de foto (lápiz rayando, tijera, cámara…), salvo si se silenció.
      for (const l of section.layouts || []) {
        const name = audio.EFFECT_SOUNDS[l.effect];
        if (!name || l.mute || !l.imageId || !Layout.usesImage(l.layout) || !ranges.some(x => l.start >= x.start - 0.01 && l.start < x.end)) continue;
        const at = sectionStart / FPS + Layout.mapTime(ranges, l.start);
        const shown = Layout.mapTime(ranges, l.end) - Layout.mapTime(ranges, l.start);
        const long = ['fx-lapiz', 'fx-colores', 'fx-proyector'].includes(name);
        ctx.sounds.push({ name, at, length: long ? Math.max(0.5, Math.min(audio.SOUNDS[name].seconds, shown * 0.85)) : Math.min(audio.SOUNDS[name].seconds, Math.max(0.5, shown)), volume: (long ? 0.2 : 0.28) * (project.settings.photoFx?.volume ?? 1), photo: true });
      }
      if (project.format === 'semilargo') for (const l of section.layouts || []) for (const s of require('./semi-scene.cjs').soundsOf(l.scene)) ctx.sounds.push({ ...s, at: sectionStart / FPS + Layout.mapTime(ranges, l.start) + (s.delay || 0), length: Math.min(s.length || audio.SOUNDS[s.name].seconds, audio.SOUNDS[s.name].seconds), photo: true });
      // Los efectos anteriores conservan su posición de origen; no suenan sobre un meme independiente.
      for(const s of ctx.sounds.slice(soundStart)){
        const base=s.at-sectionStart/FPS, length=s.length||audio.SOUNDS[s.name]?.seconds||.5;
        s.at=shifted(base);if(inserts.length)s.length=memeTimeline.beforeNext(inserts,base,length);
      }
      ctx.sounds=ctx.sounds.filter(s=>s.length!==0);
      const sequence=memeTimeline.split(parts,inserts);
      const jobs = sequence.map((item,index)=>{
        const file=path.join(temp,'p'+(files.length+index)+'.mp4');
        if(item.meme)return {...item,index,file};
        const part=item.part,length=part.frames/FPS,at=item.baseFrame/FPS;
        const visible=ctas.filter(c=>c.outEnd>at&&c.outStart<at+length).map(c=>({...c,localStart:c.outStart-at,localEnd:c.outEnd-at}));
        const funVisible=fun.filter(r=>r.outEnd>at&&r.outStart<at+length).map(r=>({...r,localStart:r.outStart-at,localEnd:Math.min(length,r.outEnd-at)}));
        return {part,index,at,visible,funVisible,file};
      });
      const current=new Map();
      const results=await engineLib.batch(jobs,engine.scheduler,async job=>{
        const {part,index,file,at,visible,funVisible}=job;
        if(job.meme){
          const m=job.meme,label='Meme · '+m.clip.name;
          const report=(frame,cached=false)=>{current.set(index,frame);step(label,[...current.values()].reduce((n,x)=>n+x,0),{progressKey:section.id+':meme:'+index,cacheHit:cached});};
          let reused=false;
          await renderMeme({...ctx,pieceProgress:(frame,cached)=>{reused||=cached;report(frame,cached);},pieceRetry:()=>report(0)},section,m,file);report(m.frames);engine.scheduler.record(m.frames,reused);return file;
        }
        const label='Sección «'+section.title+'» · tramo '+(index+1)+' de '+parts.length;
        const localTemp=path.join(temp,'tramo-'+(files.length+index));fs.mkdirSync(localTemp,{recursive:true});
        let wasCached=false;
        const report=(frame,cached=false,retrying=false)=>{
          wasCached ||= cached;
          current.set(index,frame);
          step(label+' · '+frame+'/'+part.frames+' fotogramas'+(cached?' · reutilizado':retrying?' · modo seguro':''),[...current.values()].reduce((n,x)=>n+x,0),{progressKey:section.id+':'+index,monitored:true,cacheHit:wasCached,retrying,sampleKind:'section'});
        };
        report(0);
        const child={...ctx,temp:localTemp,counter:0,segmentProgress:(frame,total,cached)=>report(frame,cached),segmentRetry:()=>report(0,false,true)};
        try {await renderSegment(child,section,part,part.index,file,shifted(at),visible,funVisible);}
        catch(error){const e=Error(label+' ('+Number(part.srcStart??part.startFrame/FPS??0).toFixed(2)+' s, efecto: '+(part.effect||'ninguno')+'): '+error.message);e.code=error.code;throw e;}
        report(part.frames);
        engine.scheduler.record(part.frames,wasCached);
        return file;
      });
      files.push(...results);
      let run=[],runStart=frames,baseStart=0;
      const flush=()=>{
        if(!run.length)return;
        timeline.push({kind:'section',section,start:runStart/FPS,duration:(frames-runStart)/FPS,baseStart:baseStart/FPS,ranges:memeTimeline.rangesOf(run)});
        run=[];
      };
      for(const item of sequence){
        if(item.meme){
          flush();
          const m=item.meme;
          timeline.push({kind:'meme',section,start:frames/FPS,duration:m.frames/FPS,clip:m.clip,memeAudio:m.draft.memeAudio!==false,draftId:m.draft.id,sourceTime:m.sourceFrame/FPS});
          usedResources.push({clipId:m.clip.id,sectionId:section.id,start:frames/FPS,length:m.frames/FPS,layout:m.draft.layout||'full',context:m.draft.context||null});
          frames+=m.frames;funCount++;
        }else{
          if(!run.length){runStart=frames;baseStart=item.baseFrame;}
          run.push(item.part);frames+=item.part.frames;
        }
      }
      flush();done+=sequence.length;
    }
    const total = frames / FPS;
    ctx.sectionsOnTimeline = [];
    for (const item of timeline) {
      if (item.kind === 'clip') continue; // sin música de la sección bajo la intro y el ending del canal
      const current = ctx.sectionsOnTimeline.find(g => groupKey(g.section) === groupKey(item.section));
      if (current) current.end = item.start + item.duration;
      else ctx.sectionsOnTimeline.push({ section: item.section, start: item.start, end: item.start + item.duration });
    }
    send({ stage: 'join', percent: 82, message: 'Uniendo las piezas del video' });
    const list = path.join(temp, 'lista.txt');
    fs.writeFileSync(list, files.map(f => "file '" + f.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
    const silent = path.join(temp, 'video.mp4');
    const phaseProgress=(stage,start,end,message)=>(fraction)=>send({stage,percent:Math.floor(start+(end-start)*fraction),workPercent:start+(end-start)*fraction,phaseFraction:fraction,message,...engineLib.monitor(root,engine)});
    await engineLib.finalStage(media,['-f','concat','-safe','0','-i',list,'-c','copy',silent],signal,total,phaseProgress('join',82,88,'Uniendo las piezas del video'));
    send({ stage: 'audio-prepare', percent: 88, message: 'Preparando voz, música y efectos' });
    ctx.audioPrepare=(message,fraction)=>send({stage:'audio-prepare',percent:Math.floor(88+fraction),workPercent:88+fraction,phaseFraction:fraction,message,...engineLib.monitor(root,engine)});
    ctx.audioProgress=phaseProgress('audio',89,95,'Mezclando voz, música y efectos');
    const mix = path.join(temp, 'audio.m4a');
    await voicesAhead;
    const audioResult=await renderAudio(ctx,timeline,total,mix);
    send({ stage: 'mux', percent: 95, message: 'Escribiendo el MP4 final' });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, project.format === 'semilargo' ? 19 : 16);
    const name = safeName(project.title) + (quality === 'draft' ? '-borrador-' : '-') + stamp + '.mp4';
    const relative = preview ? 'Vista previa/' + (only ? 'seccion-' + only + '-' : 'vista-previa-') + Date.now() + '.mp4' : 'Exportaciones/' + name;
    const destination = directStore.resolveFile(root, id, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const partial = destination.replace(/\.mp4$/, '.parcial.mp4');
    await engineLib.finalStage(media,['-i',silent,'-i',mix,'-map','0:v:0','-map','1:a:0','-c','copy','-t',total.toFixed(4),'-movflags','+faststart',partial],signal,total,phaseProgress('mux',95,98,'Escribiendo el MP4 final'));
    const info = await media.probe(partial);
    const expected = QUALITY[quality]?.scale ? [960, 540] : [1920, 1080];
    if (info.width !== expected[0] || info.height !== expected[1] || !info.hasAudio || Math.abs(info.duration - total) > 0.6) {
      fs.rmSync(partial,{force:true});
      throw Error('La verificación del MP4 falló (' + info.width + '×' + info.height + ', ' + info.duration.toFixed(1) + ' s)');
    }
    let qualityReport=null;
    if(quality==='final'&&!preview&&verifyFinal){
      send({stage:'verify',percent:98,message:'Comprobando fluidez, fotogramas, sonido y decodificación del MP4 completo'});
      try{
        // Una tarjeta/foto fija es intencional: solo un congelamiento sostenido
        // en un intervalo de cámara del presentador se considera error visual.
        const camera=[];
        for(const t of timeline.filter(x=>x.kind==='section')){
          let at=t.start;const layouts=Layout.fill(t.section.layouts||[],t.section.take.duration);
          for(const r of t.ranges){
            const end=r.start+r.frames/FPS;
            for(const l of layouts.filter(x=>!Layout.usesImage(x.layout))){
              const a=Math.max(r.start,l.start),b=Math.min(end,l.end);
              if(b>a)camera.push({start:at+a-r.start,end:at+b-r.start});
            }
            at+=r.frames/FPS;
          }
        }
        const Q=require('./direct-quality.cjs');
        qualityReport=await Q.analyze(partial,media,{duration:total,signal,packets:true,threads:0,freezeFilter:(a,b)=>camera.some(r=>Math.min(b,r.end)-Math.max(a,r.start)>=1)});
        if(!qualityReport.ok||Math.abs(qualityReport.frames-frames)>1)throw Error('Fluidez del MP4 no aprobada: '+Q.message(qualityReport)+' · '+qualityReport.frames+'/'+frames+' fotogramas.');
      }catch(error){fs.rmSync(partial,{force:true});throw error;}
    }
    fs.renameSync(partial, destination);
    const chapters = chapterList(timeline, project);
    fs.writeFileSync(destination.replace(/\.mp4$/, '.capitulos.txt'), chapters.text + '\n', 'utf8');
    const blocks = timeline.filter(t => t.kind === 'section' && t.section.transcript?.takeId === t.section.take.id).map(t => {
      const ranges=t.ranges.map(r=>({start:r.start,end:r.start+r.frames/FPS}));
      const inside=w=>ranges.some(r=>w.start>=r.start-1e-6&&w.start<r.end);
      return {offset:t.start,duration:t.duration,words:t.section.transcript.words.filter(inside).map(w=>({...w,start:Layout.mapTime(ranges,w.start),end:Layout.mapTime(ranges,w.end)}))};
    });
    let srtRel = null;
    if (blocks.length) {
      srtRel = relative.replace(/\.mp4$/, '.srt');
      fs.writeFileSync(directStore.resolveFile(root, id, srtRel), '﻿' + captions.srt(blocks), 'utf8');
    }
    const entry = { file: relative, srt: srtRel, ...(qualityReport?{qualityReport}:{}), at: new Date().toISOString(), quality, duration: info.duration, width: info.width, height: info.height,
      size: fs.statSync(destination).size, chapters: chapters.chapters.map(({ sectionId, group, ...c }) => c), chaptersText: chapters.text, chaptersValid: chapters.valid,
      chapterProblems: chapters.problems, missing, burnedSubtitles: Boolean(project.settings.subtitles.enabled && project.settings.subtitles.burn),
      ctas: ctaCount, reactions: funCount, engine: engine.name, reusedAudio: Boolean(audioResult?.cached), reusedSegments: engine.hits, renderedSegments: engine.misses, fingerprint:require('./direct-rhythm.cjs').fingerprint(project), pieces: timeline.map(t => ({ kind: t.kind, sectionId: t.section.id, start: t.start, duration: t.duration, ...(t.semi?{semi:t.semi}:{}), ...(t.kind==='section'?{baseStart:t.baseStart,ranges:t.ranges}:t.kind==='meme'?{draftId:t.draftId,clipId:t.clip.id,sourceTime:t.sourceTime}:{}) })) };
    if(quality==='final'&&!preview){entry.visualTimeline=require('./direct-retention.cjs').snapshot(timeline,project);entry.playlistCards=require('./direct-auto.cjs').playlistCards(timeline);entry.editorialProfile=project.settings.editorialProfile==='auto'||!project.settings.editorialProfile?require('../renderer/direct-profiles.js').detect(project.title):project.settings.editorialProfile;}
    if (preview && only) {
      const latest = directStore.read(root, id);
      const first = latest.sections.find(s => groupKey(s) === only);
      const old = first.preview?.file;
      first.preview = { file: relative, at: new Date().toISOString(), duration: info.duration, pieces: entry.pieces, fingerprint: require('./direct-rhythm.cjs').groupFingerprint(project, only) };
      directStore.write(root, latest);
      if (old && old !== relative) fs.rmSync(directStore.resolveFile(root, id, old), { force: true });
      for (const ext of ['.capitulos.txt', '.srt']) fs.rmSync(destination.replace(/\.mp4$/, ext), { force: true });
      send({ stage: 'done', percent: 100, message: 'Vista previa de la sección lista' });
      return { ...entry, preview: true, only };
    }
    if (preview) {
      // La vista previa no es una exportación: se guarda aparte y reemplaza a la anterior.
      const latest = directStore.read(root, id);
      const old = latest.preview?.file;
      latest.preview = { file: relative, at: new Date().toISOString(), duration: info.duration, pieces: entry.pieces, chapters: entry.chapters, fingerprint: require('./direct-rhythm.cjs').fingerprint(project) };
      directStore.write(root, latest);
      if (old && old !== relative) fs.rmSync(directStore.resolveFile(root, id, old), { force: true });
      for (const ext of ['.capitulos.txt', '.srt']) fs.rmSync(destination.replace(/\.mp4$/, ext), { force: true });
      send({ stage: 'done', percent: 100, message: 'Vista previa lista' });
      return { ...entry, preview: true };
    }
    if (quality === 'final') {
      send({ stage: 'review', percent: 98, message: 'Revisión final del video' });
      entry.review = await auto.review(root, directStore.read(root, id), entry, destination, media).catch(error => ({ ok: true, items: [{ level: 'info', text: 'No se pudo completar la revisión: ' + error.message }] }));
    }
    const latest = directStore.read(root, id);
    entry.resourceUsage=[...usedResources,...fresh.filter(x=>x.kind==='clip'&&x.clip?.id).map(x=>({clipId:x.clip.id,role:x.role}))];
    latest.exports = [...(latest.exports || []), entry].slice(-20);
    directStore.write(root, latest);
    try{require('./channel-library.cjs').recordExport(root,project,entry,entry.resourceUsage);}catch(error){send({stage:'review',percent:99,warning:'No se pudo registrar el historial de biblioteca: '+error.message,message:'Video exportado; historial pendiente'});}
    send({ stage: 'done', percent: 100, message: 'Exportación terminada' });
    return entry;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function warmSection(root,id,sectionId,{signal,mode='auto',send=()=>{}}={},media=require('./media.cjs')){
  const project=directStore.read(root,id);
  const section=project.sections.find(s=>s.id===sectionId);
  if(project.memeMontage?.drafts?.length)return {status:'skipped',reason:'Montaje de memes: se reutiliza la caché durante la exportación'};
  if(!section?.approved||!section.take?.master||project.sections.some(s=>!s.take))return {status:'skipped',reason:'Faltan tomas o aprobación'};
  if(signal?.aborted)throw Error('Cancelado.');
  if(require('node:os').freemem()<4*1024**3)return {status:'skipped',reason:'RAM disponible insuficiente'};
  const engine=await engineLib.select(media,'final',mode,signal);
  await prepareVoices({root,project,signal},[section]);
  // Una sola tarea de baja concurrencia; usa el mismo codificador y calidad que la exportación.
  engine.workers=1;engine.maxWorkers=1;
  const pieces=plan(project).pieces,outputStarts={};let cursor=0,sectionStart=null,actualFrames=0;
  for(const piece of pieces){
    if(piece.kind==='section'){
      outputStarts[piece.section.id]=cursor;
      if(piece.section.id===sectionId)sectionStart=actualFrames;
      actualFrames+=Layout.pieces(Layout.fill(piece.section.layouts,piece.section.take.duration),Layout.kept(piece.section.cuts,piece.section.take.duration)).reduce((n,x)=>n+x.frames,0);
      cursor+=piece.duration;
    }else{
      const n=Math.max(1,Math.round(piece.duration*FPS));actualFrames+=n;cursor+=n/FPS;
    }
  }
  if(sectionStart===null)return {status:'skipped'};
  const ranges=Layout.kept(section.cuts,section.take.duration);
  const parts=Layout.pieces(Layout.fill(section.layouts,section.take.duration),ranges);
  const plannedCtas=auto.plannedCtas(project,outputStarts);
  const ctas=(plannedCtas[section.id]||[]).map(c=>{const startOut=Layout.mapTime(ranges,c.start);return {...c,outStart:startOut,outEnd:startOut+c.end-c.start};});
  const fun=(section.reactions||[]).filter(r=>r.enabled!==false&&ranges.some(x=>r.start>=x.start&&r.start<x.end)).map((r,i)=>{const startOut=Layout.mapTime(ranges,r.start);return {...r,seed:i+section.number,outStart:startOut,outEnd:startOut+r.length};});
  const temp=media.temporary(root);
  const ctx={root,project,media,signal,quality:'final',temp,counter:0,engine,
    subtitles:s=>project.settings.subtitles.enabled&&project.settings.subtitles.burn&&s.transcript?.takeId===s.take.id?s.transcript.words:null};
  let local=0;
  try{
    for(const [index,part] of parts.entries()){
      if(signal?.aborted)throw Error('Cancelado.');
      if(require('node:os').freemem()<2.5*1024**3)return {status:'skipped',reason:'RAM disponible insuficiente'};
      const length=part.frames/FPS;
      const visible=ctas.filter(c=>c.outEnd>local&&c.outStart<local+length).map(c=>({...c,localStart:c.outStart-local,localEnd:c.outEnd-local}));
      const funVisible=fun.filter(r=>r.outEnd>local&&r.outStart<local+length).map(r=>({...r,localStart:r.outStart-local,localEnd:Math.min(length,r.outEnd-local)}));
      const file=path.join(temp,'warm-'+index+'.mp4');
      await renderSegment(ctx,section,part,part.index,file,sectionStart/FPS+local,visible,funVisible);
      fs.rmSync(file,{force:true});local+=length;
      send({sectionId,done:index+1,total:parts.length});
    }
    return {status:'completed',cached:engine.hits,rendered:engine.misses};
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports = { songSpans, animatedClip, warmSection, cameraMove, gentleLayer, GENTLE, ZOOMS, endscreenPhoto, visualFor, backgroundFor, groupKey, exportProject, plan, chapterList, transitionImage, transitionBackground, renderTransition, renderSegment, renderEndscreen, renderAudio, QUALITY, safeName };
