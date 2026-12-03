'use strict';
(() => {
  const button = document.getElementById('studio-update');
  const detail = document.getElementById('studio-update-status');
  const flow = async action => {
    const result = await window.studio.call('studio:flow', { action });
    if (!result.ok) throw Error(result.error || 'No se pudo actualizar');
    return result.data;
  };
  let state = null, clicking = false;
  function show(value) {
    if (value) state = value;
    if (!state) return;
    const ready = state.status === 'lista para instalar';
    const available = state.status === 'actualización disponible';
    const installing = state.status === 'instalando';
    button.disabled = clicking || state.busy || state.supported === false;
    button.textContent = installing ? 'Instalando…' : state.status === 'descargando' ? 'Descargando ' + state.percent + '%' :
      state.status === 'buscando' ? 'Buscando…' : ready ? 'Reiniciar e instalar' : 'Actualizar' + (available ? ' •' : '');
    button.classList.toggle('update-ready', ready || available);
    detail.textContent = 'v' + state.installed + (ready ? ' · v' + state.available + ' lista' :
      available ? ' · Nueva versión ' + state.available : ' · ' + state.status);
    if (state.lastInstall?.status === 'confirmed' && ['sin comprobar', 'versión al día'].includes(state.status)) {
      detail.textContent = 'v' + state.installed + ' · Actualización completada';
    } else if (state.lastInstall?.status === 'failed' && !installing && !state.busy) {
      detail.textContent += ' · No se confirmó v' + state.lastInstall.target;
    }
    button.title = state.message || detail.textContent;
  }
  async function poll() {
    try { show(await flow('updates.status')); } catch { /* el arranque puede no haber terminado */ }
  }
  async function install() {
    if (window.Recording?.busy?.() || window.DirectLong?.busy?.() ||
        window.MatchLive?.busy?.() || window.MatchLive?.state?.yt?.busy ||
        window.MobileRecording?.busy?.() || document.querySelector('dialog[open]') ||
        document.getElementById('modal-root')?.hidden === false) {
      throw Error('Termina la grabación, edición activa o diálogo antes de reiniciar.');
    }
    return flow('updates.install');
  }
  function notify(message, error = false) {
    if (typeof notice === 'function') notice(message, error);
    else detail.textContent = message;
  }
  async function update() {
    if (clicking || state?.busy) return;
    clicking = true;
    show();
    try {
      if (state?.status === 'lista para instalar') await install();
      else {
        const next = await flow('updates.refresh');
        show(next);
        if (next.status === 'lista para instalar') await install();
        else notify(next.message || next.status, next.status === 'sin conexión de actualización');
      }
    } catch (error) { notify(error.message, true); }
    finally { clicking = false; await poll(); show(); }
  }
  button.addEventListener('click', update);
  window.StudioUpdates = { install, update };
  poll();
  setInterval(poll, 1500);
  window.addEventListener('focus', poll);
})();
