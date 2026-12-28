'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const catalog=require('./catalog.cjs');
const TYPES={'.mp4':'video','.mov':'video','.mkv':'video','.webm':'video','.avi':'video','.jpg':'image','.jpeg':'image','.png':'image','.webp':'image','.gif':'image','.wav':'audio','.mp3':'audio','.m4a':'audio','.aac':'audio','.flac':'audio','.ogg':'audio'};
const safeId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{5,90}$/.test(s);
function exportSpeed(value){
 const speed=Number(value??1);
 if(!Number.isFinite(speed)||speed<.5||speed>2)throw Error('Velocidad global inválida: elige entre 0,5× y 2×');
 return speed;
}
const uid=()=>crypto.randomUUID();
const makeScenes=()=>({
 hook:{video:null,start:0,end:0,silences:[],title:'',number:'',name:'',layout:'auto',position:'left',scale:65,media:[]},
 body:{video:null,start:0,end:0,silences:[],title:'',number:'',name:'',layout:'auto',position:'left',scale:65,media:[]},
 closing:{video:null,start:0,end:0,silences:[],title:'',number:'',name:'',layout:'auto',position:'center',scale:80,media:[]}
});
function ensureRoot(root){for(const dir of ['Proyectos','Compilaciones','Exportaciones/Shorts','Exportaciones/Videos-Largos','Recursos','Recursos/Plantillas','Recursos/Medios','Respaldos','Configuracion','Temporales'])fs.mkdirSync(path.join(root,dir),{recursive:true});const logo=path.join(root,'Recursos','logo-11-records.png'),source=path.join(__dirname,'..','assets','logo-11-records.png');if(fs.existsSync(source)&&(!fs.existsSync(logo)||fs.statSync(logo).size<5000))fs.copyFileSync(source,logo);const settings=getSettings(root);if(!settings.logo&&fs.existsSync(logo))saveSettings(root,{logo})}
function readJSON(file){return JSON.parse(fs.readFileSync(file,'utf8'))}
function atomic(file,obj){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(obj,null,2),'utf8');fs.renameSync(tmp,file)}
function projectFile(root,id){if(!safeId(id))throw Error('Identificador de proyecto inválido');return path.join(root,'Proyectos',id,'proyecto.json')}
function weekFile(root,id){if(!safeId(id))throw Error('Identificador de compilación inválido');return path.join(root,'Compilaciones',id,'compilacion.json')}
function getProject(root,id){
 const p=readJSON(projectFile(root,id));
 if(p.id!==id)throw Error('Inconsistencia de proyecto');
 for(const scene of Object.values(p.scenes||{})) scene.media ??= [];
 return p;
}
function createProject(root,x){const id=uid(),now=new Date().toISOString();const scenes=makeScenes();for(const [key,scene] of Object.entries(scenes)){scene.formats={short:{layout:'auto',position:key==='closing'?'center':'left',scale:key==='closing'?95:65},wide:{layout:'auto',position:key==='closing'?'center':'right',scale:key==='closing'?95:65}};scene.backgrounds={}};const p={schema:1,id,title:String(x.title||'Nuevo récord').slice(0,120),createdAt:now,updatedAt:now,status:'editing',assets:[],style:getSettings(root).defaultStyle||'historic',backgrounds:{short:getSettings(root).templateDefaults?.short||null,wide:getSettings(root).templateDefaults?.wide||null},scenes,transitions:{hookBody:'cut',bodyClosing:'fade',duration:.15},effects:{enabled:true,sceneTransitionsAuto:true,revision:0},master:{speed:1,musicAssetId:null,musicLevel:18},exports:[],usedBy:[],
  tags:catalog.normalizeTags(x.tags),script:catalog.normalizeScript(x.script),notes:catalog.normalizeNotes(x.notes),
  plannedDate:catalog.normalizeDate(x.plannedDate),withClaude:x.withClaude===true,ideaId:x.ideaId||null};
 p.stage=catalog.STAGES.includes(x.stage)?x.stage:(catalog.hasScript(p)?'guion':'idea');
 atomic(projectFile(root,id),p);return p}
function assertAssetRefs(p){const ids=new Set((p.assets||[]).map(a=>a.id));for(const scene of Object.values(p.scenes||{})){if(scene.video&&!ids.has(scene.video))throw Error('Video no encontrado en la biblioteca');for(const m of scene.media||[])if(!ids.has(m.assetId))throw Error('Recurso no encontrado en el proyecto')}}
function saveProject(root,x){const original=getProject(root,x.id);
 const editable=['title','style','scenes','status','backgrounds','transitions','master','effects','tags','script','stage','notes','plannedDate','withClaude','editingPlan','transcripts'];const next={...original};
 for(const key of editable)if(x[key]!==undefined)next[key]=x[key];
 if(typeof next.title!=='string'||!next.title.trim())throw Error('El récord necesita un título');
 next.title=next.title.trim().slice(0,120);
 next.tags=catalog.normalizeTags(next.tags);next.script=catalog.normalizeScript(next.script);next.notes=catalog.normalizeNotes(next.notes);
 next.plannedDate=catalog.normalizeDate(next.plannedDate);next.withClaude=next.withClaude===true;
 if(x.editingPlan!==undefined)next.editingPlan=require('./editing.cjs').normalizePlan(next.editingPlan,next);
 if(x.transcripts!==undefined){
  const editing=require('./editing.cjs');
  if(!next.transcripts||typeof next.transcripts!=='object'||Array.isArray(next.transcripts))throw Error('Transcripción inválida');
  next.transcripts=Object.fromEntries(Object.entries(next.transcripts).map(([key,value])=>{
   if(!['hook','body','closing'].includes(key)||!next.assets.some(a=>a.id===value?.assetId&&a.type==='video'))throw Error('Transcripción sin toma');
   return [key,{assetId:value.assetId,words:editing.normalizeWords(value.words)}];
  }));
 }
 if(next.stage!==undefined)next.stage=catalog.normalizeStage(next.stage);
 if(!['historic','numbers','legends'].includes(next.style))throw Error('Plantilla inválida');
 if(next.effects!==undefined){
  const e=next.effects;
  if(!e||typeof e!=='object'||Array.isArray(e)||typeof e.enabled!=='boolean'||(e.sceneTransitionsAuto!==undefined&&typeof e.sceneTransitionsAuto!=='boolean')||
     !Number.isInteger(e.revision)||e.revision<0||e.revision>1000000)
    throw Error('Configuración de animación automática inválida');
 }
 if(next.master!==undefined){
  const m=next.master;
  if(!m||typeof m!=='object'||Array.isArray(m))throw Error('Ajustes del montaje inválidos');
  m.speed=exportSpeed(m.speed);
  if(!Number.isFinite(Number(m.musicLevel??18))||Number(m.musicLevel)<0||Number(m.musicLevel)>40)
   throw Error('Volumen musical fuera de rango');
  if(m.musicAssetId){
   const track=(next.assets||[]).find(a=>a.id===m.musicAssetId);
   if(!track||track.type!=='audio')throw Error('La pista musical debe ser un archivo de audio del proyecto');
  }
 }
 if(next.transitions){
  for(const k of ['hookBody','bodyClosing'])if(next.transitions[k]&&!['cut','fade','wipeleft','circleopen','radial','smoothleft','zoomin','hblur','diagtl'].includes(next.transitions[k]))throw Error('Transición inválida');
  if(next.transitions.duration!==undefined&&!(Number(next.transitions.duration)>=.1&&Number(next.transitions.duration)<=1))throw Error('Duración de transición inválida');
 }
 for(const scene of Object.values(next.scenes||{})){
  const speed=Number(scene.playbackSpeed??1);
  if(!Number.isFinite(speed)||speed<.5||speed>2)throw Error('Velocidad de narración inválida');
  const hist=scene.cutHistory;
  if(hist&&(!Array.isArray(hist.undo)||!Array.isArray(hist.redo)||hist.undo.length>30||hist.redo.length>30))throw Error('Historial de cortes inválido');
  for(const frame of Object.values(scene.formats||{}))
   if(frame?.frame&&!['none','gold','neon','minimal'].includes(frame.frame))throw Error('Marco de cámara inválido');
 }
 assertAssetRefs(next);
 for(const scene of Object.values(next.scenes||{})){
  if(scene.backgrounds===undefined)continue;
  if(!scene.backgrounds||typeof scene.backgrounds!=='object'||Array.isArray(scene.backgrounds))throw Error('Fondos de escena inválidos');
  for(const format of ['short','wide']){
   if(!Object.prototype.hasOwnProperty.call(scene.backgrounds,format))continue;
   const selection=scene.backgrounds[format];
   if(selection===null)continue;
   if(typeof selection==='string')require('./templates.cjs').getWithFormat(root,selection,format);
   else if(selection&&selection.scope==='project'&&typeof selection.assetId==='string'){
    const asset=next.assets.find(a=>a.id===selection.assetId);
    if(!asset||asset.type!=='image')throw Error('Imagen de fondo del proyecto no encontrada');
   }else throw Error('Referencia de fondo inválida');
  }
 }
 if(next.backgrounds!==undefined){
  if(!next.backgrounds||Array.isArray(next.backgrounds)||typeof next.backgrounds!=='object')throw Error('Fondos de proyecto inválidos');
  for(const format of ['short','wide']){
   const id=next.backgrounds[format]||null;
   if(id!==null)require('./templates.cjs').getWithFormat(root,id,format);
  }
 }
 next.updatedAt=new Date().toISOString();atomic(projectFile(root,next.id),next);return next}
function importAsset(root,id,source,displayName){
 const p=getProject(root,id),ext=path.extname(source).toLowerCase(),type=TYPES[ext];
 if(!type)throw Error('Formato de medio no admitido: '+ext);
 const stat=fs.statSync(source);if(!stat.isFile()||stat.size>2*1024*1024*1024)throw Error('Archivo inválido o superior a 2 GB');
 const assetId=uid();const filename=assetId+ext;const dest=path.join(root,'Proyectos',id,'Originales',filename);
 fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(source,dest);
 const item={id:assetId,type,name:displayName||path.basename(source),file:'Originales/'+filename,size:stat.size};
 p.assets.push(item);p.updatedAt=new Date().toISOString();atomic(projectFile(root,id),p);return {...item,url:'records://asset/'+id+'/'+assetId};
}
function saveImageBuffer(root,id,data){
 const buffer=Buffer.isBuffer(data)?data:Buffer.from(data||[]);
 const signature=Buffer.from([137,80,78,71,13,10,26,10]);
 if(buffer.length<24||buffer.length>50*1024*1024||!buffer.subarray(0,8).equals(signature))
  throw Error('El portapapeles no contiene una imagen PNG válida o es demasiado grande');
 const p=getProject(root,id),assetId=uid(),rel='Originales/'+assetId+'.png';
 const dest=path.join(root,'Proyectos',id,rel);
 fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,buffer);
 const now=new Date(),item={id:assetId,type:'image',name:'Imagen pegada '+now.toLocaleString('es-EC')+'.png',file:rel,size:buffer.length};
 p.assets.push(item);p.updatedAt=now.toISOString();atomic(projectFile(root,id),p);
 return {...item,url:'records://asset/'+id+'/'+assetId};
}
function saveRecording(root,id,name,data){if(typeof data!=='string'||data.length>280000000)throw Error('Grabación demasiado grande');
 const buffer=Buffer.from(data,'base64');if(buffer.length<100)throw Error('Grabación vacía');
 const ext='.webm',assetId=uid(),rel='Originales/'+assetId+ext;
 const file=path.join(root,'Proyectos',id,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,buffer);
 const p=getProject(root,id),item={id:assetId,type:'video',name:String(name||'Grabación')+'.webm',file:rel,size:buffer.length};p.assets.push(item);atomic(projectFile(root,id),p);
 return {...item,url:'records://asset/'+id+'/'+assetId};
}
function resolveAsset(root,projectId,assetId){
 const p=getProject(root,projectId);if(!safeId(assetId))throw Error('Identificador inválido');
 const asset=p.assets.find(a=>a.id===assetId);if(!asset)throw Error('Recurso desconocido');
 const dir=path.resolve(root,'Proyectos',projectId),file=path.resolve(dir,asset.file);
 if(!file.startsWith(dir+path.sep))throw Error('Ruta de recurso no permitida');
 if(!fs.statSync(file).isFile())throw Error('Recurso no es archivo');
 return file;
}
function importGlobalAsset(root,projectId,globalId,source,name){
 if(typeof globalId!=='string'||!safeId(globalId))throw Error('Identificador global inválido');
 const existing=getProject(root,projectId).assets.find(a=>a.sourceGlobalId===globalId);
 if(existing)return {...existing,reused:true};
 const saved=importAsset(root,projectId,source,name);
 const p=getProject(root,projectId),asset=p.assets.find(a=>a.id===saved.id);
 asset.sourceGlobalId=globalId;
 atomic(projectFile(root,projectId),p);
 return {...asset,reused:false};
}
function renameAsset(root,projectId,assetId,name){
 const p=getProject(root,projectId),a=p.assets.find(x=>x.id===assetId),value=String(name||'').trim().slice(0,120);
 if(!a||!value)throw Error('Recurso o nombre inválido');
 a.name=value;p.updatedAt=new Date().toISOString();atomic(projectFile(root,projectId),p);return a;
}
function removeAsset(root,projectId,assetId){
 const p=getProject(root,projectId),a=p.assets.find(x=>x.id===assetId);
 if(!a)throw Error('Recurso inexistente');
 for(const entry of Object.values(p.editingPlan?.scenes||{})){
  if([...(entry.memes||[]),...(entry.graphics||[])].some(item=>item.assetId===assetId))throw Error('El recurso se usa en el plan de edición');
 }
 if(p.master?.musicAssetId===assetId)throw Error('La música está asignada al montaje. Retírala antes de eliminar el archivo.');
 for(const scene of Object.values(p.scenes||{})){
  if(scene.video===assetId||(scene.media||[]).some(m=>m.assetId===assetId||m.photo?.assetId===assetId)||
    Object.values(scene.backgrounds||{}).some(b=>b?.scope==='project'&&b.assetId===assetId))
    throw Error('Este archivo está en uso. Primero retíralo de las escenas.');
 }
 const file=resolveAsset(root,projectId,assetId);
 p.assets=p.assets.filter(x=>x.id!==assetId);p.updatedAt=new Date().toISOString();
 atomic(projectFile(root,projectId),p);
 fs.rmSync(file,{force:true});
 if(a.type==='video'){
  const previews=path.join(root,'Proyectos',projectId,'Previews');
  if(fs.existsSync(previews))for(const name of fs.readdirSync(previews))
   if(name.startsWith(assetId+'-'))fs.rmSync(path.join(previews,name),{force:true});
 }
 return true;
}
function listProjects(root){return fs.readdirSync(path.join(root,'Proyectos'),{withFileTypes:true}).filter(e=>e.isDirectory()&&safeId(e.name)).flatMap(e=>{try{const p=getProject(root,e.name);return [{id:p.id,title:p.title,createdAt:p.createdAt,updatedAt:p.updatedAt,status:p.status,style:p.style,nextScene:['hook','body','closing'].find(key=>!p.scenes[key]?.video)||null,usedBy:p.usedBy||[],exports:p.exports||[],tags:catalog.tagsOf(p),stage:catalog.deriveStage(p),hasScript:catalog.hasScript(p),plannedDate:p.plannedDate||'',ideaId:p.ideaId||null,withClaude:p.withClaude===true,hook:p.script?.hook||''}]}catch(_){return []}}).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}
function deleteProject(root,id){const p=getProject(root,id);if((p.usedBy||[]).length)throw Error('Este proyecto está utilizado en una compilación y no puede borrarse');fs.rmSync(path.dirname(projectFile(root,id)),{recursive:true,force:true});return true}
function importLogo(root,source){const ext=path.extname(source).toLowerCase();if(!['.png','.jpg','.jpeg','.webp'].includes(ext))throw Error('Logo inválido');
 const dst=path.join(root,'Recursos','logo'+ext);fs.copyFileSync(source,dst);const settings=getSettings(root);settings.logo=dst;saveSettings(root,settings);return dst}
function getSettings(root){const file=path.join(root,'Configuracion','ajustes.json');return fs.existsSync(file)?readJSON(file):{logo:null,silenceThreshold:0.5,autoMicrocuts:true,defaultCamera:'',defaultMic:'',templateDefaults:{short:null,wide:null}}}
function saveSettings(root,x){const prev=getSettings(root);if(x.defaultStyle!==undefined&&!['historic','numbers','legends'].includes(x.defaultStyle))throw Error('Estilo inválido');const settings={...prev,...Object.fromEntries(Object.entries(x).filter(([k])=>['logo','silenceThreshold','autoMicrocuts','defaultCamera','defaultMic','templateDefaults','defaultStyle'].includes(k)))};atomic(path.join(root,'Configuracion','ajustes.json'),settings);return settings}
function createWeek(root,x){
 x=x||{};const id=uid(),now=new Date().toISOString();
 const kind=x.kind==='category'?'category':'weekly';
 const exported=listProjects(root).filter(p=>p.exports.length&&p.status!=='auxiliary').sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
 let eligible,filter=null,title;
 if(kind==='category'){
  // Compilación temática: todos los Shorts exportados con una etiqueta, aunque ya salieran en otro video.
  const field=x.filter?.field,value=String(x.filter?.value??'').trim();
  if(!catalog.TAG_FIELDS.includes(field)||!catalog.fold(value))throw Error('Elige una categoría para la compilación');
  eligible=exported.filter(p=>catalog.hasTag(p,field,value));
  if(!eligible.length)throw Error('Todavía no hay Shorts exportados con esa etiqueta');
  // Si la etiqueta se escribió de varias formas ("Lionel Messi", "lionel messi"), se muestra la más usada.
  const spellings=new Map();
  for(const p of eligible)for(const t of p.tags[field])if(catalog.fold(t)===catalog.fold(value))spellings.set(t,(spellings.get(t)||0)+1);
  const capitals=t=>(t.match(/\p{Lu}/gu)||[]).length;
  const shown=[...spellings.entries()].sort((a,b)=>b[1]-a[1]||capitals(b[0])-capitals(a[0])||a[0].localeCompare(b[0],'es'))[0]?.[0]||value;
  filter={field,value:shown};
  title=String(x.title||('Todos los récords de '+shown)).slice(0,120);
 }else{
  // Compilación semanal: los Shorts que todavía no salieron en otra semanal.
  // Haber salido en una compilación temática no los excluye.
  const thematic=new Set(listWeeks(root).filter(w=>w.kind==='category').map(w=>w.id));
  eligible=exported.filter(p=>!(p.usedBy||[]).some(used=>!thematic.has(used)));
  title=String(x.title||'Récords de la semana').slice(0,120);
 }
 const helper=createProject(root,{title:'Intro y cierre - '+title.slice(0,90)});helper.status='auxiliary';atomic(projectFile(root,helper.id),helper);
 const w={schema:1,id,kind,filter,title,createdAt:now,updatedAt:now,projectIds:eligible.map(p=>p.id),intro:{projectId:helper.id,scene:'hook'},closing:{projectId:helper.id,scene:'closing'},supportProjectId:helper.id,assets:[],minSeconds:480,exportedAt:null,outputs:[]};
 atomic(weekFile(root,id),w);return w}
function getWeek(root,id){return readJSON(weekFile(root,id))}
function saveWeek(root,x){const old=getWeek(root,x.id);const w={...old};if(x.exportSpeed!==undefined)w.exportSpeed=exportSpeed(x.exportSpeed);for(const k of ['title','projectIds','intro','closing','transition'])if(x[k]!==undefined)w[k]=x[k];if(w.transition!==undefined&&!['title','cut'].includes(w.transition))throw Error('Transición inválida');if(!Array.isArray(w.projectIds)||w.projectIds.some(id=>!safeId(id)))throw Error('Lista de récords inválida');if(new Set(w.projectIds).size!==w.projectIds.length)throw Error('Hay récords duplicados');w.projectIds.forEach(id=>getProject(root,id));w.updatedAt=new Date().toISOString();atomic(weekFile(root,w.id),w);return w}
function listWeeks(root){return fs.readdirSync(path.join(root,'Compilaciones'),{withFileTypes:true}).filter(e=>e.isDirectory()&&safeId(e.name)).flatMap(e=>{try{return [getWeek(root,e.name)]}catch(_){return []}}).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}
function resolveManagedPath(root,filename){const file=path.resolve(filename),base=path.resolve(root);if(!file.startsWith(base+path.sep))throw Error('Solo se pueden abrir rutas dentro de la biblioteca');return file}
module.exports={exportSpeed,ensureRoot,createProject,getProject,saveProject,listProjects,deleteProject,importAsset,importGlobalAsset,renameAsset,removeAsset,saveImageBuffer,saveRecording,resolveAsset,projectFile,weekFile,createWeek,getWeek,saveWeek,listWeeks,importLogo,getSettings,saveSettings,resolveManagedPath,atomic,readJSON,safeId};
