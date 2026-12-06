'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),M=require('../backend/meme-montage.cjs');
function part(id,phrases,extra={}){
 let t=0;const words=[];
 for(const p of phrases){for(const text of p.split(' ')){words.push({text,start:t,end:t+.35});t+=.4;}t+=1;}
 return {id,title:'Fútbol',text:phrases.join(' '),take:{id:'take-'+id,duration:t+1},transcript:{takeId:'take-'+id,words},cuts:[],reactions:[],audio:{mood:'auto'},...extra};
}
const phrases=['Nadie lo esperaba, fue increíble.','El equipo jugó durante varios minutos con el balón en el medio.','Por supuesto, parecían estar jugando otro deporte.','Los jugadores regresaron al centro del campo y siguieron con el partido.','Fue un error absurdo, un desastre.','El entrenador explicó su decisión al terminar el encuentro.'];
const lib=Array.from({length:12},(_,i)=>({id:i.toString(16).padStart(16,'0'),kind:'meme',name:'Meme '+i,duration:2.5,emotions:['sorpresa','ironia','fracaso','risa']}));
const plans=p=>Object.fromEntries(p.sections.map(s=>[s.id,M.moments(s)]));
test('tres cortes por sección principal, no por subsección, sin repetir y sin intro',()=>{
 const p={sections:[part('intro',phrases,{intro:true}),part('a',phrases,{part:{group:'g',index:0}}),part('b',phrases,{part:{group:'g',index:1}}),part('c',phrases)],memes:[]};
 const plan=M.plan(p,lib,plans(p));
 assert.equal(plan.coverage.find(x=>x.groupId==='g').count,3);assert.equal(plan.coverage.find(x=>x.groupId==='c').count,3);
 assert.equal(plan.drafts.length,6);assert.equal(new Set(plan.drafts.map(d=>d.clipId)).size,6);
 assert.ok(plan.drafts.every(d=>d.sectionId!=='intro'&&d.mode==='insert'&&d.layout==='full'&&d.status==='draft'&&d.memeAudio));
 assert.equal(p.sections.flatMap(s=>s.reactions).length,0);
});
test('no inventa tiempos, no corta palabras ni usa tomas emotivas',()=>{
 const s=part('a',phrases);for(const p of M.moments(s))assert.ok(!s.transcript.words.some(w=>w.start<p.start&&w.end>p.start));
 assert.deepEqual(M.moments({...s,transcript:null}),[]);
 assert.deepEqual(M.moments({...s,audio:{mood:'emotiva'}}),[]);
 assert.deepEqual(M.moments(part('b',['El jugador falleció.','Fue increíble, nadie lo esperaba.','Toda la familia está de duelo.'])),[]);
});
test('regeneración conserva borradores y detecta cambios de toma o cortes',()=>{
 const p={sections:[part('a',phrases)],memes:[]};
 const first=M.plan(p,lib,plans(p));assert.equal(first.drafts.length,3);
 p.memeMontage=first;const second=M.plan(p,lib,plans(p));assert.deepEqual(second.drafts,first.drafts);
 p.sections[0].cuts=[{start:0,end:1,enabled:true}];
 const third=M.plan(p,lib,plans(p));assert.equal(third.stale.length,3);
});
test('alternativas solo de videos clasificados, no repetidos ni vetados para el contexto',()=>{
 const s=part('a',phrases),p=M.moments(s).find(x=>x.score>=1);
 const history=[{clipId:lib[0].id,type:'rejected',context:p.context}];
 const choices=M.rank(p,[...lib,{...lib[0],id:'still',still:true}],history,new Set([lib[1].id]));
 assert.equal(choices.length,3);assert.ok(choices.every(c=>![lib[0].id,lib[1].id,'still'].includes(c.clipId)));
});
test('IA solo puede elegir índices reales de finales de frases',async()=>{
 const s=part('a',phrases),points=M.moments(s),at=points[0].start;
 await M.enrich(s,points,{available:()=>true,ask:async()=>({data:{moments:[{index:999,emotion:'risa',score:5},{index:points[0].index,emotion:'risa',score:5,reason:'Remate'}]}})});
 assert.equal(points[0].start,at);assert.equal(points[0].emotion,'risa');assert.equal(points[0].method,'context-ai');assert.ok(!points.some(p=>p.index===999));
});
