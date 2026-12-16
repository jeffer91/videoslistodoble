'use strict';
const L=require('../renderer/direct-layout.js');
function snapshot(timeline,project){
 const out=[];
 for(const t of timeline){
  if(t.kind!=='section'){out.push({start:t.start,end:t.start+t.duration,type:t.kind==='meme'?'meme':t.kind==='transition'?'transicion':t.role||t.kind});continue;}
  const s=t.section, layouts=L.fill(s.layouts||[],s.take.duration);
  let offset=t.start;
  for(const r of t.ranges||[]){
   const end=r.start+r.frames/30;
   for(const l of layouts){
    const a=Math.max(r.start,l.start),b=Math.min(end,l.end);if(b<=a)continue;
    const img=project.images.find(x=>x.id===l.imageId);
    out.push({start:offset+a-r.start,end:offset+b-r.start,type:img&&L.usesImage(l.layout)?(img.source?.graphic||img.source?.stat?'grafico':'foto'):'camara',effect:l.effect||'ninguno',layout:l.layout,sectionId:s.id});
   }
   offset+=r.frames/30;
  }
 }
 return out;
}
function measure(curve,timeline,duration){
 const buckets={};
 const keys=s=>[s.type,'efecto:'+(s.effect||'ninguno'),'duracion:'+(s.end-s.start<3?'corta':s.end-s.start<=6?'media':'larga')];
 for(const s of timeline){const len=Math.max(0,s.end-s.start);for(const key of keys(s)){const b=buckets[key]||={seconds:0,drop:0,points:0};b.seconds+=len;}}
 const sorted=curve.filter(x=>x.every(Number.isFinite)).sort((a,b)=>a[0]-b[0]);
 for(let i=1;i<sorted.length;i++){const time=sorted[i][0]*duration,seg=timeline.find(s=>time>=s.start&&time<s.end);if(!seg)continue;const drop=Math.max(0,sorted[i-1][1]-sorted[i][1]);for(const key of keys(seg)){const b=buckets[key];if(b){b.drop+=drop;b.points++;}}}
 return buckets;
}
module.exports={snapshot,measure};
