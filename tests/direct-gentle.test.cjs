'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const directStore = require('../backend/direct-store.cjs');
const render = require('../backend/direct-render.cjs');
const compose = require('../backend/direct-compose.cjs');
const media = require('../backend/media.cjs');

const ff = (...a) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...a]);

test('los efectos de zoom se cambian por suaves, alternados', () => {
  const list = [0, 1, 2, 3].map(i => ({ start: i * 5, end: i * 5 + 5, layout: 'H2', imageId: 'x' + i, effect: ['in', 'out', 'pan', 'pan-r'][i], source: i === 2 ? 'manual' : 'auto' }));
  list.push({ start: 20, end: 25, layout: 'H2', imageId: 'y', effect: 'polaroid', source: 'auto' });
  const r = compose.gentleEffects(list);
  assert.ok(r.changed);
  assert.ok(r.layouts.slice(0, 4).every(l => compose.GENTLE.includes(l.effect)), 'Ningún acercar/alejar/paneo');
  for (let i = 1; i < 4; i++) assert.notEqual(r.layouts[i].effect, r.layouts[i - 1].effect);
  assert.equal(r.layouts[4].effect, 'polaroid', 'Los demás efectos no se tocan');
});

test('Aparecer, Deslizar y Brillo: la foto entra y luego se ve entera (sin agrandar)', { timeout: 600000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gentle-test-'));
  try {
    const take = path.join(root, 'toma.webm');
    await ff('-f', 'lavfi', '-i', 'testsrc2=s=720x720:r=30:d=15', '-f', 'lavfi', '-i', 'sine=f=330:d=15', '-c:v', 'libvpx', '-b:v', '700k', '-c:a', 'libopus', take);
    // Foto roja con marco azul: si el efecto agrandara la foto, el marco se saldría del cuadro.
    const photo = path.join(root, 'foto.png');
    await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#2040e0' } })
      .composite([{ input: { create: { width: 1440, height: 740, channels: 3, background: '#d02020' } }, left: 80, top: 80 }]).png().toFile(photo);
    const p = directStore.createProject(root, { title: 'Suaves' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nUruguay fue campeón. Años después Brasil dominó el torneo.' });
    for (const s of project.sections) {
      const draft = directStore.beginTake(root, { id: p.id, sectionId: s.id });
      const data = fs.readFileSync(take);
      for (let i = 0, n = 0; i < data.length; i += 200000, n++) directStore.appendTake(root, { id: p.id, takeId: draft.id, sequence: n, data: data.subarray(i, i + 200000).toString('base64') });
      await directStore.commitTake(root, { id: p.id, takeId: draft.id });
    }
    const img = (await directStore.saveImage(root, p.id, photo, { name: 'foto.png' })).image;
    directStore.saveSettings(root, { id: p.id, settings: { transitions: { enabled: false, duration: 2 }, cta: { enabled: false, endscreen: false }, subtitles: { enabled: false } } });
    const section = directStore.read(root, p.id).sections.find(s => !s.intro) || directStore.read(root, p.id).sections[0];
    const fx = ['aparecer', 'deslizar', 'brillo'];
    directStore.updateSection(root, { id: p.id, sectionId: section.id, patch: { imageIds: [img.id], layouts: fx.map((effect, i) => ({ start: i * 5, end: i * 5 + 5, layout: 'H2', imageId: img.id, source: 'manual', effect })) } });
    assert.deepEqual(directStore.read(root, p.id).sections.find(s => s.id === section.id).layouts.map(l => l.effect), fx);
    const yt = await render.exportProject(root, p.id, { quality: 'final', send: () => {} });
    const file = directStore.resolveFile(root, p.id, yt.file);
    const start = yt.pieces.find(x => x.kind === 'section' && x.sectionId === section.id).start;
    const pixel = async (t, x, y) => {
      const png = path.join(root, 'f.png');
      await ff('-ss', t.toFixed(3), '-i', file, '-frames:v', '1', png);
      const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      const i = (Math.round(y * info.height) * info.width + Math.round(x * info.width)) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const red = c => c[0] > 150 && c[1] < 90 && c[2] < 90, blue = c => c[2] > 150 && c[0] < 100;
    for (let i = 0; i < 3; i++) {
      const t0 = start + i * 5;
      // Recién empieza: la foto todavía no está entera (se funde o entra).
      const early = await pixel(t0 + 0.04, 0.5, 0.5);
      assert.ok(!red(early), fx[i] + ': al empezar la foto aún entra (' + early + ')');
      // Después: centro rojo y marco azul en los bordes (la foto entera, sin agrandar).
      await new Promise(r => setTimeout(r, 10));
      for (const t of [t0 + 2, t0 + 4.5]) {
        assert.ok(red(await pixel(t, 0.5, 0.5)), fx[i] + ' centro');
        assert.ok(blue(await pixel(t, 0.02, 0.5)) && blue(await pixel(t, 0.98, 0.5)) && blue(await pixel(t, 0.5, 0.025)) && blue(await pixel(t, 0.5, 0.975)), fx[i] + ': el marco se ve completo a los ' + (t - t0).toFixed(1) + ' s');
      }
    }
    // Brillo: a mitad de su barrido hay una franja más clara sobre la foto.
    const lit = [];
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) lit.push((await pixel(start + 10 + 0.9, x, 0.5))[1]);
    assert.ok(Math.max(...lit) > 110, 'La luz cruza la foto: ' + lit);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
