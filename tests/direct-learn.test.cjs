'use strict';
/** Corte inteligente que aprende en el PC: candidatos, decisión, aprendizaje y panel «Lo que aprendí». */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const learner = require('../backend/direct-learn.cjs');

const PS = 100;
/**
 * Toma sintética (niveles en dB cada 10 ms). `plan` es una lista de
 * [tipo, segundos]: 'voz' (habla con sílabas), 'sil' (silencio), 'resp'
 * (respiración suave), 'clic' (golpe seco), 'eee' (muletilla plana), 'frase:N' (frase con forma N).
 */
function take(plan, seed = 1) {
  let x = seed;
  const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
  const out = [], marks = [];
  let phase = 0;
  for (const [kind, sec] of plan) {
    const n = Math.round(sec * PS), start = out.length / PS;
    for (let i = 0; i < n; i++) {
      const t = i / PS;
      let v;
      if (kind === 'sil') v = -62 + rnd() * 3;
      else if (kind === 'resp') v = -46 + 4 * Math.sin(Math.PI * i / n) + rnd() * 2;
      else if (kind === 'clic') v = -24 + rnd() * 2;
      else if (kind === 'eee') v = -27 + rnd() * 1.2;
      else if (kind.startsWith('frase')) { const f = Number(kind.split(':')[1] || 1); v = -22 + 9 * Math.sin(t * 7.3 * f + f) * Math.sin(t * 2.1 + f * 0.7) + rnd() * 1.5; }
      else { phase += 0.05 + rnd() * 0.16; v = -21 - 8 * Math.abs(Math.sin(phase)) + rnd() * 2; } // sílabas de ritmo irregular
      out.push(v);
    }
    marks.push({ kind, start, end: out.length / PS });
  }
  return { levels: out, duration: out.length / PS, marks };
}
const near = (cuts, kind, t, tol = 0.4) => cuts.find(c => c.kind === kind && c.start - tol <= t && c.end + tol >= t);

test('detecta inicio, pausas, respiraciones, clics, muletillas y frases repetidas', () => {
  const { levels, duration, marks } = take([
    ['sil', 0.5], ['clic', 0.06], ['sil', 0.4], ['resp', 0.35], ['sil', 0.5], ['voz', 2.5], ['sil', 1.2], ['voz', 2],
    ['sil', 0.5], ['resp', 0.4], ['sil', 0.5], ['voz', 2], ['sil', 0.4], ['eee', 0.7], ['sil', 0.4],
    ['frase:2', 1.6], ['sil', 0.8], ['frase:2', 1.6], ['sil', 0.3], ['voz', 2], ['sil', 0.4], ['clic', 0.07], ['sil', 0.4], ['voz', 1.5], ['sil', 1.5]]);
  const cuts = learner.detect(levels, PS, duration, { mode: 'normal' });
  const at = k => marks.filter(m => m.kind === k);
  const first = at('voz')[0];
  const ini = cuts.find(c => c.kind === 'inicio');
  assert.ok(ini && ini.start === 0 && ini.end < first.start && ini.end > first.start - 0.4, 'Inicio: clic y respiración antes de hablar fuera (' + JSON.stringify(ini) + ')');
  assert.ok(ini.enabled, 'El inicio se corta solo');
  assert.ok(cuts.find(c => c.kind === 'final' && c.end === duration), 'Final sin voz');
  const pause = near(cuts, 'pausa', marks[6].start + 0.6);
  assert.ok(pause?.enabled, 'Pausa de 1,2 s cortada');
  assert.ok(pause.start >= marks[6].start + 0.1 && pause.end <= marks[6].end - 0.1, 'Con margen a los dos lados (no corta la voz)');
  assert.ok(near(cuts, 'respiracion', at('resp')[1].start + 0.2), 'Respiración en medio');
  assert.ok(near(cuts, 'muletilla', at('eee')[0].start + 0.3), 'Muletilla «eee»');
  assert.ok(near(cuts, 'click', at('clic')[1].start + 0.03, 0.1), 'Clic en medio');
  const rep = cuts.find(c => c.kind === 'repeticion' && Math.abs(c.start - at('frase:2')[0].start) < 0.2);
  const phrases = at('frase:2');
  assert.ok(rep && Math.abs(rep.start - phrases[0].start) < 0.2 && rep.end <= phrases[1].start, 'La primera de dos frases iguales se marca (' + JSON.stringify(rep) + ')');
  // Nunca se corta voz de verdad.
  for (const v of at('voz')) for (const c of cuts.filter(c => c.enabled)) assert.ok(Math.min(c.end, v.end) - Math.max(c.start, v.start) < 0.05, c.kind + ' no pisa la voz');
  // Las dudosas (muletilla, repetición sin ejemplos) quedan como sugerencia sin cortar.
  assert.ok(cuts.filter(c => c.suggested).every(c => c.enabled === false));
  assert.ok(cuts.every(c => c.f && typeof c.p === 'number'));
});

/** Simula una parte: detecta con el perfil, el usuario corrige con `fix(cuts)` y la app aprende. */
function part(profile, plan, fix, seed) {
  const t = take(plan, seed);
  const proposal = learner.detect(t.levels, PS, t.duration, { mode: 'normal', profile }).map((c, i) => ({ ...c, id: 'c' + seed + '-' + i }));
  const final = fix(proposal.map(c => ({ ...c })), t);
  return learner.learn(profile, { cuts: proposal, pad: { before: 0.16, after: 0.24, start: 0.16, end: 0.24 } }, final, { levels: t.levels, perSecond: PS, duration: t.duration });
}
const PLAN = [['sil', 0.6], ['voz', 2], ['sil', 0.5], ['resp', 0.4], ['sil', 0.5], ['voz', 2], ['sil', 0.55], ['voz', 2.2], ['sil', 1.1], ['voz', 2], ['sil', 0.8]];

test('aprende: respiraciones que borras dejan de cortarse y pausas cortas que añades se empiezan a cortar', () => {
  let profile = learner.emptyProfile('Mic USB');
  const before = learner.detect(take(PLAN, 99).levels, PS, take(PLAN, 99).duration, { profile });
  assert.ok(before.find(c => c.kind === 'respiracion' && c.enabled), 'Al principio corta la respiración');
  const short = before.find(c => c.kind === 'pausa' && c.f.dur < 0.6);
  assert.ok(!short || !short.enabled, 'Y no corta la pausa de 0,55 s');
  for (let k = 0; k < 4; k++) {
    ({ profile } = part(profile, PLAN, (cuts, t) => {
      // El usuario borra las respiraciones y corta a mano la pausa de 0,55 s.
      const out = cuts.map(c => c.kind === 'respiracion' ? { ...c, enabled: false, deleted: true } : c);
      const gap = t.marks[6];
      if (!out.some(c => c.enabled !== false && c.start < gap.end && c.end > gap.start)) out.push({ id: 'm' + k, start: gap.start + 0.1, end: gap.end - 0.1, auto: false, enabled: true });
      return out;
    }, k + 2));
  }
  const after = learner.detect(take(PLAN, 77).levels, PS, take(PLAN, 77).duration, { profile });
  assert.ok(!after.find(c => c.kind === 'respiracion' && c.enabled), 'Ya no corta respiraciones');
  const t77 = take(PLAN, 77);
  assert.ok(after.find(c => c.kind === 'pausa' && c.enabled && c.start < t77.marks[6].end && c.end > t77.marks[6].start), 'Ahora sí corta la pausa corta');
  const info = learner.explain(profile);
  assert.equal(info.parts, 4);
  assert.ok(info.rules.some(r => /Respiraciones: (los dejo|te los sugiero)/.test(r)), info.rules.join(' | '));
  assert.ok(/desde 0,[45]\d s/.test(info.rules[0]), 'Pausa mínima aprendida: ' + info.rules[0]);
  assert.ok(info.accuracy > 0 && info.accuracy < 100);
});

test('aprende el margen: bordes movidos al inicio de la toma y en las pausas', () => {
  let profile = learner.emptyProfile();
  for (let k = 0; k < 3; k++) {
    ({ profile } = part(profile, PLAN, cuts => cuts.map(c =>
      c.kind === 'inicio' ? { ...c, end: c.end - 0.15, moved: true } // quiere más aire antes de la primera palabra
        : c.kind === 'pausa' && c.enabled ? { ...c, start: c.start + 0.1, moved: true } : c), k + 10));
  }
  assert.ok(profile.pad.start > 0.25, 'Más margen al inicio (' + profile.pad.start + ')');
  assert.ok(profile.pad.after > 0.28, 'Más margen después de la voz (' + profile.pad.after + ')');
  const t = take(PLAN, 5);
  const plain = learner.detect(t.levels, PS, t.duration).find(c => c.kind === 'inicio');
  const learned = learner.detect(t.levels, PS, t.duration, { profile }).find(c => c.kind === 'inicio');
  assert.ok(learned.end < plain.end - 0.1, 'El corte del inicio deja más aire antes de hablar');
});

test('perfil por micrófono, olvidar, apagar y arranque desde proyectos aprobados', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-'));
  try {
    assert.equal(learner.micKey('Micrófono (Blue Yeti) (046d:0a44)'), 'micrófono (blue yeti)');
    assert.equal(learner.micKey(''), 'predeterminado');
    const { profile } = part(learner.emptyProfile('Yeti'), PLAN, cuts => cuts.map(c => c.kind === 'respiracion' ? { ...c, enabled: false } : c), 3);
    learner.save(root, 'Yeti', profile);
    assert.equal(learner.profileOf(root, 'Yeti').parts, 1);
    assert.equal(learner.profileOf(root, 'Otro').parts, 0, 'Cada micrófono aprende por separado');
    let st = learner.status(root, 'Yeti', 'normal');
    assert.equal(st.parts, 1);
    assert.ok(st.rules.length >= 5);
    learner.setEnabled(root, false);
    assert.equal(learner.readAll(root).enabled, false);
    learner.setEnabled(root, true);
    learner.forget(root, 'Yeti');
    assert.equal(learner.profileOf(root, 'Yeti').parts, 0);
    // Arranque: aprende de las partes ya aprobadas de proyectos anteriores.
    fs.rmSync(learner.file(root));
    const t = take(PLAN, 21);
    const approvedCuts = learner.detect(t.levels, PS, t.duration).filter(c => c.enabled && c.kind !== 'respiracion').map((c, i) => ({ ...c, id: 'x' + i }));
    const projects = [{ id: 'p', sections: [{ approved: { at: 'x' }, take: { duration: t.duration, mic: 'Yeti' }, cuts: approvedCuts }, { approved: null, take: { duration: 3 }, cuts: [] }] }];
    const r = await learner.bootstrap(root, projects, async () => t.levels);
    assert.equal(r.parts, 1);
    assert.ok(learner.readAll(root).bootstrapped);
    const boot = learner.profileOf(root, 'Yeti');
    assert.ok(boot.examples.some(e => e.type === 'respiracion' && !e.good), 'La respiración que no quedó cortada es un ejemplo malo');
    assert.equal(boot.history.length, 0, 'El arranque no cuenta para la precisión');
    // «Empezar de cero» no vuelve a arrancar desde los proyectos.
    learner.forget(root, null);
    assert.deepEqual(learner.readAll(root).mics, {});
    assert.ok(learner.readAll(root).bootstrapped);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
