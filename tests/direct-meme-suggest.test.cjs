'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sug = require('../backend/direct-meme-suggest.cjs');
const store = require('../backend/direct-store.cjs');

/** Parte grabada con transcripción: cada frase dura lo que sus palabras (0,4 s por palabra). */
function part(id, sentences, extra = {}) {
  const words = [];
  let t = 0;
  for (const s of sentences) {
    for (const w of s.split(' ')) { words.push({ start: t, end: t + 0.35, text: w }); t += 0.4; }
    t += 0.5;
  }
  return { id, number: 1, title: id, text: sentences.join(' '), take: { id: 't-' + id, duration: t + 1 }, transcript: { takeId: 't-' + id, words },
    cuts: [], reactions: [], layouts: [], imageIds: [], audio: { mood: 'auto' }, ...extra };
}
const filler = n => Array.from({ length: n }, (_, i) => 'Aquel partido siguió con el balón en el centro del campo durante un buen rato ' + i + '.');
const lib = [
  { id: 'a'.repeat(16), kind: 'meme', name: 'sorpresa · wow · 2 s', emotions: ['sorpresa'], duration: 2 },
  { id: 'b'.repeat(16), kind: 'meme', name: 'fracaso · sad trombone · 3 s', emotions: ['fracaso', 'tristeza'], duration: 3 },
  { id: 'c'.repeat(16), kind: 'meme', name: 'celebracion · siuu · 2 s', emotions: ['celebracion'], duration: 2.5, chroma: true },
  { id: 'd'.repeat(16), kind: 'meme', name: 'sin clasificar', emotions: [], duration: 2 }
];

test('la emoción de una frase de narración', () => {
  assert.equal(sug.sentenceEmotion('Nadie lo esperaba: fue increíble.').key, 'sorpresa');
  assert.equal(sug.sentenceEmotion('Perdieron la final y fueron eliminados.').key, 'fracaso');
  assert.equal(sug.sentenceEmotion('¡Golazo y campeones!').key, 'celebracion');
  assert.equal(sug.sentenceEmotion('El equipo salió al campo a las ocho.').key, null);
});

test('propone pocos memes, al final de la frase, con la emoción correcta y sin repetir', () => {
  const s1 = part('s1', [...filler(6), 'Y entonces, nadie lo esperaba, fue increíble.', ...filler(8), 'Perdieron la final y fueron eliminados en casa.', ...filler(6)]);
  const s2 = part('s2', [...filler(5), '¡Golazo, campeones de todo!', ...filler(5)]);
  const project = { sections: [s1, s2], memes: [] };
  const plan = sug.suggest(project, lib);
  const all = Object.values(plan).flat().filter(r => r.source === 'sugerido');
  assert.ok(all.length >= 2, JSON.stringify(plan));
  assert.ok(all.every(r => r.enabled === false && r.kind === 'meme' && r.clipId), 'Sugerencias desactivadas hasta aceptarlas');
  assert.ok(plan.s1.filter(r => r.source === 'sugerido').length <= 1, 'Máximo 1 por parte');
  assert.equal(new Set(all.map(r => r.clipId)).size, all.length, 'Sin repetir memes');
  assert.ok(!all.some(r => r.clipId === 'd'.repeat(16)), 'Los memes sin emoción no se proponen');
  const s2sug = plan.s2.find(r => r.source === 'sugerido');
  assert.equal(s2sug.clipId, 'c'.repeat(16), 'Celebración con el meme de celebración');
  assert.match(s2sug.trigger, /^celebracion/);
  const words = s2.transcript.words, endOfSentence = words.find(w => /todo!/.test(w.text)).end;
  assert.ok(s2sug.start >= endOfSentence && s2sug.start < endOfSentence + 0.5, 'Justo al terminar la frase');
});

test('respeta lo descartado, lo manual, las partes emotivas y la intro', () => {
  const s1 = part('s1', [...filler(6), 'Y entonces, nadie lo esperaba, fue increíble.', ...filler(6)]);
  s1.reactions = [{ id: 'x1', kind: 'meme', clipId: 'a'.repeat(16), start: 1, length: 2, source: 'descartado', enabled: false }];
  const sad = part('s2', [...filler(6), 'Perdieron la final y fueron eliminados.', ...filler(6)], { audio: { mood: 'emotiva' } });
  const intro = part('s0', ['Nadie lo esperaba, fue increíble.'], { intro: true });
  const plan = sug.suggest({ sections: [intro, s1, sad], memes: [] }, lib);
  assert.ok(!plan.s1.some(r => r.source === 'sugerido' && r.clipId === 'a'.repeat(16)), 'Un meme descartado no vuelve');
  assert.ok(plan.s1.some(r => r.source === 'descartado'), 'El descarte se recuerda');
  assert.ok(!plan.s2.some(r => r.source === 'sugerido'), 'Partes emotivas sin memes');
  assert.ok(!plan.s0.some(r => r.source === 'sugerido'), 'La intro sin memes');
});

test('una sugerencia se guarda sin meme del proyecto y no se activa sola', () => {
  const list = store.normalizeReactions([
    { kind: 'meme', clipId: 'a'.repeat(16), start: 3, length: 2, source: 'sugerido', enabled: true },
    { kind: 'meme', clipId: 'b'.repeat(16), start: 5, length: 2, source: 'descartado' },
    { kind: 'meme', clipId: 'c'.repeat(16), start: 7, length: 2, source: 'manual' }
  ], 60, { memes: [] });
  assert.equal(list.length, 2, 'Un meme manual sin archivo del proyecto no se guarda');
  assert.ok(list.every(r => r.enabled === false));
  assert.deepEqual(list.map(r => r.source), ['sugerido', 'descartado']);
});

test('un meme recibe hasta tres ubicaciones reales, sin activar varias copias',()=>{
 const parts=[0,1,2].map(i=>part('s'+i,[...filler(6),'Nadie lo esperaba, fue increíble.',...filler(6)]));
 const plan=sug.suggest({sections:parts,memes:[]},[lib[0]]);
 const pending=Object.values(plan).flat().filter(r=>r.source==='sugerido');
 assert.equal(pending.length,1);assert.equal(pending[0].enabled,false);
 assert.equal(pending[0].alternatives.length,3);
 assert.equal(new Set(pending[0].alternatives.map(x=>x.sectionId)).size,3);
 assert.ok(pending[0].alternatives.every(x=>['full','split'].includes(x.layout)&&x.quote));
 assert.equal(Object.values(sug.suggest({sections:parts,memes:[]},[{...lib[0],disabled:true}])).flat().length,0);
});
