'use strict';
const {app,BrowserWindow,ipcMain,dialog,shell,protocol,clipboard,safeStorage,Notification,powerSaveBlocker} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const ROOT = process.env.RECORDS_TEST_ROOT || (process.platform === 'win32' ? 'D:\\11-Records-Studio' : path.join(os.homedir(),'11-Records-Studio'));
const storagePaths = require('./backend/storage-paths.cjs');
let STORAGE_CONFIG = null;
let STORAGE_ERROR = null;
try { STORAGE_CONFIG = storagePaths.configure(app, ROOT); }
catch (error) { STORAGE_ERROR = error; }
if (!process.env.RECORDS_TEST_ROOT && !STORAGE_ERROR) {
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    try { STORAGE_CONFIG.migration = storagePaths.migrateLegacyUserData(STORAGE_CONFIG); }
    catch (error) { STORAGE_CONFIG.migration = { status: 'error', message: String(error?.message || error).slice(0, 300) }; }
  }
} else if (STORAGE_CONFIG && process.env.RECORDS_TEST_ROOT) {
  STORAGE_CONFIG.migration = { status: 'disabled' };
}
// Las rutas quedan fijadas antes de cargar módulos multimedia: os.tmpdir() y los procesos
// secundarios heredan TEMP/TMP dentro de la biblioteca del disco D.
const store = require('./backend/store.cjs');
const media = require('./backend/media.cjs');
const reviews = require('./backend/review.cjs');
const images = require('./backend/image-import.cjs');
const templates = require('./backend/templates.cjs');
const globalMedia = require('./backend/global-media.cjs');
const logos = require('./backend/logo.cjs');
const workflow = require('./backend/desktop-workflow.cjs');
const delivery = require('./backend/delivery.cjs');
const mobileRecording = require('./backend/mobile-recording.cjs');
const directLong = require('./backend/direct-long.cjs');
let win = null;
let activeJob = null;
let directCapture = false, recordingBlocker = null, captureWindow = null;
function prioritizeCapture(active) {
 directCapture = active;
 if (win && !win.isDestroyed()) { try { win.webContents.setBackgroundThrottling(!active); } catch {} }
 captureWindow?.prioritize(active);
 if (active && recordingBlocker === null) recordingBlocker = powerSaveBlocker.start('prevent-display-sleep');
 if (!active && recordingBlocker !== null) { if (powerSaveBlocker.isStarted(recordingBlocker)) powerSaveBlocker.stop(recordingBlocker); recordingBlocker = null; }
}
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
async function runMedia(operation){
 if(directCapture)throw Error('Grabación prioritaria activa');
 if(activeJob)throw Error('Hay otra operación multimedia en curso');
 const controller=new AbortController();
 activeJob=controller;
 try{return await operation(controller.signal)}
 finally{activeJob=null}
}
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{scheme:'records',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
function safeError(e){return String(e && e.message || e).slice(0,500)}
function assetUrl(projectId,assetId){return 'records://asset/'+encodeURIComponent(projectId)+'/'+encodeURIComponent(assetId)}
function broadcast(event){if(win&&!win.isDestroyed())win.webContents.send('render:progress',event)}
function register(channel, fn){ipcMain.handle(channel,async (_e,data)=>{try{return {ok:true,data:await fn(data||{})}}catch(err){return {ok:false,error:safeError(err)}}})}
const APP_ICON=path.join(__dirname,'assets','app-icon.png');
function openWindow(){
  win = new BrowserWindow({width:1370,height:900,minWidth:1000,minHeight:700,title:'11 Récords Studio',
    icon:APP_ICON,backgroundColor:'#0a110e',webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
  win.removeMenu();
  win.loadFile(path.join(__dirname,'renderer','index.html'));
  win.on('closed',()=>captureWindow?.destroy()); // la grabadora oculta no debe dejar la app abierta
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('file://'))e.preventDefault()});
}
app.whenReady().then(()=>{
  if(STORAGE_ERROR){dialog.showErrorBox('No se pudo configurar el almacenamiento','No se pudieron redirigir los datos, la caché y los temporales a '+ROOT+': '+safeError(STORAGE_ERROR)+'\nLa aplicación se cerrará para evitar seguir escribiendo en el disco del sistema.');app.quit();return}
  try{store.ensureRoot(ROOT)}catch(e){dialog.showErrorBox('Disco de proyectos no disponible','No se pudo preparar la biblioteca en '+ROOT+': '+safeError(e)+'\nEn Windows es obligatorio disponer del disco D.');app.quit();return}
  protocol.handle('records',async request=>{
    try{
      const u=new URL(request.url);
      if(u.hostname==='section-photo'){
        const file=require('./backend/section-photos.cjs').file(ROOT,...u.pathname.slice(1).split('/'));
        const data=u.search==='?thumb'?await require('sharp')(file).resize(160,100,{fit:'inside'}).jpeg().toBuffer():await fs.promises.readFile(file);
        return new Response(data,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=86400'}});
      }
      if(u.hostname==='direct')return directLong.serve(ROOT,request,u);
      if(['preview','review','output','rendered','take','thumbnail','audio-sample'].includes(u.hostname)){
        const pieces=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
        let file;
        if(u.hostname==='take'){
          const item=require('./backend/production.cjs').listTakes(ROOT).find(t=>t.id===pieces[0]);
          if(pieces.length!==1||!item)throw Error('Toma desconocida');
          file=path.join(ROOT,'Temporales','Tomas',item.id,'toma.webm');
        }else if(u.hostname==='thumbnail'){
          if(pieces.length!==4)throw Error('Miniatura desconocida');
          file=delivery.thumbnailPath(ROOT,{kind:pieces[0],id:pieces[1],file:pieces[2]},Number(pieces[3]));
          return require('electron').net.fetch(require('node:url').pathToFileURL(file).toString());
        }else if(u.hostname==='audio-sample'){
          if(pieces.length!==3)throw Error('Muestra de audio desconocida');
          file=require('./backend/voice-audio.cjs').samplePath(ROOT,pieces[0],pieces[1],pieces[2]);
        }else if(u.hostname==='output'){
          if(pieces.length!==3)throw Error('Exportación desconocida');
          file=delivery.resolveOutput(ROOT,{kind:pieces[0],id:pieces[1],file:pieces[2]});
        }else if(u.hostname==='rendered'){
          if(pieces.length!==3)throw Error('Vista previa desconocida');
          file=reviews.renderedPreview(ROOT,pieces[0],pieces[1],pieces[2]);
        }else if(u.hostname==='review'&&pieces.length===3&&typeof reviews.resolve==='function'){
          file=reviews.resolve(ROOT,pieces[0],pieces[1],pieces[2]);
        }else if(u.hostname==='preview'&&pieces.length===2){
          file=media.resolvePreview(ROOT,pieces[0],pieces[1],u.searchParams.get('v'));
        }else{throw Error('URL inválida para vista previa')}
        const stat=fs.statSync(file),total=stat.size;
        const range=request.headers.get('range');
        const match=range&&/^bytes=(\d*)-(\d*)$/.exec(range);
        let start=0,end=total-1,status=200;
        if(range){
          if(!match) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});
          if(match[1]===''&&match[2]!==''){
            const suffix=Number(match[2]);start=Math.max(0,total-suffix);
          }else{
            start=Number(match[1]);end=match[2]===''?total-1:Math.min(total-1,Number(match[2]));
          }
          if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=total||end<start)
            return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});
          status=206;
        }
        const stream=require('node:stream').Readable.toWeb(fs.createReadStream(file,{start,end}));
        const headers={'Content-Type':u.hostname==='take'?'video/webm':u.hostname==='audio-sample'?'audio/mp4':'video/mp4','Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'no-store'};
        if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+total;
        return new Response(stream,{status,headers});
      }
      if(u.hostname==='global-media'){
        const ids=u.pathname.split('/').filter(Boolean);
        if(ids.length!==1)throw Error('Ruta de recurso general inválida');
        const file=globalMedia.resolve(ROOT,decodeURIComponent(ids[0]));
        const {net}=require('electron');return net.fetch(require('node:url').pathToFileURL(file).toString());
      }
      if(u.hostname==='template'){
        const ids=u.pathname.split('/').filter(Boolean);
        if(ids.length!==1)throw Error('Ruta de plantilla inválida');
        const filename=templates.resolve(ROOT,decodeURIComponent(ids[0]));
        const {net}=require('electron');
        return net.fetch(require('node:url').pathToFileURL(filename).toString());
      }
      if(u.hostname==='settings'&&u.pathname==='/logo') { const settings=store.getSettings(ROOT);if(!settings.logo)throw Error('No hay logo');const {net}=require('electron');return net.fetch(require('node:url').pathToFileURL(await logos.normalize(ROOT,settings.logo)).toString()) }
      if(u.hostname!=='asset') throw Error('Host no permitido');
      const pieces=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if(pieces.length!==2)throw Error('Ruta inválida');
      const file=store.resolveAsset(ROOT,pieces[0],pieces[1]);
      const {net}=require('electron');
      return net.fetch(require('node:url').pathToFileURL(file).toString());
    }catch(e){return new Response('Not found',{status:404})}
  });
  register('projects:list',()=>store.listProjects(ROOT));
  register('projects:create',x=>store.createProject(ROOT,x));
  register('projects:get',x=>{const p=store.getProject(ROOT,x.id);return {...p,urls:Object.fromEntries((p.assets||[]).map(a=>[a.id,assetUrl(p.id,a.id)]))}});
  register('projects:save',x=>store.saveProject(ROOT,x));
  register('projects:delete',x=>store.deleteProject(ROOT,x.id));
  register('assets:import',async x=>{
    const imageTypes=images.IMAGE_EXTENSIONS.map(e=>e.slice(1));
    const videos=['mp4','mov','mkv','webm','avi'];
    const voice=x.kind==='voice',imagesOnly=x.kind==='image';
    const filters=voice
      ?[{name:'Videos de narración',extensions:videos}]
      :imagesOnly?[{name:'Solo imágenes',extensions:imageTypes}]
      :[{name:'Imágenes y videos',extensions:[...new Set([...imageTypes,...videos])]},
        {name:'Solo imágenes',extensions:imageTypes},
        {name:'Todos los archivos',extensions:['*']}];
    const selection=await dialog.showOpenDialog(win,{
      title:voice?'Importar narración':'Importar imágenes o videos',
      properties:x.single?['openFile']:['openFile','multiSelections'],filters
    });
    const files=[],errors=[];
    if(selection.canceled)return {files,errors};
    for(const source of selection.filePaths){
      try{
        const ext=path.extname(source).toLowerCase();
        if(voice&&!videos.includes(ext.slice(1)))throw Error('Para la narración selecciona un video');
        if(imagesOnly&&!images.IMAGE_SET.has(ext))throw Error('Selecciona una imagen para el fondo');
        if(!voice&&!images.IMAGE_SET.has(ext)&&!videos.includes(ext.slice(1)))
          throw Error('Selecciona un archivo de imagen o video');
        const item=images.IMAGE_SET.has(ext)
          ?await images.importImage(ROOT,x.projectId,source,store)
          :store.importAsset(ROOT,x.projectId,source);
        files.push(item);
      }catch(err){errors.push({name:path.basename(source),message:safeError(err)})}
    }
    return {files,errors};
  });
  register('scene:remove-border',x=>runMedia(signal=>require('./backend/drawing-border.cjs').repair(ROOT,x,signal)));
  register('scene:photo-clip',x=>runMedia(signal=>require('./backend/photo-clip.cjs').generate(ROOT,x,signal,async()=>app.isPackaged
    ? {exe:path.join(process.resourcesPath,'animation','records-animation.exe'),args:[]}
    : require('./backend/source-animation.cjs').sourceAnimation(__dirname,path.join(app.getPath('userData'),'motor-animacion'),signal))));
  register('scene:animate', async x => {
    const pick = await dialog.showOpenDialog(win, {title:'Elegir foto para animar', properties:['openFile'],
      filters:[{name:'Fotografías',extensions:['png','jpg','jpeg','webp','bmp']}]});
    if (pick.canceled) return null;
    return runMedia(async signal => {
      const runtime = app.isPackaged
        ? {exe:path.join(process.resourcesPath,'animation','records-animation.exe'), args:[]}
        : await require('./backend/source-animation.cjs').sourceAnimation(__dirname,
          path.join(app.getPath('userData'),'motor-animacion'), signal);
      return require('./backend/animation.cjs').animate(ROOT, {...x,source:pick.filePaths[0]},runtime,signal);
    });
  });
  register('music:import',async x=>{
    const selection=await dialog.showOpenDialog(win,{title:'Seleccionar música de fondo',
      properties:['openFile'],
      filters:[{name:'Audio musical',extensions:['mp3','wav','m4a','aac','ogg','flac']}]});
    if(selection.canceled||!selection.filePaths.length)return null;
    const source=selection.filePaths[0],ext=path.extname(source).toLowerCase();
    if(!['.mp3','.wav','.m4a','.aac','.ogg','.flac'].includes(ext))
      throw Error('Selecciona un archivo musical válido');
    return store.importAsset(ROOT,x.projectId,source);
  });
  register('assets:rename',x=>store.renameAsset(ROOT,x.projectId,x.assetId,x.name));
  register('assets:delete',x=>store.removeAsset(ROOT,x.projectId,x.assetId));
  register('global:list',()=>globalMedia.list(ROOT));
  register('global:import',async x=>{
    const exts=[...new Set([...images.IMAGE_EXTENSIONS.map(e=>e.slice(1)),'mp4','mov','mkv','webm','avi','mp3','wav','m4a','aac','ogg','flac'])];
    const result=await dialog.showOpenDialog(win,{title:'Importar a la biblioteca general',
      properties:['openFile','multiSelections'],filters:[{name:'Imágenes, videos y audio',extensions:exts},{name:'Todos',extensions:['*']}]});
    const files=[],errors=[];
    if(result.canceled)return {files,errors};
    for(const source of result.filePaths){try{files.push(await globalMedia.importFile(ROOT,source))}
      catch(e){errors.push({name:path.basename(source),message:safeError(e)})}}
    return {files,errors};
  });
  register('global:paste',()=>{
    const image=clipboard.readImage();
    if(image.isEmpty())throw Error('No hay una imagen copiada');
    return globalMedia.paste(ROOT,image.toPNG());
  });
  register('global:rename',x=>globalMedia.rename(ROOT,x.id,x.name));
  register('global:delete',x=>globalMedia.remove(ROOT,x.id));
  register('global:from-project',x=>globalMedia.importFile(ROOT,store.resolveAsset(ROOT,x.projectId,x.assetId),
    store.getProject(ROOT,x.projectId).assets.find(a=>a.id===x.assetId)?.name));
  register('global:to-project',x=>{
    const item=globalMedia.get(ROOT,x.id);
    return store.importGlobalAsset(ROOT,x.projectId,item.id,globalMedia.resolve(ROOT,x.id),item.name);
  });
  register('assets:paste-image',x=>{
    const picture=clipboard.readImage();
    if(picture.isEmpty())return null;
    return store.saveImageBuffer(ROOT,x.projectId,picture.toPNG());
  });
  register('assets:record',x=>store.saveRecording(ROOT,x.projectId,x.name,x.data));
  register('assets:import-logo',async()=>{
    const sel=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Logo',extensions:['png','webp','jpg','jpeg']}]});
    if(sel.canceled||!sel.filePaths.length)return null;
    return store.importLogo(ROOT,sel.filePaths[0]);
  });
  register('templates:list',()=>templates.list(ROOT));
  register('templates:import',async x=>{
    const format=x.format;
    if(!['short','wide'].includes(format))throw Error('Formato inválido');
    const imagesTypes=images.IMAGE_EXTENSIONS.map(e=>e.slice(1));
    const choice=await dialog.showOpenDialog(win,{
      title:format==='wide'?'Importar fondos para videos 16:9':'Importar fondos para Shorts 9:16',
      properties:['openFile','multiSelections'],
      filters:[{name:'Imágenes',extensions:imagesTypes},{name:'Todos los archivos',extensions:['*']}]
    });
    const files=[],errors=[];
    if(choice.canceled)return {files,errors};
    for(const file of choice.filePaths){
      try{files.push(await templates.importFile(ROOT,file,format))}
      catch(e){errors.push({name:path.basename(file),message:safeError(e)})}
    }
    return {files,errors};
  });
  register('templates:paste',async x=>{
    const picture=clipboard.readImage();
    if(picture.isEmpty())throw Error('Copia primero una imagen al portapapeles');
    return templates.pasteImage(ROOT,picture.toPNG(),x.format);
  });
  register('templates:set-default',x=>templates.setDefault(ROOT,x.format,x.id,store));
  register('templates:rename',x=>templates.rename(ROOT,x.id,x.name));
  register('templates:delete',x=>templates.remove(ROOT,x.id,store));
  register('settings:get',()=>store.getSettings(ROOT));
  register('settings:set',x=>store.saveSettings(ROOT,x));
  register('media:preview',x=>media.preparePreview(ROOT,x.projectId,x.assetId,x.force===true));
  register('media:timeline',x=>media.getPreviewTimeline(ROOT,x.projectId,x.scene));
  register('media:waveform',x=>media.waveform(store.resolveAsset(ROOT,x.projectId,x.assetId)));
  register('media:metadata',x=>media.probe(store.resolveAsset(ROOT,x.projectId,x.assetId)));
  register('media:analyze',x=>media.detectSilences(store.resolveAsset(ROOT,x.projectId,x.assetId),x.threshold));
  register('weekly:list',()=>store.listWeeks(ROOT));
  register('weekly:create',x=>store.createWeek(ROOT,x));
  register('weekly:get',x=>store.getWeek(ROOT,x.id));
  register('weekly:save',x=>store.saveWeek(ROOT,x));
  register('review:photos',x=>require('./backend/section-photos.cjs').handle(ROOT,x,dialog,win,clipboard));
  register('review:status',x=>reviews.inspect(ROOT,x.kind,x.id));
  register('review:rendered',x=>runMedia(async signal=>{
    const result=await reviews.exportApproved(ROOT,x.kind,x.id,x.hash,signal,broadcast,{preview:true});
    return {joins:result.joins,url:'records://rendered/'+x.kind+'/'+encodeURIComponent(x.id)+'/'+result.hash};
  }));
  mobileRecording.install({app,root:ROOT,register,safeStorage,clipboard});
  workflow.installWorkflow({app,shell,dialog,safeStorage,root:ROOT,window:()=>win,register,runMedia,send:broadcast,mediaBusy:()=>Boolean(activeJob)});
  // Apartado 3 · Videos largos directos (módulo independiente).
  // Motor de animación de fotos (lápiz, pintura, profundidad…) también para los videos largos.
  const animation=async signal=>app.isPackaged
    ? {exe:path.join(process.resourcesPath,'animation','records-animation.exe'),args:[]}
    : require('./backend/source-animation.cjs').sourceAnimation(__dirname,path.join(app.getPath('userData'),'motor-animacion'),signal);
  app.setAppUserModelId('com.records11.studio');
  const renderNotices = new Set();
  const direct = directLong.install({app,root:ROOT,register,dialog,shell,clipboard,safeStorage,window:()=>win,animation,externalBusy:()=>Boolean(activeJob),onCapture:prioritizeCapture,capture:(op,data,ms)=>captureWindow.request(op,data,ms),storageDiagnostics:()=>storagePaths.diagnostics(app,ROOT,process.env,STORAGE_CONFIG),notifyRender:result=>{
    if (!Notification.isSupported() || process.env.RECORDS_TEST_ROOT) return;
    const title = {completed:'Renderizado completado',error:'Error de renderizado',cancelled:'Renderizado cancelado',interrupted:'Renderizado interrumpido'}[result.status] || 'Renderizado';
    const notice = new Notification({title,icon:APP_ICON,body:result.title+' · '+result.format+(result.error?'\n'+result.error.slice(0,180):''),silent:false});
    renderNotices.add(notice);
    notice.on('click',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus()}});
    notice.once('close',()=>renderNotices.delete(notice));
    notice.once('failed',()=>renderNotices.delete(notice));
    notice.show();
  }});
  // Videos semilargos (4 minutos, uno al día): mismo motor, flujo propio.
  require('./backend/semi.cjs').install({root:ROOT,register,dialog,clipboard,shell,window:()=>win,direct,externalBusy:()=>Boolean(activeJob)});
  captureWindow=require('./backend/capture-window.cjs').create({app,BrowserWindow,ipcMain,root:ROOT,append:direct.appendCapture,emit:detail=>{if(win&&!win.isDestroyed())win.webContents.send('direct:progress',detail)}});
  app.on('render-process-gone', (_event, contents) => { if (win && !win.isDestroyed() && contents === win.webContents) direct.releaseCapture(); });
  app.on('before-quit',()=>prioritizeCapture(false));
  // Apartado ⚽ Partidos (lives de análisis post-partido).
  require('./backend/match.cjs').install({root:ROOT,register,clipboard,dialog,window:()=>win});
  require('./backend/match-studio.cjs').install({root:ROOT,register,clipboard,dialog,shell,safeStorage,window:()=>win});

  register('review:export',async x=>{
    if(directCapture)throw Error('Grabación prioritaria activa');
 if(activeJob)throw Error('Hay otra operación multimedia en curso');
    const controller=new AbortController();activeJob=controller;
    try{return await reviews.exportApproved(ROOT,x.kind,x.id,x.hash,controller.signal,broadcast)}
    finally{activeJob=null}
  });
  register('render:short',async x=>{
    if(activeJob)throw Error('Ya hay una exportación en curso');
    const ctrl=new AbortController();activeJob=ctrl;
    try{return await media.exportShort(ROOT,x.projectId,ctrl.signal,broadcast)}
    finally{activeJob=null}
  });
  register('render:weekly',async x=>{
    if(activeJob)throw Error('Ya hay una exportación en curso');
    const ctrl=new AbortController();activeJob=ctrl;
    try{return await media.exportWeekly(ROOT,x.id,ctrl.signal,broadcast)}
    finally{activeJob=null}
  });
  register('render:cancel',()=>{if(activeJob)activeJob.abort();return true});
  register('system:open-path',async x=>{
    const file=store.resolveManagedPath(ROOT,x.path);
    const error=await shell.openPath(file);if(error)throw Error(error);return true;
  });
  // Conceder acceso a cámara/micrófono solo desde una interacción en el editor local.
  const ses=require('electron').session.defaultSession;
  ses.setPermissionRequestHandler((webContents,permission,callback,details)=>{const local=webContents===win?.webContents&&details?.isMainFrame!==false&&(details?.requestingUrl||webContents.getURL()).endsWith('/renderer/index.html');const recorder=captureWindow?.owns(webContents)&&(details?.requestingUrl||webContents.getURL()).endsWith('/renderer/capture.html');callback((local||recorder)&&['media','audioCapture','videoCapture'].includes(permission))});
  openWindow();
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)openWindow()});
