'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../backend/direct-meme-timeline.cjs'),L=require('../renderer/direct-layout.js'),M=require('../backend/meme-montage.cjs');
const section={id:'s',title:'Test',take:{id:'take',duration:20},cuts:[{start:3,end:5}],transcript:{takeId:'take',words:[{start:1,end:2,text:'Hola'},{start:10,end:11,text:'Mundo'}]}};
const draft={id:'d',sectionId:'s',takeId:'take',signature:M.signature(section),start:8,length:3,clipId:'c'};
const clip={id:'c',kind:'meme',duration:3,emotions:['risa']};
test('inserta tres segundos sin eliminar fotogramas de narración, incluso después de cortes',()=>{
 const list=T.collect({sections:[section],memeMontage:{drafts:[draft]}},[clip]).get('s');
 assert.equal(list[0].baseFrame,180);
 const ranges=L.kept(section.cuts,20),parts=L.pieces(L.fill([],20),ranges),pieces=T.split(parts,list);
 assert.equal(pieces.filter(p=>p.part).reduce((n,p)=>n+p.part.frames,0),540);
 assert.equal(pieces.filter(p=>p.meme).reduce((n,p)=>n+p.meme.frames,0),90);
 assert.equal(T.shift(list,6),9);assert.equal(T.shift(list,5),5);assert.equal(T.beforeNext(list,5,3),1);
 assert.equal(pieces.find(p=>p.meme).baseFrame,180);
 const after=pieces[pieces.findIndex(p=>p.meme)+1].part;assert.equal(after.srcStart,8);
});
test('rechaza borradores de otra toma, duplicados o que interrumpen palabras',()=>{
 const project=d=>({sections:[section],memeMontage:{drafts:d}});
 assert.throws(()=>T.collect(project([{...draft,takeId:'otro'}]),[clip]));
 assert.throws(()=>T.collect(project([draft,{...draft,id:'d2',start:12}]),[clip]));
 assert.throws(()=>T.collect(project([{...draft,start:10.5}]),[clip]));
});
test('respeta rangos de audio y divide los formatos secundarios sin perder fotogramas',()=>{
 const chunks=[{srcStart:5,outStart:3,frames:150,offset:0},{srcStart:10,outStart:8,frames:150,offset:0}];
 const a=T.sliceChunks(chunks,3,3),b=T.sliceChunks(chunks,6,7);
 assert.equal(a.reduce((n,c)=>n+c.frames,0),90);assert.equal(b.reduce((n,c)=>n+c.frames,0),210);
 assert.equal(b[0].srcStart,8);
 assert.deepEqual(T.rangesOf([{srcStart:0,frames:90},{srcStart:5,frames:90},{srcStart:8,frames:60}]),[{start:0,frames:90},{start:5,frames:150}]);
});
test('SRT no se extiende dentro del meme',()=>{
 const srt=require('../backend/direct-captions.cjs').srt([{offset:0,duration:1,words:[{start:.8,end:.9,text:'Gol'}]},{offset:4,duration:1,words:[{start:.1,end:.2,text:'Sigue'}]}]);
 assert.match(srt,/00:00:01,000/);assert.match(srt,/00:00:04,100/);
});

test('un meme de la biblioteca usado como reacción antigua no puede repetirse como corte nuevo',()=>{
 const s={...section,reactions:[{kind:'meme',memeId:'own',start:1,enabled:true}]};
 const project={sections:[s],memes:[{id:'own',libraryId:clip.id}],memeMontage:{drafts:[draft]}};
 assert.throws(()=>T.collect(project,[clip]),/desactualizado/);
});
