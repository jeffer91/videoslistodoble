'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const E=require('./render-engine.cjs');
const VERSION=1;
function key(inputs,graph,total){
 const normalized=inputs.map((v,i)=>{
  if(inputs[i-1]!=='-i')return v;
  const st=fs.statSync(v);
  return [path.resolve(v),st.size,st.mtimeMs];
 });
 return createHash('sha256').update(JSON.stringify([VERSION,normalized,graph,total])).digest('hex');
}
const folder=root=>path.join(root,'Recursos','Directos','Mezclas-audio-v'+VERSION);
function prune(root){
 try{
  const entries=fs.readdirSync(folder(root)).filter(n=>/^[a-f0-9]{64}\.m4a$/.test(n)).map(n=>{const p=path.join(folder(root),n),s=fs.statSync(p);return {p,size:s.size,at:s.atimeMs};}).sort((a,b)=>a.at-b.at);
  let bytes=entries.reduce((n,x)=>n+x.size,0);
  for(const e of entries)if(bytes>1024**3){fs.rmSync(e.p,{force:true});bytes-=e.size;}
 }catch{}
}
async function valid(media,file,total){
 const info=await media.probe(file);
 return info.hasAudio&&Math.abs(info.duration-total)<.35;
}
async function mix({root,media,signal,inputs,graph,total,output,script,progress=()=>{}}){
 if(signal?.aborted)throw Error('Cancelado.');
 let stamp=null,target=null;
 try{stamp=key(inputs,graph,total);target=path.join(folder(root),stamp+'.m4a');}catch{}
 if(target&&fs.existsSync(target)){
  try{
   if(await valid(media,target,total)){if(signal?.aborted)throw Error('Cancelado.');fs.copyFileSync(target,output);progress(1);return {cached:true};}
  }catch(e){if(signal?.aborted)throw e;}
  fs.rmSync(target,{force:true});
 }
 await E.finalStage(media,[...inputs,'-filter_complex_script',script,'-map','[mix]','-t',total.toFixed(4),'-c:a','aac','-b:a','192k','-ar','48000','-ac','2',output],signal,total,progress);
 if(signal?.aborted)throw Error('Cancelado.');
 if(!await valid(media,output,total))throw Error('La mezcla de audio no coincide con la duración del video.');
 if(target)try{
  const free=E.freeDisk(root);
  if(key(inputs,graph,total)===stamp&&(free===null||free>3*1024**3)){
   fs.mkdirSync(folder(root),{recursive:true});
   const tmp=target+'.'+randomUUID()+'.tmp';
   try{fs.copyFileSync(output,tmp);fs.renameSync(tmp,target);}finally{fs.rmSync(tmp,{force:true});}
   prune(root);
  }
 }catch(e){console.warn('Caché de audio:',e.message);}
 progress(1);return {cached:false};
}
module.exports={key,mix,valid};
