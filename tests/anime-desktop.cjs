'use strict';
/** Recorrido real sin internet: un botón completa el video con ilustraciones y se exporta. `node tests/anime-desktop.cjs [capturas]` */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),http=require('node:http'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright'),ds=require('../backend/direct-store.cjs'),shots=process.argv[2];
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'anime-app-'));let p=ds.createProject(root,{title:'Carlos Tevez: del barrio a la gloria'});
 p=ds.importScript(root,{id:p.id,text:'SECCIÓN 01 · EL BARRIO\n\nCarlos Tevez de niño jugaba descalzo en un potrero de tierra. Su familia era humilde y el barrio lo veía correr cada tarde. Con 13 años ya soñaba con llegar a un estadio lleno.\n\nSECCIÓN 02 · LA GLORIA\n\nMarcó un golazo que nadie olvida en la final. Levantó la copa con sus compañeros y la hinchada cantó toda la noche. Después firmó un contrato de muchos millones y viajó en avión a otro país.'});
 for(const s of p.sections){const f='Tomas/t-'+s.id+'.mp4';cp.execFileSync(require('ffmpeg-static'),['-loglevel','error','-f','lavfi','-i','testsrc2=s=1280x720:r=30:d=18','-f','lavfi','-i','sine=300:d=18','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',ds.resolveFile(root,p.id,f)]);
  s.take={id:'t-'+s.id,duration:18,original:f,master:f,width:1280,height:720,fps:30,recordedAt:new Date().toISOString()};s.steps={...s.steps,limpiar:new Date().toISOString()};}
 ds.write(root,p);
 const web=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html'});r.end('<html></html>');});await new Promise(r=>web.listen(0,'127.0.0.1',r));
 const app=await electron.launch({args:[path.join(__dirname,'..'),'--no-sandbox','--disable-gpu'],env:{...process.env,NODE_OPTIONS:'',RECORDS_PIPER:'off',RECORDS_TEST_ROOT:root,RECORDS_IMAGE_FAKE:'http://127.0.0.1:'+web.address().port}});
 const page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('dialog',d=>d.accept());const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewportSize({width:1680,height:950}).catch(()=>{});
 const shot=async n=>{if(shots){await page.waitForTimeout(500);await page.screenshot({path:path.join(shots,n+'.png')});}},idle=()=>page.waitForFunction(()=>!window.DirectReview.busy(),null,{timeout:240000}),state=f=>page.evaluate(f),tab=id=>page.locator('.dl-tabs [data-tab="'+id+'"]');
 try{
  await page.getByRole('button',{name:'Videos largos directos',exact:true}).click();await page.getByRole('button',{name:'Abrir'}).first().click();await page.locator('.dl-tabs').waitFor();await tab('imagenes').click();
  await page.locator('[data-dl="rv-anime-open"]').waitFor();await shot('a1-imagenes');
  await page.locator('[data-dl="rv-anime-open"]').click();await page.locator('#rv-anime').waitFor();await page.locator('[data-dl="rv-anime-save"]').click();await page.getByText(/Pega los dos datos/).waitFor();
  await page.locator('[data-dl="rv-anime-sample"]').click();await page.locator('#rv-anime-out img').waitFor();await shot('a2-conectar');await page.locator('[data-dl="rv-anime-close"]').click();await page.locator('#rv-anime').waitFor({state:'detached'});
  await page.locator('[data-dl="rv-visual-all"]').click();await page.waitForFunction(()=>/Completando imágenes/.test(document.getElementById('rv-status')?.textContent||''),null,{timeout:180000});await shot('a3-progreso');await idle();
  await page.getByText(/Imágenes completas/).waitFor();await page.getByText(/Todo listo/).waitFor();await shot('a4-completo');
  const r=await state(()=>{const p=window.DirectLong.state.project;return p.sections.map(s=>s.layouts.filter(l=>l.imageId).map(l=>p.images.find(i=>i.id===l.imageId).source.recreation===true));});assert.ok(r.every(x=>x.length>=3&&x.some(Boolean)),JSON.stringify(r));
  await tab('edicion').click();await page.locator('#rv-wave .rv-blk-ai').first().waitFor();await page.locator('#rv-wave .rv-blk-img').first().click();await shot('a5-linea-de-tiempo');
  const ids=()=>state(()=>window.DirectLong.state.project.sections[0].layouts.filter(l=>l.imageId).map(l=>l.start.toFixed(2)+l.imageId)),was=await ids();
  await page.locator('[data-dl="wv-other"]').click();await page.waitForFunction(id=>!window.DirectLong.state.project.sections[0].layouts.some(l=>id.endsWith(l.imageId||'-')),was[0]);await page.waitForFunction(n=>window.DirectLong.state.project.sections[0].layouts.filter(l=>l.imageId).length===n,was.length,{timeout:60000});await page.getByText('Ilustración nueva colocada').waitFor();
  const now=await ids();assert.equal(now.length,was.length);assert.notEqual(now[0],was[0]);await shot('a6-cambiada');
  // Al volver a abrir la app sigue todo igual.
  const saved=ds.read(root,p.id);assert.equal(saved.sections[0].layouts.filter(l=>l.imageId).length,now.length);for(const i of saved.images)assert.ok(fs.existsSync(ds.resolveFile(root,p.id,i.file)));
  assert.deepEqual(errors,[]);console.log('OK: video completo sin internet');
 }catch(e){if(shots)await page.screenshot({path:path.join(shots,'a-error.png')}).catch(()=>{});console.error('ERRORES',errors);throw e;}finally{await app.close().catch(()=>{});web.close();try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
})().catch(e=>{console.error(e);process.exit(1);});
