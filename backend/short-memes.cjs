'use strict';
const store=require('./store.cjs'),clips=require('./direct-clips.cjs'),C=require('./channel-library.cjs'),L=require('./meme-learning.cjs'),sug=require('./direct-meme-suggest.cjs'),editing=require('./editing.cjs'),path=require('node:path'),crypto=require('node:crypto');
const keys=['hook','body','closing'];
function read(root,id){const p=store.getProject(root,id);p.channelMemes||={pending:[],accepted:[]};return p;}
function save(root,p){p.updatedAt=new Date().toISOString();store.atomic(store.projectFile(root,p.id),p);return p;}
async function model(root,p,media){
 const sections=[];
 for(const key of keys){const s=editing.effectiveScene(p,key);if(!s.video)continue;
  const duration=(await media.probe(store.resolveAsset(root,p.id,s.video))).duration,transcript=p.transcripts?.[key];
  if(transcript?.assetId!==s.video||!transcript.words?.length)continue;
  const ranges=media.retainedRanges(s,duration),cuts=[];let last=0;
  for(const r of ranges){if(r.start>last)cuts.push({start:last,end:r.start,enabled:true});last=r.end;}if(last<duration)cuts.push({start:last,end:duration,enabled:true});
  sections.push({id:key,title:p.title+' · '+key,text:transcript.words.map(w=>w.text).join(' '),take:{id:s.video,duration},transcript:{takeId:s.video,words:transcript.words},cuts,audio:{mood:'auto'},reactions:(p.channelMemes.accepted||[]).filter(a=>a.sectionId===key&&a.sourceAsset===s.video).map(a=>({id:a.id,kind:'meme',memeId:a.clipId,start:a.start,length:a.length,source:'manual',enabled:true}))});
 }
 return {sections,memes:(p.channelMemes.accepted||[]).map(a=>({id:a.clipId,libraryId:a.clipId}))};
}
async function suggest(root,id,media){
 const p=read(root,id),m=await model(root,p,media);
 if(!m.sections.length)throw Error('Transcribe las grabaciones del Short antes de sugerir memes.');
 const plan=sug.suggest(m,clips.list(root),{history:C.history(root),minStart:2,spacing:12,targetSeconds:30,format:'short'});
 p.channelMemes.pending=Object.entries(plan).flatMap(([sectionId,rs])=>rs.filter(r=>r.source==='sugerido').map(r=>({id:crypto.randomUUID(),clipId:r.clipId,sectionId,trigger:r.trigger,alternatives:r.alternatives.map(a=>({...a,sourceAsset:m.sections.find(s=>s.id===a.sectionId).take.id}))})));
 return save(root,p);
}
async function decide(root,{id,reactionId,option=0,decision,layout,memeAudio},media){
 let p=read(root,id),r=p.channelMemes.pending.find(x=>x.id===reactionId);
 if(!r)throw Error('Propuesta no disponible');
 const o=r.alternatives[Number(option)];if(!o)throw Error('Ubicación inválida');
 const clip=clips.find(root,r.clipId);
 const ctx=x=>L.context({quote:x.quote,title:p.title+' · '+x.sectionId,emotion:x.emotion||r.trigger.split(' · ')[0],format:'short'});
 if(decision==='reject'||decision==='none'){
  const rejected=decision==='none'?r.alternatives:[o];
  for(const x of rejected)C.event(root,{type:'rejected',clipId:r.clipId,projectId:id,projectTitle:p.title,sectionId:x.sectionId,start:x.start,context:ctx(x),key:id+'|'+r.id+'|reject|'+x.sectionId+'|'+x.start});
  r.alternatives=r.alternatives.filter(x=>!rejected.includes(x));if(!r.alternatives.length)p.channelMemes.pending=p.channelMemes.pending.filter(x=>x.id!==r.id);
  return save(root,p);
 }
 if(decision!=='accept'||!clip||clip.disabled||clip.duplicateCandidates?.length)throw Error('Meme no disponible');
 const m=await model(root,p,media),s=m.sections.find(x=>x.id===o.sectionId&&x.take.id===o.sourceAsset);
 if(!s||!require('../renderer/direct-layout.js').kept(s.cuts,s.take.duration).some(x=>o.start>=x.start&&o.start+o.length<=x.end+.05))throw Error('La toma o los cortes cambiaron. Genera otras propuestas.');
 if(p.channelMemes.accepted.some(x=>p.scenes[x.sectionId]?.video===x.sourceAsset&&(x.clipId===clip.id||x.contentHash&&x.contentHash===(clip.originalHash||clip.contentHash))))throw Error('Meme repetido en este Short');
 if(p.channelMemes.accepted.some(x=>x.sectionId===o.sectionId&&x.start<o.start+o.length&&x.start+x.length>o.start))throw Error('Ya hay un meme en ese intervalo');
 let asset=p.assets.find(x=>x.channelClipId===clip.id);
 if(!asset){asset=store.importAsset(root,id,path.join(root,clip.file),clip.name);p=read(root,id);const own=p.assets.find(x=>x.id===asset.id);own.channelClipId=clip.id;}
 p.channelMemes.accepted.push({id:r.id,clipId:clip.id,contentHash:clip.originalHash||clip.contentHash,assetId:asset.id,sectionId:o.sectionId,sourceAsset:o.sourceAsset,start:o.start,length:o.length,layout:layout==='split'?'split':'full',memeAudio:memeAudio===true,context:ctx(o)});
 p.channelMemes.pending=p.channelMemes.pending.filter(x=>x.id!==r.id);p.scenes[o.sectionId].approved=false;
 C.event(root,{type:'accepted',clipId:clip.id,projectId:id,projectTitle:p.title,sectionId:o.sectionId,start:o.start,context:ctx(o),key:id+'|'+r.id+'|accept'});
 return save(root,p);
}
function remove(root,id,reactionId){const p=read(root,id),r=p.channelMemes.accepted.find(x=>x.id===reactionId);if(r){p.channelMemes.accepted=p.channelMemes.accepted.filter(x=>x.id!==reactionId);p.scenes[r.sectionId].approved=false;C.event(root,{type:'rejected',clipId:r.clipId,projectId:id,projectTitle:p.title,sectionId:r.sectionId,start:r.start,context:r.context,key:id+'|'+r.id+'|removed'});}return save(root,p);}
module.exports={suggest,decide,remove};
