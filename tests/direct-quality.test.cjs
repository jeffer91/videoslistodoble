'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Q = require('../backend/direct-quality.cjs');
const M = require('../backend/media.cjs');
const D = require('../backend/direct-store.cjs');
const store = require('../backend/store.cjs');

test('cadencia: ventanas locales detectan una ralentización aunque el promedio global sea bueno', () => {
  const scan = Q.createTimingScan();
  let n = 0;
  for (let t = 0; t < 120; t += t >= 50 && t < 53 ? 1/15 : 1/30) { scan.packet('video', t, 1/30); n++; }
  for (let t = 0; t < 120; t += .02) scan.packet('audio', t, .02);
  const r = scan.finish();
  assert.ok(r.fps > 29);
  assert.equal(r.frames, n);
  assert.ok(r.issues.some(i => i.kind === 'fps' && i.start >= 48));
  assert.equal(r.ok, false);
});
async function make(file, mode) {
  const v = mode === 'freeze' ? 'testsrc2=s=320x240:r=30:d=2' : 'testsrc2=s=320x240:r=30:d=4';
  const filters = mode === 'gap' ? ['-vf',"select='not(between(t,1,1.6))'",'-vsync','vfr'] : mode === 'freeze' ? ['-vf','tpad=stop_mode=clone:stop_duration=2'] : [];
  await M.command(M.toolPath('ffmpeg'), ['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',v,'-f','lavfi','-i','sine=f=330:d=4',...filters,'-c:v','libvpx','-threads','2','-c:a','libopus',file]);
}
test('toma nativa original: buena, pérdida localizada, congelamiento y rechazo sin tocar toma aprobada', { timeout: 180000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'direct-quality-'));
  try {
    store.ensureRoot(root);
    const p = D.createProject(root,{title:'Captura nativa'});
    const project = D.importScript(root,{id:p.id, mode:'replace',text:'SECCIÓN 1 · PRUEBA\nNarración para la prueba.'});
    const sectionId = project.sections[0].id;
    let accepted;
    for (const mode of ['good','gap','freeze']) {
      const file = path.join(root,mode+'.webm'); await make(file,mode);
      const draft = D.beginTake(root,{id:p.id,sectionId,native:true});
      const bytes = fs.readFileSync(file);
      // IPC binario, incluso con llamadas concurrentes, acepta los fragmentos en orden.
      const chunks = []; for (let i=0;i<bytes.length;i+=30000) chunks.push(bytes.subarray(i,i+30000));
      await Promise.all(chunks.map((chunk,sequence)=>D.appendTakeAsync(root,{id:p.id,takeId:draft.id,sequence,data:Uint8Array.from(chunk).buffer})));
      assert.deepEqual(fs.readFileSync(D.takeFile(root,p.id,draft.id)),bytes);
      assert.equal(await D.appendTakeAsync(root,{id:p.id,takeId:draft.id,sequence:0,data:chunks[0]}),chunks.length);
      const result = await D.inspectTake(root,{id:p.id,takeId:draft.id});
      if (mode === 'good') {
        assert.equal(result.quality.ok,true,JSON.stringify(result.quality));
        assert.equal(result.approvable,true);
        accepted = (await D.commitTake(root,{id:p.id,takeId:draft.id})).take;
        assert.equal(accepted.capture,'native-v1');
        const master = await D.prepareMaster(root,{id:p.id,sectionId});
        const square = await M.probe(D.resolveFile(root,p.id,master.master));
        assert.deepEqual([square.width,square.height,square.hasAudio],[1080,1080,true]);
      } else {
        assert.equal(result.approvable,false);
        assert.ok(result.quality.issues.some(i=>i.kind===(mode==='gap'?'hueco':'congelado')),JSON.stringify(result.quality));
        await assert.rejects(D.commitTake(root,{id:p.id,takeId:draft.id}),/No se aprobó/);
        assert.equal(D.read(root,p.id).sections[0].take.id,accepted.id);
        assert.ok(fs.existsSync(D.takeFile(root,p.id,draft.id)), 'El borrador queda recuperable');
      }
    }
    const report = await D.analyzeActive(root,{id:p.id,sectionId}); assert.equal(report.ok,true);
    const interrupted = D.beginTake(root,{id:p.id,sectionId,native:true});
    const good = fs.readFileSync(path.join(root,'good.webm'));
    await D.appendTakeAsync(root,{id:p.id,takeId:interrupted.id,sequence:0,data:good});
    D.markInterrupted(root,{id:p.id,takeId:interrupted.id,interrupted:'Disco atrasado'});
    const r = await D.inspectTake(root,{id:p.id,takeId:interrupted.id});
    assert.equal(r.approvable,false);
    assert.ok(r.quality.issues.some(i=>i.kind==='interrumpida'));
    // Se puede conservar el prefijo fluido y añadir una continuación nativa.
    const next = D.beginTake(root,{id:p.id,sectionId,native:true});
    await D.appendTakeAsync(root,{id:p.id,takeId:next.id,sequence:0,data:good});
    const joined = await D.joinTake(root,{id:p.id,source:{kind:'draft',takeId:interrupted.id},cut:2,takeId:next.id});
    const joinedInfo=await D.inspectTake(root,{id:p.id,takeId:joined.id});
    assert.equal(joinedInfo.approvable,true,JSON.stringify(joinedInfo.quality));
    assert.deepEqual([joinedInfo.width,joinedInfo.height],[1080,1080]);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
test('analiza paquetes más allá del límite de 250 kB de stdout (video largo)', { timeout: 120000 }, async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'direct-quality-long-'));
  try {
    const file=path.join(dir,'long.webm');
    await M.command(M.toolPath('ffmpeg'), ['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=s=96x64:r=30:d=180','-f','lavfi','-i','sine=f=200:d=180','-vf',"select='not(between(t,175,175.6))'",'-vsync','vfr','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-c:a','libopus',file]);
    const report=await Q.analyze(file,M,{duration:180});
    assert.ok(report.frames>5300,JSON.stringify(report));
    assert.ok(report.issues.some(i=>i.kind==='hueco'&&i.start>174));
    assert.equal(report.ok,false);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('reserva espera trabajo activo, mantiene máster en cola durante tomas y lo reanuda al liberar', { timeout: 120000 }, async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'direct-priority-'));
  const previous=process.env.RECORDS_TEST_ROOT;
  process.env.RECORDS_TEST_ROOT=root;
  try {
    store.ensureRoot(root);
    const handlers={}, events=[], power=[];
    let busy=true;
    const { install }=require('../backend/direct-long.cjs');
    install({ app:{},root,register:(name,fn)=>{handlers[name]=fn;},dialog:{},shell:{},clipboard:{},safeStorage:{isEncryptionAvailable:()=>false},
      window:()=>({isDestroyed:()=>false,webContents:{send:(_c,d)=>events.push(d)}}),externalBusy:()=>busy,onCapture:active=>power.push(active) });
    const call=(action,data={})=>handlers['direct:call']({action,data});
    const p=await call('create',{title:'Prioridad'});
    const project=await call('script.apply',{id:p.id,mode:'replace',text:'SECCIÓN 1 · PRUEBA\nTexto de prueba.'});
    const sectionId=project.sections[0].id;
    const reservation=call('capture.reserve');
    await assert.rejects(call('take.begin',{id:p.id,sectionId,native:true}),/no está preparada/);
    await assert.rejects(call('export.start',{id:p.id}),/Grabación prioritaria/);
    busy=false; await reservation;
    const file=path.join(root,'good.webm'); await make(file,'good');
    const draft=await call('take.begin',{id:p.id,sectionId,native:true});
    assert.equal(power.at(-1),true);
    await call('take.append',{id:p.id,takeId:draft.id,sequence:0,data:fs.readFileSync(file)});
    const info=await call('take.inspect',{id:p.id,takeId:draft.id});
    assert.ok(info.approvable,JSON.stringify(info.quality)); assert.equal(power.at(-1),false);
    await call('take.commit',{id:p.id,takeId:draft.id});
    assert.equal(D.read(root,p.id).sections[0].take.master,null);
    assert.equal(events.some(e=>e.kind==='master'&&e.state==='working'),false);
    await call('capture.release');
    const deadline=Date.now()+30000;
    while (!events.some(e=>e.kind==='master'&&['ready','error'].includes(e.state))&&Date.now()<deadline) await new Promise(r=>setTimeout(r,50));
    assert.ok(D.read(root,p.id).sections[0].take.master,JSON.stringify(events));
  } finally {
    if (previous===undefined) delete process.env.RECORDS_TEST_ROOT; else process.env.RECORDS_TEST_ROOT=previous;
    fs.rmSync(root,{recursive:true,force:true});
  }
});
