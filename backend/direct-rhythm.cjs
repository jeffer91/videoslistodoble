'use strict';
/**
 * Videos largos directos · motor de ritmo.
 *
 * Regla: en el video final (ya sin silencios) nunca pasan más de `seconds`
 * (3, 4 o 5) sin un cambio en pantalla. Cada tramo largo se divide y cada
 * trozo cambia algo: una imagen nueva (nunca repetida en el proyecto), otro
 * plano (tú grande / tú con la imagen / solo la imagen) o un zoom a la cara.
 * Toda imagen lleva movimiento (`effect`): acercar, alejar, paneo, lápiz,
 * pintura, profundidad 2.5D, jugador destacado o impacto, sin repetir el
 * anterior. Los momentos emotivos usan cambios suaves (sin zooms de golpe).
 */
const Layout = require('../renderer/direct-layout.js');
const auto = require('./direct-auto.cjs');

const SIMPLE = ['aparecer', 'deslizar', 'brillo']; // efectos suaves: la foto siempre entera
const ANIMATED = new Set(['lapiz', 'pintura', 'destacado', 'impacto']); // «profundidad» agrandaba la foto: ya no se usa
const IMAGE_LAYOUTS = new Set(require('../renderer/direct-layout.js').IMAGE_LAYOUTS);
const PUNCH = 1.28;

/** Tiempo del video (sin cortes) → tiempo de la toma. */
function takeTime(ranges, out) {
  let acc = 0;
  for (const r of ranges) {
    const len = r.end - r.start;
    if (out <= acc + len) return r.start + Math.max(0, out - acc);
    acc += len;
  }
  return ranges.length ? ranges.at(-1).end : out;
}

const outLength = (ranges, a, b) => Layout.mapTime(ranges, b) - Layout.mapTime(ranges, a);

/** Tramo visual más largo sin cambios, en segundos del video final. */
function longestStill(section) {
  if (!section?.take) return 0;
  const ranges = Layout.kept(section.cuts, section.take.duration);
  return Layout.fill(section.layouts, section.take.duration).reduce((max, l) => Math.max(max, outLength(ranges, l.start, l.end)), 0);
}

const isEmotive = section => section.audio?.mood === 'emotiva' || auto.sectionDirectives(section).mood === 'emotiva';
const isStat = image => Boolean(image?.source?.stat || image?.source?.graphic);

/** Imágenes que esta sección puede usar sin repetir ninguna del resto del proyecto. */
function poolFor(project, section) {
  const usedElsewhere = new Set(project.sections.filter(s => s.id !== section.id).flatMap(s => s.layouts.map(l => l.imageId)).filter(Boolean));
  const free = image => image && !usedElsewhere.has(image.id) && !isStat(image);
  const own = section.imageIds.map(id => project.images.find(i => i.id === id)).filter(free);
  // Fotos del proyecto etiquetadas con algo que se dice en esta sección.
  const said = Layout.normalize(Layout.stripMarks(section.text) + ' ' + (section.transcript?.words || []).map(w => w.text).join(' '));
  const related = project.images.filter(i => free(i) && !own.includes(i) &&
    (i.tags || []).some(t => { const n = Layout.normalize(t); return n.length > 3 && said.includes(n); }));
  return [...own, ...related];
}

/** Elige el movimiento de una imagen sin repetir el anterior. */
function chooseEffect({ image, reason, previous, state, emotive, firstSeen }) {
  const other = e => e !== previous ? e : SIMPLE.find(x => x !== previous);
  if (isStat(image)) return other('aparecer');
  if (firstSeen && /^Menciona/.test(reason || '') && !emotive) return other(state.players++ % 2 ? 'brillo' : 'destacado');
  // Lápiz o pintura una vez por sección: llamativos, mejor con moderación.
  if (!state.drawn) { state.drawn = true; return emotive || state.sectionIndex % 2 ? 'pintura' : 'lapiz'; }
  const options = SIMPLE.filter(e => e !== previous);
  return options[state.turn++ % options.length];
}

/** Ajusta un punto de corte al inicio de palabra más cercano (cambios más naturales). */
function snap(words, t, min, max) {
  let best = t, distance = 0.7;
  for (const w of words) {
    const d = Math.abs(w.start - t);
    if (d < distance && w.start > min && w.start < max) { best = w.start; distance = d; }
  }
  return best;
}

/**
 * Nueva composición de la sección con el ritmo pedido. Solo toca composiciones
 * automáticas: si hay cambios hechos a mano, se respetan y solo se informa.
 */
function apply(project, section, { seconds = project.settings.rhythm?.seconds || 4, sectionIndex = 0 } = {}) {
  const notes = [];
  if (!section?.take) return { layouts: section?.layouts || [], notes: ['Sin toma'], changed: false };
  if (section.layouts.some(l => l.source !== 'auto')) return { layouts: section.layouts, notes: ['Se respetó tu composición manual'], changed: false };
  const duration = section.take.duration;
  const ranges = Layout.kept(section.cuts, duration);
  const visual=require('./direct-visual-plan.cjs');
  if(visual.hasDirectives(section)){
    const plan=visual.slots(section),base=Layout.fill(section.layouts,duration),assigned=new Set();
    const layouts=plan.map((slot,i)=>{
      const start=visual.toSource(ranges,slot.from),end=visual.toSource(ranges,slot.to);
      const candidates=base.filter(l=>l.imageId&&!assigned.has(l.imageId)&&Layout.usesImage(l.layout)).map(l=>({l,overlap:Math.min(slot.to,Layout.mapTime(ranges,l.end))-Math.max(slot.from,Layout.mapTime(ranges,l.start))})).filter(x=>x.overlap>0.3).sort((a,b)=>b.overlap-a.overlap);
      const graphic=slot.kind==='graphic'?project.images.find(x=>x.source?.graphic==='editorial:'+slot.graphic):null;
      const picked=slot.kind==='image'?candidates.find(x=>!project.images.find(y=>y.id===x.l.imageId)?.source?.graphic)?.l:null;
      if(picked)assigned.add(picked.imageId);
      if(graphic)return {start,end,layout:'H2',imageId:graphic.id,source:'auto',effect:'aparecer',composed:true,reason:'Gráfico deportivo'};
      if(picked)return {...picked,start,end,reason:picked.reason||'Foto contextual',source:'auto',effect:slot.pace==='rapido'?['aparecer','deslizar'][i%2]:['aparecer','brillo','deslizar'][i%3]};
      return {start,end,layout:'A',imageId:null,source:'auto',punch:slot.kind==='camera'?1.15:1,reason:slot.kind==='camera'?'Dirección visual · primer plano':slot.kind==='graphic'?'Gráfico pendiente':'Sin foto adecuada'};
    }).filter(l=>l.end-l.start>=0.5);
    return {layouts,notes,changed:true,used:[...assigned]};
  }
  const words = section.transcript?.takeId === section.take.id ? section.transcript.words : [];
  const emotive = isEmotive(section);
  const pool = poolFor(project, section);
  const seen = new Set(project.sections.filter(s => s.id !== section.id).flatMap(s => s.layouts.map(l => l.imageId)).filter(Boolean));
  const used = new Set();
  const take = () => { const image = pool.find(i => !used.has(i.id)); if (image) used.add(image.id); return image || null; };
  const state = { players: 0, turn: sectionIndex, drawn: false, sectionIndex };
  const base = Layout.fill(section.layouts, duration).map(l => ({ ...l }));
  for (const l of base) if (l.imageId) used.add(l.imageId);
  const out = [];
  let previousEffect = null, side = 'left';
  const push = item => {
    const last = out.at(-1);
    if (item.imageId) {
      const image = project.images.find(i => i.id === item.imageId);
      item.effect = chooseEffect({ image, reason: item.reason, previous: previousEffect, state, emotive, firstSeen: !seen.has(item.imageId) });
      seen.add(item.imageId);
      previousEffect = item.effect;
    }
    // Dos trozos seguidos nunca son iguales.
    if (last && last.layout === item.layout && (last.imageId || null) === (item.imageId || null) && (last.punch || 1) === (item.punch || 1)) item.punch = (last.punch || 1) > 1 ? 1 : (emotive ? 1.12 : PUNCH);
    out.push(item);
  };
  const camera = require('./direct-visual-plan.cjs').cameraRanges(section);
  for (const segment of base) {
    const length = outLength(ranges, segment.start, segment.end);
    if(camera.some(c=>segment.start>=c.start-0.05&&segment.end<=c.end+0.05)){push({...segment,layout:'A',imageId:null,punch:1.15,source:'auto',reason:'Dirección visual · primer plano'});continue;}
    const common = { side: segment.side || 'left', corner: segment.corner || 'br', scale: segment.scale || 1, offsetX: 0, offsetY: 0, background: segment.background || '', zoom: true, source: 'auto' };
    const original = { ...common, ...segment, source: 'auto', filler: undefined, punch: segment.punch || 1 };
    delete original.filler;
    if (length <= seconds + 0.05) { push(original); continue; }
    // Trozos parecidos (entre 2,5 s y el máximo) que terminan en inicio de palabra.
    const count = Math.ceil(length / (seconds - 0.4));
    const from = Layout.mapTime(ranges, segment.start);
    const cuts = [segment.start];
    for (let k = 1; k < count; k++) {
      const raw = takeTime(ranges, from + length * k / count);
      cuts.push(snap(words, raw, cuts.at(-1) + 1.2, segment.end - 1.2));
    }
    cuts.push(segment.end);
    for (let k = 0; k < count; k++) {
      const piece = { start: cuts[k], end: cuts[k + 1] };
      if (k === 0) { push({ ...original, ...piece }); continue; }
      const hadImage = IMAGE_LAYOUTS.has(segment.layout) && segment.imageId;
      const fresh = (!hadImage && k % 2 === 0) ? null : take();
      if (fresh) {
        side = side === 'left' ? 'right' : 'left';
        const layout = hadImage ? ['C', 'B', 'D'][(k - 1) % 3] : (emotive ? 'D' : ['B', 'C'][k % 2]);
        push({ ...common, ...piece, layout, side, imageId: fresh.id, punch: 1, reason: 'Ritmo · imagen nueva' });
      } else {
        // Sin imágenes nuevas no se repite ninguna: cambia el plano del presentador.
        const punch = emotive ? 1.12 : (k % 2 ? PUNCH : 1);
        push({ ...common, ...piece, layout: 'A', imageId: null, punch, reason: punch > 1 ? 'Ritmo · zoom a la cara' : 'Ritmo · cambio de plano' });
      }
    }
  }
  if (!pool.length) notes.push('Sin imágenes nuevas disponibles: se alternan planos y zooms (no se repite ninguna imagen)');
  const layouts = out.map(l => ({ ...l, start: Math.round(l.start * 30) / 30, end: Math.round(l.end * 30) / 30 })).filter(l => l.end - l.start >= 0.5);
  return { layouts, notes, changed: true, used: [...used] };
}

/** Huella de todo lo que cambia el video: si difiere de la de la vista previa, está desactualizada. */
function fingerprint(project) {
  const { autopilot, recording, ...settings } = project.settings;
  const sections = project.sections.map(s => [s.id, s.take?.id, s.take?.master ? 1 : 0, s.cuts, s.layouts, { ...s.transition, narration: null }, s.audio, s.ctas, s.ctaOff, s.title, s.part?.title, s.reactions, s.voice]);
  return require('node:crypto').createHash('sha1').update(JSON.stringify([settings, sections, (project.memes || []).map(m => m.id),project.memeMontage?.drafts||[]])).digest('hex').slice(0, 16);
}

/** Huella de una sola sección (con sus subsecciones) para su vista previa. */
function groupFingerprint(project, group) {
  const key = s => s.part?.group || s.id;
  const { autopilot, recording, ...settings } = project.settings;
  const sections = project.sections.filter(s => key(s) === group).map(s => [s.id, s.take?.id, s.take?.master ? 1 : 0, s.cuts, s.layouts, { ...s.transition, narration: null }, s.audio, s.ctas, s.ctaOff, s.title, s.part?.title, s.reactions, s.voice]);
  return require('node:crypto').createHash('sha1').update(JSON.stringify([settings, sections, (project.memes || []).map(m => m.id),(project.memeMontage?.drafts||[]).filter(d=>d.groupId===group)])).digest('hex').slice(0, 16);
}

/** Resumen para la revisión: tramo más largo sin cambios, imágenes distintas y repetidas. */
function summary(project) {
  const recorded = project.sections.filter(s => s.take);
  const ids = recorded.flatMap(s => s.layouts.filter(l => l.imageId && IMAGE_LAYOUTS.has(l.layout)).map(l => l.imageId));
  const counts = ids.reduce((m, id) => m.set(id, (m.get(id) || 0) + 1), new Map());
  const longest = recorded.reduce((max, s) => Math.max(max, longestStill(s)), 0);
  const still = recorded.flatMap(s => s.layouts.filter(l => l.imageId && !l.effect).map(l => l.id));
  const stale = Boolean(project.preview) && project.preview.fingerprint !== fingerprint(project);
  // Por sección: vista previa al día y tramo más largo sin cambios.
  const groups = {};
  for (const s of project.sections) {
    const key = s.part?.group || s.id;
    const g = groups[key] ||= { stale: false, longest: 0, preview: null };
    if (!s.part || s.part.index === 0) { g.preview = s.preview?.file || null; g.stale = Boolean(s.preview) && s.preview.fingerprint !== groupFingerprint(project, key); }
    g.longest = Math.max(g.longest, longestStill(s));
  }
  return { longest, images: counts.size, repeated: [...counts.values()].filter(n => n > 1).length, still: still.length, stale, groups };
}

module.exports = { apply, summary, fingerprint, groupFingerprint, longestStill, poolFor, chooseEffect, takeTime, SIMPLE, ANIMATED, PUNCH };
