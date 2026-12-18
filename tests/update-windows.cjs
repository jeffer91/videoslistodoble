'use strict';
// Ejecutar exclusivamente en el runner Windows con dos instaladores NSIS reales.
// El feed local sirve los mismos bytes y manifiesto que se publicarán en GitHub.
//
// Modos:
//   - actual (por defecto): versión de prueba 0.0.1 compilada con este código → candidato.
//   - publicado: RECORDS_UPDATE_BASELINE=<instalador> y RECORDS_UPDATE_BASELINE_VERSION=<x.y.z>
//     instala el último release real de GitHub y comprueba su salto al candidato con el
//     actualizador antiguo (dos clics y quitAndInstall), que es el camino del usuario.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync, execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright');
const store = require('../backend/store.cjs');
const target = require('../package.json').version;
const legacy = Boolean(process.env.RECORDS_UPDATE_BASELINE);
const mode = legacy ? 'publicado' : 'actual';
const baseline = legacy ? String(process.env.RECORDS_UPDATE_BASELINE_VERSION || '') : '0.0.1';
const dist = path.resolve(__dirname, '../dist');
const oldInstaller = legacy ? path.resolve(process.env.RECORDS_UPDATE_BASELINE)
  : path.resolve(__dirname, '../dist-update-baseline/11-Records-Studio-Setup-' + baseline + '.exe');
const newInstaller = '11-Records-Studio-Setup-' + target + '.exe';
const diagnostics = path.resolve(__dirname, '../test-results/update-windows-' + mode);

async function until(check, timeout, description) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(1000);
  }
  throw Error('Tiempo agotado: ' + description);
}
// Windows entrega TEMP con nombres cortos 8.3 (C:\Users\RUNNER~1\...), mientras que
// Get-Process devuelve la ruta larga. Sin normalizar, nunca se encontraría la app reabierta.
function longPath(file) {
  try { return fs.realpathSync.native(file); } catch { return path.resolve(file); }
}
function processes(exe) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference="SilentlyContinue"; $want = $env:RECORDS_EXPECTED_EXE; ' +
    'Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($want)) | Where-Object { $_.Path -and $_.MainWindowHandle -ne 0 -and ' +
    '((Get-Item -LiteralPath $_.Path).FullName -ieq (Get-Item -LiteralPath $want).FullName -or $_.Path -ieq $want) } | ForEach-Object { $_.Id }; exit 0'],
    { env: { ...process.env, RECORDS_EXPECTED_EXE: longPath(exe) }, encoding: 'utf8', timeout: 15000 });
  return out.trim().split(/\s+/).map(Number).filter(n => Number.isInteger(n) && n > 0);
}
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}
function describeProcesses(exe) {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$ErrorActionPreference="SilentlyContinue"; Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($env:RECORDS_EXPECTED_EXE)), powershell, *Setup* | ' +
      'Select-Object Id, ProcessName, MainWindowHandle, Path | Format-Table -AutoSize | Out-String -Width 400; exit 0'],
      { env: { ...process.env, RECORDS_EXPECTED_EXE: longPath(exe) }, encoding: 'utf8', timeout: 15000 });
  } catch (error) { return 'No se pudo listar procesos: ' + error.message; }
}
// La caché de electron-updater es compartida entre instalaciones; vaciarla obliga a
// descargar de verdad el instalador servido por el feed local.
function clearUpdaterCache() {
  const local = process.env.LOCALAPPDATA;
  if (!local || !fs.existsSync(local)) return;
  for (const name of fs.readdirSync(local)) {
    if (/^11-records.*-updater$/i.test(name)) fs.rmSync(path.join(local, name), { recursive: true, force: true });
  }
}
function saveDiagnostics(root, folder, exe, notes) {
  try {
    fs.mkdirSync(diagnostics, { recursive: true });
    const config = root && path.join(root, 'Configuracion');
    if (config && fs.existsSync(config)) {
      for (const name of fs.readdirSync(config)) {
        if (/\.(log|json)$/i.test(name) && /actualiza/i.test(name)) fs.copyFileSync(path.join(config, name), path.join(diagnostics, name));
      }
    }
    const local = process.env.LOCALAPPDATA;
    if (local && fs.existsSync(local)) {
      for (const name of fs.readdirSync(local).filter(n => /^11-records.*-updater$/i.test(n))) {
        const info = path.join(local, name, 'pending', 'update-info.json');
        if (fs.existsSync(info)) fs.copyFileSync(info, path.join(diagnostics, 'update-info.json'));
      }
    }
    const listing = folder && fs.existsSync(folder) ? fs.readdirSync(folder).join('\n') : '(sin carpeta)';
    fs.writeFileSync(path.join(diagnostics, 'resumen.txt'), [
      'Modo: ' + mode, 'Versión base: ' + baseline, 'Candidato: ' + target,
      'Carpeta instalada: ' + folder, 'Ejecutable: ' + exe, '', 'Contenido de la carpeta:', listing, '',
      'Procesos:', exe ? describeProcesses(exe) : '(sin ejecutable)', '', ...notes
    ].join('\n'), 'utf8');
  } catch (error) { console.error('No se pudieron guardar los diagnósticos:', error.message); }
}

async function main() {
  assert.equal(process.platform, 'win32');
  assert.match(baseline, /^\d+\.\d+\.\d+$/, 'Versión base inválida');
  assert.notEqual(target, baseline);
  assert.ok(fs.existsSync(oldInstaller), 'Falta instalador de la versión base: ' + oldInstaller);
  assert.ok(fs.existsSync(path.join(dist, newInstaller)), 'Falta instalador candidato');
  fs.rmSync(diagnostics, { recursive: true, force: true });
  clearUpdaterCache();
  const root = longPath(fs.mkdtempSync(path.join(os.tmpdir(), 'records-upgrade-projects-')));
  const folder = longPath(fs.mkdtempSync(path.join(os.tmpdir(), 'records-upgrade-app-')));
  store.ensureRoot(root);
  const project = store.createProject(root, { title: 'Proyecto antes de actualizar' });
  store.atomic(path.join(root, 'Configuracion', 'actualizaciones.json'), { automatic: false });
  const logFile = path.join(root, 'Configuracion', 'ultima-actualizacion.json');
  const env = { ...process.env, RECORDS_TEST_ROOT: root };
  const requested = [];
  const notes = [];
  const allowed = new Set(['latest.yml', newInstaller, newInstaller + '.blockmap']);
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname.slice(1));
    if (!allowed.has(name) || !fs.existsSync(path.join(dist, name))) { res.writeHead(404).end(); return; }
    requested.push(name);
    const file = path.join(dist, name);
    const size = fs.statSync(file).size;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end || end >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end(); return; }
    const headers = { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Content-Type': name.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream' };
    if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });
  let first, reopened, exe;
  let failed = false;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const install = () => spawnSync(oldInstaller, ['/S', '/D=' + folder], { windowsVerbatimArguments: true, timeout: 180000, stdio: 'inherit', env });
    let installed = install();
    // Solo preparación: si Windows cierra el instalador base (0xC0000005 en el runner), se intenta una vez más.
    if (installed.status === 3221225477) { console.warn('El instalador base se cerró; segundo intento'); installed = install(); }
    if (installed.error) throw installed.error;
    assert.equal(installed.status, 0, 'NSIS no instaló la versión base');
    const candidates = fs.readdirSync(folder).filter(name => /\.exe$/i.test(name) && !/^uninstall/i.test(name));
    assert.equal(candidates.length, 1, 'No se encontró un único ejecutable instalado');
    exe = path.join(folder, candidates[0]);
    first = await electron.launch({ executablePath: exe, env, timeout: 30000 });
    // Guardar el ChildProcess ahora: cuando Electron se cierre, Playwright libera su
    // conexión y first.process() deja de ser consultable (fallo del run 174).
    const oldProcess = first.process();
    const oldPid = oldProcess.pid;
    let oldExited = oldProcess.exitCode !== null || oldProcess.signalCode !== null;
    oldProcess.once('exit', (code, signal) => { oldExited = true; notes.push('Versión base cerrada: código ' + code + ', señal ' + signal); });
    const page = await first.firstWindow();
    await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor({ timeout: 30000 });
    await page.waitForFunction(v => document.getElementById('studio-update-status')?.textContent.startsWith('v' + v), baseline);
    // Sustituir únicamente el servidor externo y la confirmación nativa (no el updater ni NSIS).
    await first.evaluate(({ app, dialog }, url) => {
      const requireFromApp = process.getBuiltinModule('module').createRequire(process.getBuiltinModule('path').join(app.getAppPath(), 'package.json'));
      const updater = requireFromApp('electron-updater').autoUpdater;
      updater.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false });
      updater.disableDifferentialDownload = true;
      const original = dialog.showMessageBox;
      dialog.showMessageBox = function (...args) {
        const options = args.at(-1);
        if (options?.title === 'Actualizar 11 Récords Studio') return Promise.resolve({ response: 1, checkboxChecked: false });
        return original.apply(this, args);
      };
    }, 'http://127.0.0.1:' + server.address().port);
    const button = page.locator('#studio-update');
    await button.click({ timeout: 30000 });
    if (legacy) {
      // Actualizador antiguo: el primer clic descarga y el segundo instala.
      await until(async () => /\slista\b/.test(await page.locator('#studio-update-status').textContent({ timeout: 5000 }).catch(() => '')),
        300000, 'descarga de la actualización con la versión publicada');
      await until(async () => !(await button.isDisabled().catch(() => true)), 30000, 'botón Actualizar disponible');
      await button.click({ timeout: 30000 });
    } else {
      await until(() => fs.existsSync(logFile) && store.readJSON(logFile).target === target, 300000, 'descarga y confirmación de la actualización');
    }
    await until(() => oldExited || !alive(oldPid), 90000, 'cierre de la aplicación anterior');
    assert.ok(requested.includes('latest.yml'), 'No se solicitó el manifiesto real');
    assert.ok(requested.includes(newInstaller), 'No se descargó el instalador real');
    const restarted = await until(() => processes(exe).find(pid => pid !== oldPid), 300000, 'reapertura automática de la aplicación');
    console.log('Windows reabrió automáticamente el ejecutable actualizado: PID ' + restarted);
    // NSIS reabre con --force-run a través del shell de Windows (como el usuario), sin
    // heredar RECORDS_TEST_ROOT: esa instancia usa la biblioteca normal. La confirmación
    // en la biblioteca de prueba se comprueba en la apertura siguiente, con su entorno.
    // Una segunda apertura bajo Playwright permite inspeccionar versión, interfaz y proyectos.
    for (const pid of processes(exe)) { try { process.kill(pid); } catch {} }
    await until(() => processes(exe).length === 0, 30000, 'cierre de la instancia reabierta');
    reopened = await electron.launch({ executablePath: exe, env, timeout: 30000 });
    assert.equal(await reopened.evaluate(({ app }) => app.getVersion()), target);
    const nextPage = await reopened.firstWindow();
    await nextPage.getByRole('heading', { name: 'Estudio de videos' }).waitFor({ timeout: 30000 });
    if (!legacy) {
      await nextPage.waitForFunction(v => document.getElementById('studio-update-status')?.textContent.includes('v' + v + ' · Actualización completada'), target);
      assert.equal(store.readJSON(logFile).status, 'confirmed');
    }
    assert.equal(store.getProject(root, project.id).title, project.title);
    const result = await nextPage.evaluate(() => window.studio.call('projects:list'));
    assert.ok(result.ok && result.data.some(p => p.title === 'Proyecto antes de actualizar'));
    if (!legacy && process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, 'RECORDS_DESKTOP_EXECUTABLE=' + exe + '\n');
    console.log('Actualización real verificada (' + mode + '): ' + baseline + ' → ' + target + ', reinicio automático y proyecto conservado.');
  } catch (error) {
    failed = true;
    notes.push('Error: ' + (error?.stack || error));
    const config = path.join(root, 'Configuracion');
    for (const name of fs.existsSync(config) ? fs.readdirSync(config) : []) {
      if (/actualiza/i.test(name)) console.error('--- ' + name + ' ---\n' + fs.readFileSync(path.join(config, name), 'utf8').slice(-12000));
    }
    if (exe) console.error('Procesos al fallar:\n' + describeProcesses(exe));
    throw error;
  } finally {
    notes.push('Archivos solicitados al feed: ' + requested.join(', '));
    saveDiagnostics(root, folder, exe, notes);
    await reopened?.close().catch(() => {});
    await first?.close().catch(() => {});
    if (exe) for (const pid of processes(exe)) { try { process.kill(pid); } catch {} }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (!failed) fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
