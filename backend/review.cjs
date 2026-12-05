'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const store=require('./store.cjs'),media=require('./media.cjs'),logos=require('./logo.cjs'),templates=require('./templates.cjs');
const KINDS=['short','week'],UUID=/^[a-f0-9-]{36}$/i,KEYS=['hook','body','closing'];
const NAMES={hook:'Gancho',body:'Desarrollo',closing:'Cierre'};
const photos=require('./section-photos.cjs');
const VERSION='montage-v4';
const editing=require('./editing.cjs'),delivery=require('./delivery.cjs'),production=require('./production.cjs');
const masterAudio=require('./master-audio.cjs');
const visualDirector=require('../renderer/visual-director.js');
function validate(kind,id){if(!KINDS.includes(kind)||!UUID.test(String(id)))throw Error('Revisión inválida')}
function sequenceFor(root,kind,id){
 validate(kind,id);
 if(kind==='short')return KEYS.map(scene=>({projectId:id,scene,title:NAMES[scene]}));
 const week=store.getWeek(root,id);
 if(!week.projectIds?.length||!week.intro||!week.closing)throw Error('La compilación no tiene escenas suficientes');
 const entries=[{...week.intro,title:'Introducción'},
  ...week.projectIds.map(pid=>({projectId:pid,scene:'body',title:store.getProject(root,pid).title})),
  {...week.closing,title:'Cierre'}];
 const result=[];
 for(let i=0;i<entries.length;i++){
  if(i>1&&i<entries.length-1&&week.transition!=='cut')result.push({transition:true,title:entries[i].title});
  result.push(entries[i]);
 }
 return result;
}
function stamp(file){const st=fs.statSync(file);return [file,st.size,st.mtimeMs]}
function backgroundPath(root,p,scene,format){
 const choice=Object.prototype.hasOwnProperty.call(scene.backgrounds||{},format)?scene.backgrounds[format]:p.backgrounds?.[format];
 if(!choice)return null;
 if(typeof choice==='string')return templates.resolve(root,choice,format);
 if(choice.scope==='project')return store.resolveAsset(root,p.id,choice.assetId);
 throw Error('Fondo inválido');
}
async function inspect(root,kind,id){
 const sequence=sequenceFor(root,kind,id),projects=new Map(),settings=store.getSettings(root);
 const gallery=photos.read(root,kind,id);
 const chapters=[],missing=[],files=[];let elapsed=0,approved=true;
 const first=kind==='short'?store.getProject(root,id):null;
 const transitions=first?.transitions||{hookBody:'fade',bodyClosing:'fade',duration:.3};
 const master=kind==='short'?{speed:1,musicLevel:18,...first.master}:{speed:store.exportSpeed(store.getWeek(root,id).exportSpeed),musicLevel:0,musicAssetId:null};
 masterAudio.settings(master);
 for(const entry of sequence){
  if(entry.transition){chapters.push({transition:true,label:'Transición',start:elapsed,duration:1/master.speed});elapsed+=1/master.speed;continue}
  let p=projects.get(entry.projectId);
  if(!p){p=store.getProject(root,entry.projectId);projects.set(entry.projectId,p)}
  const scene=editing.effectiveScene(p,entry.scene);
  if(!scene)throw Error('Escena inexistente');
  approved=approved&&scene.approved===true;
  if(!scene.video){
   chapters.push({label:entry.title,scene:entry.scene,projectId:p.id,start:elapsed,duration:0,ranges:[],playbackSpeed:1});
   missing.push(entry.title+': falta narración');continue;
  }
  const voice=store.resolveAsset(root,p.id,scene.video),info=await media.probe(voice);
  const rate=Math.max(.5,Math.min(2,Number(scene.playbackSpeed)||1))*master.speed;
  const ranges=media.retainedRanges(scene,info.duration).map(r=>({...r,duration:(r.end-r.start)/rate}));
  const duration=ranges.reduce((sum,r)=>sum+r.duration,0)+editing.plannedMemes(scene,ranges,rate).filter(m=>!m.clipId).reduce((sum,meme)=>sum+meme.duration/rate*(Number(scene.playbackSpeed)||1),0);
  if(duration*master.speed<.5)missing.push(entry.title+': duración insuficiente');
  const chapter={label:entry.title,scene:entry.scene,projectId:p.id,assetId:scene.video,
   start:elapsed,duration,playbackSpeed:rate,ranges,transition:false,
   muted:(scene.cuts||[]).filter(r=>r.mode==='audio'),
   baseMedia:(scene.media||[]).some(m=>!Number.isFinite(m.at)||!(m.seconds>0)),
   reserved:(scene.media||[]).filter(m=>Number.isFinite(m.at)&&m.seconds>0).map(m=>({start:m.at,end:m.at+Number(m.seconds)}))};
  const description=photos.describe(chapter,p);
  chapter.photoKey=description.key;
  chapter.voiceLength=description.length;
  chapter.transcribed=!!description.words.length;
  chapter.photos=photos.blocks(gallery,description);
  for(const block of chapter.photos)files.push(stamp(photos.file(root,kind,id,block.assetId)));
  const visualSegments=await media.getPreviewTimeline(root,p.id,entry.scene,chapter.photos);
  if(chapter.photos.length)chapter.photoTimeline=visualSegments;
  chapter.motion=visualDirector.sequence({projectId:p.id,sceneKey:entry.scene,
   segments:visualSegments,duration:info.duration,settings:p.effects,format:kind==='short'?'short':'wide'});
  chapters.push(chapter);
  elapsed+=duration;
 }
 if(kind==='short'&&master.musicAssetId){
  const asset=first.assets.find(a=>a.id===master.musicAssetId);
  if(!asset||asset.type!=='audio')throw Error('La pista musical no está disponible');
 }
 const autoEffects=kind==='short'&&first?.effects?.enabled!==false&&first?.effects?.sceneTransitionsAuto!==false?
  visualDirector.transitions({projectId:id,revision:first?.effects?.revision||0,settings:first?.effects,
   chapters:chapters.filter(c=>!c.transition)}):transitions;
 const format=kind==='short'?'short':'wide';
 for(const p of projects.values()){
  for(const a of p.assets||[])files.push(stamp(store.resolveAsset(root,p.id,a.id)));
  for(const s of Object.values(p.scenes)){const file=backgroundPath(root,p,s,format);if(file)files.push(stamp(file))}
 }
 if(settings.logo&&fs.existsSync(settings.logo))files.push(stamp(settings.logo));
 const models=[...projects.values()].map(p=>({title:p.title,style:p.style,backgrounds:p.backgrounds,transitions:p.transitions,effects:p.effects,master:p.master,editingPlan:p.editingPlan,channelMemes:p.channelMemes,transcripts:p.transcripts,
  scenes:Object.fromEntries(Object.entries(p.scenes).map(([k,s])=>[k,{...s,approved:undefined,cutHistory:undefined}]))}));
 const hash=crypto.createHash('sha256').update(JSON.stringify({v:VERSION,kind,id,master,chapters,models,files,
  week:kind==='week'?weekPlan(root,id):null,autoMicrocuts:settings.autoMicrocuts,logo:settings.logo}))
  .digest('hex').slice(0,32);
 return {kind,id,hash,gallery,ready:true,live:true,complete:missing.length===0,approved:kind==='short'?approved:true,
  canExport:missing.length===0&&(kind!=='short'||approved)&&(kind!=='week'||elapsed>=480),
  chapters,duration:elapsed,missing,transition:autoEffects,master,autoEffects:first?.effects?.enabled!==false};
}
function weekPlan(root,id){
 const week=store.getWeek(root,id);
 return {id:week.id,title:week.title,projectIds:week.projectIds,intro:week.intro,closing:week.closing,transition:week.transition};
}
function renderedPreview(root,kind,id,hash){
 validate(kind,id);
 if(!/^[a-f0-9]{32}$/.test(hash))throw Error('Vista previa inválida');
 return path.join(root,'Temporales','Revision',kind+'-'+id+'-'+hash+'.mp4');
}
async function exportApproved(root,kind,id,expectedHash,signal=new AbortController().signal,send=()=>{},options={}){
 const preview=options.preview===true;
 const snapshot=await inspect(root,kind,id);
 if(snapshot.hash!==expectedHash)throw Error('El proyecto cambió. Revisa el video actualizado.');
 if(preview?!snapshot.complete:!snapshot.canExport)throw Error('Completa y aprueba las escenas antes de exportar');
 const previewFile=renderedPreview(root,kind,id,snapshot.hash);
 if(preview&&fs.existsSync(previewFile)&&fs.existsSync(previewFile+'.json'))return {hash:snapshot.hash,file:previewFile,joins:JSON.parse(fs.readFileSync(previewFile+'.json','utf8'))};
 const sequence=sequenceFor(root,kind,id),tmp=media.temporary(root),settings=store.getSettings(root),
  logo=await logos.normalize(root,settings.logo),temporaryPairs=[];
 try{
  const sceneFiles=[],actualChapters=[],resourceUsage=[];let elapsed=0;
  for(const [index,entry] of sequence.entries()){
   if(signal?.aborted)throw Error('Cancelado');
   if(entry.transition){
    const transition=await media.renderTransition(tmp,entry.title,signal);
    sceneFiles.push(transition);elapsed+=(await media.probe(transition)).duration;continue;
   }
   const p=store.getProject(root,entry.projectId);
   send({type:'status',message:'Componiendo '+entry.title,percent:Math.round(80*index/sequence.length)});
   const parts=await media.compileScene(root,p,entry.scene,kind==='week',tmp,signal,
    ()=>send({type:'segment',stage:entry.title}),logo,snapshot.chapters[index].photos.map(b=>({...b,file:photos.file(root,kind,id,b.assetId)})));
   resourceUsage.push(...(parts.resourceUsage||[]));
   const joined=path.join(tmp,'escena-'+sceneFiles.length+'.mp4');
   await media.concat(tmp,parts.segments,joined,signal);
   sceneFiles.push(joined);
   const duration=(await media.probe(joined)).duration;
   actualChapters.push({label:entry.title,start:elapsed,duration});
   elapsed+=duration;
  }
  let combined;const joins=[];
  if(kind==='short'){
   combined=sceneFiles[0];
   const keepSpeech=store.getProject(root,id).effects?.sceneTransitionsAuto!==false;
   const effects=[snapshot.transition?.hookBody||'fade',snapshot.transition?.bodyClosing||'fade'];
   for(let i=1;i<sceneFiles.length;i++){
    send({type:'status',message:'Transición '+i+' de '+(sceneFiles.length-1)});
    const joined=await media.joinWithTransition(root,combined,sceneFiles[i],effects[i-1],
     Number(snapshot.transition?.duration)||.3,signal,keepSpeech);
    const offset=actualChapters[i].start-joined.duration;
    for(let j=i;j<actualChapters.length;j++)actualChapters[j].start-=joined.duration;
    joins.push(offset/(snapshot.master.speed||1));
    combined=joined.file;temporaryPairs.push(joined.temp);
   }
  }else{
   combined=path.join(tmp,'ensamblado.mp4');await media.concat(tmp,sceneFiles,combined,signal);
  }
  send({type:'status',message:'Aplicando velocidad global, mezcla musical y normalización',percent:84});
  const normalized=path.join(tmp,'final-normalizado.mp4');
  const source=kind==='short'?store.getProject(root,id):null;
  const musicFile=source?.master?.musicAssetId?store.resolveAsset(root,id,source.master.musicAssetId):null;
  const finalMaster={...snapshot.master};
  if(kind==='short'&&finalMaster.targetSeconds===60){
   const assembled=await media.probe(combined);
   finalMaster.speed=Math.min(2,Math.max(.5,assembled.duration/60));
   for(let i=0;i<joins.length;i++)joins[i]*=snapshot.master.speed/finalMaster.speed;
  }
  await masterAudio.render(combined,normalized,finalMaster,musicFile,signal);
  if(signal?.aborted)throw Error('Cancelado');
  const current=await inspect(root,kind,id);
  if(current.hash!==snapshot.hash)throw Error('El proyecto cambió durante la exportación');
  if(preview){
   fs.mkdirSync(path.dirname(previewFile),{recursive:true});
   fs.renameSync(normalized,previewFile);
   send({type:'complete',percent:100});
   store.atomic(previewFile+'.json',joins);
   return {file:previewFile,hash:snapshot.hash,joins};
  }
  send({type:'status',message:'Verificando imagen, sonido y reproducción',percent:93});
  const quality=await delivery.qualityCheck(normalized,kind,signal);
  if(signal.aborted)throw Error('Cancelado');
  const destDir=path.join(root,'Exportaciones',kind==='short'?'Shorts':'Videos-Largos');
  fs.mkdirSync(destDir,{recursive:true});
  const output=path.join(destDir,id+'-'+String(Number(finalMaster.speed.toFixed(4))).replace('.','_')+'x-'+Date.now()+'.mp4');
  fs.renameSync(normalized,output);
  if(kind==='short'){
   const p=store.getProject(root,id);p.status='exported';p.exports=p.exports||[];
   p.exports.push({at:new Date().toISOString(),mode:'short',file:output,reviewHash:snapshot.hash,duration:quality.duration,resourceUsage});
   store.atomic(store.projectFile(root,id),p);
   try{require('./channel-library.cjs').recordExport(root,p,{quality:'final',file:output},resourceUsage);}catch{}
  }else{
   const week=store.getWeek(root,id);week.outputs=week.outputs||[];
   week.outputs.push(output);week.exportedAt=new Date().toISOString();
   fs.writeFileSync(output.replace(/\.mp4$/,'.capitulos.txt'),production.chapterText(actualChapters.map(c=>({...c,start:c.start/finalMaster.speed,duration:c.duration/finalMaster.speed}))),'utf8');
   store.atomic(store.weekFile(root,id),week);
   for(const pid of week.projectIds){
    const p=store.getProject(root,pid);p.usedBy=p.usedBy||[];
    if(!p.usedBy.includes(id))p.usedBy.push(id);
    store.atomic(store.projectFile(root,pid),p);
   }
  }
  const target={kind,id,file:path.basename(output)};
  delivery.updateEntry(root,target,{quality});
  send({type:'complete',percent:100,file:output});
  return {file:output,target,hash:snapshot.hash,duration:quality.duration,quality};
 }finally{
  fs.rmSync(tmp,{recursive:true,force:true});
  for(const dir of temporaryPairs)fs.rmSync(dir,{recursive:true,force:true});
 }
}
module.exports={inspect,exportApproved,sequenceFor,renderedPreview};
