// Pure frame-based timeline: the original time never advances inside an inserted meme.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DirectLiveMontage=api;})(typeof globalThis==='object'?globalThis:this,()=>{
 const FPS=30,q=t=>Math.round(t*FPS);
 function build(ranges,drafts=[]){
  const pieces=[],memes=[];let out=0;
  for(const r of ranges){let a=q(r.start),end=q(r.end);
   const items=drafts.filter(d=>q(d.start)>a&&q(d.start)<end&&q(d.length)>0).sort((x,y)=>x.start-y.start);
   for(const d of items){const t=q(d.start);if(t<=a)continue;
    pieces.push({kind:'source',start:out/FPS,end:(out+t-a)/FPS,source:a/FPS});out+=t-a;
    const frames=q(d.length),item={kind:'meme',start:out/FPS,end:(out+frames)/FPS,source:t/FPS,draft:d};pieces.push(item);memes.push(item);out+=frames;a=t;
   }
   if(end>a){pieces.push({kind:'source',start:out/FPS,end:(out+end-a)/FPS,source:a/FPS});out+=end-a;}
  }
  const duration=out/FPS;
  function at(t){const v=Math.max(0,Math.min(duration,Number(t)||0));const p=pieces.find(p=>v>=p.start&&v<p.end)||pieces.at(-1);return p?{...p,offset:Math.min(p.end-p.start,Math.max(0,v-p.start)),time:v,sourceTime:p.source+(p.kind==='source'?Math.min(p.end-p.start,Math.max(0,v-p.start)):0)}:null;}
  function toOutput(t){const match=pieces.find(p=>p.kind==='source'&&t>=p.source-1e-7&&t<p.source+p.end-p.start-1e-7);if(match)return match.start+Math.max(0,t-match.source);const next=pieces.find(p=>p.kind==='source'&&p.source>t);return next?.start??duration;}
  function intervals(start,end){return pieces.filter(p=>p.kind==='source').flatMap(p=>{const a=Math.max(start,p.source),b=Math.min(end,p.source+p.end-p.start);return b>a+1e-6?[{start:p.start+a-p.source,end:p.start+b-p.source,sourceStart:a,sourceEnd:b}]:[];});}
  return {pieces,memes,duration,at,toOutput,intervals};
 }
 // Remove only the dragged clip when mapping its desired new start. This avoids
 // the original clip's frozen-source interval swallowing small rightward moves.
 function dragTarget(ranges,drafts,id,delta){
  const old=build(ranges,drafts),item=old.memes.find(m=>m.draft.id===id);if(!item)return null;
  const rest=build(ranges,drafts.filter(d=>d.id!==id)),at=rest.at(item.start+delta);
  return at?.sourceTime??null;
 }
 return {build,dragTarget};
});
