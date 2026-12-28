'use strict';
/** Videos semilargos de punta a punta en la app real: guion → grabar por partes → cortar → imágenes → armar → repetir una parte. `node tests/semi-desktop.cjs [carpeta de capturas]` */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { _electron: electron } = require('playwright'), ds = require('../backend/direct-store.cjs'), media = require('../backend/media.cjs');
const shots = process.argv[2];
const SCRIPT = `SECCIÓN 01 · INICIO
Con once años, a Lionel Messi le dijeron que nunca sería futbolista. ¿Cómo terminó levantando la Copa del Mundo con Argentina?
SECCIÓN 02 · EL CAMINO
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
    // El formato se reconoce mientras escribes, y se cambia con un toque.
    await page.locator('#sm-title').fill('Los 10 mejores arqueros'); await page.locator('#sm-guess .sm-chip.active').filter({ hasText: 'Top 5' }).waitFor(); await page.getByText('el máximo es 5').waitFor(); await page.locator('[data-sm="new-format-count"][data-count="3"]').click(); await shot('s1b-formato'); await sm('create').click(); await page.locator('#sm-text').waitFor();
    await sm('prompt').click(); assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /FORMATO: TOP 3/); const puesto = (n, name) => 'PUESTO ' + n + ' · ' + name + '\nPANTALLA: Campeón | 2006\n' + name + ' fue campeón en 2006 con su equipo y nadie lo olvida.\n';
    await app.evaluate(({ clipboard }, x) => clipboard.writeText(x), 'FORMATO: TOP 3\nENTRADA\nHoy ordenamos a los tres mejores.\n' + puesto(3, 'IKER CASILLAS') + puesto(2, 'GIANLUIGI BUFFON') + puesto(1, 'LEV YASHIN') + 'CIERRE\n¿A quién pondrías tú? Te leo en los comentarios.'); await sm('paste').click(); await page.locator('#sm-parts li').nth(4).waitFor(); assert.deepEqual((await view()).parts.map(p => p.title), ['Entrada', 'Puesto 3 · Iker Casillas', 'Puesto 2 · Gianluigi Buffon', 'Puesto 1 · Lev Yashin', 'Cierre']); await shot('s2b-guion-top');
    await page.selectOption('[data-format-more="format"]', 'curiosidades'); await page.waitForFunction(() => window.Semi.state.v.format.key === 'curiosidades'); await sm('home').click(); await sm('ideas').click(); await page.locator('.sm-ideas [data-sm="idea"]').nth(4).waitFor(); await shot('s1c-ideas'); await page.locator('[data-sm="idea"]').first().click(); await page.locator('#sm-guess .sm-chip.active').waitFor(); await sm('remove').click(); await page.locator('.sm-card').waitFor({ state: 'detached' });
    await page.locator('#sm-title').fill('Messi: el niño que no crecía'); await sm('create').click(); await page.locator('#sm-text').waitFor();
    await sm('prompt').click(); assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /4 minutos[\s\S]*Messi: el niño que no crecía[\s\S]*580 y 640/);
    await app.evaluate(({ clipboard }, x) => clipboard.writeText(x), SCRIPT); await sm('paste').click(); await page.waitForFunction(() => window.Semi.state.v.measure.words > 40);
    let w = await view(); assert.deepEqual(w.parts.map(p => p.title), ['INICIO', 'EL CAMINO']); assert.equal(await page.locator('#sm-parts li').count(), 2); await shot('s2-guion');
    const record = async (seconds, name) => {
      await page.locator('[data-dl="rec-start"]:not([disabled])').first().click(); await page.locator('#dl-rec-badge').waitFor({ state: 'visible' }); await page.waitForTimeout(4000);
      // Un salto de imagen ya no corta la grabación.
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => x.getTitle() === 'Grabadora' || x.webContents.getURL().includes('capture.html')).webContents.executeJavaScript("(() => { const w = window.captureDebug.session().watch, old = w.push; let once = true; w.push = b => { const r = old(b); if (once) { once = false; return [...r, { kind: 'fps', at: 3, fps: 22 }]; } return r; }; })()"));
      await page.waitForTimeout((seconds - 4) * 1000); assert.equal(await page.locator('#dl-rec-badge').isVisible(), true, 'sigue grabando'); if (name) await shot(name);
      assert.equal((await view()).images.ready, 0, 'mientras grabas no se busca nada');
      // Al grabar solo queda el texto (ancho, sin tapar la cámara) y los controles; cambiar la letra no pierde el renglón.
      const cue = () => page.evaluate(() => { const b = s => document.querySelector(s).getBoundingClientRect(), t = b('#dl-cue'), c = b('#dl-stage'); return { only: document.body.classList.contains('semi-rec') && !document.querySelector('#sidebar').offsetParent, wide: t.width, clear: c.top >= t.bottom, inside: c.bottom <= innerHeight, i: DirectPrompter.readingIndex(), size: DirectPrompter.state().size }; });
      const was = await cue(); assert.equal(was.only && was.clear && was.inside, true, JSON.stringify(was)); assert.ok(was.wide > 900); await page.locator('[data-dl="rec-text"]').click(); const at = (await cue()).i; await sm('cue').nth(1).click(); const big = await cue(); assert.ok(big.size > was.size && Math.abs(big.i - at) < 8, JSON.stringify([at, big])); await sm('cue').nth(0).click();
      await page.locator('[data-dl="rec-stop"]').click(); await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 60000 }); assert.equal(await page.evaluate(() => document.body.classList.contains('semi-rec') || document.querySelector('#dl-cue').offsetHeight > 0), false, 'al revisar vuelve el menú y se ve la toma');
    };
    await sm('to-record').click(); await page.locator('#dl-camera').waitFor({ state: 'attached' });
    await page.getByRole('button', { name: 'Activar cámara y micrófono' }).click(); await page.locator('#dl-pretest [data-dl="rec-test"]').waitFor({ timeout: 90000 }); if (await page.locator('[data-dl="rec-force"]').count()) await page.locator('[data-dl="rec-force"]').click(); await shot('s3-grabar');
    await record(9, 's4-grabando'); await shot('s5-toma'); await page.locator('[data-dl="rec-keep"]').click(); await page.locator('#dl-rest').waitFor(); await shot('s5b-siguiente');
    assert.equal(await page.locator('.sm-parts .active').innerText().then(t => /CAMINO/.test(t)), true); assert.equal((await view()).stage, 'grabar');
    // Repetir una parte antes de aprobarla.
    await record(8); await page.locator('[data-dl="rec-retry"]').click(); await record(10); await page.locator('[data-dl="rec-keep"]').click();
    await page.waitForFunction(() => window.Semi.state.step === 'cortar'); await page.locator('.sm-cut').waitFor({ timeout: 200000 }); await page.waitForTimeout(1500); await shot('s6-cortar');
    w = await view(); assert.equal(w.stage, 'cortar'); assert.equal(w.video, null); assert.equal(await page.locator('.sm-wave').count(), 2); const kept = w.kept;
    const box = await page.locator('.sm-wave').first().boundingBox(), free = [...Array(19)].map((_, i) => (i + 1) / 20).find(x => !w.parts[0].cuts.some(c => c.enabled && (x + .06) * w.parts[0].take.duration > c.start && (x - .01) * w.parts[0].take.duration < c.end));
    if (free) { await page.mouse.move(box.x + box.width * free, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + box.width * (free + .05), box.y + 30, { steps: 4 }); await page.mouse.up(); await page.waitForFunction(k => window.Semi.state.v.kept < k - .2, kept); await shot('s6b-corte'); await page.locator('.sm-part li [data-sm="cut"]').first().click(); await page.waitForFunction(k => Math.abs(window.Semi.state.v.kept - k) < .1, kept); }
    await sm('cut-play').click(); await page.waitForFunction(() => { const x = document.querySelector('#sm-cut-video'); return x.currentTime > 1 && !x.paused; }); await sm('cut-play').click();
    await sm('cuts-done').click(); await page.locator('.sm-images').waitFor(); await page.waitForFunction(() => { const i = window.Semi.state.v.images; return !i.searching && i.ready >= 4; }, null, { timeout: 120000 }); await page.locator('.sm-design').waitFor({ timeout: 20000 }); await shot('s7-imagenes');
    // Elegir un momento: se ve tal como saldrá, y se cambia con un toque.
    await page.locator('.sm-beats button:not(.cam):has(small)').last().click(); await page.locator('#sm-shot img').waitFor({ timeout: 60000 }); await shot('s7c-momento');
    const other = page.locator('.sm-pick-row button:not(.active)').first(), chosen = await other.getAttribute('data-comp'); await other.click(); await page.waitForFunction(c => window.Semi.state.looks?.looks[window.Semi.state.beat]?.comp === c, chosen); await page.locator('#sm-shot img').waitFor({ timeout: 60000 });
    await page.selectOption('#sm-ov-add', 'ficha'); await page.locator('[data-field="name"]').fill('Lionel Messi'); await page.locator('[data-field="team"]').fill('Barcelona'); await sm('ov-save').click(); await page.waitForFunction(() => window.Semi.state.looks?.looks[window.Semi.state.beat]?.ov?.kind === 'ficha'); await sm('orient').filter({ hasText: 'TikTok' }).click(); await page.locator('.tall #sm-shot img').waitFor({ timeout: 60000 }); await shot('s7d-ficha'); await sm('shot-play').click(); await page.locator('#sm-shot video').waitFor({ timeout: 60000 }); await sm('orient').filter({ hasText: 'YouTube' }).click();
    await sm('style').filter({ hasText: 'Rápido' }).click(); await page.waitForFunction(() => window.Semi.state.looks?.style === 'rapido'); assert.equal((await view()).video, null);
    // Escena animada: se elige, se completa, se ve en movimiento y sale en el video.
    await page.locator('.sm-beats button').nth(4).click(); await page.locator('#sm-scene').waitFor(); await page.selectOption('#sm-scene', 'puertas'); await page.locator('[data-who]').fill('Lionel Messi'); for (const [i, club] of ['Barcelona', 'Real Madrid', 'Napoli'].entries()) await page.locator('[data-item]').nth(i).fill(club); await sm('scene-save').click();
    await page.waitForFunction(() => window.Semi.state.looks?.looks[window.Semi.state.beat]?.anim?.kind === 'puertas'); assert.equal(await page.locator('#sm-scene-end option').count(), 5); await page.selectOption('#sm-scene-end', '2'); await sm('scene-save').click(); await page.waitForFunction(() => window.Semi.state.looks?.looks[window.Semi.state.beat]?.anim?.end === '2'); await page.locator('#sm-shot img').waitFor({ timeout: 60000 }); await page.locator('.sm-beats em.act').first().waitFor(); await shot('s7e-escena'); await sm('shot-play').click(); await page.locator('#sm-shot video').waitFor({ timeout: 90000 });
    await sm('make').click(); await page.locator('#sm-job').waitFor(); await shot('s7b-armando');
    await page.waitForFunction(() => { const v = window.Semi.state.v; return !v.job && !v.queued && (v.video || v.stage === 'error'); }, null, { timeout: 420000 });
    let v = await view(); assert.equal(v.stage, 'listo', v.error); await page.locator('#sm-video').waitFor(); await page.locator('#sm-lists input[type=checkbox]').first().waitFor(); assert.ok(await page.locator('#sm-lists input:checked').count() >= 1); await shot('s8-publicar');
    const file = ds.resolveFile(root, v.id, v.video.file), info = await media.probe(file); assert.deepEqual([info.width, info.height, info.hasAudio], [1920, 1080, true]);
    assert.ok(v.images.ready >= 4, 'imágenes: ' + v.images.ready); assert.equal(v.card.thumbs.length, 3); assert.ok(v.music.plan.length >= 3); assert.equal(v.music.plan[0].intent, 'gancho');
    if (shots) fs.copyFileSync(file, path.join(shots, 'semilargo.mp4'));
    // La vertical se hace sola después, sin bloquear Publicar.
    await sm('shape').filter({ hasText: 'TikTok' }).click(); await shot('s8b-vertical-haciendo'); await page.waitForFunction(() => window.Semi.state.v.tall.current, null, { timeout: 300000 }); await page.locator('[data-sm="tall-folder"]').waitFor(); await page.waitForTimeout(800); await shot('s8c-vertical'); const tall = await media.probe(ds.resolveFile(root, v.id, (await view()).tall.file)); assert.deepEqual([tall.width, tall.height], [1080, 1920]); assert.ok(Math.abs(tall.duration - info.duration + 10) < .3, 'sin la pantalla final'); await sm('shape').filter({ hasText: 'YouTube' }).click();
    // Cambiar una imagen y actualizar.
    await sm('step').filter({ hasText: 'Cambiar imágenes' }).click(); const b = v.beats.find(x => x.imageId && x.at !== null && x.by === 'foto'); await page.locator('.sm-beats [data-id="' + b.id + '"]').click(); await page.locator('#sm-beat').waitFor(); await shot('s9-imagen');
    await sm('img-other').click(); await page.waitForFunction(([id, old]) => { const z = window.Semi.state.v.beats.find(x => x.id === id); return z.imageId && z.imageId !== old && !window.Semi.state.busy; }, [b.id, b.imageId], { timeout: 60000 });
    await page.locator('.sm-top [data-step="publicar"]').click(); await sm('remix').click(); await page.waitForFunction(() => window.Semi.state.v.dirty); await sm('make').click(); await page.waitForFunction(old => { const x = window.Semi.state.v; return !x.job && !x.queued && !x.dirty && x.video.file !== old; }, v.video.file, { timeout: 420000 });
    v = await view(); assert.ok(!fs.existsSync(file), 'solo se guarda la última versión'); assert.ok(fs.existsSync(ds.resolveFile(root, v.id, v.video.file)));
    // Volver a una parte ya grabada no toca nada hasta que uses la nueva toma.
    await page.locator('.sm-top [data-step="cortar"]').click(); await sm('part-again').nth(1).click(); await page.getByText(/Ya está grabada/).waitFor(); await shot('s10-repetir'); await sm('to-cut').click(); await page.locator('.sm-cut').waitFor(); assert.equal((await view()).dirty, false);
    await page.locator('.sm-top [data-step="guion"]').click(); await sm('edit').click(); await shot('s11-cambiar-guion'); await sm('edit-cancel').click();
    await sm('home').click(); await page.locator('.sm-card').waitFor(); await shot('s12-mis-videos');
    // No se mezcla con las otras secciones.
    await page.getByRole('button', { name: 'Videos largos directos', exact: true }).click(); await page.getByRole('heading', { name: 'Videos largos directos' }).waitFor(); assert.equal(await page.getByText('Messi: el niño que no crecía').count(), 0);
    await page.getByRole('button', { name: 'Partidos', exact: true }).click(); await page.locator('#match-view').waitFor({ state: 'visible' }); await page.getByRole('button', { name: 'Videos semilargos', exact: true }).click(); await page.locator('.sm-card').waitFor(); assert.equal(await page.locator('#view').isVisible(), false);
    await page.getByRole('button', { name: 'Inicio', exact: true }).click(); await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor(); assert.equal(await page.locator('#direct-view').isVisible(), false);
    assert.deepEqual(errors, []); console.log('✓ semilargo completo: ' + v.images.ready + ' imágenes, ' + v.video.duration.toFixed(1) + ' s');
  } catch (e) { console.error(e); console.error('errores:', errors, '|', await page.locator('#toast').innerText().catch(() => ''), '|', JSON.stringify(await view().catch(() => null))?.slice(0, 1500)); await page.screenshot({ path: path.join(shots || os.tmpdir(), 'semi-fallo.png') }).catch(() => {}); process.exitCode = 1; }
  await app.close(); web.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
})();
