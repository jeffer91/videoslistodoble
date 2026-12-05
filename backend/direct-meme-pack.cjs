'use strict';
/**
 * Packs de memes (Videos largos directos · Extras · fase 1).
 *
 * Recibe ZIP, carpetas o archivos sueltos y deja cada meme en la biblioteca de
 * clips ya analizado:
 *   - sin duplicados (huella del contenido, no del nombre);
 *   - recortado a 15 s si es más largo;
 *   - con lo que se dice (Whisper, si está instalado; idioma automático);
 *   - con lo que se ve y la emoción (Gemini/Groq, si hay clave; si no, por palabras);
 *   - con un nombre claro: «sorpresa · no puede ser · 2 s»;
 *   - y con el fondo verde detectado (color exacto) para quitarlo en el render.
 *
 * Nada se coloca en el video: eso lo decide el usuario (o la fase 2, como sugerencia).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const P=require('./meme-pool.cjs');

const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.gif']);
const STILL_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MEDIA_EXT = new Set([...VIDEO_EXT, ...STILL_EXT]);
const ZIP_LIMITS = { entries: 1500, file: 400 * 1024 * 1024, total: 6 * 1024 * 1024 * 1024 };
const MAX_SECONDS = 15;

/** Emociones con palabras que las delatan (nombre de archivo, lo que se dice o la descripción). */
const EMOTIONS = {
  sorpresa: ['sorpresa', 'sorprend', 'wow', 'omg', 'what', 'wtf', 'shock', 'impact', 'increible', 'no puede ser', 'que paso', 'whaat', 'surprise', 'asombr', 'boca abierta'],
  risa: ['risa', 'jaja', 'haha', 'laugh', 'lol', 'xd', 'chistoso', 'gracioso', 'carcajada', 'funny', 'troll'],
  fracaso: ['fail', 'fracaso', 'error', 'oops', 'bruh', 'nooo', 'sad trombone', 'perdi', 'perder', 'caida', 'se cae', 'falla', 'wasted', 'mission failed', 'f en el chat', 'coffin', 'ataud'],
  celebracion: ['gol', 'goal', 'win', 'victoria', 'celebr', 'campeon', 'siuu', 'siu', 'epic', 'aplauso', 'applause', 'yes', 'fiesta', 'party', 'baile', 'dance', 'winner', 'ganar'],
  tension: ['suspense', 'suspenso', 'dramatic', 'drama', 'tension', 'dun dun', 'chan chan', 'wait', 'espera', 'nervios', 'miedo', 'scary', 'thriller', 'zoom dramatico'],
  tristeza: ['sad', 'triste', 'llor', 'cry', 'violin', 'pena', 'lagrima', 'depre', 'sad music'],
  ironia: ['sarcas', 'ironi', 'claro que si', 'sure', 'really', 'en serio', 'ok', 'aja', 'obvio', 'facepalm', 'meme cara'],
  enfado: ['angry', 'enoj', 'grito', 'rage', 'furia', 'molest', 'callate', 'shut up', 'enfad'],
  duda: ['hmm', 'confused', 'confund', 'why', 'por que', 'pensando', 'thinking', 'math', 'calculando', 'duda', 'que es esto', 'nani']
};
const EMOTION_KEYS = Object.keys(EMOTIONS);

const fold = value => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Emociones encontradas en un texto, de la más clara a la menos. */
function emotionsOf(text) {
  const t = ' ' + fold(text) + ' ';
  return EMOTION_KEYS.map(key => ({ key, hits: EMOTIONS[key].filter(w => t.includes(w.length <= 3 ? ' ' + w + ' ' : w)).length }))
    .filter(x => x.hits).sort((a, b) => b.hits - a.hits).map(x => x.key);
}

/** Nombre limpio a partir del archivo: sin números de pack, extensiones ni basura de descargas. */
function cleanName(file) {
  return path.parse(String(file)).name
    .replace(/\(\d+\)|\[\d+\]/g, ' ')
    .replace(/^\s*\d+\s*[-_.)]\s*/, '')
    .replace(/(green ?screen|pantalla verde|chroma ?key|fondo verde|meme|plantilla|template|hd|1080p|720p|full|download|descargar)/gi, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** «sorpresa · no puede ser · 2 s» */
function displayName({ emotion, phrase, base, duration, still }) {
  const label = String(phrase || base || 'meme').trim().replace(/\s+/g, ' ').slice(0, 44);
  return [emotion, label, still ? 'imagen' : Math.max(1, Math.round(duration || 0)) + ' s'].filter(Boolean).join(' · ');
}

/** Huella del contenido: tamaño + primer y último MiB (rápida y suficiente para duplicados). */
function fingerprint(file) {
  const size = fs.statSync(file).size;
  const hash = crypto.createHash('sha1').update(String(size));
  const fd = fs.openSync(file, 'r');
  try {
    const chunk = Buffer.alloc(Math.min(size, 1024 * 1024));
    fs.readSync(fd, chunk, 0, chunk.length, 0); hash.update(chunk);
    if (size > chunk.length) { fs.readSync(fd, chunk, 0, chunk.length, Math.max(0, size - chunk.length)); hash.update(chunk); }
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

/** Todos los archivos multimedia de una carpeta (con subcarpetas, sin enlaces ni ocultos). */
function walk(folder, max = ZIP_LIMITS.entries) {
  const found = [];
  const visit = (dir, depth) => {
    if (depth > 6 || found.length >= max) return;
    let names;
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    names.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    for (const d of names) {
      if (found.length >= max || d.name.startsWith('.') || d.isSymbolicLink()) continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) visit(full, depth + 1);
      else if (d.isFile() && (MEDIA_EXT.has(path.extname(d.name).toLowerCase()) || /\.zip$/i.test(d.name))) found.push(full);
    }
  };
  visit(folder, 0);
  return found;
}

/**
 * ¿Fondo verde? Mira los fotogramas: si los bordes son verdes casi siempre, es croma.
 * Devuelve { chroma, key: '0x00d000', ratio } a partir de píxeles RGB.
 */
function detectChroma(frames) {
  let edge = 0, edgeGreen = 0, all = 0, allGreen = 0, r = 0, g = 0, b = 0;
  for (const { data, width, height, channels } of frames) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels, R = data[i], G = data[i + 1], B = data[i + 2];
      const green = G > 90 && G > R * 1.35 && G > B * 1.35;
      const border = x < 3 || y < 3 || x >= width - 3 || y >= height - 3;
      all++; if (green) { allGreen++; r += R; g += G; b += B; }
      if (border) { edge++; if (green) edgeGreen++; }
    }
  }
  const ratio = all ? allGreen / all : 0, edges = edge ? edgeGreen / edge : 0;
  const chroma = edges >= 0.55 && ratio >= 0.2;
  const hex = n => Math.round(n / Math.max(1, allGreen)).toString(16).padStart(2, '0');
  return { chroma, key: chroma ? '0x' + hex(r) + hex(g) + hex(b) : null, ratio: Math.round(ratio * 100) / 100 };
}

/** Prompt para la IA: qué muestra el meme y qué emoción transmite (respuesta en JSON). */
function aiPrompt({ base, transcript }) {
  return 'Eres editor de videos de fútbol para YouTube. Te paso 3 fotogramas de un meme de video corto.\n' +
    'Nombre del archivo: «' + base + '». ' + (transcript ? 'Lo que se dice: «' + transcript.slice(0, 300) + '». ' : 'No tiene voz. ') + '\n' +
    'Responde SOLO JSON: {"nombre":"2 a 5 palabras en español que lo identifiquen (la frase famosa si la hay)",' +
    '"descripcion":"una frase corta de lo que se ve","emociones":["de 1 a 3 de: ' + EMOTION_KEYS.join(', ') + '"],' +
    '"uso":"en qué momento de un video conviene, en 8 palabras","evitar":"contextos en los que no encaja","confianza":"alta, media o baja"}';
}

/**
 * Importa y analiza. deps: {
 *   root, media, clips, ai (editorAI o null), whisper ({ ready, whisper, model } o null),
 *   progress({ message, percent }), signal
 * }
 */
async function importPack(inputs, deps) {
  const { root, media: rawMedia, clips } = deps;
  const limits=P.limits(),media=P.limitedMedia(rawMedia,P.gate(limits.local),deps.signal);
  const progress = deps.progress || (() => {});
  const tempRoot=path.join(root,'Temporales');fs.mkdirSync(tempRoot,{recursive:true});
  const temp = fs.mkdtempSync(path.join(tempRoot, '11records-memes-'));
  const report = { added: 0, duplicates: 0, trimmed: 0, chroma: 0, analyzedAI: 0, transcribed: 0, errors: [], items: [] };
  try {
    // 1. Reunir los archivos (ZIP dentro de carpetas incluidos).
    progress({ message: 'Abriendo el pack…', percent: 2 });
    const queue = [];
    const pushFile = (file, label) => queue.push({ file, label: label || path.basename(file) });
    const expandZip = async (zip, label) => {
      const out = fs.mkdtempSync(path.join(temp, 'zip-'));
      const { extractZip } = require('./direct-image-pack.cjs');
      try {
        const { files, skipped } = await extractZip(zip, out, { exts: MEDIA_EXT, limits: ZIP_LIMITS });
        files.forEach(f => pushFile(f.file, f.relative));
        report.errors.push(...skipped.filter(s => !/formato no admitido/.test(s)).map(s => label + ' › ' + s));
      } catch (error) { report.errors.push(label + ': ' + error.message); }
    };
    for (const input of inputs) {
      let stat;
      try { stat = fs.statSync(input); } catch { report.errors.push(path.basename(input) + ': no se encontró'); continue; }
      if (stat.isDirectory()) {
        for (const f of walk(input)) /\.zip$/i.test(f) ? await expandZip(f, path.relative(input, f)) : pushFile(f, path.relative(input, f));
      } else if (/\.zip$/i.test(input)) await expandZip(input, path.basename(input));
      else if (MEDIA_EXT.has(path.extname(input).toLowerCase())) pushFile(input);
      else report.errors.push(path.basename(input) + ': formato no admitido');
    }
    if (!queue.length) throw Error('No se encontraron videos, GIF ni imágenes en lo que elegiste');

    // 2. Uno por uno: duplicado → recorte → biblioteca → análisis.
    const C=require('./channel-library.cjs');
    const existing=clips.list(root).filter(c=>c.kind==='meme');
    const known=new Set(existing.map(c=>c.hash).filter(Boolean));
    const fullKnown=new Set(existing.map(c=>{try{return c.originalHash||c.contentHash||require('./channel-library.cjs').hash(path.join(root,c.file));}catch{return null;}}).filter(Boolean));
    const ai = deps.ai && deps.ai.available?.() ? deps.ai : null;
    const limit=limits.workers, whisperGate=P.gate(limits.whisper), aiGate=P.gate(limits.ai), saveGate=P.gate(1), started=Date.now();
    const reserved=new Set(), committed=[...existing];
    report.workers=limit;report.limits=limits;report.pendingAI=0;report.processed=0;
    const whisper = deps.whisper?.ready ? deps.whisper : null;
    await P.pool(queue,limit,async (item,n,finish)=>{
      const base=cleanName(item.label)||'meme';
      const work=fs.mkdtempSync(path.join(temp,'item-'));
      let originalHash,ownsReservation=false;
      try {
        if(deps.signal?.aborted)return;
        const hash = fingerprint(item.file);
        originalHash=C.hash(item.file);
        if(known.has(hash)||fullKnown.has(originalHash)||reserved.has(originalHash)){report.duplicates++;return;}
        reserved.add(originalHash);ownsReservation=true;
        const ext = path.extname(item.file).toLowerCase();
        const still = STILL_EXT.has(ext);
        let source = item.file, info = still ? { duration: 0, hasAudio: false } : await media.probe(item.file);
        if (!still && !(info.duration > 0.2)) throw Error('no tiene video');
        if (!still && (info.duration > MAX_SECONDS + 0.3 || ext === '.gif' || ext === '.avi' || ext === '.mkv')) {
          // Recorte (o conversión) a MP4 de 15 s como máximo.
          source = path.join(work, crypto.randomUUID() + '.mp4');
          const audio = info.hasAudio && ext !== '.gif';
          await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', item.file, '-t', String(MAX_SECONDS),
            '-vf', 'scale=w=min(1280\\,iw):h=min(1280\\,ih):force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p',
            '-threads','2','-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...(audio ? ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'] : ['-an']), '-movflags', '+faststart', source], deps.signal,null,null,{hardMs:120000});
          if (info.duration > MAX_SECONDS + 0.3) report.trimmed++;
          info = await media.probe(source);
        }

        // Análisis: fotogramas (fondo verde + IA) y voz.
        const frames = still ? [item.file] : await grabFrames(media, source, info.duration, work, deps.signal);
        // La huella sonora y Whisper comparten el mismo PCM cuando hay transcripción.
        const audioTask=info.hasAudio&&!still?analyzeAudio(media,whisper,source,work,deps.signal,whisperGate).catch(()=>({transcript:'',audioHash:[]})):Promise.resolve({transcript:'',audioHash:[]});
        const visualTask=C.visualSignature(frames).catch(()=>[]);
        const pixels = await Promise.all(frames.map(async f => {
          const { data, info: i } = await require('sharp')(f).resize(64, 36, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          return { data, width: i.width, height: i.height, channels: i.channels };
        }));
        const chroma = still ? { chroma: false, key: null } : detectChroma(pixels);
        const {transcript,audioHash}=await audioTask;
        if(transcript)report.transcribed++;
        let described = null;
        if (ai&&ai.available?.()&&!deps.signal?.aborted) {
          try {
            const jpgs = await Promise.all(frames.map(f => require('sharp')(f).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer()));
            const r = await aiGate(()=>ai.ask(aiPrompt({ base, transcript }), { images: jpgs,signal:deps.signal,timeoutMs:45000 }),deps.signal);
            if (r?.data) { described = r.data; report.analyzedAI++; }
          } catch { /* sin IA: se clasifica por palabras */ }
        }
        const aiEmotions = Array.isArray(described?.emociones) ? described.emociones.map(fold).filter(e => EMOTION_KEYS.includes(e)) : [];
        const emotions = [...new Set([...aiEmotions, ...emotionsOf([base, transcript, described?.descripcion].join(' '))])].slice(0, 3);
        const phrase = String(described?.nombre || '').trim() || (transcript && transcript.split(/\s+/).length <= 8 ? transcript : '') || base;
        const name = displayName({ emotion: emotions[0], phrase, base, duration: info.duration, still });
        const visualHash=await visualTask;
        if(!described)report.pendingAI++;
        if(deps.signal?.aborted)return;
        await saveGate(async()=>{
        if(deps.signal?.aborted)return;
        const duplicateCandidates=committed.filter(c=>c.kind==='meme'&&(C.visuallySimilar(visualHash,c.visualHash)||C.audioSimilar(audioHash,c.audioHash))&&Math.abs((c.duration||0)-(info.duration||0))<1).map(c=>c.id);
        const meta = {
          hash, originalHash, visualHash,audioHash,duplicateCandidates, analysisMethod:described?'visual-ai':transcript?'transcript':'filename', analysisConfidence:described?.confianza||'no verificada', emotions, transcript: transcript.slice(0, 400), description: String(described?.descripcion || '').slice(0, 200),
          use: String(described?.uso || (emotions.length?'Reacción de '+emotions[0]: '')).slice(0, 120), avoid:String(described?.evitar||'Fallecimientos, lesiones graves, homenajes y momentos solemnes').slice(0,300), qualityWarnings:[...(info.width&&info.width<480?['Resolución baja']:[]),...(duplicateCandidates.length?['Posible duplicado visual o sonoro; revisar']:[])], chroma: chroma.chroma, chromaKey: chroma.key, source: item.label.slice(0, 160), analyzedAt: new Date().toISOString()
        };
        if(source!==item.file){
          const originalDir=path.join(root,'Recursos','Directos','Clips','Originales');fs.mkdirSync(originalDir,{recursive:true});
          const originalFile=path.join(originalDir,originalHash+ext);
          if(!fs.existsSync(originalFile))fs.copyFileSync(item.file,originalFile);
          meta.originalFile=path.relative(root,originalFile).split(path.sep).join('/');
        }
        const r = await (clips.add||clips.addNow)(root, { kind: 'meme', files: [{ file: source, name, origin: 'hash:' + hash, meta, prepared:{info,thumbnail:frames[1]||frames[0],contentHash:source===item.file?originalHash:C.hash(source)} }] }, media, deps.signal);
        if (!r.added&&!r.errors?.length){report.duplicates++;return;}
        if (!r.added) throw Error(r.errors?.[0]?.replace(/^[^:]+:\s*/, '') || 'no se pudo guardar');
        known.add(hash);fullKnown.add(originalHash);
        const saved=r.items.find(c=>c.origin==='hash:'+hash);if(saved)committed.push(saved);
        report.added++;
        if (chroma.chroma) report.chroma++;
        report.items.push({ name, emotions, chroma: chroma.chroma });
        },deps.signal);
      } catch (error) {
        if(!deps.signal?.aborted)report.errors.push(item.label+': '+error.message);
      } finally {
        if(ownsReservation)reserved.delete(originalHash);
        try{fs.rmSync(work,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
        const done=finish();report.processed=done;
        const seconds=(Date.now()-started)/1000,remaining=done>0?seconds/done*(queue.length-done):0;
        progress({message:done+' de '+queue.length+' procesados · '+limit+' en paralelo · '+report.added+' nuevos · '+report.duplicates+' repetidos · '+base+' · Restante aprox. '+P.clock(remaining),percent:5+Math.round(95*done/queue.length),processed:done,total:queue.length,remainingSeconds:remaining,workers:limit});
      }
    },deps.signal);
    report.cancelled=!!deps.signal?.aborted;
    if(report.cancelled)report.errors.push('Importación detenida. Los memes guardados se conservan; vuelve a importar el mismo ZIP para continuar.');
    progress({message:report.cancelled?'Importación detenida · '+report.added+' guardados':'Pack listo · '+report.added+' nuevos · '+report.pendingAI+' sin análisis visual IA',percent:report.cancelled?Math.round(100*report.processed/queue.length):100});
    return report;
  } finally {
    try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows puede retener un archivo un momento */ }
  }
}

/** Tres fotogramas (inicio, mitad, final) como JPG. */
async function grabFrames(media, file, duration, temp, signal) {
  const out = [];
  for (const at of [0.15, 0.5, 0.85]) {
    const target = path.join(temp, crypto.randomUUID() + '.jpg');
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', Math.max(0, (duration || 0) * at).toFixed(2), '-i', file,
      '-frames:v', '1', '-threads','1','-vf', 'scale=480:-2', target], signal,null,null,{hardMs:30000}).catch(() => null);
    if (fs.existsSync(target)) out.push(target);
  }
  if (!out.length) throw Error('no se pudo leer la imagen del video');
  return out;
}

/** Una sola extracción de audio; reutilizar las muestras a 8 kHz para la huella. */
async function analyzeAudio(media,whisper,file,temp,signal,whisperGate){
 const C=require('./channel-library.cjs');
 if(!whisper)return {transcript:'',audioHash:await C.audioSignature(media,file,temp,signal)};
 const pcm=path.join(temp,'audio-'+crypto.randomUUID()+'.pcm'),wave=pcm+'.wav';
 await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-i',file,'-t','15','-vn','-ac','1','-ar','16000','-f','s16le',pcm],signal,null,null,{hardMs:30000});
 const samples=fs.readFileSync(pcm),down=Buffer.alloc(Math.floor(samples.length/4)*2);
 for(let i=0;i<down.length;i+=2)down.writeInt16LE(Math.round((samples.readInt16LE(i*2)+samples.readInt16LE(i*2+2))/2),i);
 const audioHash=C.audioFeatures(down);
 // WAV PCM mono, 16 kHz; evita lanzar un segundo FFmpeg.
 const head=Buffer.alloc(44);head.write('RIFF',0);head.writeUInt32LE(36+samples.length,4);head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(16000,24);head.writeUInt32LE(32000,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write('data',36);head.writeUInt32LE(samples.length,40);fs.writeFileSync(wave,Buffer.concat([head,samples]));
 let transcript='';
 if(samples.length&&samples.some(x=>x!==0)){
  try{const r=await whisperGate(()=>media.command(whisper.whisper,['-m',whisper.model,'-f',wave,'-l','auto','-nt','-np','-t','4'],signal,null,null,{hardMs:90000}),signal);transcript=r.stdout.replace(/\[[^\]]*\]|\([^)]*\)/g,' ').replace(/\s+/g,' ').trim();}catch{}
 }
 return {transcript,audioHash};
}
/** Lo que se dice, en el idioma que sea (los memes suelen estar en inglés). */
async function transcribe(media, whisper, file, temp, signal) {
  const wave = path.join(temp, crypto.randomUUID() + '.wav');
  await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wave], signal);
  const r = await media.command(whisper.whisper, ['-m', whisper.model, '-f', wave, '-l', 'auto', '-nt', '-np'], signal);
  return r.stdout.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

// Reanalizar SIN volver a importar ni cambiar IDs, archivos, favoritos o decisiones del usuario.
async function reanalyze(deps,{all=false}={}){
 const {root,media,clips,signal}=deps,C=require('./channel-library.cjs');
 const base=path.join(root,'Temporales');fs.mkdirSync(base,{recursive:true});
 const temp=fs.mkdtempSync(path.join(base,'reanalyze-memes-')),report={updated:0,errors:[],pending:0};
 const items=clips.list(root).filter(c=>c.kind==='meme'&&(all||!c.audioHash||!c.visualHash||!c.emotions?.length||c.analysisMethod!=='visual-ai'));
 try{
  for(const [i,c] of items.entries()){
   if(signal?.aborted)break;
   deps.progress?.({message:'Reanalizando '+(i+1)+' / '+items.length+': '+c.name,percent:Math.round(i/Math.max(1,items.length)*100)});
   try{
    const file=path.join(root,c.file),info=c.still?{duration:0,hasAudio:false}:await media.probe(file);
    const frames=c.still?[file]:await grabFrames(media,file,info.duration,temp,signal);
    const visualHash=await C.visualSignature(frames).catch(()=>[]),audioHash=info.hasAudio?await C.audioSignature(media,file,temp,signal).catch(()=>[]):[];
    let transcript=c.transcript||'';
    if(!transcript&&deps.whisper?.ready&&info.hasAudio)transcript=await transcribe(media,deps.whisper,file,temp,signal).catch(()=> '');
    let described=null;
    if(deps.ai?.available?.())try{const images=await Promise.all(frames.map(f=>require('sharp')(f).resize({width:480,withoutEnlargement:true}).jpeg({quality:70}).toBuffer()));described=(await deps.ai.ask(aiPrompt({base:c.name,transcript}),{images}))?.data;}catch{}
    const inferred=[...new Set([...(Array.isArray(described?.emociones)?described.emociones.map(fold).filter(e=>EMOTION_KEYS.includes(e)):[]),...emotionsOf([c.name,transcript,described?.descripcion].join(' '))])].slice(0,3);
    const patch={visualHash,audioHash,contentHash:c.contentHash||C.hash(file),transcript:transcript.slice(0,400),analyzedAt:new Date().toISOString()};
    if(!c.manualMetadata){patch.emotions=c.emotions?.length&&!described?c.emotions:inferred;patch.use=described?.uso||c.use||'';patch.avoid=described?.evitar||c.avoid||'';patch.description=described?.descripcion||c.description||'';if(described?.nombre)patch.name=displayName({emotion:patch.emotions[0],phrase:described.nombre,base:c.name,duration:info.duration,still:c.still});}
    if(described){patch.analysisMethod='visual-ai';patch.analysisConfidence=described.confianza||'no verificada';}
    if(!((patch.emotions||c.emotions)?.length))report.pending++;
    clips.update(root,c.id,patch);report.updated++;
   }catch(e){report.errors.push(c.name+': '+e.message);}
  }
  // Comparar todos los ya analizados. Marcar solo la copia más reciente y respetar revisiones explícitas.
  const scanned=clips.list(root).filter(c=>c.kind==='meme');
  for(let i=0;i<scanned.length;i++){const c=scanned[i];if(c.duplicateReviewed)continue;
   const duplicateCandidates=scanned.slice(0,i).filter(b=>!b.disabled&&((c.contentHash&&c.contentHash===b.contentHash)||Math.abs((c.duration||0)-(b.duration||0))<1&&(C.visuallySimilar(c.visualHash,b.visualHash)||C.audioSimilar(c.audioHash,b.audioHash)))).map(b=>b.id);
   clips.update(root,c.id,{duplicateCandidates,qualityWarnings:[...(c.qualityWarnings||[]).filter(w=>!w.includes('duplicado')),...(duplicateCandidates.length?['Posible duplicado visual o sonoro; revisar']:[])]});
  }
  deps.progress?.({message:'Reanálisis terminado',percent:100});return report;
 }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}
module.exports = { reanalyze, importPack, emotionsOf, cleanName, displayName, detectChroma, fingerprint, walk, aiPrompt, EMOTIONS, EMOTION_KEYS, MEDIA_EXT, MAX_SECONDS };
