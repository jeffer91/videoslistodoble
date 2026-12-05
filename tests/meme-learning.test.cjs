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
