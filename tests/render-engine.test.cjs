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

test('fuentes fijas finitas a 30 fps y ruta independiente sin filtro loop',()=>{
 const args=['-i','fondo.png','-ss','38.4','-i','toma.mp4','-i','foto.png','-filter_complex','[0:v]loop=loop=-1:size=1:start=0,setpts=N/30/TB[b];[2:v]scale=800:800,loop=loop=-1:size=1:start=0,setpts=N/30/TB[p];[b][p]overlay[v]','-map','[v]'];
 const normal=E.boundedGraph(args,150);
 assert.ok(normal[normal.indexOf('-filter_complex')+1].includes('loop=loop=180:size=1:start=0,settb=expr=1/30,setpts=N'));
 assert.ok(!normal.join(' ').includes('loop=loop=-1'));
 const alt=E.boundedGraph(args,150,true);
 assert.equal(alt.filter(x=>x==='-loop').length,2);
 assert.ok(!alt[alt.indexOf('-filter_complex')+1].includes('loop=loop='));
 assert.equal(alt[alt.indexOf('toma.mp4')-1],'-i');
 assert.equal(alt[alt.indexOf('toma.mp4')-2],'38.4');
 assert.ok(!E.verified({width:1920,height:1080,frames:149,duration:5,hasAudio:false},150,[1920,1080]));
});
test('bloqueo recupera con entradas finitas, mismo codificador y verifica el resultado',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'render-recovery-'));
 try{
  const args=['-i','foto.png','-filter_complex','[0:v]loop=loop=-1:size=1:start=0,setpts=N/30/TB[out]','-map','[out]','-frames:v','30','-c:v','libx264','-preset','veryfast','-crf','20'];
  const commands=[];let retries=0;
  const media={toolPath:()=> 'ffmpeg',command:async(exe,a)=>{commands.push(a);if(commands.length===1)throw Object.assign(Error('sin avance'),{code:'MEDIA_STALLED'});fs.writeFileSync(a.at(-1),'resultado');},probe:async()=>({width:1920,height:1080,duration:1,frames:30,hasAudio:false})};
  await E.encode({root,temp:root,media,signal:new AbortController().signal,quality:'final',engine:E.profile('nvidia','h264_nvenc')},args,path.join(root,'video.mp4'),30,[1920,1080],()=>{},()=>retries++);
  assert.equal(retries,1);assert.equal(commands.length,2);assert.ok(commands.every(a=>a.includes('h264_nvenc')));assert.ok(commands[1].includes('-loop'));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('cola continua no espera al tramo más lento para ocupar el hueco',async()=>{
 const started=[];let release;
 const slow=new Promise(r=>release=r);
 const pending=E.batch([0,1,2],2,async n=>{started.push(n);if(n===0)await slow;return n;});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(started,[0,1,2]);
 release();assert.deepEqual(await pending,[0,1,2]);
});
test('concurrencia adaptativa prueba más procesos y retrocede si baja el rendimiento',()=>{
 let t=0,total=0,idle=0;
 const cpu=()=>({total,idle});
 const s=E.createScheduler({workers:2,maxWorkers:4},{now:()=>t,free:()=>16*1024**3,cpu});
 function window(n){s.begin();for(let i=0;i<4;i++){t+=4000;total+=100;idle+=40;s.record(n,false);}}
 window(100);assert.equal(s.limit(),3);
 window(60);assert.equal(s.limit(),2);
 window(200);assert.equal(s.limit(),2);
 s.retry();assert.equal(s.limit(),1);
});
test('los tramos reutilizados no aumentan automáticamente la concurrencia',()=>{
 let t=0;
 const s=E.createScheduler({workers:2,maxWorkers:4},{now:()=>t,free:()=>16*1024**3,cpu:()=>({total:t,idle:t/2})});
 s.begin();for(let i=0;i<10;i++){t+=3000;s.record(150,true);}assert.equal(s.limit(),2);
});
test('con GPU trabajan varios procesos y la memoria pone el límite',()=>{
 const old=[process.env.NODE_TEST_CONTEXT,process.env.RECORDS_TEST_ROOT,process.env.RECORDS_RENDER_TEST_MODE],gb=1024**3;
 for(const k of ['NODE_TEST_CONTEXT','RECORDS_TEST_ROOT','RECORDS_RENDER_TEST_MODE'])delete process.env[k];
 try{
  assert.equal(E.profile('auto','h264_nvenc',12,8*gb).workers,4);assert.equal(E.profile('auto','libx264',8,8*gb).workers,2);
  assert.equal(E.profile('auto','h264_nvenc',12,2.5*gb).workers,1);assert.equal(E.profile('safe','libx264',16,16*gb).maxWorkers,1);
 }finally{['NODE_TEST_CONTEXT','RECORDS_TEST_ROOT','RECORDS_RENDER_TEST_MODE'].forEach((k,i)=>{if(old[i]!==undefined)process.env[k]=old[i];});}
});
