'use strict';

// El proceso principal es el único responsable de comprobar y descargar versiones.
function createUpdates({ installed, supported, getUpdater, confirmInstall = async () => false, blocked = () => '', previousInstall = null, saveInstall = () => {}, installDownloaded = null }) {
  const state = { installed, available: '', status: supported ? 'sin comprobar' : 'disponible en una instalación publicada', message: '', percent: 0 };
  let updater, pending = null, installing = false, installTimer = null, downloadedFile = '';
  let lastInstall = previousInstall;
  const remember = record => { saveInstall(record); lastInstall = record; };
  if (lastInstall?.status === 'pending') {
    const versionParts = v => String(v).split('.').map(Number);
    const actual = versionParts(installed), target = versionParts(lastInstall.target);
    const order = actual.map((n, i) => n - target[i]).find(n => n !== 0) ?? 0;
    const verified = actual.length === 3 && target.length === 3 && [...actual, ...target].every(Number.isSafeInteger) && order >= 0;
    try { remember({ ...lastInstall, status: verified ? 'confirmed' : 'failed', actual: installed }); }
    catch { lastInstall = { ...lastInstall, status: verified ? 'confirmed' : 'failed', actual: installed }; }
  }
  const snapshot = () => ({ ...state, busy: Boolean(pending) || installing, supported, lastInstall });
  const fail = error => {
    const detail = String(error?.message || error || '').slice(0, 300);
    if (installing && state.status === 'instalando') {
      installing = false;
      clearTimeout(installTimer);
      Object.assign(state, { status: 'error de instalación', message: 'No se pudo instalar. Pulsa Actualizar para reintentar. ' + detail });
      try { remember({ ...lastInstall, status: 'failed', actual: installed, error: detail }); } catch { /* conservar el aviso de instalación */ }
      return;
    }
    Object.assign(state, { status: 'sin conexión de actualización', message: 'No se pudo comprobar o descargar la versión. Puedes seguir trabajando y volver a intentarlo. ' + detail });
  };
  function get() {
    if (!supported) throw Error('Las actualizaciones requieren el instalador de Windows');
    if (updater) return updater;
    updater = getUpdater();
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.autoRunAppAfterInstall = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.on('checking-for-update', () => Object.assign(state, { status: 'buscando', message: '', percent: 0 }));
    updater.on('update-available', info => { downloadedFile = ''; Object.assign(state, { status: 'actualización disponible', available: info.version, message: '' }); });
    updater.on('update-not-available', () => Object.assign(state, { status: 'versión al día', available: '', message: 'Ya tienes la última versión.' }));
    updater.on('download-progress', info => Object.assign(state, { status: 'descargando', percent: Math.round(Math.max(0, Math.min(100, Number(info.percent) || 0))) }));
    updater.on('update-downloaded', info => { if (info.downloadedFile) downloadedFile = info.downloadedFile; Object.assign(state, { status: 'lista para instalar', available: info.version, percent: 100, message: 'Guarda tu trabajo antes de reiniciar.' }); });
    updater.on('error', fail);
    return updater;
  }
  async function run(download = false, check = true) {
    if (installing) return snapshot();
    if (pending) {
      await pending;
      // Una comprobación sin descarga puede coincidir con un clic en Actualizar.
      if (download && state.status === 'actualización disponible') return run(true, false);
      return snapshot();
    }
    if (state.status === 'lista para instalar') return snapshot();
    const u = get();
    pending = (async () => {
      try {
        if (check) await u.checkForUpdates();
        if (download && state.status === 'actualización disponible') {
          Object.assign(state, { status: 'descargando', percent: 0 });
          const files = await u.downloadUpdate();
          if (Array.isArray(files)) downloadedFile = files.find(file => typeof file === 'string' && /\.exe$/i.test(file)) || downloadedFile;
        }
      } catch (error) { fail(error); }
    })();
    try { await pending; } finally { pending = null; }
    return snapshot();
  }
  async function install() {
    if (installing) return false;
    if (pending || state.status !== 'lista para instalar') throw Error('Descarga primero la actualización');
    let reason = blocked();
    if (reason) throw Error(reason);
    installing = true;
    try {
      if (!(await confirmInstall(state.available))) return false;
      reason = blocked();
      if (reason) throw Error(reason);
      remember({ status: 'pending', previous: installed, target: state.available, at: new Date().toISOString() });
      Object.assign(state, { status: 'instalando', message: 'Instalando la actualización y reiniciando automáticamente.' });
      // Si el instalador no consigue cerrar la app, no bloquear el botón indefinidamente.
      installTimer = setTimeout(() => fail(Error('Windows no cerró la aplicación para instalar la actualización.')), 30000);
      installTimer.unref?.();
      try {
        if (installDownloaded) {
          if (!downloadedFile) throw Error('No se encontró el instalador verificado.');
          await installDownloaded(downloadedFile, state.available);
        } else get().quitAndInstall(true, true);
      } catch (error) { fail(error); }
      if (state.status === 'error de instalación') throw Error(state.message);
      return true;
    } finally {
      if (state.status !== 'instalando') installing = false;
    }
  }
  return { status: snapshot, check: () => run(), refresh: () => run(true), download: () => run(true, false), install };
}
module.exports = { createUpdates };
