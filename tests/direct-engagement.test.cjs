'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),P=require('../renderer/direct-profiles.js'),L=require('../renderer/direct-layout.js'),A=require('../backend/direct-auto.cjs');
test('CTA naturales y catálogo real en el prompt, sin inventar listas',()=>{
 const guide=P.engagementGuide([{id:'PLtest123',title:'Fútbol ecuatoriano'}]).join('\n');assert.match(guide,/PLtest123/);assert.match(guide,/\[CTA: like\]/);assert.match(guide,/\[CTA: suscribir\]/);assert.match(P.engagementGuide([]).join('\n'),/Omite la marca TARJETA/);
 assert.equal(L.stripMarks('[TARJETA: PLtest123 | Fútbol ecuatoriano] Mira nuestra lista.').trim(),'Mira nuestra lista.');
});
test('tarjeta conserva el instante del montaje final, después de cortes y transiciones',()=>{
 const s={id:'s',text:'[TARJETA: PLtest123 | Fútbol ecuatoriano] Mira nuestra lista.',take:{id:'t',duration:10},cuts:[]};
 const cards=A.playlistCards([{kind:'transition',start:0,duration:4},{kind:'section',section:s,start:4,ranges:[{start:0,frames:300}]}]);assert.equal(cards.length,1);assert.equal(cards[0].id,'PLtest123');assert.equal(cards[0].time,4);assert.equal(cards[0].approximate,true);
});
test('CTA explícita suprime recordatorios periódicos de suscripción',()=>{
 const s={id:'s',text:'[CTA: suscribir] Suscríbete al canal. [CTA: like] Dale me gusta.',take:{id:'t',duration:600},cuts:[],ctas:[],ctaOff:[]};
 const p={settings:{cta:{enabled:true,reminders:true}},sections:[s]};
 const result=A.plannedCtas(p,{s:0}).s;assert.equal(result.filter(x=>x.type==='suscribir').length,1);assert.equal(result.filter(x=>x.type==='like').length,1);
});
