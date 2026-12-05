'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const A=require('../backend/direct-audio-cache.cjs');
test('la clave de mezcla cambia con la fuente, volumen o duración, no con la ruta de salida',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mix-key-'));
 try{
  const source=path.join(root,'voice.wav');fs.writeFileSync(source,'voz');
  const inputs=['-i',source],k=A.key(inputs,'volume=1',5);
  assert.equal(k,A.key(inputs,'volume=1',5));
  assert.notEqual(k,A.key(inputs,'volume=2',5));
  assert.notEqual(k,A.key(inputs,'volume=1',6));
  fs.writeFileSync(source,'voz distinta');
  assert.notEqual(k,A.key(inputs,'volume=1',5));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('la mezcla reutilizada debe tener audio y duración válida',async()=>{
 const media={probe:async()=>({hasAudio:true,duration:5})};
 assert.equal(await A.valid(media,'x',5),true);
 assert.equal(await A.valid(media,'x',6),false);
 assert.equal(await A.valid({probe:async()=>({hasAudio:false,duration:5})},'x',5),false);
});
