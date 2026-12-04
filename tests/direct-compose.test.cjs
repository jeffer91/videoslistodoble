'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const compose = require('../backend/direct-compose.cjs');
const L = require('../renderer/direct-layout.js');

/** Foto de prueba: fondo liso con un bloque de «texto» (rayas) en la zona indicada (0–1). */
async function photo(file, w, h, zone) {
  const r = { x: Math.round(zone.x * w), y: Math.round(zone.y * h), w: Math.round(zone.w * w), h: Math.round(zone.h * h) };
  let stripes = '';
  for (let y = r.y; y < r.y + r.h; y += 18) stripes += '<rect x="' + r.x + '" y="' + y + '" width="' + r.w + '" height="9" fill="#ffffff"/>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#1d5c2e"/>' + stripes + '</svg>';
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toFile(file);
  return file;
}

test('el mapa encuentra el texto y el presentador no se pone encima', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-'));
  try {
    // Texto abajo a la derecha (como un marcador o un titular).
    const file = await photo(path.join(dir, 'a.jpg'), 1600, 900, { x: 0.72, y: 0.7, w: 0.26, h: 0.26 });
    const focus = await compose.focusMap(file);
    assert.equal(focus.length, compose.GRID * compose.GRID);
    const map = compose.parseFocus(focus);
    const at = (x, y) => map[Math.floor(y * compose.GRID) * compose.GRID + Math.floor(x * compose.GRID)];
    assert.ok(at(0.85, 0.83) > 0.3, 'Hay detalle donde está el texto');
    assert.equal(at(0.2, 0.2), 0, 'El fondo liso no cuenta');
    const image = { id: 'a', width: 1600, height: 900, focus };
    // Con «Completa + yo pequeño», la esquina del texto (abajo a la derecha) queda descartada.
    const covered = c => compose.covered(L.boxes({ layout: 'H1', corner: c }, true, 16 / 9), map, L.cropOf(null)).frac;
    assert.ok(covered('br') > 0.3 && covered('tl') === 0, 'Abajo a la derecha tapa el texto; arriba a la izquierda no');
    const pick = compose.choose(image, {});
    const box = L.boxes(pick, true, 16 / 9);
    assert.ok(compose.covered(box, map, L.cropOf(null)).frac < 0.02, 'La elegida no tapa el texto: ' + JSON.stringify(pick));
    assert.ok(!['B', 'C', 'D'].includes(pick.layout), 'Nunca las composiciones que recortan la foto');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fotos seguidas de la misma forma cambian de composición y lo manual no se toca', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-'));
  try {
    const zones = [{ x: 0.05, y: 0.05, w: 0.3, h: 0.25 }, { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, { x: 0.7, y: 0.7, w: 0.25, h: 0.25 }];
    const images = [];
    for (let i = 0; i < 8; i++) {
      const file = await photo(path.join(dir, i + '.jpg'), 1600, 900, zones[i % 3]);
      images.push({ id: 'h' + i, width: 1600, height: 900, focus: await compose.focusMap(file) });
    }
    images.push({ id: 'sq', width: 1000, height: 1000, focus: await compose.focusMap(await photo(path.join(dir, 'sq.jpg'), 1000, 1000, zones[1])) });
    images.push({ id: 'vt', width: 900, height: 1600, focus: await compose.focusMap(await photo(path.join(dir, 'vt.jpg'), 900, 1600, zones[0])) });
    const blocks = images.map((im, i) => ({ start: i * 5, end: i * 5 + 5, layout: ['B', 'C', 'D'][i % 3], imageId: im.id, source: 'auto' }));
    blocks[3] = { ...blocks[3], layout: 'S1', side: 'right', source: 'manual' };
    const { layouts, changed } = compose.composeList(images, blocks);
    assert.ok(changed);
    for (let i = 1; i < layouts.length; i++) assert.notEqual(layouts[i].layout, layouts[i - 1].layout, 'Bloque ' + i + ' distinto del anterior: ' + layouts.map(l => l.layout).join(','));
    assert.ok(new Set(layouts.map(l => l.layout)).size >= 4, 'Variedad: ' + layouts.map(l => l.layout).join(','));
    assert.deepEqual([layouts[3].layout, layouts[3].side, layouts[3].source], ['S1', 'right', 'manual'], 'Lo elegido a mano se respeta');
    assert.ok(layouts.filter(l => l.source === 'auto').every(l => l.composed === true && !['B', 'C', 'D'].includes(l.layout)));
    // Ninguna tapa lo importante de su foto.
    for (const l of layouts.filter(x => x.source === 'auto')) {
      const im = images.find(x => x.id === l.imageId);
      const frac = compose.covered(L.boxes(l, true, im.width / im.height), compose.parseFocus(im.focus), L.cropOf(null)).frac;
      assert.ok(frac < 0.05, l.imageId + ' ' + l.layout + '/' + l.corner + ' tapa ' + frac.toFixed(2));
    }
    // La forma cuenta: la foto vertical va en una composición donde se ve grande.
    const v = layouts.find(l => l.imageId === 'vt'), vb = L.boxes(v, true, 9 / 16);
    assert.ok(vb.image.h >= 880, 'La vertical se ve alta: ' + v.layout);
    // Lo ya compuesto no cambia al guardar otra vez (cambiar un bloque no mueve los demás).
    const again = compose.composeList(images, layouts.map((l, i) => i === 5 ? { ...l, layout: 'H2', source: 'manual' } : l));
    assert.deepEqual(again.layouts.filter((l, i) => i !== 5).map(l => l.layout + l.side + l.corner), layouts.filter((l, i) => i !== 5).map(l => l.layout + l.side + l.corner));
    // Sin mapa todavía: composición aproximada que se rehace cuando el mapa existe.
    const raw = compose.composeList([{ id: 'x', width: 1600, height: 900 }], [{ start: 0, end: 5, layout: 'B', imageId: 'x', source: 'auto' }]);
    assert.equal(raw.layouts[0].composed, 'aprox');
    const redo = compose.composeList([{ id: 'x', width: 1600, height: 900, focus: images[0].focus }], raw.layouts);
    assert.ok(redo.changed && redo.layouts[0].composed === true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('en el proyecto: fotos nuevas con mapa, bloques automáticos compuestos y fotos antiguas analizadas', async () => {
  const directStore = require('../backend/direct-store.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-root-'));
  try {
    const p = directStore.createProject(root, { title: 'Composición' });
    let project = directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · PRUEBA\n\nUruguay fue campeón y Brasil dominó.' });
    const s = project.sections.find(x => !x.intro) || project.sections[0];
    // Toma ficticia: solo hace falta su duración para guardar bloques.
    const file = path.join(root, 'Directos', p.id, 'proyecto.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.sections.find(x => x.id === s.id).take = { id: 'toma1', duration: 30, file: 'Tomas/x.webm' };
    fs.writeFileSync(file, JSON.stringify(json));
    const a = (await directStore.saveImage(root, p.id, await photo(path.join(root, 'a.jpg'), 1600, 900, { x: 0.7, y: 0.65, w: 0.28, h: 0.3 }), { name: 'a.jpg' })).image;
    const b = (await directStore.saveImage(root, p.id, await photo(path.join(root, 'b.jpg'), 1600, 900, { x: 0.05, y: 0.05, w: 0.3, h: 0.3 }), { name: 'b.jpg' })).image;
    assert.ok(a.focus && b.focus, 'Cada foto nueva guarda su mapa');
    project = directStore.updateSection(root, { id: p.id, sectionId: s.id, patch: { layouts: [
      { start: 0, end: 5, layout: 'C', imageId: a.id, source: 'auto' }, { start: 5, end: 10, layout: 'C', imageId: b.id, source: 'auto' },
      { start: 10, end: 15, layout: 'D', imageId: a.id, source: 'manual' }] } });
    const lay = project.sections.find(x => x.id === s.id).layouts;
    assert.ok(lay[0].composed === true && lay[1].composed === true && lay[0].layout !== lay[1].layout, lay.map(l => l.layout).join(','));
    assert.ok(!['B', 'C', 'D'].includes(lay[2].layout) && lay[2].source === 'manual', 'La antigua «Solo imagen» recortaba: pasa a una que la muestra entera, sigue siendo tuya');
    // Foto «antigua» sin mapa: al abrir se analiza y se recompone.
    const j2 = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete j2.images.find(i => i.id === b.id).focus;
    j2.sections.find(x => x.id === s.id).layouts[1] = { ...j2.sections.find(x => x.id === s.id).layouts[1], layout: 'C', composed: undefined };
    fs.writeFileSync(file, JSON.stringify(j2));
    assert.ok(directStore.needsFocus(directStore.read(root, p.id)));
    const r = await directStore.refreshFocus(root, p.id);
    assert.equal(r.analyzed, 1);
    assert.ok(!directStore.needsFocus(r.project));
    assert.notEqual(r.project.sections.find(x => x.id === s.id).layouts[1].layout, 'C');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
