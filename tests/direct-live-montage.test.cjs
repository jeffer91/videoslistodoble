'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),M=require('../renderer/direct-live-montage.js');
test('inserción virtual conserva la narración y suma duración al eje compartido',()=>{
 const t=M.build([{start:0,end:8},{start:10,end:20}],[{id:'a',start:4,length:3},{id:'b',start:13,length:2}]);
 assert.equal(t.duration,23);assert.equal(t.at(5).kind,'meme');assert.equal(t.at(5).sourceTime,4);assert.equal(t.at(7).sourceTime,4);assert.equal(t.toOutput(13),16);assert.equal(t.at(15).kind,'meme');
 assert.deepEqual(t.intervals(2,6),[{start:2,end:4,sourceStart:2,sourceEnd:4},{start:7,end:9,sourceStart:4,sourceEnd:6}]);
 assert.equal(t.pieces.filter(x=>x.kind==='source').reduce((n,x)=>n+x.end-x.start,0),18);
});
test('orden y cortes: no agrega memes dentro de material eliminado ni duplica la misma frontera',()=>{
 const t=M.build([{start:0,end:5},{start:7,end:12}],[{id:'b',start:9,length:1},{id:'x',start:6,length:2},{id:'a',start:2,length:2},{id:'dupe',start:2,length:2}]);
 assert.deepEqual(t.memes.map(x=>x.draft.id),['a','b']);assert.equal(t.duration,13);assert.equal(t.at(7).sourceTime,7);
});

test('arrastrar dentro de la duración del propio meme no congela su posición',()=>{
 const ranges=[{start:0,end:20}],drafts=[{id:'a',start:5,length:3},{id:'b',start:12,length:2}];
 assert.equal(M.dragTarget(ranges,drafts,'a',.5),5.5);
 assert.equal(M.dragTarget(ranges,drafts,'a',-.5),4.5);
 assert.equal(M.dragTarget(ranges,drafts,'a',10),13);
});
