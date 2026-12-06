'use strict';
/**
 * Sugerencias de memes (Videos largos directos · Extras · fase 2).
 *
 * Lee cada frase de la narración, saca su emoción y busca en la biblioteca un
 * meme con esa misma emoción. Solo propone cuando la coincidencia es clara:
 *   - como máximo 1 por parte y unos pocos en todo el video (≈ 1 cada 75 s);
 *   - al terminar la frase, nunca en medio de ella;
 *   - separados al menos 40 s, nunca en la intro ni en partes emotivas;
 *   - sin repetir memes ni volver a proponer los que descartaste.
 * Las sugerencias quedan desactivadas (no salen en el video) hasta que las aceptas.
 */
const Layout = require('../renderer/direct-layout.js');
const intel = require('./direct-intel.cjs');
const auto = require('./direct-auto.cjs');
const learn=require('./meme-learning.cjs');
const { emotionsOf, EMOTION_KEYS } = require('./direct-meme-pack.cjs');

/** Cómo suena cada emoción en una narración de fútbol (además de las palabras de los memes). */
const NARRATION = {
  sorpresa: ['increible', 'impresionante', 'nadie lo esperaba', 'nadie esperaba', 'sorpresa', 'de repente', 'inesperad', 'insolito', 'locura', 'brutal', 'no lo podia creer', 'quien lo diria', 'impensable', 'asombr', 'contra todo pronostico', 'por primera vez', 'nunca antes', 'nada menos que', 'lo mas curioso', 'lo sorprendente', 'apenas consiguio'],
  fracaso: ['fallo', 'fallaron', 'perdio', 'perdieron', 'eliminad', 'derrota', 'fracaso', 'ridiculo', 'humill', 'descenso', 'descendio', 'error', 'se equivoco', 'goleada en contra', 'desastre', 'papelon', 'fiasco', 'se quedo fuera', 'se quedaron fuera', 'no logro clasificar', 'no pudo ganar', 'sin ganar un solo', 'ni un solo punto'],
  celebracion: ['golazo', 'campeon', 'campeones', 'titulo', 'gano', 'ganaron', 'victoria', 'record', 'historic', 'celebr', 'trofeo', 'levanto la copa', 'hat trick', 'hattrick', 'remontada', 'triunfo', 'dominio absoluto', 'arraso', 'domino el torneo', 'invicto', 'maximo ganador', 'mas ganador'],
  tension: ['penal', 'penalti', 'ultimo minuto', 'prorroga', 'todo o nada', 'decisiv', 'nervio', 'agonic', 'suspenso', 'al limite', 'tanda'],
  tristeza: ['murio', 'fallecio', 'retiro', 'adios', 'despedida', 'lagrima', 'tragedia', 'triste', 'lesion grave', 'lloro', 'drama'],
  ironia: ['obviamente', 'por supuesto', 'como no', 'curiosamente', 'ironia', 'irónic', 'claro que si', 'que casualidad', 'sorpresa para nadie'],
  enfado: ['polemic', 'arbitr', 'roja directa', 'expuls', 'pelea', 'escandal', 'furi', 'robo', 'var anulo', 'protest', 'enfad'],
  duda: ['por que', 'como es posible', 'nadie sabe', 'misterio', 'pregunta', 'quien sabe', 'que paso', 'en serio'],
  risa: ['gracioso', 'chiste', 'risa', 'broma', 'anecdota', 'divertid', 'cómic', 'comico']
};

const fold = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

/** Emoción más clara de una frase, con su fuerza (0 si no hay ninguna). */
function sentenceEmotion(text) {
  const t = ' ' + fold(text) + ' ';
  const scores = {};
  for (const [key, words] of Object.entries(NARRATION)) for (const w of words) if (t.includes(fold(w))) scores[key] = (scores[key] || 0) + 1;
  emotionsOf(text).forEach((key, i) => { scores[key] = (scores[key] || 0) + (i ? 0.5 : 0.8); });
  if (/[!¡]/.test(text)) for (const k of ['sorpresa', 'celebracion']) if (scores[k]) scores[k] += 0.5;
  if (/\?/.test(text)) scores.duda = (scores.duda || 0) + 0.6;
  const [best] = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return best ? { key: best[0], score: best[1] } : { key: null, score: 0 };
}

/** Qué tan bien encaja un meme con una emoción (0 = nada). */
function fit(clip, emotion) {
  const list = clip.emotions || [];
  const i = list.indexOf(emotion);
  if (i < 0) return 0;
  return (i === 0 ? 1 : 0.6) + (clip.duration && clip.duration <= 4 ? 0.1 : 0) + (clip.chroma ? 0.05 : 0);
}

const emotive = s => s.audio?.mood === 'emotiva' || auto.sectionDirectives(s).mood === 'emotiva';
const isSuggestion = r => r.source === 'sugerido' || r.source === 'descartado';

/** Memes de la biblioteca que ya están en el video (por su archivo, que lleva el id del clip). */
function usedClipIds(project, library) {
  const used = new Set();
  const live = new Set(project.sections.flatMap(s => (s.reactions || []).filter(r => !isSuggestion(r) && r.memeId).map(r => r.memeId)));
  for (const m of project.memes || []) if (live.has(m.id)) for (const c of library) if (m.libraryId===c.id||String(m.origin || '').includes(c.id)) used.add(c.id);
  return used;
}

/**
 * Sugerencias para las partes indicadas (o todas). Devuelve { [sectionId]: reactions[] }
 * con lo que ya tenía la parte y las sugerencias nuevas (las viejas sin aceptar se reemplazan).
 */
function suggest(project, library, { sectionIds = null, perPart = 1, spacing = 40, history=[],minStart=15,targetSeconds=75,format='long' } = {}) {
  const memes = library.filter(c => c.kind === 'meme' && !c.disabled && !c.duplicateCandidates?.length && (c.emotions || []).some(e => EMOTION_KEYS.includes(e)));
  const recorded = project.sections.filter(s => s.take);
  const wanted = new Set(sectionIds || recorded.map(s => s.id));
  // Inicio de cada parte en el video final, para espaciar en todo el video.
  const starts = {};
  let cursor = 0;
  for (const s of recorded) { starts[s.id] = cursor; cursor += Layout.keptDuration(s.cuts, s.take.duration); }
  const target = Math.max(2, Math.min(12, Math.round(cursor / targetSeconds)));
  const used = usedClipIds(project, memes);
  // Rechazos antiguos sin contexto: solo bloquear su mismo instante, no todo el video.
  const legacyRejects=recorded.flatMap(s=>(s.reactions||[]).filter(r=>r.source==='descartado').map(r=>({sectionId:s.id,...r})));
  const recent=[...new Set(history.filter(e=>e.type==='rendered').reverse().map(e=>e.projectId))].slice(0,5);
  const allowed=(m,c)=>!legacyRejects.some(r=>r.clipId===m.id&&r.sectionId===c.s.id&&!r.alternatives?.length)&&!learn.feedback(history,m.id,c.context).blocked;
  const rank=(m,c)=>fit(m,c.key)+(m.favorite?.15:0)+(history.some(e=>e.clipId===m.id&&e.type==='rendered')?0:.12)-(history.some(e=>e.clipId===m.id&&e.type==='rendered'&&recent.includes(e.projectId))?.35:0)+learn.feedback(history,m.id,c.context).boost+Math.min(.25,learn.searchScore(c.sentence.text,m)*.03);
  const busy = recorded.flatMap(s => (s.reactions || []).filter(r => !isSuggestion(r) && r.enabled !== false)
    .map(r => starts[s.id] + Layout.mapTime(Layout.kept(s.cuts, s.take.duration), r.start)));
  // Las sugerencias que se quedan (partes no pedidas) también ocupan su sitio y su meme.
  for (const s of recorded) if (!wanted.has(s.id)) for (const r of s.reactions || []) if (r.source === 'sugerido') {
    busy.push(starts[s.id] + Layout.mapTime(Layout.kept(s.cuts, s.take.duration), r.start));
    if (r.clipId) used.add(r.clipId);
  }
  const keptCount = recorded.filter(s => !wanted.has(s.id)).reduce((n, s) => n + (s.reactions || []).filter(r => r.source === 'sugerido').length, 0);

  const candidates = [];
  for (const s of recorded) {
    if (!wanted.has(s.id) || s.intro || emotive(s)) continue;
    const ranges = Layout.kept(s.cuts, s.take.duration);
    const rejected = new Set((s.reactions || []).filter(r => r.source === 'descartado' && r.clipId).map(r => r.clipId));
    for (const sentence of intel.sentences(s)) {
      const { key, score } = sentenceEmotion(sentence.text);
      if (!key || score < 1 || /\b(murio|falleci\w*|tragedia|lesion grave|homenaje|duelo|accidente mortal)\b/.test(fold(sentence.text))) continue;
      const at = sentence.end + 0.15;
      if (!ranges.some(r => at >= r.start && at < r.end - 0.8)) continue;
      const out = starts[s.id] + Layout.mapTime(ranges, at);
      const context=learn.context({quote:sentence.text,title:s.title,emotion:key,format});
      candidates.push({ s, sentence, key, score, at, out, rejected,context });
    }
  }
  const result = {};
  for (const s of recorded) if (wanted.has(s.id)) result[s.id] = (s.reactions || []).filter(r => r.source !== 'sugerido');
  const perSection = {};
  let count = keptCount;
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (count >= target) break;
    if (c.out < minStart || (perSection[c.s.id] || 0) >= perPart || busy.some(t => Math.abs(t - c.out) < spacing)) continue;
    const pick = memes.filter(m => !used.has(m.id) && allowed(m,c)).filter(m=>fit(m,c.key)>0).map(m => ({ m, f: rank(m,c) })).sort((a, b) => b.f - a.f)[0];
    if (!pick) continue;
    const length = Math.round(Math.min(4, Math.max(.6, pick.m.duration || 2.5)) * 30) / 30;
    const valid=x=>Layout.kept(x.s.cuts,x.s.take.duration).some(r=>x.at>=r.start&&x.at+length<=r.end+0.001);
    if(!valid(c))continue;
    const options=[c,...candidates.filter(x=>x!==c&&x.key===c.key&&valid(x)&&x.out>=minStart&&!busy.some(t=>Math.abs(t-x.out)<spacing)&&Math.abs(x.out-c.out)>8&&allowed(pick.m,x))];
    const alternatives=[];
    for(const x of options){if(alternatives.length>=3)break;if(alternatives.some(a=>Math.abs(a.out-x.out)<8))continue;
      alternatives.push({sectionId:x.s.id,start:x.at,length,quote:x.sentence.text,emotion:x.key,reason:'Coincide con '+x.key+(pick.m.use?' · '+pick.m.use:''),layout:pick.m.chroma?'split':'full',memeAudio:false,out:x.out});}
    const start=c.at;
    result[c.s.id].push({ kind: 'meme', clipId: pick.m.id, start, length, text: '', sound: 'ninguno', source: 'sugerido', enabled: false,layout:alternatives[0].layout,memeAudio:false,alternatives,
      trigger: (c.key + ' · «' + c.sentence.text.replace(/\s+/g, ' ').trim().split(' ').slice(-6).join(' ') + '»').slice(0, 60) });
    used.add(pick.m.id);
    busy.push(c.out);
    perSection[c.s.id] = (perSection[c.s.id] || 0) + 1;
    count++;
  }
  return result;
}

module.exports = { suggest, sentenceEmotion, fit, NARRATION };
