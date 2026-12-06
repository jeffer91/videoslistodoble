'use strict';
/**
 * Biblioteca de clips del canal (Videos largos directos): intros, endings y
 * memes de video que se guardan una vez y se eligen en cualquier proyecto.
 *
 * Carpeta: <raíz>/Recursos/Directos/Clips/{intro,ending,meme}/<id>.<ext> + <id>.jpg
 * Índice:  <raíz>/Recursos/Directos/Clips/clips.json
 *
 * Intros y endings se guardan ya preparados para el video final (1920 × 1080,
 * 30 fps, AAC 48 kHz estéreo; con barras negras si no son 16:9). Los memes se
 * guardan tal cual (GIF, imagen o video) y se copian al proyecto al usarlos.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store.cjs');

const KINDS = ['intro', 'ending', 'meme'];
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);
const MEME = new Set(['.gif', '.mp4', '.webm', '.mov', '.m4v', '.mkv', '.png', '.jpg', '.jpeg', '.webp']);
const MAX_SECONDS = { intro: 60, ending: 60, meme: 15 };
const ID = /^[a-f0-9]{16}$/;

const dir = root => path.join(root, 'Recursos', 'Directos', 'Clips');
const indexFile = root => path.join(dir(root), 'clips.json');

// Protocol requests must never scan the entire media library for each thumbnail.
const indexes=new Map();
function index(root){
 const file=indexFile(root);
 try{
  const stat=fs.statSync(file),key=[stat.mtimeMs,stat.ctimeMs,stat.size,stat.ino].join('|');
  let cached=indexes.get(file);
  if(cached?.key===key)return cached;
  const raw=JSON.parse(fs.readFileSync(file,'utf8'));
  const items=Array.isArray(raw)?raw.filter(c=>ID.test(c.id)&&KINDS.includes(c.kind)&&typeof c.file==='string'):[];
  cached={key,items,byId:new Map(items.map(c=>[c.id,c]))};
  indexes.set(file,cached);return cached;
 }catch{indexes.delete(file);return {items:[],byId:new Map()};}
}
function list(root) {
 return index(root).items.filter(c=>fs.existsSync(path.join(root,c.file))).map(c=>structuredClone(c));
}
function save(root, items) {
 fs.mkdirSync(dir(root), { recursive: true });
 store.atomic(indexFile(root), items);indexes.delete(indexFile(root));
}
function find(root,id){
 if(!ID.test(String(id)))return null;
 const c=index(root).byId.get(id);
 return c&&fs.existsSync(path.join(root,c.file))?structuredClone(c):null;
}

/** Archivo de un clip (o su miniatura) para el protocolo records://direct/clip/<id>.<ext>. */
function fileFor(root, name) {
  const m = /^([a-f0-9]{16})\.(jpg|[a-z0-9]{2,4})$/.exec(String(name));
  if (!m) return null;
  const clip = index(root).byId.get(m[1]);
  if (!clip) return null;
  if (m[2] === 'jpg' && clip.thumb) return path.join(root, clip.thumb);
  return path.extname(clip.file).slice(1) === m[2] ? path.join(root, clip.file) : null;
}

/** Añadir archivos a una estantería. Devuelve { items, added, skipped, errors }. Las altas van en fila (un solo índice). */
let queue = Promise.resolve();
function add(...args) {
  const run = queue.then(() => addNow(...args));
  queue = run.catch(() => {});
  return run;
}
async function addNow(root, { kind, files }, media = require('./media.cjs'), signal) {
  if (!KINDS.includes(kind)) throw Error('Tipo de clip desconocido');
  const items = list(root);
  const known = new Set(items.map(c => c.origin));
  const hashes=new Set();
  const library=require('./channel-library.cjs');
  for(const c of items){if(c.kind!==kind)continue;try{c.contentHash ||= library.hash(path.join(root,c.file));hashes.add(c.contentHash);}catch{}}
  let added = 0, skipped = 0;
  const errors = [];
  for (const entry of (files || []).slice(0, 60)) {
    // Cada entrada es una ruta o { file, name, origin, meta } (packs de memes ya analizados).
    const source = typeof entry === 'string' ? entry : entry.file;
    const ext = path.extname(source).toLowerCase();
    let stat;
    try { stat = fs.statSync(source); } catch { skipped++; continue; }
    const origin = (typeof entry === 'object' && entry.origin) || path.resolve(source) + '|' + stat.size;
    if (known.has(origin)) { skipped++; continue; }
    const prepared=kind==='meme'&&typeof entry==='object'?entry.prepared:null;
    let contentHash;try{contentHash=prepared?.contentHash||library.hash(source);}catch{skipped++;continue;}
    if(hashes.has(contentHash)){skipped++;continue;}
    if (!(kind === 'meme' ? MEME : VIDEO).has(ext) || stat.size > 1024 * 1024 * 1024) { skipped++; errors.push(path.basename(source) + ': formato no admitido'); continue; }
    const id = crypto.randomBytes(8).toString('hex');
    const folder = path.join(dir(root), kind);
    fs.mkdirSync(folder, { recursive: true });
    const name = String((typeof entry === 'object' && entry.name) || path.parse(source).name.replace(/[_-]+/g, ' ')).trim().slice(0, 80) || 'Clip';
    try {
      const still = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
      const info = prepared?.info || (still ? { duration: 0, width: 0, height: 0, hasAudio: false } : await media.probe(source));
      if (!still && !(info.duration > 0.2)) throw Error('no tiene video');
      if (!still && info.duration > MAX_SECONDS[kind] + 0.5) throw Error('dura ' + Math.round(info.duration) + ' s (máximo ' + MAX_SECONDS[kind] + ' s)');
      let target;
      if (kind === 'meme') {
        target = path.join(folder, id + ext);
        fs.copyFileSync(source, target);
      } else {
        target = path.join(folder, id + '.mp4');
        await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', source,
          '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,setsar=1,format=yuv420p',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...(info.hasAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an']),
          '-movflags', '+faststart', target], signal);
      }
      const thumb = path.join(folder, id + '.jpg');
      if(prepared?.thumbnail)await require('sharp')(prepared.thumbnail).resize({width:320,height:180,fit:'inside'}).jpeg({quality:80}).toFile(thumb);
      else if (still) await require('sharp')(source).resize({ width: 320, height: 180, fit: 'inside' }).jpeg({ quality: 80 }).toFile(thumb);
      else await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(Math.min(1, info.duration / 2)), '-i', target,
        '-frames:v', '1', '-vf', 'scale=320:180:force_original_aspect_ratio=decrease', thumb], signal).catch(() => null);
      const final = still||kind==='meme' ? info : await media.probe(target);
      const rel = p => path.relative(root, p).split(path.sep).join('/');
      items.push({ id, kind, name, file: rel(target), thumb: fs.existsSync(thumb) ? rel(thumb) : null, duration: Math.round((final.duration || 0) * 1000) / 1000,
        width: final.width || 0, height: final.height || 0, hasAudio: Boolean(final.hasAudio), still, origin, addedAt: new Date().toISOString(),
        ...(typeof entry === 'object' && entry.meta ? entry.meta : {}), contentHash });
      hashes.add(contentHash);
      known.add(origin);
      added++;
    } catch (error) {
      skipped++;
      errors.push(path.basename(source) + ': ' + error.message);
      for (const f of fs.readdirSync(folder).filter(f => f.startsWith(id))) fs.rmSync(path.join(folder, f), { force: true });
    }
  }
  save(root, items);
  return { items: list(root), added, skipped, errors };
}

function remove(root, id) {
  const items = list(root);
  const clip = items.find(c => c.id === id);
  if (!clip) return items;
  for (const f of [clip.file, clip.thumb].filter(Boolean)) fs.rmSync(path.join(root, f), { force: true });
  save(root, items.filter(c => c.id !== id));
  return list(root);
}

/** Cambia datos de un clip (nombre, etiquetas, fondo verde…). */
function update(root, id, patch) {
  const items = list(root);
  const clip = items.find(c => c.id === id);
  if (clip) Object.assign(clip, patch, { id: clip.id, kind: clip.kind, file: clip.file });
  save(root, items);
  return clip || null;
}

function rename(root, id, name) {
  const items = list(root);
  const clip = items.find(c => c.id === id);
  if (clip) clip.name = String(name || '').trim().slice(0, 80) || clip.name;
  save(root, items);
  return list(root);
}

/** Lo que guarda el proyecto al elegir una intro o un ending (sirve aunque cambie la biblioteca). */
function reference(clip) {
  return clip ? { id: clip.id, name: clip.name, file: clip.file, duration: clip.duration, hasAudio: clip.hasAudio } : null;
}

/** Quita del proyecto (en memoria) los clips elegidos cuyo archivo ya no existe. */
function usable(root, project) {
  const clips = project.settings?.clips;
  const warnings = [];
  if (!clips) return warnings;
  for (const role of ['intro', 'ending']) {
    if (clips[role] && !fs.existsSync(path.join(root, clips[role].file))) { warnings.push('No se encontró el ' + role + ' «' + clips[role].name + '»: se exporta sin él'); clips[role] = null; }
  }
  return warnings;
}

module.exports = { KINDS, MAX_SECONDS, MEME, dir, list, find, fileFor, add, addNow, remove, rename, update, reference, usable };
