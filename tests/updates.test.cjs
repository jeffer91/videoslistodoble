'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates } = require('../backend/updates.cjs');
function fixture(options = {}) {
  const updater = new EventEmitter();
  let checks = 0, downloads = 0, installs = 0, installArgs;
  updater.checkForUpdates = async () => { checks++; updater.emit('checking-for-update'); updater.emit('update-available', { version: '0.38.1' }); };
  updater.downloadUpdate = async () => { downloads++; updater.emit('download-progress', { percent: 45 }); updater.emit('update-downloaded', { version: '0.38.1' }); };
  updater.quitAndInstall = (...args) => { installs++; installArgs = args; };
  const service = createUpdates({ installed: '0.38.0', supported: true, getUpdater: () => updater, confirmInstall: async () => true, ...options });
  return { updater, service, args: () => installArgs, counts: () => ({ checks, downloads, installs }) };
}
test('buscar y descargar conserva la versión instalada hasta confirmar reinicio', async () => {
  const { service, updater, counts, args } = fixture();
  const result = await service.refresh();
  assert.equal(result.status, 'lista para instalar');
  assert.equal(result.installed, '0.38.0');
  assert.equal(result.available, '0.38.1');
  assert.equal(result.percent, 100);
  assert.equal(updater.autoInstallOnAppQuit, false);
  await service.refresh();
  assert.deepEqual(counts(), { checks: 1, downloads: 1, installs: 0 });
  assert.equal(await service.install(), true);
  assert.equal(counts().installs, 1);
  assert.deepEqual(args(), [true, true]);
  assert.equal(updater.autoRunAppAfterInstall, true);
  assert.equal(service.status().status, 'instalando');
  assert.equal(await service.install(), false);
});
test('no reinicia con una operación en curso o si el usuario cancela', async () => {
  let busy = true;
  const { service, counts } = fixture({ blocked: () => busy ? 'Grabación activa' : '', confirmInstall: async () => false });
  await service.refresh();
  await assert.rejects(service.install(), /Grabación activa/);
  busy = false;
  assert.equal(await service.install(), false);
  assert.equal(counts().installs, 0);
});
test('sin nueva versión no descarga; error de red permite reintentar', async () => {
  const { service, updater, counts } = fixture();
  updater.checkForUpdates = async () => { throw Error('offline'); };
  assert.equal((await service.refresh()).status, 'sin conexión de actualización');
  updater.checkForUpdates = async () => updater.emit('update-not-available');
  assert.equal((await service.refresh()).status, 'versión al día');
  assert.equal(counts().downloads, 0);
});
test('comprobaciones simultáneas comparten la descarga', async () => {
  const { service, counts } = fixture();
  await Promise.all([service.refresh(), service.refresh(), service.refresh()]);
  assert.deepEqual(counts(), { checks: 1, downloads: 1, installs: 0 });
});

test('reinicio comprueba la versión real y conserva el registro del intento', async () => {
  const records = [];
  const { service } = fixture({ saveInstall: record => records.push(record) });
  await service.refresh();
  await service.install();
  assert.equal(records[0].status, 'pending');
  assert.equal(records[0].target, '0.38.1');
  const success = fixture({ installed: '0.38.1', previousInstall: records[0], saveInstall: record => records.push(record) });
  assert.equal(success.service.status().lastInstall.status, 'confirmed');
  const failure = fixture({ previousInstall: records[0] });
  assert.equal(failure.service.status().lastInstall.status, 'failed');
  assert.equal(failure.service.status().lastInstall.actual, '0.38.0');
});
test('error del instalador permite reintentar sin fingir éxito', async () => {
  const { service, updater } = fixture();
  await service.refresh();
  updater.quitAndInstall = () => updater.emit('error', Error('NSIS'));
  await assert.rejects(service.install(), /NSIS/);
  assert.equal(service.status().busy, false);
  assert.equal(service.status().lastInstall.status, 'failed');
  assert.equal((await service.refresh()).status, 'lista para instalar');
});
test('el usuario puede cancelar la confirmación y volver a instalar', async () => {
  let confirm = false;
  const { service, counts } = fixture({ confirmInstall: async () => confirm });
  await service.refresh();
  assert.equal(await service.install(), false);
  assert.equal(service.status().busy, false);
  assert.equal(service.status().status, 'lista para instalar');
  confirm = true;
  assert.equal(await service.install(), true);
  assert.equal(counts().installs, 1);
});
test('la interfaz solicita reinicio al terminar la descarga con un solo clic', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const calls = [];
  let click;
  let state = { installed: '0.38.0', status: 'sin comprobar', supported: true };
  const button = { classList: { toggle() {} }, addEventListener(event, callback) { click = callback; } };
  const detail = {};
  const window = { studio: { async call(channel, { action }) {
    calls.push(action);
    if (action === 'updates.refresh') state = { ...state, status: 'lista para instalar', available: '0.38.1' };
    if (action === 'updates.install') state = { ...state, status: 'instalando', busy: true };
    return { ok: true, data: state };
  } }, addEventListener() {} };
  const document = { getElementById(id) { return id === 'studio-update' ? button : id === 'studio-update-status' ? detail : { hidden: true }; }, querySelector() { return null; } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../renderer/updates.js'), 'utf8'), { window, document, setInterval() {} });
  await click();
  assert.equal(calls.filter(action => action === 'updates.refresh').length, 1);
  assert.equal(calls.filter(action => action === 'updates.install').length, 1);
  assert.equal(button.textContent, 'Instalando…');
});

test('un clic durante una comprobación manual también descarga', async () => {
  const { service, updater, counts } = fixture();
  let release;
  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    await new Promise(resolve => { release = resolve; });
    updater.emit('update-available', { version: '0.38.1' });
  };
  const checking = service.check();
  const refreshing = service.refresh();
  release();
  await checking;
  assert.equal((await refreshing).status, 'lista para instalar');
  assert.equal(counts().downloads, 1);
});
test('el registro de un reinicio no impide abrir si no se puede guardar', () => {
  const { service } = fixture({ installed: '0.38.1', previousInstall: { status: 'pending', target: '0.38.1' }, saveInstall: () => { throw Error('Disco'); } });
  assert.equal(service.status().lastInstall.status, 'confirmed');
});
test('la actividad iniciada durante la confirmación bloquea la instalación', async () => {
  let busy = false;
  const { service, counts } = fixture({ blocked: () => busy ? 'Grabación activa' : '', confirmInstall: async () => { busy = true; return true; } });
  await service.refresh();
  await assert.rejects(service.install(), /Grabación activa/);
  assert.equal(counts().installs, 0);
  assert.equal(service.status().busy, false);
});

test('la instalación independiente recibe únicamente la ruta descargada por el actualizador', async () => {
  const installed = [];
  const { service, updater, counts } = fixture({ installDownloaded: async (file, version) => installed.push({ file, version }) });
  updater.downloadUpdate = async () => {
    updater.emit('update-downloaded', { version: '0.38.1', downloadedFile: 'C:/cache/update.exe' });
    return ['C:/cache/update.exe'];
  };
  await service.refresh();
  assert.equal(await service.install(), true);
  assert.deepEqual(installed, [{ file: 'C:/cache/update.exe', version: '0.38.1' }]);
  assert.equal(counts().installs, 0);
});
test('no ejecuta una actualización sin archivo verificado', async () => {
  let called = false;
  const { service } = fixture({ installDownloaded: async () => { called = true; } });
  await service.refresh();
  await assert.rejects(service.install(), /instalador verificado/);
  assert.equal(called, false);
  assert.equal(service.status().busy, false);
});
