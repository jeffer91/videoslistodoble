'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),L=require('../backend/meme-learning.cjs');
test('rechazar un contexto no bloquea la misma emoción en otro tema',()=>{
 const a=L.context({quote:'Nadie esperaba el cambio de formato y cupos del torneo',emotion:'sorpresa'});
 const b=L.context({quote:'Increíble, nadie esperaba el golazo de la remontada',emotion:'sorpresa'});
 const c=L.context({quote:'Cambio inesperado de formato y cupos del torneo',emotion:'sorpresa'});
 const history=[{clipId:'m',type:'rejected',context:a}];
 assert.equal(L.feedback(history,'m',b).blocked,false);
 assert.equal(L.feedback(history,'m',c).blocked,true);
 history.push({clipId:'m',type:'accepted',context:c});
 assert.equal(L.feedback(history,'m',c).blocked,false);
 assert.ok(L.feedback(history,'m',c).boost>0);
});
test('una emoción aislada no equivale a contexto',()=>{assert.equal(L.similarity(L.context({quote:'Increíble',emotion:'sorpresa'}),L.context({quote:'Qué sorpresa',emotion:'sorpresa'})),0)});
test('buscador reconoce derrota y eliminación como contexto',()=>assert.ok(L.searchScore('derrota inesperada',{name:'Eliminados del torneo',emotions:['fracaso']})>0));

test('distingue quitar, sustituir, incorporar y mover sin rechazar el meme que se mueve',()=>{
 const a={clipId:'a',sectionId:'s',start:3,context:L.context({quote:'El gol absurdo del equipo y el error del arquero',emotion:'ironia'})};
 const b={...a,clipId:'b'},c={...b,start:9,context:L.context({quote:'La remontada histórica con un gol decisivo',emotion:'celebracion'})};
 const p={id:'p',memeMontage:{decisions:[{id:'1',type:'remove',before:a},{id:'2',type:'replace',before:a,after:b},{id:'3',type:'add',after:b},{id:'4',type:'move',before:b,after:c}]}};
 const events=L.decisionEvents(p);
 assert.equal(events.length,10);assert.equal(new Set(events.map(e=>e.key)).size,10);
 assert.ok(!events.some(e=>e.action==='move'&&e.type==='rejected'));
 assert.ok(L.placement(events,c.context)>0);
 assert.ok(events.some(e=>e.action==='remove'&&e.type==='placement-negative'));
});

test('mover una selección aún pendiente enseña ubicación pero no preferencia de clip',()=>{
 const cut={clipId:'x',sectionId:'s',start:2,context:L.context({quote:'El gol absurdo del equipo',emotion:'ironia'}),pendingChoice:true};
 const p={id:'p',memeMontage:{decisions:[{id:'m',type:'move',before:cut,after:{...cut,start:3}}]}};
 const events=L.decisionEvents(p);assert.equal(events.length,2);assert.ok(!events.some(e=>e.type==='accepted'||e.type==='rejected'));
});
