'use strict';
/**
 * Videos largos directos · puente entre la interfaz y el sistema.
 * Módulo independiente: un único canal IPC («direct:call»), su propio evento
 * de progreso («direct:progress») y su propia ruta records://direct/…
 * No modifica los proyectos de Shorts ni las compilaciones de videos largos.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const directStore = require('./direct-store.cjs');
const scripts = require('./direct-script.cjs');
const intel = require('./direct-intel.cjs');
const graphics = require('./direct-graphics.cjs');
const audio = require('./direct-audio.cjs');
const narrator = require('./direct-narrator.cjs');
const render = require('./direct-render.cjs');
const clips = require('./direct-clips.cjs');
const { createYouTube } = require('./direct-youtube.cjs');
const auto = require('./direct-auto.cjs');
const Layout = require('../renderer/direct-layout.js');
const learner = require('./direct-learn.cjs');
const smart = require('./image-smart.cjs');
const ctx = require('./image-context.cjs');
const imageSources = require('./image-sources.cjs');
// En las pruebas, RECORDS_IMAGE_FAKE apunta a un servidor local que hace de buscador.
const smartFetcher = () => process.env.RECORDS_IMAGE_FAKE ? fakeImageFetcher(process.env.RECORDS_IMAGE_FAKE) : imageSources.browserFetch();
function fakeImageFetcher(base) {
  const f = (url, opts) => {
    const u = new URL(url);
    if (/wikidata|wikipedia|bing|duckduckgo|google|yandex|wikimedia/.test(u.hostname)) return fetch(base.replace(/\/$/, '') + '/' + u.hostname + u.pathname + u.search, opts);
    return fetch(url, opts);
  };
  f.fake = true; // sin ventana oculta de Google en las pruebas
  return f;
}
const motion = require('./direct-motion.cjs');
const library = require('./direct-library.cjs');
const rhythm = require('./direct-rhythm.cjs');
const fun = require('./direct-fun.cjs');
const imagePack = require('./direct-image-pack.cjs');
const visual = require('./direct-visual-plan.cjs');
const memePack = require('./direct-meme-pack.cjs');
const memeSuggest = require('./direct-meme-suggest.cjs');
const memeSplit = require('./direct-meme-split.cjs');
const align = require('./direct-align.cjs');
const formats = require('./direct-formats.cjs');
const finalChapters = require('./direct-final-chapters.cjs');

const TYPES = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.srt': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

function streamFile(file, request, {cache=false}={}) {
  const stat = fs.statSync(file), total = stat.size;
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  let start = 0, end = total - 1, status = 200;
  if (range) {
    if (!match) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + total } });
    if (match[1] === '' && match[2] !== '') start = Math.max(0, total - Number(match[2]));
    else { start = Number(match[1]); end = match[2] === '' ? total - 1 : Math.min(total - 1, Number(match[2])); }
    if (!Number.isSafeInteger(start) || start >= total || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + total } });
    status = 206;
  }
  const body = total ? require('node:stream').Readable.toWeb(fs.createReadStream(file, { start, end })) : null;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(total ? end - start + 1 : 0), 'Cache-Control': cache?'private, max-age=60':'no-store' };
  if (status === 206) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total;
  return new Response(body, { status, headers });
}

function install({ app, root, register, dialog, shell, clipboard, safeStorage, window, animation = null, notifyRender = () => {}, storageDiagnostics = () => null }) {
  const media = require('./media.cjs');
  const focusJobs = new Set();
  const send = detail => { const win = window(); if (win && !win.isDestroyed()) win.webContents.send('direct:progress', detail); };
  const clients = require('./network-clients.cjs');
  const { createPublishing } = require('./publishing.cjs');
  // Misma bóveda cifrada que Estadísticas → Conexiones: un canal conectado sirve en ambos sitios.
  const publishing = createPublishing(root, safeStorage, clients);
  const youtube = createYouTube(root, publishing, { open: url => shell.openExternal(url), oauth: clients.googleOAuth });
  // 🧠 IA del editor (Gemini/Groq gratis + IA local opcional) y cerebro que aprende de ti.
  const editorAI = require('./editor-ai.cjs').create(root, safeStorage, process.env.RECORDS_IMAGE_FAKE ? { fetcher: fakeImageFetcher(process.env.RECORDS_IMAGE_FAKE) } : {});
  const brain = require('./editor-brain.cjs').create(root);
  // Catálogo de memes automático (GIPHY o Klipy con tu clave gratis): se llena solo en segundo plano.
  const memes = require('./meme-catalog.cjs').create(root, { keyOf: name => editorAI.keyOf(name), ...(process.env.RECORDS_IMAGE_FAKE ? { fetcher: fakeImageFetcher(process.env.RECORDS_IMAGE_FAKE) } : {}) });
  let memeTimer = null;
  const fillMemes = () => { clearTimeout(memeTimer); memes.fill({ batch: 12 }).then(r => { if (r.cursor < require('./meme-catalog.cjs').SITUATIONS.length && r.reason !== 'sin conexión') memeTimer = setTimeout(fillMemes, 40 * 60000); }).catch(() => {}); };
  // Transcripción lista sin que hagas nada: si Whisper falta, se instala solo («small») al abrir la app.
  if (!process.env.RECORDS_TEST_ROOT && !process.env.CI) setTimeout(() => {
    try {
      const w = intel.whisperConfig(root);
      if (!w.ready || !/small/.test(w.model || '')) require('./whisper-install.cjs').installModel(root, 'small', new AbortController().signal, d => send({ kind: 'whisper', message: d.message, percent: d.percent })).catch(() => {});
    } catch {}
    if (memes.summary().provider) fillMemes();
  }, 15000);
  const searching = new Set();
  function queueSearch(id, sectionId) {
    if (searching.has(sectionId)) return;
    searching.add(sectionId);
    setTimeout(() => smart.fillSection({ root, directStore, media, fetcher: smartFetcher(), ai: editorAI, brain, memes, transcribe: transcriberFor(id), send: d => send({ kind: 'images-bg', id, message: d.stage, percent: d.percent }) }, { id, sectionId })
      .then(r => send({ kind: 'images', id, project: r.project, message: '🔎 Fotos listas para «' + (r.project.sections.find(s => s.id === sectionId)?.title || '') + '» (' + r.placed.length + ')' }))
      .catch(() => {}).finally(() => searching.delete(sectionId)), 4000);
  }
  /** El momento automático que cambias: su foto anterior cuenta como «no me gustó» de ese sitio. */
  function rejectAuto(id, sectionId, autoId) {
    try {
      const p = directStore.read(root, id), sec = p.sections.find(s => s.id === sectionId);
      const l = sec?.layouts.find(x => x.autoId === autoId), img = l && p.images.find(i => i.id === l.imageId);
      if (img?.source?.url || img?.source?.pageUrl) brain.record({ type: 'reject', url: img.source.pageUrl || img.source.url });
    } catch {}
  }
  async function learnImages(id, sectionId) {
    const p = directStore.read(root, id);
    const group = p.sections.find(s => s.id === sectionId)?.part?.group;
    for (const sec of p.sections.filter(s => s.id === sectionId && (s.steps?.imagenes || s.approved))) {
      // Ejemplo de tu estilo para el orquestador: lo que quedó en cada momento.
      try {
        const lines = sec.transcript?.words?.length ? ctx.linesFromWords(sec.transcript.words) : ctx.sentencesOf(sec.text).map((x, i) => ({ start: i * 4, end: i * 4 + 4, text: x.text }));
        const kindOf = l => { const img = p.images.find(i => i.id === l.imageId); return img?.source?.provider === 'tarjeta' ? img.source.kind || 'tarjeta' : l.imageId ? 'foto' : 'camara'; };
        brain.addExample({ title: sec.title, lines, items: [...(sec.layouts || []).map(l => ({ start: l.start, kind: kindOf(l), what: (p.images.find(i => i.id === l.imageId)?.name || '').slice(0, 40) })),
          ...(sec.reactions || []).filter(r => r.kind === 'meme').map(r => ({ start: r.start, kind: 'meme' }))].sort((a, b) => a.start - b.start) });
      } catch {}
      for (const l of (sec.layouts || []).filter(x => x.imageId && Layout.usesImage(x.layout))) {
        const img = p.images.find(i => i.id === l.imageId);
        if (!img || img.source?.provider === 'tarjeta' || img.source?.stat || img.source?.graphic) continue;
        brain.record({ type: 'keep', url: img.source?.pageUrl || img.source?.url, effect: l.effect });
        brain.record({ type: 'length', length: l.end - l.start });
        const item = (sec.autoImages || []).find(a => a.id === l.autoId);
        const match=imagePack.matchFile(img.name||'',p.sections);
        const slot=match?.index===p.sections.indexOf(sec)?imagePack.requirements(p).find(x=>x.sectionId===sec.id)?.slots.find(x=>x.order===match.order):null;
        const query=slot?.query || item?.query || '';
        const file=directStore.resolveFile(root,id,img.file);
        if(img.kind!=='video' && fs.existsSync(file)){const tags=[...(query?[visual.tag(query)]:[]),...(img.tags||[])];const saved=(img.libraryId?library.approve(root,img.libraryId,tags):null)||await library.add(root,file,{name:img.name,tags,source:img.source,approved:true}).catch(()=>null);if(saved){const current=directStore.read(root,id),photo=current.images.find(i=>i.id===img.id);if(photo&&!photo.libraryId){photo.libraryId=saved.id;directStore.write(root,current);}}}
        if (item?.who) {
          const f = directStore.resolveFile(root, id, img.file);
          if (fs.existsSync(f)) brain.bankAdd({ who: item.who, club: item.era?.club || item.club || item.team, year: item.year || item.era?.from || null, role: item.era?.role, buffer: fs.readFileSync(f), source: img.source || {} });
        }
      }
    }
  }
  /** Transcribe una parte con Whisper (si está instalado) y la guarda; devuelve sus palabras. */
  // Share one transcription per recording across images, cuts, and the meme editor.
  const transcriptFlights=new Map(),transcriptQueue=new Map();
  let transcriptTimer=null,backgroundTranscript=false;
  async function ensureTranscript(id,part,{signal,threads=2}={}){
    const M=require('./meme-montage.cjs'),key=id+'|'+part.id+'|'+part.take?.id;
    const fresh=directStore.read(root,id).sections.find(s=>s.id===part.id);
    if(fresh?.take?.id!==part.take?.id)throw Error('La toma cambió');
    if(M.validTranscript(fresh))return fresh.transcript.words;
    if(!intel.whisperConfig(root).ready)return null;
    if(!transcriptFlights.has(key)){
      const task=(async()=>{
        const words=await intel.transcribeFile(root,directStore.resolveFile(root,id,fresh.take.master||fresh.take.original),signal||new AbortController().signal,media,{prompt:align.promptOf(fresh.text),threads});
        const latest=directStore.read(root,id),current=latest.sections.find(s=>s.id===part.id);
        if(current?.take?.id!==fresh.take.id)throw Error('La toma cambió');
        if(!M.validTranscript(current)){
          current.transcript={takeId:current.take.id,words:directStore.normalizeWords(words,current.take.duration),edited:false,engine:'whisper.cpp'};
          directStore.write(root,latest);
          send({kind:'transcript-ready',id,sectionId:current.id,transcript:current.transcript});
        }
        return current.transcript.words;
      })().finally(()=>transcriptFlights.delete(key));
      transcriptFlights.set(key,task);
    }
    const job=transcriptFlights.get(key);if(!signal)return job;
    if(signal.aborted)throw Error('Transcripción cancelada');
    let abort;try{return await Promise.race([job,new Promise((_,reject)=>{abort=()=>reject(Error('Transcripción cancelada'));signal.addEventListener('abort',abort,{once:true});})]);}
    finally{if(abort)signal.removeEventListener('abort',abort);}
  }
  function queueTranscript(id,sectionId){
    if(process.env.RECORDS_TEST_ROOT||!intel.whisperConfig(root).ready)return;
    transcriptQueue.set(id+'|'+sectionId,{id,sectionId});scheduleTranscripts();
  }
  function scheduleTranscripts(){
    if(transcriptTimer||backgroundTranscript||!transcriptQueue.size)return;
    transcriptTimer=setTimeout(async()=>{
      transcriptTimer=null;
      if(exportJob||montageJob||packJob||transcribeJob||chapterJob||masters.running||pilot.running||warmJob||transcriptFlights.size){scheduleTranscripts();return;}
      const [key,next]=transcriptQueue.entries().next().value;transcriptQueue.delete(key);backgroundTranscript=true;
      try{const p=directStore.read(root,next.id),s=p.sections.find(x=>x.id===next.sectionId);if(s?.take&&!s.intro)await ensureTranscript(next.id,s,{threads:2});}
      catch{}finally{backgroundTranscript=false;scheduleTranscripts();}
    },1500);
    transcriptTimer.unref?.();
  }
  const transcriberFor=id=>part=>ensureTranscript(id,part);
  let exportJob = null;
  let activeRender = null;
  let warmJob=null;
  async function stopWarm(){
    if(!warmJob)return;
    const job=warmJob;job.controller.abort();await job.promise.catch(()=>{});
  }
  const renderHistory = require('./render-history.cjs');
  async function trackedExport(id, kind, format, operation) {
    if (exportJob) throw Error('Ya hay una exportación en curso');
    const project = directStore.read(root, id);
    const controller = new AbortController();
    const job = renderHistory.begin(root, id, { title: project.title, format, emit: detail => send({ kind, id, ...detail }) });
    exportJob = controller;
    activeRender = job;
    let result, error, failed = false;
    try {
      await stopWarm();
      result = await operation(controller.signal, detail => job.update(detail));
    } catch (e) { error = e; failed = true; }
    let terminal;
    try {
      const files = failed ? [] : (Array.isArray(result) ? result : [result]).map(r => ({ file: r.file, format: r.format || format, duration: r.duration, width: r.width, height: r.height, size: r.size }));
      terminal = job.finish(failed ? (controller.signal.aborted ? 'cancelled' : 'error') : 'completed', { files, error: error?.message || '' });
      send({ kind: 'render-result', id, result: terminal });
      try { notifyRender(terminal); } catch (e) { console.error('Notificación:', e.message); }
    } finally { exportJob = null; activeRender = null; }
    if (failed) throw error;
    return result;
  }
  let transcribeJob = null;
  let chapterJob = null;
  let montageJob = null;
  let packJob = null;
  const lastAlign = new Map();
  const masters = { queue: [], running: false };

  function queueMaster(id, sectionId) {
    if (!masters.queue.some(x => x.id === id && x.sectionId === sectionId)) masters.queue.push({ id, sectionId });
    if (masters.running) return;
    masters.running = true;
    (async () => {
      while (masters.queue.length) {
        const next = masters.queue.shift();
        try {
          send({ kind: 'master', id: next.id, sectionId: next.sectionId, state: 'working' });
          const take = await directStore.prepareMaster(root, next, new AbortController().signal, media);
          send({ kind: 'master', id: next.id, sectionId: next.sectionId, state: 'ready', take });
        } catch (error) {
          send({ kind: 'master', id: next.id, sectionId: next.sectionId, state: 'error', message: String(error.message || error).slice(0, 300) });
        }
      }
      masters.running = false;
    })();
  }

  async function pick(options) {
    const result = await dialog.showOpenDialog(window(), options);
    return result.canceled ? [] : result.filePaths;
  }

  async function statImages(project, section) {
    const map = {};
    for (const stat of intel.statistics(section)) {
      const key = stat.value + '|' + stat.label;
      let image = project.images.find(i => i.source?.stat === key);
      if (!image) {
        const file = await graphics.statCard(root, stat);
        const saved = await directStore.saveImage(root, project.id, file, { name: 'Gráfico · ' + stat.value + ' ' + stat.label,
          source: { provider: 'Once Records', license: 'Gráfico original generado por la aplicación', attribution: '', stat: key } });
        image = saved.image;
        project = saved.project;
      }
      map[key] = image.id;
    }
    for(const mark of Layout.marks(section.text).marks.filter(m=>m.type==='grafico')){
      const data=graphics.parseEditorial(mark.value);if(!data)continue;
      const key='editorial:'+mark.value;
      let image=project.images.find(i=>i.source?.graphic===key);
      if(!image){
        let photos=[];
        if(data.kind==='fotos'){
          photos=data.rows.map(row=>{const entry=library.list(root).find(x=>x.approved&&visual.matchesTag(x.tags,row.value));return entry?{key:entry.id,file:library.resolve(root,entry.id)}:null;});
          if(photos.some(x=>!x||!fs.existsSync(x.file))||photos[0].key===photos[1].key)continue;
        }
        const file=await graphics.editorialCard(root,data,photos);
        const saved=await directStore.saveImage(root,project.id,file,{name:'Gráfico · '+data.title,source:{provider:'Once Records',graphic:key,editorial:data,license:'Gráfico original',attribution:''}});
        image=saved.image;project=saved.project;
      }
      const fresh=project.sections.find(s=>s.id===section.id);
      if(!fresh.imageIds.includes(image.id))project=directStore.updateSection(root,{id:project.id,sectionId:section.id,patch:{imageIds:[...fresh.imageIds,image.id]}});
    }
    return { map, project: directStore.read(root, project.id) };
  }

  async function transcribeSection(id,sectionId){
    const section=directStore.read(root,id).sections.find(s=>s.id===sectionId);
    if(!section?.take)return false;
    return Boolean((await ensureTranscript(id,section))?.length);
  }

  /** Copia una foto de la biblioteca al proyecto (una sola vez). */
  async function fromLibrary(id, item, tags) {
    const project = directStore.read(root, id);
    const existing = project.images.find(i => i.libraryId === item.id);
    if (existing) return existing;
    const saved = await directStore.saveImage(root, id, library.resolve(root, item.id), { name: item.name, source: item.source });
    const latest = saved.project;
    const image = latest.images.find(i => i.id === saved.image.id);
    image.libraryId = item.id;
    image.tags = [...new Set([...(item.tags || []), ...tags])];
    directStore.write(root, latest);
    library.used(root, item.id);
    return image;
  }

  /**
   * Búsqueda en internet de cualquier imagen (Google, DuckDuckGo, Yandex, Bing, sitios deportivos y
   * Wikimedia), sin filtrar por licencia: tú decides después cuáles usar.
   */
  const webCache = new Map();
  const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  async function webFind(query, want = 24) {
    const found = (await imageSources.search(query, { fetcher: smartFetcher(), want })).results;
    if (!found.length) throw Error('Sin resultados en internet');
    return found.map(c => {
      const key = 'web:' + require('node:crypto').createHash('sha1').update(c.url).digest('hex').slice(0, 20);
      webCache.set(key, c);
      if (webCache.size > 600) webCache.delete(webCache.keys().next().value);
      return { key, c };
    });
  }
  async function webGet(c, query) {
    const got = await smart.download(c, { fetcher: smartFetcher(), min: 1000 });
    const site = hostOf(c.page || c.url);
    return { buffer: got.buffer, name: String(c.title || query || 'Imagen').slice(0, 150),
      source: { provider: site || c.engine || 'internet', title: String(c.title || '').slice(0, 200), pageUrl: c.page || c.url, query } };
  }

  /** Busca una imagen para un nombre: primero la biblioteca propia, después internet (cualquier imagen). */
  function transitionQuery(project, section) {
    const mark = Layout.marks(section.text).marks.find(m => m.type === 'imagen' && m.value.trim());
    if (mark) return mark.value.trim();
    const known = intel.entities(Layout.stripMarks(section.title + ' ' + section.text)).find(e => e.known);
    if (known) return known.name;
    return section.intro ? project.title : section.title;
  }

  async function imageFor(id, query, notes) {
    const project = directStore.read(root, id);
    const tagged = auto.imageTagged(project, query);
    if (tagged) return tagged;
    const own = library.find(root, query, project.images.map(i => i.libraryId).filter(Boolean))[0];
    if (own) return fromLibrary(id, own, [query]);
    try {
      let got = null;
      for (const { c } of (await webFind(query, 12)).slice(0, 8)) { got = await webGet(c, query).catch(() => null); if (got) break; }
      if (!got) { notes.push('Sin foto para «' + query + '»'); return null; }
      const { buffer, source } = got;
      const entry = await library.add(root, buffer, { name: got.name, tags: [query], source }).catch(() => null);
      const saved = await directStore.saveImage(root, id, buffer, { name: got.name, source });
      const latest = saved.project;
      const image = latest.images.find(i => i.id === saved.image.id);
      image.tags = [query];
      if (entry) image.libraryId = entry.id;
      directStore.write(root, latest);
      return image;
    } catch (error) {
      notes.push('Imágenes de internet no disponibles (' + String(error.message).slice(0, 80) + ')');
      return null;
    }
  }

  /**
   * Varias fotos distintas de un mismo tema (para no repetir ninguna en el
   * video): primero de tu biblioteca y luego de internet (cualquier imagen; tú decides cuáles usar).
   */
  async function imagesFor(id, query, count, notes) {
    const found = [];
    let project = directStore.read(root, id);
    const have = new Set(project.images.map(i => i.libraryId).filter(Boolean));
    for (const own of library.find(root, query, [...have]).slice(0, count)) found.push(await fromLibrary(id, own, [query]));
    if (found.length >= count) return found.filter(Boolean);
    try {
      const results = await webFind(query, count + 14);
      project = directStore.read(root, id);
      const known = new Set(project.images.flatMap(i => [i.source?.pageUrl, i.source?.title, i.name]).filter(Boolean));
      let tries = 0;
      for (const { c } of results) {
        if (found.length >= count || tries > count + 10) break;
        if (known.has(c.page) || known.has(c.url)) continue;
        tries++;
        const got = await webGet(c, query).catch(() => null);
        if (!got) continue;
        const { buffer, source } = got;
        const item = { pageUrl: c.page || c.url, title: c.url };
        const entry = await library.add(root, buffer, { name: got.name, tags: [query], source }).catch(() => null);
        const saved = await directStore.saveImage(root, id, buffer, { name: got.name, source });
        const latest = saved.project;
        const image = latest.images.find(i => i.id === saved.image.id);
        image.tags = [query];
        if (entry) image.libraryId = entry.id;
        directStore.write(root, latest);
        known.add(item.pageUrl); known.add(item.title);
        found.push(image);
      }
      if (!found.length) notes.push('Sin foto para «' + query + '»');
    } catch (error) {
      notes.push('Imágenes de internet no disponibles (' + String(error.message).slice(0, 80) + ')');
    }
    return found.filter(Boolean);
  }

  /** Cortes de silencio por el sonido (sin transcripción): pausas de 0,7 s o más, dejando un respiro. */
  async function silenceCuts(id, sectionId, mode = null) {
    await directStore.prepareMaster(root, { id, sectionId }, new AbortController().signal, media);
    let project = directStore.read(root, id);
    let section = project.sections.find(s => s.id === sectionId);
    const file = directStore.resolveFile(root, id, section.take.master || section.take.original);
    // Detector por la onda: niveles reales cada 10 ms en la banda de la voz, doble umbral según el ruido de la toma.
    const levels = await media.levels(file, { seconds: section.take.duration + 1, perSecond: 100 });
    const silenceMode = mode || project.settings.silence?.mode || 'normal';
    const smart = learner.readAll(root).enabled !== false;
    if (smart) await ensureBootstrap(silenceMode);
    // «Volver a detectar» aprende primero de lo que ya corregiste en esta parte.
    if (smart && section.cutProposal?.takeId === section.take.id && section.cutProposal.cuts?.length) {
      const before = learner.profileOf(root, section.take.mic);
      learner.save(root, section.take.mic, learner.learn(before, section.cutProposal, section.cuts, { levels, perSecond: 100, duration: section.take.duration }).profile);
    }
    let cuts;
    let pad = null;
    if (smart) {
      const profile = learner.profileOf(root, section.take.mic);
      const cfg = learner.MODES[silenceMode] || learner.MODES.normal;
      pad = { before: profile.pad.before ?? cfg.before, after: profile.pad.after ?? cfg.after, start: profile.pad.start ?? cfg.before, end: profile.pad.end ?? cfg.after };
      cuts = learner.detect(levels, 100, section.take.duration, { mode: silenceMode, profile });
      // Lees el guion: con la voz alineada al texto se quitan los errores de lectura y ningún corte toca una palabra.
      let words = section.transcript?.takeId === section.take.id ? section.transcript.words : null;
      if (!words?.length && intel.whisperConfig(root).ready) {
        send({ kind: 'whisper', id, sectionId, message: 'Comparando tu voz con el guion…' });
        if (await transcribeSection(id, sectionId).catch(() => false)) {
          section = directStore.read(root, id).sections.find(s => s.id === sectionId);
          words = section.transcript?.words || null;
        }
      }
      if (words?.length) {
        const an = learner.analyse(levels, 100, section.take.duration);
        const refined = align.refineCuts(cuts, { text: section.text, words, duration: section.take.duration, pad, measure: (a, b) => learner.measure(an, a, b, section.take.duration) });
        cuts = refined.cuts;
        lastAlign.set(sectionId, refined.stats);
      } else if (section.take.prompter?.length >= 3) {
        // Sin Whisper: las relecturas se ven en el teleprompter (cuando vuelves atrás para leer otra vez).
        const an = learner.analyse(levels, 100, section.take.duration);
        for (const r of align.prompterRepeats(section.take.prompter, { duration: section.take.duration, pauses: cuts.filter(c => c.kind === 'pausa') })) {
          if (cuts.some(c => c.kind === 'repeticion' && Math.min(c.end, r.end) - Math.max(c.start, r.start) > 0.3)) continue;
          cuts.push({ start: r.start, end: r.end, kind: 'repeticion', reason: 'Volviste atrás en el teleprompter: posible relectura (' + r.words + ' palabras)', f: { ...learner.measure(an, r.start, r.end, section.take.duration), sim: 0.75 },
            p: 0.48, auto: true, enabled: false, suggested: true });
        }
        cuts.sort((a, b) => a.start - b.start);
      }
    } else cuts = auto.voiceCuts(levels, 100, section.take.duration, { mode: silenceMode });
    // Lo que dejaste a mano («Dejarlo») se respeta al volver a detectar.
    const kept = section.cuts.filter(c => c.auto && c.enabled === false && !c.suggested);
    for (const c of cuts) {
      const k = kept.find(x => Math.min(x.end, c.end) - Math.max(x.start, c.start) > 0.5 * (c.end - c.start));
      if (k) { c.enabled = false; if (k.deleted) c.deleted = true; }
    }
    project = directStore.updateSection(root, { id, sectionId, patch: { cuts: [...section.cuts.filter(c => !c.auto), ...cuts] } });
    if (!smart) return project;
    // Se guarda la propuesta (con sus medidas) para aprender al aprobar.
    section = project.sections.find(s => s.id === sectionId);
    const measured = section.cuts.filter(c => c.auto).map(c => {
      const m = cuts.find(x => Math.abs(x.start - c.start) < 0.02 && Math.abs(x.end - c.end) < 0.02);
      return m ? { id: c.id, start: c.start, end: c.end, kind: m.kind, suggested: m.suggested === true, f: m.f, p: m.p } : null;
    }).filter(Boolean);
    return directStore.setCutProposal(root, { id, sectionId, proposal: { at: new Date().toISOString(), mode: silenceMode, mic: section.take.mic || '', pad, cuts: measured } });
  }

  /** Primera vez: la app aprende de las partes ya aprobadas en tus proyectos de este PC (una sola vez). */
  let booting = null;
  function ensureBootstrap(mode = 'normal') {
    if (learner.readAll(root).bootstrapped) return Promise.resolve();
    booting ||= (async () => {
      const projects = directStore.listProjects(root).map(x => { try { return directStore.read(root, x.id); } catch { return null; } }).filter(Boolean);
      await learner.bootstrap(root, projects, (project, s) => media.levels(directStore.resolveFile(root, project.id, s.take.master || s.take.original), { seconds: s.take.duration + 1, perSecond: 100 }), { mode });
    })().catch(() => {}).finally(() => { booting = null; });
    return booting;
  }

  /** Al aprobar una parte, la app aprende de cómo dejaste sus cortes (en segundo plano). */
  async function learnFromApproval(id, sectionId) {
    const project = directStore.read(root, id);
    const section = project.sections.find(s => s.id === sectionId);
    if (!section?.take || section.cutProposal?.takeId !== section.take.id || learner.readAll(root).enabled === false) return null;
    const file = directStore.resolveFile(root, id, section.take.master || section.take.original);
    const levels = await media.levels(file, { seconds: section.take.duration + 1, perSecond: 100 }).catch(() => null);
    const { profile, summary } = learner.learn(learner.profileOf(root, section.take.mic), section.cutProposal, section.cuts, { levels, perSecond: 100, duration: section.take.duration });
    learner.save(root, section.take.mic, profile);
    directStore.setCutProposal(root, { id, sectionId, proposal: null });
    return summary;
  }

  /** Composición de una parte: propuesta + ritmo (lo manual se respeta salvo `force`). */
  async function composeSection(id, sectionId, notes = [], force = false) {
    let project = directStore.read(root, id);
    let section = project.sections.find(s => s.id === sectionId);
    if(section.approved||section.steps?.imagenes){notes.push('Se respetaron las imágenes aprobadas');return project;}
    if (force) project = directStore.updateSection(root, { id, sectionId, patch: { layouts: [] } });
    section = project.sections.find(s => s.id === sectionId);
    if (section.layouts.length && section.layouts.some(l => l.source !== 'auto')) { notes.push('Se respetó tu composición manual'); return directStore.updateSection(root,{id,sectionId,patch:{layouts:imagePack.mergeLayouts(project,section)}}); }
    if(Layout.marks(section.text).marks.some(m=>m.type==='grafico')){project=(await statImages(project,section)).project;section=project.sections.find(s=>s.id===sectionId);}
    const named = section.imageIds.some(id => { const image=project.images.find(x=>x.id===id); const m=image && imagePack.matchFile(image.name || '',project.sections); return m?.index===project.sections.indexOf(section) && m.order>0; });
    if ((named||section.imagePlan) && section.take) return directStore.updateSection(root,{id,sectionId,patch:{layouts:imagePack.mergeLayouts(project,section)}});
    const stats = await statImages(project, section);
    project = stats.project;
    section = project.sections.find(s => s.id === sectionId);
    const proposal = intel.propose(project, section, { statImages: stats.map });
    project = directStore.updateSection(root, { id, sectionId, patch: { layouts: auto.applyMarks(project, section, proposal.layouts) } });
    section = project.sections.find(s => s.id === sectionId);
    const paced = rhythm.apply(project, section, { sectionIndex: project.sections.indexOf(section) });
    notes.push(...paced.notes);
    return paced.changed ? directStore.updateSection(root, { id, sectionId, patch: { layouts: paced.layouts } }) : project;
  }

  // ── Piloto automático ───────────────────────────────────────────────────
  const pilot = { queue: [], running: false, current: null };
  function queuePilot(id, sectionId) {
    if (!pilot.queue.some(x => x.id === id && x.sectionId === sectionId)) pilot.queue.push({ id, sectionId });
    if (pilot.running) return;
    pilot.running = true;
    (async () => {
      while (pilot.queue.length) {
        const next = pilot.queue.shift();
        pilot.current = next;
        try { await autopilotSection(next.id, next.sectionId); }
        catch (error) {
          try {
            const p = directStore.read(root, next.id);
            const s = p.sections.find(x => x.id === next.sectionId);
            if (s) { s.auto = { state: 'error', at: new Date().toISOString(), notes: [String(error.message || error).slice(0, 300)] }; directStore.write(root, p); }
          } catch { /* proyecto eliminado */ }
          send({ kind: 'auto', id: next.id, sectionId: next.sectionId, state: 'error', message: 'Piloto automático: ' + String(error.message || error).slice(0, 200) });
        }
        if (!pilot.queue.some(x => x.id === next.id)) await autopilotProject(next.id).catch(error => send({ kind: 'auto', id: next.id, state: 'error', message: 'Piloto automático: ' + error.message }));
      }
      pilot.current = null;
      pilot.running = false;
    })();
  }

  async function autopilotSection(id, sectionId) {
    const notes = [];
    const step = (message, percent) => send({ kind: 'auto', id, sectionId, state: 'working', percent, message });
    const mark = (state) => { const p = directStore.read(root, id); const s = p.sections.find(x => x.id === sectionId); if (s) { s.auto = { state, at: new Date().toISOString(), notes }; directStore.write(root, p); } return p; };
    let project = directStore.read(root, id);
    let section = project.sections.find(s => s.id === sectionId);
    if (!section?.take || section.approved) return;
    const settings = project.settings.autopilot;
    mark('trabajando');
    step('Preparando la toma de «' + section.title + '»', 5);
    await directStore.prepareMaster(root, { id, sectionId }, new AbortController().signal, media);
    // La transcripción es opcional (desactivada por defecto): sin ella los silencios se detectan por el sonido.
    if (settings.transcribe && intel.whisperConfig(root).ready) {
      step('Transcribiendo «' + section.title + '» en tu PC', 20);
      await transcribeSection(id, sectionId);
    }
    project = directStore.read(root, id);
    section = project.sections.find(s => s.id === sectionId);
    if (settings.cuts && !(section.transcript?.takeId === section.take.id)) {
      step('Quitando silencios', 45);
      project = await silenceCuts(id, sectionId);
      section = project.sections.find(s => s.id === sectionId);
      const removed = section.take.duration - Layout.keptDuration(section.cuts, section.take.duration);
      if (removed > 0.2) notes.push('Recortados ' + removed.toFixed(1).replace('.', ',') + ' s de silencios');
    } else if (settings.cuts) {
      step('Quitando silencios y frases repetidas', 45);
      const manual = (section.cuts || []).filter(c => !c.auto);
      const cuts = [...manual, ...auto.autocut(section)];
      project = directStore.updateSection(root, { id, sectionId, patch: { cuts } });
      section = project.sections.find(s => s.id === sectionId);
      const removed = Layout.keptDuration([], section.take.duration) - Layout.keptDuration(section.cuts, section.take.duration);
      if (removed > 0.2) notes.push('Recortados ' + removed.toFixed(1).replace('.', ',') + ' s de silencios y repeticiones');
    }
    if (settings.images) {
      step('Buscando imágenes de lo que mencionas', 60);
      const marks = Layout.marks(section.text).marks;
      const queries = [...marks.filter(m => m.type === 'imagen').map(m => m.value)];
      const spoken = section.transcript?.takeId === section.take.id ? section.transcript.words.map(w => w.text).join(' ') : '';
      const names = intel.entities(Layout.stripMarks(section.text) + ' ' + spoken).filter(e => e.known && e.type !== 'competicion');
      for (const e of names) if (!queries.some(q => Layout.normalize(q).includes(Layout.normalize(e.name)))) queries.push(e.name);
      // Hacen falta muchas fotos distintas: una nueva cada ~2 cambios de ritmo.
      const seconds = project.settings.rhythm?.seconds || 4;
      const length = Layout.keptDuration(section.cuts, section.take.duration);
      const target = Math.min(24, Math.max(3, Math.ceil(length / (seconds * 2))));
      const have = section.imageIds.length;
      const ids = [];
      const topics = queries.slice(0, 8);
      for (const [i, query] of topics.entries()) {
        const want = Math.ceil(Math.max(0, target - have - ids.length) / (topics.length - i));
        if (want <= 0) { const image = await imageFor(id, query, notes); if (image) ids.push(image.id); continue; }
        for (const image of await imagesFor(id, query, want, notes)) ids.push(image.id);
      }
      for (const m of marks.filter(x => x.type === 'dato')) {
        const stat = auto.markStat(m.value);
        project = directStore.read(root, id);
        if (!project.images.some(i => i.source?.stat === auto.statKey(stat))) {
          const file = await graphics.statCard(root, stat);
          const saved = await directStore.saveImage(root, id, file, { name: 'Gráfico · ' + m.value, source: { provider: 'Once Records', license: 'Gráfico original generado por la aplicación', attribution: '', stat: auto.statKey(stat) } });
          ids.push(saved.image.id);
        }
      }
      project = directStore.read(root, id);
      section = project.sections.find(s => s.id === sectionId);
      if (ids.length) project = directStore.updateSection(root, { id, sectionId, patch: { imageIds: [...new Set([...section.imageIds, ...ids])] } });
    }
    step('Componiendo la sección', 80);
    project = directStore.read(root, id);
    section = project.sections.find(s => s.id === sectionId);
    if (!section.steps?.imagenes && (!section.layouts.length || section.layouts.every(l => l.source === 'auto'))) {
      const stats = await statImages(project, section);
      project = stats.project;
      section = project.sections.find(s => s.id === sectionId);
      const proposal = intel.propose(project, section, { statImages: stats.map });
      project = directStore.updateSection(root, { id, sectionId, patch: { layouts: auto.applyMarks(project, section, proposal.layouts) } });
      // Ritmo: nunca más de 3-5 s sin un cambio, imágenes sin repetir y siempre en movimiento.
      section = project.sections.find(s => s.id === sectionId);
      const paced = rhythm.apply(project, section, { sectionIndex: project.sections.indexOf(section) });
      if (paced.changed) directStore.updateSection(root, { id, sectionId, patch: { layouts: paced.layouts } });
      notes.push(...paced.notes);
      // Si el proyecto ya pasó por «Editar automáticamente», las reacciones de esta parte se rehacen para la toma nueva.
      project = directStore.read(root, id);
      section = project.sections.find(s => s.id === sectionId);
      if (!section.steps?.extras && project.preview && (section.reactions || []).some(r => r.source === 'auto' || r.start > section.take.duration)) {
        const fresh = fun.plan(project)[sectionId] || [];
        directStore.updateSection(root, { id, sectionId, patch: { reactions: fresh.filter(r => r.start <= section.take.duration && !(r.source==='auto'&&r.kind==='texto')) } });
      }
    } else notes.push('Se respetó tu composición manual');
    const directives = auto.sectionDirectives(section);
    const patch = {};
    if (directives.mood && section.audio.mood === 'auto' && !section.audio.musicId) patch.audio = { mood: directives.mood };
    if (directives.transition && section.transition.style === 'auto') patch.transition = { style: directives.transition };
    if (Object.keys(patch).length) directStore.updateSection(root, { id, sectionId, patch });
    project = mark('listo');
    send({ kind: 'auto', id, sectionId, state: 'listo', percent: 100, message: '«' + section.title + '» lista', project });
  }

  /**
   * Cuando todo está grabado y procesado, el piloto solo prepara los datos de
   * YouTube y avisa. Nunca une ni exporta por su cuenta: el video final se arma
   * al pulsar «Exportar», cuando ya revisaste y aprobaste cada parte.
   */
  async function autopilotProject(id) {
    const project = directStore.read(root, id);
    if (!project.settings.autopilot.enabled || !project.sections.length) return;
    if (!project.sections.every(s => s.take && s.auto?.state === 'listo')) return;
    const meta = auto.suggestMetadata(project);
    directStore.saveSettings(root, { id, youtube: { title: project.youtube.title || meta.title, description: project.youtube.description || meta.description,
      tags: project.youtube.tags?.length ? project.youtube.tags : meta.tags, comment: project.youtube.comment || meta.comment, privacy: project.youtube.privacy } });
    send({ kind: 'auto', id, state: 'terminado', percent: 100, message: 'Todo grabado y preparado. Revisa y edita lo que quieras; el video se une al pulsar «Exportar»', project: directStore.read(root, id) });
  }

  const waves = new Map();
  const handlers = {
    'list': () => ({ projects: directStore.listProjects(root), storage: directStore.storageInfo(root), paths: storageDiagnostics() }),
    'create': data => directStore.createProject(root, data),
    'get': ({ id }) => {
      const project = directStore.read(root, id);
      // Fotos de antes: se analiza en segundo plano dónde está lo importante y se recomponen los bloques automáticos.
      if (directStore.needsFocus(project) && !focusJobs.has(id)) {
        focusJobs.add(id);
        directStore.refreshFocus(root, id)
          .then(r => send({ kind: 'compose', id, project: r.project, analyzed: r.analyzed }))
          .catch(() => {}).finally(() => focusJobs.delete(id));
      }
      return project;
    },
    'rename': data => directStore.renameProject(root, data),
    'delete': data => directStore.deleteProject(root, data),
    'storage': () => directStore.storageInfo(root),
    'open.folder': ({ id }) => shell.openPath(directStore.projectDir(root, id)),
    'open.export': ({ id, file }) => { shell.showItemInFolder(directStore.resolveFile(root, id, file)); return true; },

    // Capítulos del MP4 devuelto por un editor externo: nunca sustituye las exportaciones.
    'chapters.get': ({ id }) => finalChapters.read(root,id),
    'chapters.import': async ({ id, source }) => {
      if(chapterJob||transcribeJob||exportJob||montageJob||packJob)throw Error('Hay otro proceso en curso');
      directStore.read(root,id);
      const [file]=source?[source]:await pick({title:'Seleccionar el video definitivo del editor',properties:['openFile'],filters:[{name:'Video MP4',extensions:['mp4']}]});
      if(!file)return null;
      if(chapterJob||transcribeJob||exportJob||montageJob||packJob)throw Error('Hay otro proceso en curso');
      chapterJob=finalChapters.analyze({root,id,source:file,media,intel,ai:editorAI,progress:(percent,message)=>send({kind:'final-chapters',id,percent,message})});
      try{return await chapterJob;}finally{chapterJob=null;}
    },
    'chapters.save': ({id,version,changes}) => {
      if(chapterJob)throw Error('Espera a que termine el análisis');
      return finalChapters.revise(root,id,version,changes);
    },
    // Guion
    'script.file': async () => {
      const [file] = await pick({ title: 'Importar guion', properties: ['openFile'],
        filters: [{ name: 'Guiones (PDF, Word, texto, Markdown)', extensions: ['pdf', 'docx', 'txt', 'md', 'markdown'] }] });
      if (!file) return null;
      const result = await scripts.readScriptFile(file);
      return { ...result, sections: scripts.parseSections(result.text) };
    },
    'script.parse': ({ text }) => scripts.parseSections(text),
    // Copia al portapapeles de Windows (más fiable que el del navegador).
    'clipboard.write': ({ text }) => { clipboard.writeText(String(text ?? '').slice(0, 200000)); return true; },
    'script.apply': data => directStore.importScript(root, data),
    'section.update': data => directStore.updateSection(root, data),
    'section.add': data => directStore.addSection(root, data),
    'section.remove': data => directStore.removeSection(root, data),
    'section.move': data => directStore.moveSection(root, data),
    'settings.save': data => directStore.saveSettings(root, data),

    // Grabación
    'take.begin': data => directStore.beginTake(root, data),
    'take.append': data => directStore.appendTake(root, data),
    'take.inspect': async data => { await directStore.indexTake(root, data, media); return directStore.inspectTake(root, data, media); },
    'take.discard': data => directStore.discardTake(root, data),
    'take.pending': ({ id }) => directStore.pendingTakes(root, id),
    'take.resume': async data => {
      const point = await directStore.resumePoint(root, data, media);
      // Con Whisper instalado se reconoce lo último dicho para colocar el teleprompter.
      point.heard = await intel.heardBefore(root, directStore.spliceFile(root, data.id, data.source), point.cut, media).catch(() => '');
      return point;
    },
    'take.join': data => directStore.joinTake(root, data, media),
    'take.commit': async data => {
      const result = await directStore.commitTake(root, data, media);
      if (result.project.settings.autopilot.enabled) queuePilot(data.id, result.sectionId);
      else queueMaster(data.id, result.sectionId);
      queueTranscript(data.id,result.sectionId);
      // Buscar fotos mientras grabas: al terminar una parte, la búsqueda inteligente empieza sola en segundo plano.
      if (!process.env.RECORDS_TEST_ROOT && editorAI.status().searchWhileRecording !== false) queueSearch(data.id, result.sectionId);
      return result;
    },
    'master.prepare': ({ id, sectionId }) => { queueMaster(id, sectionId); return true; },

    // Imágenes
    'image.import': async ({ id, sectionId }) => {
      const files = await pick({ title: 'Añadir fotografías propias', properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif'] }] });
      const added = [], errors = [];
      for (const file of files) {
        try { added.push((await directStore.importImageFile(root, id, file)).image); }
        catch (error) { errors.push(path.basename(file) + ': ' + error.message); }
      }
      if (sectionId && added.length) {
        const project = directStore.read(root, id);
        const section = project.sections.find(s => s.id === sectionId);
        if (section) directStore.updateSection(root, { id, sectionId, patch: { imageIds: [...section.imageIds, ...added.map(i => i.id)] } });
      }
      return { added, errors, project: directStore.read(root, id) };
    },
    // 📦 Imágenes de todo el video: prompt único y subida de una vez (fotos o ZIP).
    'images.prompt': async ({ id, sectionId }) => {
      let project = directStore.read(root, id);
      if(sectionId){const s=project.sections.find(x=>x.id===sectionId);if(s?.take&&!s.imagePlan&&require('../renderer/direct-sequence.js').allowed(project.sections,sectionId)){await ensureTranscript(id,s).catch(()=>null);project=directStore.read(root,id);}}
      if(imagePack.freezePlan(project,sectionId)){directStore.write(root,project);project=directStore.read(root,id);}
      // Reutiliza solo coincidencias explícitas y aprobadas; nunca pisa montajes aprobados o manuales.
      const used=new Set(project.images.map(x=>x.libraryId).filter(Boolean));
      for(const sec of project.sections.filter(s=>(!sectionId||s.id===sectionId)&&s.take&&!s.approved&&!s.steps?.imagenes&&!s.layouts.some(l=>l.source!=='auto'))){if(Layout.marks(sec.text).marks.some(m=>m.type==='grafico'))project=(await statImages(project,sec)).project;}
      for(const part of imagePack.requirements(project).filter(x=>!sectionId||x.sectionId===sectionId)){
        const sec=project.sections.find(s=>s.id===part.sectionId);
        if(sec.approved||sec.steps?.imagenes)continue;
        let reused=0;
        for(const slot of part.slots.filter(x=>x.kind==='image'&&x.query&&!part.assigned.has(x.order))){
          const own=library.list(root).find(x=>x.approved&&!used.has(x.id)&&visual.matchesTag(x.tags,slot.query)&&fs.existsSync(library.resolve(root,x.id)));
          if(!own)continue;
          const name=part.code+'_'+String(slot.order).padStart(2,'0')+'.jpg';
          const saved=await directStore.saveImage(root,id,library.resolve(root,own.id),{name,tags:own.tags,source:own.source});
          const image=saved.project.images.find(x=>x.id===saved.image.id); image.libraryId=own.id;
          directStore.write(root,saved.project); library.used(root,own.id);used.add(own.id);reused++;
          const latest=directStore.read(root,id).sections.find(x=>x.id===sec.id);
          project=directStore.updateSection(root,{id,sectionId:sec.id,patch:{imageIds:[...new Set([...latest.imageIds,image.id])]}});
        }
        const fresh=project.sections.find(x=>x.id===sec.id);
        if((reused||part.unplaced||part.slots.some(x=>x.kind==='graphic'))&&fresh.take)project=directStore.updateSection(root,{id,sectionId:sec.id,patch:{layouts:imagePack.mergeLayouts(project,fresh)}});
      }
      const plan = imagePack.requirements(project).filter(x => !sectionId || x.sectionId === sectionId);
      const text = imagePack.buildPrompt(project, { sectionId });
      clipboard.writeText(text);
      return { text, project, parts: plan.length, count: plan.reduce((n,x)=>n+x.count,0), missing:plan.reduce((n,x)=>n+x.missing,0), available:plan.reduce((n,x)=>n+x.have,0), pending: plan.filter(x=>!x.recorded).length };
    },
    'images.clear.part':async({id,sectionId})=>{
      const p=directStore.read(root,id),s=p.sections.find(x=>x.id===sectionId);
      if(!s||s.approved||s.steps?.imagenes||!require('../renderer/direct-sequence.js').allowed(p.sections,sectionId))throw Error('Reabre el paso Imágenes de esta parte');
      const answer=await dialog.showMessageBox(window(),{type:'warning',title:'Quitar fotos de esta parte',message:'¿Quitar las fotografías de esta subsección?',detail:'Se liberan los intervalos de esta parte. Se mantienen grabaciones, biblioteca, fotos de otras partes y clips.',buttons:['Cancelar','Quitar fotos'],cancelId:0,defaultId:0});
      if(answer.response!==1)return {canceled:true,project:p};
      const latest=directStore.read(root,id),sec=latest.sections.find(x=>x.id===sectionId);
      if(sec.approved||sec.steps?.imagenes)throw Error('La parte ya fue aprobada');
      const photos=new Set(latest.images.filter(i=>i.kind!=='video').map(i=>i.id));
      const removed=new Set([...sec.imageIds,...sec.layouts.map(l=>l.imageId)].filter(i=>photos.has(i)));
      const project=directStore.updateSection(root,{id,sectionId,patch:{imageIds:sec.imageIds.filter(i=>!photos.has(i)),layouts:sec.layouts.filter(l=>!photos.has(l.imageId))}});
      return {project,removed:removed.size,errors:[]};
    },
    'images.clear': async ({ id }) => {
      if (pilot.current?.id === id || pilot.queue.some(x=>x.id===id)) throw Error('Espera a que termine el procesamiento de este video');
      const choice = await dialog.showMessageBox(window(), { type:'warning', title:'Eliminar todas las imágenes', message:'¿Eliminar todas las imágenes de este video?', detail:'Se eliminan las fotos y sus asignaciones. Se conservan guion, grabaciones, cortes, audio, clips y biblioteca global.', buttons:['Cancelar','Eliminar todas'], defaultId:0, cancelId:0 });
      if (choice.response !== 1) return { canceled:true, project:directStore.read(root,id) };
      return directStore.clearImages(root,{id});
    },
    'images.plan': ({id})=>imagePack.summaryPlan(directStore.read(root,id)),
    'images.slot.import': async ({id,sectionId,order,paste=false})=>{
      let p=directStore.read(root,id),s=p.sections.find(x=>x.id===sectionId);
      if(!s?.take||s.approved||s.steps?.imagenes||!require('../renderer/direct-sequence.js').allowed(p.sections,sectionId))throw Error('Reabre el paso Imágenes de esta parte');
      if(imagePack.freezePlan(p,sectionId))directStore.write(root,p);
      let plan=imagePack.requirements(p).find(x=>x.sectionId===sectionId);
      const target=plan.slots.find(x=>x.kind==='image'&&x.order===Number(order));if(!target)throw Error('Este intervalo ya no está en el plan');
      if(plan.exactIds.has(target.order)||plan.manualOrders.has(target.order))return directStore.updateSection(root,{id,sectionId,patch:{layouts:imagePack.mergeLayouts(p,s)}});
      let input;if(paste){const picture=clipboard.readImage();if(picture.isEmpty())throw Error('Copia primero una imagen');input=picture.toPNG();}else{[input]=await pick({title:'Elegir foto para '+plan.code+'_'+String(order).padStart(2,'0'),properties:['openFile'],filters:[{name:'Imágenes',extensions:['jpg','jpeg','png','webp','gif','bmp','tif','tiff','avif']}]});if(!input)return p;}
      p=directStore.read(root,id);s=p.sections.find(x=>x.id===sectionId);plan=imagePack.requirements(p).find(x=>x.sectionId===sectionId);if(!s?.take||s.approved||s.steps?.imagenes||!plan?.slots.some(x=>x.kind==='image'&&x.order===Number(order))||plan.exactIds.has(Number(order))||plan.manualOrders.has(Number(order)))throw Error('El intervalo cambió: vuelve a seleccionarlo');
      const check=await require('./direct-image-check.cjs').inspect(editorAI,input,target);if(check.status==='mismatch')throw Error('La foto no corresponde al intervalo: '+check.reason);
      const saved=await directStore.saveImage(root,id,input,{name:plan.code+'_'+String(order).padStart(2,'0')+'.jpg',tags:target.query?[visual.tag(target.query)]:[],source:{provider:'propia',slotOrigin:'import',license:'Imagen proporcionada por el usuario',visualCheck:check}});
      p=directStore.read(root,id);s=p.sections.find(x=>x.id===sectionId);if(s.approved||s.steps?.imagenes)throw Error('La parte fue aprobada durante la importación');
      p=directStore.updateSection(root,{id,sectionId,patch:{imageIds:[...s.imageIds,saved.image.id]}});s=p.sections.find(x=>x.id===sectionId);return directStore.updateSection(root,{id,sectionId,patch:{layouts:imagePack.mergeLayouts(p,s)}});
    },
    'images.place': ({id,sectionId})=>{const p=directStore.read(root,id),s=p.sections.find(s=>s.id===sectionId);if(!s?.take||s.approved||s.steps?.imagenes||!require('../renderer/direct-sequence.js').allowed(p.sections,sectionId))throw Error('Reabre el paso Imágenes de esta parte');return directStore.updateSection(root,{id,sectionId,patch:{layouts:imagePack.mergeLayouts(p,s)}});},
    'images.bulk': async ({ id, sectionId=null }) => {
      const initial=directStore.read(root,id),selected=sectionId?initial.sections.find(s=>s.id===sectionId):null;
      if(sectionId&&!selected)throw Error('Parte no encontrada');
      if(sectionId&&!require('../renderer/direct-sequence.js').allowed(initial.sections,sectionId))throw Error('Completa las subsecciones anteriores');
      if(selected&&(selected.approved||selected.steps?.imagenes))throw Error('Reabre el paso Imágenes de esta parte antes de importar.');
      const scope=selected?imagePack.codeOf(initial.sections.indexOf(selected))+' · '+imagePack.describePart(selected):'todo el video';
      // Windows no permite elegir archivos y carpetas en el mismo diálogo: se pregunta primero.
      const choice = (await dialog.showMessageBox(window(), { type: 'question', title: 'Subir imágenes de '+scope,
        message: '¿Qué quieres subir?', detail: selected?'Solo se importarán imágenes pendientes con el código de esta parte. Las imágenes existentes se conservan.':'Carpeta completa: incluye sus subcarpetas (P02, P03…) y los ZIP que tenga dentro.\nFotos o ZIP: eliges uno o varios archivos.',
        buttons: ['Carpeta completa', 'Fotos o ZIP', 'Cancelar'], defaultId: 0, cancelId: 2 })).response;
      if (choice === 2) return { canceled: true, project: directStore.read(root, id) };
      let files;
      if (choice === 0) {
        const [folder] = await pick({ title: 'Elige la carpeta con las imágenes del video', properties: ['openDirectory'] });
        files = folder ? imagePack.walkFolder(folder) : [];
        if (folder && !files.length) throw Error('Esa carpeta no tiene imágenes ni ZIP');
      } else {
        files = await pick({ title: 'Subir imágenes de '+scope, properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Imágenes o ZIP', extensions: ['zip', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif'] }] });
      }
      if (!files.length) return { canceled: true, project: directStore.read(root, id) };
      send({ kind: 'images', id, message: 'Repartiendo las imágenes por partes…', percent: 10 });
      const before=directStore.read(root,id);if(imagePack.freezePlan(before,sectionId))directStore.write(root,before);
      const result = await imagePack.importPack(directStore.read(root, id), files, {
        saveImage: async (input,name,tags,context)=>{
          const checker=require('./direct-image-check.cjs'),check=await checker.inspect(editorAI,input,context?.slot);
          if(check.status==='mismatch')throw Error('La foto no corresponde al intervalo: '+check.reason);
          const hash=require('node:crypto').createHash('sha256').update(input).digest('hex');
          const latest=directStore.read(root,id),s=latest.sections.find(x=>x.id===context?.sectionId);
          const old=latest.images.find(i=>s?.imageIds.includes(i.id)&&i.source?.contentHash===hash&&i.name===name);
          if(old)return old;
          return (await directStore.saveImage(root,id,input,{name,tags,source:{provider:'propia',slotOrigin:'import',license:'Imagen proporcionada por el usuario',attribution:'',contentHash:hash,visualCheck:check}})).image;
        },
        // Una foto nueva con el mismo código y número (P03_01…) sustituye a la anterior de esa parte.
        assign: async (sectionId, entries) => {
          const project = directStore.read(root, id);
          const index = project.sections.findIndex(x => x.id === sectionId);
          const s = project.sections[index];
          if (!s || s.approved || s.steps?.imagenes) return;
          const keep = s.imageIds; // Importación aditiva; nunca quitar una imagen existente.
          directStore.updateSection(root, { id, sectionId, patch: { imageIds: [...new Set([...keep, ...entries.map(e => e.id)])] } });
        }
      },{sectionId});
      // Colocar en la pista las partes ya grabadas; una composición manual se respeta.
      const notes = [];
      const recover=new Set(result.parts.map(x=>x.sectionId));
      if(sectionId&&result.imageFiles>0)recover.add(sectionId);
      const Q=require('../renderer/direct-sequence.js');
      for (const part of [...recover].map(sectionId=>({sectionId,code:imagePack.codeOf(directStore.read(root,id).sections.findIndex(s=>s.id===sectionId))}))) {
        const s = directStore.read(root, id).sections.find(x => x.id === part.sectionId);
        if (s?.take && !s.approved && !s.steps?.imagenes && Q.allowed(directStore.read(root,id).sections,s.id)) {
          try {
            const project = directStore.read(root,id);
            const section = project.sections.find(x=>x.id===part.sectionId);
            directStore.updateSection(root,{id,sectionId:part.sectionId,patch:{layouts:imagePack.mergeLayouts(project,section)}});
          } catch(error) { notes.push(part.code+': '+error.message); }
        }
      }
      send({ kind: 'images', id, message: 'Imágenes repartidas', percent: 100 });
      const project = directStore.read(root,id);
      return { ...result, notes, scope, plan:imagePack.summaryPlan(project).filter(x=>!sectionId||x.sectionId===sectionId), project };
    },
    'image.paste': async ({ id }) => {
      const picture = clipboard.readImage();
      if (picture.isEmpty()) throw Error('Copia primero una imagen');
      return directStore.saveImage(root, id, picture.toPNG(), { name: 'Imagen pegada' });
    },
    'image.remove': data => directStore.removeImage(root, data),
    'image.crop': data => directStore.setImageCrop(root, data),
    // 🔎 Búsqueda inteligente: llena la sección con fotos ubicadas según el guion.
    'images.smart': async ({ id, sectionId }) => {
      let before=directStore.read(root,id);const target=before.sections.find(s=>s.id===sectionId);if(target?.approved||target?.steps?.imagenes)throw Error('Reabre el paso Imágenes antes de modificarlo.');if(!require('../renderer/direct-sequence.js').allowed(before.sections,sectionId))throw Error('Completa las subsecciones anteriores');
      if(target?.take&&!target.imagePlan){await ensureTranscript(id,target).catch(()=>null);before=directStore.read(root,id);}if(imagePack.freezePlan(before,sectionId))directStore.write(root,before);
      const r = await smart.fillSection({ root, directStore, media, send: d => send({ kind: 'images', id, message: d.stage, percent: d.percent }), fetcher: smartFetcher(),
        ai: editorAI, brain, memes, transcribe: transcriberFor(id) }, { id, sectionId });
      let latest=r.project;for(const sec of latest.sections.filter(s=>s.id===sectionId&&s.take&&!s.approved&&!s.steps?.imagenes&&Layout.marks(s.text).marks.some(m=>m.type==='grafico'))){latest=(await statImages(latest,sec)).project;const current=latest.sections.find(s=>s.id===sec.id);latest=directStore.updateSection(root,{id,sectionId:sec.id,patch:{layouts:imagePack.mergeLayouts(latest,current)}});}r.project=latest;
      const captcha = r.notes.find(n => n.startsWith('captcha:'));
      return { ...r, captcha: captcha ? { engine: captcha.split(':')[1], url: captcha.split(':').slice(2).join(':') } : null, notes: r.notes.filter(n => !n.startsWith('captcha:')) };
    },
    'images.other': async ({ id, sectionId, autoId }) => {
      rejectAuto(id, sectionId, autoId);
      return smart.another({ root, directStore, media, fetcher: smartFetcher() }, { id, sectionId, autoId });
    },
    // Elegir de la tira de candidatas (las que encontró la búsqueda para ese momento).
    'images.pick': async ({ id, sectionId, autoId, index }) => {
      rejectAuto(id, sectionId, autoId);
      const c = directStore.read(root, id).sections.find(s => s.id === sectionId)?.autoImages?.find(a => a.id === autoId)?.candidates?.[Number(index)];
      if (c) brain.record({ type: 'pick', url: c.page || c.url });
      return smart.pick({ root, directStore, fetcher: smartFetcher() }, { id, sectionId, autoId, index: Number(index) });
    },
    // ── 🧠 IA del editor ──
    'ai.status': () => ({ ...editorAI.status(), youtube:youtube.status(), memes: memes.summary(), whisper: (() => { const w = intel.whisperConfig(root); return { ready: w.ready, model: w.model ? path.basename(w.model) : null }; })(), brain: brain.summary() }),
    'ai.key': ({ provider, key }) => { const r = editorAI.setKey(provider, key); if ((provider === 'giphy' || provider === 'klipy') && key) fillMemes(); return r; },
    /** Conectar sin escribir: lee la clave que copiaste (Gemini «AIza…», Groq «gsk_…», GIPHY/Klipy) y la guarda. */
    'ai.clipboard': async ({ expect } = {}) => {
      const text = require('electron').clipboard.readText();
      const found = require('./editor-ai.cjs').detectKey(text);
      if (!found) return { found: false };
      const provider = expect && ['giphy', 'klipy'].includes(expect) && ['giphy', 'klipy'].includes(found.provider) ? expect : found.provider;
      if (expect && provider !== expect) return { found: false, other: provider };
      editorAI.setKey(provider, found.key);
      let test = { ok: true };
      if (['gemini', 'groq'].includes(provider)) test = await editorAI.test(provider).catch(error => ({ ok: false, error: error.message }));
      if (['giphy', 'klipy'].includes(provider)) fillMemes();
      return { found: true, provider, ...test, status: editorAI.status() };
    },
    'memes.summary': () => memes.summary(),
    'memes.fill': () => memes.fill({ batch: 12 }),
    'memes.block': ({ memeId }) => memes.block(memeId),
    'ai.options': x => editorAI.setOptions(x),
    'ai.test': ({ provider }) => editorAI.test(provider),
    'ai.open': ({ provider }) => shell.openExternal({ gemini: 'https://aistudio.google.com/apikey', groq: 'https://console.groq.com/keys', ollama: 'https://ollama.com/download', giphy: 'https://developers.giphy.com/dashboard/', klipy: 'https://klipy.com/developers' }[provider] || 'https://aistudio.google.com/apikey'),
    /** IA local: pide a Ollama (ya instalado) que baje el modelo de visión gratuito. */
    'ai.ollama.pull': async ({ model = 'qwen2.5vl:3b' } = {}) => {
      const url = (editorAI.status().ollama.url || 'http://127.0.0.1:11434') + '/api/pull';
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: model, stream: false }) }).catch(() => null);
      if (!res?.ok) throw Error('Abre Ollama primero (instálalo desde ollama.com, es gratis) y vuelve a pulsar');
      return editorAI.setOptions({ ollamaModel: model });
    },
    'whisper.install': async ({ model = 'small' } = {}) => require('./whisper-install.cjs').installModel(root, model, new AbortController().signal, d => send({ kind: 'whisper', message: d.message, percent: d.percent })),
    // ── Cierre: revisión final, enganche y miniaturas ──
    'review.check': ({ id }) => { const p = directStore.read(root, id); return require('./editor-extras.cjs').review(p, { photoFxVolume: p.settings.photoFx?.volume ?? null }); },
    'hook.suggest': ({ id }) => require('./editor-extras.cjs').hook(directStore.read(root, id), editorAI),
    'hook.apply': ({ id, hook }) => {
      const x = require('./editor-extras.cjs').applyHook(directStore.read(root, id), hook || {});
      return directStore.updateSection(root, { id, sectionId: x.sectionId, patch: x.patch });
    },
    'thumbs.make': async ({ id, text }) => {
      const p = directStore.read(root, id);
      return require('./editor-extras.cjs').thumbnails(root, p, { media, text, resolve: f => directStore.resolveFile(root, id, f) });
    },
    'brain.summary': () => brain.summary(),
    'brain.reset': () => brain.reset(),
    'brain.record': e => { brain.record(e || {}); return true; },
    /** Aprende de la retención de tus videos publicados (YouTube Analytics, gratis). */
    'brain.retention': async ({ id }) => {
      if(!youtube.status().connected)throw Error('Conecta YouTube desde Estadísticas o Exportar y publicar.');
      const project=directStore.read(root,id),upload=project.youtube?.lastUpload;
      if(!upload?.id)throw Error('Publica este video primero.');
      const entry=(project.exports||[]).find(e=>e.file===upload.file);
      if(!entry?.visualTimeline?.length)throw Error('Este video no tiene mapa visual de exportación. Los nuevos videos exportados guardarán el mapa.');
      const report=await youtube.retentionReport(upload.id);
      if(!report.curve.length)throw Error('YouTube aún no tiene datos de retención.');
      brain.learnRetention(upload.id,report.curve,entry.visualTimeline,entry.duration,report.views,entry.editorialProfile||require('../renderer/direct-profiles.js').detect(project.title));
      return brain.summary();
    },
    'brain.channel.categories':()=>brain.channelCategories(publishing.stats().filter(r=>r.network==='youtube'&&r.format!=='short')),
    'brain.retention.channel': async () => {
      if(!youtube.status().connected)throw Error('Conecta YouTube desde Estadísticas o Exportar y publicar.');
      const C=require('./channel-library.cjs'),known=new Map();
      for(const x of C.history(root).filter(x=>['published','visual-published'].includes(x.type)&&x.network==='youtube'&&x.videoId&&(!x.role||x.type==='visual-published')))known.set(x.videoId,x);
      for(const p of directStore.listProjects(root)){const u=p.youtube;if(u?.id&&u.privacy==='public'&&!known.has(u.id))known.set(u.id,{videoId:u.id,projectId:p.id,exportFile:u.file});}
      const report={measured:0,pending:0,missing:0,errors:[],remaining:0},candidates=[];
      for(const x of known.values()){try{const p=directStore.read(root,x.projectId),u=p.youtube?.lastUpload,e=(p.exports||[]).find(e=>e.file===(x.exportFile||(u?.id===x.videoId?u.file:null)));if(e?.visualTimeline?.length)candidates.push({x,e});else report.missing++;}catch{report.missing++;}}
      const prior=new Map(brain.summary().retentionReports.map(x=>[x.videoId,x.checkedAt]));
      candidates.sort((a,b)=>String(prior.get(a.x.videoId)||'').localeCompare(String(prior.get(b.x.videoId)||'')));
      report.remaining=Math.max(0,candidates.length-12);
      for(const {x,e} of candidates.slice(0,12)){try{const r=await youtube.retentionReport(x.videoId);if(!r.curve.length){report.pending++;continue;}brain.learnRetention(x.videoId,r.curve,e.visualTimeline,e.duration,r.views,e.editorialProfile||'auto');report.measured++;}catch(error){report.errors.push(x.videoId+': '+error.message);}}
      return {...report,brain:brain.summary(),connection:youtube.status()};
    },
    /**
     * «🌐 Google»: abre Google Imágenes dentro de la app con la búsqueda del momento. Clic derecho
     * sobre una foto → «Usar en este momento» y se pone en ese tiempo (mejor con la foto grande abierta).
     */
    'images.google': ({ id, sectionId, autoId, query }) => {
      const { BrowserWindow, Menu } = require('electron');
      const sec = directStore.read(root, id).sections.find(s => s.id === sectionId);
      const item = (sec?.autoImages || []).find(a => a.id === autoId);
      if (!sec?.layouts.some(l => l.autoId === autoId)) throw Error('Ese momento ya no existe: vuelve a buscar la sección');
      const q = String(query || item?.query || sec.title || '').slice(0, 200);
      const win = new BrowserWindow({ width: 1240, height: 880, title: 'Elige una foto · ' + q, autoHideMenuBar: true, webPreferences: { partition: imageSources.PARTITION, sandbox: true } });
      win.webContents.setUserAgent(imageSources.UA);
      win.webContents.setWindowOpenHandler(({ url }) => { win.loadURL(url); return { action: 'deny' }; });
      win.webContents.on('context-menu', (event, params) => {
        if (params.mediaType !== 'image' || !params.srcURL) return;
        Menu.buildFromTemplate([{ label: '✅ Usar esta foto en este momento', click: async () => {
          try {
            let buffer;
            if (params.srcURL.startsWith('data:')) buffer = Buffer.from(params.srcURL.split(',')[1] || '', 'base64');
            else {
              const res = await smartFetcher()(params.srcURL, { headers: { Referer: params.pageURL || 'https://www.google.com/', Accept: 'image/*' } });
              if (!res.ok) throw Error('HTTP ' + res.status);
              buffer = Buffer.from(await res.arrayBuffer());
            }
            const r = await smart.useImage({ root, directStore }, { id, sectionId, autoId, buffer,
              source: { provider: 'google', title: q, pageUrl: params.pageURL || '', url: params.srcURL.startsWith('data:') ? '' : params.srcURL, query: q } });
            send({ kind: 'images', id, project: r.project, message: r.small ? '⚠ Puesta, pero es pequeña: abre la foto en grande en Google y elígela otra vez' : '✅ Foto puesta en ese momento' });
            if (!r.small) win.close();
          } catch (error) { send({ kind: 'images', id, message: 'No se pudo usar esa foto: ' + error.message, error: true }); }
        } }]).popup({ window: win });
      });
      win.loadURL('https://www.google.com/search?udm=2&hl=es-419&q=' + encodeURIComponent(q));
      return { opened: true, query: q };
    },
    'images.captcha': async ({ url }) => { if (!/^https:\/\/(www\.)?(bing|google|duckduckgo|yandex)\.com\//.test(String(url))) throw Error('Dirección no válida'); await imageSources.openCaptcha(url); return true; },
    /**
     * El efecto real de una foto para verlo en el editor en vivo (lápiz dibujando, pegatina…).
     * Se prepara una vez y queda en caché: lo usan también la vista previa y la exportación.
     */
    'motion.preview': async ({ id, sectionId, start }) => {
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      const layout = section?.layouts.find(l => Math.abs(l.start - Number(start)) < 0.02);
      if (!layout || !motion.ANIMATED.has(layout.effect) || !animation) return null;
      const visual = await render.visualFor(root, project, layout);
      if (!visual || visual.clip) return null;
      const file = await motion.animate(root, visual.still, layout.effect, layout.end - layout.start, animation, { media, opts: motion.optionsOf(layout) });
      return file ? { url: 'records://direct/anim/' + path.basename(file), effect: layout.effect, start: layout.start } : null;
    },
    'image.duplicate': data => directStore.duplicateImage(root, data),
    // Clips de video: se elige el video y luego los tramos (≤ 4 s, sin sonido).
    'video.import': async ({ id, file }) => {
      const files = file ? [file] : await pick({ title: 'Elegir un video para sacar clips', properties: ['openFile'],
        filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'] }] });
      if (!files.length) return null;
      const source = await directStore.importVideoSource(root, id, files[0], media);
      return { ...source, url: 'records://direct/file/' + id + '/' + source.source };
    },
    'video.clip': data => directStore.makeClip(root, data, media),
    'image.tag': ({ id, imageId, tags }) => {
      const project = directStore.read(root, id);
      const image = project.images.find(i => i.id === imageId);
      if (!image) throw Error('Imagen no encontrada');
      image.tags = (Array.isArray(tags) ? tags : []).map(t => String(t).trim().slice(0, 80)).filter(Boolean).slice(0, 12);
      if (image.libraryId) { try { library.retag(root, { id: image.libraryId, tags: image.tags }); } catch { image.libraryId = null; } }
      directStore.write(root, project);
      // Una foto propia etiquetada se guarda en la biblioteca para los próximos videos.
      return (async () => {
        if (!image.libraryId && image.tags.length && !image.source?.stat) {
          const entry = await library.add(root, directStore.resolveFile(root, id, image.file), { name: image.name, tags: image.tags, source: image.source }).catch(() => null);
          if (entry) { const latest = directStore.read(root, id); const img = latest.images.find(i => i.id === imageId); if (img) { img.libraryId = entry.id; directStore.write(root, latest); } }
        }
        return directStore.read(root, id);
      })();
    },
    'image.search': async ({ query }) => {
      // Cualquier imagen de internet (sin filtro de licencia): tú eliges cuál usar.
      const list = (await webFind(String(query || '').slice(0, 160), 24)).slice(0, 18);
      // Las miniaturas se descargan aquí y se sirven en local: la interfaz no carga recursos externos.
      const dir = path.join(root, 'Recursos', 'Directos', 'Miniaturas');
      fs.mkdirSync(dir, { recursive: true });
      const fetcher = smartFetcher();
      const results = await Promise.all(list.map(async ({ key, c }) => {
        const item = { title: key, label: String(c.title || '').slice(0, 120), width: c.width || 0, height: c.height || 0, pageUrl: c.page || c.url, site: hostOf(c.page || c.url), thumb: '' };
        const name = key.slice(4) + '.jpg';
        const file = path.join(dir, name);
        try {
          if (!fs.existsSync(file)) fs.writeFileSync(file, await Promise.race([smart.thumbOf(c, fetcher), new Promise((_, no) => setTimeout(() => no(Error('lenta')), 15000))]));
          item.thumb = 'records://direct/thumb/' + name;
        } catch { /* sin miniatura */ }
        return item;
      }));
      return { query, results: results.filter(r => r.thumb), note: 'Imágenes de internet: elige las que quieras usar.' };
    },
    'image.download': async ({ id, title, query, entity, sectionId }) => {
      let buffer, name, source;
      if (/^web:[0-9a-f]{20}$/.test(String(title))) {
        const c = webCache.get(title);
        if (!c) throw Error('Vuelve a buscar: esa imagen ya no está en la lista');
        ({ buffer, name, source } = await webGet(c, query));
      } else {
        const { buffer: b, item } = await intel.downloadImage({ title });
        buffer = b; name = item.title;
        source = { provider: item.provider, title: item.title, pageUrl: item.pageUrl, author: item.author, license: item.license, licenseUrl: item.licenseUrl, query, year: item.year };
      }
      const saved = await directStore.saveImage(root, id, buffer, { name, source });
      const project = saved.project;
      const image = project.images.find(i => i.id === saved.image.id);
      image.tags = [entity, query].filter(Boolean);
      const entry = await library.add(root, buffer, { name, tags: image.tags, source: image.source }).catch(() => null);
      if (entry) image.libraryId = entry.id;
      if (sectionId) { const s = project.sections.find(x => x.id === sectionId); if (s && !s.imageIds.includes(image.id)) s.imageIds.push(image.id); }
      directStore.write(root, project);
      return { image, project: directStore.read(root, id) };
    },

    // Inteligencia
    'intel.status': () => ({ whisper: intel.whisperConfig(root).ready, platform: process.platform }),
    'intel.entities': ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section) throw Error('Sección no encontrada');
      const spoken = section.transcript?.takeId === section.take?.id ? (section.transcript?.words || []).map(w => w.text).join(' ') : '';
      return { entities: intel.entities(spoken + ' ' + section.text), statistics: intel.statistics(section), mood: intel.mood(section), titles: intel.suggestTitles(section) };
    },
    'intel.propose': async ({ id, sectionId }) => {
      let project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section) throw Error('Sección no encontrada');
      const stats = await statImages(project, section);
      project = stats.project;
      const current = project.sections.find(s => s.id === sectionId);
      const result = intel.propose(project, current, { statImages: stats.map });
      return { ...result, layouts: auto.applyMarks(project, current, result.layouts), project };
    },
    'intel.transcribe': async ({ id, sectionIds }) => {
      if (transcribeJob || chapterJob) throw Error('Ya hay una transcripción en curso');
      transcribeJob = (async () => {
        const project = directStore.read(root, id);
        const targets = project.sections.filter(s => s.take && (!sectionIds || sectionIds.includes(s.id)));
        if (!targets.length) throw Error('No hay secciones grabadas para transcribir');
        const results = [];
        for (const [index, section] of targets.entries()) {
          send({ kind: 'transcribe', id, percent: Math.round(100 * index / targets.length), message: 'Transcribiendo «' + section.title + '» en tu PC' });
          const file = directStore.resolveFile(root, id, section.take.master || section.take.original);
          const words = await intel.transcribeFile(root, file, new AbortController().signal, media);
          const latest = directStore.read(root, id);
          const current = latest.sections.find(s => s.id === section.id);
          if (current?.take?.id !== section.take.id) continue;
          current.transcript = { takeId: section.take.id, words: directStore.normalizeWords(words, section.take.duration + 1), edited: false, engine: 'whisper.cpp' };
          directStore.write(root, latest);
          results.push(section.id);
        }
        send({ kind: 'transcribe', id, percent: 100, message: 'Transcripción terminada' });
        return { sections: results, project: directStore.read(root, id) };
      })();
      try { return await transcribeJob; } finally { transcribeJob = null; }
    },
    'intel.listen': data => intel.listen(root, data, media),

    // Vista previa: capas gráficas idénticas a las de la exportación.
    'graphics.layers': async ({ id, sectionId, segment }) => {
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section) throw Error('Sección no encontrada');
      const image = segment.imageId && project.images.find(i => i.id === segment.imageId);
      const label = section.intro ? 'Introducción' : 'Sección ' + String(section.number).padStart(2, '0');
      const own = !segment.background && project.settings.background.imageId && project.images.find(i => i.id === project.settings.background.imageId);
      const bg = own ? await graphics.imageBackground(root, directStore.resolveFile(root, id, own.file)) : await graphics.background(root, segment.background || project.settings.background.style);
      const ratio = image ? Layout.cropRatio(image.width, image.height, segment.crop || image.crop) : null;
      const fg = await graphics.foreground(root, segment, Boolean(image), { sectionLabel: label, sectionTitle: section.title, caption: segment.caption || '', ratio });
      return { background: 'records://direct/graphic/' + path.basename(bg), foreground: 'records://direct/graphic/' + path.basename(fg) };
    },
    'graphics.transition': async ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      const index = project.sections.findIndex(s => s.id === sectionId);
      if (index < 0) throw Error('Sección no encontrada');
      const section = project.sections[index];
      const style = intel.resolvedStyles(project)[index];
      const { file: bg, image } = await render.transitionBackground(root, project, section, style);
      const anime=require('./direct-anime.cjs').resolve(project,section);
      const title = await graphics.titleCard(root, { label: section.intro ? 'Introducción' : 'Sección ' + String(section.number).padStart(2, '0'),
        title: section.transition.title || (section.intro ? project.title : section.title),anime });
      return { style,animeStyle:require('./direct-anime.cjs').NAMES[anime.style], image: image ? { id: image.id, name: image.name } : null, enabled: !section.intro && !(section.part?.index>0) && project.settings.transitions.enabled && section.transition.enabled,
        background: 'records://direct/graphic/' + path.basename(bg), title: 'records://direct/graphic/' + path.basename(title) };
    },
    // Busca una foto para la cartela: primera marca [IMAGEN: …], si no el personaje conocido o el título.
    'transition.findPhoto': async ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section) throw Error('Sección no encontrada');
      const query = transitionQuery(project, section);
      const notes = [];
      const image = await imageFor(id, query, notes);
      if (!image) throw Error(notes[0] || 'No se encontró una foto para «' + query + '»');
      const latest = directStore.read(root, id);
      const fresh = latest.sections.find(s => s.id === sectionId);
      return { query, image: { id: image.id, name: image.name }, project: directStore.updateSection(root, { id, sectionId,
        patch: { imageIds: [...new Set([...fresh.imageIds, image.id])], transition: { image: image.id } } }) };
    },

    // Audio
    'audio.catalog': () => audio.catalog(),
    // Narrador de las transiciones (Piper local) y música de tráiler.
    'narrator.status': () => narrator.status(root),
    'narrator.preferences': () => ({ ...narrator.preferences(root), voices: narrator.catalog() }),
    'narrator.save': ({ voice, speed }) => ({ ...narrator.savePreferences(root, { voice, speed }), voices: narrator.catalog() }),
    'narrator.sample': async ({ voice, speed, text }) => {
      const n = await narrator.speak(root, String(text || 'El nuevo formato del Sudamericano Sub-20.').trim().slice(0, 200), { voice, speed, send: m => send({ type: 'narrator', message: m.message }) }, media);
      return { url: 'records://direct/narrator/' + n.hash + '.m4a', duration: n.duration };
    },
    'narrator.preview': async ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section) throw Error('Sección no encontrada');
      if (section.intro||section.part?.index>0) throw Error('Solo las secciones principales llevan cartela y narrador');
      const n = await narrator.speak(root, narrator.narratorText(section), { ...narrator.optionsOf(project), send: m => send({ type: 'narrator', message: m.message }) }, media);
      const saved = directStore.setNarration(root, { id, sectionId, narration: n });
      const t = saved.sections.find(s => s.id === sectionId).transition;
      const length = narrator.transitionLength(t.duration || saved.settings.transitions.duration, t.narration);
      const withMusic = saved.settings.music.transitionEnabled !== false && t.music !== 'ninguna';
      if (withMusic) await audio.sting(root, length, media);
      return { project: saved, text: n.text, duration: n.duration, length, start: narrator.START,
        url: 'records://direct/narrator/' + n.hash + '.m4a', sting: !withMusic ? null : 'records://direct/sting/' + Math.round(length * 10) };
    },
    'audio.sample': async ({ kind, name }) => {
      await audio.ensure(root, kind === 'music' ? 'music' : 'sfx', name, media);
      return 'records://direct/library/' + (kind === 'music' ? 'music' : 'sfx') + '/' + encodeURIComponent(name);
    },
    'audio.import': async ({ id, kind, license }) => {
      const [file] = await pick({ title: kind === 'sfx' ? 'Importar efecto de sonido' : 'Importar música con derechos de uso', properties: ['openFile'],
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }] });
      return file ? directStore.importAudioFile(root, id, file, { kind, license }, media) : null;
    },
    'audio.remove': data => directStore.removeAudio(root, data),

    // Exportación
    'export.start': ({ id, quality, mode }) => trackedExport(id, 'export', quality === 'draft' ? 'Borrador 540p' : 'YouTube 1080p',
      (signal, send) => render.exportProject(root, id, { quality: quality === 'draft' ? 'draft' : 'final', mode, signal, animation, send }, media)),
    'render.prewarm': async ({id,sectionId,mode})=>{
      if(exportJob||warmJob||masters.running||pilot.running||transcribeJob||packJob)return {status:'busy'};
      const project=directStore.read(root,id);
      if(!project.sections.every(s=>s.take)||!project.sections.find(s=>s.id===sectionId)?.approved)return {status:'skipped'};
      const controller=new AbortController();
      const job={controller,promise:null};
      warmJob=job;
      job.promise=render.warmSection(root,id,sectionId,{signal:controller.signal,mode,send:d=>send({kind:'render-warm',id,...d})},media);
      try{return await job.promise;}
      catch(e){if(controller.signal.aborted)return {status:'cancelled'};return {status:'error',error:String(e.message).slice(0,300)};}
      finally{if(warmJob===job)warmJob=null;}
    },
    'render.prewarm.cancel': async()=>{await stopWarm();return true;},
    'render.history': ({ id }) => renderHistory.list(root, id, activeRender?.id),
    'render.dismiss': ({ id, jobId }) => renderHistory.dismiss(root, id, jobId, activeRender?.id),
    'render.play': async ({ id, file }) => {
      const allowed = renderHistory.list(root, id, activeRender?.id).some(r => r.status === 'completed' && r.files.some(f => f.file === file));
      if (!allowed) throw Error('No se encontró una exportación verificada');
      const error = await shell.openPath(directStore.resolveFile(root, id, file));
      if (error) throw Error(error);
      return true;
    },
    'export.cancel': () => { exportJob?.abort(); return true; },
    /** 📱 TikTok y Facebook: misma edición, otras composiciones (cada 5 s), audio idéntico al de YouTube. */
    'formats.plan': ({ id, format }) => {
      const project = directStore.read(root, id);
      const src = formats.sourceExport(root, project);
      return { format, info: formats.FORMATS[format], plan: formats.plan(project, format), options: { yo: formats.options(format, 'yo'), foto: formats.options(format, 'foto') },
        source: src.error ? { ok: false, message: src.error } : { ok: true, file: src.entry.file }, last: project.formats?.[format]?.last || null };
    },
    'formats.set': ({ id, format, key, comp }) => { formats.setOverride(root, id, format, key, comp || null); return handlers['formats.plan']({ id, format }); },
    'formats.reset': ({ id, format }) => {
      const project = directStore.read(root, id);
      if (project.formats?.[format]) { project.formats[format].overrides = {}; directStore.write(root, project); }
      return handlers['formats.plan']({ id, format });
    },
    'formats.still': ({ id, format, key }) => formats.still(root, id, format, key, media),
    'formats.export': async ({ id, list, mode }) => {
      const chosen = (Array.isArray(list) ? list : ['tiktok', 'facebook']).filter(f => formats.FORMATS[f]);
      if (!chosen.length) throw Error('Selecciona un formato válido');
      const results = await trackedExport(id, 'formats', chosen.map(f => formats.FORMATS[f].name).join(' + '),
        (signal, send) => formats.exportFormats(root, id, { formats: chosen, mode, signal, send }, media));
      return { results, project: directStore.read(root, id) };
    },
    // Vista previa rápida del video completo para revisar en la edición (no es una exportación).
    'preview.render': async ({ id }) => {
      if (exportJob) throw Error('Ya hay una exportación o vista previa en curso');
      const controller = new AbortController();
      exportJob = controller;
      try {
        return await render.exportProject(root, id, { preview: true, signal: controller.signal, animation, send: detail => send({ kind: 'preview', id, ...detail }) }, media);
      } finally { exportJob = null; }
    },
    /**
     * «Editar automáticamente»: limpia, compone con ritmo, pone transiciones,
     * Suscríbete, música y subtítulos en todas las partes grabadas, y prepara la
     * vista previa. Lo hecho a mano se respeta.
     */
    'edit.auto': async ({ id, seconds }) => {
      // Si el piloto está procesando una toma recién grabada, se espera a que termine.
      while (pilot.running) await new Promise(r => setTimeout(r, 500));
      let project = directStore.read(root, id);
      if (!project.sections.some(s => s.take)) throw Error('Graba al menos una parte');
      directStore.saveSettings(root, { id, settings: {
        ...(seconds ? { rhythm: { seconds } } : {}),
        subtitles: { enabled: true, burn: true }, transitions: { enabled: true, narrator: true },
        cta: { enabled: true, reminders: true }, autopilot: { enabled: true, images: true, cuts: true } } });
      project = directStore.read(root, id);
      // Rehacer lo automático (lo manual se respeta dentro del piloto).
      // Las secciones aprobadas no se tocan.
      for (const s of project.sections) if (s.take && !s.approved && !s.steps?.imagenes && s.layouts.every(l => l.source === 'auto')) directStore.updateSection(root, { id, sectionId: s.id, patch: { layouts: [] } });
      const recorded = directStore.read(root, id).sections.filter(s => s.take && !s.approved);
      for (const [i, s] of recorded.entries()) {
        send({ kind: 'edit', id, state: 'working', percent: Math.round(70 * i / recorded.length), message: 'Editando ' + (i + 1) + '/' + recorded.length + ' · «' + (s.part ? s.title + ' ' + s.part.label : s.title) + '»' });
        await autopilotSection(id, s.id);
      }
      // Diversión: unos pocos momentos con reacciones o memes (las manuales se conservan).
      send({ kind: 'edit', id, state: 'working', percent: 72, message: 'Buscando momentos para reacciones y memes' });
      const reactions = fun.plan(directStore.read(root, id));
      const approved = new Set(directStore.read(root, id).sections.filter(s => s.approved||s.steps?.extras).map(s => s.id));
      for (const [sectionId, list] of Object.entries(reactions)) if (!approved.has(sectionId)) directStore.updateSection(root, { id, sectionId, patch: { reactions: list.filter(r=>!(r.source==='auto'&&r.kind==='texto')) } });
      send({ kind: 'edit', id, state: 'working', percent: 75, message: 'Preparando la vista previa del video completo' });
      const preview = await handlers['preview.render']({ id });
      const latest = directStore.read(root, id);
      send({ kind: 'edit', id, state: 'listo', percent: 100, message: 'Edición automática lista: revisa y cambia lo que quieras', project: latest });
      return { project: latest, preview, summary: rhythm.summary(latest) };
    },
    'edit.summary': ({ id }) => { const project=directStore.read(root,id);return {...rhythm.summary(project),imagePlan:imagePack.summaryPlan(project)}; },
    // ── Edición por secciones ────────────────────────────────────────────
    /** Edita sola una sección (con sus subsecciones) y prepara su vista previa. */
    'edit.section': async ({ id, sectionId, force = false }) => {
      while (pilot.running) await new Promise(r => setTimeout(r, 500));
      let project = directStore.read(root, id);
      const parts = directStore.groupOf(project, sectionId);
      if (parts.some(p => p.approved)) throw Error('Esta sección ya está aprobada. Pulsa «Editar de nuevo» para cambiarla');
      if (!parts.some(p => p.take)) throw Error('Graba esta sección primero');
      const title = parts[0].title;
      for (const [i, p] of parts.filter(x => x.take).entries()) {
        send({ kind: 'edit', id, sectionId, state: 'working', percent: Math.round(70 * i / parts.length), message: 'Editando «' + title + '»' + (p.part ? ' · ' + p.part.label : '') });
        if (force && !p.steps?.imagenes && p.layouts.every(l=>l.source==='auto')) directStore.updateSection(root, { id, sectionId: p.id, patch: { layouts: [] } });
        await autopilotSection(id, p.id);
      }
      // Reacciones solo de esta sección (las del resto no se tocan).
      const plan = fun.plan(directStore.read(root, id));
      for (const p of parts) if (plan[p.id]&&!p.steps?.extras) directStore.updateSection(root, { id, sectionId: p.id, patch: { reactions: plan[p.id].filter(r=>!(r.source==='auto'&&r.kind==='texto')) } });
      send({ kind: 'edit', id, sectionId, state: 'working', percent: 75, message: 'Preparando la vista previa de «' + title + '»' });
      await handlers['preview.section']({ id, sectionId });
      project = directStore.read(root, id);
      send({ kind: 'edit', id, sectionId, state: 'listo', percent: 100, message: '«' + title + '» editada: revisa y aprueba', project });
      return { project };
    },
    'preview.section': async ({ id, sectionId }) => {
      if (exportJob) throw Error('Ya hay una exportación o vista previa en curso');
      const controller = new AbortController();
      exportJob = controller;
      try {
        const project = directStore.read(root, id);
        const s = project.sections.find(x => x.id === sectionId);
        return await render.exportProject(root, id, { only: render.groupKey(s), signal: controller.signal, animation, send: detail => send({ kind: 'preview', id, ...detail }) }, media);
      } finally { exportJob = null; }
    },
    'section.approve': async data => {
      if(data.approved!==false){const p=directStore.read(root,data.id),Q=require('../renderer/direct-sequence.js'),s=p.sections.find(x=>x.id===data.sectionId);if(!Q.allowed(p.sections,data.sectionId))throw Error('Aprueba las subsecciones anteriores primero');if(data.step&&!Q.stepAllowed(s,data.step))throw Error('Aprueba el paso anterior primero');}
      const project = directStore.approveSection(root, data);
      // La aprobación de Extras confirma los memes de esta parte, sin otra revisión obligatoria.
      if(data.approved!==false&&(!data.step||data.step==='extras')&&project.memeMontage){
        const M=require('./meme-montage.cjs'),C=require('./channel-library.cjs'),s=project.sections.find(x=>x.id===data.sectionId),lib=clips.list(root);
        const pending=project.memeMontage.drafts?.filter(d=>d.sectionId===s.id&&d.status!=='reviewed'&&M.validDraft(s,d,lib.find(c=>c.id===d.clipId)))||[];
        project.memeMontage.decisions||=[];
        for(const d of pending){const before={...d};d.status='reviewed';project.memeMontage.decisions.push({id:require('node:crypto').randomUUID(),type:'approve',before,after:{...d},at:new Date().toISOString()});}
        M.refreshCoverage(project,lib);directStore.write(root,project);C.syncMontage(root,project);
      }
      // Al aprobar las imágenes, el cerebro aprende lo que dejaste y guarda las fotos en tu banco.
      if (data.approved !== false && (!data.step || data.step === 'imagenes')) await learnImages(data.id, data.sectionId).catch(() => {});
      // El corte inteligente aprende al aprobar la limpieza.
      if (data.approved !== false && (!data.step || data.step === 'limpiar')) {
        const summary = await learnFromApproval(data.id, data.sectionId).catch(() => null);
        if (summary) return { ...directStore.read(root, data.id), learned: summary };
      }
      return directStore.read(root,data.id);
    },
    // 🧠 Lo que aprendí: reglas en palabras sencillas, precisión, olvidar y arrancar.
    'learn.status': async ({ mic = '', mode = 'normal' } = {}) => {
      await ensureBootstrap(mode);
      return learner.status(root, mic, mode);
    },
    'learn.forget': ({ mic = null, mode = 'normal' } = {}) => { learner.forget(root, mic); return learner.status(root, mic || '', mode); },
    'learn.enable': ({ enabled, mic = '', mode = 'normal' }) => { learner.setEnabled(root, enabled); return learner.status(root, mic, mode); },
    /** Onda de voz de la toma de una parte (20 barras por segundo, hasta 30 min), en caché por toma. */
    /** Fondo de la composición en vivo (el mismo PNG que usa el render). */
    'stage.background': async ({ id, style }) => {
      const project = directStore.read(root, id);
      const file = await render.backgroundFor(root, project, { background: style || '' });
      return { url: 'records://direct/graphic/' + path.basename(file) };
    },
    'take.waveform': async ({ id, sectionId }) => {
      await directStore.prepareMaster(root, { id, sectionId }, new AbortController().signal, media);
      const s = directStore.read(root, id).sections.find(x => x.id === sectionId);
      const key = s.take.id;
      if (!waves.has(key)) waves.set(key, await media.waveform(directStore.resolveFile(root, id, s.take.master || s.take.original), { seconds: 1800, perSecond: 50 }));
      if (waves.size > 40) waves.delete(waves.keys().next().value);
      return { takeId: key, perSecond: 50, duration: s.take.duration, peaks: waves.get(key) };
    },
    /** Repartir otra vez imágenes y distribución de una sección (los cortes se conservan). */
    'section.recompose': async ({ id, sectionId }) => {
      const notes = [];
      for (const p of directStore.groupOf(directStore.read(root, id), sectionId).filter(x => x.take)) await composeSection(id, p.id, notes, true);
      return { project: directStore.read(root, id), notes };
    },
    /** Muestra de 8 s de la voz de una sección: original y con el perfil elegido. */
    'voice.sample': async ({ id, sectionId, profile }) => {
      await directStore.prepareMaster(root, { id, sectionId }, new AbortController().signal, media);
      const project = directStore.read(root, id);
      const s = project.sections.find(x => x.id === sectionId);
      const ranges = Layout.kept(s.cuts, s.take.duration);
      const from = ranges.find(r => r.end - r.start >= 3)?.start ?? 0;
      const master = directStore.resolveFile(root, id, s.take.master);
      const dir = path.join(root, 'Recursos', 'Directos', 'Muestras');
      fs.mkdirSync(dir, { recursive: true });
      const key = require('node:crypto').createHash('sha1').update([s.take.id, from.toFixed(2)].join('|')).digest('hex').slice(0, 16);
      const original = path.join(dir, key + '-original.wav');
      if (!fs.existsSync(original)) await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', from.toFixed(2), '-t', '8', '-i', master, '-vn', '-ac', '2', '-ar', '48000', original]);
      const kind = ['original', 'natural', 'locutor', 'limpia', 'podcast', 'exterior'].includes(profile) ? profile : 'natural';
      const out = path.join(dir, key + '-' + kind + '.m4a');
      if (!fs.existsSync(out)) {
        const cleaned = kind === 'original' ? { file: original, fallback: false } : await require('./voice-audio.cjs').cleanVoice(root, original, kind, new AbortController().signal).catch(() => ({ file: original, fallback: true }));
        const chain = require('./editing.cjs').voiceFilter(kind, cleaned.fallback);
        await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-i', cleaned.file, '-af', 'anull' + chain + ',loudnorm=I=-16:TP=-1.5', '-c:a', 'aac', '-b:a', '192k', out]);
      }
      const url = f => 'records://direct/sample/' + path.basename(f);
      return { original: url(original), processed: url(out), profile: kind };
    },
    // Memes: eliges una carpeta y se copian al proyecto (imágenes y videos o GIF cortos).
    'memes.folder': async ({ id }) => {
      const [folder] = await pick({ title: 'Carpeta de memes', properties: ['openDirectory'] });
      if (!folder) return null;
      const files = directStore.memeFiles(folder);
      if (!files.length) throw Error('Esa carpeta no tiene imágenes, GIF ni videos');
      send({ kind: 'memes', id, message: 'Copiando ' + files.length + ' memes…' });
      return directStore.importMemes(root, { id, files }, media);
    },
    'memes.delete': data => directStore.deleteMeme(root, data),

    // Biblioteca de clips del canal (intros, endings y memes de video): se guardan una vez y sirven en todos los proyectos.
    'clips.list': () => clips.list(root),
    'channel.short.suggest':({id})=>require('./short-memes.cjs').suggest(root,id,media),
    'channel.short.decide':data=>require('./short-memes.cjs').decide(root,data,media),
    'channel.short.remove':({id,reactionId})=>require('./short-memes.cjs').remove(root,id,reactionId),
    'channel.retention':async ()=>{
      const R=require('./meme-retention.cjs'),C=require('./channel-library.cjs');
      if(!youtube.status().connected)throw Error('Conecta YouTube con permiso de Analytics en Estadísticas.');
      const published=C.history(root).filter(x=>x.type==='published'&&x.network==='youtube'&&x.videoId&&!x.role);
      const report={measured:0,pending:0,missing:0,errors:[],remaining:0};
      const unique=[...new Map(published.map(x=>[x.videoId,x])).values()];
      const candidates=unique.map(x=>{try{const p=directStore.read(root,x.projectId),upload=p.youtube?.lastUpload,entry=(p.exports||[]).find(e=>e.file===(x.exportFile||(upload?.id===x.videoId?upload.file:null)));return {x,entry};}catch{return {x,entry:null};}});
      const valid=candidates.filter(({entry})=>entry?.resourceUsage?.some(m=>m.length>0&&!m.role));
      report.missing=candidates.length-valid.length;
      const prior=R.read(root);valid.sort((a,b)=>String(prior[a.x.videoId]?.checkedAt||'').localeCompare(String(prior[b.x.videoId]?.checkedAt||'')));
      report.remaining=Math.max(0,valid.length-12);
      for(const [i,{x,entry}] of valid.slice(0,12).entries()){
        send({kind:'channel-retention',message:'Consultando retención '+(i+1)+' / '+Math.min(valid.length,12),percent:Math.round(i/Math.max(1,Math.min(valid.length,12))*100)});
        try{const row=R.save(root,x.videoId,entry,await youtube.retentionReport(x.videoId));if(row.status==='measured')report.measured++;else report.pending++;}catch(e){report.errors.push(x.videoId+': '+e.message);}
      }
      return report;
    },
    'channel.catalog': () => require('./channel-library.cjs').catalog(root,clips.list(root)),
    'channel.search':({query})=>{const L=require('./meme-learning.cjs');return require('./channel-library.cjs').catalog(root,clips.list(root)).map(c=>({...c,searchScore:L.searchScore(String(query||''),c)})).filter(c=>!query||c.searchScore>0).sort((a,b)=>b.searchScore-a.searchScore);},
    'channel.reanalyze':async ({all=false})=>{
      if(packJob)throw Error('Ya se está analizando la biblioteca');
      packJob=new AbortController();
      try{return await memePack.reanalyze({root,media,clips,ai:editorAI,whisper:intel.whisperConfig(root),signal:packJob.signal,progress:({message,percent})=>send({kind:'meme-pack',message,percent})},{all});}finally{packJob=null;}
    },
    'channel.remove':async ({clipId})=>{
      const c=clips.find(root,clipId);if(!c)throw Error('Recurso inexistente');
      const refs=directStore.listProjects(root).filter(summary=>{const project=directStore.read(root,summary.id);return Object.values(project.settings.clips||{}).some(x=>x?.id===clipId);});
      if(refs.length)throw Error('Este clip está seleccionado en '+refs.length+' proyectos. Retira primero su asignación o desactívalo.');
      const response=await dialog.showMessageBox(window(),{type:'warning',message:'¿Quitar «'+c.name+'» de la Biblioteca general?',detail:'No se alterarán las copias de memes ya incorporadas a proyectos. Los recursos originales archivados se conservan.',buttons:['Cancelar','Quitar'],defaultId:0,cancelId:0});
      if(response.response===1)clips.remove(root,clipId);
      return require('./channel-library.cjs').catalog(root,clips.list(root));
    },
    'channel.edit': ({clipId,name,emotions,use,avoid,disabled,favorite,distinct})=>{
      const c=clips.find(root,clipId);if(!c)throw Error('Recurso inexistente');
      const patch={};
      if(typeof name==='string'&&name.trim())patch.name=name.trim().slice(0,80);
      if(Array.isArray(emotions))patch.emotions=[...new Set(emotions.filter(e=>memePack.EMOTION_KEYS.includes(e)))].slice(0,3);
      if(typeof use==='string')patch.use=use.slice(0,300);
      if(typeof avoid==='string')patch.avoid=avoid.slice(0,300);
      if(typeof disabled==='boolean')patch.disabled=disabled;
      if(typeof favorite==='boolean')patch.favorite=favorite;
      if(distinct===true){patch.duplicateReviewed=true;patch.duplicateCandidates=[];patch.qualityWarnings=(c.qualityWarnings||[]).filter(x=>!x.includes('duplicado'));}
      if(['name','emotions','use','avoid'].some(k=>Object.hasOwn(patch,k)))patch.manualMetadata=true;
      clips.update(root,clipId,patch);return require('./channel-library.cjs').catalog(root,clips.list(root));
    },
    'clips.add': async ({ id, kind }) => {
      const filters = kind === 'meme' ? [{ name: 'Memes (video, GIF o imagen)', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'gif', 'png', 'jpg', 'jpeg', 'webp'] }] : [{ name: 'Video', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'] }];
      const files = await pick({ title: kind === 'intro' ? 'Elige tus intros' : kind === 'ending' ? 'Elige tus endings' : 'Elige tus memes', properties: ['openFile', 'multiSelections'], filters });
      if (!files?.length) return null;
      send({ kind: 'memes', id, message: 'Guardando ' + files.length + ' en la biblioteca…' });
      return clips.add(root, { kind, files }, media);
    },
    'clips.addFiles': ({ kind, files }) => clips.add(root, { kind, files }, media),
    'clips.remove': ({ clipId }) => clips.remove(root, clipId),
    'clips.rename': ({ clipId, name }) => clips.rename(root, clipId, name),
    /** Elegir la intro o el ending de este video (o null para quitarlo). */
    'clips.use': ({ id, role, clipId }) => {
      if (!['intro', 'ending'].includes(role)) throw Error('Uso de clip desconocido');
      const clip = clipId ? clips.find(root, clipId) : null;
      if (clipId && (!clip || clip.kind !== role || clip.disabled)) throw Error('Ese clip ya no está en la biblioteca');
      return directStore.saveSettings(root, { id, settings: { clips: { [role]: clips.reference(clip) } } });
    },
    /** 📦 Pack de memes: carpeta completa o ZIP/videos; se analizan y quedan en la biblioteca. */
    'clips.pack': async ({ id }) => {
      if (packJob) throw Error('Ya se está importando un pack de memes');
      const choice = (await dialog.showMessageBox(window(), { type: 'question', title: 'Importar pack de memes',
        message: '¿Qué quieres importar?', detail: 'Carpeta completa: incluye subcarpetas y los ZIP que tenga dentro.\nZIP o videos: eliges uno o varios archivos.',
        buttons: ['Carpeta completa', 'ZIP o videos', 'Cancelar'], defaultId: 1, cancelId: 2 })).response;
      if (choice === 2) return null;
      const inputs = choice === 0
        ? await pick({ title: 'Elige la carpeta del pack de memes', properties: ['openDirectory'] })
        : await pick({ title: 'Elige el ZIP o los memes', properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Pack de memes', extensions: ['zip', 'mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'gif', 'png', 'jpg', 'jpeg', 'webp'] }] });
      if (!inputs?.length) return null;
      packJob = new AbortController();
      try {
        const report = await memePack.importPack(inputs, {
          root, media, clips, ai: editorAI, whisper: intel.whisperConfig(root), signal: packJob.signal,
          progress: detail => send({ kind: 'meme-pack', id, ...detail })
        });
        return { ...report, items: clips.list(root), imported: report.items };
      } finally { packJob = null; }
    },
    'clips.pack.cancel': () => { packJob?.abort(); return { canceled: Boolean(packJob) }; },
    /** ✂ Video con muchos memes: detecta los cortes y devuelve los tramos para revisarlos. */
    'memes.split.open': async ({ id }) => {
      if (packJob) throw Error('Ya hay una importación de memes en marcha');
      const [file] = await pick({ title: 'Elige el video con muchos memes', properties: ['openFile'],
        filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'] }] });
      if (!file) return null;
      packJob = new AbortController();
      try {
        return await memeSplit.analyze(file, { media, ai: editorAI, signal: packJob.signal, progress: ({ message, percent }) => send({ kind: 'meme-pack', id, message, percent }) });
      } finally { packJob = null; }
    },
    'memes.split.preview': ({ jobId, start, end }) => memeSplit.preview(jobId, { start, end }, { media }),
    /** Guarda los tramos marcados: se cortan y pasan por el análisis del pack (nombre, emoción, fondo verde). */
    'memes.split.save': async ({ id, jobId, segments }) => {
      if (packJob) throw Error('Ya hay una importación de memes en marcha');
      packJob = new AbortController();
      const signal = packJob.signal;
      const progress = ({ message, percent }) => send({ kind: 'meme-pack', id, message, percent });
      try {
        const report = await memeSplit.save(jobId, segments, { media, signal, progress,
          importPack: (files, prog) => memePack.importPack(files, { root, media, clips, ai: editorAI, whisper: intel.whisperConfig(root), signal, progress: prog }) });
        return { ...report, items: clips.list(root) };
      } finally { packJob = null; }
    },
    // Bloque 1: generar el montaje inicial como borrador, sin tocar las reacciones antiguas.
    'memes.montage.status':({id})=>{const p=directStore.read(root,id);if(!p.memeMontage)return null;require('./meme-montage.cjs').refreshCoverage(p,clips.list(root));return p.memeMontage;},
    'memes.montage.choices':data=>{
      const M=require('./meme-montage.cjs'),p=directStore.read(root,data.id);
      const C=require('./channel-library.cjs');C.syncMontage(root,p);
      return M.choices(p,clips.list(root),C.history(root),data);
    },
    'memes.montage.quick':data=>{
      if(montageJob||exportJob||packJob)throw Error('Hay otro proceso en curso');
      const M=require('./meme-montage.cjs'),C=require('./channel-library.cjs'),p=directStore.read(root,data.id);
      C.syncMontage(root,p);const result=M.quickOptions(p,clips.list(root),C.history(root),data.draftId);
      const draft=p.memeMontage.drafts.find(d=>d.id===data.draftId);
      if(JSON.stringify(draft.alternatives||[])!==JSON.stringify(result.options)){draft.alternatives=result.options;directStore.write(root,p);}
      return result;
    },
    'memes.montage.browse':data=>{
      const M=require('./meme-montage.cjs'),C=require('./channel-library.cjs'),p=directStore.read(root,data.id);
      C.syncMontage(root,p);return M.browse(p,clips.list(root),C.history(root),data);
    },
    'memes.montage.search':data=>require('./meme-montage.cjs').search(directStore.read(root,data.id),clips.list(root),data),
    'memes.montage.edit':data=>{
      if(montageJob||exportJob||packJob)throw Error('Hay otro proceso en curso');
      const p=directStore.read(root,data.id);
      require('./meme-montage.cjs').edit(p,clips.list(root),data);
      const saved=directStore.write(root,p);
      require('./channel-library.cjs').syncMontage(root,saved);
      return saved;
    },
    'memes.montage.cancel':()=>{montageJob?.abort();return {cancelled:!!montageJob};},
    'memes.montage.generate':async ({id})=>{
      if(montageJob||exportJob||packJob||transcribeJob||masters.running||warmJob||pilot.running)throw Error('Hay otro proceso en curso');
      const M=require('./meme-montage.cjs'),C=require('./channel-library.cjs'),controller=new AbortController(),signal=controller.signal;
      montageJob=controller;const started=Date.now(),stats={transcribed:0,reused:0,localMs:0,whisperMs:0,aiMs:0,aiCalls:0};
      try{
        const library=clips.list(root).filter(c=>M.playable(c)&&fs.existsSync(path.join(root,c.file)));
        if(!library.length)throw Error('Importa primero videos memes clasificados en la biblioteca general');
        let project=directStore.read(root,id);C.syncMontage(root,project);
        const targets=project.sections.filter(s=>s.take&&!project.sections.some(x=>x.intro&&M.groupKey(x)===M.groupKey(s))&&!project.memeMontage?.exceptions?.[M.groupKey(s)]);
        if(!targets.length){if(project.memeMontage)return {project,plan:project.memeMontage,count:project.memeMontage.drafts?.length||0};throw Error('No hay secciones grabadas fuera de la introducción');}
        const history=C.history(root),errors=[],points={},snapshots=new Map(),cache={...(project.memeMontage?.analysisCache||{})};
        const full=p=>new Set(M.coverageOf(p,library).filter(x=>x.count>=M.TARGET||x.exempt).map(x=>x.groupId));
        function local(s){const at=Date.now();snapshots.set(s.id,M.signature(s));const existing=M.cachedPoints(cache,s,true)||M.cachedPoints(cache,s,false);points[s.id]=existing||M.moments(s);if(!existing)M.savePoints(cache,s,false,points[s.id]);stats.localMs+=Date.now()-at;}
        function publish(message,percent){
          if(signal.aborted)throw Error('Montaje cancelado');
          const latest=directStore.read(root,id);
          for(const s of latest.sections)if(snapshots.has(s.id)&&snapshots.get(s.id)!==M.signature(s)){delete points[s.id];delete cache[s.id];}
          for(const sid of Object.keys(cache))if(!latest.sections.some(s=>s.id===sid))delete cache[sid];
          const plan=M.plan(latest,library,points,history);plan.errors=[...errors];plan.analysisCache=cache;plan.performance={...stats,totalMs:Date.now()-started};
          latest.memeMontage=plan;M.refreshCoverage(latest,library);project=directStore.write(root,latest);
          send({kind:'meme-montage',id,percent,message:message+' · '+plan.drafts.length+' memes',project});
          return plan;
        }
        // Immediate local suggestions using existing transcripts; never wait for the cloud.
        let complete=full(project);
        for(const s of targets)if(!complete.has(M.groupKey(s))&&M.validTranscript(s)){stats.reused++;local(s);}
        let plan=publish('Memes listos para reproducir',25);
        complete=full(project);
        const pending=targets.filter(s=>!complete.has(M.groupKey(s))&&!M.validTranscript(s));
        const cfg=intel.whisperConfig(root);
        if(!cfg.ready)for(const s of pending)errors.push(s.title+': falta transcripción y Whisper no está instalado');
        // Two bounded workers only on machines with spare CPU and memory.
        const os=require('node:os'),cpus=os.availableParallelism?.()||os.cpus().length;
        const workers=cpus>=8&&os.freemem()>=6*1024**3&&!backgroundTranscript?2:1,threads=Math.max(2,Math.min(4,Math.floor(cpus/(workers+1))));
        let index=0,finished=0;
        if(cfg.ready)await Promise.all(Array.from({length:Math.min(workers,pending.length)},async()=>{
          while(index<pending.length){
            if(signal.aborted)throw Error('Montaje cancelado');
            const s=pending[index++];if(full(project).has(M.groupKey(s)))continue;
            const at=Date.now();
            send({kind:'meme-montage',id,percent:25+Math.round(55*finished/Math.max(1,pending.length)),message:'Transcribiendo '+s.title+' · '+(finished+1)+'/'+pending.length});
            try{
              await ensureTranscript(id,s,{signal,threads});
              const current=directStore.read(root,id).sections.find(x=>x.id===s.id);
              if(current?.take?.id!==s.take.id){errors.push(s.title+': cambió la toma');continue;}
              if(M.validTranscript(current)){stats.transcribed++;local(current);}else errors.push(s.title+': Whisper no devolvió palabras válidas');
            }catch(e){if(signal.aborted)throw e;errors.push(s.title+': '+e.message);}
            finally{stats.whisperMs+=Date.now()-at;finished++;}
            plan=publish('Montaje disponible',25+Math.round(55*finished/Math.max(1,pending.length)));
          }
        }));
        // One global bounded AI budget, only to improve uncovered groups.
        const budget=Date.now()+10000;
        complete=full(project);
        const needing=project.sections.filter(s=>!complete.has(M.groupKey(s))&&points[s.id]?.length&&targets.some(x=>x.id===s.id));
        for(const s of needing){
          if(signal.aborted)throw Error('Montaje cancelado');if(!editorAI.available()||Date.now()>=budget)break;
          if(full(project).has(M.groupKey(s))||M.cachedPoints(cache,s,true))continue;
          const at=Date.now();stats.aiCalls++;
          points[s.id]=await M.enrich(s,points[s.id],editorAI,signal,{timeoutMs:Math.min(4000,Math.max(1,budget-Date.now())),maxBatches:1});
          stats.aiMs+=Date.now()-at;M.savePoints(cache,s,true,points[s.id]);plan=publish('Completando opciones',90);
          if(targets.every(s=>full(project).has(M.groupKey(s))))break;
        }
        plan=publish('Montaje listo para reproducir',100);
        return {project,plan,count:plan.drafts.length,performance:plan.performance};
      }finally{montageJob=null;}
    },
    /** ✨ Memes sugeridos según la emoción de cada frase (en una parte o en todo el video). Quedan sin activar. */
    'memes.suggest': ({ id, sectionId = null }) => {
      const project = directStore.read(root, id);
      const library = clips.list(root);
      if (!library.some(c => c.kind === 'meme' && c.emotions?.length)) throw Error('Importa primero un pack de memes: hacen falta memes clasificados por emoción');
      const approved = new Set(project.sections.filter(s => s.approved).map(s => s.id));
      const ids = project.sections.filter(s=>s.take&&!approved.has(s.id)&&(!sectionId||s.id===sectionId)).map(s=>s.id);
      const plan = memeSuggest.suggest(project, library, { sectionIds: ids,history:require('./channel-library.cjs').history(root) });
      let count = 0;
      for (const [sid, reactions] of Object.entries(plan)) {
        count += reactions.filter(r => r.source === 'sugerido').length;
        directStore.updateSection(root, { id, sectionId: sid, patch: { reactions } });
      }
      return { project: directStore.read(root, id), count };
    },
    /** Aceptar una sugerencia: el meme se copia al proyecto y pasa a ser tuyo (ya sale en el video). */
    'memes.accept': async ({ id, sectionId, reactionId, option=0, layout, memeAudio }) => {
      const initial=directStore.read(root,id),section=initial.sections.find(s=>s.id===sectionId),r=section?.reactions.find(x=>x.id===reactionId);
      if(!r||r.source!=='sugerido'||!r.clipId)throw Error('Esa sugerencia ya no existe');
      const c=clips.find(root,r.clipId);if(!c||c.disabled)throw Error('Ese meme no está disponible');
      const choices=r.alternatives?.length?r.alternatives:[{sectionId,start:r.start,length:r.length,layout:r.layout}];
      const selected=choices[Number(option)];if(!selected)throw Error('Ubicación inválida');
      const dest=initial.sections.find(s=>s.id===selected.sectionId);
      if(!dest?.take||dest.intro||dest.approved||!Layout.kept(dest.cuts,dest.take.duration).some(x=>selected.start>=x.start&&selected.start+selected.length<=x.end+.05))throw Error('La ubicación cambió o ya no es válida. Genera nuevas propuestas.');
      const C=require('./channel-library.cjs');
      if(initial.sections.some(s=>(s.reactions||[]).some(x=>x.kind==='meme'&&x.enabled!==false&&C.identity(initial.memes.find(m=>m.id===x.memeId))===r.clipId)))throw Error('Este meme ya está utilizado en el video.');
      if(dest.reactions.some(x=>x.enabled!==false&&x.kind==='meme'&&x.id!==reactionId&&x.start<selected.start+selected.length&&x.start+x.length>selected.start))throw Error('Ya hay un meme en ese intervalo. Elige otra ubicación.');
      const {memeId}=await handlers['clips.meme']({id,clipId:r.clipId});
      const latest=directStore.read(root,id),target=latest.sections.find(s=>s.id===selected.sectionId),anchor=latest.sections.find(s=>s.id===sectionId);
      if(!anchor?.reactions.some(x=>x.id===reactionId&&x.source==='sugerido'))throw Error('La sugerencia cambió.');
      const accepted={...r,start:selected.start,length:selected.length,memeId,clipId:r.clipId,source:'manual',enabled:true,layout:layout==='split'||layout==='full'?layout:selected.layout||'full',memeAudio:memeAudio===true,contextQuote:selected.quote||r.trigger,contextEmotion:selected.emotion||r.trigger.split(' · ')[0],alternatives:[]};
      const reactions=target.reactions.filter(x=>x.id!==reactionId);
      const updated=directStore.updateSection(root,{id,sectionId:target.id,patch:{reactions:[...reactions,accepted]}});
      if(target.id!==sectionId)directStore.updateSection(root,{id,sectionId,patch:{reactions:updated.sections.find(s=>s.id===sectionId).reactions.filter(x=>x.id!==reactionId)}});
      const emotion=selected.emotion||r.trigger.split(' · ')[0];
      C.event(root,{type:'accepted',clipId:r.clipId,projectId:id,projectTitle:latest.title,sectionId:target.id,start:selected.start,emotion,layout:accepted.layout,quote:selected.quote,context:require('./meme-learning.cjs').context({quote:selected.quote||r.trigger,title:target.title,emotion}),key:id+'|'+reactionId+'|accepted'});
      return directStore.read(root,id);
    },
    'memes.preview':async ({id,sectionId,reactionId,option=0,layout,memeAudio})=>{
      if(exportJob||packJob)throw Error('Hay una exportación o análisis en curso');
      const project=directStore.read(root,id),r=project.sections.find(s=>s.id===sectionId)?.reactions.find(x=>x.id===reactionId&&x.source==='sugerido');
      if(!r)throw Error('Sugerencia inexistente');
      const options=r.alternatives?.length?r.alternatives:[{sectionId,start:r.start,length:r.length}];
      const x=options[Number(option)],clip=clips.find(root,r.clipId),dest=project.sections.find(s=>s.id===x?.sectionId);
      if(!x||!dest?.take||!clip||clip.disabled)throw Error('La propuesta ya no está disponible');
      const take=directStore.resolveFile(root,id,dest.take.master||dest.take.original);
      return require('./meme-preview.cjs').create(root,{take,meme:path.join(root,clip.file),at:x.start,length:x.length,layout:layout==='split'?'split':'full',memeAudio:memeAudio===true},media);
    },
    'memes.reject': ({id,sectionId,reactionId,option=0,all=false})=>{
      const project=directStore.read(root,id),section=project.sections.find(s=>s.id===sectionId),r=section?.reactions.find(x=>x.id===reactionId&&x.source==='sugerido');
      if(!r)throw Error('Sugerencia inexistente');
      const choices=r.alternatives?.length?r.alternatives:[{sectionId,start:r.start,length:r.length,quote:r.trigger,layout:r.layout}];
      const selected=choices[Number(option)];if(!selected)throw Error('Ubicación inválida');
      const denied=all?choices:[selected], remaining=all?[]:choices.filter((_,i)=>i!==Number(option));
      const C=require('./channel-library.cjs'),L=require('./meme-learning.cjs');
      for(const x of denied){const dest=project.sections.find(s=>s.id===x.sectionId),emotion=x.emotion||r.trigger.split(' · ')[0];
        C.event(root,{type:'rejected',clipId:r.clipId,projectId:id,projectTitle:project.title,sectionId:x.sectionId,start:x.start,emotion,quote:x.quote,context:L.context({quote:x.quote||r.trigger,title:dest?.title,emotion}),key:id+'|'+reactionId+'|rejected|'+x.sectionId+'|'+x.start});}
      const reactions=section.reactions.map(x=>x.id!==reactionId?x:remaining.length?{...x,alternatives:remaining}:{...x,source:'descartado',enabled:false,alternatives:denied});
      return directStore.updateSection(root,{id,sectionId,patch:{reactions}});
    },
    /** Usar un meme de la biblioteca en este proyecto (se copia y queda listo para ponerlo en un momento). */
    'clips.meme': async ({ id, clipId }) => {
      const clip = clips.find(root, clipId);
      if (!clip || clip.kind !== 'meme' || clip.disabled) throw Error('Ese meme no está disponible en la biblioteca');
      const file = path.join(root, clip.file);
      const result = await directStore.importMemes(root, { id, files: [file] }, media);
      const origin = path.resolve(file) + '|' + fs.statSync(file).size;
      const meme = result.project.memes.find(m => m.origin === origin || m.libraryId===clip.id || m.contentHash===(clip.contentHash||require('./channel-library.cjs').hash(file)));
      if (!meme) throw Error('No se pudo usar el meme');
      // El fondo verde y el nombre analizados viajan con el meme al proyecto.
      if (clip.chroma || clip.name) {
        const project = directStore.read(root, id);
        const own = project.memes.find(m => m.id === meme.id);
        Object.assign(own, { name: clip.name || own.name, chroma: Boolean(clip.chroma), chromaKey: clip.chromaKey || null, emotions: clip.emotions || [], libraryId:clip.id,contentHash:clip.originalHash||clip.contentHash||clip.hash });
        directStore.write(root, project);
        return { project: directStore.read(root, id), memeId: meme.id };
      }
      return { project: result.project, memeId: meme.id };
    },
    /** Duración del video final tal como está ahora (intro, transiciones, partes sin lo cortado, ending). */
    'timeline.summary': ({ id }) => {
      const project = directStore.read(root, id);
      clips.usable(root, project);
      const { pieces, missing } = render.plan(project);
      const len = p => Math.round(p.duration * 30) / 30;
      const by = kind => pieces.filter(p => p.kind === kind).reduce((n, p) => n + len(p), 0);
      const groups = {};
      for (const p of pieces) {
        if (p.kind === 'clip' || p.kind === 'endscreen') continue;
        const key = render.groupKey(p.section);
        groups[key] = (groups[key] || 0) + len(p);
      }
      const raw = project.sections.filter(s => s.take).reduce((n, s) => n + s.take.duration, 0);
      const memesBySection=Object.fromEntries(pieces.filter(p=>p.kind==='section').map(p=>[p.section.id,(p.insertions||[]).reduce((a,m)=>a+m.frames/30,0)]));
      const memes=Object.values(memesBySection).reduce((n,x)=>n+x,0);
      return { total: pieces.reduce((n, p) => n + len(p), 0), sections: by('section')-memes, memes, memesBySection, transitions: by('transition'), endscreen: by('endscreen'),
        intro: pieces.filter(p => p.kind === 'clip' && p.role === 'intro').reduce((n, p) => n + len(p), 0),
        ending: pieces.filter(p => p.kind === 'clip' && p.role === 'ending').reduce((n, p) => n + len(p), 0),
        removed: Math.max(0, raw - by('section')+memes), groups, missing: missing.length };
    },
    // Sugerencias de Extras: música por sección y memes/reacciones en los momentos del guion.
    'music.suggest': ({ id }) => require('./direct-suggest.cjs').music(directStore.read(root, id)),
    'fun.suggest': ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      let list = [];
      try { list = clips.list(root); } catch {}
      return require('./direct-suggest.cjs').fun(project, project.sections.find(s => s.id === sectionId), { clips: Array.isArray(list) ? list : list.clips || [] });
    },
    'fun.sounds': () => directStore.FUN_SOUNDS.filter(x => x !== 'ninguno').map(name => ({ name, label: audio.SOUNDS[name]?.label || name })),
    'export.plan': ({ id }) => {
      const project = directStore.read(root, id);
      const { pieces, missing } = render.plan(project);
      return { pieces: pieces.map(p => ({ kind: p.kind, sectionId: p.section.id, duration: p.duration, style: p.style || null })), missing,
        description: youtube.description(project, (project.exports || []).at(-1) || {}) };
    },

    // Copias de seguridad
    'backup.export': async ({ id }) => {
      const project = directStore.read(root, id);
      const result = await dialog.showSaveDialog(window(), { title: 'Guardar copia de seguridad del proyecto',
        defaultPath: render.safeName(project.title) + '.oncerec.tar', filters: [{ name: 'Copia de Once Records', extensions: ['tar'] }] });
      if (result.canceled || !result.filePath) return null;
      return directStore.exportBackup(root, { id, destination: result.filePath });
    },
    'backup.import': async () => {
      const [file] = await pick({ title: 'Restaurar copia de seguridad', properties: ['openFile'], filters: [{ name: 'Copia de Once Records', extensions: ['tar'] }] });
      return file ? directStore.importBackup(root, { file }) : null;
    },

    // Piloto automático, cortes y llamados a la acción
    'auto.run': ({ id, sectionId }) => {
      const project = directStore.read(root, id);
      const targets = project.sections.filter(s => s.take && (!sectionId || s.id === sectionId));
      if (!targets.length) throw Error('Graba al menos una sección');
      if (!sectionId) { project.autopilot = null; directStore.write(root, project); }
      for (const s of targets) queuePilot(id, s.id);
      return { queued: targets.length };
    },
    'auto.status': () => ({ running: pilot.running, current: pilot.current, queued: pilot.queue.length }),
    'cuts.auto': ({ id, sectionId, mode }) => {
      if (mode) directStore.saveSettings(root, { id, settings: { silence: { mode } } });
      const project = directStore.read(root, id);
      const section = project.sections.find(s => s.id === sectionId);
      if (!section?.take) throw Error('Graba la sección primero');
      // Corte inteligente (aprende de ti) + voz alineada con el guion cuando hay Whisper.
      if (learner.readAll(root).enabled !== false || !section.transcript || section.transcript.takeId !== section.take.id) return silenceCuts(id, sectionId, mode);
      return directStore.updateSection(root, { id, sectionId, patch: { cuts: [...section.cuts.filter(c => !c.auto), ...auto.autocut(section)] } });
    },
    'cta.plan': ({ id }) => {
      const project = directStore.read(root, id);
      const starts = {};
      let at = 0;
      for (const piece of render.plan(project).pieces) { if (piece.kind === 'section') starts[piece.section.id] = at; at += piece.duration; }
      return auto.plannedCtas(project, starts);
    },
    'cta.layer': async ({ type, text }) => {
      const normal = await graphics.ctaCard(root, { type, text: text || '' });
      const pressed = type === 'comentar' ? null : await graphics.ctaCard(root, { type, pressed: true });
      return { normal: 'records://direct/graphic/' + path.basename(normal), pressed: pressed ? 'records://direct/graphic/' + path.basename(pressed) : null };
    },
    'youtube.suggest': ({ id }) => auto.suggestMetadata(directStore.read(root, id)),

    // Biblioteca de fotos
    'library.list': () => library.list(root),
    'library.add': async ({ tags }) => {
      const files = await pick({ title: 'Añadir fotos a tu biblioteca', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff', 'bmp'] }] });
      const added = [], errors = [];
      for (const file of files) {
        try { added.push(await library.add(root, file, { name: path.basename(file), tags })); }
        catch (error) { errors.push(path.basename(file) + ': ' + error.message); }
      }
      return { added, errors, items: library.list(root) };
    },
    'library.retag': data => library.retag(root, data),
    'library.remove': data => library.remove(root, data),
    'library.toProject': async ({ id, libraryId, sectionId }) => {
      const item = library.list(root).find(x => x.id === libraryId);
      if (!item) throw Error('Foto no encontrada');
      const image = await fromLibrary(id, item, []);
      if (sectionId) { const p = directStore.read(root, id); const s = p.sections.find(x => x.id === sectionId); if (s && !s.imageIds.includes(image.id)) directStore.updateSection(root, { id, sectionId, patch: { imageIds: [...s.imageIds, image.id] } }); }
      return directStore.read(root, id);
    },

    // YouTube
    'youtube.status': () => youtube.status(),
    'youtube.playlists': () => youtube.playlists(),
    'youtube.connect': data => youtube.connect(data),
    'youtube.save': ({ id, youtube: values }) => directStore.saveSettings(root, { id, youtube: values }),
    'youtube.upload': async ({ id, file, withThumbnail, thumbFile }) => {
      let thumbnail = /^[a-f0-9]{24}\.jpg$/.test(String(thumbFile || '')) ? path.join(root, 'Recursos', 'Directos', 'Miniaturas', thumbFile) : null;
      if (withThumbnail && !thumbnail) {
        [thumbnail] = await pick({ title: 'Elegir tu miniatura (JPG o PNG, máx. 2 MB)', properties: ['openFile'], filters: [{ name: 'Miniatura', extensions: ['jpg', 'jpeg', 'png'] }] });
        if (!thumbnail) return null;
      }
      const result=await youtube.upload({ id, file, thumbnail }, detail => send({ kind: 'youtube', id, ...detail }));
      const project=directStore.read(root,id);try{require('./channel-library.cjs').recordPublished(root,project,(project.exports||[]).find(e=>e.file===result?.file),result);}catch{}
      return result;
    },
    'youtube.check': async data=>{const result=await youtube.check(data);const project=directStore.read(root,data.id);try{require('./channel-library.cjs').recordPublished(root,project,(project.exports||[]).find(e=>e.file===result?.file),result);}catch{}return result;},
    'youtube.open': ({ url }) => {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || !['www.youtube.com', 'studio.youtube.com', 'console.cloud.google.com', 'commons.wikimedia.org', 'creativecommons.org', 'www.tiktok.com', 'www.facebook.com', 'business.facebook.com'].includes(parsed.hostname)) throw Error('Enlace no permitido');
      return shell.openExternal(parsed.href);
    }
  };

  register('direct:call', async ({ action, data }) => {
    if (!Object.hasOwn(handlers, action)) throw Error('Acción no permitida');
    // La grabación y las acciones interactivas tienen prioridad sobre el precálculo.
    if(warmJob&&!['render.prewarm','render.prewarm.cancel','render.history','get','list'].includes(action))await stopWarm();
    return handlers[action](data || {});
  });

  // Recupera las copias MP4 que quedaron pendientes al cerrar la aplicación.
  setTimeout(() => {
    try {
      for (const summary of directStore.listProjects(root)) {
        const project = directStore.read(root, summary.id);
        for (const section of project.sections) if (section.take && !section.take.master) queueMaster(project.id, section.id);
      }
    } catch { /* biblioteca no disponible */ }
  }, 8000).unref?.();

  return { handlers };
}

/** Archivos servidos en records://direct/… */
function serve(root, request, url) {
  const pieces = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const kind = pieces.shift();
  let file;
  if (kind === 'take' && pieces.length === 2) file = directStore.takeFile(root, pieces[0], pieces[1]);
  else if (kind === 'file' && pieces.length >= 3) file = directStore.resolveFile(root, pieces[0], pieces.slice(1).join('/'));
  else if (kind === 'clip' && pieces.length === 1) file = clips.fileFor(root, pieces[0]);
  else if(kind==='meme-preview'&&pieces.length===1)file=require('./meme-preview.cjs').fileFor(root,pieces[0]);
  else if (kind === 'crest' && pieces.length === 1) file = require('./match.cjs').crestFile(root, pieces[0]);
  else if (kind === 'graphic' && pieces.length === 1 && /^[a-f0-9]{20}\.png$/.test(pieces[0])) file = path.join(graphics.cacheDir(root), pieces[0]);
  else if (kind === 'photo' && pieces.length === 1 && /^[a-f0-9-]{36}\.jpg$/.test(pieces[0])) file = path.join(library.dir(root), pieces[0]);
  else if (kind === 'anim' && pieces.length === 1 && /^[a-f0-9]{24}\.mp4$/.test(pieces[0])) file = path.join(root, 'Recursos', 'Directos', 'Animadas', pieces[0]);
  else if (kind === 'thumb' && pieces.length === 1 && /^[a-f0-9]{24}\.jpg$/.test(pieces[0])) file = path.join(root, 'Recursos', 'Directos', 'Miniaturas', pieces[0]);
  else if (kind === 'sample' && pieces.length === 1 && /^[a-f0-9]{16}-[a-z]+\.(wav|m4a)$/.test(pieces[0])) file = path.join(root, 'Recursos', 'Directos', 'Muestras', pieces[0]);
  else if (kind === 'narrator' && pieces.length === 1 && /^[a-f0-9]{24}\.m4a$/.test(pieces[0])) file = narrator.fileFor(root, pieces[0].slice(0, 24));
  else if (kind === 'sting' && pieces.length === 1 && /^\d{2,3}$/.test(pieces[0])) file = audio.stingFile(root, Number(pieces[0]) / 10);
  else if (kind === 'cand' && pieces.length === 4) {
    // Miniatura de una candidata de la búsqueda inteligente (se baja con la sesión de la app).
    return smart.candidateThumb({ root, directStore, fetcher: smartFetcher() }, { id: pieces[0], sectionId: pieces[1], autoId: pieces[2], index: Number(pieces[3]) })
      .then(buf => buf ? new Response(buf, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' } }) : new Response('Not found', { status: 404 }))
      .catch(() => new Response('Not found', { status: 404 }));
  }
  else if (kind === 'library' && pieces.length === 2 && ['music', 'sfx'].includes(pieces[0])) {
    try { file = audio.fileFor(root, pieces[0], pieces[1]); } catch { file = null; }
  }
  if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return streamFile(file, request,{cache:kind==='clip'&&pieces[0]?.endsWith('.jpg')});
}

module.exports = { install, serve, streamFile, pathToFileURL };
