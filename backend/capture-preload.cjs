'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('capture', {
  onCommand: fn => ipcRenderer.on('capture:command', async (_e, { key, op, data }) => {
    try { ipcRenderer.send('capture:reply', { key, ok: true, data: await fn(op, data || {}) }); }
    catch (error) { ipcRenderer.send('capture:reply', { key, ok: false, error: String(error?.message || error).slice(0, 400) }); }
  }),
  event: detail => ipcRenderer.send('capture:event', detail),
  append: async data => { const r = await ipcRenderer.invoke('capture:append', data); if (!r.ok) throw Error(r.error); return r.data; },
  disk: async () => { const r = await ipcRenderer.invoke('capture:disk'); if (!r.ok) throw Error(r.error); return r.data; }
});
