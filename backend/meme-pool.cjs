'use strict';
const os=require('node:os');
// Diez memes en vuelo; los procesos intensivos tienen sus propios límites.
function workers(free=os.freemem()){
 const gib=free/1024**3;
 return gib<2?2:gib<4?4:gib<6?6:10;
}
function limits(cpu=os.availableParallelism?.()||os.cpus().length||2,free=os.freemem()){
 return {workers:workers(free),local:Math.max(1,Math.min(4,Math.floor(cpu/3),workers(free))),whisper:cpu>=8&&free>=6*1024**3?2:1,ai:Math.min(4,workers(free))};
}
function limitedMedia(media,run,signal){
 return {...media,command:(...args)=>run(()=>media.command(...args),signal),probe:(...args)=>run(()=>media.probe(...args),signal)};
}
function gate(limit){
 let active=0;const waiting=[];
 return async function run(fn,signal){
  if(signal?.aborted)throw Error('Cancelado');
  if(active>=limit)await new Promise(resolve=>waiting.push(resolve));else active++;
  try{if(signal?.aborted)throw Error('Cancelado');return await fn();}
  finally{if(waiting.length)waiting.shift()();else active--;}
 };
}
async function pool(items,limit,task,signal){
 let next=0,done=0;
 const results=await Promise.allSettled(Array.from({length:Math.min(items.length,limit)},async()=>{while(!signal?.aborted&&next<items.length){const i=next++;await task(items[i],i,()=>++done);}}));
 const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
 return {done,remaining:items.length-done};
}
function clock(seconds){const n=Math.max(0,Math.round(seconds));return Math.floor(n/3600)>0?Math.floor(n/3600)+' h '+Math.floor(n%3600/60)+' min':Math.floor(n/60)+' min '+n%60+' s';}
module.exports={workers,limits,limitedMedia,gate,pool,clock};
