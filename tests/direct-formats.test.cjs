'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const directStore = require('../backend/direct-store.cjs');
const render = require('../backend/direct-render.cjs');
const formats = require('../backend/direct-formats.cjs');
const media = require('../backend/media.cjs');

const ff = (...a) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...a]);

test('catálogo: 11 composiciones por formato, dentro del cuadro, y rotación sin repetir', () => {
  for (const f of ['tiktok', 'facebook']) {
    const { w, h } = formats.FORMATS[f];
    const ids = Object.keys(formats.CATALOG[f]);
    assert.equal(ids.length, 11);
    for (const id of ids) {
      const spec = formats.CATALOG[f][id].build(w, h);
      for (const b of [spec.photo, spec.presenter].filter(Boolean)) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, f + ' ' + id);
    }
    const history = [];
    for (let i = 0; i < 40; i++) {
      const c = formats.choose(f, { hasPhoto: true, solo: false, family: ['horizontal', 'vertical', 'cuadrada'][i % 3] }, history, 'k' + i);
      assert.notEqual(c, history.at(-1), 'Nunca dos seguidas');
      history.push(c);
    }
    assert.ok(new Set(history).size >= 6, 'Variedad: ' + new Set(history).size);
    assert.equal(formats.choose(f, { hasPhoto: false }, [], 'x', null).match(/^[TF][12]$/) !== null, true, 'Sin foto: tú');
    assert.equal(formats.CATALOG[f][formats.choose(f, { hasPhoto: true, solo: true, family: 'vertical' }, [], 'y')].kind, 'foto', 'Solo foto en YouTube → la foto manda');
    assert.equal(formats.choose(f, { hasPhoto: true, solo: false, family: 'horizontal' }, [], 'z', f === 'tiktok' ? 'T5' : 'F4'), f === 'tiktok' ? 'T5' : 'F4', 'Lo manual se respeta');
    // Ninguna elección automática recorta más de la mitad de la foto ni quita al presentador si en YouTube salía.
    for (const [family, ratio] of [['horizontal', 16 / 9], ['vertical', 9 / 16], ['cuadrada', 1]]) {
      const hist = [];
      for (let i = 0; i < 30; i++) {
        const id = formats.choose(f, { hasPhoto: true, solo: false, family, ratio }, hist, family + i);
        const spec = formats.CATALOG[f][id].build(w, h);
        assert.ok(formats.photoFits(spec, ratio, w, h), f + ' ' + id + ': la foto ' + family + ' entera se ve pequeña o tapada');
        assert.ok(spec.presenter, f + ' ' + id + ' sin presentador');
        hist.push(id);
      }
    }
  }
});

test('TikTok y Facebook: misma edición y mismo audio que YouTube, composición cada 5 s', { timeout: 900000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'formats-test-'));
  try {
    const take = path.join(root, 'toma.webm');
    await ff('-f', 'lavfi', '-i', 'testsrc2=s=720x720:r=30:d=12', '-f', 'lavfi', '-i', 'sine=f=330:d=12', '-c:v', 'libvpx', '-b:v', '700k', '-c:a', 'libopus', take);
    const red = path.join(root, 'rojo.png'), blue = path.join(root, 'azul.png');
    await ff('-f', 'lavfi', '-i', 'color=c=0xd02020:s=1600x900', '-frames:v', '1', red);
    await ff('-f', 'lavfi', '-i', 'color=c=0x2040e0:s=900x1600', '-frames:v', '1', blue);
    const p = directStore.createProject(root, { title: 'Formatos' });
    const project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nUruguay fue campeón. Años después Brasil dominó el torneo con figuras enormes y goles.' });
    const section = project.sections.find(s => !s.intro) || project.sections[0];
    for (const s of project.sections) {
      const draft = directStore.beginTake(root, { id: p.id, sectionId: s.id });
      const data = fs.readFileSync(take);
      for (let i = 0, n = 0; i < data.length; i += 200000, n++) directStore.appendTake(root, { id: p.id, takeId: draft.id, sequence: n, data: data.subarray(i, i + 200000).toString('base64') });
      await directStore.commitTake(root, { id: p.id, takeId: draft.id });
    }
    const r1 = (await directStore.saveImage(root, p.id, red, { name: 'rojo.png' })).image;
    const b1 = (await directStore.saveImage(root, p.id, blue, { name: 'azul.png' })).image;
    directStore.saveSettings(root, { id: p.id, settings: { transitions: { duration: 2 }, cta: { enabled: false, endscreen: false } } });
    directStore.updateSection(root, { id: p.id, sectionId: section.id, patch: { imageIds: [r1.id, b1.id], layouts: [
      { start: 0, end: 6, layout: 'B', imageId: r1.id, source: 'manual', effect: 'in' },
      { start: 6, end: 12, layout: 'H2', imageId: b1.id, source: 'manual', effect: 'in' }] } });
    // Sin MP4 de YouTube no se puede.
    await assert.rejects(formats.exportFormats(root, p.id, { formats: ['tiktok'] }, media), /Primero exporta/);
    const yt = await render.exportProject(root, p.id, { quality: 'final', send: () => {} });
    const fresh = directStore.read(root, p.id);
    const plan = formats.plan(fresh, 'tiktok');
    assert.ok(plan.length >= 3, 'Bloques de 5 s: ' + plan.length);
    assert.ok(plan.every(b => b.duration <= 5.05), 'Ningún bloque pasa de 5 s');
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i].comp, plan[i - 1].comp, 'Cambia en cada bloque');
    const blueBlocks = plan.filter(b => b.imageId === b1.id);
    assert.ok(blueBlocks.length && blueBlocks.every(b => formats.CATALOG.tiktok[b.comp].kind === 'foto'), 'En YouTube era solo foto → aquí también');

    const results = await formats.exportFormats(root, p.id, { formats: ['tiktok', 'facebook'] }, media);
    const ytFile = directStore.resolveFile(root, p.id, yt.file);
    const md5 = async file => (await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a', '-c', 'copy', '-f', 'md5', '-'])).stdout.trim();
    const ytAudio = await md5(ytFile);
    for (const r of results) {
      const F = formats.FORMATS[r.format];
      const file = directStore.resolveFile(root, p.id, r.file);
      const info = await media.probe(file);
      assert.equal(info.width, F.w); assert.equal(info.height, F.h);
      assert.ok(Math.abs(info.duration - yt.duration) < 0.1, r.format + ' dura igual que YouTube');
      assert.equal(await md5(file), ytAudio, r.format + ': audio idéntico al de YouTube');
      // La foto está donde dice su composición (se comprueba el color en el centro de la caja de la foto).
      const fplan = formats.plan(directStore.read(root, p.id), r.format);
      for (const b of fplan.filter(x => x.imageId)) {
        const spec = formats.CATALOG[r.format][b.comp].build(F.w, F.h);
        const img = b.imageId === r1.id ? { ratio: 16 / 9, rgb: [208, 32, 32] } : { ratio: 9 / 16, rgb: [32, 64, 224] };
        const box = spec.photo.fit === 'contain' ? formats.fitInside(spec.photo, img.ratio) : spec.photo;
        const t = b.start + b.duration / 2;
        const png = path.join(root, 'f.png');
        await ff('-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'crop=8:8:' + Math.round(box.x + box.w / 2 - 4) + ':' + Math.round(box.y + box.h / 2 - 4) + ',scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', png);
        const [cr, cg, cb] = fs.readFileSync(png);
        const near = Math.abs(cr - img.rgb[0]) < 60 && Math.abs(cg - img.rgb[1]) < 60 && Math.abs(cb - img.rgb[2]) < 60;
        // Las composiciones con el presentador encima de la foto pueden tapar el centro: se aceptan si lo tapa una caja del presentador.
        const covered = spec.presenter && spec.order !== 'presenter' && box.x + box.w / 2 >= spec.presenter.x && box.x + box.w / 2 <= spec.presenter.x + spec.presenter.w && box.y + box.h / 2 >= spec.presenter.y && box.y + box.h / 2 <= spec.presenter.y + spec.presenter.h;
        assert.ok(near || covered, r.format + ' ' + b.comp + ' a los ' + t.toFixed(1) + ' s: color ' + [cr, cg, cb]);
      }
    }
    const latest = directStore.read(root, p.id);
    assert.ok(latest.formats.tiktok.last && latest.formats.facebook.last);
    // Cambiar a mano un bloque solo en un formato.
    const key = plan[0].key;
    const other = formats.options('tiktok', plan[0].kind).find(o => o.id !== plan[0].comp).id;
    formats.setOverride(root, p.id, 'tiktok', key, other);
    const after = directStore.read(root, p.id);
    assert.equal(formats.plan(after, 'tiktok')[0].comp, other);
    assert.equal(formats.plan(after, 'tiktok')[0].manual, true);
    assert.equal(formats.plan(after, 'facebook')[0].comp, formats.plan(fresh, 'facebook')[0].comp, 'Facebook no cambia');
    assert.match(await formats.still(root, p.id, 'tiktok', key, media), /^data:image\/jpeg;base64,/);
    // Si la edición cambia, hay que volver a exportar YouTube primero.
    directStore.updateSection(root, { id: p.id, sectionId: section.id, patch: { cuts: [{ start: 3, end: 4, enabled: true }] } });
    await assert.rejects(formats.exportFormats(root, p.id, { formats: ['facebook'] }, media), /La edición cambió/);
  } finally { if (process.env.KEEP_FORMATS) console.log('KEEP ' + root); else fs.rmSync(root, { recursive: true, force: true }); }
});
