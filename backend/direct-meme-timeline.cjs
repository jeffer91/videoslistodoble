'use strict';
// Source time and final output time are deliberately separate. All boundaries are integer frames.
const L=require('../renderer/direct-layout.js');
const M=require('./meme-montage.cjs');
const FPS=L.FPS;
const q=t=>Math.round(t*FPS);
function collect(project,library=null,only=null){
  const strict=Array.isArray(library),catalog=new Map((library||[]).map(c=>[c.id,c])),map=new Map(),used=new Set();
  const drafts=project.memeMontage?.drafts||[];
  const sections=new Map(project.sections.map(s=>[s.id,s]));
  const own=new Map((project.memes||[]).map(m=>[m.id,m]));
  // Also reserve legacy overlays, so the same library clip cannot appear twice.
  for(const s of project.sections)for(const reaction of s.reactions||[]){
    if(reaction.kind!=='meme'||reaction.enabled===false||['sugerido','descartado'].includes(reaction.source)||!s.take||!L.kept(s.cuts,s.take.duration).some(r=>reaction.start>=r.start&&reaction.start<r.end))continue;
    const m=own.get(reaction.memeId);if(!m)continue;
    const c=catalog.get(reaction.clipId||m.libraryId);
    for(const key of [reaction.clipId,m.libraryId,m.contentHash,m.originalHash,c?.id,c?.contentHash,c?.originalHash,c?.hash].filter(Boolean))used.add(key);
  }
  for(const d of drafts){
    const s=sections.get(d.sectionId);
    if(only&&(!s||M.groupKey(s)!==only))continue;
    const c=strict?catalog.get(d.clipId):{id:d.clipId,duration:d.length};
    const fail=()=>{if(strict)throw Error('Meme no disponible o corte desactualizado en «'+(s?.title||'sección eliminada')+'». Revisa el montaje de memes antes de exportar.');};
    if(!s?.take||s.intro||project.sections.some(x=>M.groupKey(x)===M.groupKey(s)&&x.intro)||d.takeId!==s.take.id||d.signature!==M.signature(s)||!M.validTranscript(s)||!c||(strict&&!M.playable(c))||!Number.isFinite(d.start)||!Number.isFinite(d.length)){fail();continue;}
    const ranges=L.kept(s.cuts,s.take.duration),at=q(d.start);
    if(!ranges.some(r=>at>q(r.start)&&at<q(r.end))||s.transcript.words.some(w=>w.start<at/FPS&&w.end>at/FPS)){fail();continue;}
    const frames=Math.min(q(d.length),q(c.duration),4*FPS);
    const list=map.get(s.id)||[],keys=[c.id,c.libraryId,c.originalHash,c.contentHash,c.hash].filter(Boolean);
    if(frames<1||list.some(x=>x.sourceFrame===at)||keys.some(k=>used.has(k))){fail();continue;}
    keys.forEach(k=>used.add(k));
    list.push({draft:d,clip:c,sourceFrame:at,baseFrame:q(L.mapTime(ranges,at/FPS)),frames});map.set(s.id,list);
  }
  for(const list of map.values())list.sort((a,b)=>a.baseFrame-b.baseFrame);
  return map;
}
const addedFrames=list=>list.reduce((n,x)=>n+x.frames,0);
const shift=(list,t)=>t+list.filter(x=>x.baseFrame<=q(t)).reduce((n,x)=>n+x.frames/FPS,0);
const beforeNext=(list,t,length)=>Math.max(0,Math.min(length,(list.find(x=>x.baseFrame>q(t))?.baseFrame??Infinity)/FPS-t));
// Split only at the insert position, keeping the layout's original start/end for continuous animation.
function split(parts,inserts){
  const out=[];let base=0;
  for(const part of parts){
    let pos=0;
    for(const m of inserts.filter(x=>x.baseFrame>=base&&x.baseFrame<base+part.frames)){
      const stop=m.baseFrame-base;
      if(stop>pos)out.push({part:{...part,srcStart:part.srcStart+pos/FPS,srcEnd:part.srcStart+stop/FPS,frames:stop-pos},baseFrame:base+pos});
      out.push({meme:m,baseFrame:m.baseFrame});pos=stop;
    }
    if(part.frames>pos)out.push({part:{...part,srcStart:part.srcStart+pos/FPS,srcEnd:part.srcStart+part.frames/FPS,frames:part.frames-pos},baseFrame:base+pos});
    base+=part.frames;
  }
  return out;
}
function rangesOf(parts){
  const out=[];
  for(const p of parts){const last=out.at(-1);if(last&&q(last.start)+last.frames===q(p.srcStart))last.frames+=p.frames;else out.push({start:p.srcStart,frames:p.frames});}
  return out;
}
function sliceChunks(chunks,start,duration){
  const a=q(start),b=a+q(duration);
  return chunks.flatMap(c=>{const f=q(c.outStart),x=Math.max(a,f),y=Math.min(b,f+c.frames);if(y<=x)return [];
    return [{...c,srcStart:c.srcStart+(x-f)/FPS,outStart:x/FPS,offset:(c.offset||0)+x-f,frames:y-x}];});
}
module.exports={collect,addedFrames,shift,beforeNext,split,rangesOf,sliceChunks};
