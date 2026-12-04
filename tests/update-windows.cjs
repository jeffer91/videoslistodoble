'use strict';
// Ejecutar exclusivamente en el runner Windows con dos instaladores NSIS reales.
// El feed local sirve los mismos bytes y manifiesto que se publicarán en GitHub.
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
const baseline = '0.0.1';
const dist = path.resolve(__dirname, '../dist');
const oldInstaller = path.resolve(__dirname, '../dist-update-baseline/11-Records-Studio-Setup-' + baseline + '.exe');
const newInstaller = '11-Records-Studio-Setup-' + target + '.exe';

async function until(check, timeout, description) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(1000);
  }
  throw Error('Tiempo agotado: ' + description);
}
function processes(exe) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference="SilentlyContinue"; Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($env:RECORDS_EXPECTED_EXE)) | Where-Object { $_.Path -eq $env:RECORDS_EXPECTED_EXE -and $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.Id }; exit 0'],
    { env: { ...process.env, RECORDS_EXPECTED_EXE: exe }, encoding: 'utf8', timeout: 15000 });
  return out.trim().split(/\s+/).map(Number).filter(n => Number.isInteger(n) && n > 0);
}
async function main() {
  assert.equal(process.platform, 'win32');
  assert.notEqual(target, baseline);
  assert.ok(fs.existsSync(oldInstaller), 'Falta instalador de la versión de prueba');
  assert.ok(fs.existsSync(path.join(dist, newInstaller)), 'Falta instalador candidato');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'records-upgrade-projects-'));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'records-upgrade-app-'));
  store.ensureRoot(root);
  const project = store.createProject(root, { title: 'Proyecto antes de actualizar' });
  store.atomic(path.join(root, 'Configuracion', 'actualizaciones.json'), { automatic: false });
  const logFile = path.join(root, 'Configuracion', 'ultima-actualizacion.json');
  const env = { ...process.env, RECORDS_TEST_ROOT: root };
  const requested = [];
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
  let first, reopened, exe, oldPid;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const installed = spawnSync(oldInstaller, ['/S', '/D=' + folder], { windowsVerbatimArguments: true, timeout: 180000, stdio: 'inherit', env });
    if (installed.error) throw installed.error;
    assert.equal(installed.status, 0, 'NSIS no instaló la versión anterior');
    const candidates = fs.readdirSync(folder).filter(name => /\.exe$/i.test(name) && !/^uninstall/i.test(name));
    assert.equal(candidates.length, 1, 'No se encontró un único ejecutable instalado');
    exe = path.join(folder, candidates[0]);
    first = await electron.launch({ executablePath: exe, env, timeout: 30000 });
    oldPid = first.process().pid;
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
    await page.locator('#studio-update').click({ timeout: 30000 });
    await until(() => fs.existsSync(logFile) && store.readJSON(logFile).target === target, 300000, 'descarga y confirmación de la actualización');
    assert.ok(requested.includes('latest.yml'), 'No se solicitó el manifiesto real');
    assert.ok(requested.includes(newInstaller), 'No se descargó el instalador real');
    await until(() => first.process().exitCode !== null || first.process().signalCode !== null, 90000, 'cierre de la aplicación anterior');
    const restartLog = path.join(root, 'Configuracion', 'instalacion-actualizacion.log');
    let restarted;
    try {
      restarted = await until(() => processes(exe).find(pid => pid !== oldPid), 300000, 'reapertura automática de la aplicación');
      await until(() => fs.existsSync(logFile) && store.readJSON(logFile).status === 'confirmed', 30000, 'confirmación automática de la versión instalada');
    } catch (error) {
      if (fs.existsSync(restartLog)) console.error('Registro del instalador:', fs.readFileSync(restartLog, 'utf8'));
      throw error;
    }
    console.log('Windows reabrió automáticamente el ejecutable actualizado: PID ' + restarted);
    // La nueva instancia ya confirmó el número de versión; una segunda apertura permite
    // inspeccionar la interfaz y los proyectos con Playwright.
    for (const pid of processes(exe)) { try { process.kill(pid); } catch {} }
    await until(() => processes(exe).length === 0, 30000, 'cierre de la instancia reabierta');
    reopened = await electron.launch({ executablePath: exe, env, timeout: 30000 });
    assert.equal(await reopened.evaluate(({ app }) => app.getVersion()), target);
    const nextPage = await reopened.firstWindow();
    await nextPage.getByRole('heading', { name: 'Estudio de videos' }).waitFor({ timeout: 30000 });
    await nextPage.waitForFunction(v => document.getElementById('studio-update-status')?.textContent.includes('v' + v + ' · Actualización completada'), target);
    assert.equal(store.readJSON(logFile).status, 'confirmed');
    assert.equal(store.getProject(root, project.id).title, project.title);
    const result = await nextPage.evaluate(() => window.studio.call('projects:list'));
    assert.ok(result.ok && result.data.some(p => p.title === 'Proyecto antes de actualizar'));
    if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, 'RECORDS_DESKTOP_EXECUTABLE=' + exe + '\n');
    console.log('Actualización real verificada: ' + baseline + ' → ' + target + ', un clic, reinicio y proyecto conservado.');
  } finally {
    await reopened?.close().catch(() => {});
    await first?.close().catch(() => {});
    if (exe) for (const pid of processes(exe)) { try { process.kill(pid); } catch {} }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
