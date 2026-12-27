'use strict';
/** Videos semilargos de punta a punta en la app real: guion → una toma → edición sola → cambiar una imagen → actualizar. `node tests/semi-desktop.cjs [carpeta de capturas]` */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { _electron: electron } = require('playwright'), ds = require('../backend/direct-store.cjs'), media = require('../backend/media.cjs');
const shots = process.argv[2];
const SCRIPT = `SECCIÓN 01 · INICIO
Con once años, a Lionel Messi le dijeron que nunca sería futbolista. ¿Cómo terminó levantando la Copa del Mundo con Argentina?
Messi creció en Rosario y jugaba en Newell's. En 2004 debutó con el Barcelona. Perdió la final con Argentina y lloró en el campo.
Pero en Catar marcó dos goles en la final y Argentina fue campeón del mundo. ¿Es Messi el mejor de la historia? Te leo en los comentarios.`;
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semilargo-')), web = await require('./fake-image-web.cjs').start();
  const sw = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=30', '--disable-gpu']; if (process.platform === 'linux') sw.push('--no-sandbox');
  const exe = process.env.RECORDS_DESKTOP_EXECUTABLE;
  const app = await electron.launch({ executablePath: exe, args: [...(exe ? [] : [path.join(__dirname, '..')]), ...sw], env: { ...process.env, RECORDS_TEST_ROOT: root, RECORDS_PIPER: 'off', RECORDS_IMAGE_FAKE: web.base } });
  const page = await app.firstWindow(), errors = []; page.setDefaultTimeout(40000); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.setViewportSize({ width: 1500, height: 940 }).catch(() => {});
  const shot = async n => { if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, n + '.png') }); } }, view = () => page.evaluate(() => window.Semi.state.v), sm = a => page.locator('[data-sm="' + a + '"]');
  try {
    await page.getByRole('button', { name: 'Videos semilargos', exact: true }).click(); await page.getByRole('heading', { name: 'Videos semilargos' }).waitFor(); await shot('s1-inicio');
    await page.locator('#sm-title').fill('Messi: el niño que no crecía'); await sm('create').click(); await page.locator('#sm-text').waitFor();
    await sm('prompt').click(); assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /4 minutos[\s\S]*Messi: el niño que no crecía[\s\S]*580 y 640/);
    await app.evaluate(({ clipboard }, x) => clipboard.writeText(x), SCRIPT); await sm('paste').click(); await page.waitForFunction(() => window.Semi.state.v.measure.words > 40);
    assert.ok(!(await page.locator('#sm-text').inputValue()).includes('SECCIÓN'), 'los encabezados no se leen'); await shot('s2-guion');
    // Las imágenes empiezan a buscarse antes de grabar.
    await sm('to-record').click(); await page.locator('#dl-camera').waitFor({ state: 'attached' }); await page.waitForFunction(() => window.Semi.state.v.images.ready >= 2, null, { timeout: 90000 });
    await page.getByRole('button', { name: 'Activar cámara y micrófono' }).click(); await page.getByText(/✓ Listo: grabación fluida/).waitFor({ timeout: 90000 }); await shot('s3-grabar');
    await page.locator('#dl-live [data-dl="rec-start"]').click(); await page.getByText(/Guardando en disco/).waitFor(); await page.waitForTimeout(16000); await shot('s4-grabando');
    await page.locator('[data-dl="rec-stop"]').click(); await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 60000 }); await shot('s5-toma');
    await page.locator('[data-dl="rec-keep"]').click(); await page.locator('#sm-job').waitFor(); await shot('s6-editando');
    await page.waitForFunction(() => { const v = window.Semi.state.v; return !v.job && !v.queued && (v.video || v.stage === 'error'); }, null, { timeout: 420000 });
    let v = await view(); assert.equal(v.stage, 'listo', v.error); await page.locator('#sm-video').waitFor(); await shot('s7-listo');
    const file = ds.resolveFile(root, v.id, v.video.file), info = await media.probe(file); assert.deepEqual([info.width, info.height, info.hasAudio], [1920, 1080, true]);
    assert.ok(v.images.ready >= 4, 'imágenes: ' + v.images.ready); assert.equal(v.card.thumbs.length, 3); assert.ok(v.music.plan.length >= 3); assert.equal(v.music.plan[0].intent, 'gancho');
    if (shots) fs.copyFileSync(file, path.join(shots, 'semilargo.mp4'));
    // Cambiar una imagen y actualizar.
    const b = v.beats.find(x => x.imageId && x.at !== null && x.by === 'foto'); await page.locator('.sm-beats [data-id="' + b.id + '"]').click(); await page.locator('#sm-beat').waitFor(); await shot('s8-imagen');
    await sm('img-other').click(); await page.waitForFunction(([id, old]) => { const z = window.Semi.state.v.beats.find(x => x.id === id); return z.imageId && z.imageId !== old && !window.Semi.state.busy; }, [b.id, b.imageId], { timeout: 60000 });
    await sm('remix').click(); await page.waitForFunction(() => window.Semi.state.v.dirty); await sm('update').click(); await page.waitForFunction(old => { const x = window.Semi.state.v; return !x.job && !x.queued && !x.dirty && x.video.file !== old; }, v.video.file, { timeout: 420000 });
    v = await view(); assert.ok(!fs.existsSync(file), 'solo se guarda la última versión'); assert.ok(fs.existsSync(ds.resolveFile(root, v.id, v.video.file)));
    await sm('home').click(); await page.locator('.sm-card').waitFor(); await shot('s9-mis-videos');
    // No se mezcla con las otras secciones.
    await page.getByRole('button', { name: 'Videos largos directos', exact: true }).click(); await page.getByRole('heading', { name: 'Videos largos directos' }).waitFor(); assert.equal(await page.getByText('Messi: el niño que no crecía').count(), 0);
    await page.getByRole('button', { name: 'Partidos', exact: true }).click(); await page.locator('#match-view').waitFor({ state: 'visible' }); await page.getByRole('button', { name: 'Videos semilargos', exact: true }).click(); await page.locator('.sm-card').waitFor(); assert.equal(await page.locator('#view').isVisible(), false);
    await page.getByRole('button', { name: 'Inicio', exact: true }).click(); await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor(); assert.equal(await page.locator('#direct-view').isVisible(), false);
    assert.deepEqual(errors, []); console.log('✓ semilargo completo: ' + v.images.ready + ' imágenes, ' + v.video.duration.toFixed(1) + ' s');
  } catch (e) { console.error(e); console.error('errores:', errors, '|', await page.locator('#toast').innerText().catch(() => ''), '|', JSON.stringify(await view().catch(() => null))?.slice(0, 1500)); await page.screenshot({ path: path.join(shots || os.tmpdir(), 'semi-fallo.png') }).catch(() => {}); process.exitCode = 1; }
  await app.close(); web.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
})();
