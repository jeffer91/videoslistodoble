'use strict';
const {contextBridge,ipcRenderer,webUtils} = require('electron');
const allowed = new Set([
  'projects:list','projects:create','projects:get','projects:save','projects:delete',
  'scene:remove-border','scene:photo-clip','scene:animate','assets:import','assets:paste-image','assets:rename','assets:delete','assets:record','assets:import-logo','settings:get','settings:set',
  'global:list','global:import','global:paste','global:rename','global:delete','global:from-project','global:to-project',
  'templates:list','templates:import','templates:paste','templates:set-default','templates:rename','templates:delete',
  'music:import','media:analyze','media:metadata','media:waveform','media:preview','media:timeline','review:photos','review:status','review:rendered','review:export','render:short','render:weekly','render:cancel',
  'studio:flow','mobile:link','mobile:copy','mobile:record','weekly:list','weekly:create','weekly:get','weekly:save','system:open-path',
  'direct:call','semi:call','match:call','match-live:call'
]);
contextBridge.exposeInMainWorld('studio', {
  pathForFile: file => webUtils.getPathForFile(file),
  call: (name,args) => {
    if(!allowed.has(name)) return Promise.reject(new Error('Acción no permitida'));
    return ipcRenderer.invoke(name,args);
  },
  onProgress: callback => {
    if(typeof callback!=='function') return () => {};
    const cb = (_event,detail) => callback(detail);
    ipcRenderer.on('render:progress',cb);
    return () => ipcRenderer.removeListener('render:progress',cb);
  },
  // Avisos del live de ⚽ Partidos (transmisión a YouTube).
  onMatchProgress: callback => {
    if(typeof callback!=='function') return () => {};
    const cb = (_event,detail) => callback(detail);
    ipcRenderer.on('match:progress',cb);
    return () => ipcRenderer.removeListener('match:progress',cb);
  },
  // Progreso del apartado «Videos largos directos».
  onDirectProgress: callback => {
    if(typeof callback!=='function') return () => {};
    const cb = (_event,detail) => callback(detail);
    ipcRenderer.on('direct:progress',cb);
    return () => ipcRenderer.removeListener('direct:progress',cb);
  }
});
