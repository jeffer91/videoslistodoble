'use strict';
const fs=require('node:fs'),path=require('node:path'),store=require('./store.cjs');
const file=root=>path.join(root,'Recursos','Directos','Clips','retention.json');
const MIN_VIEWS=100,MIN_VIDEOS=3;
function read(root){try{return store.readJSON(file(root))||{}}catch{return {}}}
function analyze(entry,curve,views){
 const duration=Number(entry?.duration),points=(curve||[]).filter(x=>Array.isArray(x)&&Number.isFinite(x[0])&&x[0]>=0&&x[0]<=1&&Number.isFinite(x[1])&&x[1]>=0).map(([x,y])=>({t:x*duration,y})).sort((a,b)=>a.t-b.t).filter((x,i,a)=>!i||x.t!==a[i-1].t);
 if(!(duration>0)||!Number.isFinite(views)||views<MIN_VIEWS)return {status:'insufficient-views',samples:[]};
 if(points.length<20)return {status:'insufficient-curve',samples:[]};
 const gaps=points.slice(1).map((p,i)=>p.t-points[i].t).sort((a,b)=>a-b),step=gaps[Math.floor(gaps.length/2)];
 if(!(step>0))return {status:'insufficient-curve',samples:[]};
 const memes=(entry.resourceUsage||[]).filter(x=>!x.role&&x.clipId&&Number.isFinite(x.start)&&Number.isFinite(x.length)&&x.length>0&&x.start>=0&&x.start+x.length<=duration+.05);
 if(!memes.length)return {status:'missing-timing',samples:[]};
 const mean=a=>a.reduce((s,x)=>s+x.y,0)/a.length;
 const samples=[];
 for(const m of memes){
  const end=m.start+m.length,window=Math.max(3,step*2.5);
  if(m.start-window<0||end+window>duration)continue;
  if(memes.some(x=>x!==m&&x.start<end+window&&x.start+x.length>m.start-window))continue;
  const before=points.filter(x=>x.t>=m.start-window&&x.t<m.start);
  const after=points.filter(x=>x.t>=end&&x.t<=end+window);
  if(before.length<2||after.length<2)continue;
  const beforeRatio=mean(before),afterRatio=mean(after);
  samples.push({clipId:m.clipId,start:m.start,length:m.length,layout:m.layout||'full',beforeRatio,afterRatio,delta:(afterRatio-beforeRatio)*100,step,window,context:m.context||null});
 }
 return {status:samples.length?'measured':'insufficient-windows',samples};
}
function save(root,videoId,entry,report){
 const all=read(root),result=analyze(entry,report.curve,report.views);
 // Datos ausentes temporalmente no borran una observación válida anterior.
 if(result.status!=='measured'&&all[videoId]?.status==='measured')return all[videoId];
 const row={...result,videoId,exportFile:entry.file,views:report.views??null,checkedAt:new Date().toISOString()};
 all[videoId]=row;store.atomic(file(root),all);return row;
}
function summary(root){
 const out={};
 for(const row of Object.values(read(root)))if(row.status==='measured'){
  for(const s of row.samples||[]){const a=out[s.clipId]||=[];if(!a.some(x=>x.videoId===row.videoId))a.push({...s,videoId:row.videoId,views:row.views});}
 }
 return Object.fromEntries(Object.entries(out).map(([id,a])=>[id,{videos:a.length,views:a.reduce((n,x)=>n+x.views,0),meanDelta:a.reduce((n,x)=>n+x.delta,0)/a.length,ready:a.length>=MIN_VIDEOS,observations:a.slice(-20)}]));
}
module.exports={MIN_VIEWS,MIN_VIDEOS,analyze,save,summary,read};