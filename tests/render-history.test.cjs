'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const direct = require('../backend/direct-store.cjs');
const history = require('../backend/render-history.cjs');
test('métricas: contador independiente, estimación inicial desconocida, avance y velocidad reales', () => {
  let t = 0; const m = history.createMetrics(() => t);
  assert.equal(m.snapshot().etaSeconds, null);
  t = 10000; m.update({stage:'video',workPercent:10,renderedFrames:300,message:'tramo'});
  t = 20000; const a = m.update({stage:'video',workPercent:20,renderedFrames:600,message:'tramo'});
  assert.equal(a.elapsedSeconds,20); assert.ok(a.etaSeconds>0); assert.equal(a.speed,1);
  t = 55000; assert.equal(m.snapshot().lastAdvanceSeconds,35);
  m.update({stage:'video',workPercent:20,renderedFrames:600,message:'tramo'});
  assert.equal(m.snapshot().lastAdvanceSeconds,35);
});
test('historial: éxito, error, cancelación, recuperación tras cierre y cierre del aviso', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'records-render-history-'));
  try {
    const project = direct.createProject(root,{title:'Prueba'}), id=project.id;
    let t=1700000000000;
    const start = () => history.begin(root,id,{title:'Prueba',format:'YouTube 1080p',now:()=>t});
    let j=start(); t+=2000; j.update({stage:'video',percent:12,message:'tramo'});
    assert.equal(history.list(root,id,j.id)[0].status,'running');
    const success=j.finish('completed',{files:[{file:'Exportaciones/video.mp4'}]});
    assert.equal(success.percent,100); assert.equal(success.elapsedSeconds,2);
    assert.equal(history.dismiss(root,id,j.id)[0].dismissed,true);
    j=start(); j.finish('error',{error:'FFmpeg falló'});
    j=start(); j.finish('cancelled');
    j=start(); assert.equal(history.list(root,id)[0].status,'interrupted'); j.finish('interrupted');
    const rows=history.list(root,id);
    assert.deepEqual(rows.map(r=>r.status),['interrupted','cancelled','error','completed']);
    assert.equal(rows[2].error,'FFmpeg falló');
    assert.equal(rows[3].files[0].file,'Exportaciones/video.mp4');
    assert.equal(direct.read(root,id).title,'Prueba');
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

test('no extrapola la introducción ni un único tramo a todo el video',()=>{let t=0;const m=history.createMetrics(()=>t);t=20000;m.update({stage:'video',totalFrames:6000,workPercent:8});assert.equal(m.snapshot().etaSeconds,null);t=40000;m.update({stage:'video',totalFrames:6000,workPercent:10,sampleKind:'section',progressKey:'1'});t=70000;m.update({stage:'video',totalFrames:6000,workPercent:13,sampleKind:'section',progressKey:'2'});assert.equal(m.snapshot().etaSeconds,null);t=110000;m.update({stage:'video',totalFrames:6000,workPercent:20,sampleKind:'section',progressKey:'3'});assert.ok(m.snapshot().etaSeconds>0);});

test('mezcla y escritura tienen estimaciones independientes de la composición',()=>{
 let t=0;const m=history.createMetrics(()=>t);
 t=10000;m.update({stage:'video',percent:20});t=20000;m.update({stage:'video',percent:40});
 assert.ok(m.snapshot().etaSeconds>0);
 t=600000;m.update({stage:'audio-prepare',percent:88,phaseFraction:0});assert.equal(m.snapshot().etaSeconds,null);
 t=620000;m.update({stage:'audio-prepare',percent:89,phaseFraction:1});assert.equal(m.snapshot().etaSeconds,null);
 m.update({stage:'audio',percent:89,phaseFraction:0});
 t=630000;m.update({stage:'audio',workPercent:92,phaseFraction:.5});
 assert.equal(m.snapshot().etaSeconds,10);assert.equal(m.snapshot().etaScope,'phase');
 t=640000;m.update({stage:'mux',percent:95,phaseFraction:0});assert.equal(m.snapshot().etaSeconds,null);
 t=650000;m.update({stage:'mux',workPercent:96.5,phaseFraction:.5});
 assert.equal(m.snapshot().etaSeconds,10);assert.equal(m.snapshot().etaScope,'total');
});
