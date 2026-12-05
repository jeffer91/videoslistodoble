'use strict';
/**
 * Videos largos directos · diversión.
 *
 * Elige unos pocos momentos del video (≈ 1 cada 2 min, entre 3 y 8, separados
 * al menos 75 s) donde poner una reacción: un texto de cómic que salta con un
 * sonido, o un meme de tu carpeta (cada uno se usa una sola vez). Los momentos
 * salen de lo que dices: palabras fuertes, cifras grandes, preguntas y fallos.
 * Las partes emotivas no llevan reacciones. Lo añadido a mano se respeta.
 */
const Layout = require('../renderer/direct-layout.js');
const auto = require('./direct-auto.cjs');

const STRONG = [
  [/^(increible|impresionante|brutal|bestial|espectacular|locura|tremendo|historico|historica|legendario|golazo|wow|guau)$/, w => '¡' + w.toUpperCase() + '!', ['tambor', 'ding', 'boing']],
  [/^(record|records|nadie|nunca|jamas|imposible|unico)$/, w => '¡' + w.toUpperCase() + '!', ['ding', 'tambor']],
  [/^(fallo|fallo|perdio|perdieron|fracaso|error|eliminado|eliminados|descenso|humillacion|ridiculo)$/, () => 'NOOO', ['trombon']]
];
const QUESTION = ['¿EN SERIO?', '¡¿QUÉ?!', '¿Y AHORA?'];

/** Momentos candidatos de una parte (en tiempo de la toma). */
function candidates(section) {
  if (section.transcript?.takeId !== section.take?.id) return [];
  const ranges = Layout.kept(section.cuts, section.take.duration);
  const inside = t => ranges.some(r => t >= r.start && t < r.end - 0.5);
  const out = [];
  for (const w of section.transcript.words) {
    if (!inside(w.start)) continue;
    const norm = Layout.normalize(w.text);
    const number = Number(String(w.text).replace(/[.,](?=\d{3}\b)/g, '').replace(/[^\d]/g, ''));
    if (number >= 100 && /\d/.test(w.text)) { out.push({ at: w.end, score: 2 + Math.min(2, Math.log10(number) - 2), text: '¡' + String(w.text).replace(/[^\d.,]/g, '') + '!', sounds: ['ding', 'tambor'], trigger: w.text }); continue; }
    if (/\?/.test(w.text)) { out.push({ at: w.end, score: 1.5, text: QUESTION[out.length % QUESTION.length], sounds: ['rasguno', 'boing'], trigger: w.text }); continue; }
    for (const [re, label, sounds] of STRONG) if (re.test(norm)) { out.push({ at: w.end, score: /!/.test(w.text) ? 3 : 2.5, text: label(w.text.replace(/[^\p{L}]/gu, '')), sounds, trigger: w.text }); break; }
  }
  return out;
}

const emotive = s => s.audio?.mood === 'emotiva' || auto.sectionDirectives(s).mood === 'emotiva';

/**
 * Reacciones automáticas de todo el proyecto: { [sectionId]: reactions[] } con
 * las manuales conservadas y las automáticas nuevas.
 */
function plan(project) {
  const recorded = project.sections.filter(s => s.take);
  // Inicio aproximado de cada parte en el video final (para espaciarlas bien).
  const starts = {};
  let cursor = 0;
  for (const s of recorded) { starts[s.id] = cursor; cursor += Layout.keptDuration(s.cuts, s.take.duration) + (s.intro || s.part?.index > 0 ? 0 : 4); }
  const total = cursor;
  const target = Math.max(3, Math.min(8, Math.round(total / 120)));
  const all = [];
  for (const s of recorded) {
    if (emotive(s)) continue;
    const ranges = Layout.kept(s.cuts, s.take.duration);
    for (const c of candidates(s)) all.push({ ...c, section: s, out: starts[s.id] + Layout.mapTime(ranges, c.at) });
  }
  const manual = recorded.flatMap(s => (s.reactions || []).filter(r => r.source === 'manual').map(r => starts[s.id] + Layout.mapTime(Layout.kept(s.cuts, s.take.duration), r.start)));
  const chosen = [];
  for (const c of all.sort((a, b) => b.score - a.score)) {
    if (chosen.length >= target) break;
    if (c.out < 20 || [...chosen.map(x => x.out), ...manual].some(t => Math.abs(t - c.out) < 75)) continue;
    chosen.push(c);
  }
  chosen.sort((a, b) => a.out - b.out);
  // Memes de tu carpeta: uno sí y uno no, cada uno una sola vez.
  const memes = [...(project.memes || [])].filter(m => !recorded.some(s => (s.reactions || []).some(r => r.source === 'manual' && r.memeId === m.id)));
  const result = {};
  // Lo manual se respeta, y las sugerencias de memes (aceptar/descartar) también se conservan.
  for (const s of recorded) result[s.id] = (s.reactions || []).filter(r => r.source === 'manual' || r.source === 'sugerido' || r.source === 'descartado');
  chosen.forEach((c, i) => {
    const meme = null; // Los video memes se incorporan solo tras aprobación explícita.
    const item = meme
      ? { kind: 'meme', memeId: meme.id, start: c.at, length: meme.kind === 'video' ? Math.min(6, meme.duration || 3) : 2.4, text: '', sound: meme.hasAudio ? 'ninguno' : 'pop', source: 'auto', trigger: c.trigger }
      : { kind: 'texto', text: c.text, sound: c.sounds[i % c.sounds.length], start: c.at, length: 2.2, source: 'auto', trigger: c.trigger };
    result[c.section.id].push(item);
  });
  return result;
}

module.exports = { plan, candidates };
