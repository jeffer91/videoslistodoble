'use strict';
/**
 * Videos largos directos · almacenamiento local.
 * Cada proyecto vive en <biblioteca>/Directos/<id>/ con su JSON, sus tomas,
 * imágenes, audio y exportaciones. El JSON se escribe de forma atómica y
 * una toma nueva solo sustituye a la anterior después de verificarse en disco.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const store = require('./store.cjs');
const scripts = require('./direct-script.cjs');
const Layout = require('../renderer/direct-layout.js');
const compose = () => require('./direct-compose.cjs');

const DIR = 'Directos';
const LAYOUTS = ['A', 'B', 'C', 'D', 'E', 'S1', 'S2', 'S3', 'H1', 'H2', 'H3', 'V1', 'V2', 'V3'];
const INTENSITIES = ['suave', 'normal', 'fuerte'];
const CUT_KINDS = ['pausa', 'respiracion', 'muletilla', 'click', 'repeticion', 'inicio', 'final'];
/** Recorte normalizado o null si es la imagen completa. */
const cleanCrop = c => { if (!c || typeof c !== 'object') return null; const r = Layout.cropOf(c); return r.x < 0.001 && r.y < 0.001 && r.w > 0.999 && r.h > 0.999 ? null : { x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4) }; };
const CORNERS = ['tl', 'tr', 'bl', 'br'];
const SIDES = ['left', 'right'];
// Movimiento de cada imagen (nunca quieta): simples con FFmpeg y animados con el motor de Shorts.
const EFFECTS = ['aparecer', 'deslizar', 'brillo', 'in', 'out', 'pan', 'pan-r', 'lapiz', 'pintura', 'profundidad', 'destacado', 'impacto',
  'pegatina', 'foco', 'marcador', 'periodico', 'polaroid', 'cromo', 'var', 'sale', 'duotono', 'pelicula', 'tinta', 'mosaico',
  'cabezon', 'habla', 'anime', 'misterio', 'comic', 'popart', 'acuarela', 'boceto', 'confeti', 'fuego', 'rayos'];
const EMOTIONS = ['feliz', 'triste', 'enojado', 'sorpresa', 'duda', 'amor'];
const HEX = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : null;
const BACKGROUNDS = ['estadio', 'tunel', 'cesped', 'luces', 'grafico', 'movimiento'];
const TRANSITION_STYLES = ['auto', ...BACKGROUNDS];
const MOODS = ['epica', 'emotiva', 'tension', 'ambiental'];
const SOUNDS = ['ninguno', 'estadio', 'multitud', 'impacto', 'whoosh', 'cinematico', 'musica'];
const SUB_STYLES = ['impacto', 'clasico', 'karaoke', 'minimal'];
const FRAME = 1 / 30;
const MIN_FREE = 600 * 1024 * 1024;
const LOW_FREE = 3 * 1024 * 1024 * 1024;

const uid = () => randomUUID();
const now = () => new Date().toISOString();
const frame = value => Math.round(Math.max(0, Number(value) || 0) / FRAME) * FRAME;
const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const pick = (value, list, fallback) => list.includes(value) ? value : fallback;
const text = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').slice(0, max);

function validId(id, label = 'proyecto') {
  if (!store.safeId(id)) throw Error('Identificador de ' + label + ' inválido');
  return id;
}

function base(root) {
  const dir = path.join(root, DIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function projectDir(root, id) { return path.join(base(root), validId(id)); }
function projectFile(root, id) { return path.join(projectDir(root, id), 'proyecto.json'); }

/** Ruta absoluta de un archivo del proyecto, siempre dentro de su carpeta. */
function resolveFile(root, id, relative) {
  const dir = projectDir(root, id);
  const file = path.resolve(dir, String(relative || ''));
  if (!relative || !file.startsWith(path.resolve(dir) + path.sep)) throw Error('Ruta fuera del proyecto');
  return file;
}

function defaultTransition(title) {
  // image: 'auto' (primera foto de la sección), 'none' (solo gráfico) o el id de una imagen del proyecto.
  // narrator: una voz dice el título (nunca en la introducción); music: música de tráiler bajo la cartela.
  return { enabled: true, style: 'auto', duration: 4, title: title || '', sound: 'impacto', volume: 0.8, image: 'auto', narrator: true, music: 'trailer', narration: null };
}

function newSection(input = {}, index = 0) {
  const title = text(input.title, 140).trim() || 'Sección ' + String(index + 1).padStart(2, '0');
  return {
    id: uid(), number: Number.isFinite(Number(input.number)) ? Number(input.number) : index + 1,
    title, text: text(input.text, 200000), intro: input.intro === true,
    take: null, transcript: null, layouts: [], imageIds: [], cuts: [], ctas: [], ctaOff: [], auto: null, reactions: [], voice: 'auto', approved: null, steps: { limpiar: null, imagenes: null, extras: null }, preview: null,
    part: normalizePart(input.part),
    transition: defaultTransition(),
    audio: { musicId: null, mood: 'auto', volume: null }
  };
}

// ── Reacciones (diversión) ─────────────────────────────────────────────────
// En tiempo de la toma: texto que salta (+ sonido), solo sonido o un meme de tu carpeta.
const REACTION_KINDS = ['texto', 'sonido', 'meme'];
const FUN_SOUNDS = ['ding', 'boing', 'rasguno', 'trombon', 'pop', 'tambor', 'impacto', 'whoosh', 'dato', 'redoble', 'ninguno'];
function normalizeReactions(list, duration = Infinity, project = null) {
  if (!Array.isArray(list)) throw Error('Reacciones inválidas');
  const memes = new Set((project?.memes || []).map(m => m.id));
  return list.slice(0, 80).map(r => ({
    id: store.safeId(r.id) ? r.id : uid(), kind: pick(r.kind, REACTION_KINDS, 'texto'),
    start: frame(Math.max(0, Math.min(Number(r.start) || 0, duration))), length: clamp(r.length, 0.6, 8, 2.2),
    text: text(r.text, 40).trim(), sound: pick(r.sound, FUN_SOUNDS, 'ninguno'), memeId: memes.has(r.memeId) ? r.memeId : null,
    // «sugerido»: meme propuesto que aún no sale en el video; «descartado»: no volver a proponerlo aquí.
    source: ['auto', 'sugerido', 'descartado'].includes(r.source) ? r.source : 'manual',
    enabled: ['sugerido', 'descartado'].includes(r.source) ? false : r.enabled !== false, trigger: text(r.trigger, 60),
    clipId: /^[a-f0-9]{16}$/.test(String(r.clipId || '')) ? r.clipId : null,
    layout: r.layout==='split'?'split':'full', memeAudio:r.memeAudio!==false,contextQuote:text(r.contextQuote,250),contextEmotion:text(r.contextEmotion,30),
    alternatives: ['sugerido','descartado'].includes(r.source)&&Array.isArray(r.alternatives)?r.alternatives.slice(0,3).filter(a=>store.safeId(a.sectionId)&&Number.isFinite(a.start)&&a.start>=0).map(a=>({sectionId:a.sectionId,start:frame(a.start),length:clamp(a.length,.6,8,2.2),quote:text(a.quote,250),emotion:text(a.emotion,30),reason:text(a.reason,180),layout:a.layout==='split'?'split':'full',memeAudio:a.memeAudio!==false})):[]
  })).filter(r => r.kind !== 'meme' || r.memeId || (r.clipId && ['sugerido', 'descartado'].includes(r.source))).sort((a, b) => a.start - b.start);
}

// ── Subsecciones ─────────────────────────────────────────────────────────────
// Una sección con «▸ SUBSECCIÓN 1.1 · …» se guarda como varias partes que se
// graban, aprueban y editan por separado (toma, ruido, imágenes, cortes) y solo
// se unen al exportar. Todas comparten `part.group`, número y título de sección;
// la transición, el narrador, el capítulo y la música van con la primera.
function normalizePart(part) {
  if (!part || typeof part !== 'object') return null;
  const label = String(part.label ?? '');
  if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(label) || !store.safeId(part.group)) return null;
  return { group: part.group, label, title: text(part.title, 140).trim(), index: Math.max(0, Math.floor(Number(part.index) || 0)), count: Math.max(1, Math.floor(Number(part.count) || 1)) };
}

/** Divide una sección del guion en sus subsecciones (o la deja igual si no tiene). */
function splitParts(item) {
  const parts = Layout.subsections(item.text);
  if (!parts.length) return [item];
  const group = uid();
  return parts.map((p, index) => ({ ...item, text: p.text, part: { group, label: p.label, title: p.title, index, count: parts.length } }));
}

/** ¿Pertenecen dos secciones a la misma sección del guion? */
const sameGroup = (a, b) => Boolean(a?.part && b?.part && a.part.group === b.part.group);
/** Partes de la sección del guion a la que pertenece `sectionId` (ella sola si no tiene subsecciones). */
function groupOf(project, sectionId) {
  const s = section(project, sectionId);
  return s.part ? project.sections.filter(x => sameGroup(x, s)) : [s];
}

/**
 * Aprobar una sección (con todas sus subsecciones): queda lista para el video
 * final y la edición automática ya no la toca. `approved: false` la desbloquea.
 */
function approveSection(root, { id, sectionId, approved = true, step = null }) {
  const project = read(root, id);
  // Cada subsección se aprueba sola, paso a paso (Limpiar, Imágenes, Extras).
  const target = project.sections.find(s => s.id === sectionId);
  if (!target) throw Error('No se encontró la parte');
  if (approved && !target.take) throw Error('Graba esta parte antes de aprobarla');
  const steps = step ? [pick(step, STEPS, 'limpiar')] : STEPS;
  for (const k of steps) target.steps[k] = approved ? { at: now() } : null;
  // Aprobar Imágenes confirma las fotos colocadas que seguían «por confirmar».
  if (approved && steps.includes('imagenes')) for (const img of project.images)
    if (img.source?.visualCheck?.status === 'provisional' && target.layouts.some(l => l.imageId === img.id)) img.source.visualCheck = { status: 'compatible', reason: 'Confirmada al aprobar la parte' };
  syncApproved(target);
  write(root, project);
  return project;
}

// ── Aprobación por pasos ─────────────────────────────────────────────────
const STEPS = ['limpiar', 'imagenes', 'extras'];
/** Qué cambios deshacen la aprobación de cada paso (si cambias algo aprobado, hay que revisarlo otra vez). */
const STEP_FIELDS = { limpiar: ['cuts'], imagenes: ['layouts'], extras: ['reactions', 'ctas', 'ctaOff'] };
/** La parte está lista para el video final cuando sus tres pasos están aprobados. */
function syncApproved(s) {
  s.steps ||= { limpiar: null, imagenes: null, extras: null };
  const all = STEPS.every(k => s.steps[k]);
  s.approved = all ? (s.approved || { at: STEPS.map(k => s.steps[k].at).sort().at(-1) }) : null;
}

function defaults() {
  return {
    background: { style: 'estadio', imageId: null },
    photoFx: { volume: 1 },
    subtitles: { enabled: true, burn: false, style: 'impacto', size: 58, position: 'bottom', highlight: true },
    music: { enabled: false, volume: 0.22, ducking: true, defaultMood: 'epica', transitionEnabled: true, transitionVolume: 0.25 },
    transitions: { enabled: true, duration: 4, narrator: true, tone: 'trailer', cardStyle:'auto',cardIntensity:75,cardPhoto:true },
    voice: { gain: 1, profile: 'natural', enhance: true },
    autopilot: { enabled: false, export: false, publish: false, images: false, cuts: true, transcribe: false },
    cta: { enabled: true, reminders: true, endscreen: true, endscreenDuration: 20, every: 3, endscreenImage: 'auto' },
    // Ritmo: nunca más de `seconds` sin un cambio en pantalla (3 intenso · 4 normal · 5 tranquilo).
    rhythm: { seconds: 4 },
    editorialProfile:'auto',
    scriptBudget:{minutes:8,wpm:150,overhead:50},
    // Detector de silencios: suave (solo pausas largas), normal o fuerte (ritmo ágil).
    silence: { mode: 'normal' },
    // Intro y ending del canal (de la biblioteca de clips): { id, name, file, duration, hasAudio } o null.
    clips: { intro: null, ending: null, introAudio: false },
    recording: { continuous: true, autoStop: false }
  };
}

function read(root, id) {
  const project = store.readJSON(projectFile(root, id));
  // Antes la música de fondo venía activada de fábrica. Al migrar, queda apagada;
  // los ajustes explícitos guardados desde esta versión se conservan.
  const legacyMusic = project.settings?.music?.transitionEnabled === undefined;
  project.settings = mergeSettings(defaults(), project.settings || {});
  // Videos largos directos: la narración no lleva música de fondo. Se conserva el audio original y los efectos.
  project.settings.music.enabled = false;
  project.settings.autopilot.images=false;
  const narrator = require('./direct-narrator.cjs');
  const prefs = narrator.preferences(root);
  Object.assign(project.settings.transitions, { narratorVoice: prefs.voice, narratorSpeed: prefs.speed });
  project.memes ||= [];
  // Proyectos con subsecciones dentro del texto de una sección aún sin grabar:
  // se separan en partes una sola vez (las secciones ya grabadas no se tocan).
  if ((project.sections || []).some(s => !s.part && !s.take && !s.intro && Layout.subsections(s.text).length)) {
    project.sections = project.sections.flatMap(s => {
      if (s.part || s.take || s.intro || !Layout.subsections(s.text).length) return [s];
      return splitParts({ number: s.number, title: s.title, text: s.text }).map((input, i) => {
        const fresh = newSection(input, i);
        return i ? fresh : { ...fresh, id: s.id, transition: s.transition, audio: s.audio, imageIds: s.imageIds };
      });
    });
    renumber(project);
    store.atomic(projectFile(root, id), project);
  }
  // Edición a mano: el piloto automático queda apagado en los proyectos de antes.
  if (!project.manualFinishVersion) {
    project.settings.recording.autoStop = false;
    project.manualFinishVersion = 1;
  }
  if (project.settings && !project.manualEdit) { project.settings.autopilot = { ...(project.settings.autopilot || {}), enabled: false }; project.manualEdit = true; }
  for (const section of project.sections || []) {
    section.cuts ||= []; section.ctas ||= []; section.ctaOff ||= [];
    if (section.part === undefined) section.part = null;
    section.reactions ||= [];
    section.voice ||= 'auto';
    if (section.approved === undefined) section.approved = null;
    // Antes había una sola aprobación: cuenta como «Limpiar» aprobado; Imágenes y Extras quedan por revisar.
    if (!section.steps) section.steps = { limpiar: section.approved || null, imagenes: null, extras: null };
    syncApproved(section);
    if (section.preview === undefined) section.preview = null;
    if (section.auto === undefined) section.auto = null;
    if (section.transition && !section.transition.image) section.transition.image = 'auto';
    if (section.transition && section.transition.narrator === undefined) Object.assign(section.transition, { narrator: true, music: 'trailer', narration: null });
    // No reutilizar una locución de otra voz o velocidad (ni mostrar su duración antigua).
    const n = section.transition?.narration;
    if (n && n.hash !== narrator.projectHash(project, n.text)) section.transition.narration = null;
  }
  return project;
}

function write(root, project) {
  project.updatedAt = now();
  store.atomic(projectFile(root, project.id), project);
  return project;
}

function mergeSettings(target, source) {
  for (const [key, value] of Object.entries(source || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') target[key] = { ...target[key], ...value };
  }
  if(typeof source?.editorialProfile==='string')target.editorialProfile=pick(source.editorialProfile,['auto',...Object.keys(require('../renderer/direct-profiles.js').profiles)],'auto');
  return target;
}

function progress(project) {
  const total = project.sections.length;
  const recorded = project.sections.filter(s => s.take).length;
  const transcribed = project.sections.filter(s => s.take && s.transcript?.takeId === s.take.id).length;
  const edited = project.sections.filter(s => s.take && s.layouts.length).length;
  const exported = (project.exports || []).length > 0;
  const steps = [total > 0, total > 0 && recorded === total, edited === total && total > 0, exported];
  return { total, recorded, transcribed, edited, exported, percent: Math.round(100 * steps.filter(Boolean).length / steps.length),
    duration: project.sections.reduce((sum, s) => sum + (s.take?.duration || 0), 0) };
}

function summary(project) {
  return { id: project.id, title: project.title, format: project.format || null, createdAt: project.createdAt, updatedAt: project.updatedAt, progress: progress(project),
    lastExport: (project.exports || []).at(-1) || null, youtube: project.youtube?.lastUpload || null };
}

function listProjects(root) {
  return fs.readdirSync(base(root), { withFileTypes: true }).filter(e => e.isDirectory() && store.safeId(e.name)).flatMap(e => {
    try { return [summary(read(root, e.name))]; } catch { return []; }
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function createProject(root, { title } = {}) {
  const clean = text(title, 120).trim();
  if (!clean) throw Error('Escribe un título para el proyecto');
  const id = uid();
  const project = { schema: 1, kind: 'direct-long', id, title: clean, createdAt: now(), updatedAt: now(), script: null,
    manualFinishVersion: 1, sections: [], settings: defaults(), images: [], audio: [], memes: [], exports: [], youtube: { title: clean, description: '', privacy: 'private', tags: [], madeForKids: false } };
  for (const sub of ['Tomas', 'Imagenes', 'Audio', 'Exportaciones', 'Temporales']) fs.mkdirSync(path.join(projectDir(root, id), sub), { recursive: true });
  const prefs = require('./direct-narrator.cjs').preferences(root);
  Object.assign(project.settings.transitions, { narratorVoice: prefs.voice, narratorSpeed: prefs.speed });
  return write(root, project);
}

function getProject(root, id) { return read(root, id); }

function quarantinedImage(img){return Boolean(img?.source?.visualRejected||['review-search','reserve-search'].includes(img?.source?.slotOrigin)||img?.source?.visualCheck?.status==='mismatch');}
function invalidateVisualContext(project, ids){
 const pack=require('./direct-image-pack.cjs'), selected=new Set(ids);
 for(const s of project.sections.filter(s=>selected.has(s.id))){
  if(!s.take)continue;
  const row=pack.requirements(project).find(x=>x.sectionId===s.id),stale=new Set();
  for(const id of new Set([...(s.imageIds||[]),...s.layouts.map(l=>l.imageId).filter(Boolean)])){
   const img=project.images.find(i=>i.id===id);
   if(img?.source?.slotOrigin==='verified-search'&&!row?.slots.some(t=>t.kind==='image'&&pack.validSearchPhoto(project,s,t,img)))stale.add(id);
  }
  if(stale.size){
   s.imageIds=s.imageIds.filter(id=>!stale.has(id));
   s.layouts=s.layouts.map(l=>stale.has(l.imageId)?{...l,layout:'A',imageId:null,source:'auto',reason:'Falta imagen · contexto actualizado',crop:null}:l);
   s.steps.imagenes=null;syncApproved(s);s.preview=null;
  }
  if(s.visualSearch){
   for(const [order,e] of Object.entries(s.visualSearch.entries||{})){
    const t=row?.slots.find(t=>t.kind==='image'&&t.order===Number(order));
    if(!t||!pack.entryFor(project,s,t)){delete s.visualSearch.entries[order];s.steps.imagenes=null;syncApproved(s);}
   }
  }
 }
}

function renameProject(root, { id, title }) {
  const project = read(root, id);
  const clean = text(title, 120).trim();
  if (!clean) throw Error('El título no puede quedar vacío');
  const changed=clean!==project.title;project.title = clean;
  if(changed)invalidateVisualContext(project,project.sections.map(s=>s.id));
  if (!project.youtube.title || project.youtube.title === project.title) project.youtube.title = clean;
  return write(root, project);
}

function deleteProject(root, { id, confirm }) {
  const project = read(root, id);
  if (confirm !== project.title) throw Error('Escribe el título exacto del proyecto para confirmar');
  fs.rmSync(projectDir(root, id), { recursive: true, force: true });
  return true;
}

// ── Guion y secciones ───────────────────────────────────────────────────────
function importScript(root, { id, text: input, source, mode = 'replace', at }) {
  const project = read(root, id);
  const parsed = scripts.parseSections(input);
  if (!parsed.length) throw Error('El texto está vacío');
  const created = parsed.flatMap(item => splitParts({ ...item, title: scripts.chapterTitle(item.title, input) })).map((item, index) => newSection(item, index));
  if (mode === 'replace') {
    if (project.sections.some(s => s.take)) throw Error('Hay secciones grabadas. Usa «Añadir al final» o elimina antes las grabaciones');
    project.sections = created;
    project.script = { source: source || null, importedAt: now() };
  } else if (mode === 'append-text' && at) {
    const section = project.sections.find(s => s.id === at);
    if (!section) throw Error('Sección no encontrada');
    section.text = [section.text, parsed.map(p => p.text).join('\n\n')].filter(Boolean).join('\n\n');
    invalidateVisualContext(project,[section.id]);
  } else {
    project.sections.push(...created);
  }
  renumber(project);
  return write(root, project);
}

function renumber(project) {
  let n = 0;
  project.sections.forEach((section, i) => {
    // Las subsecciones comparten el número de su sección.
    if (!section.intro && !sameGroup(section, project.sections[i - 1])) n++;
    section.number = section.intro ? 0 : n;
  });
}

function section(project, sectionId) {
  const found = project.sections.find(s => s.id === sectionId);
  if (!found) throw Error('Sección no encontrada');
  return found;
}

function normalizeLayouts(list, duration) {
  if (!Array.isArray(list)) throw Error('Composición inválida');
  const end = duration || Infinity;
  const items = list.slice(0, 600).map(item => ({
    id: store.safeId(item.id) ? item.id : uid(),
    start: frame(item.start), end: frame(Math.min(Number(item.end) || 0, end)),
    layout: pick(item.layout, LAYOUTS, 'A'), side: pick(item.side, SIDES, 'left'), corner: pick(item.corner, CORNERS, 'br'),
    scale: clamp(item.scale, 0.3, 1.25, 1), offsetX: clamp(item.offsetX, -0.5, 0.5, 0), offsetY: clamp(item.offsetY, -0.5, 0.5, 0),
    imageId: store.safeId(item.imageId) ? item.imageId : null, background: pick(item.background, ['', ...BACKGROUNDS], ''),
    zoom: item.zoom === false ? false : true, source: item.source === 'auto' ? 'auto' : 'manual', reason: text(item.reason, 160),
    effect: pick(item.effect, EFFECTS, 'aparecer'), punch: clamp(item.punch, 1, 1.5, 1),
    crop: cleanCrop(item.crop), intensity: pick(item.intensity, INTENSITIES, 'normal'), ...(store.safeId(item.autoId) ? { autoId: item.autoId } : {}),
    ...(HEX(item.duo1) ? { duo1: HEX(item.duo1) } : {}), ...(HEX(item.duo2) ? { duo2: HEX(item.duo2) } : {}), ...(item.mute === true ? { mute: true } : {}), ...(item.rhythm === true ? { rhythm: true } : {}),
    ...(EMOTIONS.includes(item.emotion) ? { emotion: item.emotion } : {}), ...(/^[0-9]{1,1500}$/.test(String(item.voice || '')) ? { voice: String(item.voice) } : {}),
    ...(item.composed === true || item.composed === 'aprox' ? { composed: item.composed } : {}), ...(item.scene ? { scene: require('./semi-director.cjs').clean(item.scene) } : {})
  })).filter(item => item.end - item.start >= FRAME * 15).sort((a, b) => a.start - b.start);
  for (let i = 1; i < items.length; i++) if (items[i].start < items[i - 1].end) items[i].start = items[i - 1].end;
  return items.filter(item => item.end - item.start >= FRAME * 15);
}

function updateSection(root, { id, sectionId, patch = {} }) {
  const project = read(root, id);
  const s = section(project, sectionId);
  const oldContext=[s.title,s.part?.title,s.text];
  const before = Object.fromEntries(Object.values(STEP_FIELDS).flat().map(k => [k, JSON.stringify(s[k] ?? null)]));
  if (patch.title !== undefined) {
    // El título es de la sección: se aplica a todas sus subsecciones.
    s.title = text(patch.title, 140).trim() || s.title;
    for (const other of project.sections) if (sameGroup(other, s)) other.title = s.title;
  }
  if (patch.partTitle !== undefined && s.part) s.part.title = text(patch.partTitle, 140).trim();
  if (patch.text !== undefined) s.text = text(patch.text, 200000);
  if (patch.layouts !== undefined) {
    s.layouts = normalizeLayouts(patch.layouts, s.take?.duration).map(l=>quarantinedImage(project.images.find(i=>i.id===l.imageId))?{...l,imageId:null,layout:'A',source:'auto',reason:'Falta imagen · recurso no confirmado'}:l);
    // Cada foto automática recibe su composición según su forma y lo que tiene (sin tapar texto ni caras).
    const manual=new Map(s.layouts.filter(l=>l.source==='manual').map(l=>[l.id,l]));
    s.layouts = compose().gentleEffects(compose().composeList(project.images, s.layouts).layouts).layouts.map(l=>manual.get(l.id)||l);
  }
  if (patch.imageIds !== undefined) s.imageIds = [...new Set((patch.imageIds || []).filter(x => project.images.some(i => i.id === x&&!quarantinedImage(i))))];
  if(patch.imageIds!==undefined||patch.layouts!==undefined){const attached=new Set([...s.imageIds,...s.layouts.map(l=>l.imageId)]);s.autoImages=(s.autoImages||[]).filter(a=>!a.imageId||attached.has(a.imageId));}
  if (patch.transition) {
    const t = { ...s.transition, ...patch.transition };
    s.transition = { enabled: t.enabled !== false, style: pick(t.style, TRANSITION_STYLES, 'auto'), duration: clamp(t.duration, 2, 10, 4),
      narrator: t.narrator !== false, music: pick(t.music, ['trailer', 'ninguna'], 'trailer'), narration: s.transition.narration || null,
      title: text(t.title, 140), sound: pick(t.sound, SOUNDS, 'impacto'), volume: clamp(t.volume, 0, 1.5, 0.8),
      image: t.image === 'none' || (t.image && project.images.some(i => i.id === t.image&&!quarantinedImage(i))) ? t.image : 'auto' };
  }
  if (patch.audio) {
    const a = { ...s.audio, ...patch.audio };
    s.audio = { musicId: a.musicId && project.audio.some(x => x.id === a.musicId) ? a.musicId : null,
      mood: pick(a.mood, ['auto', 'ninguna', ...MOODS], 'auto'), volume: a.volume === null || a.volume === '' ? null : clamp(a.volume, 0, 1, null) };
  }
  if (patch.cuts !== undefined) {
    if (!Array.isArray(patch.cuts)) throw Error('Cortes inválidos');
    const end = s.take?.duration || 0;
    s.cuts = patch.cuts.slice(0, 2000).map(c => ({ id: store.safeId(c.id) ? c.id : uid(), start: frame(Math.min(end, c.start)), end: frame(Math.min(end, c.end)),
      reason: text(c.reason, 160), enabled: c.enabled !== false && c.deleted !== true, auto: c.auto === true, ...(c.deleted === true ? { deleted: true } : {}),
      ...(CUT_KINDS.includes(c.kind) ? { kind: c.kind } : {}), ...(c.suggested === true ? { suggested: true } : {}), ...(c.moved === true ? { moved: true } : {}) })).filter(c => c.end - c.start >= FRAME * 3).sort((a, b) => a.start - b.start);
  }
  if (patch.ctas !== undefined) {
    if (!Array.isArray(patch.ctas)) throw Error('Llamados inválidos');
    s.ctas = patch.ctas.slice(0, 50).map(c => ({ id: store.safeId(c.id) ? c.id : 'manual-' + uid(), type: pick(c.type, ['suscribir', 'like', 'comentar'], 'suscribir'),
      start: clamp(c.start, 0, s.take?.duration || 7200, 0), text: text(c.text, 140) }));
  }
  // Voz de esta sección: 'auto' usa la del proyecto.
  if (patch.voice !== undefined) s.voice = pick(patch.voice, ['auto', 'original', 'natural', 'locutor', 'limpia', 'podcast', 'exterior'], 'auto');
  if (patch.reactions !== undefined) {
    const C=require('./channel-library.cjs'), beforeDuplicates=C.duplicates(project),prior=s.reactions||[];
    s.reactions=normalizeReactions(patch.reactions,s.take?.duration,project);
    const duplicates=C.duplicates(project);
    if(duplicates.length>beforeDuplicates.length||duplicates.some(d=>!beforeDuplicates.some(b=>b.key===d.key&&b.sectionId===d.sectionId&&b.reactionId===d.reactionId)))throw Error('Meme repetido en este video: '+(duplicates[0]?.name||'recurso')+'. Elige otro o quita su uso anterior.');
    for(const r of prior.filter(r=>r.source==='manual'&&r.clipId&&r.contextQuote&&!s.reactions.some(x=>x.id===r.id&&x.enabled!==false))){try{C.event(root,{type:'rejected',clipId:r.clipId,projectId:id,projectTitle:project.title,sectionId:s.id,start:r.start,context:require('./meme-learning.cjs').context({quote:r.contextQuote,title:s.title,emotion:r.contextEmotion}),key:id+'|'+r.id+'|removed'});}catch{}}
  }
  if (patch.ctaOff !== undefined) s.ctaOff = (Array.isArray(patch.ctaOff) ? patch.ctaOff : []).map(x => text(x, 120)).slice(0, 200);
  if (patch.transcript !== undefined) {
    if (!s.take || patch.transcript?.takeId !== s.take.id) throw Error('La toma cambió. Vuelve a transcribir.');
    s.transcript = { takeId: s.take.id, words: normalizeWords(patch.transcript.words, s.take.duration), edited: true, engine: s.transcript?.engine || 'manual' };
  }
  // Cambiar algo de un paso aprobado le quita el ✅ (para que no se olvide revisarlo).
  s.steps ||= { limpiar: null, imagenes: null, extras: null };
  for (const [k, fields] of Object.entries(STEP_FIELDS)) if (s.steps[k] && fields.some(f => JSON.stringify(s[f] ?? null) !== before[f])) s.steps[k] = null;
  if(oldContext[0]!==s.title||oldContext[1]!==s.part?.title||oldContext[2]!==s.text||patch.transcript!==undefined)invalidateVisualContext(project,oldContext[0]!==s.title?project.sections.filter(z=>z.id===s.id||sameGroup(z,s)).map(z=>z.id):[s.id]);
  syncApproved(s);
  if(project.memeMontage){const M=require('./meme-montage.cjs');M.refreshCoverage(project,require('./direct-clips.cjs').list(root));}
  return write(root, project);
}

function normalizeWords(words, duration = 7200) {
  if (!Array.isArray(words)) throw Error('Transcripción inválida');
  return words.slice(0, 40000).map(w => ({ start: clamp(w.start, 0, duration, 0), end: clamp(w.end, 0, duration, 0), text: text(w.text, 80).trim() }))
    .filter(w => w.text && w.end > w.start).sort((a, b) => a.start - b.start);
}

function addSection(root, { id, after, title, text: body }) {
  const project = read(root, id);
  const created = newSection({ title, text: body }, project.sections.length);
  const index = after ? project.sections.findIndex(s => s.id === after) + 1 : project.sections.length;
  project.sections.splice(index > 0 ? index : project.sections.length, 0, created);
  renumber(project);
  return write(root, project);
}

function removeSection(root, { id, sectionId, confirm }) {
  const project = read(root, id);
  const s = section(project, sectionId);
  if (s.take && confirm !== true) throw Error('La sección tiene una grabación. Confirma para eliminarla');
  project.sections = project.sections.filter(x => x.id !== sectionId);
  renumber(project);
  write(root, project);
  if (s.take) removeTakeFiles(root, project.id, s.take);
  return project;
}

function moveSection(root, { id, sectionId, delta }) {
  const project = read(root, id);
  const from = project.sections.findIndex(s => s.id === sectionId);
  const to = from + Math.sign(Number(delta) || 0);
  if (from < 0 || to < 0 || to >= project.sections.length) return project;
  const [item] = project.sections.splice(from, 1);
  project.sections.splice(to, 0, item);
  renumber(project);
  return write(root, project);
}

function saveSettings(root, { id, settings = {}, youtube }) {
  const project = read(root, id);
  const s = project.settings;
  if(settings.scriptBudget){const b={...s.scriptBudget,...settings.scriptBudget};s.scriptBudget={minutes:clamp(b.minutes,3,30,8),wpm:clamp(b.wpm,100,220,150),overhead:clamp(b.overhead,0,Math.min(180,b.minutes*60-60),50)};}
  if(settings.editorialProfile!==undefined)s.editorialProfile=pick(settings.editorialProfile,['auto',...Object.keys(require('../renderer/direct-profiles.js').profiles)],'auto');
  if (settings.background) s.background = { style: pick(settings.background.style, BACKGROUNDS, s.background.style),
    imageId: settings.background.imageId && project.images.some(i => i.id === settings.background.imageId&&!quarantinedImage(i)) ? settings.background.imageId : null };
  if (settings.subtitles) {
    const x = { ...s.subtitles, ...settings.subtitles };
    s.subtitles = { enabled: x.enabled !== false, burn: x.burn === true, style: pick(x.style, SUB_STYLES, 'impacto'), size: clamp(x.size, 30, 96, 58),
      position: pick(x.position, ['bottom', 'middle', 'top'], 'bottom'), highlight: x.highlight !== false };
  }
  // Volumen de los sonidos de los efectos de foto (1 = el de fábrica, ya bajo la voz).
  if (settings.photoFx) s.photoFx = { volume: clamp({ ...s.photoFx, ...settings.photoFx }.volume, 0, 2, 1) };
  if (settings.music) {
    const x = { ...s.music, ...settings.music };
    s.music = { enabled: false, volume: clamp(x.volume, 0, 1, 0.22), ducking: x.ducking !== false, defaultMood: pick(x.defaultMood, MOODS, 'epica'),
      transitionEnabled: x.transitionEnabled !== false, transitionVolume: clamp(x.transitionVolume, 0, 1, 0.25) };
  }
  if (settings.transitions) {
    const t = { ...s.transitions, ...settings.transitions };
    s.transitions = { narratorVoice: t.narratorVoice, narratorSpeed: t.narratorSpeed, enabled: t.enabled !== false, duration: clamp(t.duration, 2, 10, 4), narrator: t.narrator !== false, tone: pick(t.tone, ['grave', 'documental', 'trailer'], 'grave'), cardStyle:pick(t.cardStyle,['auto','electric','manga','epic','neon'],'auto'),cardIntensity:clamp(t.cardIntensity,0,100,75),cardPhoto:t.cardPhoto!==false };
  }
  if (settings.voice) { const x = { ...s.voice, ...settings.voice }; s.voice = { gain: clamp(x.gain, 0.3, 3, 1), profile: pick(x.profile, ['original', 'natural', 'locutor', 'limpia', 'podcast', 'exterior'], 'natural'), enhance: x.enhance !== false }; }
  if (settings.autopilot) { const x = { ...s.autopilot, ...settings.autopilot }; s.autopilot = { enabled: x.enabled === true, export: x.export !== false, publish: x.publish === true, images: x.images !== false, cuts: x.cuts !== false, transcribe: x.transcribe === true }; }
  if (settings.cta) { const x = { ...s.cta, ...settings.cta }; s.cta = { enabled: x.enabled !== false, reminders: x.reminders !== false, endscreen: x.endscreen !== false, endscreenDuration: clamp(x.endscreenDuration, 5, 20, 20), every: pick(Number(x.every), [2, 3, 4], 3),
    endscreenImage: x.endscreenImage === 'estadio' || x.endscreenImage === 'auto' || (store.safeId(x.endscreenImage)&&project.images.some(i=>i.id===x.endscreenImage&&!quarantinedImage(i))) ? x.endscreenImage : 'auto' }; }
  if (settings.clips) {
    const ref = c => c && /^[a-f0-9]{16}$/.test(c.id) && /^Recursos\/Directos\/Clips\/(intro|ending)\/[a-f0-9]{16}\.mp4$/.test(c.file) && Number(c.duration) > 0
      ? { id: c.id, name: text(c.name, 80), file: c.file, duration: clamp(c.duration, 0.2, 120, 5), hasAudio: c.hasAudio === true } : null;
    const x = { ...(s.clips || {}), ...settings.clips };
    s.clips = { intro: ref(x.intro), ending: ref(x.ending), introAudio: x.introAudio === true };
  }
  if (settings.silence) s.silence = { mode: pick(settings.silence.mode, ['suave', 'normal', 'fuerte'], 'normal') };
  if (settings.rhythm) s.rhythm = { seconds: pick(Number(settings.rhythm.seconds), [3, 4, 5], 4) };
  if (settings.recording) { const x = { ...s.recording, ...settings.recording }; s.recording = { continuous: x.continuous !== false, autoStop: x.autoStop === true }; }
  if (youtube) {
    project.youtube = { ...project.youtube, title: text(youtube.title ?? project.youtube.title, 100).trim(),
      description: text(youtube.description ?? project.youtube.description, 5000).replace(/[<>]/g, ''),
      privacy: pick(youtube.privacy, ['private', 'unlisted', 'public'], project.youtube.privacy || 'private'),
      tags: Array.isArray(youtube.tags) ? youtube.tags.map(t => text(t, 60).trim()).filter(Boolean).slice(0, 30) : project.youtube.tags,
      madeForKids: youtube.madeForKids === true, thumbnail: youtube.thumbnail === null ? null : project.youtube.thumbnail || null,
      comment: youtube.comment !== undefined ? text(youtube.comment, 500).trim() : project.youtube.comment || '',
      publishAt: youtube.publishAt !== undefined ? futureDate(youtube.publishAt) : project.youtube.publishAt || null };
  }
  return write(root, project);
}

function futureDate(value) {
  if (!value) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw Error('Fecha de publicación inválida');
  if (time < Date.now() + 15 * 60000) throw Error('Programa la publicación al menos 15 minutos en el futuro');
  return new Date(time).toISOString();
}

// ── Espacio en disco ────────────────────────────────────────────────────────
function storageInfo(root) {
  let free = null, total = null;
  try {
    const stat = fs.statfsSync(base(root));
    free = stat.bavail * stat.bsize;
    total = stat.blocks * stat.bsize;
  } catch { /* sistema sin statfs */ }
  return { root: base(root), free, total, low: free !== null && free < LOW_FREE, critical: free !== null && free < MIN_FREE };
}

function ensureSpace(root, needed = MIN_FREE) {
  const info = storageInfo(root);
  if (info.free !== null && info.free < needed) {
    throw Error('Queda poco espacio en el disco (' + Math.round(info.free / 1048576) + ' MB). Libera espacio antes de continuar.');
  }
  return info;
}

// ── Tomas: una sola toma activa por sección ─────────────────────────────────
function tempDir(root, id, takeId) { return path.join(projectDir(root, id), 'Temporales', validId(takeId, 'toma')); }
function draftOf(root, id, takeId) { return store.readJSON(path.join(tempDir(root, id, takeId), 'toma.json')); }

/** Guarda la locución del narrador generada para la transición de una sección. */
function setNarration(root, { id, sectionId, narration }) {
  const project = read(root, id);
  const s = section(project, sectionId);
  s.transition.narration = narration ? { text: text(narration.text, 200), hash: String(narration.hash || '').slice(0, 64), voice: String(narration.voice || '').slice(0, 60),
    duration: frame(narration.duration) } : null;
  write(root, project);
  return project;
}

function beginTake(root, { id, sectionId, mic = '', native = false }) {
  const project = read(root, id);
  section(project, sectionId);
  ensureSpace(root);
  const takeId = uid();
  // El micrófono se guarda para que el corte inteligente aprenda por separado con cada uno.
  const draft = { id: takeId, projectId: id, sectionId, at: now(), chunks: 0, bytes: 0, mic: text(mic, 120), ...(native ? { capture: 'native-v1' } : {}) };
  store.atomic(path.join(tempDir(root, id, takeId), 'toma.json'), draft);
  return draft;
}

function appendTake(root, { id, takeId, sequence, data }) {
  const dir = tempDir(root, id, takeId);
  const draft = draftOf(root, id, takeId);
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw Error('Fragmento inválido');
  if (sequence < draft.chunks) return draft.chunks;
  if (sequence !== draft.chunks || typeof data !== 'string' || data.length > 40 * 1024 * 1024) throw Error('Fragmento inválido');
  const buffer = Buffer.from(data, 'base64');
  if (!buffer.length) throw Error('Fragmento vacío');
  const file = path.join(dir, 'toma.webm');
  const handle = fs.openSync(file, fs.existsSync(file) ? 'r+' : 'w');
  try {
    let written = 0;
    while (written < buffer.length) written += fs.writeSync(handle, buffer, written, buffer.length - written, draft.bytes + written);
    fs.ftruncateSync(handle, draft.bytes + buffer.length);
    fs.fsyncSync(handle);
  } finally { fs.closeSync(handle); }
  draft.bytes += buffer.length;
  draft.chunks++;
  store.atomic(path.join(dir, 'toma.json'), draft);
  return draft.chunks;
}

// El IPC de la grabación real escribe binario de forma asíncrona, pero conserva
// el mismo contrato durable (secuencia, fsync y diario atómico) de las tomas.
const takeWrites = new Map();
function appendTakeAsync(root, { id, takeId, sequence, data }) {
  const dir = tempDir(root, id, takeId);
  const previous = takeWrites.get(dir) || Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    const meta = path.join(dir, 'toma.json');
    const draft = JSON.parse(await fs.promises.readFile(meta, 'utf8'));
    if (!Number.isSafeInteger(sequence) || sequence < 0) throw Error('Fragmento inválido');
    if (sequence < draft.chunks) return draft.chunks;
    const buffer = typeof data === 'string' && data.length <= 40 * 1024 * 1024 ? Buffer.from(data, 'base64')
      : data instanceof ArrayBuffer ? Buffer.from(data) : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : null;
    if (sequence !== draft.chunks || !buffer?.length || buffer.length > 30 * 1024 * 1024 || draft.indexed) throw Error('Fragmento inválido');
    if (sequence % 15 === 0) ensureSpace(root);
    const file = path.join(dir, 'toma.webm');
    let handle;
    try { handle = await fs.promises.open(file, 'r+'); }
    catch (e) { if (e.code !== 'ENOENT' || draft.bytes) throw e; handle = await fs.promises.open(file, 'wx'); }
    try {
      let written = 0;
      while (written < buffer.length) {
        const { bytesWritten } = await handle.write(buffer, written, buffer.length - written, draft.bytes + written);
        if (!bytesWritten) throw Error('El disco no escribió el fragmento');
        written += bytesWritten;
      }
      await handle.truncate(draft.bytes + buffer.length);
      await handle.sync();
    } finally { await handle.close(); }
    draft.bytes += buffer.length; draft.chunks++;
    const temp = meta + '.append.tmp';
    await fs.promises.writeFile(temp, JSON.stringify(draft, null, 2), 'utf8');
    await fs.promises.rename(temp, meta);
    return draft.chunks;
  });
  takeWrites.set(dir, task);
  return task.finally(() => { if (takeWrites.get(dir) === task) takeWrites.delete(dir); });
}

function pendingTakes(root, id) {
  const dir = path.join(projectDir(root, id), 'Temporales');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (!e.isDirectory() || !store.safeId(e.name)) return [];
    try {
      const draft = draftOf(root, id, e.name);
      const size = fs.statSync(path.join(dir, e.name, 'toma.webm')).size;
      return size >= 100 ? [{ ...draft, size }] : [];
    } catch { return []; }
  }).sort((a, b) => b.at.localeCompare(a.at));
}

function takeFile(root, id, takeId) { return path.join(tempDir(root, id, takeId), 'toma.webm'); }


function markInterrupted(root, { id, takeId, interrupted }) {
  if (!interrupted) return;
  const dir = tempDir(root, id, takeId);
  // Separado del diario de fragmentos: una escritura que aún se está
  // confirmando no puede borrar el marcador de interrupción.
  const marker = path.join(dir, 'interrumpida.json');
  if (fs.existsSync(marker)) return;
  if (!fs.existsSync(path.join(dir, 'toma.json'))) return;
  store.atomic(marker, { reason: text(interrupted, 300) });
}

async function inspectTake(root, { id, takeId, interrupted = '', analyze = false }, media = require('./media.cjs')) {
  markInterrupted(root, { id, takeId, interrupted });
  await takeWrites.get(tempDir(root,id,takeId));
  const file = takeFile(root, id, takeId);
  if (!fs.existsSync(file)) throw Error('La toma no llegó al disco');
  const info = await media.probe(file);
  const ok = info.width > 0 && info.height > 0 && info.hasAudio && info.duration >= 0.5;
  const draft = draftOf(root, id, takeId), stat = fs.statSync(file);
  const strict = draft.capture === 'native-v1';
  let quality = null;
  if (ok && (strict || analyze)) {
    const signature = stat.size + '|' + stat.mtimeMs;
    quality = draft.qualitySignature === signature && draft.quality?.version === 2 ? draft.quality
      : await require('./direct-quality.cjs').analyze(file, media, { duration: info.duration, strict });
    const marker = path.join(tempDir(root, id, takeId), 'interrumpida.json');
    const reason = text(interrupted || draft.interrupted || (fs.existsSync(marker) ? store.readJSON(marker).reason : ''), 300);
    if (reason && !quality.issues.some(i => i.kind === 'interrumpida')) {
      quality = { ...quality, ok: false, issueCount: quality.issueCount + 1,
        issues: [...quality.issues, { kind: 'interrumpida', start: info.duration, end: info.duration }] };
    }
    store.atomic(path.join(tempDir(root, id, takeId), 'toma.json'), { ...draft, interrupted: reason, quality, qualitySignature: signature });
  }
  // Semilargos: un salto pequeño se avisa, pero decides tú. Solo se rechaza una toma sin imagen o sin sonido.
  const yours = read(root, id).format === 'semilargo';
  return { ...info, ok, size: stat.size, quality, strict, approvable: ok && (!strict || yours || quality?.ok === true) };
}

async function analyzeActive(root, { id, sectionId }, media = require('./media.cjs')) {
  const s = section(read(root, id), sectionId);
  if (!s.take) throw Error('No hay toma activa');
  const file = resolveFile(root, id, s.take.original);
  const info = await media.probe(file);
  const quality = await require('./direct-quality.cjs').analyze(file, media, { duration: info.duration });
  const project = read(root, id), current = section(project, sectionId);
  if (current.take?.id !== s.take.id) throw Error('La toma cambió durante el análisis');
  // Diagnóstico de anteriores: no modifica el archivo, cortes ni aprobación.
  current.take.quality = quality;
  write(root, project);
  return quality;
}

/**
 * El WebM de MediaRecorder no trae duración ni índice, y el reproductor no
 * permite adelantarlo bien. Se reescribe sin recodificar (copia de flujos) con
 * índice; si algo falla se conserva el archivo tal como se grabó.
 */
async function indexTake(root, { id, takeId }, media = require('./media.cjs')) {
  await takeWrites.get(tempDir(root,id,takeId));
  const file = takeFile(root, id, takeId);
  if (!fs.existsSync(file)) return false;
  if (draftOf(root, id, takeId).indexed) return true;
  const temp = file + '.indexado.webm';
  try {
    // H.264 (tarjeta de video) no cabe en WebM: mismo archivo con contenedor Matroska.
    const codec = (await media.command(media.toolPath('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file])).stdout.trim();
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-c', 'copy', '-f', /^h264/.test(codec) ? 'matroska' : 'webm', temp]);
    const before = await media.probe(file), after = await media.probe(temp);
    if (!(after.width > 0 && after.hasAudio === before.hasAudio && after.duration >= before.duration - 0.5)) throw Error('Índice incompleto');
    fs.renameSync(temp, file);
    const draft = draftOf(root, id, takeId);
    store.atomic(path.join(tempDir(root, id, takeId), 'toma.json'), { ...draft, bytes: fs.statSync(file).size, indexed: true });
    return true;
  } catch {
    fs.rmSync(temp, { force: true });
    return false;
  }
}

function discardTake(root, { id, takeId }) {
  fs.rmSync(tempDir(root, id, takeId), { recursive: true, force: true });
  return true;
}

function removeTakeFiles(root, id, take) {
  for (const rel of [take.original, take.master, take.wide]) {
    if (!rel) continue;
    try { fs.rmSync(resolveFile(root, id, rel), { force: true }); } catch { /* ya no existe */ }
  }
}

/**
 * Sustituye la toma de la sección de forma segura:
 * 1) verifica la toma nueva, 2) la copia a su carpeta definitiva y comprueba el tamaño,
 * 3) actualiza el proyecto de forma atómica y 4) solo entonces borra la toma anterior.
 */
async function commitTake(root, { id, takeId, prompter = null }, media = require('./media.cjs')) {
  const draft = draftOf(root, id, takeId);
  const info = await inspectTake(root, { id, takeId }, media);
  if (!info.ok) throw Error('La toma no tiene suficiente imagen y sonido. Vuelve a grabarla');
  if (!info.approvable) throw Error('No se aprobó: ' + require('./direct-quality.cjs').message(info.quality) + '. Usa «Bueno hasta aquí» o vuelve a grabar.');
  const source = takeFile(root, id, takeId);
  const relative = 'Tomas/' + validId(draft.sectionId, 'sección') + '/' + takeId + '.webm';
  const destination = resolveFile(root, id, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const partial = destination + '.parcial';
  fs.copyFileSync(source, partial);
  const copied = fs.statSync(partial).size;
  if (copied !== fs.statSync(source).size) { fs.rmSync(partial, { force: true }); throw Error('La copia de la toma no se completó'); }
  fs.renameSync(partial, destination);
  const project = read(root, id);
  const target = section(project, draft.sectionId);
  const previous = target.take;
  // Una toma nueva deshace la aprobación de su sección (hay que revisarla otra vez).
  target.approved = null;
  target.steps = { limpiar: null, imagenes: null, extras: null };
  target.take = { id: takeId, original: relative, master: null, duration: frame(info.duration), width: info.width, height: info.height,
    size: copied, recordedAt: draft.at, mic: draft.mic || '', ...(info.quality ? { quality: info.quality, capture: draft.capture } : {}),
    // Registro del teleprompter [segundo, palabra]: ubica las fotos del guion sin transcribir.
    ...(Array.isArray(prompter) && prompter.length > 2 ? { prompter: prompter.slice(0, 8000).filter(p => Array.isArray(p) && p.length === 2).map(([t, w]) => [Math.round(Math.max(0, Number(t) || 0) * 10) / 10, Math.max(0, Math.round(Number(w) || 0))]) } : {}) };
  if (target.transcript?.takeId !== takeId) target.transcript = null;
  target.cuts = [];
  target.ctaOff = [];
  target.auto = null;
  target.layouts = target.layouts.length ? normalizeLayouts(target.layouts.map(l => ({ ...l })), target.take.duration) : [];
  if (target.layouts.length) target.layouts.at(-1).end = target.take.duration;
  invalidateVisualContext(project,[target.id]);
  write(root, project);
  if (previous && previous.id !== takeId) removeTakeFiles(root, id, previous);
  discardTake(root, { id, takeId });
  return { project, sectionId: draft.sectionId, take: target.take };
}

// ── Continuar una toma desde un punto («Bueno hasta aquí») ──────────────────
// La parte buena (hasta el corte) y la continuación se unen con un fundido
// corto en un borrador nuevo. Nada se borra hasta que la unión se verifica, y
// la toma activa solo se sustituye al guardar, como cualquier otra toma.
const SPLICE_FADE = 0.25;

function spliceSource(root, id, source) {
  if (source?.kind === 'draft') {
    const draft = draftOf(root, id, source.takeId);
    const file = takeFile(root, id, source.takeId);
    if (!fs.existsSync(file)) throw Error('La toma de referencia ya no existe');
    return { file, sectionId: draft.sectionId };
  }
  if (source?.kind === 'active') {
    const s = section(read(root, id), source.sectionId);
    if (!s.take) throw Error('La sección no tiene toma activa');
    return { file: resolveFile(root, id, s.take.original), sectionId: s.id };
  }
  throw Error('Origen de la toma inválido');
}

function spliceFile(root, id, source) { return spliceSource(root, id, source).file; }

/** Ajusta el corte a la pausa de voz más cercana (sin cortar a media palabra). */
function snapToPause(at, silences, fade = SPLICE_FADE) {
  const inside = silences.find(x => x.start <= at && x.end >= at);
  if (inside) return Math.max(at, inside.start + Math.min(fade, (inside.end - inside.start) / 2));
  const before = silences.filter(x => x.end <= at + 0.05).at(-1);
  if (before) return before.start + Math.min(fade, (before.end - before.start) / 2);
  return at;
}

async function resumePoint(root, { id, source, at }, media = require('./media.cjs')) {
  const { file } = spliceSource(root, id, source);
  const info = await media.probe(file);
  if (!info.duration) throw Error('No se pudo leer la duración de la toma');
  const wanted = Math.max(1, Math.min(info.duration, Number(at) || 0));
  const from = Math.max(0, wanted - 2.5);
  const r = await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-nostats', '-ss', from.toFixed(3), '-t', (wanted + 0.3 - from).toFixed(3), '-i', file,
    '-vn', '-af', 'silencedetect=noise=-35dB:d=0.12', '-f', 'null', process.platform === 'win32' ? 'NUL' : '-']);
  const starts = [...r.stderr.matchAll(/silence_start:\s*(-?[0-9.]+)/g)].map(m => Math.max(0, Number(m[1])) + from);
  const ends = [...r.stderr.matchAll(/silence_end:\s*([0-9.]+)/g)].map(m => Number(m[1]) + from);
  const silences = starts.map((start, i) => ({ start, end: ends[i] ?? wanted + 0.3 }));
  const cut = frame(Math.max(1, Math.min(info.duration, snapToPause(wanted, silences))));
  return { cut, wanted: frame(wanted), duration: frame(info.duration), snapped: Math.abs(cut - wanted) > 0.02 };
}

async function joinTake(root, { id, source, cut, takeId }, media = require('./media.cjs')) {
  const base = spliceSource(root, id, source);
  const continuation = draftOf(root, id, takeId);
  if (continuation.sectionId !== base.sectionId) throw Error('La continuación es de otra sección');
  const next = await inspectTake(root, { id, takeId }, media);
  if (!next.approvable) throw Error('La continuación no cumple el control de calidad. Repítela.');
  const info = await media.probe(base.file);
  const c = Math.max(SPLICE_FADE + 0.5, Math.min(info.duration, Number(cut) || 0));
  const strict = continuation.capture === 'native-v1';
  // La porción conservada también debe ser fluida antes de normalizar con fps.
  if (strict) {
    const report = await require('./direct-quality.cjs').analyze(base.file, media, { duration: info.duration, until: c, strict: true });
    if (!report.ok)
      throw Error('La parte conservada tiene problemas de fluidez antes del corte. Marca un punto anterior o repite la toma.');
  }
  const W = strict ? 1080 : info.width || 1080, H = strict ? 1080 : info.height || 1080, D = SPLICE_FADE;
  const joined = beginTake(root, { id, sectionId: base.sectionId, native: strict });
  const out = takeFile(root, id, joined.id);
  const partial = out + '.parcial.webm';
  const prep = ',fps=30,scale=' + W + ':' + H + (strict ? ':force_original_aspect_ratio=increase,crop=' + W + ':' + H : '') + ',setsar=1,format=yuv420p';
  const graph = '[0:v]trim=end=' + c.toFixed(3) + ',setpts=PTS-STARTPTS' + prep + '[a];' +
    '[1:v]setpts=PTS-STARTPTS' + prep + '[b];' +
    '[a][b]xfade=transition=fade:duration=' + D + ':offset=' + (c - D).toFixed(3) + '[v];' +
    '[0:a]atrim=end=' + c.toFixed(3) + ',asetpts=PTS-STARTPTS,aresample=48000[x];' +
    '[1:a]asetpts=PTS-STARTPTS,aresample=48000[y];[x][y]acrossfade=d=' + D + ':c1=tri:c2=tri[au]';
  try {
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', base.file, '-i', takeFile(root, id, takeId),
      '-filter_complex', graph, '-map', '[v]', '-map', '[au]', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', String(Math.min(16, require('node:os').cpus().length)), '-slices', '4', '-b:v', '7M',
      '-c:a', 'libopus', '-b:a', '160k', '-f', 'webm', partial]);
    fs.renameSync(partial, out);
    const result = await inspectTake(root, { id, takeId: joined.id }, media);
    if (!result.approvable) throw Error('La unión no pasó el control de calidad');
    const draft = { ...draftOf(root, id, joined.id), indexed: true, chunks: 1, bytes: result.size, joined: { cut: frame(c), from: source.kind } };
    store.atomic(path.join(tempDir(root, id, joined.id), 'toma.json'), draft);
    discardTake(root, { id, takeId });
    return { ...draft, duration: result.duration, size: result.size, cut: frame(c) };
  } catch (error) {
    // La continuación se conserva (queda en «Tomas recuperables») y la toma buena no se toca.
    discardTake(root, { id, takeId: joined.id });
    throw Error('No se pudo unir la continuación: ' + String(error.message).slice(0, 300));
  }
}

/** Copia MP4 indexada (H.264 CFR 30 FPS + AAC 48 kHz) para buscar con precisión y exportar. */
// Copias MP4 en preparación: una segunda petición para la misma toma espera a la primera
// (el piloto, la exportación y la cola de fondo pueden pedirla a la vez).
const mastering = new Map();
function prepareMaster(root, { id, sectionId }, signal, media = require('./media.cjs')) {
  const s = section(read(root, id), sectionId);
  const key = root + '|' + id + '|' + sectionId + '|' + (s.take?.id || '');
  if (mastering.has(key)) return mastering.get(key);
  const task = prepareMasterNow(root, { id, sectionId }, signal, media).finally(() => mastering.delete(key));
  mastering.set(key, task);
  return task;
}

async function prepareMasterNow(root, { id, sectionId }, signal, media) {
  let project = read(root, id);
  let s = section(project, sectionId);
  if (!s.take) throw Error('La sección no tiene grabación');
  if (s.take.master && fs.existsSync(resolveFile(root, id, s.take.master))) return s.take;
  const takeId = s.take.id;
  const source = resolveFile(root, id, s.take.original);
  const relative = 'Tomas/' + sectionId + '/' + takeId + '.mp4';
  const destination = resolveFile(root, id, relative);
  const partial = destination.replace(/\.mp4$/, '.parcial.mp4');
  // Semilargos: además del cuadro, la toma completa a lo ancho para los momentos a pantalla completa.
  const wide = project.format === 'semilargo' && s.take.width >= 1280 && s.take.width / Math.max(1, s.take.height) > 1.6 ? relative.replace(/\.mp4$/, '.ancho.mp4') : null;
  await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', source,
    '-vf', 'scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,setsar=1,fps=30', '-c:v', 'libx264', ...(project.format === 'semilargo' ? ['-preset', 'ultrafast', '-crf', '17'] : ['-preset', 'veryfast', '-crf', '18']), '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', partial, ...(wide ? ['-map', '0:v:0', '-an', '-vf', 'scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,fps=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', resolveFile(root, id, wide)] : [])], signal);
  const info = await media.probe(partial);
  if (!info.hasAudio || info.width !== 1080 || info.height !== 1080 || info.duration < 0.5 || Math.abs(info.duration - s.take.duration) > 0.35) { fs.rmSync(partial, { force: true }); throw Error('No se pudo preparar la toma cuadrada con la duración y audio correctos'); }
  fs.renameSync(partial, destination);
  project = read(root, id);
  s = section(project, sectionId);
  if (s.take?.id !== takeId) { fs.rmSync(destination, { force: true }); return null; }
  // Normalizar la misma toma a MP4 puede redondear su duración un fotograma.
  // Revalidar únicamente los borradores ligados a la firma anterior; jamás los de otra toma.
  const montageDrafts=(project.memeMontage?.drafts||[]).filter(d=>d.sectionId===s.id&&d.takeId===s.take.id);
  const montage=montageDrafts.length?require('./meme-montage.cjs'):null;
  const oldSignature=montage?.signature(s),oldDuration=s.take.duration;
  s.take.master = relative; if (wide) s.take.wide = wide;
  s.take.duration = frame(info.duration);
  if(montage&&Math.abs(s.take.duration-oldDuration)<=2/30+1e-6){
    const nextSignature=montage.signature(s),ranges=Layout.kept(s.cuts,s.take.duration);
    for(const d of montageDrafts)if(d.signature===oldSignature&&ranges.some(r=>d.start>r.start&&d.start<r.end))d.signature=nextSignature;
  }
  if (s.layouts.length) { s.layouts = normalizeLayouts(s.layouts, s.take.duration); if (s.layouts.length) s.layouts.at(-1).end = s.take.duration; }
  write(root, project);
  return s.take;
}

// ── Imágenes y audio ────────────────────────────────────────────────────────
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.avif', '.heic']);
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);

// ── Memes (tu carpeta) ──────────────────────────────────────────────────────
const MEME_IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']);
const MEME_VIDEO = new Set(['.gif', '.mp4', '.webm', '.mov', '.m4v', '.mkv']);
const MEME_MAX = 6;
/** Archivos de memes de una carpeta (sin entrar en subcarpetas). */
function memeFiles(folder) {
  if (!folder || !fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).filter(e => e.isFile() && (MEME_IMAGE.has(path.extname(e.name).toLowerCase()) || MEME_VIDEO.has(path.extname(e.name).toLowerCase())))
    .map(e => path.join(folder, e.name)).slice(0, 120);
}

/**
 * Copia memes al proyecto: imágenes a PNG y videos o GIF a MP4 cortos (máx. 6 s).
 * Los ya importados (misma ruta y tamaño) se saltan. Tú decides sobre sus derechos.
 */
async function importMemes(root, { id, files }, media = require('./media.cjs'), signal) {
  const sharp = require('sharp');
  let project = read(root, id);
  const known = new Set(project.memes.map(m => m.origin));
  const hash=require('./channel-library.cjs').hash;
  const knownHashes=new Set(project.memes.map(m=>m.contentHash).filter(Boolean));
  let added = 0, skipped = 0;
  for (const file of (files || []).slice(0, 120)) {
    const ext = path.extname(file).toLowerCase();
    let stat;
    try { stat = fs.statSync(file); } catch { skipped++; continue; }
    const origin = path.resolve(file) + '|' + stat.size;
    if (known.has(origin) || stat.size > 200 * 1024 * 1024) { skipped++; continue; }
    let contentHash;try{contentHash=hash(file);}catch{skipped++;continue;}
    if(knownHashes.has(contentHash)){skipped++;continue;}
    const memeId = uid();
    const name = text(path.parse(file).name, 80);
    try {
      let item;
      if (MEME_IMAGE.has(ext)) {
        const relative = 'Memes/' + memeId + '.png';
        const target = resolveFile(root, id, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const info = await sharp(file).rotate().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).png().toFile(target);
        item = { id: memeId, file: relative, name, kind: 'image', duration: 0, width: info.width, height: info.height, hasAudio: false };
      } else if (MEME_VIDEO.has(ext)) {
        const relative = 'Memes/' + memeId + '.mp4';
        const target = resolveFile(root, id, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const probe = await media.probe(file);
        const audio = probe.hasAudio && ext !== '.gif';
        await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-t', String(MEME_MAX),
          '-vf', 'scale=w=min(1280\\,iw):h=min(1280\\,ih):force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...(audio ? ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'] : ['-an']), '-movflags', '+faststart', target], signal);
        const info = await media.probe(target);
        item = { id: memeId, file: relative, name, kind: 'video', duration: frame(info.duration), width: info.width, height: info.height, hasAudio: Boolean(info.hasAudio) };
      } else { skipped++; continue; }
      project = read(root, id);
      project.memes.push({ ...item, origin, contentHash, addedAt: now() });
      knownHashes.add(contentHash);
      write(root, project);
      known.add(origin);
      added++;
    } catch { skipped++; }
  }
  return { project: read(root, id), added, skipped };
}

function deleteMeme(root, { id, memeId }) {
  const project = read(root, id);
  const meme = project.memes.find(m => m.id === memeId);
  if (!meme) return project;
  project.memes = project.memes.filter(m => m.id !== memeId);
  for (const s of project.sections) s.reactions = (s.reactions || []).filter(r => r.memeId !== memeId);
  write(root, project);
  fs.rmSync(resolveFile(root, id, meme.file), { force: true });
  return project;
}

async function saveImage(root, id, input, { name, source, tags } = {}) {
  const sharp = require('sharp');
  const project = read(root, id);
  const imageId = uid();
  const relative = 'Imagenes/' + imageId + '.jpg';
  const file = resolveFile(root, id, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const info = await sharp(input, { limitInputPixels: 120e6 }).rotate().resize({ width: 3840, height: 3840, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#000000' }).jpeg({ quality: 92, progressive: false, mozjpeg: false, chromaSubsampling: '4:2:0' }).toFile(file); // JPEG básico: FFmpeg no decodifica algunos JPEG progresivos de mozjpeg
  // Dónde está lo importante de la foto (texto, caras): el presentador nunca se pondrá encima.
  const focus = await compose().focusMap(file).catch(() => null);
  const latest = read(root, id);
  const image = { id: imageId, file: relative, name: text(name || 'Imagen', 160), width: info.width, height: info.height, addedAt: now(),
    source: source || { provider: 'propia', license: 'Imagen propia del usuario', attribution: '' }, ...(focus ? { focus } : {}) };
  if (Array.isArray(tags) && tags.length) image.tags = tags.map(t => text(t, 100)).filter(Boolean).slice(0, 12);
  latest.images.push(image);
  write(root, latest);
  return { image, project: latest, wasEmpty: !project.images.length };
}

/**
 * Fotos de antes (sin mapa de lo importante): se calcula su mapa y se recomponen
 * los bloques automáticos. Lo elegido a mano no cambia. Devuelve cuántas fotos se analizaron.
 */
async function refreshFocus(root, id, signal) {
  const missing = read(root, id).images.filter(i => !i.focus && /\.(jpe?g|png|webp)$/i.test(i.file || ''));
  const maps = {};
  for (const image of missing) {
    if (signal?.aborted) break;
    try { maps[image.id] = await compose().focusMap(resolveFile(root, id, image.file)); } catch { /* imagen ilegible */ }
  }
  const project = read(root, id);
  for (const image of project.images) if (maps[image.id]) image.focus = maps[image.id];
  let changed = Object.keys(maps).length > 0;
  for (const s of project.sections) {
    if(s.approved||s.steps?.imagenes)continue;
    const manual=new Map((s.layouts||[]).filter(l=>l.source==='manual').map(l=>[l.id,l]));
    const r = compose().composeList(project.images, s.layouts || []);
    const g = compose().gentleEffects(r.layouts);
    const next=g.layouts.map(l=>manual.get(l.id)||l);
    if(JSON.stringify(next)!==JSON.stringify(s.layouts||[])){s.layouts=next;changed=true;}
  }
  if (changed) write(root, project);
  return { analyzed: Object.keys(maps).length, project };
}

/** ¿Hay fotos sin mapa o bloques automáticos sin componer? */
function needsFocus(project) {
  const ids = new Set(project.images.filter(i => !i.focus && /\.(jpe?g|png|webp)$/i.test(i.file || '')).map(i => i.id));
  return project.sections.some(s => !s.approved&&!s.steps?.imagenes&&(s.layouts||[]).some(l=>l.source==='auto'&&(compose().REPLACED.includes(l.effect)||(l.imageId&&compose().CUTTING.includes(l.layout))||(l.imageId&&Layout.usesImage(l.layout)&&(!l.composed||l.composed==='aprox'||ids.has(l.imageId))))));
}

async function importImageFile(root, id, file) {
  if (!IMAGE_EXT.has(path.extname(file).toLowerCase())) throw Error('Selecciona una imagen');
  return saveImage(root, id, file, { name: path.basename(file) });
}

/** Momentos de la búsqueda inteligente de una parte (con los candidatos para «🔄 Otra»). */
function setAutoImages(root, { id, sectionId, list }) {
  const project = read(root, id);
  const s = section(project, sectionId);
  s.autoImages = Array.isArray(list) ? list.slice(0, 80) : [];
  write(root, project);
  return project;
}

/** Propuesta del corte inteligente de una parte (para aprender al aprobarla). */
function setCutProposal(root, { id, sectionId, proposal }) {
  const project = read(root, id);
  const s = section(project, sectionId);
  s.cutProposal = proposal ? { ...proposal, takeId: s.take?.id || null } : null;
  write(root, project);
  return project;
}

/** Recorte por defecto de una foto o clip (lo hace el usuario a mano). */
function setImageCrop(root, { id, imageId, crop }) {
  const project = read(root, id);
  const image = project.images.find(i => i.id === imageId);
  if (!image) throw Error('Imagen desconocida');
  image.crop = cleanCrop(crop);
  write(root, project);
  return project;
}

/** Copia de una foto para recortarla de otra forma (comparte el archivo). */
function duplicateImage(root, { id, imageId }) {
  const project = read(root, id);
  const image = project.images.find(i => i.id === imageId);
  if (!image) throw Error('Imagen desconocida');
  const copy = { ...image, id: uid(), name: text((image.name || 'Imagen') + ' (copia)', 160), addedAt: now(), shared: true };
  project.images.push(copy);
  for (const s of project.sections) if (s.imageIds.includes(imageId)) s.imageIds.push(copy.id);
  write(root, project);
  return { project, image: copy };
}

// ── Clips de video (máx. 4 s, siempre sin sonido) ──────────────────────────
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);
const CLIP_MAX = 4;
/** Guarda el video de origen en el proyecto (para sacar clips) y devuelve su información. */
async function importVideoSource(root, id, file, media = require('./media.cjs')) {
  if (!VIDEO_EXT.has(path.extname(file).toLowerCase())) throw Error('Selecciona un video (MP4, MOV, WEBM…)');
  const info = await media.probe(file);
  if (!(info.duration > 0.3) || !info.width) throw Error('Ese archivo no tiene video');
  read(root, id);
  const sourceId = uid();
  const relative = 'Imagenes/fuentes/' + sourceId + path.extname(file).toLowerCase();
  const target = resolveFile(root, id, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
  return { source: relative, name: path.parse(file).name.slice(0, 120), duration: info.duration, width: info.width, height: info.height };
}
/** Saca un clip (≤ 4 s, sin sonido) de un video de origen del proyecto y lo deja en la bandeja de la parte. */
async function makeClip(root, { id, sectionId, source, start, end, name }, media = require('./media.cjs')) {
  if (!/^Imagenes\/fuentes\/[\w-]+\.\w{2,4}$/.test(String(source))) throw Error('Video de origen desconocido');
  const input = resolveFile(root, id, source);
  if (!fs.existsSync(input)) throw Error('No se encontró el video de origen');
  const info = await media.probe(input);
  const a = Math.max(0, Math.min(Number(start) || 0, info.duration - 0.3));
  const b = Math.min(info.duration, Math.max(a + 0.3, Number(end) || a + CLIP_MAX), a + CLIP_MAX);
  const imageId = uid();
  const clip = 'Imagenes/clips/' + imageId + '.mp4', thumb = 'Imagenes/clips/' + imageId + '.jpg';
  fs.mkdirSync(path.dirname(resolveFile(root, id, clip)), { recursive: true });
  // Sin sonido siempre (-an); a lo sumo 1920 px y 30 fps, listo para el render.
  await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', a.toFixed(3), '-t', (b - a).toFixed(3), '-i', input, '-an',
    '-vf', "scale='min(1920,iw)':-2,fps=30,format=yuv420p", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-movflags', '+faststart', resolveFile(root, id, clip)]);
  await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', ((b - a) / 2).toFixed(3), '-i', resolveFile(root, id, clip), '-frames:v', '1', '-q:v', '3', resolveFile(root, id, thumb)]);
  const out = await media.probe(resolveFile(root, id, clip));
  const project = read(root, id);
  const image = { id: imageId, kind: 'video', file: thumb, clip, name: text((name || 'Clip') + ' · ' + a.toFixed(1).replace('.', ',') + '–' + b.toFixed(1).replace('.', ',') + ' s', 160),
    width: out.width, height: out.height, duration: Math.round(out.duration * 1000) / 1000, from: { source, start: +a.toFixed(3), end: +b.toFixed(3) }, addedAt: now(),
    source: { provider: 'propia', license: 'Video del usuario', attribution: '' } };
  project.images.push(image);
  const section = project.sections.find(x => x.id === sectionId);
  if (section && !section.imageIds.includes(imageId)) section.imageIds.push(imageId);
  write(root, project);
  return { project, image };
}

function removeImage(root, { id, imageId }) {
  const project = read(root, id);
  const image = project.images.find(i => i.id === imageId);
  if (!image) return project;
  project.images = project.images.filter(i => i.id !== imageId);
  for (const s of project.sections) {
    s.imageIds = s.imageIds.filter(x => x !== imageId);
    s.layouts=s.layouts.filter(l=>l.imageId!==imageId);
    s.autoImages=(s.autoImages||[]).filter(x=>x.imageId!==imageId);
    if (s.transition?.image === imageId) s.transition.image = 'auto';
  }
  if (project.settings.background.imageId === imageId) project.settings.background.imageId = null;
  write(root, project);
  try { fs.rmSync(resolveFile(root, id, image.file), { force: true }); } catch { /* sin archivo */ }
  return project;
}

function clearImages(root, { id }) {
  const project = read(root,id);
  const removed = project.images.filter(x=>x.kind!=='video');
  const ids = new Set(removed.map(x=>x.id));
  project.images = project.images.filter(x=>!ids.has(x.id));
  for (const s of project.sections) {
    s.imageIds = s.imageIds.filter(x=>!ids.has(x));
    s.autoImages = (s.autoImages || []).filter(x=>!ids.has(x.imageId));
    // Conserva clips; elimina la pista de fotos para permitir recomposición automática.
    s.layouts = s.layouts.filter(l=>l.imageId && !ids.has(l.imageId));
    if (ids.has(s.transition?.image)) s.transition.image='auto';
    s.steps ||= {limpiar:null,imagenes:null,extras:null};
    s.steps.imagenes=null;
    syncApproved(s);
    s.preview=null;
  }
  if (ids.has(project.settings.background.imageId)) project.settings.background.imageId=null;
  if (ids.has(project.settings.cta.endscreenImage)) project.settings.cta.endscreenImage='auto';
  project.preview=null;
  write(root,project);
  const preserved = new Set(project.images.flatMap(x=>[x.file,x.clip]));
  const errors=[];
  for (const file of new Set(removed.map(x=>x.file))) {
    if (!file || preserved.has(file) || !/^Imagenes\/[^/]+\.jpg$/i.test(file)) continue;
    try { fs.rmSync(resolveFile(root,id,file),{force:true}); } catch(e) { errors.push(file+': '+e.message); }
  }
  return {project,removed:removed.length,errors};
}

async function importAudioFile(root, id, file, { kind = 'music', license = '' } = {}, media = require('./media.cjs')) {
  const ext = path.extname(file).toLowerCase();
  if (!AUDIO_EXT.has(ext)) throw Error('Selecciona un archivo de audio (mp3, wav, m4a, aac, ogg o flac)');
  const info = await media.probe(file);
  if (!info.hasAudio || info.duration < 1) throw Error('El archivo no contiene audio utilizable');
  const audioId = uid();
  const relative = 'Audio/' + audioId + ext;
  fs.copyFileSync(file, resolveFile(root, id, relative));
  const project = read(root, id);
  const item = { id: audioId, file: relative, name: path.basename(file).slice(0, 160), kind: kind === 'sfx' ? 'sfx' : 'music', duration: info.duration,
    origin: 'propia', license: text(license, 300) || 'Declarada por el usuario con derechos para YouTube' };
  project.audio.push(item);
  return { item, project: write(root, project) };
}

function removeAudio(root, { id, audioId }) {
  const project = read(root, id);
  const item = project.audio.find(a => a.id === audioId);
  if (!item) return project;
  project.audio = project.audio.filter(a => a.id !== audioId);
  for (const s of project.sections) if (s.audio.musicId === audioId) s.audio.musicId = null;
  write(root, project);
  try { fs.rmSync(resolveFile(root, id, item.file), { force: true }); } catch { /* sin archivo */ }
  return project;
}

// ── Copias de seguridad (.tar con proyecto, guion, tomas, imágenes y audio) ──
const TAR_SKIP = /^(Temporales|Exportaciones)\/|\.parcial|\.mp4$/;

function tarHeader(name, size, mtime) {
  const header = Buffer.alloc(512, 0);
  if (Buffer.byteLength(name) > 100) throw Error('Ruta demasiado larga para la copia: ' + name);
  if (size >= 8 ** 11) throw Error('Archivo demasiado grande para la copia');
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(size.toString(8).padStart(11, '0') + '\0', 124);
  header.write(Math.floor(mtime / 1000).toString(8).padStart(11, '0') + '\0', 136);
  header.write('        ', 148);
  header.write('0', 156);
  header.write('ustar\0', 257);
  header.write('00', 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return header;
}

function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const rel = prefix + e.name;
    if (e.isDirectory()) return walk(path.join(dir, e.name), rel + '/');
    return e.isFile() ? [rel] : [];
  });
}

function exportBackup(root, { id, destination }) {
  const project = read(root, id);
  const dir = projectDir(root, id);
  const files = walk(dir).filter(rel => !TAR_SKIP.test(rel));
  const partial = destination + '.parcial';
  const out = fs.openSync(partial, 'w');
  let bytes = 0;
  try {
    const write = buffer => { fs.writeSync(out, buffer); bytes += buffer.length; };
    for (const rel of ['proyecto.json', ...files.filter(f => f !== 'proyecto.json')]) {
      const file = path.join(dir, rel);
      const stat = fs.statSync(file);
      write(tarHeader('once-directo/' + rel, stat.size, stat.mtimeMs));
      const input = fs.openSync(file, 'r');
      try {
        const chunk = Buffer.alloc(4 * 1024 * 1024);
        let position = 0, read;
        while ((read = fs.readSync(input, chunk, 0, chunk.length, position)) > 0) { write(chunk.subarray(0, read)); position += read; }
      } finally { fs.closeSync(input); }
      const pad = (512 - stat.size % 512) % 512;
      if (pad) write(Buffer.alloc(pad));
    }
    write(Buffer.alloc(1024));
    fs.fsyncSync(out);
  } finally { fs.closeSync(out); }
  fs.renameSync(partial, destination);
  return { file: destination, bytes, title: project.title, sections: project.sections.length };
}

function importBackup(root, { file }) {
  const titles = new Set(listProjects(root).map(p => p.title));
  const input = fs.openSync(file, 'r');
  const id = uid();
  const dir = projectDir(root, id);
  const header = Buffer.alloc(512);
  let position = 0, foundProject = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    while (fs.readSync(input, header, 0, 512, position) === 512) {
      position += 512;
      if (header.every(b => b === 0)) break;
      const name = header.toString('utf8', 0, 100).replace(/\0.*$/s, '');
      const size = parseInt(header.toString('ascii', 124, 136).replace(/\0.*$/s, '').trim() || '0', 8);
      const type = String.fromCharCode(header[156] || 48);
      if (!Number.isSafeInteger(size) || size < 0) throw Error('Copia de seguridad dañada');
      if (!name.startsWith('once-directo/')) throw Error('El archivo no es una copia de Videos largos directos');
      const rel = name.slice('once-directo/'.length);
      const valid = /^(proyecto\.json|(Tomas\/[a-zA-Z0-9_-]{5,90}\/[a-zA-Z0-9_-]{5,90}\.webm)|(Imagenes|Audio)\/[a-zA-Z0-9_-]{5,90}\.[a-z0-9]{2,5})$/.test(rel);
      if ((type === '0' || type === '\0') && valid) {
        const target = path.join(dir, ...rel.split('/'));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const output = fs.openSync(target, 'w');
        try {
          const chunk = Buffer.alloc(4 * 1024 * 1024);
          let left = size, at = position;
          while (left > 0) {
            const read = fs.readSync(input, chunk, 0, Math.min(chunk.length, left), at);
            if (read <= 0) throw Error('Copia de seguridad incompleta');
            fs.writeSync(output, chunk, 0, read);
            left -= read; at += read;
          }
        } finally { fs.closeSync(output); }
        if (rel === 'proyecto.json') foundProject = true;
      }
      position += Math.ceil(size / 512) * 512;
    }
    if (!foundProject) throw Error('La copia no contiene el proyecto');
    const project = store.readJSON(path.join(dir, 'proyecto.json'));
    if (project.kind !== 'direct-long' || !Array.isArray(project.sections)) throw Error('La copia no es un proyecto de Videos largos directos');
    project.id = id;
    const exists = rel => { try { return fs.existsSync(resolveFile(root, id, rel)); } catch { return false; } };
    if (titles.has(project.title)) project.title = (project.title + ' (restaurado)').slice(0, 120);
    for (const s of project.sections) {
      if (s.take) {
        s.take.master = null;
        if (!exists(s.take.original)) { s.take = null; s.transcript = null; }
      }
    }
    project.images = (project.images || []).filter(i => exists(i.file));
    project.audio = (project.audio || []).filter(a => exists(a.file));
    project.exports = [];
    for (const sub of ['Tomas', 'Imagenes', 'Audio', 'Exportaciones', 'Temporales']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    write(root, project);
    return summary(project);
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally { fs.closeSync(input); }
}

module.exports = {
  approveSection, groupOf,
  EFFECTS, FUN_SOUNDS, normalizeReactions, importMemes, deleteMeme, memeFiles,
  splitParts, sameGroup,
  setAutoImages, STEPS, setCutProposal, CUT_KINDS, setImageCrop, duplicateImage, importVideoSource, makeClip, VIDEO_EXT, CLIP_MAX, INTENSITIES, cleanCrop,
  DIR, LAYOUTS, BACKGROUNDS, MOODS, SOUNDS, SUB_STYLES, FRAME, frame,
  refreshFocus, needsFocus, projectDir, resolveFile, listProjects, createProject, getProject, renameProject, deleteProject, write, read,
  importScript, updateSection, addSection, removeSection, moveSection, saveSettings, normalizeLayouts, normalizeWords, progress, summary,
  storageInfo, ensureSpace, beginTake, appendTake, appendTakeAsync, pendingTakes, inspectTake, markInterrupted, analyzeActive, discardTake, commitTake, resumePoint, setNarration, joinTake, spliceFile, indexTake, snapToPause, SPLICE_FADE, prepareMaster, takeFile,
  saveImage, importImageFile, removeImage, clearImages, importAudioFile, removeAudio, exportBackup, importBackup
};
