'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const compose = require('../backend/direct-compose.cjs');

test('motor de animación: en videos largos ningún efecto agranda ni recorta la foto (los Shorts no cambian)', { timeout: 600000 }, t => {
  const probe = spawnSync('python3', ['-c', 'import cv2, numpy'], { encoding: 'utf8' });
  if (probe.status !== 0) return t.skip('Sin Python con OpenCV en este equipo');
  const r = spawnSync('python3', [path.join(__dirname, 'animation_whole_check.py')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /^OK/);
});

test('las composiciones antiguas que recortaban (también a mano) y «profundidad» se cambian', () => {
  const images = [{ id: 'a', width: 1600, height: 900 }, { id: 'b', width: 900, height: 1600 }];
  const { layouts } = compose.composeList(images, [
    { start: 0, end: 5, layout: 'D', imageId: 'a', source: 'manual' },
    { start: 5, end: 10, layout: 'B', imageId: 'b', source: 'auto', composed: true },
    { start: 10, end: 15, layout: 'H1', imageId: 'a', source: 'manual' }]);
  assert.ok(layouts.every(l => !compose.CUTTING.includes(l.layout)), layouts.map(l => l.layout).join(','));
  assert.equal(layouts[0].source, 'manual', 'Sigue contando como elegida a mano');
  assert.equal(layouts[2].layout, 'H1');
  const fx = compose.gentleEffects([{ start: 0, end: 5, layout: 'H2', imageId: 'a', effect: 'profundidad' }]);
  assert.ok(compose.GENTLE.includes(fx.layouts[0].effect));
});
