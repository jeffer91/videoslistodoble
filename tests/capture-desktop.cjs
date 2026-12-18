'use strict';
/** La garantía de la grabación: la pantalla atascada no traba el video, y una traba real se detecta, se corta y se continúa. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright'),ds=require('../backend/direct-store.cjs');
const shots=process.argv[2];
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'captura-'));
 let p=ds.createProject(root,{title:'Captura sin trabas'});
 p=ds.importScript(root,{id:p.id,text:'SECCIÓN 01 · LA PRUEBA\n\nEsta es una narración de prueba para grabar sin que el video se trabe nunca. Seguimos hablando un poco más para tener varias frases. Y con esta frase terminamos la parte.'});
 const sw=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream=fps=30','--disable-gpu'];if(process.platform==='linux')sw.push('--no-sandbox');
 const exe=process.env.RECORDS_DESKTOP_EXECUTABLE;
 const app=await electron.launch({executablePath:exe,args:[...(exe?[]:[path.join(__dirname,'..')]),...sw],env:{...process.env,RECORDS_TEST_ROOT:root,RECORDS_PIPER:'off'}});
 const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(40000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const shot=async n=>{if(shots)await page.screenshot({path:path.join(shots,n+'.png')});};
 const sections=()=>page.evaluate(()=>window.DirectLong.state.project.sections);
 const recorder=()=>app.windows().find(w=>w.url().endsWith('capture.html'));
 try{
  await page.getByRole('button',{name:'Videos largos directos',exact:true}).click();await page.getByRole('button',{name:'Abrir'}).first().click();
  await page.evaluate(()=>{const D=window.DirectLong;return D.call('settings.save',{id:D.state.project.id,settings:{autopilot:{enabled:false},recording:{autoStop:false}}}).then(p=>{D.state.project=p;});});
  await page.locator('.dl-tabs [data-tab="grabacion"]').click();await page.getByRole('button',{name:'Activar cámara y micrófono'}).click();
  // Prueba automática: no se puede grabar hasta que pase.
  await page.getByText(/Probando/).waitFor();assert.equal(await page.locator('#dl-live [data-dl="rec-start"]').isEnabled(),false);
  await page.getByText(/✓ Listo: grabación fluida/).waitFor({timeout:60000});await shot('g1-prueba');
  const pids=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.webContents.getOSProcessId()));assert.equal(new Set(pids).size,2,'la grabadora tiene su propio proceso');
  // 1) La pantalla se atasca 2,5 s: el video no pierde nada.
  const start=async b=>{await page.locator(b).click();await page.getByText(/Guardando en disco/).waitFor({timeout:40000});};
  await start('#dl-live [data-dl="rec-start"]');await page.waitForTimeout(1500);
  await page.evaluate(()=>{const t=performance.now();while(performance.now()-t<2500);});await page.waitForTimeout(1500);await shot('g2-grabando');
  await page.getByRole('button',{name:'■ Terminar grabación'}).click();await page.locator('#dl-reviewbar').waitFor({state:'visible',timeout:60000});
  assert.equal(await page.getByRole('button',{name:'✓ Aprobar'}).isEnabled(),true,await page.locator('#dl-review-quality').innerText());
  await page.getByRole('button',{name:'Descartar y repetir'}).click();
  // 2) Una traba de verdad: se detiene sola, conserva lo bueno y deja listo el punto para seguir.
  await start('#dl-live [data-dl="rec-start"]');await page.waitForTimeout(4500);
  const began=Date.now();await recorder().evaluate(()=>{const t=performance.now();while(performance.now()-t<900);});
  await page.locator('#dl-splicebar').waitFor({state:'visible',timeout:40000});const reaction=Date.now()-began;await shot('g3-traba');
  assert.match(await page.locator('#dl-splice-info').innerText(),/Se conserva hasta 0:0[2-6]/);
  // 3) Se continúa desde ahí y la toma unida pasa la revisión estricta.
  await start('[data-dl="rec-splice-start"]');await page.waitForTimeout(3000);await page.getByRole('button',{name:'■ Terminar grabación'}).click();
  await page.getByText(/Toma unida de/).waitFor({timeout:90000});await page.waitForFunction(()=>!document.querySelector('[data-dl="rec-keep"]').disabled&&document.querySelector('#dl-review-quality').textContent.includes('Sin interrupciones'));
  await page.locator('[data-dl="rec-keep"]').click();await page.waitForFunction(()=>window.DirectLong.state.project.sections.some(s=>s.take));
  const take=(await sections()).find(s=>s.take).take;assert.equal(take.quality.ok,true);assert.equal(take.quality.issueCount,0);
  assert.deepEqual(errors,[]);console.log('✓ captura sin trabas · detectada y lista para seguir en '+(reaction/1000).toFixed(1)+' s');
 }catch(e){console.error(e);console.error('errores:',errors,await page.locator('#toast').innerText().catch(()=>''),'|',await page.locator('#dl-live').innerText().catch(()=>''),'|',await page.locator('#dl-pretest').innerText().catch(()=>''));await page.screenshot({path:path.join(shots||root,'error.png')}).catch(()=>{});process.exitCode=1;}
 await app.close();fs.rmSync(root,{recursive:true,force:true});
})();
