'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tokens,groups,matchChapters,validate,stamp}=require('../backend/direct-final-chapters.cjs');
const phrase='crecio cerca del mar junto a sus hermanos y entrenaba cada tarde con sus amigos en la cancha del barrio y desde entonces soñaba con llegar a primera division';
const debut='firmo su primer contrato profesional cuando tenia dieciocho años y marco dos goles en el estadio ante miles de aficionados aquella noche inolvidable';
const gs=[{id:'a',title:'Inicio',texts:['inicio de una historia'],spoken:[]},{id:'b',title:'Infancia',texts:[phrase],spoken:[]},{id:'c',title:'Debut',texts:[debut],spoken:[]}];
const w=(s,at)=>tokens(s).map((text,i)=>({text,start:at+i*.4}));
test('recognizes section openings after added memes and independent timing shifts',()=>{
 const chapters=matchChapters(gs,[...w('meme de otro tema',20),...w(phrase,50),...w('un meme divertido',80),...w(debut,110)],150);
 assert.deepEqual(chapters.map(c=>c.start),[0,50,110]);
 assert.equal(validate(chapters,150).valid,false);
 assert.equal(validate(chapters.map(c=>({...c,confirmed:true})),150).text,'00:00 Inicio\n00:50 Infancia\n01:50 Debut');
});
test('missing section remains null, never invents a timestamp',()=>{
 const c=matchChapters(gs,w(debut,90),150);assert.equal(c[1].start,null);assert.equal(c[2].start,90);
});
test('subsections are grouped; order is preserved',()=>{
 const sections=[{id:'a',title:'Intro'},{id:'b1',part:{group:'b'},title:'Dos',text:'A'},{id:'b2',part:{group:'b'},title:'Dos',text:'B'}];
 assert.deepEqual(groups({sections}).map(x=>x.id),['a','b']);assert.deepEqual(groups({sections})[1].texts,['A','B']);
});
test('rejects short, unordered and unconfirmed chapters',()=>{
 const c=gs.map((g,i)=>({id:g.id,originalTitle:g.title,title:g.title,start:[0,8,7][i],confirmed:true}));
 assert.equal(validate(c,90).valid,false);assert.equal(stamp(3671),'1:01:11');
});
test('narrated title is only a reviewable candidate',()=>{
 const g=[gs[0],{...gs[1],title:'La infancia'}];
 const c=matchChapters(g,[...w('La infancia',42),...w(phrase,50)],100);
 assert.equal(c[1].start,42);assert.equal(c[1].confirmed,false);assert.match(c[1].method,/narrado/);
});
