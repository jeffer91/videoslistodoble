'use strict';
/**
 * Sugerencias para Extras: música por sección y memes/reacciones en los momentos
 * graciosos o emotivos del guion (sin transcribir: el guion se reparte sobre la voz
 * o se usa el registro del teleprompter). Solo sugiere: tú pulsas ＋ para ponerlas.
 */
const Layout = require('../renderer/direct-layout.js');
const intel = require('./direct-intel.cjs');
const ctx = require('./image-context.cjs');
const cards = require('./image-cards.cjs');

const MOOD_LABEL = { epica: 'Épica', emotiva: 'Emotiva', tension: 'Tensión', ambiental: 'Ambiental' };
const MOOD_WHY = { epica: 'habla de títulos, goles o hazañas', emotiva: 'tiene momentos emotivos', tension: 'hay polémica o tensión', ambiental: 'es más informativa' };

/** Música sugerida para cada sección (la primera parte manda en las subsecciones). */
function music(project) {
  const out = {};
  for (const s of project.sections) {
    if (s.part?.index > 0) continue;
    const group = s.part ? project.sections.filter(x => x.part?.group === s.part.group) : [s];
    const mood = intel.mood({ title: s.title, text: group.map(x => x.text).join(' ') });
    out[s.id] = { mood, label: MOOD_LABEL[mood], why: MOOD_WHY[mood] };
  }
  return out;
}

// Reacción propia (texto + sonido de la app) para cada emoción; y palabras para elegir meme de tu biblioteca.
const REACTION = {
  sorpresa: { text: '¡NO PUEDE SER!', sound: 'ding' }, triste: { text: 'QUÉ DOLOR', sound: 'trombon' }, feliz: { text: '¡VAMOS!', sound: 'tambor' },
  enojado: { text: '¡POLÉMICA!', sound: 'rasguno' }, duda: { text: '¿Y AHORA?', sound: 'boing' }, amor: { text: 'ÍDOLO', sound: 'pop' }, risa: { text: 'JAJAJA', sound: 'boing' },
  gol: { text: '¡GOLAZO!', sound: 'impacto' }
};
const MEME_WORDS = {
  sorpresa: ['sorpres', 'wow', 'shock', 'asombr', 'impact', 'omg', 'que'], triste: ['trist', 'llor', 'sad', 'cry', 'llanto', 'pena'],
  feliz: ['feliz', 'celebr', 'baile', 'dance', 'happy', 'fiesta', 'vamos'], enojado: ['enoj', 'angry', 'grit', 'furi', 'rabia'],
  duda: ['duda', 'confus', 'pensa', 'hmm', 'think'], amor: ['amor', 'love', 'corazon', 'idolo'], risa: ['risa', 'jaja', 'lol', 'laugh', 'funny', 'meme'],
  gol: ['gol', 'goal', 'grito']
};
const funnyOf = s => /\bjaja|\brid[ií]cul|\bse cay[oó]|\bfall[oó]\b|\berror\b|\bmeme\b|\bimag[ií]nate|\bno me lo creo|\bvergüenza|\bpapel[oó]n/i.test(s) ? 'risa' : null;
const goalOf = s => /\bgolazo|\bmarc[oó] (un |el )?gol|\bgol de\b|\bgol en\b/i.test(s) ? 'gol' : null;

/** Mejor meme de tu biblioteca para una emoción (por su nombre); null si ninguno encaja. */
function memeFor(feel, clips) {
  const words = MEME_WORDS[feel] || [];
  let best = null;
  for (const c of clips.filter(x => x.kind === 'meme')) {
    const name = Layout.normalize([c.name, ...(c.tags || [])].join(' '));
    const hits = words.filter(w => name.includes(w)).length;
    if (hits && (!best || hits > best.hits)) best = { clip: c, hits };
  }
  return best?.clip || null;
}

/** Momentos sugeridos para reacciones o memes en una parte grabada. */
function fun(project, section, { clips = [], gap = 18 } = {}) {
  if (!section?.take) return [];
  const duration = section.take.duration;
  const timeAt = ctx.timeline(section.text, duration, { prompter: section.take.prompter, pauses: (section.cuts || []).filter(c => c.enabled) });
  const taken = (section.reactions || []).map(r => r.start);
  const out = [];
  for (const s of ctx.sentencesOf(section.text)) {
    const feel = goalOf(s.text) || funnyOf(s.text) || cards.emotionOf(s.text);
    if (!feel) continue;
    // Justo después de decirlo (remata la frase), sin pisar otras reacciones.
    const at = Math.min(duration - 1, timeAt(s.index + s.text.length) + 0.15);
    if (at < 1 || taken.some(t => Math.abs(t - at) < 4) || out.some(o => Math.abs(o.start - at) < gap)) continue;
    const meme = memeFor(feel, clips);
    const base = REACTION[feel] || REACTION.sorpresa;
    out.push({ id: 'sug-' + Math.round(at * 10), start: +at.toFixed(2), feel, sentence: s.text.slice(0, 120),
      ...(meme ? { kind: 'meme', clipId: meme.id, name: meme.name } : { kind: 'texto', text: base.text, sound: base.sound }) });
  }
  return out.slice(0, 12);
}

module.exports = { music, fun, memeFor, MOOD_LABEL, REACTION };
