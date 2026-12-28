'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), C = require('../backend/semi-cuts.cjs');
/** Onda de mentira: [segundos, dB]. La voz sube y baja como al hablar. */
const wave = (list, noise = -70) => list.flatMap(([s, db]) => Array.from({ length: Math.round(s * 100) }, (_, i) => db === null ? noise + (i % 7) * 0.4 : db - 9 + 9 * Math.abs(Math.sin(i / 6)))), len = db => db.length / 100;
const said = (text, t = 0, step = 0.3) => text.split(' ').map((w, i) => ({ text: w, start: t + i * step, end: t + i * step + 0.25 }));
test('solo corta silencios y nunca toca la voz', () => {
  for (const noise of [-100, -70, -48]) {
    const talk = [[2, 4], [4.3, 6], [7.5, 7.7], [8.9, 12]], db = wave([[2, null], [2, -20], [.3, null], [1.7, -22], [1.5, null], [.2, -26], [1.2, null], [3.1, -20], [2, null]], noise);
    for (let level = 0; level < C.LEVELS.length; level++) {
      const cuts = C.silences(db, 100, len(db), level); assert.equal(cuts[0].start, 0); assert.ok(cuts[0].end > 1.6 && cuts[0].end < 2, 'quita el silencio del principio'); assert.equal(cuts.at(-1).end, len(db));
      for (const c of cuts) for (const [a, b] of talk) assert.ok(c.end <= a || c.start >= b, noise + ' dB, nivel ' + level + ': ' + c.start + '-' + c.end);
      assert.ok(!cuts.some(c => c.start > 4 && c.end < 4.3) || level === 4, 'una pausa corta se respeta');
    }
    const n = [0, 1, 2, 3, 4].map(l => C.silences(db, 100, len(db), l).reduce((s, c) => s + c.end - c.start, 0)); assert.deepEqual(n, [...n].sort((a, b) => a - b), '«Cortar más» siempre corta más'); assert.ok(n[4] > n[0]);
  }
});
test('un clic suelto no cuenta como voz; una toma muda o puro ruido no se toca', () => {
  const db = wave([[1, null], [.03, -8], [1, null], [3, -20], [1, null]]); assert.ok(C.silences(db, 100, len(db))[0].end > 1.7);
  assert.deepEqual(C.silences(wave([[5, null]]), 100, 5), []); assert.deepEqual(C.silences(wave([[5, -20]]), 100, 5), []); assert.deepEqual(C.silences([], 100, 5), []);
});
test('las dudas: una sola por error, sin palabras sueltas, y no se cortan solas', () => {
  const db = Array(4000).fill(-30), find = (heard, script = '') => C.doubts(script, said(heard), db, 100);
  const one = find('hoy veremos por encima de muchos incluso de algunos por encima de muchos incluso de algunos que creían tener el mejor portero'); assert.equal(one.length, 1); assert.deepEqual([one[0].enabled, one[0].suggested], [false, true]); assert.ok(one[0].start > 0.3 && one[0].start < 0.7 && one[0].end > 2.4 && one[0].end < 2.8);
  assert.deepEqual(find('ganó con su su equipo y el el portero y y nada más pasó ese día'), []); assert.deepEqual(find('yo improviso algo que no estaba escrito en ningún lado y sigo hablando de fútbol', 'otro guion distinto'), []);
  assert.deepEqual(find('nadie lo vio venir nadie lo vio venir y ganó', 'Nadie lo vio venir. Nadie lo vio venir y ganó.'), [], 'si el guion lo repite, está bien dicho'); assert.deepEqual(C.doubts('', null, db, 100), []);
  assert.deepEqual(C.join([{ start: 0, end: 5 }], [{ start: 1, end: 2 }, { start: 6, end: 7 }]).map(x => x.start), [0, 6]);
});
