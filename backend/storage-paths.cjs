'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SKIP_DIRS = new Set([
  'cache', 'code cache', 'gpucache', 'dawncache', 'dawngraphitecache',
  'grshadercache', 'shadercache', 'crashpad', 'crash reports',
  'blob_storage', 'temp', 'tmp'
]);
const SKIP_FILES = new Set([
  'singletonlock', 'singletoncookie', 'singletonsock',
  'devtoolsactiveport', 'lock', 'lock.old'
]);

function within(root, candidate) {
  if (!candidate) return false;
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

/**
 * Migra una sola vez el perfil antiguo de Electron.
 * Conserva preferencias, cookies y Local Storage; omite cachés regenerables y bloqueos activos.
 * Nunca borra ni modifica la carpeta de origen.
 */
function migrateLegacyUserData(config) {
  const source = config?.legacyUserData;
  const destination = config?.userData;
  if (!source || !destination) return { status: 'skipped', reason: 'missing-path' };
  const from = path.resolve(source), to = path.resolve(destination);
  if (from === to) return { status: 'same-path' };
  if (!fs.existsSync(from) || !fs.statSync(from).isDirectory()) return { status: 'no-legacy-data' };
  const marker = path.join(to, '.records-userdata-migrated-v1.json');
  if (fs.existsSync(marker)) return { status: 'already-migrated' };
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, {
    recursive: true,
    force: false,
    errorOnExist: false,
    filter: sourcePath => {
      const absolute = path.resolve(sourcePath);
      if (absolute === from) return true;
      const relative = path.relative(from, absolute);
      if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false;
      if (relative.split(path.sep).some(part => SKIP_DIRS.has(part.toLowerCase()))) return false;
      return !SKIP_FILES.has(path.basename(absolute).toLowerCase());
    }
  });
  fs.writeFileSync(marker, JSON.stringify({ version: 1, source: from, completedAt: new Date().toISOString() }, null, 2), 'utf8');
  return { status: 'copied', source: from, destination: to };
}

/**
 * Debe ejecutarse antes de app.ready y antes de importar módulos que usen os.tmpdir().
 * sessionData contiene Local Storage, cookies, caché de disco y shaders/GPU de Chromium.
 */
function configure(app, root, { env = process.env } = {}) {
  if (!app || typeof app.getPath !== 'function' || typeof app.setPath !== 'function') {
    throw new Error('Electron no permite configurar las rutas de almacenamiento');
  }
  const base = path.resolve(root);
  const legacyUserData = app.getPath('userData');
  const paths = {
    root: base,
    system: path.join(base, 'Sistema'),
    userData: path.join(base, 'Sistema', 'Electron'),
    sessionData: path.join(base, 'Sistema', 'Electron'),
    temp: path.join(base, 'Temporales', 'Sistema'),
    logs: path.join(base, 'Registros'),
    crashDumps: path.join(base, 'Registros', 'CrashDumps')
  };
  for (const folder of [paths.system, paths.userData, paths.temp, paths.logs, paths.crashDumps]) {
    fs.mkdirSync(folder, { recursive: true });
  }
  app.setPath('userData', paths.userData);
  app.setPath('sessionData', paths.sessionData);
  app.setPath('temp', paths.temp);
  app.setPath('logs', paths.logs);
  app.setPath('crashDumps', paths.crashDumps);

  // Solo el proceso de Studio y sus hijos: no cambia las variables globales de Windows.
  env.TEMP = paths.temp;
  env.TMP = paths.temp;
  env.TMPDIR = paths.temp;
  return { ...paths, legacyUserData, migration: { status: 'pending' } };
}

function diagnostics(app, root, env = process.env, config = null) {
  const read = name => { try { return app.getPath(name); } catch { return null; } };
  const result = {
    root: path.resolve(root),
    userData: read('userData'),
    sessionData: read('sessionData'),
    temp: read('temp'),
    logs: read('logs'),
    crashDumps: read('crashDumps'),
    tempEnv: { TEMP: env.TEMP || '', TMP: env.TMP || '', TMPDIR: env.TMPDIR || '' },
    migration: config?.migration || null
  };
  result.allOnLibrary = [
    result.userData, result.sessionData, result.temp, result.logs, result.crashDumps,
    ...Object.values(result.tempEnv)
  ].every(candidate => within(result.root, candidate));
  return result;
}

module.exports = { configure, migrateLegacyUserData, diagnostics, within };
