'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),P=require('../backend/meme-preview.cjs');
test('previsualización de memes solo admite pantalla completa o dividida, conserva voz',()=>{
 const cfg={start:0,duration:8,at:3,length:2,hasAudio:true,still:false,memeAudio:true};
 const full=P.graph({...cfg,split:false}),split=P.graph({...cfg,split:true});
 assert.match(full,/overlay=0:0:eof_action=pass/);assert.match(split,/overlay=480:0:eof_action=pass/);
 assert.match(split,/amix=inputs=2:duration=first/);assert.match(full,/\[voice\]/);
 assert.equal(P.fileFor('/root','../evil.mp4'),null);
});
