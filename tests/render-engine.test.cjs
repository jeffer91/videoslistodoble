'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const E=require('../backend/render-engine.cjs');
test('codificador mantiene los fotogramas y parámetros del contenedor',()=>{
 const args=['-i','a.mp4','-frames:v','90','-c:v','libx264','-preset','veryfast','-crf','20','-profile:v','high','-pix_fmt','yuv420p'];
 for(const codec of ['libx264','h264_nvenc','h264_qsv','h264_amf']){
  const r=E.encoderArgs(args,E.profile('auto',codec,16,10*1024**3),'final');
  assert.equal(r[r.indexOf('-c:v')+1],codec);assert.equal(r[r.indexOf('-frames:v')+1],'90');assert.ok(r.includes('yuv420p'));
 }
});
test('clave de caché depende de contenido, composición, resolución y codificador',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'render-key-'));
 try{
  const a=path.join(root,'a.png'),b=path.join(root,'b.png');fs.writeFileSync(a,'igual');fs.writeFileSync(b,'igual');
  const key=(file,codec='libx264',graph='null',size=[1920,1080])=>E.cacheKey(['-i',file,'-filter_complex',graph],root,codec,'final',size);
  assert.equal(key(a),key(b));assert.notEqual(key(a),key(a,'h264_nvenc'));assert.notEqual(key(a),key(a,'libx264','scale=1:1'));assert.notEqual(key(a),key(a,'libx264','null',[960,540]));
  fs.writeFileSync(b,'otra foto');assert.notEqual(key(a),key(b));
  fs.writeFileSync(path.join(root,'sub-0.ass'),'hola');fs.writeFileSync(path.join(root,'sub-1.ass'),'hola');
  assert.equal(key(a,'libx264','ass=sub-0.ass'),key(a,'libx264','ass=sub-1.ass'));
  assert.ok(E.verified({width:1920,height:1080,duration:3,hasAudio:false},90,[1920,1080]));
  assert.ok(!E.verified({width:1920,height:1080,duration:2,hasAudio:false},90,[1920,1080]));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('lotes conservan orden y esperan procesos activos incluso tras fallo',async()=>{
 let ended=false;
 assert.deepEqual(await E.batch([3,2,1],2,async n=>n*2),[6,4,2]);
 await assert.rejects(E.batch([1,2],2,async n=>{if(n===1)throw Error('fallo');await new Promise(r=>setTimeout(r,20));ended=true;}),/fallo/);
 assert.equal(ended,true);
});

test('reutilización real de archivo verificado e invalidación al modificar la fuente',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'render-reuse-'));
 try{
  const src=path.join(root,'source.png');fs.writeFileSync(src,'foto original');
  let runs=0;
  const media={toolPath:()=> 'ffmpeg',command:async(exe,args)=>{runs++;fs.writeFileSync(args.at(-1),'video'+runs);},probe:async()=>({width:1920,height:1080,duration:1,hasAudio:false})};
  const ctx={root,temp:root,media,signal:new AbortController().signal,quality:'final',engine:E.profile('safe'),cacheEnabled:true};
  const args=['-i',src,'-filter_complex','null','-frames:v','30','-c:v','libx264','-preset','veryfast','-crf','20'];
  // El entorno de pruebas puede tener menos de 3 GiB libres, no forzar que la caché crezca.
  if(E.freeDisk(root)!==null&&E.freeDisk(root)<3*1024**3)return;
  await E.encode(ctx,args,path.join(root,'a.mp4'),30,[1920,1080]);
  await E.encode(ctx,args,path.join(root,'b.mp4'),30,[1920,1080]);
  assert.equal(runs,1);assert.equal(ctx.engine.hits,1);
  fs.writeFileSync(src,'foto cambiada');
  await E.encode(ctx,args,path.join(root,'c.mp4'),30,[1920,1080]);
  assert.equal(runs,2);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
