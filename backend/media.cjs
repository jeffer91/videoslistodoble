'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawn}=require('node:child_process');
const store=require('./store.cjs');
const editing=require('./editing.cjs');
const templates=require('./templates.cjs');
const logoTools=require('./logo.cjs');
const cornerBalls=require('./corner-balls.cjs');
const visualDirector=require('../renderer/visual-director.js');
const bins={};
function toolPath(which){
 if(bins[which])return bins[which];
 // Permite indicar otro FFmpeg/FFprobe (pruebas en equipos cuyo binario incluido carece de algún filtro).
 const forced=process.env[which==='ffmpeg'?'RECORDS_FFMPEG':'RECORDS_FFPROBE'];
 if(forced&&fs.existsSync(forced))return bins[which]=forced;
 let p=which==='ffmpeg'?(require('ffmpeg-static')):(require('ffprobe-static').path);
 if(!p)throw Error('No se encontró '+which);
 p=p.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep);
 return bins[which]=p;
}
async function command(exe,args,signal,onLine,cwd,options={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('Cancelado.'));
  const child=spawn(exe,args,{cwd:cwd||undefined,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='',stdout='',stdoutTail='',done=false,stopError=null,progressBuffer='',lastFrame=-1,lastTime=-1,idleTimer=null,killTimer=null;
  const idleMs=Number(options.idleMs)||0;
  const testLimit=process.env.RECORDS_RENDER_TEST_MODE==='1'?15000:0;
  const hardLimit=testLimit||Number(options.hardMs)||0;
  const terminate=(error)=>{
   if(done||stopError)return;
   stopError=error;
   // Esperar el cierre real antes de reintentar o eliminar el archivo.
   child.kill('SIGKILL');
   killTimer=setTimeout(()=>finish(Error(error.message+' No se confirmó el cierre del proceso.')),10000);
  };
  const stalled=message=>Object.assign(Error(message),{code:'MEDIA_STALLED'});
  const armIdle=()=>{
   if(!idleMs||stopError||done)return;
   clearTimeout(idleTimer);
   idleTimer=setTimeout(()=>terminate(stalled('FFmpeg no avanzó durante '+Math.round(idleMs/1000)+' s. '+stderr.slice(-700))),idleMs);
  };
  armIdle();
  const timer=hardLimit?setTimeout(()=>terminate(stalled('Proceso multimedia agotó el tiempo máximo: '+stderr.slice(-700))),hardLimit):null;
  const onAbort=()=>terminate(Error('Cancelado.'));
  if(signal){signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort()}
  child.stdout.on('data',d=>{
   const chunk=d.toString();stdout+=chunk;if(stdout.length>250000)stdout=stdout.slice(-250000);
   if(options.onStdoutLine){const lines=(stdoutTail+chunk).split(/\r?\n/);stdoutTail=lines.pop();for(const line of lines)options.onStdoutLine(line);}
  });
  child.stderr.on('data',d=>{
   const s=d.toString();stderr=(stderr+s).slice(-70000);if(onLine)onLine(s);
   if(!idleMs&&!options.onProgress&&!options.onTime)return;
   progressBuffer+=s;
   const lines=progressBuffer.split(/\r?\n/);progressBuffer=lines.pop().slice(-8192);
   for(const line of lines){
    const m=/^(frame|out_time_us)=(\d+)\s*$/.exec(line.trim());
    if(!m)continue;
    const value=Number(m[2]);
    if(m[1]==='frame'&&value>lastFrame){lastFrame=value;armIdle();if(options.onProgress)options.onProgress(value)}
    if(m[1]==='out_time_us'&&value>lastTime){lastTime=value;armIdle();if(options.onTime)options.onTime(value)}
   }
  });
  child.on('error',e=>finish(stopError||e));
  child.on('close',code=>{
   if(options.onStdoutLine&&stdoutTail)options.onStdoutLine(stdoutTail);
   finish(stopError||(code===0?null:Error(stderr.slice(-1800)||'Proceso terminado con código '+code)));
  });
  function finish(err){if(done)return;done=true;clearTimeout(timer);clearTimeout(idleTimer);clearTimeout(killTimer);if(signal)signal.removeEventListener('abort',onAbort);if(err)reject(err);else resolve({stdout,stderr})}
 });
}
async function probe(file){
 const r=await command(toolPath('ffprobe'),['-v','error','-show_entries',
  'format=duration:stream=codec_type,duration,width,height,nb_frames','-of','json',file],undefined,null,undefined,{hardMs:60000});
 const data=JSON.parse(r.stdout),streams=data.streams||[];
 const numeric=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
 let duration=Math.max(numeric(data.format?.duration),...streams.map(s=>numeric(s.duration)),0);
 // MediaRecorder de Electron genera WebM sin duración en los encabezados.
 // Recuperamos el tiempo del último paquete real sin alterar la grabación.
 if(!duration){
  const packets=await command(toolPath('ffprobe'),['-v','error','-select_streams','v:0',
   '-show_entries','packet=pts_time,dts_time,duration_time','-of','compact=p=0:nk=0',file]);
  for(const line of packets.stdout.split(/\r?\n/)){
   const pts=/\bpts_time=([0-9.]+)/.exec(line)||/\bdts_time=([0-9.]+)/.exec(line);
   if(!pts)continue;
   const packetDuration=/\bduration_time=([0-9.]+)/.exec(line);
   duration=Math.max(duration,Number(pts[1])+(packetDuration?Number(packetDuration[1]):0));
  }
 }
 const video=streams.find(x=>x.codec_type==='video');
 return {duration,hasAudio:streams.some(x=>x.codec_type==='audio'),width:Number(video?.width)||0,height:Number(video?.height)||0,...(numeric(video?.nb_frames)?{frames:numeric(video.nb_frames)}:{})};
}
async function detectSilences(file,threshold,signal){
 const sec=Math.max(.5,Math.min(5,Number(threshold)||.5));
 const duration=(await probe(file)).duration;
 const r=await command(toolPath('ffmpeg'),['-hide_banner','-nostats','-i',file,'-af','silencedetect=noise=-34dB:d='+sec,'-f','null',process.platform==='win32'?'NUL':'-'],signal);
 const starts=[...r.stderr.matchAll(/silence_start:\s*([0-9.]+)/g)].map(m=>Number(m[1]));
 const ends=[...r.stderr.matchAll(/silence_end:\s*([0-9.]+)/g)].map(m=>Number(m[1]));
 return starts.map((s,i)=>({start:Math.max(0,s),end:Math.min(duration,ends[i]??duration),remove:true})).filter(s=>s.end-s.start>=sec-.05);
}
// Onda de voz: `perSecond` barras por segundo durante como máximo `seconds` (por defecto 10 y 180 s).
async function waveform(file,{seconds=180,perSecond=10}={}){
 return new Promise((resolve,reject)=>{
  const sampleRate=16000,samplesPerBar=Math.round(sampleRate/perSecond);
  const child=spawn(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-i',file,'-map','0:a:0','-vn','-ac','1','-ar',String(sampleRate),'-t',String(seconds),'-c:a','pcm_s16le','-f','s16le','pipe:1'],{windowsHide:true});
  const parts=[];
  let errors='';
  child.stdout.on('data',chunk=>parts.push(chunk));
  child.stderr.on('data',chunk=>{errors=(errors+chunk.toString()).slice(-2000)});
  child.on('error',reject);
  child.on('close',code=>{
   if(code!==0)return reject(Error('No se pudo leer la forma de onda: '+errors.slice(-180)));
   const bytes=Buffer.concat(parts),out=[];
   for(let k=0;k+1<bytes.length;k+=samplesPerBar*2){
    let n=0,sum=0;
    for(let j=k;j<Math.min(bytes.length-1,k+samplesPerBar*2);j+=2){const v=bytes.readInt16LE(j)/32768;sum+=v*v;n++}
    out.push(Math.min(1,Math.sqrt(Math.sqrt(sum/Math.max(1,n)))*1.3));
   }
   resolve(out.slice(0,Math.ceil(seconds*perSecond)));
  });
 });
}
// Nivel real (dBFS, RMS) en ventanas de 1/perSecond s, sin comprimir: para detectar la voz con precisión.
async function levels(file,{seconds=7200,perSecond=100,voiceBand=true}={}){
 return new Promise((resolve,reject)=>{
  const sampleRate=16000,step=Math.round(sampleRate/perSecond);
  const child=spawn(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-i',file,'-map','0:a:0','-vn','-ac','1',...(voiceBand?['-af','highpass=f=90,lowpass=f=5000']:[]),'-ar',String(sampleRate),'-t',String(seconds),'-c:a','pcm_s16le','-f','s16le','pipe:1'],{windowsHide:true});
  const parts=[];let errors='';
  child.stdout.on('data',c=>parts.push(c));
  child.stderr.on('data',c=>{errors=(errors+c.toString()).slice(-2000)});
  child.on('error',reject);
  child.on('close',code=>{
   if(code!==0)return reject(Error('No se pudo leer el audio: '+errors.slice(-180)));
   const b=Buffer.concat(parts),n=Math.floor(b.length/2),out=[];
   for(let k=0;k<n;k+=step){let s=0,m=0;for(let j=k;j<Math.min(n,k+step);j++){const v=b.readInt16LE(j*2)/32768;s+=v*v;m++}out.push(10*Math.log10(Math.max(1e-10,s/Math.max(1,m))))}
   resolve(out);
  });
 });
}
function retainedRanges(scene,realDuration){
 const first=Math.max(0,Number(scene?.start)||0);
 const end=Math.min(realDuration,Number(scene?.end)>first?Number(scene.end):realDuration);
 if(!(end>first))return [];
 const toRemove=[...(scene.silences||[]).filter(x=>x.remove),...(scene.cuts||[]).filter(x=>x.mode==='both')].map(x=>({start:Math.max(first,Number(x.start)||0),end:Math.min(end,Number(x.end)||0)})).filter(x=>x.end>x.start).sort((a,b)=>a.start-b.start);
 const intervals=[];let at=first;
 for(const gap of toRemove){if(gap.start>at+.04)intervals.push({start:at,end:gap.start});at=Math.max(at,gap.end)}
 if(end>at+.04)intervals.push({start:at,end});
 return intervals.filter(x=>x.end-x.start>.05);
}
function selectedDuration(scene,dur){return retainedRanges(scene,dur).reduce((n,x)=>n+x.end-x.start,0)}
function sanitizeTitle(title){return String(title||'RÉCORD DEL FÚTBOL').replace(/[\r\n\t]/g,' ').trim().slice(0,92)}
function chooseMedia(scene){return scene.media||[]}
// Divide en los límites de recortes por pista; el audio y el video conservan el mismo reloj.
// Las acciones audio/video no acortan el archivo. Únicamente 'both' quita tiempo.
function splitByEdits(entries,cuts=[]){
 const edits=cuts.filter(c=>c&&['audio','video'].includes(c.mode)&&Number(c.end)>Number(c.start));
 const result=[];
 for(const entry of entries){
  const bounds=[entry.start,entry.end];
  for(const c of edits){
   if(c.end<=entry.start||c.start>=entry.end)continue;
   bounds.push(Math.max(entry.start,Number(c.start)),Math.min(entry.end,Number(c.end)));
  }
  bounds.sort((a,b)=>a-b);
  for(let i=0;i<bounds.length-1;i++){
   const start=bounds[i],end=bounds[i+1];
   if(end-start<0.0001)continue;
   const mid=(start+end)/2;
   const muted=edits.some(c=>c.mode==='audio'&&mid>=c.start&&mid<c.end);
   const frozen=edits.some(c=>c.mode==='video'&&mid>=c.start&&mid<c.end);
   result.push({...entry,start,end,
    mediaStart:entry.medium?.type==='video'?(Number(entry.mediaStart)||0)+(start-entry.start)*(Number(entry.speed)||1):entry.mediaStart,
    muteAudio:muted,freezeVideo:frozen});
  }
 }
 return result;
}

const crypto=require('node:crypto');
const previewPromises=new Map();
function previewBase(root,projectId,assetId,source){
 const stat=fs.statSync(source);
 const fingerprint=crypto.createHash('sha256').update(String(stat.size)+':'+String(stat.mtimeMs)).digest('hex').slice(0,12);
 return path.join(root,'Proyectos',projectId,'Previews',assetId+'-'+fingerprint);
}
const previewVersion=/^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function latestPreview(base){
 const folder=path.dirname(base),prefix=path.basename(base)+'-';
 if(fs.existsSync(folder)){
  const versions=fs.readdirSync(folder).filter(name=>name.startsWith(prefix)&&name.endsWith('.ready'))
   .map(name=>name.slice(prefix.length,-6)).filter(v=>previewVersion.test(v)).sort().reverse();
  for(const version of versions)if(fs.existsSync(base+'-'+version+'.mp4'))return version;
 }
 return fs.existsSync(base+'.mp4')?'legacy':null;
}
function previewFile(base,version){return base+(version==='legacy'?'':'-'+version)+'.mp4'}
async function preparePreview(root,projectId,assetId,force=false){
 const source=store.resolveAsset(root,projectId,assetId);
 const asset=store.getProject(root,projectId).assets.find(a=>a.id===assetId);
 if(!asset||asset.type!=='video')throw Error('El recurso no es un video');
 const base=previewBase(root,projectId,assetId,source);
 if(!previewPromises.has(base)){
  previewPromises.set(base,(async()=>{
   const url='records://preview/'+encodeURIComponent(projectId)+'/'+encodeURIComponent(assetId)+'?v=';
   const cached=!force&&latestPreview(base);
   if(cached){
    const meta=await probe(previewFile(base,cached)).catch(()=>null);
    if(meta?.width&&meta.duration>0)return {url:url+cached,duration:meta.duration};
   }
   fs.mkdirSync(path.dirname(base),{recursive:true});
   const version=Date.now()+'-'+crypto.randomUUID(),output=previewFile(base,version);
   try{
    await command(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y',
     '-fflags','+genpts','-i',source,
     '-map','0:v:0','-map','0:a:0?','-vf','fps=30,format=yuv420p',
     '-c:v','libx264','-preset','veryfast','-crf','24',
     '-c:a','aac','-b:a','128k','-ar','48000',
     '-avoid_negative_ts','make_zero','-movflags','+faststart',
     '-max_muxing_queue_size','1024',output]);
    const meta=await probe(output);
    if(!meta.width||!meta.duration)throw Error('No se produjo un video compatible');
    fs.writeFileSync(base+'-'+version+'.ready','',{flag:'wx'});
    return {url:url+version,duration:meta.duration};
   }catch(error){
    try{fs.rmSync(output,{force:true})}catch{}
    throw error;
   }
  })().finally(()=>previewPromises.delete(base)));
 }
 return previewPromises.get(base);
}
function resolvePreview(root,projectId,assetId,version){
 const source=store.resolveAsset(root,projectId,assetId);
 const base=previewBase(root,projectId,assetId,source);
 version=version??latestPreview(base);
 if(version!=='legacy'&&(!previewVersion.test(version)||!fs.existsSync(base+'-'+version+'.ready')))
  throw Error('Versión de vista previa desconocida');
 const output=previewFile(base,version);
 if(!fs.existsSync(output))throw Error('El video de vista previa aún no está preparado');
 return output;
}
async function getPreviewTimeline(root,projectId,key,photos=[]){
 if(!['hook','body','closing'].includes(key))throw Error('Escena inválida');
 const project=store.getProject(root,projectId),scene=editing.effectiveScene(project,key);
 if(!scene?.video)return [];
 const voice=store.resolveAsset(root,projectId,scene.video),duration=(await probe(voice)).duration;
 const resources=chooseMedia(scene).map(m=>{
  const asset=project.assets.find(a=>a.id===m.assetId);
  if(!asset)return null;
  return {...m,assetId:asset.id,type:asset.type,sourceStart:Number(m.start)||0,sourceEnd:Number(m.end)||duration};
 }).filter(Boolean);
 return timeline(scene,duration,resources.concat(photos)).map(entry=>({start:entry.start,end:entry.end,assetId:entry.medium?.assetId||null,
  type:entry.medium?.type||null,mediaStart:entry.mediaStart||0,speed:entry.speed||1}));
}
function ffFilterPath(p){return p.replace(/\\/g,'/').replace(/:/g,'\\:').replace(/'/g,"\\'").replace(/,/g,'\\,')}
function ffFont(){return process.platform==='win32'?"fontfile='"+ffFilterPath(path.join(process.env.WINDIR||'C:/Windows','Fonts','arialbd.ttf'))+"'":'font=Sans'}
// Zoom animado: los parámetros de movimiento proceden del mismo plan que la vista previa.
function motionPan(motion,piece,width,height){
 if(!motion||!piece)return '';
 const start=Math.max(0,Number(piece.start)||0),total=Math.max(.1,Number(piece.total)||1);
 const rate=Math.max(.5,Math.min(2,Number(piece.rate)||1));
 const p='min(1,max(0,('+start+'+on/30*'+rate+')/'+total+'))';
 const ease='(('+p+')*('+p+')*(3-2*('+p+')))';
 const value=(a,b)=>'('+Number(a||0).toFixed(5)+'+('+((Number(b)||0)-(Number(a)||0)).toFixed(5)+')*'+ease+')';
 const z=value(motion.a,motion.b),dx=value(motion.x0,motion.x1),dy=value(motion.y0,motion.y1);
 const x='max(0,min(iw-iw/zoom,(iw-iw/zoom)*(0.5-('+dx+')/8)))';
 const y='max(0,min(ih-ih/zoom,(ih-ih/zoom)*(0.5-('+dy+')/8)))';
 return "zoompan=z='"+z+"':x='"+x+"':y='"+y+"':d=1:s="+width+"x"+height+":fps=30";
}
function photoDimensions(width,height,boundW,boundH){
 const ratio=width>0&&height>0?width/height:boundW/boundH;
 return {w:Math.max(2,Math.floor(Math.min(boundW,boundH*ratio)/2)*2),
  h:Math.max(2,Math.floor(Math.min(boundH,boundW/ratio)/2)*2)};
}
function fillAndContain(src,wide,withPresenter,titleFile,withLogo,appearance,speed,theme,freezeVideo=false,templateIndex=null,sceneKey='body',cornerIndex=null,visual=null){
 const testing=process.env.RECORDS_RENDER_TEST_MODE==='1';const W=testing?(wide?480:270):(wide?1920:1080),H=testing?(wide?270:480):(wide?1080:1920);
 const closing=sceneKey==='closing';
 const contentW=closing?(wide?1220:950):(wide?1380:930),contentH=closing?(wide?1000:1500):(wide?825:1160);
 const pos=appearance?.position||(wide?'right':'left');
 const factor=Math.max(.6,Math.min(1.5,(Number(appearance?.scale)||(closing?95:65))/(closing?95:65)));
 const px=closing?'(W-w)/2':wide?(pos==='right'?'W*0.73':pos==='center'?'W*0.40':'W*0.03'):
  (pos==='right'?'W*0.55':pos==='center'?'W*0.31':'W*0.08');
 const bottom=closing?(wide?.08:.18):(wide?.08:.17);
 const py='H-h-H*'+bottom;
 const renderRatio=W/(wide?1920:1080);
 const pw=Math.round((closing?(wide?540:820):(wide?420:400))*factor*renderRatio);
 const ph=Math.round((closing?(wide?760:1150):(wide?730:750))*factor*renderRatio);
 const voiceRate=Math.max(.5,Math.min(2,Number(appearance?.narrationSpeed)||1));
 const f=[];
 if(voiceRate!==1&&!freezeVideo)f.push('[0:v]setpts=(PTS-STARTPTS)/'+voiceRate.toFixed(3)+'[spedvoice]');
 const voiceInput=freezeVideo?'[frozen]':voiceRate!==1?'[spedvoice]':'[0:v]';
 const pad=withPresenter?'[1:v]':voiceInput;
 if(freezeVideo)f.push('[0:v]trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=3600[frozen]');
 if(withPresenter&&Math.abs((Number(speed)||1)*voiceRate-1)>.001)f.push('[1:v]setpts=(PTS-STARTPTS)/'+(Number(speed)*voiceRate).toFixed(6)+'[timed]');
 const bgInput=withPresenter&&Math.abs((Number(speed)||1)*voiceRate-1)>.001?'[timed]':pad;
 if(Number.isInteger(templateIndex)){
  // La plantilla sustituye solo el fondo. La fotografía o clip de apoyo permanece delante.
  const pan=motionPan(visual?.background,visual?.piece,W,H);
  f.push('['+templateIndex+':v]scale='+W+':'+H+':force_original_aspect_ratio=increase,crop='+W+':'+H+',setsar=1'+(pan?','+pan:'')+'[blur]');
  if(visual?.photoSize&&visual?.resource?.motion&&visual?.resource?.type==='image'){
   const d=visual.photoSize;
   f.push(bgInput+'scale='+d.w+':'+d.h+',setsar=1,'+motionPan(visual.resource.motion,visual.piece,d.w,d.h)+'[center]');
  }else f.push(bgInput+'scale='+contentW+':'+contentH+':force_original_aspect_ratio=decrease,setsar=1[center]');
 }else{
  f.push(bgInput+'split=2[back][foreground]');
  const lowW=Math.ceil(W/5),lowH=Math.ceil(H/5);
  f.push('[back]scale='+lowW+':'+lowH+':force_original_aspect_ratio=increase,crop='+lowW+':'+lowH+',boxblur=8:1,scale='+W+':'+H+':flags=bicubic[blur]');
  if(visual?.photoSize&&visual?.resource?.motion&&visual?.resource?.type==='image'){
   const d=visual.photoSize;
   f.push('[foreground]scale='+d.w+':'+d.h+',setsar=1,'+motionPan(visual.resource.motion,visual.piece,d.w,d.h)+'[center]');
  }else f.push('[foreground]scale='+contentW+':'+contentH+':force_original_aspect_ratio=decrease,setsar=1[center]');
 }
 f.push('[blur][center]overlay=(W-w)/2:'+(closing?py:'(H-h)/2')+'[base]');
 if(withPresenter){
  const kind=appearance?.frame||'sport';
  const themes={sport:['0xd5ad4b','0xffdf88','0x103d2b'],gold:['0xbf842b','0xffe6a0','0x37230b'],
   neon:['0x1cbfec','0xd234e9','0x082d48'],minimal:['0xc5d8d0','0xebf7ee','0x223c31']};
  const colors=themes[kind],edge=Math.max(2,Math.round(6*renderRatio));
  const outer=appearance?.cornerGeometry?.outer||Math.max(3,Math.round(11*renderRatio));
  let frameFilter='';
  if(colors){
   frameFilter=',pad=iw+'+(2*outer)+':ih+'+(2*outer)+':'+outer+':'+outer+':color='+colors[2]+
    ',drawbox=x=0:y=0:w=iw:h=ih:color='+colors[0]+':t='+edge+
    ',drawbox=x='+edge+':y='+edge+':w=iw-'+(2*edge)+':h=ih-'+(2*edge)+':color='+colors[1]+':t='+Math.max(1,Math.round(2*renderRatio))+
    ',drawbox=x='+outer+':y=ih-'+Math.max(2,Math.round(7*renderRatio))+
    ':w=iw-'+(2*outer)+':h='+Math.max(2,Math.round(4*renderRatio))+':color='+colors[1]+':t=fill';
  }
  const geo=appearance?.cornerGeometry;
  const size=geo?geo.videoWidth+':'+geo.videoHeight:pw+':'+ph+':force_original_aspect_ratio=decrease';
  f.push(voiceInput+'scale='+size+',setsar=1'+frameFilter+'[speakerPlain]');
  if(Number.isInteger(cornerIndex)){
   f.push('['+cornerIndex+':v]format=rgba[cornerArt]');
   f.push('[speakerPlain][cornerArt]overlay=0:0:shortest=0[speaker]');
  }else f.push('[speakerPlain]null[speaker]');
  f.push('[base][speaker]overlay='+px+':'+py+'[visual]');
 }else f.push('[base]null[visual]');
 const strip=theme==='numbers'?'0xb92d42':theme==='legends'?'0xd8b56a':'0x2fcb6b';
 f.push('[visual]drawbox=x=0:y='+ (H-16) +':w='+W+':h=16:color='+strip+':t=fill[decorated]');
 let input='decorated';
 if(visual?.resource?.effect&&visual.resource.effect!=='cut'&&
    Math.abs((Number(visual?.piece?.start)||0)-(Number(visual.resource.start)||0))<.07){
  f.push("[decorated]eq=brightness='0.12*exp(-t*14)':eval=frame[lightentry]");
  input='lightentry';
 }
 if(titleFile){
  f.push('['+input+']drawtext=expansion=none:textfile=\''+ffFilterPath(titleFile)+'\':fontcolor=white:fontsize='+(appearance?.titleSize||(wide?54:50))+':'+ffFont()+':box=1:boxcolor=black@0.65:boxborderw=22:x=(w-text_w)/2:y='+(wide?56:160)+'[titled]');
  input='titled';
 }
 if(withLogo){
  const s=wide?68:58;
  f.push('['+(withPresenter?2:1)+':v]format=rgba,scale='+s+':-1:flags=lanczos[logo]');
  const xx='if(lt(mod(t,24),6),(W-w)*mod(t,24)/6,if(lt(mod(t,24),12),W-w,if(lt(mod(t,24),18),(W-w)*(1-(mod(t,24)-12)/6),0)))';
  const yy='if(lt(mod(t,24),6),0,if(lt(mod(t,24),12),(H-h)*(mod(t,24)-6)/6,if(lt(mod(t,24),18),H-h,(H-h)*(1-(mod(t,24)-18)/6))))';
  f.push('['+input+'][logo]overlay=x=\''+xx+'\':y=\''+yy+'\':eval=frame:shortest=0[vout]');
 }else f.push('['+input+']null[vout]');
 return f.join(';');
}
// FFmpeg no acepta notación científica en tiempos («5.6e-15»): siempre decimal fijo y nunca negativo.
function seconds(value){const n=Number(value);return (Number.isFinite(n)&&n>0?n:0).toFixed(3)}
async function renderPiece(ctx,voice,mediaAsset,start,length,target,wide,title,signal,progress,logo,mediaStart=0,speed=1,appearance=null,theme='historic',edit={},templateFile=null,sceneKey='body',narrationSpeed=1,visual=null){
 if(!(length>0))throw Error('El fragmento no tiene duración');
 const testing=process.env.RECORDS_RENDER_TEST_MODE==='1';const W=testing?(wide?480:270):(wide?1920:1080),H=testing?(wide?270:480):(wide?1080:1920);
 const withPresenter=Boolean(mediaAsset),hasLogo=Boolean(logo&&fs.existsSync(logo));
 const titleFile=path.join(ctx,'title-'+path.basename(target)+'.txt');
 const display=sanitizeTitle(title);
 const titleSize=Math.min(testing?18:wide?54:50,Math.floor(W*.79/Math.max(15,display.length)));
 fs.writeFileSync(titleFile,display,'utf8');
 const voiceInfo=await probe(voice);
 const frameKind=appearance?.frame||'sport';
 const geometry=withPresenter&&frameKind!=='none'?cornerBalls.calculate(
  wide,sceneKey==='closing',appearance,testing,voiceInfo.width,voiceInfo.height):null;
 const args=['-hide_banner','-loglevel','error','-y','-ss',seconds(start),'-i',voice];
 if(withPresenter){
  if(mediaAsset.type==='image')args.push('-loop','1','-i',mediaAsset.file);
  else args.push('-stream_loop','-1','-ss',seconds(mediaStart),'-i',mediaAsset.file);
 }
 if(hasLogo)args.push('-loop','1','-i',logo);
 const templateIndex=templateFile?1+(withPresenter?1:0)+(hasLogo?1:0):null;
 if(templateFile)args.push('-loop','1','-i',templateFile);
 const cornerIndex=geometry?1+(withPresenter?1:0)+(hasLogo?1:0)+(templateFile?1:0):null;
 if(geometry)args.push('-loop','1','-i',await cornerBalls.create(ctx,geometry));
 if(!voiceInfo.hasAudio)args.push('-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=48000');
 const filter=fillAndContain(null,wide,withPresenter,path.basename(titleFile),hasLogo,
  {...appearance,narrationSpeed,cornerGeometry:geometry,titleSize},speed,theme,
  edit.freezeVideo===true,templateIndex,sceneKey,cornerIndex,visual);
 args.push('-filter_complex',filter);
 args.push('-map','[vout]');
 if(voiceInfo.hasAudio)args.push('-map','0:a:0','-af','aresample=async=1:first_pts=0,atempo='+Math.max(.5,Math.min(2,narrationSpeed)).toFixed(3)+editing.voiceFilter(edit.voice,edit.voiceFallback)+(edit.muteAudio?',volume=0':''));
 else args.push('-map',String(1+(withPresenter?1:0)+(hasLogo?1:0)+(templateFile?1:0)+(geometry?1:0))+':a:0');
 args.push('-t',seconds(length/Math.max(.5,Math.min(2,narrationSpeed))),'-r','30','-s',W+'x'+H,'-c:v','libx264','-preset','veryfast','-crf','21',
  '-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-b:a','160k','-movflags','+faststart',target);
 await command(toolPath('ffmpeg'),args,signal,null,ctx);
 if(progress)progress();
}
function timeline(scene,duration,mediaEntries){
 const fixed = mediaEntries.filter(item => Number.isFinite(item.at) && item.seconds > 0);
 if (fixed.length) {
  const base = timeline(scene,duration,mediaEntries.filter(item => !fixed.includes(item)));
  return base.flatMap(entry => {
   const points = new Set([entry.start, entry.end]);
   for (const item of fixed) {
    for (const edge of [item.at,item.at+item.seconds]) {
     if (edge > entry.start && edge < entry.end) points.add(edge);
    }
   }
   const edges = [...points].sort((a,b)=>a-b);
   return edges.slice(0,-1).map((start,index)=>{
    const end = edges[index+1];
    const overlay = fixed.findLast(item => item.at <= start && start < item.at+item.seconds);
    if (overlay) {
     const speed=overlay.fitDuration ? (overlay.sourceEnd-overlay.sourceStart)/overlay.seconds : 1;
     return {start,end,medium:overlay,mediaStart:(overlay.sourceStart||0)+(start-overlay.at)*speed,speed};
    }
    return {...entry,start,end,mediaStart:entry.mediaStart+(start-entry.start)*entry.speed};
   });
  });
 }
 const ranges=retainedRanges(scene,duration);
 const total=ranges.reduce((n,r)=>n+r.end-r.start,0);
 if(!mediaEntries.length)return ranges.map(r=>({...r,medium:null,mediaStart:0,speed:1}));
 const slot=total/mediaEntries.length,output=[];let accumulated=0;
 for(const r of ranges){let start=r.start;while(start<r.end-.05){
  const index=Math.min(mediaEntries.length-1,Math.floor((accumulated+.0001)/slot));
  const remainingSlot=(index+1)*slot-accumulated;
  const item=mediaEntries[index],speed=item.speed||1;
  const cut=Math.min(r.end-start,remainingSlot,item.type==='video'?4:100000);
  if(cut<=.04)break;
  const effectiveSpeed=item.type==='video'?speed:1;
  const sourceDuration=Math.max(.01,(Number(item.sourceEnd)||0)-(Number(item.sourceStart)||0));
  const clipStart=item.type==='video'?(Number(item.sourceStart)||0)+(((accumulated-index*slot)*effectiveSpeed + (item.microcuts===false?0:Math.floor(accumulated/4)*.12))%sourceDuration):0;
  output.push({start,end:start+cut,medium:item,mediaStart:clipStart,speed:effectiveSpeed});
  start+=cut;accumulated+=cut;
 }}
 return output;
}
async function compileScene(root,p,key,wide,tmp,signal,progress,logo,photos=[]){
 const scene=editing.effectiveScene(p,key);if(!scene||!scene.video)throw Error('Falta video de '+key+' en '+p.title);
 const take=store.resolveAsset(root,p.id,scene.video),voiceInfo=await probe(take);
 // Voz limpiada con IA una sola vez por toma (se reutiliza en cada fragmento y en exportaciones siguientes).
 const cleaned=await require('./voice-audio.cjs').cleanVoice(root,take,scene.voice,signal);
 const voice=cleaned.file;
 const length=selectedDuration(scene,voiceInfo.duration);
 if(length<.5)throw Error('La escena '+key+' quedó vacía');
 const autoMicrocuts=store.getSettings(root).autoMicrocuts!==false;
 const media=await Promise.all(chooseMedia(scene).map(async m=>{
  const asset=p.assets.find(a=>a.id===m.assetId);
  if(!asset)throw Error('Recurso ausente');
  const file=store.resolveAsset(root,p.id,asset.id);
  const duration=asset.type==='video'?(await probe(file)).duration:0;
  return {at:m.at,seconds:m.seconds,fitDuration:m.fitDuration,assetId:asset.id,file,type:asset.type,sourceStart:Math.max(0,Number(m.start)||0),sourceEnd:Math.min(duration||voiceInfo.duration,Number(m.end)>0?Number(m.end):duration||voiceInfo.duration),speed:Math.max(.5,Math.min(2,Number(m.speed)||1)),microcuts:autoMicrocuts&&m.microcuts!==false}
 }));
 const timelineEntries=timeline(scene,voiceInfo.duration,media.concat(photos));
 const plan=visualDirector.sequence({projectId:p.id,sceneKey:key,duration:voiceInfo.duration,
  segments:timelineEntries.map(x=>({assetId:x.medium?.assetId||null,type:x.medium?.type||null,start:x.start,end:x.end})),
  settings:p.effects,format:wide?'wide':'short'});
 const entries=splitByEdits(timelineEntries,scene.cuts||[]);
 const format=wide?'wide':'short';
 const templateId=Object.prototype.hasOwnProperty.call(scene.backgrounds||{},format)?scene.backgrounds[format]:p.backgrounds?.[format];
 const templateFile=templateId?(typeof templateId==='string'
  ?templates.resolve(root,templateId,wide?'wide':'short')
  :templateId.scope==='project'?store.resolveAsset(root,p.id,templateId.assetId):null):null;
 const appearance=scene.formats?.[wide?'wide':'short']||scene;
 const segments=[];
 for(let i=0;i<entries.length;i++){
  if(signal.aborted)throw Error('Cancelado');
  const m=entries[i],output=path.join(tmp,'part-'+String(fs.readdirSync(tmp).length).padStart(5,'0')+'.mp4');
  const resource=visualDirector.at(plan,m.start,m.medium?.assetId)||null;
  let photoSize=null;
  if(resource?.motion&&m.medium?.type==='image'){
   const dimensions=await probe(m.medium.file),testing=process.env.RECORDS_RENDER_TEST_MODE==='1';
   photoSize=photoDimensions(dimensions.width,dimensions.height,
    testing?(wide?345:232):(wide?1380:930),testing?(wide?206:290):(wide?825:1160));
  }
  const visual={background:plan.background,resource,photoSize,
   piece:{start:m.start,total:voiceInfo.duration,rate:scene.playbackSpeed||1}};
  await renderPiece(tmp,voice,m.medium,m.start,m.end-m.start,output,wide,scene.title||p.title,
   signal,progress,logo,m.mediaStart,m.speed,appearance,p.style,{...m,voice:scene.voice,voiceFallback:cleaned.fallback},templateFile,key,
   scene.playbackSpeed||1,visual);
  segments.push(output);
 }
 const rate=Number(scene.playbackSpeed)||1;
 if(key!=='closing'||scene.closingStamp?.assetId!==scene.video)delete scene.closingStamp;
 const hasOverlays=scene.closingStamp||scene.captions?.length||['texts','graphics','memes'].some(name=>scene.editing?.[name]?.length);
 if(!hasOverlays)return {segments,duration:length/rate};
 const directory=fs.mkdtempSync(path.join(tmp,'scene-overlay-'));
 const composite=await editing.overlayScene(root,directory,p,scene,segments,entries,rate,signal);
 return {segments:composite.segments,duration:length/rate+composite.added,resourceUsage:editing.plannedMemes(scene,entries,rate).filter(m=>m.clipId).map(m=>({clipId:m.clipId,sectionId:key,start:m.at,layout:m.layout}))};
}
async function concat(tmp,segments,destination,signal){
 if(!segments.length)throw Error('No existen segmentos para exportar');
 const manifest=path.join(tmp,'lista.txt');
 // FFmpeg concat demuxer uses single-quoted names; temporary names contain no quotes.
 fs.writeFileSync(manifest,segments.map(s=>"file '"+s.replace(/\\/g,'/').replace(/'/g,"'\\''")+"'").join('\n'));
 await command(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',manifest,'-c','copy','-movflags','+faststart',destination],signal);
}
function temporary(root){const dir=path.join(root,'Temporales');fs.mkdirSync(dir,{recursive:true});return fs.mkdtempSync(path.join(dir,'render-'))}
async function exportShort(root,id,signal,send){
 const p=store.getProject(root,id),tmp=temporary(root),settings=store.getSettings(root);const pieces=[],resourceUsage=[];
 const cleanLogo=await logoTools.normalize(root,settings.logo);
 try{
  let count=0;const progress=()=>send({type:'segment',done:++count,stage:'Short'});
  for(const key of ['hook','body','closing']){send({type:'status',message:'Procesando '+key});const r=await compileScene(root,p,key,false,tmp,signal,progress,cleanLogo);pieces.push(...r.segments);resourceUsage.push(...(r.resourceUsage||[]))}
  const output=path.join(root,'Exportaciones','Shorts',p.id+'-'+Date.now()+'.mp4');
  await concat(tmp,pieces,output,signal);
  const original=store.getProject(root,id);original.status='exported';original.exports.push({at:new Date().toISOString(),mode:'short',file:output,resourceUsage});original.updatedAt=new Date().toISOString();store.atomic(store.projectFile(root,id),original);
  try{require('./channel-library.cjs').recordExport(root,original,{quality:'final',file:output},resourceUsage);}catch{}
  send({type:'complete',file:output});return {file:output};
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
async function renderTransition(tmp,title,signal){
 const output=path.join(tmp,'transition-'+Date.now()+'.mp4'),textfile=path.join(tmp,'tr-'+Date.now()+'.txt');
 fs.writeFileSync(textfile,sanitizeTitle(title),'utf8');
 const testing=process.env.RECORDS_RENDER_TEST_MODE==='1',width=testing?480:1920,height=testing?270:1080;
 const size=Math.min(testing?22:70,Math.floor(width*.83/Math.max(12,sanitizeTitle(title).length)));
 const f="drawtext=expansion=none:textfile='"+path.basename(textfile)+"':fontcolor=white:fontsize="+size+":"+ffFont()+":x=(w-text_w)/2:y=(h-text_h)/2";
 await command(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=0x122c1c:s='+width+'x'+height+':r=30:d=1',
  '-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=48000','-vf',f,'-t','1','-r','30','-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',output],signal,null,tmp);
 return output;
}
async function exportWeekly(root,id,signal,send){
 const week=store.getWeek(root,id),tmp=temporary(root),settings=store.getSettings(root),pieces=[];
 const cleanLogo=await logoTools.normalize(root,settings.logo);
 try{
  if(!week.projectIds.length)throw Error('No existen récords para recopilar');
  if(!week.intro||!week.closing)throw Error('Graba o importa la introducción y el cierre del video largo');
  let sum=0;
  const sequence=[week.intro,...week.projectIds.map(pid=>({projectId:pid,scene:'body'})),week.closing];
  for(const e of sequence){
   const p=store.getProject(root,e.projectId),scene=p.scenes[e.scene],info=await probe(store.resolveAsset(root,p.id,scene.video));
   sum+=selectedDuration(scene,info.duration);
  }
  sum+=Math.max(0,week.projectIds.length-1);
  if(sum<480)throw Error('La recopilación tiene '+Math.round(sum/60)+' minutos. Agrega contenido para alcanzar 8 minutos antes de exportar.');
  const progress=()=>send({type:'segment',stage:'Video largo',done:pieces.length});
  for(let i=0;i<sequence.length;i++){
   if(signal.aborted)throw Error('Cancelado');
   const e=sequence[i],p=store.getProject(root,e.projectId);
   if(i>1&&i<sequence.length-1)pieces.push(await renderTransition(tmp,p.title,signal));
   send({type:'status',message:'Adaptando a 16:9: '+p.title});
   const r=await compileScene(root,p,e.scene,true,tmp,signal,progress,cleanLogo);
   pieces.push(...r.segments);
  }
  const output=path.join(root,'Exportaciones','Videos-Largos',week.id+'-'+Date.now()+'.mp4');
  await concat(tmp,pieces,output,signal);
  const w=store.getWeek(root,id);w.exportedAt=new Date().toISOString();w.outputs.push(output);store.atomic(store.weekFile(root,id),w);
  for(const pid of week.projectIds){const p=store.getProject(root,pid);if(!p.usedBy.includes(id))p.usedBy.push(id);store.atomic(store.projectFile(root,pid),p)}
  send({type:'complete',file:output});return {file:output,duration:sum};
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}

async function normalizeFinal(input,output,signal){
 // Dos pasadas a −14 LUFS (volumen de las redes): se mide y luego se aplica una ganancia lineal.
 const master=require('./master-audio.cjs');
 let gain=null;
 try{
  gain=await master.targetGain(async end=>master.readMeasure((await command(toolPath('ffmpeg'),['-hide_banner','-nostats','-i',input,
   '-map','0:a:0','-af','aformat=sample_rates=48000:channel_layouts=stereo,'+end,'-f','null',process.platform==='win32'?'NUL':'-'],signal)).stderr));
 }catch(error){if(signal?.aborted)throw error}
 await command(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-i',input,
  '-map','0:v:0','-map','0:a:0','-c:v','copy','-af','aformat=sample_rates=48000:channel_layouts=stereo,'+master.loudness(gain),
  '-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',output],signal);
 return output;
}
async function joinWithTransition(root,a,b,effect,duration,signal,keepSpeech=false){
 const tmp=temporary(root),dest=path.join(tmp,'joined.mp4');
 try{
  if(!effect||effect==='cut'){
   await concat(tmp,[a,b],dest,signal);return {file:dest,temp:tmp,duration:0};
  }
  const da=(await probe(a)).duration,db=(await probe(b)).duration;
  const overlap=Math.min(duration,da/4,db/4);
  if(overlap<.08){await concat(tmp,[a,b],dest,signal);return {file:dest,temp:tmp,duration:0}}
  const tail=keepSpeech?',tpad=stop_mode=clone:stop_duration='+overlap.toFixed(3):'';
  const filter='[0:v]settb=AVTB,fps=30,format=yuv420p'+tail+'[v0];[1:v]settb=AVTB,fps=30,format=yuv420p[v1];'+
  '[v0][v1]xfade=transition='+effect+':duration='+overlap.toFixed(3)+':offset='+(keepSpeech?da:da-overlap).toFixed(3)+'[v];'+
  (keepSpeech?'[0:a][1:a]concat=n=2:v=0:a=1[a]':'[0:a][1:a]acrossfade=d='+overlap.toFixed(3)+'[a]');
  await command(toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-i',a,'-i',b,'-filter_complex',filter,
   '-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-crf','22','-pix_fmt','yuv420p',
   '-c:a','aac','-ar','48000','-b:a','160k','-movflags','+faststart',dest],signal);
  return {file:dest,temp:tmp,duration:keepSpeech?0:overlap};
 }catch(e){fs.rmSync(tmp,{recursive:true,force:true});throw e}
}

module.exports={levels,seconds,command,probe,detectSilences,waveform,retainedRanges,selectedDuration,timeline,splitByEdits,fillAndContain,preparePreview,resolvePreview,getPreviewTimeline,compileScene,concat,renderTransition,temporary,normalizeFinal,joinWithTransition,exportShort,exportWeekly,toolPath};
