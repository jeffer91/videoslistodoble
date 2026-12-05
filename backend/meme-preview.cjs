'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=root=>path.join(root,'Temporales','MemesVistaPrevia');
function fileFor(root,name){return /^[a-f0-9]{24}\.mp4$/.test(name)?path.join(dir(root),name):null;}
function graph({start,duration,at,length,split,still,hasAudio,memeAudio}){
 const stop=at+length,w=split?480:960,fit=(w,h)=>'scale='+w+':'+h+':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:black,setsar=1';
 const enabled=":enable='gte(t,"+at.toFixed(3)+")*lt(t,"+stop.toFixed(3)+")'";
 const parts=['[0:v]fps=30,'+fit(960,540)+',split=2[base][face]'];
 if(split)parts.push('[face]scale=480:540:force_original_aspect_ratio=increase,crop=480:540,setsar=1[pres]','[base][pres]overlay=0:0'+enabled+'[left]');
 else parts.push('[face]nullsink');
 parts.push('[1:v]fps=30,'+fit(w,540)+',tpad=stop_mode=clone:stop_duration='+length.toFixed(3)+',trim=duration='+length.toFixed(3)+',setpts=PTS-STARTPTS+'+at.toFixed(3)+'/TB[meme]',(split?'[left]':'[base]')+'[meme]overlay='+(split?'480':'0')+':0:eof_action=pass'+enabled+'[out]');
 if(hasAudio)parts.push('[0:a]aresample=48000,apad,atrim=duration='+duration.toFixed(3)+'[voice]');
 else parts.push('anullsrc=r=48000:cl=stereo,atrim=duration='+duration.toFixed(3)+'[voice]');
 if(memeAudio&&!still)parts.push('[1:a]aresample=48000,volume=0.45,atrim=duration='+length.toFixed(3)+',adelay='+Math.round(at*1000)+':all=1[fx]','[voice][fx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]');
 else parts.push('[voice]anull[aout]');
 return parts.join(';');
}
async function create(root,{take,meme,at,length,layout,memeAudio},media,signal){
 const takeInfo=await media.probe(take),memeInfo=await media.probe(meme);
 const still=!memeInfo.duration||memeInfo.duration<.1;
 const start=Math.max(0,at-3),end=Math.min(takeInfo.duration,at+length+3),duration=end-start;
 if(!(duration>.5)||at<start||at+length>end+.05)throw Error('La ubicación no tiene tiempo suficiente');
 const config={start,duration,at:at-start,length,split:layout==='split',still,hasAudio:takeInfo.hasAudio,memeAudio:memeAudio&&memeInfo.hasAudio};
 const key=crypto.createHash('sha256').update(JSON.stringify([take,fs.statSync(take).mtimeMs,meme,fs.statSync(meme).mtimeMs,config,'v1'])).digest('hex').slice(0,24);
 const folder=dir(root),out=path.join(folder,key+'.mp4');fs.mkdirSync(folder,{recursive:true});
 if(!fs.existsSync(out)){
  const tmp=path.join(folder,key+'-'+crypto.randomUUID()+'.mp4');
  try{
   await media.command(media.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-ss',start.toFixed(3),'-t',duration.toFixed(3),'-i',take,...(still?['-loop','1','-framerate','30']:[]),'-i',meme,'-filter_complex_threads','2','-filter_complex',graph(config),'-map','[out]','-map','[aout]','-t',duration.toFixed(3),'-c:v','libx264','-preset','veryfast','-crf','24','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart',tmp],signal,null,null,{hardMs:90000});
   fs.renameSync(tmp,out);
  }finally{fs.rmSync(tmp,{force:true});}
 }
 const old=fs.readdirSync(folder).filter(x=>/^[a-f0-9]{24}\.mp4$/.test(x)&&x!==key+'.mp4').map(x=>({x,time:fs.statSync(path.join(folder,x)).mtimeMs})).sort((a,b)=>b.time-a.time);
 for(const {x} of old.slice(39))try{fs.rmSync(path.join(folder,x),{force:true})}catch{}
 return 'records://direct/meme-preview/'+key+'.mp4';
}
module.exports={create,fileFor,graph};
