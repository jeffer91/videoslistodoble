'use strict';
const os=require('node:os');
function workers(){return Math.max(1,Math.min(3,Math.floor((os.availableParallelism?.()||os.cpus().length||2)/3),os.freemem()<2*1024**3?1:os.freemem()<5*1024**3?2:3));}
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
module.exports={workers,gate,pool,clock};
