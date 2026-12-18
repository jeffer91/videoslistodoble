'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {createHash,randomUUID} = require('node:crypto');
const VERSION = 1;
const GiB = 1024 ** 3;
const modes = ['auto','fast','nvidia','quality','safe'];
const codecs = {
  libx264: q => ['-c:v','libx264','-preset',q === 'draft' ? 'ultrafast' : 'veryfast','-crf',q === 'draft' ? '30' : '20'],
  h264_nvenc: q => ['-c:v','h264_nvenc','-preset','p4','-rc','vbr','-cq',q === 'draft' ? '30' : '20','-b:v','0'],
  h264_qsv: q => ['-c:v','h264_qsv','-preset','veryfast','-global_quality',q === 'draft' ? '30' : '20'],
  h264_amf: q => ['-c:v','h264_amf','-quality','balanced','-rc','cqp','-qp_i',q === 'draft' ? '30' : '20','-qp_p',q === 'draft' ? '30' : '20','-qp_b',q === 'draft' ? '32' : '22']
};
const names = {libx264:'CPU · H.264',h264_nvenc:'NVIDIA NVENC',h264_qsv:'Intel Quick Sync',h264_amf:'AMD AMF'};
const testing = () => Boolean(process.env.NODE_TEST_CONTEXT || process.env.RECORDS_TEST_ROOT || process.env.RECORDS_RENDER_TEST_MODE === '1');
const count = () => os.availableParallelism?.() || os.cpus().length || 2;
function profile(mode='auto',codec='libx264', cores=count(),free=os.freemem()) {
  if (!modes.includes(mode)) mode='auto';
  const safe=mode==='safe', testMode=testing();
  // Con GPU, el procesador solo compone y cada proceso usa pocos hilos: conviene tener varios a la vez.
  const room=Math.max(1,Math.floor((free-1.5*GiB)/(0.8*GiB)));
  const ideal=codec==='libx264'?Math.floor(cores/4):Math.floor(cores/2.5);
  const workers=safe||testMode?1:Math.max(1,Math.min(4,ideal,room));
  const maxWorkers=safe||testMode?1:Math.max(workers,Math.min(codec==='libx264'?4:5,ideal+1,room));
  return {mode,codec,name:names[codec],workers,maxWorkers,cores,filterThreads:safe?1:testMode?2:Math.max(2,Math.min(4,Math.floor(cores/workers/2))),encodeThreads:safe?2:testMode?4:Math.max(2,Math.min(6,Math.floor(cores/workers/2))),hits:0,misses:0,benchmarks:[]};
}
const choices=new Map();
async function select(media,quality,mode='auto',signal,notify=()=>{}) {
  mode=modes.includes(mode)?mode:'auto';
  const cpu=profile(mode);
  if (mode==='safe'||testing()||process.platform!=='win32') return cpu;
  const key=media.toolPath('ffmpeg')+'|'+quality+'|'+mode;
  if(choices.has(key)) {
    const saved=choices.get(key);
    notify({stage:'prepare',percent:0,message:'Motor: '+saved.name,engine:saved.name,workers:saved.workers,diagnostics:saved.diagnostics});
    return {...saved,hits:0,misses:0};
  }
  const candidates=mode==='nvidia'?[]:[cpu,{...cpu,workers:1,filterThreads:2,encodeThreads:4}];
  const diagnostics=[];
  if(mode!=='quality'&&(quality==='final'||mode==='nvidia')) {
    let encoders='';
    try { encoders=(await media.command(media.toolPath('ffmpeg'),['-hide_banner','-encoders'],signal,null,undefined,{hardMs:15000})).stdout; }
    catch(e){if(signal?.aborted)throw e;diagnostics.push('No se pudo consultar FFmpeg: '+String(e.message).slice(-240));}
    for(const codec of (mode==='nvidia'?['h264_nvenc']:['h264_nvenc','h264_qsv','h264_amf'])) {
      if(encoders.includes(codec))candidates.push(profile(mode,codec));
      else diagnostics.push(names[codec]+': codificador no incluido en FFmpeg');
    }
  }
  const measured=[], capable=[];
  for(const p of candidates) {
    if(signal?.aborted)throw Error('Cancelado.');
    notify({stage:'prepare',percent:0,message:'Probando '+p.name+' · '+p.filterThreads+' hilos',engine:p.name,workers:p.workers});
    // Primero probar la codificación real sin confundir un fallo de filtros con un fallo de hardware.
    if(p.codec!=='libx264'){
      try{
        await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=1280x720:r=30','-vf','scale=1920:1080','-frames:v','90','-an',...codecs[p.codec](quality),'-profile:v','high','-pix_fmt','yuv420p','-f','null','-'],signal,null,undefined,{hardMs:45000});
        capable.push(p);diagnostics.push(p.name+': codificación H.264 y escalado CPU verificados.');
      }catch(e){if(signal?.aborted)throw e;diagnostics.push(p.name+' no pudo codificar: '+String(e.message).replace(/\s+/g,' ').slice(-450));continue;}
      if(mode==='nvidia'&&p.codec==='h264_nvenc')break;
    }
    const t=Date.now();
    try {
      await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=1920x1080:r=30:d=4','-f','lavfi','-i','color=black:s=640x640:r=30:d=4','-filter_complex_threads',String(p.filterThreads),'-filter_complex','[0:v][1:v]overlay=100:100,format=yuv420p[v]','-map','[v]','-frames:v','120','-an',...codecs[p.codec](quality),'-profile:v','high','-pix_fmt','yuv420p','-threads',String(p.encodeThreads),'-f','null','-'],signal,null,undefined,{hardMs:60000});
      const ms=Math.max(1,Date.now()-t);
      measured.push({...p,ms});
      diagnostics.push(p.name+' · '+p.filterThreads+' hilos: '+ms+' ms (120 fotogramas con composición)');
    }catch(e){if(signal?.aborted)throw e;diagnostics.push(p.name+' · prueba de composición: '+String(e.message).replace(/\s+/g,' ').slice(-350));}
  }
  measured.sort((a,b)=>a.ms-b.ms);
  const bestCpu=measured.find(x=>x.codec==='libx264')||cpu;
  let selected=measured[0]||cpu;
  if(mode==='nvidia') {
    selected=capable.find(x=>x.codec==='h264_nvenc')||bestCpu;
    if(selected.codec!=='h264_nvenc')diagnostics.push('NVIDIA no pudo iniciar; se utiliza CPU.');
  } else if(mode==='auto') {
    // La prueba es breve y con el equipo libre: ahí la CPU parece rápida, pero en el video real
    // la GPU deja el procesador para componer varios tramos a la vez.
    const gpu=measured.filter(x=>x.codec!=='libx264').sort((a,b)=>(b.codec==='h264_nvenc')-(a.codec==='h264_nvenc')||a.ms-b.ms)[0];
    if(gpu&&gpu.ms<=bestCpu.ms*2)selected=gpu;
  }
  diagnostics.push('Seleccionado: '+selected.name+' · '+selected.workers+' procesos');
  selected={...selected,diagnostics,benchmarks:measured.map(x=>({name:x.name,ms:x.ms,filterThreads:x.filterThreads,encodeThreads:x.encodeThreads}))};
  choices.set(key,selected);
  notify({stage:'prepare',percent:0,message:'Motor: '+selected.name,engine:selected.name,workers:selected.workers,diagnostics});
  return {...selected,hits:0,misses:0};
}
function cacheDir(root){return path.join(root,'Recursos','Directos','Tramos-render-v'+VERSION);}
const hash=s=>createHash('sha256').update(s).digest('hex');
function fileStamp(file, cwd) {
  const full=path.resolve(cwd||process.cwd(),file),stat=fs.statSync(full);
  if(!stat.isFile())throw Error('Entrada no válida');
  // Los subtítulos y PNG temporales cambian de nombre, no necesariamente de contenido.
  if(stat.size<=4*1024*1024)return ['sha256',hash(fs.readFileSync(full))];
  return [full,stat.size,stat.mtimeMs,stat.ctimeMs];
}
function cacheKey(args,cwd,codec,quality,dimensions) {
  const normalized=args.map((v,i)=>{
    if(args[i-1]==='-i')return fileStamp(v,cwd);
    if(args[i-1]==='-filter_complex')return v.replace(/ass=([a-zA-Z0-9_-]+\.ass)/g,(_,file)=>'ass='+JSON.stringify(fileStamp(file,cwd)));
    return v;
  });
  return hash(JSON.stringify([VERSION,codec,quality,dimensions,normalized]));
}
function freeDisk(root) {
  try {const x=fs.statfsSync(root);return Number(x.bavail)*Number(x.bsize);}catch{return null;}
}
let lastPrune=0;
function prune(root,limit=8*GiB,force=false) {
  if(!force&&Date.now()-lastPrune<30000)return;
  lastPrune=Date.now();
  const dir=cacheDir(root);
  if(!fs.existsSync(dir))return;
  const files=fs.readdirSync(dir).filter(x=>/^[a-f0-9]{64}\.mp4$/.test(x)).flatMap(x=>{try{const p=path.join(dir,x),s=fs.statSync(p);return [{p,size:s.size,at:s.mtimeMs}]}catch{return []}});
  let bytes=files.reduce((n,x)=>n+x.size,0),free=freeDisk(root);
  for(const x of files.sort((a,b)=>a.at-b.at)){
    if(bytes<=limit && (free===null||free>=3*GiB))break;
    try{fs.unlinkSync(x.p);fs.rmSync(x.p+'.json',{force:true});bytes-=x.size;if(free!==null)free+=x.size;}catch{}
  }
}
function cacheLimit(){const n=Number(process.env.RECORDS_RENDER_CACHE_GB);return Number.isFinite(n)&&n>0?Math.min(100,Math.max(1,n))*GiB:8*GiB;}
function verified(info,frames,dimensions){return info.width===dimensions[0]&&info.height===dimensions[1]&&!info.hasAudio&&(!info.frames||info.frames===frames)&&Math.abs(info.duration-frames/30)<0.12;}
function link(from,to){try{fs.linkSync(from,to)}catch{fs.copyFileSync(from,to)}}
function getCached(file,output,frames,dimensions){
  try{
    const stat=fs.statSync(file),meta=JSON.parse(fs.readFileSync(file+'.json','utf8'));
    if(stat.size!==meta.size||stat.mtimeMs!==meta.mtimeMs||!verified(meta,frames,dimensions))return false;
    link(file,output);
    return true;
  }catch{return false;}
}
// Mantener la duración finita de cada entrada fija y una base de tiempo exacta de 30 fps.
function boundedGraph(args,frames,alternative=false) {
  const out=args.slice(), gi=out.indexOf('-filter_complex');
  if(gi<0)return out;
  const pattern=/loop=loop=-1:size=1:start=0,setpts=N\/30\/TB/g;
  let graph=out[gi+1], imageInputs=new Set();
  if(alternative){
    // Una ruta independiente para evitar el filtro loop cuando la sincronización de capas se atasca.
    const sources=out.flatMap((v,i)=>v==='-i'?[out[i+1]]:[]);
    graph=graph.split(';').map(branch=>{
      const match=/^\[(\d+):v\]/.exec(branch);
      if(!match||! /loop=loop=-1:size=1:start=0,setpts=N\/30\/TB/.test(branch))return branch;
      const index=Number(match[1]);
      if(!/\.(png|jpe?g|webp|bmp|tiff?)$/i.test(sources[index]||''))return branch;
      imageInputs.add(index);
      return branch.replace(pattern,'settb=expr=1/30,setpts=N');
    }).join(';');
  }
  graph=graph.replace(pattern,'loop=loop='+Math.max(1,frames+30)+':size=1:start=0,settb=expr=1/30,setpts=N');
  out[gi+1]=graph;
  if(!imageInputs.size)return out;
  const result=[];let n=0;
  for(let i=0;i<out.length;i++){
    if(out[i]==='-i'&&imageInputs.has(n++))result.push('-loop','1','-framerate','30','-t',((frames+30)/30).toFixed(4));
    result.push(out[i]);
  }
  return result;
}
function encoderArgs(args,p,quality,safe=false){
  const i=args.indexOf('-c:v');
  if(i<0)throw Error('No se definió el codificador');
  const result=args.slice();
  // Todos los segmentos de un montaje usan el mismo códec y perfil.
  result.splice(i,6,...codecs[p.codec](quality));
  const limit=Math.max(1,p.scheduler?.limit()||p.workers||1);
  const filters=safe?1:Math.max(1,Math.min(p.filterThreads,Math.floor((p.cores||count())/limit/2)||1));
  const enc=safe?2:Math.max(1,Math.min(p.encodeThreads,Math.floor((p.cores||count())/limit)||1));
  result.splice(0,0,'-filter_complex_threads',String(filters));
  result.push('-threads',String(enc));
  return result;
}
function monitor(root,p){
  return {engine:p.name,workers:p.scheduler?.active??p.workers,targetWorkers:p.scheduler?.limit()??p.workers,maxWorkers:p.maxWorkers??p.workers,schedulerNote:p.scheduler?.note,cached:p.hits,rendered:p.misses,diagnostics:p.diagnostics,ramPercent:Math.round(100*(1-os.freemem()/os.totalmem())),diskFreeBytes:freeDisk(root),logicalCores:count()};
}
function cpuSample(){
  const c=os.cpus().reduce((a,x)=>{for(const [k,v] of Object.entries(x.times)){a.total+=v;if(k==='idle')a.idle+=v}return a},{total:0,idle:0});return c;
}
function cpuPercent(a,b){return b.total>a.total?Math.max(0,Math.min(100,Math.round(100*(1-(b.idle-a.idle)/(b.total-a.total))))):null;}
async function encode(ctx,args,output,frames,dimensions,progress=()=>{},retry=()=>{}) {
  const {root,media,signal,quality,temp}=ctx;
  const p=ctx.engine||profile('safe'), useCache=Boolean(ctx.engine)&&(ctx.cacheEnabled===true||!testing());
  let key=null,file=null;
  if(signal?.aborted)throw Error('Cancelado.');
  if(useCache){
    try{key=cacheKey(args,temp,p.codec,quality,dimensions);file=path.join(cacheDir(root),key+'.mp4');
      if(getCached(file,output,frames,dimensions)){p.hits++;progress(frames,true);return;}
    }catch{key=null;file=null;}
  }
  p.misses++;
  let info;
  const run=async(safe,alternative)=>{
    const bounded=boundedGraph(args,frames,alternative);
    await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-nostats','-progress','pipe:2','-y',...encoderArgs(bounded,p,quality,safe),output],signal,null,temp,{
      idleMs:120000,hardMs:Math.max(600000,frames/30*30000),onProgress:n=>progress(Math.min(frames,n),false)
    });
    if(signal?.aborted)throw Error('Cancelado.');
    info=await media.probe(output);
    if(!verified(info,frames,dimensions))throw Object.assign(Error('Tramo incompleto: '+info.duration+' s, '+(info.frames||'?')+' fotogramas; se esperaban '+frames),{code:'MEDIA_INCOMPLETE'});
  };
  try{await run(false,false);}
  catch(error){
    if(signal?.aborted)throw error;
    const recoverable=['MEDIA_STALLED','MEDIA_INCOMPLETE'].includes(error.code);
    if(!recoverable){
      if(p.codec!=='libx264')error.code='RENDER_HARDWARE_FAILED';
      throw error;
    }
    fs.rmSync(output,{force:true});p.scheduler?.retry();retry();
    try{await run(true,true);}
    catch(second){
      if(signal?.aborted)throw second;
      const message='Primer intento: '+error.message+' | Recuperación con entradas finitas: '+second.message;
      const e=Object.assign(Error(message),{code:p.codec!=='libx264'?'RENDER_HARDWARE_FAILED':second.code||'MEDIA_COMPOSITION_FAILED'});
      try{
        const dir=path.join(root,'Recursos','Directos','Diagnosticos-render');fs.mkdirSync(dir,{recursive:true});
        const name='tramo-'+randomUUID()+'.json';
        fs.writeFileSync(path.join(dir,name),JSON.stringify({at:new Date().toISOString(),engine:p.name,frames,dimensions,args:boundedGraph(args,frames,true),error:message},null,2));
        e.message+=' | Diagnóstico local: '+name;
      }catch{}
      throw e;
    }
  }
  if(signal?.aborted)throw Error('Cancelado.');
  if(!file)return;
  try{
    if(cacheKey(args,temp,p.codec,quality,dimensions)!==key)return;
    prune(root,cacheLimit());
    const free=freeDisk(root);if(free!==null&&free<3*GiB)return;
    fs.mkdirSync(cacheDir(root),{recursive:true});
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{
      link(output,tmp);fs.renameSync(tmp,file);
      const meta=file+'.json',mt=meta+'.'+randomUUID()+'.tmp';
      try{const stat=fs.statSync(file);fs.writeFileSync(mt,JSON.stringify({...info,size:stat.size,mtimeMs:stat.mtimeMs}));fs.renameSync(mt,meta);}finally{fs.rmSync(mt,{force:true});}
    }finally{fs.rmSync(tmp,{force:true});}
  }catch(e){console.warn('Caché de renderizado:',e.message);}
}
// Medir trabajo real de composición, sin contar tramos recuperados de caché.
function createScheduler(p,{now=Date.now,free=()=>os.freemem(),cpu=cpuSample}={}){
  const maximum=Math.max(1,p.maxWorkers||p.workers||1);
  let desired=Math.min(maximum,p.workers||1), baseline=null, trial=false, stopped=false;
  let started=null, completed=0, frames=0, previous=cpu();
  const reset=()=>{started=null;completed=0;frames=0;previous=cpu();};
  const scheduler={active:0,note:'Cola continua',
    limit(){
      const memory=free();
      if(memory<1.5*GiB)return 1;
      if(memory<2.5*GiB)return Math.min(2,desired);
      return desired;
    },
    begin(){if(started===null){started=now();previous=cpu();}},
    record(n,cached=false){
      if(cached||n<15)return;
      if(started===null)this.begin();
      frames+=n;completed++;
      const seconds=(now()-started)/1000;
      if(seconds<12||completed<4)return;
      const rate=frames/seconds,load=cpuPercent(previous,cpu());
      if(free()<1.5*GiB){
        desired=Math.max(1,desired-1);trial=false;baseline=null;stopped=true;this.note='Concurrencia reducida para proteger recursos';
      }else if(trial){
        if(rate<baseline*1.05){desired=Math.max(1,desired-1);stopped=true;this.note='Se conserva la concurrencia más eficiente';}
        else {baseline=rate;this.note='Mayor rendimiento observado';}
        trial=false;
      }else if(!stopped&&desired<maximum&&(load===null||load<90)&&free()>=4*GiB){
        baseline=rate;desired++;trial=true;this.note='Probando '+desired+' procesos con carga real';
      }
      reset();
    },
    retry(){desired=Math.max(1,desired-1);trial=false;baseline=null;stopped=true;this.note='Concurrencia reducida tras un reintento';reset();}
  };
  return scheduler;
}
// Cola continua: un hueco libre inicia el siguiente tramo inmediatamente.
// En caso de error, no iniciar más y esperar a que cierren los activos.
async function batch(items,workers,task){
  if(!items.length)return [];
  const scheduler=typeof workers==='object'?workers:null;
  return new Promise((resolve,reject)=>{
    const results=new Array(items.length);let next=0,active=0,failed=false,error;
    const pump=()=>{
      if(failed){if(!active)reject(error);return;}
      if(next===items.length&&!active){resolve(results);return;}
      while(!failed&&next<items.length&&active<Math.max(1,scheduler?scheduler.limit():workers||1)){
        const i=next++;active++;if(scheduler){scheduler.active=active;scheduler.begin();}
        Promise.resolve().then(()=>task(items[i],i)).then(value=>{results[i]=value;},e=>{if(!failed){failed=true;error=e;}}).finally(()=>{
          active--;if(scheduler)scheduler.active=active;pump();
        });
      }
    };
    pump();
  });
}
async function finalStage(media,args,signal,duration,onProgress=()=>{},cwd){
  return media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-nostats','-progress','pipe:2','-y',...args],signal,null,cwd,{
    idleMs:180000,hardMs:Math.max(600000,Math.ceil(duration*30000)),onTime:us=>onProgress(Math.min(.999,Math.max(0,us/1000000/Math.max(.1,duration))))
  });
}
module.exports={select,profile,encode,cacheKey,verified,prune,cacheLimit,batch,monitor,cpuSample,cpuPercent,encoderArgs,freeDisk,finalStage,boundedGraph,createScheduler};
