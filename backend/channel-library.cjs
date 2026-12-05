'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const store=require('./store.cjs');
function hash(file){const fd=fs.openSync(file,'r'),h=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024);try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd)}}
const ledgerFile=root=>path.join(root,'Recursos','Directos','Clips','usage.json');
function history(root){try{return JSON.parse(fs.readFileSync(ledgerFile(root),'utf8'))}catch{return []}}
function event(root,e){const rows=history(root);const key=e.key||crypto.randomUUID();if(rows.some(x=>x.key===key))return;rows.push({...e,key,at:new Date().toISOString()});fs.mkdirSync(path.dirname(ledgerFile(root)),{recursive:true});store.atomic(ledgerFile(root),rows);}
function identity(m){return m?.libraryId||m?.contentHash||String(m?.origin||'').match(/(?:[/\\])([a-f0-9]{16})\.[a-z0-9]+\|/i)?.[1]||m?.id;}
function duplicates(project){const seen=new Map(),out=[];for(const s of project.sections||[])for(const r of s.reactions||[]){if(r.kind!=='meme'||r.enabled===false||['sugerido','descartado'].includes(r.source))continue;const m=(project.memes||[]).find(x=>x.id===r.memeId);const keys=[identity(m),m?.contentHash,m?.libraryId].filter(Boolean);if(!keys.length)continue;const k=keys.find(x=>seen.has(x));if(k)out.push({key:k,name:m.name,first:seen.get(k),sectionId:s.id,reactionId:r.id});else for(const key of keys)seen.set(key,{sectionId:s.id,reactionId:r.id});}return out;}
function catalog(root,clips){const rows=history(root);return clips.map(c=>{const events=rows.filter(e=>e.clipId===c.id);const used=events.filter(e=>e.type==='rendered');return {...c,analysis:c.kind==='meme'?(c.emotions?.length?'classified':'pending'):'ready',usage:{accepted:events.filter(e=>e.type==='accepted').length,rejected:events.filter(e=>e.type==='rejected').length,rendered:new Set(used.map(e=>e.projectId)).size,last:used.at(-1)||null,events:events.slice(-30).reverse()}}})}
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
module.exports={hash,history,event,identity,duplicates,catalog,recordExport,visualSignature,visuallySimilar};
