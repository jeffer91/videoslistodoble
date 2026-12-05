'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const storage = require('../backend/storage-paths.cjs');

function fakeApp(userData) {
  const paths = { userData };
  return {
    getPath(name) {
      if (!paths[name]) throw new Error('Ruta no configurada: ' + name);
      return paths[name];
    },
    setPath(name, value) {
      assert.ok(path.isAbsolute(value), 'Electron necesita rutas absolutas');
      assert.ok(fs.existsSync(value), 'La carpeta debe existir antes de app.setPath');
      paths[name] = value;
    }
  };
}

test('mueve Electron, Chromium/GPU y TEMP/TMP a la biblioteca y migra preferencias sin cachés', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'records-storage-'));
  try {
    const legacy = path.join(root, 'perfil-antiguo');
    fs.mkdirSync(path.join(legacy, 'Local Storage', 'leveldb'), { recursive: true });
    fs.mkdirSync(path.join(legacy, 'Cache'), { recursive: true });
    fs.mkdirSync(path.join(legacy, 'GPUCache'), { recursive: true });
    fs.mkdirSync(path.join(legacy, 'Code Cache'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'Preferences'), '{"theme":"dark"}');
    fs.writeFileSync(path.join(legacy, 'Local Storage', 'leveldb', 'LOG'), 'local storage');
    fs.writeFileSync(path.join(legacy, 'Cache', 'cache.bin'), 'cache');
    fs.writeFileSync(path.join(legacy, 'GPUCache', 'gpu.bin'), 'gpu');
    fs.writeFileSync(path.join(legacy, 'Code Cache', 'code.bin'), 'code');
    fs.writeFileSync(path.join(legacy, 'SingletonLock'), 'lock');

    const env = { TEMP: 'C:\\WindowsTemp', TMP: 'C:\\WindowsTemp', TMPDIR: 'C:\\WindowsTemp' };
    const app = fakeApp(legacy);
    const config = storage.configure(app, path.join(root, 'D', '11-Records-Studio'), { env });

    assert.equal(app.getPath('userData'), config.userData);
    assert.equal(app.getPath('sessionData'), config.userData);
    assert.equal(app.getPath('temp'), config.temp);
    assert.equal(app.getPath('logs'), config.logs);
    assert.equal(app.getPath('crashDumps'), config.crashDumps);
    assert.equal(env.TEMP, config.temp);
    assert.equal(env.TMP, config.temp);
    assert.equal(env.TMPDIR, config.temp);

    const migrated = storage.migrateLegacyUserData(config);
    config.migration = migrated; // Igual que main.cjs: el diagnóstico refleja el resultado real.
    assert.equal(migrated.status, 'copied');
    assert.ok(fs.existsSync(path.join(config.userData, 'Preferences')));
    assert.ok(fs.existsSync(path.join(config.userData, 'Local Storage', 'leveldb', 'LOG')));
    assert.ok(!fs.existsSync(path.join(config.userData, 'Cache')));
    assert.ok(!fs.existsSync(path.join(config.userData, 'GPUCache')));
    assert.ok(!fs.existsSync(path.join(config.userData, 'Code Cache')));
    assert.ok(!fs.existsSync(path.join(config.userData, 'SingletonLock')));
    assert.ok(fs.existsSync(path.join(legacy, 'Preferences')), 'La carpeta original no se borra');

    const report = storage.diagnostics(app, config.root, env, config);
    assert.equal(report.allOnLibrary, true);
    assert.equal(report.migration.status, 'copied');
    assert.equal(report.tempEnv.TEMP, config.temp);
    assert.equal(storage.migrateLegacyUserData(config).status, 'already-migrated');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
