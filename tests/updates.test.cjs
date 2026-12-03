'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates } = require('../backend/updates.cjs');
function fixture(options = {}) {
  const updater = new EventEmitter();
  let checks = 0, downloads = 0, installs = 0;
  updater.checkForUpdates = async () => { checks++; updater.emit('checking-for-update'); updater.emit('update-available', { version: '0.38.1' }); };
  updater.downloadUpdate = async () => { downloads++; updater.emit('download-progress', { percent: 45 }); updater.emit('update-downloaded', { version: '0.38.1' }); };
  updater.quitAndInstall = () => installs++;
  const service = createUpdates({ installed: '0.38.0', supported: true, getUpdater: () => updater, confirmInstall: async () => true, ...options });
  return { updater, service, counts: () => ({ checks, downloads, installs }) };
}
test('buscar y descargar conserva la versión instalada hasta confirmar reinicio', async () => {
  const { service, updater, counts } = fixture();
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
