'use strict';

// El proceso principal es el único responsable de comprobar y descargar versiones.
function createUpdates({ installed, supported, getUpdater, confirmInstall = async () => false, blocked = () => '' }) {
  const state = { installed, available: '', status: supported ? 'sin comprobar' : 'disponible en una instalación publicada', message: '', percent: 0 };
  let updater, pending = null;
  const snapshot = () => ({ ...state, busy: Boolean(pending), supported });
  const fail = () => { state.status = 'sin conexión de actualización'; state.message = 'No se pudo comprobar o descargar la versión. Puedes seguir trabajando y volver a intentarlo.'; };
  function get() {
    if (!supported) throw Error('Las actualizaciones requieren el instalador de Windows');
    if (updater) return updater;
    updater = getUpdater();
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.on('checking-for-update', () => Object.assign(state, { status: 'buscando', message: '', percent: 0 }));
    updater.on('update-available', info => Object.assign(state, { status: 'actualización disponible', available: info.version, message: '' }));
    updater.on('update-not-available', () => Object.assign(state, { status: 'versión al día', available: '', message: 'Ya tienes la última versión.' }));
    updater.on('download-progress', info => Object.assign(state, { status: 'descargando', percent: Math.round(Math.max(0, Math.min(100, Number(info.percent) || 0))) }));
    updater.on('update-downloaded', info => Object.assign(state, { status: 'lista para instalar', available: info.version, percent: 100, message: 'Guarda tu trabajo antes de reiniciar.' }));
    updater.on('error', fail);
    return updater;
  }
  async function run(download = false, check = true) {
    if (pending) { await pending; return snapshot(); }
    if (state.status === 'lista para instalar') return snapshot();
    const u = get();
    pending = (async () => {
      try {
        if (check) await u.checkForUpdates();
        if (download && state.status === 'actualización disponible') {
          Object.assign(state, { status: 'descargando', percent: 0 });
          await u.downloadUpdate();
        }
      } catch { fail(); }
    })();
    try { await pending; } finally { pending = null; }
    return snapshot();
  }
  async function install() {
    if (pending || state.status !== 'lista para instalar') throw Error('Descarga primero la actualización');
    let reason = blocked();
    if (reason) throw Error(reason);
    if (!(await confirmInstall(state.available))) return false;
    reason = blocked();
    if (reason) throw Error(reason);
    get().quitAndInstall(false, true);
    return true;
  }
  return { status: snapshot, check: () => run(), refresh: () => run(true), download: () => run(true, false), install };
}
module.exports = { createUpdates };
