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

test('editar borrador: eliminar no vuelve a llenar el mismo punto y conserva decisiones',()=>{
 const p={sections:[part('a',phrases)],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 const d=p.memeMontage.drafts[0];M.edit(p,lib,{action:'remove',draftId:d.id});
 assert.equal(p.memeMontage.drafts.length,2);assert.equal(p.memeMontage.decisions[0].type,'remove');
 const regenerated=M.plan(p,lib,plans(p));assert.ok(!regenerated.drafts.some(x=>x.start===d.start));assert.equal(regenerated.decisions.length,1);
});
test('sustituir mantiene el punto, recomienda alternativas no utilizadas y permite búsqueda manual',()=>{
 const p={sections:[part('a',phrases)],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 const d=p.memeMontage.drafts[0],options=M.choices(p,lib,[],{draftId:d.id}).options;
 assert.equal(options.length,3);assert.ok(options.every(o=>!p.memeMontage.drafts.some(x=>x.clipId===o.clipId)));
 M.edit(p,lib,{action:'replace',draftId:d.id,clipId:options[0].clipId});
 const next=p.memeMontage.drafts.find(x=>x.id===d.id);assert.equal(next.start,d.start);assert.equal(next.status,'reviewed');assert.ok(next.rejectedClipIds.includes(d.clipId));
 assert.ok(M.search(p,lib,{draftId:d.id,query:'Meme'}).total>0);
});
test('agregar y mover ajustan al final de una frase y rechazan duplicados',()=>{
 const p={sections:[part('a',phrases)],memes:[]};
 const points=M.moments(p.sections[0]),x=points[0],y=points.at(-1);
 M.edit(p,lib,{action:'add',sectionId:'a',start:x.start+.1,clipId:lib[0].id});
 const d=p.memeMontage.drafts[0];assert.equal(d.start,x.start);
 assert.throws(()=>M.edit(p,lib,{action:'add',sectionId:'a',start:y.start,clipId:lib[0].id}),/usado/);
 M.edit(p,lib,{action:'move',sectionId:'a',start:y.start,draftId:d.id});assert.equal(p.memeMontage.drafts[0].start,y.start);
});

test('mínimo uno por sección principal y excepción seria explícita; proyectos antiguos no se bloquean',()=>{
 const p={sections:[part('intro',phrases,{intro:true}),part('a',phrases,{part:{group:'g',index:0}}),part('b',phrases,{part:{group:'g',index:1}}),part('c',phrases)],memes:[]};
 assert.equal(M.validation(p,lib).ok,true);
 p.memeMontage={drafts:[],decisions:[]};
 assert.deepEqual(M.validation(p,lib).missing.map(x=>x.groupId),['g','c']);
 const point=M.moments(p.sections[1])[0];M.edit(p,lib,{action:'add',sectionId:'a',start:point.start,clipId:lib[0].id});
 assert.deepEqual(M.validation(p,lib).missing.map(x=>x.groupId),['c']);
 M.edit(p,lib,{action:'exempt',groupId:'c'});assert.equal(M.validation(p,lib).ok,true);
 const again=M.plan(p,lib,plans(p));assert.ok(!again.drafts.some(d=>d.groupId==='c'));
 M.edit(p,lib,{action:'require',groupId:'c'});assert.equal(M.validation(p,lib).ok,false);
});
test('cache reutiliza análisis completo y se invalida al cambiar toma o disponibilidad de IA',async()=>{
 const s=part('a',phrases),cache={},points=await M.enrich(s,M.moments(s),null);
 M.savePoints(cache,s,false,points);const copy=M.cachedPoints(cache,s,false);
 assert.equal(copy.length,points.length);copy[0].score=999;assert.notEqual(cache.a.points[0].score,999);
 assert.equal(M.cachedPoints(cache,s,true),null);
 assert.equal(M.cachedPoints(cache,{...s,cuts:[{start:0,end:1}]},false),null);
 const fail=await M.enrich(s,M.moments(s),{available:()=>true,ask:async()=>{throw Error('offline')}});
 const empty={};M.savePoints(empty,s,true,fail);assert.deepEqual(empty,{});
});
test('confirmar montaje registra aceptaciones una sola vez sin marcar sugerencias automáticas como aceptadas',()=>{
 const p={id:'p',sections:[part('a',phrases)],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 assert.equal(p.memeMontage.decisions.length,0);
 M.edit(p,lib,{action:'approve',groupId:'a'});M.edit(p,lib,{action:'approve',groupId:'a'});
 assert.equal(p.memeMontage.decisions.length,3);assert.ok(p.memeMontage.drafts.every(d=>d.status==='reviewed'));
});

test('editar un meme ya aprobado vuelve a exigir revisar Extras',()=>{
 const s=part('a',phrases,{steps:{limpiar:{at:'x'},imagenes:{at:'x'},extras:{at:'x'}},approved:{at:'x'}});
 const p={sections:[s],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 M.edit(p,lib,{action:'audio',draftId:p.memeMontage.drafts[0].id,enabled:false});
 assert.equal(s.steps.extras,null);assert.equal(s.approved,null);assert.ok(s.steps.limpiar&&s.steps.imagenes);
});

test('límite de IA configurable y resultados locales disponibles sin proveedor',async()=>{
 const s=part('a',phrases),local=M.moments(s);let calls=0;
 const copy=Array.from({length:101},(_,i)=>({...local[i%local.length],index:i}));
 await M.enrich(s,copy,{available:()=>true,ask:async(_,{timeoutMs})=>{calls++;assert.equal(timeoutMs,100);return {data:{moments:[]}};}},null,{maxBatches:1,timeoutMs:100});
 assert.equal(calls,1);assert.ok(local.some(p=>p.score>0));
});

test('movimiento manual respeta el fotograma elegido, protege palabras y permite deshacer y rehacer',()=>{
 const s=part('a',phrases),p={id:'p',sections:[s],memes:[]};const point=M.moments(s)[0];
 M.edit(p,lib,{action:'add',sectionId:s.id,start:point.start,clipId:lib[0].id});
 const original=p.memeMontage.drafts[0],id=original.id;
 const t=point.start+.3;
 M.edit(p,lib,{action:'move',draftId:id,sectionId:s.id,start:t,manual:true,direction:1});
 const moved=p.memeMontage.drafts[0];assert.equal(moved.start,Math.round(t*30)/30);assert.equal(moved.length,original.length);assert.equal(moved.method,'manual');
 M.edit(p,lib,{action:'undo-position',draftId:id});assert.equal(p.memeMontage.drafts[0].start,original.start);
 M.edit(p,lib,{action:'redo-position',draftId:id});assert.equal(p.memeMontage.drafts[0].start,moved.start);
 const word=s.transcript.words.find(w=>w.start>moved.start+1);
 M.edit(p,lib,{action:'move',draftId:id,sectionId:s.id,start:word.start+.1,manual:true,direction:1});
 const fixed=p.memeMontage.drafts[0];assert.ok(fixed.start>=word.end);assert.ok(M.validDraft(s,fixed,lib[0]));
 assert.equal(M.plan(p,lib,plans(p)).positionHistory[id].undo.length,2);
 assert.ok(M.choices(p,lib,[],{draftId:id}).options.length>=0);
});

test('cambiar meme de un montaje anterior conserva una posición válida aunque cambie el detector',()=>{
 const s=part('a',phrases),p={sections:[s],memes:[]};
 M.edit(p,lib,{action:'add',sectionId:s.id,start:M.moments(s)[0].start,clipId:lib[0].id});
 const d=p.memeMontage.drafts[0];d.start+=.3;d.method='context-ai';
 const pos=d.start;assert.ok(M.validDraft(s,d,lib[0]));
 M.edit(p,lib,{action:'replace',draftId:d.id,clipId:lib[1].id});
 assert.equal(p.memeMontage.drafts[0].start,Math.round(pos*30)/30);
});
test('movimiento sin cambios no deshace la aprobación y eliminar limpia historial',()=>{
 const s=part('a',phrases),p={sections:[s],memes:[]};
 M.edit(p,lib,{action:'add',sectionId:s.id,start:M.moments(s)[0].start,clipId:lib[0].id});
 const d=p.memeMontage.drafts[0];s.steps={extras:{at:'x'}};s.approved={at:'x'};
 M.edit(p,lib,{action:'move',draftId:d.id,sectionId:s.id,start:d.start,manual:true});
 assert.ok(s.steps.extras&&s.approved);
 M.edit(p,lib,{action:'move',draftId:d.id,sectionId:s.id,start:d.start+.3,manual:true,direction:1});
 assert.ok(p.memeMontage.positionHistory[d.id]);M.edit(p,lib,{action:'remove',draftId:d.id});
 assert.equal(p.memeMontage.positionHistory[d.id],undefined);
});

test('selector persistente: tres opciones, ida y vuelta sin rechazo y posición intacta',()=>{
 const s=part('a',phrases),p={id:'p',sections:[s],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 const draft=p.memeMontage.drafts[0],original=draft.clipId,start=draft.start,id=draft.id;
 const result=M.quickOptions(p,lib,[],id);assert.equal(result.options.length,3);assert.ok(result.options.some(o=>o.clipId===original));
 assert.ok(result.options.every(o=>!p.memeMontage.drafts.some(d=>d.id!==id&&d.clipId===o.clipId)));
 draft.alternatives=result.options;const other=result.options.find(o=>o.clipId!==original).clipId;
 M.edit(p,lib,{action:'switch-option',draftId:id,clipId:other,expectedClipId:original,signature:result.point.signature});
 const next=p.memeMontage.drafts.find(d=>d.id===id);assert.equal(next.start,start);assert.equal(next.clipId,other);assert.equal(next.status,'draft');assert.equal(p.memeMontage.decisions.length,0);
 assert.deepEqual(M.quickOptions(p,lib,[],id).options.map(o=>o.clipId),result.options.map(o=>o.clipId));
 M.edit(p,lib,{action:'switch-option',draftId:id,clipId:original,expectedClipId:other});
 assert.equal(p.memeMontage.drafts.find(d=>d.id===id).clipId,original);
 assert.equal(p.memeMontage.drafts.find(d=>d.id===id).start,start);
 assert.throws(()=>M.edit(p,lib,{action:'switch-option',draftId:id,clipId:p.memeMontage.drafts[1].clipId}),/alternativa|usado/);
});
test('selector repara alternativas de un proyecto antiguo y nunca ofrece clips ocupados',()=>{
 const s=part('a',phrases),p={sections:[s],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 const d=p.memeMontage.drafts[0],occupied=p.memeMontage.drafts[1].clipId;
 d.alternatives=[{clipId:occupied},{clipId:d.clipId},{clipId:'missing'}];
 const opts=M.quickOptions(p,lib,[],d.id).options;assert.equal(opts.length,3);assert.ok(opts.every(o=>o.clipId!==occupied&&o.clipId!=='missing'));
});

test('selector no cuenta copias del mismo archivo como alternativas diferentes',()=>{
 const s=part('a',phrases),p={sections:[s],memes:[]};
 const library=lib.map(c=>({...c,contentHash:c.id}));
 M.edit(p,library,{action:'add',sectionId:s.id,start:M.moments(s)[0].start,clipId:library[0].id});
 const d=p.memeMontage.drafts[0],copies=Array.from({length:15},(_,i)=>({...library[0],id:'copy'+i,favorite:true}));
 const options=M.quickOptions(p,[...copies,...library],[],d.id).options;
 assert.equal(options.length,3);assert.ok(options.every(o=>!o.clipId.startsWith('copy')));
});

test('buscador contextual: filtros, páginas, alternativas distintas y elección reversible',()=>{
 const s=part('a',phrases),p={id:'p',sections:[s],memes:[]},library=lib.map((c,i)=>({...c,name:'Personaje '+i,contentHash:c.id,emotions:i===11?['celebracion']:c.emotions}));
 M.edit(p,library,{action:'add',sectionId:s.id,start:M.moments(s)[0].start,clipId:library[0].id});
 const d=p.memeMontage.drafts[0],original=d.clipId,start=d.start;
 const quick=M.quickOptions(p,library,[],d.id);d.alternatives=quick.options;
 const first=M.browse(p,library,[],{draftId:d.id,mode:'recommended'});assert.equal(first.options.length,3);
 const more=M.browse(p,library,[],{draftId:d.id,mode:'recommended',exclude:[...quick.options,...first.options].map(o=>o.clipId)});assert.ok(more.options.every(o=>!first.options.some(x=>x.clipId===o.clipId)&&!quick.options.some(x=>x.clipId===o.clipId)));
 const filtered=M.browse(p,library,[],{draftId:d.id,mode:'all',emotion:'celebracion'});assert.equal(filtered.total,1);assert.equal(filtered.options[0].clipId,library[11].id);
 const found=M.browse(p,library,[],{draftId:d.id,mode:'all',query:'Personaje 11'});assert.equal(found.options[0].clipId,library[11].id);
 const before=p.memeMontage.decisions.length;
 M.edit(p,library,{action:'choose-option',draftId:d.id,clipId:library[11].id,expectedClipId:original,signature:filtered.point.signature});
 const next=p.memeMontage.drafts[0];assert.equal(next.start,start);assert.equal(next.clipId,library[11].id);assert.ok(next.alternatives.some(o=>o.clipId===original));assert.equal(p.memeMontage.decisions.length,before);
 M.edit(p,library,{action:'switch-option',draftId:d.id,clipId:original});assert.equal(p.memeMontage.drafts[0].clipId,original);
});

test('probar y mover una alternativa no la confirma; aprobar registra únicamente la elección final',()=>{
 const s=part('a',phrases),p={id:'p',sections:[s],memes:[]};p.memeMontage=M.plan(p,lib,plans(p));
 const draft=p.memeMontage.drafts[0],id=draft.id,original=draft.clipId;
 draft.alternatives=M.quickOptions(p,lib,[],id).options;const alt=draft.alternatives.find(o=>o.clipId!==original).clipId;
 M.edit(p,lib,{action:'switch-option',draftId:id,clipId:alt});
 M.edit(p,lib,{action:'move',draftId:id,sectionId:s.id,start:draft.start+.3,manual:true,direction:1});
 assert.equal(p.memeMontage.drafts.find(d=>d.id===id).status,'draft');
 M.edit(p,lib,{action:'undo-position',draftId:id});assert.equal(p.memeMontage.drafts.find(d=>d.id===id).status,'draft');
 M.edit(p,lib,{action:'switch-option',draftId:id,clipId:original});
 const L=require('../backend/meme-learning.cjs');
 assert.ok(!L.decisionEvents(p).some(e=>['accepted','rejected'].includes(e.type)));
 M.edit(p,lib,{action:'approve',groupId:s.id});M.edit(p,lib,{action:'approve',groupId:s.id});
 const events=L.decisionEvents(p);assert.equal(events.filter(e=>e.type==='accepted'&&e.clipId===original).length,1);assert.ok(!events.some(e=>e.clipId===alt&&['accepted','rejected'].includes(e.type)));
});
test('otras recomendaciones excluyen las copias de opciones anteriores y conflictos se detectan',()=>{
 const s=part('a',phrases),p={id:'p',sections:[s],memes:[]},library=lib.map(c=>({...c,contentHash:c.id}));p.memeMontage=M.plan(p,library,plans(p));
 const d=p.memeMontage.drafts[0],first=M.browse(p,library,[],{draftId:d.id,mode:'recommended'}).options[0],source=library.find(c=>c.id===first.clipId),alias={...source,id:'alias',name:'Alias'};
 const more=M.browse(p,[...library,alias],[],{draftId:d.id,mode:'recommended',exclude:[first.clipId]});
 assert.ok(!more.options.some(o=>o.clipId===first.clipId||o.clipId===alias.id));
 const duplicate={...p.memeMontage.drafts[1],clipId:d.clipId};
 p.memeMontage.drafts[1]=duplicate;M.refreshCoverage(p,library);
 assert.ok(p.memeMontage.conflictingDraftIds.includes(duplicate.id));assert.ok(!p.memeMontage.validDraftIds.includes(duplicate.id));
});
