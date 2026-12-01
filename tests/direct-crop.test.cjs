'use strict';
/** Videos largos directos · recorte manual, 9 composiciones por forma, duración y clips de video sin sonido. */
process.env.RECORDS_DEEPFILTER = '';
process.env.RECORDS_PIPER ??= 'off';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const store = require('../backend/store.cjs');
const media = require('../backend/media.cjs');
const directStore = require('../backend/direct-store.cjs');
const render = require('../backend/direct-render.cjs');
const Layout = require('../renderer/direct-layout.js');

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'direct-crop-'));
  store.ensureRoot(root);
  return root;
}
const ffmpeg = args => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

test('la forma del recorte decide la familia (cuadrada entre 4:5 y 5:4)', () => {
  assert.equal(Layout.familyOf(1), 'cuadrada');
  assert.equal(Layout.familyOf(0.81), 'cuadrada');
  assert.equal(Layout.familyOf(1.24), 'cuadrada');
  assert.equal(Layout.familyOf(0.79), 'vertical');
  assert.equal(Layout.familyOf(1.26), 'horizontal');
  // Una foto 1600×900 recortada a la mitad izquierda (800×900) es cuadrada.
  assert.equal(Layout.familyOf(Layout.cropRatio(1600, 900, { x: 0, y: 0, w: 0.5, h: 1 })), 'cuadrada');
  assert.equal(Layout.familyOf(Layout.cropRatio(1600, 900, { x: 0.3, y: 0, w: 0.3, h: 1 })), 'vertical');
  assert.equal(Layout.familyOf(Layout.cropRatio(1600, 900)), 'horizontal');
  assert.deepEqual(Object.keys(Layout.FAMILIES), ['cuadrada', 'horizontal', 'vertical']);
  assert.equal(Object.values(Layout.FAMILIES).flat().length, 9);
});

test('las 9 composiciones nunca deforman la foto y caben en 1920×1080', () => {
  for (const [fam, ratio] of [['cuadrada', 1], ['horizontal', 16 / 9], ['vertical', 9 / 16], ['horizontal', 2.35], ['vertical', 0.5], ['cuadrada', 0.85]]) {
    for (const k of Layout.FAMILIES[fam]) {
      const b = Layout.boxes({ layout: k }, true, ratio);
      assert.ok(b.image, k + ' tiene foto');
      assert.ok(Math.abs(b.image.w / b.image.h - ratio) / ratio < 0.02, k + ' respeta la proporción ' + ratio.toFixed(2) + ' (' + b.image.w + '×' + b.image.h + ')');
      for (const r of [b.image, b.presenter].filter(Boolean)) {
        const w = r.w || r.size, h = r.h || r.size;
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + w <= 1920 && r.y + h <= 1080, k + ' cabe en pantalla');
        assert.equal(w % 2 + h % 2, 0, k + ' medidas pares');
      }
      if (b.presenter && b.image) {
        const p = b.presenter, i = b.image;
        const overlap = !(p.x + p.w <= i.x || i.x + i.w <= p.x || p.y + p.h <= i.y || i.y + i.h <= p.y);
        if (['S1', 'H3', 'V1', 'V2'].includes(k)) assert.ok(!overlap, k + ': presentador y foto lado a lado');
      }
    }
  }
  assert.equal(Layout.boxes({ layout: 'S3' }, true, 1).presenter, null, 'Solo foto, con fondo');
  assert.equal(Layout.boxes({ layout: 'H2' }, true, 16 / 9).image.w, 1920, 'Solo foto horizontal a pantalla completa');
  const split = Layout.boxes({ layout: 'V2' }, true, 9 / 16);
  assert.equal(split.presenter.w, split.image.w, 'Pantalla dividida: mitades iguales');
  assert.equal(split.presenter.h, split.image.h);
  assert.ok(Layout.boxes({ layout: 'V3' }, true, 9 / 16).blurBack, 'Vertical centrada con fondo desenfocado');
  // Sin foto, una composición por forma pasa a «solo yo».
  assert.equal(Layout.effective({ layout: 'S1' }, false), 'A');
  // Las 5 de siempre siguen igual.
  assert.equal(Layout.boxes({ layout: 'B' }, true).presenter.size, 780);
});

test('recorte, intensidad y copia de foto se guardan; clips de video sin sonido de hasta 4 s', { timeout: 120000 }, async () => {
  const root = tempRoot();
  try {
    const p = directStore.createProject(root, { title: 'Recortes' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nTexto.' });
    const sec = project.sections[0];
    const photo = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#224488' } }).png().toBuffer();
    const { image } = await directStore.saveImage(root, p.id, photo, { name: 'Foto' });
    let saved = directStore.setImageCrop(root, { id: p.id, imageId: image.id, crop: { x: 0.25, y: 0, w: 0.5, h: 1.4 } });
    assert.deepEqual(saved.images[0].crop, { x: 0.25, y: 0, w: 0.5, h: 1 }, 'El recorte se ajusta a la foto');
    saved = directStore.setImageCrop(root, { id: p.id, imageId: image.id, crop: { x: 0, y: 0, w: 1, h: 1 } });
    assert.equal(saved.images[0].crop, null, 'Imagen completa = sin recorte');
    const copy = directStore.duplicateImage(root, { id: p.id, imageId: image.id });
    assert.equal(copy.project.images.length, 2);
    assert.equal(copy.image.file, image.file, 'La copia comparte el archivo');
    saved = directStore.updateSection(root, { id: p.id, sectionId: sec.id, patch: { layouts: [
      { start: 0, end: 3, layout: 'V2', imageId: image.id, crop: { x: 0.4, y: 0, w: 0.2, h: 1 }, intensity: 'fuerte', effect: 'in' },
      { start: 3, end: 6, layout: 'Z9', imageId: image.id, intensity: 'loco' }] } });
    const [a, b] = saved.sections[0].layouts;
    assert.equal(a.layout, 'V2');
    assert.deepEqual(a.crop, { x: 0.4, y: 0, w: 0.2, h: 1 });
    assert.equal(a.intensity, 'fuerte');
    assert.equal(b.layout, 'A');
    assert.equal(b.intensity, 'normal');
    assert.equal(b.crop, null);

    // Video con sonido de 7 s: el clip sale sin audio y nunca dura más de 4 s.
    const src = path.join(root, 'origen.mp4');
    await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=7', '-f', 'lavfi', '-i', 'sine=f=440:d=7', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);
    await assert.rejects(() => directStore.importVideoSource(root, p.id, path.join(root, 'x.txt')), /video/);
    const source = await directStore.importVideoSource(root, p.id, src);
    assert.ok(source.duration > 6.5 && source.width === 640);
    const first = await directStore.makeClip(root, { id: p.id, sectionId: sec.id, source: source.source, start: 1, end: 9, name: 'Gol' });
    const second = await directStore.makeClip(root, { id: p.id, sectionId: sec.id, source: source.source, start: 5, end: 6.5, name: 'Gol' });
    for (const { image: clip } of [first, second]) {
      assert.equal(clip.kind, 'video');
      const file = directStore.resolveFile(root, p.id, clip.clip);
      const probe = await media.command(media.toolPath('ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file]);
      assert.ok(/video/.test(probe.stdout) && !/audio/.test(probe.stdout), 'El clip no tiene sonido');
      assert.ok(clip.duration <= 4.05 && clip.duration > 0.3, 'Clip de ' + clip.duration + ' s');
      assert.ok(fs.existsSync(directStore.resolveFile(root, p.id, clip.file)), 'Miniatura del clip');
    }
    assert.ok(first.image.duration > 3.9, 'Se recorta a 4 s');
    assert.ok(Math.abs(second.image.duration - 1.5) < 0.1);
    const final = directStore.read(root, p.id);
    assert.equal(final.sections[0].imageIds.filter(i => [first.image.id, second.image.id].includes(i)).length, 2, 'Los clips quedan en la bandeja de la parte');
    await assert.rejects(() => directStore.makeClip(root, { id: p.id, source: '../../etc/passwd' }), /desconocido/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

async function makeTake(file, seconds) {
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=30:d=' + seconds, '-f', 'lavfi', '-i', 'sine=f=220:d=' + seconds, '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', file]);
}
async function addTake(root, id, sectionId, file) {
  const draft = directStore.beginTake(root, { id, sectionId });
  const data = fs.readFileSync(file);
  for (let i = 0, n = 0; i < data.length; i += 200000, n++) directStore.appendTake(root, { id, takeId: draft.id, sequence: n, data: data.subarray(i, i + 200000).toString('base64') });
  return draft;
}

test('exportación: foto recortada en «Pantalla dividida», clip mudo en «Completa + yo pequeño» y foto vertical centrada con fondo', { timeout: 600000 }, async () => {
  const root = tempRoot();
  try {
    const take = path.join(root, 'toma.webm');
    await makeTake(take, 9);
    const p = directStore.createProject(root, { title: 'Formas' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nTexto.' });
    const sec = project.sections[0];
    const draft = await addTake(root, p.id, sec.id, take);
    await directStore.commitTake(root, { id: p.id, takeId: draft.id });
    // Foto: mitad izquierda roja, mitad derecha verde. El recorte vertical se queda solo con lo rojo.
    const photo = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#00c040' } })
      .composite([{ input: Buffer.from('<svg width="1600" height="900"><rect width="800" height="900" fill="#e01010"/></svg>') }]).png().toBuffer();
    const { image } = await directStore.saveImage(root, p.id, photo, { name: 'Roja y verde' });
    const src = path.join(root, 'origen.mp4');
    await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x1030e0:s=640x360:r=30:d=5', '-f', 'lavfi', '-i', 'sine=f=440:d=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);
    const source = await directStore.importVideoSource(root, p.id, src);
    const { image: clip } = await directStore.makeClip(root, { id: p.id, sectionId: sec.id, source: source.source, start: 0, end: 3 });
    directStore.saveSettings(root, { id: p.id, settings: { transitions: { enabled: false }, cta: { enabled: false, endscreen: false }, music: { enabled: false } } });
    const crop = { x: 0.1, y: 0, w: 0.28, h: 1 }; // 448×900: vertical y todo rojo
    directStore.updateSection(root, { id: p.id, sectionId: sec.id, patch: { layouts: [
      { start: 0, end: 3, layout: 'V2', imageId: image.id, crop, effect: 'in', intensity: 'suave' },
      { start: 3, end: 6, layout: 'H1', imageId: clip.id, effect: 'in' },
      { start: 6, end: 9, layout: 'V3', imageId: image.id, crop, effect: 'out', intensity: 'fuerte' }] } });
    await render.exportProject(root, p.id, { preview: true, send: () => {} });
    const output = directStore.resolveFile(root, p.id, directStore.read(root, p.id).preview.file);
    const pixel = async (t, x, y) => {
      const out = path.join(root, 'f' + t + '.png');
      await ffmpeg(['-ss', String(t), '-i', output, '-frames:v', '1', '-vf', 'scale=1920:1080', out]);
      const { data } = await sharp(out).extract({ left: x - 4, top: y - 4, width: 8, height: 8 }).raw().toBuffer({ resolveWithObject: true });
      const n = data.length / 3, avg = [0, 1, 2].map(c => data.filter((_, i) => i % 3 === c).reduce((a, b) => a + b, 0) / n);
      return avg;
    };
    const split = Layout.boxes({ layout: 'V2' }, true, Layout.cropRatio(1600, 900, crop));
    const [r, g] = await pixel(1.5, split.image.x + split.image.w / 2, split.image.y + split.image.h / 2);
    assert.ok(r > 150 && g < 90, 'En la foto recortada solo se ve lo rojo (' + r.toFixed(0) + ',' + g.toFixed(0) + ')');
    const [, , blue] = await pixel(4.5, 400, 400);
    assert.ok(blue > 150, 'El clip de video llena la pantalla en «Completa + yo pequeño» (azul ' + blue.toFixed(0) + ')');
    const center = Layout.boxes({ layout: 'V3' }, true, Layout.cropRatio(1600, 900, crop));
    const [r2] = await pixel(7.5, center.image.x + center.image.w / 2, center.image.y + center.image.h / 2);
    const [rb, gb, bb] = await pixel(7.5, 200, 540);
    assert.ok(r2 > 150, 'Foto vertical centrada');
    assert.ok(rb > gb && rb > bb && rb < 160, 'Fondo desenfocado y oscuro de la misma foto (' + [rb, gb, bb].map(Math.round) + ')');
    // El audio del video final no lleva el pitido de 440 Hz del clip (los clips van sin sonido).
    const probe = await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-ss', '3.2', '-t', '2.5', '-i', output, '-af', 'bandpass=f=440:w=40,volumedetect', '-f', 'null', '-']);
    const loud = Number(/mean_volume: (-?[\d.]+)/.exec(probe.stderr || '')?.[1] ?? -99);
    assert.ok(loud < -35, 'Sin sonido del clip (' + loud + ' dB a 440 Hz)');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('13 composiciones para elegir con foto (9 por forma + 4 en espejo), primero las de su forma', () => {
  const list = Layout.choices('vertical');
  assert.equal(list.length, 13);
  assert.deepEqual(list.slice(0, 3).map(x => x.family), ['vertical', 'vertical', 'vertical']);
  const a = Layout.boxes({ layout: 'S1' }, true, 1), b = Layout.boxes({ layout: 'S1', side: 'right' }, true, 1);
  assert.ok(a.presenter.x < 960 && b.presenter.x > 960, 'En espejo el presentador pasa al otro lado');
  assert.equal(a.image.w, b.image.w);
});

test('aprobación por pasos: Limpiar, Imágenes y Extras; editar quita el ✅ de su paso; lo viejo cuenta como Limpiar', () => {
  const root = tempRoot();
  try {
    const p = directStore.createProject(root, { title: 'Pasos' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · UNO\n\nTexto.' });
    const sid = project.sections[0].id;
    // Una parte grabada (simulada).
    const raw = directStore.read(root, p.id); raw.sections[0].take = { id: 't1', original: 'x.webm', duration: 10 }; directStore.write(root, raw);
    let s = directStore.approveSection(root, { id: p.id, sectionId: sid, step: 'limpiar' }).sections[0];
    assert.ok(s.steps.limpiar && !s.steps.imagenes && !s.approved, 'Solo Limpiar');
    directStore.approveSection(root, { id: p.id, sectionId: sid, step: 'imagenes' });
    s = directStore.approveSection(root, { id: p.id, sectionId: sid, step: 'extras' }).sections[0];
    assert.ok(s.approved, 'Con los tres pasos queda lista');
    s = directStore.updateSection(root, { id: p.id, sectionId: sid, patch: { layouts: [{ start: 0, end: 3, layout: 'S1', imageId: null }] } }).sections[0];
    assert.ok(s.steps.limpiar && !s.steps.imagenes && s.steps.extras && !s.approved, 'Cambiar imágenes quita solo su ✅');
    s = directStore.updateSection(root, { id: p.id, sectionId: sid, patch: { layouts: s.layouts } }).sections[0];
    assert.ok(s.steps.limpiar, 'Guardar lo mismo no quita nada');
    s = directStore.approveSection(root, { id: p.id, sectionId: sid, approved: false, step: 'limpiar' }).sections[0];
    assert.ok(!s.steps.limpiar && s.steps.extras);
    // Proyecto viejo: «approved» sin pasos = Limpiar aprobado.
    const old = directStore.read(root, p.id); old.sections[0].approved = { at: 'x' }; delete old.sections[0].steps;
    directStore.write(root, old);
    s = directStore.read(root, p.id).sections[0];
    assert.deepEqual(s.steps.limpiar, { at: 'x' });
    assert.ok(!s.steps.imagenes && !s.approved, 'Imágenes y Extras quedan por revisar');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// ── Efectos nuevos del motor (si hay Python con OpenCV) ─────────────────────
const ENGINE_PY = process.env.RECORDS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const HAS_ENGINE = require('node:child_process').spawnSync(ENGINE_PY, ['-c', 'import cv2, numpy'], { encoding: 'utf8' }).status === 0;
const WORKER = path.join(__dirname, '..', 'animation', 'worker.py');

test('los efectos del motor (llamativos, divertidos, estilos, animados) y los lápices de colores crean su clip (y cambian con el tiempo)', { skip: !HAS_ENGINE && 'Sin Python + OpenCV', timeout: 600000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-'));
  try {
    const photo = path.join(dir, 'foto.png');
    await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2f8a3c' } })
      .composite([{ input: Buffer.from('<svg width="640" height="480"><rect width="640" height="200" fill="#6fa8e0"/><circle cx="320" cy="150" r="60" fill="#d9a27a"/><rect x="250" y="210" width="140" height="230" fill="#d22"/></svg>') }]).png().toFile(photo);
    const styles = ['pegatina', 'foco', 'marcador', 'periodico', 'polaroid', 'cromo', 'var', 'sale', 'duotono', 'pelicula', 'tinta', 'mosaico', 'colores',
      'cabezon', 'habla', 'anime', 'misterio', 'comic', 'popart', 'acuarela', 'boceto', 'confeti', 'fuego', 'rayos'];
    for (const style of styles) {
      const out = path.join(dir, style + '.mp4');
      await media.command(ENGINE_PY, [WORKER, photo, out, style, '2', media.toolPath('ffmpeg'), JSON.stringify({ focus: [0.5, 0.4], duo1: '#112244', duo2: '#ffcc00', emotion: 'feliz', voice: '0369963036999630' })]);
      const info = await media.probe(out);
      assert.ok(info.duration >= 1.8, style + ' dura ' + info.duration);
      // El primer y el último fotograma son distintos: hay animación.
      const grab = async at => (await sharp(await frameAt(out, at, dir)).resize(32, 24).raw().toBuffer());
      const a = await grab(0.05), b = await grab(info.duration - 0.1);
      const diff = a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
      assert.ok(diff > (style === 'habla' ? 1.2 : 4), style + ' cambia (' + diff.toFixed(1) + ')');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

async function frameAt(file, at, dir) {
  const out = path.join(dir, 'f-' + path.basename(file) + '-' + at.toFixed(2) + '.png');
  await ffmpeg(['-ss', at.toFixed(3), '-i', file, '-frames:v', '1', out]);
  return out;
}

test('sonidos de los efectos: existen, no salen en el catálogo y se mezclan salvo «sin sonido»', { timeout: 600000 }, async () => {
  const audioLib = require('../backend/direct-audio.cjs');
  for (const name of Object.values(audioLib.EFFECT_SOUNDS)) assert.ok(audioLib.SOUNDS[name], 'Sonido ' + name);
  assert.ok(!audioLib.catalog().sounds.some(s => s.id.startsWith('fx-')), 'Los sonidos de efectos no se ofrecen como transición');
  const root = tempRoot();
  try {
    // Toma con voz solo en el primer segundo: así se oye el efecto sin que la voz lo baje.
    const take = path.join(root, 'toma.webm');
    await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=220:d=8', '-af', "volume='if(lt(t,0.4),1,0)':eval=frame", '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', take]);
    const p = directStore.createProject(root, { title: 'Sonidos' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nTexto.' });
    const sec = project.sections[0];
    const draft = await addTake(root, p.id, sec.id, take);
    await directStore.commitTake(root, { id: p.id, takeId: draft.id });
    const { image } = await directStore.saveImage(root, p.id, await sharp({ create: { width: 800, height: 450, channels: 3, background: '#335577' } }).png().toBuffer(), { name: 'F' });
    directStore.saveSettings(root, { id: p.id, settings: { transitions: { enabled: false }, cta: { enabled: false, endscreen: false }, music: { enabled: false } } });
    directStore.updateSection(root, { id: p.id, sectionId: sec.id, patch: { layouts: [
      { start: 0.5, end: 3.5, layout: 'H2', imageId: image.id, effect: 'marcador' },
      { start: 4.5, end: 7.5, layout: 'H2', imageId: image.id, effect: 'marcador', mute: true }] } });
    assert.equal(directStore.read(root, p.id).sections[0].layouts.find(l => l.mute)?.mute, true);
    await render.exportProject(root, p.id, { preview: true, send: () => {} });
    const output = directStore.resolveFile(root, p.id, directStore.read(root, p.id).preview.file);
    const band = async (from) => {
      const r = await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-ss', String(from), '-t', '1.5', '-i', output, '-af', 'bandpass=f=1800:width_type=o:w=1,volumedetect', '-f', 'null', '-']);
      return Number(/mean_volume: (-?[\d.]+)/.exec(r.stderr || '')?.[1] ?? -99);
    };
    const withSound = await band(0.8), muted = await band(4.8);
    assert.ok(withSound > muted + 8, 'El plumón suena en la primera foto y no en la silenciada (' + withSound + ' / ' + muted + ' dB)');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
