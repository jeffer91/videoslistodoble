'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const align = require('../backend/direct-align.cjs');
const auto = require('../backend/direct-auto.cjs');
const ctx = require('../backend/image-context.cjs');

/** Palabras oídas con tiempos: 0,3 s por palabra y 0,1 s entre palabras; «|» = pausa de 0,8 s. */
function heard(text, start = 0) {
  const out = [];
  let t = start;
  for (const w of text.split(' ')) {
    if (w === '|') { t += 0.8; continue; }
    out.push({ start: +t.toFixed(2), end: +(t + 0.3).toFixed(2), text: w });
    t += 0.4;
  }
  return out;
}
const SCRIPT = 'Uruguay fue campeón de la primera edición del torneo juvenil. Años después Brasil dominó la competición con figuras enormes.';

test('reconoce la relectura: el primer intento es error y se queda la última lectura', () => {
  const words = heard('Uruguay fue campeón de la pri | Uruguay fue campeón de la primera edición del torneo juvenil. | Años después Brasil dominó la competición con figuras enormes.');
  const { roles, coverage } = align.align(SCRIPT, words);
  assert.ok(coverage > 0.95);
  assert.deepEqual(roles.slice(0, 6).map(r => r.role), Array(6).fill('attempt'), 'Las 6 primeras palabras son el intento fallido');
  assert.equal(roles[6].role, 'script', 'La segunda lectura es la buena');
});

test('corta el error de lectura en el hueco entre palabras, sin tocar la lectura buena', () => {
  const words = heard('Uruguay fue campeón de la pri | Uruguay fue campeón de la primera edición del torneo juvenil. | Años después Brasil dominó la competición con figuras enormes.');
  const { cuts, stats } = align.refineCuts([], { text: SCRIPT, words, duration: 20 });
  const err = cuts.find(c => c.kind === 'repeticion');
  assert.ok(err, JSON.stringify(cuts));
  const goodStart = words[6].start;
  assert.ok(err.start <= words[0].start + 0.01 && err.end < goodStart && err.end > words[5].end, 'Del primer intento hasta justo antes de la lectura buena');
  assert.ok(err.enabled && err.p > 0.9);
  assert.match(err.reason, /Error de lectura/);
  assert.equal(stats.attempts, 1);
});

test('una palabra cortada a medias («Bra-» antes de «Brasil») también es error de lectura', () => {
  const words = heard('Uruguay fue campeón de la primera edición del torneo juvenil. | Años después Bra | Brasil dominó la competición con figuras enormes.');
  const { cuts } = align.refineCuts([], { text: SCRIPT, words, duration: 20 });
  const err = cuts.find(c => c.kind === 'repeticion');
  const bra = words.find(w => w.text === 'Bra');
  assert.ok(err && err.start <= bra.start && err.end >= bra.end, JSON.stringify(cuts));
});

test('ningún corte se come una palabra; la respiración pegada a una palabra queda como sugerencia', () => {
  const words = heard('Uruguay fue campeón de la primera edición del torneo juvenil. | Años después Brasil dominó la competición con figuras enormes.');
  const juvenil = words.find(w => /juvenil/.test(w.text)), anos = words.find(w => w.text === 'Años');
  const cuts = [
    { start: juvenil.end - 0.2, end: anos.start + 0.15, kind: 'pausa', p: 0.9, enabled: true, auto: true, f: {} },
    { start: juvenil.end + 0.05, end: juvenil.end + 0.35, kind: 'respiracion', p: 0.6, enabled: true, auto: true, f: {} },
    { start: 1.0, end: 2.0, kind: 'repeticion', p: 0.5, enabled: false, auto: true, f: {} }
  ];
  const { cuts: out, stats } = align.refineCuts(cuts, { text: SCRIPT, words, duration: 20 });
  const pause = out.find(c => c.kind === 'pausa');
  assert.ok(pause.start >= juvenil.end - 0.031 && pause.end <= anos.start + 0.031, 'La pausa se encoge al hueco entre palabras');
  const breath = out.find(c => c.kind === 'respiracion');
  assert.equal(breath.enabled, false); assert.equal(breath.suggested, true);
  assert.ok(!out.some(c => c.kind === 'repeticion'), 'La repetición por parecido de onda se sustituye por la del texto');
  assert.equal(stats.protectedCuts, 1);
  for (const c of out.filter(c => c.enabled)) for (const w of words) assert.ok(c.end <= w.start + 0.031 || c.start >= w.end - 0.031, 'Corte dentro de «' + w.text + '»');
});

test('palabras fuera del guion se quitan; sin transcripción suficiente no se toca nada', () => {
  const words = heard('Uruguay fue campeón de la primera edición del torneo juvenil. | perdón | Años después Brasil dominó la competición con figuras enormes.');
  const { cuts } = align.refineCuts([], { text: SCRIPT, words, duration: 20 });
  assert.ok(cuts.some(c => c.kind === 'muletilla' && /perdón/.test(c.reason)), JSON.stringify(cuts));
  const before = [{ start: 1, end: 2, kind: 'pausa', p: 0.9, enabled: true }];
  assert.deepEqual(align.refineCuts(before, { text: SCRIPT, words: heard('hola qué tal'), duration: 20 }).cuts, before, 'Otra cosa distinta del guion: no se alinea');
});

test('sin Whisper: volver atrás en el teleprompter delata la relectura', () => {
  const log = [[0, 0], [1, 3], [2, 6], [3, 9], [3.5, 4], [4.5, 7], [5.5, 10]];
  const [r] = align.prompterRepeats(log, { duration: 10 });
  assert.ok(r && Math.abs(r.start - 1.7) < 0.01 && Math.abs(r.end - 3.5) < 0.01, JSON.stringify(r));
  assert.deepEqual(align.prompterRepeats([[0, 0], [1, 3], [2, 6]], { duration: 5 }), [], 'Sin retroceso, nada');
});

test('el teleprompter da los tiempos de cada palabra cuando no hay transcripción', () => {
  const section = { text: 'uno dos tres cuatro cinco seis siete ocho nueve diez', take: { id: 't1', duration: 10, prompter: [[0, 0], [2, 2], [6, 6], [9, 9]] } };
  const t = auto.wordTimes(section);
  assert.equal(t[2], 2); assert.equal(t[4], 4); assert.equal(t[8], 8);
});

test('la pista para Whisper lleva los nombres y cifras del guion', () => {
  const p = align.promptOf('Harry Kane marcó 280 goles con el Tottenham. [IMAGEN: Kane] Luego fichó por el Bayern de Múnich.');
  assert.match(p, /Harry Kane/); assert.match(p, /280/); assert.match(p, /Bayern/); assert.doesNotMatch(p, /\[IMAGEN/);
});

test('las fotos entran en la palabra y duran lo que la frase', () => {
  const list = [{ at: 10, sentenceEnd: 13, importance: 5, query: 'a' }, { at: 30, sentenceEnd: 40, importance: 5, query: 'b' }];
  const exact = ctx.place(list, { duration: 60, exact: true });
  assert.equal(exact[0].start, 9.7); assert.ok(Math.abs(exact[0].end - 13.4) < 0.01, 'Hasta el final de la frase');
  assert.ok(exact[1].end - exact[1].start <= 7.01, 'Nunca más de 7 s');
  const est = ctx.place(list, { duration: 60 });
  assert.equal(est[0].start, 9.1, 'Con tiempos estimados entra un poco antes');
});
