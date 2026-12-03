'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
function dir(root,kind,id){
 if(!['week','short'].includes(kind)||!/^[a-f0-9-]{36}$/i.test(id))throw Error('Proyecto inválido');
 return path.join(root,kind==='week'?'Compilaciones':'Proyectos',id,'ImagenesPorSeccion');
}
function file(root,kind,id,key){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Foto inválida');
 return path.join(dir(root,kind,id),key+'.jpg');
}
function read(root,kind,id){
 const db=path.join(dir(root,kind,id),'index.json');
 return fs.existsSync(db)?JSON.parse(fs.readFileSync(db,'utf8')):{items:[],context:''};
}
const section=c=>digest([c.projectId,c.scene,c.assetId].join('/')).slice(0,12);
const inside=(c,t)=>c.ranges.some(r=>r.start<=t&&t<r.end);
const offset=(c,t)=>c.ranges.reduce((n,r)=>n+Math.max(0,Math.min(t,r.end)-r.start)/c.playbackSpeed,0);
function source(c,t,end=false){
 for(const r of c.ranges){
  if(t<r.duration-1e-7||end&&t<=r.duration+1e-7)return Math.min(r.end,r.start+Math.max(0,t)*c.playbackSpeed);
  t-=r.duration;
 }
 return c.ranges.at(-1).end;
}
function describe(c,p){
 const tr=p.transcripts?.[c.scene];
 const words=tr?.assetId===c.assetId?(tr?.words||[]).filter(w=>inside(c,(w.start+w.end)/2)&&!c.muted?.some(r=>w.start<r.end&&w.end>r.start)):[];
 return {...c,key:section(c),topic:p.title,words,length:offset(c,Infinity)};
}
function prompt(chapters,context){
 return [
 'Busca de 5 a 10 fotografías reales y distintas por sección para un video de fútbol de 11 Récords. Usa solo las secciones siguientes. Verifica jugador, equipo, rival, torneo, fecha y jugada en la fuente. No inventes datos ni uses fotos de otros partidos. Prioriza alta resolución, sin marcas de agua y con permiso de reutilización. Indica autor y licencia. Si no puedes verificar una foto, omítela e informa de los faltantes.',
 'Entrega un ZIP descargable con JPG, PNG o WebP y un indice.json UTF-8 en la raíz. Conserva exactamente las carpetas indicadas. Distribuye las fotos entre distintos momentos. Copia literalmente una frase única de la narración para cada foto. Si no hay transcripción deja frase vacía. Si no puedes crear archivos, entrega el índice y enlaces de descarga.',
 'Formato del índice (lista JSON): '+JSON.stringify([{archivo:'CARPETA/01.jpg',frase:'fragmento literal',fuente:'https://…',autor:'',licencia:''}]),
 context,...chapters.map((c,i)=>[String(i+1).padStart(2,'0')+'_'+c.key,c.label+' | '+c.topic,c.words.map(w=>w.text).join(' ')||'Sin transcripción'].join('\n'))
 ].join('\n\n');
}
const tokens=s=>String(s).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
function match(c,phrase){
 const q=tokens(phrase);
 if(!q.length)return null;
 const all=c.tokens??=c.words.flatMap(w=>tokens(w.text).map(v=>[v,w.start]));
 let result=null;
 for(let i=0;i<=all.length-q.length;i++){
  if(!q.every((v,j)=>all[i+j][0]===v))continue;
  if(result!==null)return null;
  result=offset(c,all[i][1]);
 }
 return result;
}
function blocks(db,c){
 return db.items.flatMap(x=>{
  if(x.section!==section(c)||!Number.isFinite(x.at)||!inside(c,x.at))return [];
  const start=offset(c,x.at),length=offset(c,x.end)-start;
  if(!x.manual&&(c.baseMedia||c.words&&Math.abs((match(c,x.frase)??-1)-start)>.01))return [];
  if(length<.09||c.reserved?.some(r=>x.at<r.end&&x.end>r.start))return [];
  return [{assetId:x.id,type:'image',at:x.at,seconds:x.end-x.at,start,length}];
 });
}
function place(db,c,x,start,length){
 if(!Number.isFinite(start)||!Number.isFinite(length)||start<0||length<.1||start+length>c.length+.011)throw Error('Ajusta el inicio y la duración a la sección');
 const at=source(c,start),end=source(c,start+length,true);
 if(c.reserved.some(r=>at<r.end&&end>r.start)||db.items.some(y=>y!==x&&y.section===c.key&&Number.isFinite(y.at)&&at<y.end-1e-6&&end>y.at+1e-6))throw Error('Ese intervalo ya tiene un recurso. Elige otro momento.');
 Object.assign(x,{section:c.key,at,end});
}
function arrange(db,chapters){
 for(const c of chapters){
  if(c.baseMedia)continue;
  const choices=db.items.filter(x=>x.section===c.key&&!x.manual&&!Number.isFinite(x.at)&&/^https?:\/\/\S+$/i.test(x.fuente))
   .map(x=>({x,t:match(c,x.frase)})).filter(a=>a.t!==null).sort((a,b)=>a.t-b.t);
  const occupied=[...c.reserved.map(r=>[offset(c,r.start),offset(c,r.end)]),...db.items.filter(x=>x.section===c.key&&Number.isFinite(x.at)).map(x=>[offset(c,x.at),offset(c,x.end)])];
  for(const {x,t} of choices){
   if(occupied.some(([a,b])=>t>=a&&t<b))continue;
   const next=choices.find(y=>y.t>=t+1.5);
   const end=Math.min(c.length,t+5,next?.t??Infinity,...occupied.filter(([a])=>a>t).map(([a])=>a));
   if(end-t<1)continue;
   try{place(db,c,x,t,end-t);occupied.push([t,end])}catch{/* Keep conflicting candidates in the gallery. */}
  }
 }
}
const MB=1024*1024;
async function visit(input,zipMode,consume){
 let count=0,total=0;
 async function entry(name,size,open){
  if(++count>4000||name.length>512)throw Error('Demasiados archivos o carpetas');
  if(/(^|\/)\.|^__MACOSX\//.test(name)||!/(^|\/)indice\.json$|\.(jpe?g|png|webp)$/i.test(name))return;
  if(size>(/\.json$/i.test(name)?2:25)*MB||(total+=size)>600*MB)throw Error('Límite de importación: 25 MB por foto, 2 MB de índice y 600 MB en total');
  const stream=await open(),chunks=[];let n=0;
  for await(const chunk of stream){
   if((n+=chunk.length)>size)throw Error('Tamaño incorrecto');
   chunks.push(chunk);
  }
  if(n!==size)throw Error('Archivo incompleto');
  await consume(name,Buffer.concat(chunks));
 }
 if(!zipMode){
  async function walk(prefix){
   for await(const e of await fs.promises.opendir(path.join(input,prefix))){
    const name=prefix+e.name,full=path.join(input,name);
    if(e.isDirectory()){await entry(name+'/',0);await walk(name+'/')}
    else if(e.isFile())await entry(name,fs.statSync(full).size,()=>fs.createReadStream(full));
   }
  }
  return walk('');
 }
 const cb=fn=>new Promise((ok,no)=>fn((e,v)=>e?no(e):ok(v)));
 const zip=await cb(done=>require('yauzl').open(input,{lazyEntries:true,autoClose:false},done));
 try{
  await new Promise((ok,no)=>{
   zip.on('error',no).on('end',ok).on('entry',e=>{
    entry(e.fileName,e.uncompressedSize,()=>cb(done=>zip.openReadStream(e,done))).then(()=>zip.readEntry()).catch(no);
   });
   zip.readEntry();
  });
 }finally{zip.close()}
}
async function ingest(input,zip,db,folder,chapters){
 const names=new Map(),metadata=new Map(),errors=[];
 let indexed=false,duplicates=0;
 await visit(input,zip,async(name,data)=>{
  if(/\.json$/i.test(name)){
   if(indexed)throw Error('Usa un solo indice.json');
   indexed=true;
   const rows=JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));
   if(!Array.isArray(rows))throw Error('indice.json debe ser una lista');
   for(const row of rows){
    if(typeof row?.archivo!=='string')throw Error('Falta archivo en el índice');
    const key=name.slice(0,-11)+row.archivo.replaceAll('\\','/').replace(/^\.\//,'');
    if(metadata.has(key))throw Error('Ruta repetida en el índice');
    metadata.set(key,row);
   }
   return;
  }
  if(names.has(name))throw Error('Ruta duplicada en el ZIP');
  let jpg;
  try{
   const sharp=require('sharp');
   if(![0xffd8,0x8950,0x5249].includes(data.readUInt16BE()))throw Error();
   const image=sharp(data,{limitInputPixels:40000000,failOn:'warning'});
   if(!['jpeg','png','webp'].includes((await image.metadata()).format))throw Error();
   jpg=await image.rotate().resize(2560,2560,{fit:'inside',withoutEnlargement:true}).flatten().jpeg({quality:93}).toBuffer();
  }catch{errors.push(name);return}
  const id=digest(jpg);
  names.set(name,id);
  if(names.size>500)throw Error('Máximo 500 fotos por lote');
  fs.writeFileSync(path.join(folder,id+'.jpg'),jpg);
 });
 if(!names.size)throw Error('No se encontraron fotos válidas (JPG, PNG o WebP)');
 for(const [name,id] of names){
  const row=metadata.get(name)||{},key=name.match(/(?:^|\/)\d+_([a-f0-9]{12})\//)?.[1];
  const fields={};
  for(const k of ['frase','fuente','autor','licencia'])fields[k]=typeof row[k]==='string'?row[k].trim():'';
  const item={id,name,section:key,...fields},old=db.items.find(x=>x.id===id);
  if(old){
   duplicates++;
   if(!old.manual&&!Number.isFinite(old.at)&&fields.frase)Object.assign(old,item);
  }else db.items.push(item);
 }
 if(db.items.length>1000)throw Error('Máximo 1000 fotos por proyecto');
 arrange(db,chapters);
 const missing=[...metadata.keys()].filter(k=>!names.has(k));
 return (names.size-duplicates)+' nuevas · '+duplicates+' duplicadas · '+errors.length+' ilegibles · '+missing.length+' rutas sin foto'+(!indexed?' · Sin índice, asigna las fotos manualmente.':'')+' '+[...errors,...missing].slice(0,4).join(', ');
}
let busy=false;
async function handle(root,x,dialog,win,clipboard){
 if(busy)throw Error('Hay otra operación de imágenes en curso');
 busy=true;
 let tmp;const created=[];
 try{
  const {kind,id,op}=x,folder=dir(root,kind,id);
  const info=await require('./review.cjs').inspect(root,kind,id);
  if(info.hash!==x.hash)throw Error('Cambió la edición. Vuelve a abrir la revisión.');
  const store=require('./store.cjs'),db=read(root,kind,id);
  const chapters=info.chapters.filter(c=>c.assetId&&c.ranges.length).map(c=>describe(c,store.getProject(root,c.projectId)));
  if(!chapters.length)throw Error('Primero agrega una narración');
  let message='';
  const item=db.items.find(a=>a.id===x.key);
  if(op==='copy'){
   db.context=String(x.context||'').slice(0,20000);
   clipboard.writeText(prompt(chapters,[(kind==='week'?store.getWeek(root,id).title:''),db.context].join(' ')));
   message='Prompt copiado. '+chapters.filter(c=>!c.words.length).length+' secciones sin transcripción.';
  }else if(['zip','folder'].includes(op)){
   const zip=op==='zip',pick=await dialog.showOpenDialog(win,zip?{properties:['openFile'],filters:[{name:'ZIP',extensions:['zip']}]}:{properties:['openDirectory']});
   if(pick.canceled)return '';
   fs.mkdirSync(folder,{recursive:true});
   tmp=fs.mkdtempSync(path.join(folder,'import-'));
   message=await ingest(pick.filePaths[0],zip,db,tmp,chapters);
   for(const name of fs.readdirSync(tmp)){
    const dest=path.join(folder,name);
    if(!fs.existsSync(dest)){fs.renameSync(path.join(tmp,name),dest);created.push(dest)}
   }
  }else if(op==='arrange'){
   for(const a of db.items)if(!a.manual){delete a.at;delete a.end}
   arrange(db,chapters);
  }else if(item&&op==='place'){
   const replacement=db.items.find(a=>a.id===x.replace);
   if(replacement&&replacement!==item){
    delete replacement.at;delete replacement.end;replacement.manual=true;
   }
   place(db,chapters.find(c=>c.key===x.section),item,x.start,x.length);
   item.manual=true;
  }else if(item&&op==='remove'){
   delete item.at;delete item.end;item.manual=true;
  }else if(item&&op==='pin')item.manual=!item.manual;
  else throw Error('Acción desconocida');
  store.atomic(path.join(folder,'index.json'),db);
  return message||'Pista guardada';
 }catch(e){for(const f of created)fs.rmSync(f,{force:true});throw e}
 finally{busy=false;if(tmp)fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={file,read,section,describe,blocks,handle,ingest,prompt,place,arrange,visit};
