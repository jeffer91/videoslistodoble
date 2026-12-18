'use strict';
/**
 * Proceso exclusivo de grabación. La cámara se graba en una ventana oculta con su propio proceso: si la pantalla de
 * la app (teleprompter, listas, vistas previas) se queda ocupada, la grabación sigue sin perder imágenes.
 */
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
function create({ app, BrowserWindow, ipcMain, root, append, emit }) {
  let win = null, ready = null, next = 0, priority = false; const waiting = new Map();
  const mine = e => win && !win.isDestroyed() && e.sender === win.webContents;
  const fail = reason => { for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(Error(reason)); } waiting.clear(); };
  ipcMain.on('capture:reply', (e, r) => { if (!mine(e)) return; const w = waiting.get(r?.key); if (!w) return; waiting.delete(r.key); clearTimeout(w.timer); r.ok ? w.resolve(r.data) : w.reject(Error(r.error)); });
  ipcMain.on('capture:event', (e, d) => { if (mine(e)) emit({ ...d, kind: 'capture' }); });
  const guarded = fn => async (e, data) => { try { if (!mine(e)) throw Error('Origen no permitido'); return { ok: true, data: await fn(data || {}) }; } catch (error) { return { ok: false, error: String(error?.message || error).slice(0, 400) }; } };
  ipcMain.handle('capture:append', guarded(append));
  // El disco debe aguantar con holgura lo que escribe la grabación (unos 2 MB por segundo).
  ipcMain.handle('capture:disk', guarded(async () => {
    const dir = path.join(root, 'Temporales'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'prueba-disco-' + process.pid + '.bin'), began = Date.now(); let h;
    try { h = await fs.promises.open(file, 'w'); await h.write(Buffer.alloc(16 * 1024 * 1024, 7)); await h.sync(); } finally { await h?.close(); await fs.promises.rm(file, { force: true }); }
    return { mbps: Math.round(16000 / Math.max(1, Date.now() - began)) };
  }));
  function ensure() {
    if (win && !win.isDestroyed()) return ready;
    const made = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, title: 'Grabadora',
      webPreferences: { preload: path.join(__dirname, 'capture-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    win = made;
    made.webContents.on('render-process-gone', () => { if (win !== made) return; win = null; fail('El grabador se cerró'); emit({ kind: 'capture', type: 'ended', reason: 'El grabador se cerró' }); if (!made.isDestroyed()) made.destroy(); });
    made.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    ready = made.loadFile(path.join(__dirname, '..', 'renderer', 'capture.html'));
    return ready;
  }
  async function request(op, data = {}, ms = 60000) {
    if (op === 'close' && (!win || win.isDestroyed())) return true;
    await ensure(); if (!win) throw Error('El grabador no está disponible');
    return new Promise((resolve, reject) => {
      const key = ++next, timer = setTimeout(() => { waiting.delete(key); reject(Error('El grabador no respondió')); }, ms);
      waiting.set(key, { resolve, reject, timer }); win.webContents.send('capture:command', { key, op, data });
    });
  }
  /** Mientras se graba, Windows atiende primero a la cámara y al grabador que a otros programas. */
  function prioritize(active) {
    if (active === priority) return; priority = active;
    const P = os.constants.priority, me = win && !win.isDestroyed() ? win.webContents.getOSProcessId() : 0;
    let list = []; try { list = app.getAppMetrics(); } catch {}
    for (const p of list) if (p.pid === me || ['GPU', 'Browser', 'Utility'].includes(p.type)) { try { os.setPriority(p.pid, active ? p.pid === me ? P.PRIORITY_HIGH : P.PRIORITY_ABOVE_NORMAL : P.PRIORITY_NORMAL); } catch {} }
  }
  const owns = contents => Boolean(win && !win.isDestroyed() && contents === win.webContents);
  function destroy() { fail('Grabador cerrado'); const old = win; win = null; if (old && !old.isDestroyed()) old.destroy(); }
  return { request, prioritize, owns, destroy };
}
module.exports = { create };
