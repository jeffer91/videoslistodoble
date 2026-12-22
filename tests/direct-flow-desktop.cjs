'use strict';
/** Recorrido real de la app: Corte → Imágenes de todo el video → Edición → Exportar. `node tests/direct-flow-desktop.cjs [carpeta de capturas]` */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright'),ds=require('../backend/direct-store.cjs');
const shots=process.argv[2];
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'flujo-'));
 let p=ds.createProject(root,{title:'Harry Kane: la historia'});
 p=ds.importScript(root,{id:p.id,text:'SECCIÓN 01 · EL COMIENZO\n\nHarry Kane fue el gran goleador del Tottenham durante muchos años y la afición nunca dejó de cantar su nombre. Harry Kane salió después al Bayern y volvió a marcar desde el primer partido con una facilidad enorme para todos.\n\nSECCIÓN 02 · EL CAMBIO\n\nHarry Kane marcó 280 goles con el Tottenham. Harry Kane dejó el Tottenham y llegó al Bayern. Muchos candidatos, treinta elegidos y veinte alternativas quedaban en el camino de aquella temporada tan larga para el fútbol europeo.\n\nSECCIÓN 03 · EL FINAL\n\nHarry Kane ganó por fin con el Bayern y todos lo celebraron con él en la ciudad durante varios días seguidos.'});
 const ffmpeg=require('ffmpeg-static');
 for(const s of p.sections){const f='Tomas/t-'+s.id+'.mp4';cp.execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=s=1280x720:r=30:d=20','-f','lavfi','-i','sine=300:d=20','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',ds.resolveFile(root,p.id,f)]);
  s.take={id:'t-'+s.id,duration:20,original:f,master:f,width:1280,height:720,fps:30,recordedAt:new Date().toISOString()};}
 // Proyecto que conserva un plan de memes vacío: ya no se exigen y no debe impedir exportar.
 p.memeMontage={version:1,drafts:[],coverage:[],dismissed:[],decisions:[],exceptions:{}};
 ds.write(root,p);const N=p.sections.length;
 const web=await require('./fake-image-web.cjs').start();
 const app=await electron.launch({args:[path.join(__dirname,'..'),'--no-sandbox','--disable-gpu'],env:{...process.env,NODE_OPTIONS:'',RECORDS_PIPER:'off',RECORDS_TEST_ROOT:root,RECORDS_IMAGE_FAKE:web.base}});
 const page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('dialog',d=>d.accept());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewportSize({width:1680,height:950}).catch(()=>{});
 const shot=async n=>{if(shots){await page.waitForTimeout(600);await page.screenshot({path:path.join(shots,n+'.png')});}};
 const tab=id=>page.locator('.dl-tabs [data-tab="'+id+'"]'),active=async id=>page.waitForFunction(id=>window.DirectLong.state.tab===id,id),idle=()=>page.waitForFunction(()=>!window.DirectReview.busy(),null,{timeout:180000});
 const state=f=>page.evaluate(f);
 try{
  await page.getByRole('button',{name:'Videos largos directos',exact:true}).click();await page.getByRole('button',{name:'Abrir'}).first().click();
  await active('corte');assert.deepEqual(await page.locator('.dl-tabs [data-tab]').evaluateAll(x=>x.map(e=>e.dataset.tab)),['guion','grabacion','corte','imagenes','edicion','exportar','ia']);
  await page.locator('.rv-voice').waitFor();await shot('1-corte');
  // Sin el corte terminado no se buscan imágenes.
  await tab('imagenes').click();await page.getByText('Primero termina el corte').waitFor();await page.getByRole('button',{name:'Ir a Corte'}).click();
  for(let i=0;i<N;i++){await idle();const before=await state(()=>window.DirectLong.state.project.sections.filter(s=>s.steps.limpiar).length);await page.locator('[data-dl="rv-approve"]').click();await page.waitForFunction(n=>window.DirectLong.state.project.sections.filter(s=>s.steps.limpiar).length===n,before+1);}
  await active('imagenes');await page.locator('#rv-images [data-dl="rv-visual-all"]').waitFor();await shot('2-imagenes-antes');
  // Guía escrita por cualquier IA: copiar prompt → pegar respuesta.
  await page.locator('[data-dl="rv-guide-copy"]').click();await page.getByText(/Prompt copiado/).waitFor();
  const prompt=await app.evaluate(({clipboard})=>clipboard.readText()),codes=[...new Set([...prompt.matchAll(/^(P\d\d_\d\d) \|/gm)].map(m=>m[1]))];assert.ok(codes.length>=3);
  await app.evaluate(({clipboard},x)=>clipboard.writeText(x),'Aquí tienes:\n```json\n'+JSON.stringify(Object.fromEntries(codes.map((c,i)=>[c,{buscar:'Harry Kane '+['gol','Bayern','Tottenham','celebración','entrenamiento'][i%5]+' '+i,sujeto:['Harry Kane'],evitar:[]}])))+'\n```');
  await page.locator('[data-dl="rv-guide-paste"]').click();await page.getByText(/ya tienen su búsqueda/).waitFor();await shot('2b-guia');
  await page.locator('[data-dl="rv-visual-all"]').click();await page.waitForTimeout(500);await idle();await page.waitForFunction(()=>document.querySelector('.rv-images header h2')?.textContent.includes('momentos'));await shot('3-imagenes-despues');
  const withPhoto=await state(()=>window.DirectLong.state.project.sections.map(s=>s.layouts.filter(l=>l.imageId).length));assert.ok(withPhoto.every(n=>n>0),'todas las partes reciben fotos: '+withPhoto);
  // Comprobador: se ve la foto, suena ese momento y nada cambia hasta quitarla.
  const all=()=>state(()=>JSON.stringify(window.DirectLong.state.project.sections.map(s=>s.layouts.map(l=>l.imageId)))),before=await all();
  await page.locator('[data-dl="rv-check-open"]').click();await page.locator('[data-dl="rv-check-mode"][data-mode="todas"]').first().click();await page.locator('.rv-check img').waitFor();
  await page.waitForFunction(()=>document.getElementById('rv-check-play')?.textContent.includes('Detener'));await shot('3b-comprobador');
  await page.waitForFunction(()=>document.getElementById('rv-check-play')?.textContent.includes('Escuchar'),null,{timeout:30000}); // se detiene solo al terminar la frase
  await page.locator('[data-dl="rv-check-next"]').click();await page.locator('[data-dl="rv-check-prev"]').click();assert.equal(await all(),before,'mirar no cambia nada');
  const src=await page.locator('.rv-check img').getAttribute('src');await page.locator('[data-dl="rv-check-reject"]').click();await page.getByText('Foto nueva: mírala').waitFor();await idle();assert.notEqual(await page.locator('.rv-check img').getAttribute('src'),src);await shot('3c-foto-nueva');
  await page.locator('[data-dl="rv-check-accept"]').click();await page.getByText(/^2 de /).waitFor();await page.locator('[data-dl="rv-check-prev"]').click();await page.getByText('✓ Ya la aprobaste').waitFor();
  await page.locator('[data-dl="rv-check-next"]').click();await page.locator('[data-dl="rv-check-ai"]').click();await page.getByText('Ilustración colocada').waitFor();await idle();await page.locator('.rv-check img').waitFor();await shot('3d-ilustracion');
  await page.locator('[data-dl="rv-check-close"]').click();await page.locator('.rv-allparts').waitFor();
  await tab('edicion').click();await page.locator('#rv-wave .rv-blk-img').first().waitFor();await shot('4-edicion');
  assert.equal(await page.locator('#rv-panel img').count(),0,'las fotos ya no se repiten en un panel');
  // ✕: otra foto en el mismo lugar. Hueco: se toca y ofrece opciones.
  const ids=()=>state(()=>window.DirectLong.state.project.sections[0].layouts.filter(l=>l.imageId).map(l=>[l.start,l.imageId]));
  const was=await ids();await page.locator('#rv-wave .rv-blk-x').first().click();await page.waitForFunction(id=>!window.DirectLong.state.project.sections[0].layouts.some(l=>l.imageId===id),was[0][1]);await idle();
  const now=await ids();assert.equal(now[0][0],was[0][0]);assert.notEqual(now[0][1],was[0][1]);
  await page.locator('#rv-wave .rv-blk-img').first().click();await page.locator('[data-dl="wv-lays"]').click();assert.ok(await page.locator('.rv-pg').count()>=13);await page.locator('[data-dl="rv-img-more"]').click();await shot('5-edicion-opciones');await page.locator('[data-dl="rv-img-more"]').click();await page.locator('[data-dl="wv-lays"]').click();
  await page.locator('[data-dl="wv-noimg"]').click();await page.locator('.rv-cam-choice').waitFor();await shot('5b-solo-camara');
  // «Solo cámara» se puede deshacer tocando el espacio: vuelve a ser un hueco.
  await page.locator('.rv-cam-choice').click();await page.locator('.rv-plan-pending').waitFor();await page.locator('.rv-plan-pending').click();await page.locator('[data-dl="rv-visual-slot"]').click();await page.waitForTimeout(500);await idle();await page.locator('.rv-plan-pending').waitFor({state:'detached'});
  // Crear con IA desde Edición: prompt de esta parte o de todo el video, y subir las imágenes ahí mismo.
  // Con «crear ilustración» apagado se conserva el camino manual: prompt y ZIP.
  const holes=await page.evaluate(async()=>{const D=window.DirectLong,id=D.state.project.id;await D.call('ai.options',{animeEnabled:false});const x=(await D.call('images.check',{id})).items.filter(i=>i.imageId),a=x[0],b=x.find(i=>i.sectionId!==a.sectionId);for(const i of [a,b])D.state.project=(await D.call('images.check.ai',{id,sectionId:i.sectionId,order:i.order})).project;D.render();return [a.code,b.code];});
  assert.equal(await page.locator('.rv-aipack').count(),2);await shot('5c-crear-con-ia');
  await page.locator('[data-dl="rv-pack-prompt"][data-id]').click();await page.getByText(/Prompt copiado · P01 · 1 imagen/).waitFor();
  await page.locator('[data-dl="rv-pack-view"][data-all]').click();await page.locator('#rv-prompt').waitFor();await shot('5d-prompt-global');
  const whole=await page.locator('#rv-prompt textarea').inputValue();for(const h of holes)assert.ok(whole.includes(h+'.jpg'),h);assert.ok(!/YA DISPONIBLE/.test(whole));assert.match(whole,/TOTAL PENDIENTES: 2/);
  await page.locator('#rv-prompt [data-dl="rv-pack-prompt"]').click();await page.getByText(/Prompt copiado · Todo el video · 2 imágenes/).waitFor();assert.equal((await app.evaluate(({clipboard})=>clipboard.readText())).replace(/\r/g,''),whole);
  const made=[];for(const [i,h] of holes.entries()){const f=path.join(root,h+'.jpg');await require('sharp')({create:{width:1600,height:900,channels:3,background:i?'#836':'#386'}}).jpeg().toFile(f);made.push(f);}
  await app.evaluate(({dialog},files)=>{dialog.showMessageBox=async()=>({response:1});dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},made);
  await page.locator('[data-dl="rv-pack-import"][data-all]').click();await page.getByText(/2 imágenes añadidas/).waitFor();await page.locator('[data-dl="rv-pack-prompt"][data-all][disabled]').waitFor();
  assert.equal(await state(()=>{const p=window.DirectLong.state.project;return p.sections.filter(s=>s.layouts.some(l=>p.images.find(i=>i.id===l.imageId)?.source?.slotOrigin==='import')).length;}),2,'cada imagen va a su parte');
  // Aprobar Imágenes → Extras → parte siguiente en Imágenes.
  await page.locator('[data-dl="rv-approve"]').click();await page.locator('.rv-steps3 [data-tab="extras"].active').waitFor();await shot('6-extras');
  await page.locator('[data-dl="rv-approve"]').click();await page.locator('.rv-steps3 [data-tab="imagenes"].active').waitFor();assert.ok(await state(()=>Boolean(window.DirectLong.state.project.sections[0].approved)));
  // Ir y volver entre pasos no pierde nada.
  await tab('corte').click();await page.locator('.rv-ok').waitFor();await tab('exportar').click();await page.getByRole('heading',{name:/Falta aprobar/}).waitFor();assert.equal(await page.locator('[data-dl="export"][data-quality="final"]').count(),0,'sin aprobar no se ofrece el MP4 final');
  await page.getByText('Ajustes de sonido y cartelas').click();await page.locator('#dl-narrator-voice').waitFor();await shot('7-exportar');await page.getByText('Ajustes de sonido y cartelas').click();
  for(const name of ['YouTube','TikTok y Facebook','Video']){await page.getByRole('tab',{name,exact:true}).click();assert.equal(await page.locator('.dl-exp-pane:visible').count(),1);if(name==='YouTube'){await page.locator('#dl-yt-title').waitFor();await shot('7b-youtube');}}
  // Aprobar lo que falta y exportar el MP4 definitivo, con el gráfico animado dentro.
  await tab('edicion').click();
  for(let i=0;i<12&&!(await state(()=>window.DirectLong.state.project.sections.every(s=>s.approved)));i++){await idle();const k=()=>state(()=>JSON.stringify(window.DirectLong.state.project.sections.map(s=>s.steps))),a=await k();await page.locator('[data-dl="rv-approve"]').click();for(let n=0;n<60&&await k()===a;n++)await page.waitForTimeout(250);}
  assert.ok(await state(()=>window.DirectLong.state.project.sections.every(s=>s.approved)),'todo aprobado');
  await tab('exportar').click();await page.getByRole('heading',{name:'Listo para exportar'}).waitFor();await shot('7c-listo');
  await page.locator('[data-dl="export"][data-quality="final"]').click();
  await page.waitForFunction(()=>window.DirectLong.state.project.exports.some(e=>e.quality==='final')||!window.DirectLong.state.exportBusy&&window.DirectLong.state.renderHistory.some(r=>r.status!=='running'),null,{timeout:900000});
  const out=await state(()=>({e:window.DirectLong.state.project.exports.at(-1),h:window.DirectLong.state.renderHistory[0]}));assert.ok(out.e,'exportación: '+JSON.stringify(out.h));
  const mp4=ds.resolveFile(root,p.id,out.e.file),info=await require('../backend/media.cjs').probe(mp4);assert.equal(info.width,1920);assert.equal(info.height,1080);assert.ok(info.duration>40);
  assert.ok(fs.readdirSync(path.join(root,'Recursos','Directos','Graficos','Relato')).some(x=>x.endsWith('.mp4')),'el gráfico entra animado');
  await page.getByRole('heading',{name:'Tu video está exportado'}).waitFor();await shot('8-exportado');if(shots)fs.copyFileSync(mp4,path.join(shots,'final.mp4'));
  assert.deepEqual(errors,[]);console.log('✓ flujo completo');
 }catch(error){console.error(error);console.error('errores de página:',errors);await page.screenshot({path:path.join(shots||root,'error.png')}).catch(()=>{});process.exitCode=1;}
 await app.close();web.close();fs.rmSync(root,{recursive:true,force:true});
})();
