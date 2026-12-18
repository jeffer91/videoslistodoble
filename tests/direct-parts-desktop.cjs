'use strict';
process.env.RECORDS_PIPER ??= 'off'; // el narrador (Piper) se prueba aparte: sin descargas
/**
 * Prueba de extremo a extremo de las subsecciones (Videos largos directos) en
 * Electron con cámara y micrófono simulados: guion con 1.1, 1.2, 1.3 → cada una
 * se graba y aprueba por separado → repetir 1.1 sin tocar las demás → nada se
 * une ni se exporta antes de tiempo → formato del guion al portapapeles.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright');

const SCRIPT = [
  'Bienvenidos a Once Records.',
  '',
  '━━━━━━━━━━━━━━━━━━',
  'SECCIÓN 01 · LA HISTORIA DE WAYNE ROONEY',
  '━━━━━━━━━━━━━━━━━━',
  '',
  '[MÚSICA: emotiva]',
  '',
  '▸ SUBSECCIÓN 1.1 · PAPÁ Y MAMÁ',
  'Su padre trabajaba en el puerto de Liverpool.',
  '',
  '▸ SUBSECCIÓN 1.2 · LOS HERMANOS',
  'Tenía dos hermanos menores que también jugaban.',
  '',
  '▸ SUBSECCIÓN 1.3 · CROXTETH',
  'Creció en el barrio obrero de Croxteth.'
].join('\n');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'direct-parts-'));
  const switches = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=30', '--disable-gpu'];
  if (process.platform === 'linux' && !process.env.DISPLAY) switches.push('--headless', '--ozone-platform=headless', '--no-sandbox');
  const executablePath = process.env.RECORDS_DESKTOP_EXECUTABLE;
  let app, page;
  try {
    app = await electron.launch({ executablePath, args: [...(executablePath ? [] : [path.resolve(__dirname, '..')]), ...switches], env: { ...process.env, RECORDS_TEST_ROOT: root }, timeout: 30000 });
    page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    page.setDefaultTimeout(20000);
    await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor();
    await page.getByRole('button', { name: 'Videos largos directos', exact: true }).click();
    await page.getByRole('button', { name: '＋ Nuevo proyecto' }).click();
    await page.locator('#dl-new-title').fill('Wayne Rooney');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();

    // «Copiar formato del guion» va directo al portapapeles de Windows y explica las subsecciones.
    await page.getByRole('button', { name: '📋 Copiar formato del guion' }).first().click();
    await page.getByText(/Formato copiado/).waitFor();
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(copied, /Wayne Rooney/);
    assert.match(copied, /▸ SUBSECCIÓN 1\.1 · /);
    assert.match(copied, /2\.1, 2\.2/);

    // El guion se divide en 2 secciones; la 01 tiene 3 subsecciones.
    await page.locator('#dl-paste').fill(SCRIPT);
    await page.getByRole('button', { name: 'Detectar secciones' }).click();
    await page.getByText('2 secciones detectadas').waitFor();
    await page.getByText(/3 subsecciones \(1\.1–1\.3\)/).first().waitFor();
    await page.getByRole('button', { name: 'Aplicar al proyecto' }).click();
    await page.locator('.dl-script-sec').nth(1).waitFor();

    await page.evaluate(() => window.DirectLong.call('settings.save', { id: window.DirectLong.state.project.id,
      settings: { autopilot: { enabled: false }, recording: { autoStop: false } } }).then(p => { window.DirectLong.state.project = p; }));
    // Al aplicar, cada subsección es una parte propia agrupada bajo su sección.
    const parts = () => page.evaluate(() => window.DirectLong.state.project.sections.map(s => ({ label: s.part?.label || null, take: s.take?.id || null, duration: s.take?.duration || 0 })));
    assert.deepEqual((await parts()).map(x => x.label), [null, '1.1', '1.2', '1.3']);
    await page.getByRole('button', { name: '2 · Grabación' }).click();
    await page.locator('.dl-sections li.dl-group').getByText(/La historia de wayne rooney/i).waitFor();
    await page.locator('.dl-sections button').nth(1).click();
    const prompterText = () => page.locator('#dl-prompter-host').innerText();
    let text = await prompterText();
    assert.match(text, /puerto de Liverpool/);
    assert.ok(!/hermanos|Croxteth|SUBSECCI/.test(text), 'El teleprompter solo muestra la subsección 1.1: ' + text);
    assert.match(await page.locator('.dl-stage-wrap h2').innerText(), /1\.1 Papá y mamá/);

    await page.getByRole('button', { name: 'Activar cámara y micrófono' }).click();
    await page.waitForFunction(() => document.querySelector('#dl-camera')?.videoWidth > 0);
    const recordFor = async ms => {
      await page.getByText(/Guardando en disco/).waitFor({ timeout: 30000 });
      await page.waitForTimeout(ms);
      await page.getByRole('button', { name: '■ Terminar grabación' }).click();
      await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 90000 });
    };

    // Interrupción real del MediaRecorder: debe mostrar una toma recuperable y permitir repetir.
    await page.evaluate(() => {
      const NativeRecorder = window.MediaRecorder;
      window.MediaRecorder = class extends NativeRecorder {
        start(...args) { window.__directTestRecorder = this; return super.start(...args); }
      };
    });
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    await page.getByText(/Guardando en disco/).waitFor({ timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.__directTestRecorder.stop());
    await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 90000 });
    assert.match(await page.locator('#dl-review-info').innerText(), /Toma interrumpida/);
    assert.equal(await page.evaluate(() => window.DirectLong.busy()), false);
    assert.equal((await parts())[1].take, null, 'La interrupción no aprueba automáticamente');
    await page.getByRole('button', { name: 'Descartar y repetir' }).click();
    await page.locator('#dl-live [data-dl="rec-start"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#dl-live [data-dl="rec-start"]').isEnabled(), true);

    // Desconexión del micrófono: simular ended en una pista real y reactivar sin reiniciar.
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    await page.getByText(/Guardando en disco/).waitFor({ timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => { const track = document.querySelector('#dl-camera').srcObject.getAudioTracks()[0]; track.stop(); track.dispatchEvent(new Event('ended')); });
    await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 90000 });
    assert.match(await page.locator('#dl-review-info').innerText(), /Toma interrumpida/);
    assert.equal(await page.evaluate(() => window.DirectLong.busy()), false);
    await page.getByRole('button', { name: 'Descartar y repetir' }).click();
    await page.getByRole('button', { name: 'Activar cámara y micrófono' }).click();
    await page.waitForFunction(() => document.querySelector('#dl-camera')?.videoWidth > 0 && !document.querySelector('[data-dl="rec-start"]').disabled);

    // 1.1: se graba y se aprueba sola.
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    await recordFor(2600);
    await page.getByRole('button', { name: '✓ Aprobar' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].take, null, { timeout: 30000 });
    const first = (await parts())[1];

    // 1.2: su propia toma; no se une a 1.1. Tras aprobar, 1.3 queda lista sin grabarse sola.
    await page.locator('.dl-stage-wrap h2').getByText(/1\.2 Los hermanos/).waitFor();
    text = await prompterText();
    assert.match(text, /hermanos menores/);
    assert.ok(!/Liverpool|Croxteth/.test(text), 'Teleprompter en 1.2: ' + text);
    await page.locator('#dl-rest').getByRole('button', { name: '● Grabar' }).click();
    await recordFor(2600);
    await page.getByRole('button', { name: '✓ Aprobar' }).click();
    await page.locator('#dl-rest').getByText(/Lista para grabar: 1\.3 Croxteth/).waitFor({ timeout: 30000 });
    await page.locator('#dl-rest').getByRole('button', { name: '● Grabar' }).click();
    await page.locator('#dl-countdown').getByText(/1\.3 Croxteth/).waitFor();
    await recordFor(2600);
    assert.match(await prompterText(), /Croxteth/);
    await page.getByRole('button', { name: '✓ Aprobar' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[3].take, null, { timeout: 30000 });
    let now = await parts();
    assert.equal(new Set(now.slice(1).map(x => x.take)).size, 3, 'Tres tomas separadas');
    assert.equal(now[1].take, first.take, 'La toma de 1.1 no cambió ni se unió');
    assert.ok(Math.abs(now[1].duration - first.duration) < 0.05);
    await page.locator('.dl-sections li.dl-group').getByText(/3\/3 subsecciones/).waitFor();

    // Repetir 1.1 cuando ya están 1.2 y 1.3: solo cambia 1.1.
    await page.locator('.dl-sections button').nth(1).click();
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    await recordFor(2000);
    await page.getByRole('button', { name: '✓ Aprobar (reemplaza la toma activa)' }).click();
    await page.waitForFunction(id => window.DirectLong.state.project.sections[1].take?.id !== id, first.take, { timeout: 30000 });
    const after = await parts();
    assert.equal(after[2].take, now[2].take);
    assert.equal(after[3].take, now[3].take);

    // Edición: cada subsección tiene su editor; las siguientes no llevan cartela.
    await page.getByRole('button', { name: '3 · Edición' }).click();
    // Por secciones: cada subsección aparece sola bajo su sección y se aprueba sola.
    if (!(await page.locator('.rv-drawer').count())) await page.locator('.rv-topbar [data-dl="rv-drawer"]').click();
    await page.locator('.rv-seclist .rv-grp').getByText(/La historia de wayne rooney/i).waitFor();
    assert.equal(await page.locator('.rv-seclist button.rv-sub').count(), 3);
    await page.getByRole('button', { name: '✅ Aprobar y seguir' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].steps.limpiar && !window.DirectLong.state.project.sections[2].steps.limpiar);
    await page.waitForFunction(id => document.querySelector('.rv-seclist button.active')?.dataset.id === id, await page.evaluate(() => window.DirectLong.state.project.sections[2].id));
    await page.getByRole('button', { name: 'Video completo' }).click();
    await page.getByRole('button', { name: 'Ajuste fino' }).click();
    await page.locator('.dl-sections button').nth(2).click();
    await page.getByText(/Las subsecciones se unen a la anterior sin cartela al exportar/).waitFor();
    assert.equal(await page.evaluate(() => window.DirectLong.call('take.pending', { id: window.DirectLong.state.project.id }).then(l => l.length)), 0, 'Sin borradores sobrantes');
    assert.equal(await page.evaluate(() => (window.DirectLong.state.project.exports || []).length), 0, 'Nada se exportó solo');
    if (process.env.DIRECT_SHOT) await page.screenshot({ path: process.env.DIRECT_SHOT });
    assert.deepEqual(errors, []);
    console.log('Subsecciones por separado: flujo completo verificado en Electron');
  } catch (error) {
    if (process.env.DIRECT_DEBUG && page) {
      await page.screenshot({ path: process.env.DIRECT_DEBUG }).catch(() => {});
      console.error('Aviso visible:', await page.locator('#toast').innerText().catch(() => ''));
    }
    throw error;
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exit(1); });
