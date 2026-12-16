'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const store=require('./store.cjs');
function hash(file){const fd=fs.openSync(file,'r'),h=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024);try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd)}}
const ledgerFile=root=>path.join(root,'Recursos','Directos','Clips','usage.json');
const historyCache=new Map();
function history(root){const file=ledgerFile(root);try{const st=fs.statSync(file),key=[st.mtimeMs,st.ctimeMs,st.size,st.ino].join('|');let hit=historyCache.get(file);if(!hit||hit.key!==key){const rows=JSON.parse(fs.readFileSync(file,'utf8'));hit={key,rows:Array.isArray(rows)?rows:[]};historyCache.set(file,hit);if(historyCache.size>8)historyCache.delete(historyCache.keys().next().value);}return structuredClone(hit.rows);}catch{historyCache.delete(file);return [];}}
function events(root,entries){const rows=history(root),known=new Set(rows.map(x=>x.key));let added=0;for(const e of entries){const key=e.key||crypto.randomUUID();if(known.has(key))continue;known.add(key);rows.push({...e,key,at:e.decisionAt||new Date().toISOString()});added++;}if(added){fs.mkdirSync(path.dirname(ledgerFile(root)),{recursive:true});store.atomic(ledgerFile(root),rows);historyCache.delete(ledgerFile(root));}return added;}
function event(root,e){return events(root,[e]);}
function syncMontage(root,project){return events(root,require('./meme-learning.cjs').decisionEvents(project));}
function identity(m){return m?.libraryId||m?.contentHash||String(m?.origin||'').match(/(?:[/\\])([a-f0-9]{16})\.[a-z0-9]+\|/i)?.[1]||m?.id;}
function duplicates(project){const seen=new Map(),out=[];for(const s of project.sections||[])for(const r of s.reactions||[]){if(r.kind!=='meme'||r.enabled===false||['sugerido','descartado'].includes(r.source))continue;const m=(project.memes||[]).find(x=>x.id===r.memeId);const keys=[identity(m),m?.contentHash,m?.libraryId].filter(Boolean);if(!keys.length)continue;const k=keys.find(x=>seen.has(x));if(k)out.push({key:k,name:m.name,first:seen.get(k),sectionId:s.id,reactionId:r.id});else for(const key of keys)seen.set(key,{sectionId:s.id,reactionId:r.id});}return out;}
function catalog(root,clips){const rows=history(root),retention=require('./meme-retention.cjs').summary(root);return clips.map(c=>{const events=rows.filter(e=>e.clipId===c.id);const used=events.filter(e=>e.type==='rendered');return {...c,analysis:c.kind==='meme'?(c.emotions?.length?'classified':'pending'):'ready',retention:retention[c.id]||null,usage:{accepted:events.filter(e=>e.type==='accepted').length,rejected:events.filter(e=>e.type==='rejected').length,rendered:new Set(used.map(e=>e.projectId)).size,published:new Set(events.filter(e=>e.type==='published').map(e=>(e.network||'youtube')+'|'+e.videoId)).size,last:used.at(-1)||null,events:events.slice(-30).reverse()}}})}
function recordExport(root,project,entry,items){if(entry.quality!=='final')return;for(const m of items){if(!m.clipId)continue;event(root,{...m,type:'rendered',projectId:project.id,projectTitle:project.title,key:project.id+'|'+entry.file+'|'+m.clipId});}}
// Huella perceptual de tres cuadros: aproxima recodificaciones y cambios de tamaño.
async function visualSignature(frames){
 const sharp=require('sharp'),out=[];
 for(const file of frames.slice(0,3)){
  const {data}=await sharp(file).flatten({background:'#000000'}).resize(9,8,{fit:'fill'}).greyscale().raw().toBuffer({resolveWithObject:true});
  let bits='';for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits+=data[y*9+x]>data[y*9+x+1]?'1':'0';
  // Un cuadro plano aporta poca información: no usarlo para decidir similitud.
  if(bits.includes('0')&&bits.includes('1'))out.push(bits);
 }
 return out;
}
function visuallySimilar(a,b){
 if(!a?.length||a.length!==b?.length||a.length<2)return false;
 return a.every((s,i)=>s.length===64&&b[i].length===64&&[...s].reduce((n,v,j)=>n+(v!==b[i][j]),0)<=5);
}
// Huella de audio aproximada: bandas de energía relativa en ventanas de 100 ms.
// No utiliza el volumen absoluto (tolera ajustes de ganancia).
function audioFeatures(buf){
 const n=Math.floor(buf.length/2),out=[];
 if(n<8000)return [];
 for(let k=0;k+800<=n;k+=800){
  let energy=0,diff=0,prev=0;
  for(let i=k;i<k+800;i++){const x=buf.readInt16LE(i*2);energy+=x*x;if(i>k)diff+=(x-prev)**2;prev=x;}
  out.push([Math.sqrt(energy/800),Math.sqrt(diff/Math.max(1,energy))]);
 }
 const max=Math.max(...out.map(a=>a[0]));
 if(max<100||out.filter(a=>a[0]>max*.06).length<8)return [];
 const features=out.map(([r,d])=>[Math.round(r/max*31),Math.round(Math.min(2,d)*15)]);
 // Excluir silencio inicial/final para comparar recortes leves.
 while(features.length&&features[0][0]<2)features.shift();
 while(features.length&&features.at(-1)[0]<2)features.pop();
 return features.length>=10?features:[];
}
async function audioSignature(media,file,temp,signal){
 const raw=path.join(temp,crypto.randomUUID()+'.pcm');
 try{
  await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-i',file,'-t','15','-vn','-ac','1','-ar','8000','-f','s16le',raw],signal,null,null,{hardMs:30000});
  return audioFeatures(fs.readFileSync(raw));
 }finally{fs.rmSync(raw,{force:true});}
}
function audioSimilar(a,b){
 if(!a?.length||!b?.length||Math.min(a.length,b.length)<10||Math.abs(a.length-b.length)>6)return false;
 // Evitar clasificar música continua/tonos simples como duplicados por falta de variación.
 const variable=x=>Math.max(...x.map(y=>y[0]))-Math.min(...x.map(y=>y[0]))>=12&&new Set(x.map(y=>y[1])).size>=4;
 if(!variable(a)||!variable(b))return false;
 for(let shift=-3;shift<=3;shift++){
  let count=0,error=0;
  for(let i=0;i<a.length;i++){const j=i+shift;if(!b[j])continue;count++;error+=Math.abs(a[i][0]-b[j][0])+Math.abs(a[i][1]-b[j][1]);}
  if(count>=Math.max(a.length,b.length)*.9&&error/count<=2.2)return true;
 }
 return false;
}
function recordPublished(root,project,entry,upload){
 if(upload?.privacy!=='public'||!upload.id||!entry)return;
 if(entry.visualTimeline?.length)event(root,{type:'visual-published',network:'youtube',projectId:project.id,projectTitle:project.title,exportFile:entry.file,videoId:upload.id,key:'youtube|'+upload.id+'|visual'});
 for(const m of entry.resourceUsage||[])if(m.clipId)event(root,{...m,type:'published',network:'youtube',projectId:project.id,projectTitle:project.title,exportFile:entry.file,videoId:upload.id,key:'youtube|'+upload.id+'|'+m.clipId});
}
// Una publicación se vincula a la versión exacta del archivo, nunca a la edición actual.
function recordNetwork(root,job){
 if(job.status!=='publicado'||!job.externalId||!job.target)return;
 const t=job.target;let p,e;
 if(t.kind==='short'){p=store.getProject(root,t.id);e=(p.exports||[]).find(x=>path.basename(x.file)===t.file);}
 else if(t.kind==='direct'){p=require('./direct-store.cjs').read(root,t.id);e=Object.values(p.formats||{}).map(x=>x.last).find(x=>x&&path.basename(x.file)===t.file);}
 if(!e?.resourceUsage)return;
 for(const m of e.resourceUsage)if(m.clipId)event(root,{...m,type:'published',network:job.network,projectId:p.id,projectTitle:p.title,videoId:job.externalId,key:job.network+'|'+job.externalId+'|'+m.clipId});
}
module.exports={hash,history,event,events,syncMontage,identity,duplicates,catalog,recordExport,recordPublished,recordNetwork,visualSignature,visuallySimilar,audioSignature,audioFeatures,audioSimilar};
