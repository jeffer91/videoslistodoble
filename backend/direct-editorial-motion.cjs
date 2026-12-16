'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sharp=require('sharp');
const clamp=x=>Math.max(0,Math.min(1,x));
function regions(data){
 const n=data.rows.length;
 if(data.kind==='fotos')return [{x:110,y:205,w:650,h:630},{x:840,y:205,w:650,h:630}];
 if(data.kind==='linea')return [{x:100,y:205,w:1400,h:625}];
 if(data.kind==='comparacion')return Array.from({length:n},(_,i)=>({x:110+i%2*730,y:220+Math.floor(i/2)*310,w:650,h:265}));
 if(data.kind==='barras')return Array.from({length:n},(_,i)=>({x:100,y:235+i*142,w:1380,h:75}));
 return Array.from({length:n},(_,i)=>({x:110,y:225+i*150,w:1380,h:125}));
}
async function layers(file,data){
 const src=await sharp(file).resize(1600,900,{fit:'fill'}).png().toBuffer(),r=regions(data);
 const header=await sharp(src).extract({left:0,top:0,width:1600,height:185}).png().toBuffer();
 const parts=await Promise.all(r.map(async q=>({...q,input:await sharp(src).extract({left:q.x,top:q.y,width:q.w,height:q.h}).png().toBuffer()})));
 return {src,header,parts};
}
async function frame(parts,data,t){
 if(t>=1.5)return parts.src;
 const overlay=[{input:parts.header,left:0,top:0}];
 for(const [i,r] of parts.parts.entries()){
  const progress=clamp((t-i*.19)/.65),ease=1-(1-progress)**3;
  if(!progress)continue;
  if(data.kind==='barras'||data.kind==='linea'){
   const width=Math.max(1,Math.round(r.w*ease));overlay.push({input:await sharp(r.input).extract({left:0,top:0,width,height:r.h}).png().toBuffer(),left:r.x,top:r.y});
  }else{
   const dx=data.kind==='fotos'?(i===0?-1:1)*Math.round((1-ease)*90):Math.round((1-ease)*40);
   overlay.push({input:r.input,left:Math.max(0,Math.min(1600-r.w,r.x+dx)),top:r.y});
  }
 }
 return sharp({create:{width:1600,height:900,channels:3,background:'#10241d'}}).composite(overlay).png().toBuffer();
}
const pending=new Map();
async function clip(root,file,data,duration,media,signal){
 const seconds=Math.max(2,Math.ceil(duration+1)),key=crypto.createHash('sha256').update(JSON.stringify(['editorial-animation-v1',file,fs.statSync(file).mtimeMs,data,seconds])).digest('hex').slice(0,24);
 const dir=path.join(root,'Recursos','Directos','Graficos','Animaciones');fs.mkdirSync(dir,{recursive:true});const out=path.join(dir,key+'.mp4');
 if(fs.existsSync(out))return out;if(pending.has(out))return pending.get(out);
 const promise=(async()=>{const tmp=fs.mkdtempSync(path.join(dir,'tmp-'));try{
 const prepared=await layers(file,data);
 for(let i=0;i<=18;i++){if(signal?.aborted)throw Error('Animación cancelada');await fs.promises.writeFile(path.join(tmp,String(i).padStart(3,'0')+'.png'),await frame(prepared,data,i/12));}
 const target=path.join(tmp,'clip.mp4');
 await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-framerate','12','-i',path.join(tmp,'%03d.png'),'-vf','fps=30,tpad=stop_mode=clone:stop_duration='+seconds,'-t',String(seconds),'-an','-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p',target],signal);
 fs.renameSync(target,out);return out;
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}})().finally(()=>pending.delete(out));pending.set(out,promise);return promise;
}
module.exports={regions,layers,frame,clip};
