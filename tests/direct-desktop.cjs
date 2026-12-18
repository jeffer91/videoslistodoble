'use strict';
process.env.RECORDS_PIPER ??= 'off'; // el narrador (Piper) se prueba aparte: sin descargas
/**
 * Prueba de extremo a extremo del apartado «Videos largos directos» en Electron
 * con cámara y micrófono simulados: guion → grabación con teleprompter →
 * propuesta de composición → exportación → vuelta a los apartados existentes.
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
  'SECCIÓN 01 · EL COMIENZO',
  '━━━━━━━━━━━━━━━━━━',
  '',
  'Durante años, [IMAGEN: Harry Kane Tottenham] Harry Kane fue el gran goleador del Tottenham. Marcó 280 goles con el club.',
  '',
  '━━━━━━━━━━━━━━━━━━',
  'SECCIÓN 02 · EL ASCENSO',
  '━━━━━━━━━━━━━━━━━━',
  '',
  'Su camino hacia la élite no fue sencillo. Creo que nadie lo vio venir. Suscríbete al canal.'
].join('\n');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'direct-desktop-'));
  const switches = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=30', '--disable-gpu'];
  if (process.platform === 'linux' && !process.env.DISPLAY) switches.push('--headless', '--ozone-platform=headless', '--no-sandbox');
  const executablePath = process.env.RECORDS_DESKTOP_EXECUTABLE;
  let app, page, fakeWeb;
  try {
    fakeWeb = await require('./fake-image-web.cjs').start();
    app = await electron.launch({ executablePath, args: [...(executablePath ? [] : [path.resolve(__dirname, '..')]), ...switches], env: { ...process.env, RECORDS_TEST_ROOT: root, RECORDS_IMAGE_FAKE: fakeWeb.base }, timeout: 30000 });
    page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(20000);
    await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor();

    // Apartado 3 independiente.
    await page.getByRole('button', { name: 'Videos largos directos', exact: true }).click();
    await page.getByRole('heading', { name: 'Videos largos directos' }).waitFor();
    assert.equal(await page.locator('#view').isHidden(), true, 'La vista de los otros apartados queda oculta, no modificada');
    await page.getByRole('button', { name: '＋ Nuevo proyecto' }).click();
    await page.locator('#dl-new-title').fill('Harry Kane: la historia');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();

    // Guion pegado con el formato de Once Records.
    await page.locator('#dl-paste').fill(SCRIPT);
    await page.getByRole('button', { name: 'Detectar secciones' }).click();
    await page.getByText('3 secciones detectadas').waitFor();
    await page.getByRole('button', { name: 'Aplicar al proyecto' }).click();
    await page.locator('.dl-script-sec').nth(2).waitFor();
    const titles = await page.locator('.dl-title-input').evaluateAll(list => list.map(i => i.value));
    assert.deepEqual(titles, ['Introducción', 'El comienzo', 'El ascenso']);
    const texts = await page.locator('.dl-script-sec textarea').evaluateAll(list => list.map(i => i.value).join('\n'));
    assert.ok(!texts.includes('━') && !texts.includes('SECCIÓN 0'), 'Separadores y encabezados fuera del texto narrable');

    // Cada toma queda en revisión; «Aprobar» la guarda y deja la siguiente lista,
    // pero nada se graba hasta pulsar «Grabar» (cuenta de 3 s cancelable).
    // (El piloto automático se prueba en tests/direct-auto.test.cjs; aquí se desactiva para no exportar dos veces.)
    await page.evaluate(() => window.DirectLong.call('settings.save', { id: window.DirectLong.state.project.id,
      settings: { autopilot: { enabled: false }, recording: { autoStop: false } } }).then(p => { window.DirectLong.state.project = p; }));
    await page.getByRole('button', { name: '2 · Grabación' }).click();
    assert.equal(await page.getByText(/Piloto automático/).count(), 0, 'Sin barra del piloto (edición a mano)');
    await page.locator('#dl-prompter-host .dl-prompter-text').waitFor();
    assert.ok(await page.evaluate(() => {
      const P = DirectPrompter, words = document.querySelectorAll('.dl-w');
      const aligned = i => {
        P.seek(i);
        const w = words[i].getBoundingClientRect();
        return Math.abs(w.top + w.height / 2 - document.querySelector('.dl-prompter-guide').getBoundingClientRect().top) < 5;
      };
      P.setGuide(60);
      const ok = aligned(0) && aligned(words.length - 1);
      P.setGuide(50); P.reset();
      return ok;
    }), 'Primera y última palabra centradas en la guía');
    const prompt = await page.locator('#dl-prompter-host').innerText();
    assert.ok(!prompt.includes('━') && !prompt.includes('SECCIÓN') && !prompt.includes('IMAGEN'), 'El teleprompter solo muestra texto narrable');
    await page.getByRole('button', { name: 'Activar cámara y micrófono' }).click();
    await page.waitForFunction(() => document.querySelector('#dl-camera')?.videoWidth > 0);
    // La cuenta atrás se puede cancelar.
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    await page.locator('#dl-countdown').waitFor();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.waitForTimeout(3500);
    assert.equal(await page.getByText(/Guardando en disco/).count(), 0, 'Cancelar la cuenta no graba');
    await page.locator('#dl-live [data-dl="rec-start"]').click();
    for (let index = 0; index < 3; index++) {
      await page.getByText(/Guardando en disco/).waitFor({ timeout: 25000 });
      await page.waitForTimeout(2600);
      if (index === 0) {
        await page.locator('[data-dl="rec-text"]').click();
        await page.locator('[data-dl="rec-pause"]').click();
        await page.waitForTimeout(150);
        const clock = await page.locator('#dl-clock').innerText();
        await page.waitForTimeout(1100);
        assert.equal(await page.locator('#dl-clock').innerText(), clock);
        await page.getByRole('button',{name:'Reanudar grabación'}).click();
        assert.equal(await page.evaluate(()=>DirectPrompter.state().running),false);
        await page.locator('[data-dl="rec-text"]').click();
        assert.equal(await page.evaluate(()=>DirectPrompter.state().running),true);
        await page.waitForTimeout(600);
      }
      if (index === 1) await page.locator('[data-dl="rec-pause"]').click();
      await page.getByRole('button', { name: '■ Terminar grabación' }).click();
      await page.locator('#dl-reviewbar').waitFor({ state: 'visible', timeout: 30000 });
      await page.waitForTimeout(3500);
      assert.equal(await page.evaluate(() => window.DirectLong.state.project.sections.filter(s => s.take).length), index, 'Detener no guarda la toma por su cuenta');
      assert.equal(await page.locator('#dl-countdown').count(), 0, 'Detener no arranca la siguiente sección');
      await page.getByRole('button', { name: '✓ Aprobar' }).click();
      await page.waitForFunction(n => window.DirectLong.state.project.sections.filter(s => s.take).length === n, index + 1, { timeout: 30000 });
      // Descanso: la siguiente queda lista, pero no se graba sola.
      await page.locator('#dl-rest').getByText(index < 2 ? /Lista para grabar/ : /Todo grabado/).waitFor();
      await page.waitForTimeout(4500);
      assert.equal(await page.locator('#dl-countdown').count(), 0, 'Sin cuenta atrás automática');
      assert.equal(await page.locator('#dl-rec-badge').isVisible(), false, 'No graba hasta pulsar «Grabar»');
      if (index < 2) await page.locator('#dl-rest').getByRole('button', { name: '● Grabar' }).click();
    }
    const state = await page.evaluate(() => window.DirectLong.state.project.sections.map(s => ({ take: Boolean(s.take), duration: s.take?.duration })));
    assert.ok(state.every(s => s.take && s.duration > 1), 'Las tres secciones tienen su toma');

    // El teleprompter nunca entra en la grabación: la mitad superior de la toma no está oscurecida.
    const projectId = await page.evaluate(() => window.DirectLong.state.project.id);
    const project = JSON.parse(fs.readFileSync(path.join(root, 'Directos', projectId, 'proyecto.json'), 'utf8'));
    const media = require('../backend/media.cjs');
    // La cámara nativa se conserva sin recodificar; el cuadrado se obtiene en el máster.
    assert.equal(project.sections[1].take.capture, 'native-v1');
    assert.equal(project.sections[1].take.quality.ok, true);
    const raw = path.join(root, 'Directos', projectId, ...project.sections[1].take.original.split('/'));
    const rawInfo = await media.probe(raw);
    assert.equal(rawInfo.width, project.sections[1].take.width);
    assert.equal(rawInfo.height, project.sections[1].take.height);
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].take?.master, null, { timeout: 120000 });
    const refreshed = JSON.parse(fs.readFileSync(path.join(root, 'Directos', projectId, 'proyecto.json'), 'utf8'));
    const takeFile = path.join(root, 'Directos', projectId, ...refreshed.sections[1].take.master.split('/'));
    const frame = path.join(root, 'frame.png');
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1', '-i', takeFile, '-frames:v', '1', frame]);
    const sharp = require('sharp');
    const { width, height } = await sharp(frame).metadata();
    assert.equal(width, 1080); assert.equal(height, 1080);
    const top = await sharp(frame).extract({ left: 0, top: 0, width: 1080, height: 400 }).stats();
    const bottom = await sharp(frame).extract({ left: 0, top: 680, width: 1080, height: 400 }).stats();
    const lum = s => s.channels.slice(0, 3).reduce((a, c) => a + c.mean, 0) / 3;
    assert.ok(lum(top) > lum(bottom) * 0.6, 'La zona del teleprompter no aparece en la toma (' + lum(top).toFixed(1) + ' / ' + lum(bottom).toFixed(1) + ')');

    // «Bueno hasta aquí»: se conserva la toma activa hasta un punto y solo se graba lo que sigue.
    await page.locator('.dl-sections button').nth(1).click();
    await page.getByText('Ver la toma activa').click();
    const before = await page.evaluate(() => window.DirectLong.state.project.sections[1].take);
    await page.waitForFunction(() => document.querySelector('#dl-active-video')?.readyState >= 1);
    await page.evaluate(() => { document.querySelector('#dl-active-video').currentTime = 2; });
    await page.waitForFunction(() => document.querySelector('#dl-active-video').currentTime >= 1.9);
    await page.getByRole('button', { name: /Bueno hasta aquí · seguir/ }).click();
    await page.locator('#dl-splicebar').waitFor({ state: 'visible', timeout: 30000 });
    assert.match(await page.locator('#dl-splice-info').innerText(), /Se conserva hasta 0:0[12]/);
    await page.locator('#dl-prompter-host .dl-w[data-i="4"]').click();
    assert.equal(await page.evaluate(() => DirectPrompter.state().cursor), 4, 'Tocar una palabra elige desde dónde seguir');
    for (const attempt of [0, 1]) {
      await page.getByRole('button', { name: '● Grabar desde aquí' }).click();
      await page.getByText(/Guardando en disco/).waitFor({ timeout: 25000 });
      await page.waitForTimeout(2600);
      await page.getByRole('button', { name: '■ Terminar grabación' }).click();
      await page.getByText(/Toma unida de/).waitFor({ timeout: 90000 });
      assert.equal((await page.evaluate(() => window.DirectLong.state.project.sections[1].take)).id, before.id, 'La toma activa no cambia antes de guardar');
      // Primer intento: «Descartar y repetir» vuelve a la misma marca, no al principio.
      if (!attempt) { await page.getByRole('button', { name: 'Descartar y repetir' }).click(); await page.locator('#dl-splicebar').waitFor({ state: 'visible' }); }
    }
    await page.getByRole('button', { name: '✓ Aprobar (reemplaza la toma activa)' }).click();
    await page.waitForFunction(id => window.DirectLong.state.project.sections[1].take.id !== id, before.id, { timeout: 30000 });
    const spliced = await page.evaluate(() => window.DirectLong.state.project.sections[1].take);
    assert.ok(spliced.duration > 3 && spliced.duration < before.duration + 3.5, 'Toma unida: ' + spliced.duration + ' s (antes ' + before.duration + ' s)');
    assert.equal(await page.evaluate(() => window.DirectLong.call('take.pending', { id: window.DirectLong.state.project.id }).then(l => l.length)), 0, 'Sin borradores sobrantes');

    // Edición con propuesta inteligente.
    // Edición sencilla: «Editar automáticamente» lo hace todo y deja una vista previa del video completo.
    // La lista de secciones (y «Video completo») se abre desde la barra de arriba.
    const drawer = async () => { if (!(await page.locator('.rv-drawer').count())) await page.locator('.rv-topbar [data-dl="rv-drawer"]').click(); await page.locator('.rv-drawer').waitFor(); };
    await page.getByRole('button', { name: '3 · Edición' }).click();
    await drawer();
    await page.getByRole('button', { name: 'Video completo' }).click();
    await page.getByRole('button', { name: '✨ Editar automáticamente' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-video') || !window.DirectReview.busy(), null, { timeout: 300000 });
    if (!(await page.locator('#rv-video').count())) throw Error('Sin vista previa: ' + await page.locator('#toast').innerText().catch(() => ''));
    const edited = await page.evaluate(() => window.DirectLong.state.project);
    assert.equal(edited.exports.length, 0, 'La vista previa no es una exportación');
    assert.ok(edited.preview?.file, 'Hay vista previa');
    assert.ok(edited.sections.every(x => x.layouts.length), 'Todas las partes tienen composición');
    const openLegacy=async()=>{const panel=page.locator('#rv-panel details.rv-mm-legacy');await panel.waitFor();if(!(await panel.evaluate(el=>el.open)))await panel.locator('summary').click();await page.locator('#rv-panel details.rv-mm-legacy[open]').waitFor();};
    for (const step of ['② Imágenes', '③ Diversión', '④ Música', '⑤ Exportar', '① Limpiar']) {
      await page.getByRole('button', { name: step }).click();
      if(step==='③ Diversión')await page.getByRole('button',{name:'Edición inteligente de memes',exact:true}).waitFor();
      else await page.locator('#rv-panel h2').waitFor();
    }
    // Diversión: añadir una reacción en el segundo que se está viendo y cambiarle el texto.
    await page.getByRole('button', { name: '③ Diversión' }).click();
    await openLegacy();
    await page.waitForFunction(() => document.querySelector('#rv-video')?.readyState >= 1 && isFinite(document.querySelector('#rv-video').duration));
    await page.evaluate(() => { const v = document.querySelector('#rv-video'); v.currentTime = Math.min(v.duration - 1, 7); });
    await page.waitForFunction(() => document.querySelector('#rv-video').currentTime > 6);
    const funBefore = await page.evaluate(() => window.DirectLong.state.project.sections.reduce((n, s) => n + (s.reactions || []).length, 0));
    await page.getByRole('button', { name: '＋ Reacción aquí' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections.reduce((m, s) => m + (s.reactions || []).length, 0) === n + 1, funBefore);
    await page.locator('#rv-panel details.rv-mm-legacy[open]').waitFor();
    const input = page.locator('.rv-fun-text').last();
    await input.fill('¡GOLAZO!');
    await input.dispatchEvent('change');
    await page.waitForFunction(() => window.DirectLong.state.project.sections.some(s => (s.reactions || []).some(r => r.text === '¡GOLAZO!')));
    await page.getByRole('button', { name: '① Limpiar' }).click();
    await page.getByRole('button', { name: 'Locutor' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.settings.voice.profile === 'locutor');
    await page.getByRole('button', { name: '⑤ Exportar' }).click();
    await page.locator('.rv-checks').getByText(/Tramo más largo sin cambios/).waitFor();
    await page.locator('.rv-stale').waitFor();
    // Volver a grabar desde la edición lleva a la parte que se está viendo.
    await page.waitForFunction(() => document.querySelector('#rv-video')?.readyState >= 1 && isFinite(document.querySelector('#rv-video').duration));
    await page.evaluate(() => { const v = document.querySelector('#rv-video'); v.currentTime = Math.min(v.duration - 0.5, 6); });
    await page.waitForFunction(() => document.querySelector('#rv-video').currentTime > 5);
    await page.getByRole('button', { name: '🎙 Volver a grabar esta parte' }).click();
    await page.locator('#dl-live').waitFor();
    assert.equal(await page.evaluate(() => window.DirectLong.state.tab), 'grabacion');
    // «Regrabar desde aquí»: abre la toma en ese segundo y deja lista la continuación («Bueno hasta aquí»).
    await page.getByRole('button', { name: '3 · Edición' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-video')?.readyState >= 1 && isFinite(document.querySelector('#rv-video').duration));
    await page.evaluate(() => { const v = document.querySelector('#rv-video'); v.currentTime = Math.min(v.duration - 0.5, 6); });
    await page.waitForFunction(() => document.querySelector('#rv-video').currentTime > 5);
    await page.getByRole('button', { name: '🎙 Regrabar desde aquí' }).click();
    await page.locator('#dl-splicebar').waitFor({ state: 'visible', timeout: 30000 });
    await page.getByRole('button', { name: 'Cancelar' }).click();
    // Por subsecciones, a mano: limpiar, imágenes y pantalla, extras, aprobar y pasar a la siguiente.
    await page.getByRole('button', { name: '3 · Edición' }).click();
    await page.getByRole('button', { name: 'Por secciones' }).click();
    const secId = await page.evaluate(() => window.DirectLong.state.project.sections[1].id);
    await drawer();
    await page.locator('.rv-seclist button[data-id="' + secId + '"]').click();
    assert.equal(await page.getByRole('button', { name: /✨ (Editar esta sección|Volver a editar sola)/ }).count(), 0, 'Sin edición automática');
    await page.getByRole('button', { name: '1 · ✂ Limpiar' }).waitFor();
    // (El modo «Video completo» de arriba la editó sola; aquí se empieza de cero, como una parte nueva.)
    await page.evaluate(async () => { const D = window.DirectLong, s = D.state.project.sections[1]; D.state.project = await D.call('section.update', { id: D.state.project.id, sectionId: s.id, patch: { layouts: [], cuts: [], reactions: [] } }); });
    await drawer();
    await page.locator('.rv-seclist button[data-id="' + secId + '"]').click();
    // Editor de onda (como Mis récords): la onda se dibuja y se corta audio y video.
    await page.waitForFunction(() => document.querySelectorAll('#rv-wave svg rect').length > 20, null, { timeout: 60000 });
    const center = sel => page.evaluate(q => document.querySelector(q).scrollIntoView({ block: 'center', inline: 'nearest' }), sel);
    const cutsOf = () => page.evaluate(() => window.DirectLong.state.project.sections[1].cuts.map(c => ({ id: c.id, start: c.start, end: c.end, auto: c.auto, enabled: c.enabled })));
    const cutsBefore = (await cutsOf()).length;
    await center('#rv-wave-content');
    const box = await page.locator('#rv-wave-content').boundingBox();
    await page.mouse.move(box.x + box.width * 0.30, box.y + 70);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, box.y + 70, { steps: 6 });
    await page.mouse.up();
    const sel = await page.evaluate(() => [Number(document.querySelector('#rv-wave-a').value), Number(document.querySelector('#rv-wave-b').value)]);
    assert.ok(sel[1] - sel[0] > 0.3, 'Arrastrar sobre la onda selecciona: ' + sel);
    await page.getByRole('button', { name: '✂ Cortar (audio y video)' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].cuts.length === n + 1, cutsBefore);
    const manual = (await cutsOf()).find(c => !c.auto);
    assert.ok(Math.abs(manual.start - sel[0]) < 0.06 && Math.abs(manual.end - sel[1]) < 0.06);
    assert.ok(await page.locator('#rv-wave .rv-cut-on').count() >= 1, 'El corte se ve en rojo sobre la onda');
    await page.getByRole('button', { name: '↶ Deshacer' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].cuts.length === n, cutsBefore);
    await page.getByRole('button', { name: '↷ Rehacer' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].cuts.length === n + 1, cutsBefore);
    // Eliminar un corte que está mal (🗑) y deshacerlo.
    {
      const n = (await cutsOf()).length;
      await page.locator('[data-dl="rv-cut-del"]').first().click();
      await page.waitForFunction(k => window.DirectLong.state.project.sections[1].cuts.filter(c => !c.deleted).length === k - 1, n);
      await page.getByRole('button', { name: '↶ Deshacer' }).click();
      await page.waitForFunction(k => window.DirectLong.state.project.sections[1].cuts.filter(c => !c.deleted).length === k, n);
    }
    // Tocar el corte lo selecciona y «Restaurar este corte» recupera el trozo.
    const manualId = (await cutsOf()).find(c => !c.auto).id;
    const cutEl = page.locator('#rv-wave [data-cut="' + manualId + '"]');
    await center('#rv-wave-content');
    await cutEl.scrollIntoViewIfNeeded();
    const cutBox = await cutEl.boundingBox();
    await page.mouse.click(cutBox.x + cutBox.width / 2, cutBox.y + 20);
    await page.getByRole('button', { name: '↶ Restaurar este corte' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].cuts.length === n, cutsBefore);
    // Reproducir, pausa y detener.
    await page.waitForFunction(() => document.querySelector('#rv-live').readyState >= 1, null, { timeout: 60000 });
    await page.getByRole('button', { name: '▶ Reproducir' }).click();
    await page.waitForFunction(() => !document.querySelector('#rv-live').paused && !document.querySelector('#rv-st-pause').disabled);
    await page.getByRole('button', { name: '⏸ Pausa' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-live').paused && document.querySelector('#rv-st-pause').disabled);
    await page.evaluate(() => { document.querySelector('#rv-live').currentTime = 1.2; });
    await page.getByRole('button', { name: '⏹ Detener' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-live').paused && document.querySelector('#rv-live').currentTime < 0.05);
    // Tocar la onda mueve el video en vivo.
    await page.waitForFunction(() => document.querySelector('#rv-live').readyState >= 1, null, { timeout: 60000 });
    // La posición de la onda se vuelve a medir (el panel puede haber cambiado de alto).
    let seeked = false;
    for (let i = 0; i < 4 && !seeked; i++) {
      await center('#rv-wave-content');
      const now = await page.locator('#rv-wave-content').boundingBox(), seen = await page.locator('#rv-wave-scroll').boundingBox();
      // Un punto visible de la onda que no caiga sobre un corte (tocar un corte lo elige).
      const x = await page.evaluate(([cx, cw, vx, vw]) => {
        const s = window.DirectLong.state.project.sections[1], d = s.take.duration;
        for (let px = Math.max(cx, vx) + 20; px < Math.min(cx + cw, vx + vw) - 10; px += 6) {
          const t = d * (px - cx) / cw;
          if (t > 0.8 && !s.cuts.some(c => t >= c.start - 0.1 && t <= c.end + 0.1)) return px;
        }
        return vx + vw / 2;
      }, [now.x, now.width, seen.x, seen.width]);
      await page.mouse.click(x, now.y + 70);
      seeked = await page.waitForFunction(() => document.querySelector('#rv-live').currentTime > 0.5, null, { timeout: 8000 }).then(() => true, () => false);
    }
    assert.ok(seeked, 'Tocar la onda mueve el video en vivo: ' + await page.evaluate(() => { const v = document.querySelector('#rv-live'); return v.currentTime + ' rs=' + v.readyState + ' dur=' + v.duration + ' seekable=' + v.seekable.length; }));
    // En «Limpiar» no se ven las pistas; la subsección empieza sin composición.
    assert.equal(await page.locator('#rv-wave [data-track="img"]').isVisible(), false);
    assert.equal(await page.evaluate(() => window.DirectLong.state.project.sections[1].layouts.length), 0, 'Nada se compone solo');
    // Paso 2: tres fotos propias (sin internet): Ctrl+V y «📋 Pegar».
    // RECORDS_SMALL=1 prueba una ventana pequeña (como la de la máquina de Windows de GitHub).
    if (process.env.RECORDS_SMALL) await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setMinimumSize(800, 600); w.setContentSize(1008, 681); });
    await page.getByRole('button', { name: '2 · 🖼 Imágenes' }).click();
    await page.locator('#rv-wave [data-track="img"]').waitFor();
    assert.equal(await page.locator('.rv-sections, .rv-seclist').count(), 0, 'Solo se ve la parte que editas');
    assert.equal(await page.locator('#rv-wave .wave-edit-range').count(), 0, 'En Imágenes no se ven los cortes de Limpiar');
    const imagesOf = () => page.evaluate(() => window.DirectLong.state.project.sections[1].imageIds.length);
    for (const [i, [r, g, b]] of [[200, 40, 40], [40, 160, 60], [40, 70, 200]].entries()) {
      await app.evaluate(({ clipboard, nativeImage }, c) => {
        const w = 320, h = 180, buf = Buffer.alloc(w * h * 4);
        for (let i = 0; i < w * h; i++) { buf[i * 4] = c[2]; buf[i * 4 + 1] = c[1]; buf[i * 4 + 2] = c[0]; buf[i * 4 + 3] = 255; }
        clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
      }, [r, g, b]);
      const n = await imagesOf();
      if (i === 0) { await page.locator('.rv-topbar').click({ position: { x: 5, y: 5 } }); await page.keyboard.press('Control+V'); }
      else await page.getByRole('button', { name: '📋 Pegar' }).click();
      await page.waitForFunction(k => window.DirectLong.state.project.sections[1].imageIds.length === k + 1, n, { timeout: 30000 });
    }
    assert.equal(await page.locator('#rv-panel .rv-tray-img').count() >= 3, true, 'Las fotos están en la bandeja');
    const layOf = () => page.evaluate(() => window.DirectLong.state.project.sections[1].layouts.map(l => ({ start: l.start, end: l.end, layout: l.layout, imageId: l.imageId, autoId: l.autoId })));
    // Arrastrar la primera foto (horizontal) a la pista crea un bloque «Completa + yo pequeño» y queda elegido.
    {
      // La pista al final de la ventana (la bandeja queda arriba a la derecha, a la vista).
      await page.evaluate(() => document.querySelector('#rv-wave [data-track="img"]').scrollIntoView({ block: 'end' }));
      const t0 = await page.locator('#rv-panel .rv-tray-img').first().boundingBox();
      const tr = await page.locator('#rv-wave [data-track="img"]').boundingBox(), ct = await page.locator('#rv-wave-content').boundingBox(), vw = await page.locator('#rv-wave-scroll').boundingBox();
      await page.mouse.move(t0.x + t0.width / 2, t0.y + t0.height / 2);
      await page.mouse.down();
      const drop = [Math.min(ct.x + ct.width * 0.35, vw.x + vw.width - 30), tr.y + tr.height / 2];
      await page.mouse.move(drop[0], drop[1], { steps: 10 });
      await page.mouse.up();
      await page.waitForFunction(() => window.DirectLong.state.project.sections[1].layouts.some(l => l.layout === 'H1' && l.imageId)).catch(async e => {
        throw new Error('Arrastrar a la pista: ' + JSON.stringify({ t0, tr, drop, view: await page.evaluate(() => [innerWidth, innerHeight]),
          at: await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? el.tagName + '.' + el.className : null; }, drop),
          layouts: await layOf(), images: await page.evaluate(() => window.DirectLong.state.project.images.map(i => [i.width, i.height])) }) + ' · ' + e.message);
      });
    }
    // La barra de la foto elegida (no el aviso «Arrastra una foto…») ya con sus composiciones.
    await page.locator('#rv-wave .rv-blkbar:not(.rv-blk-hint) .rv-pg').first().waitFor();
    const picked = await page.evaluate(() => window.DirectWave.state.blk[window.DirectLong.state.project.sections[1].id]);
    // Todo a la vista sin bajar: bandeja, video y pista de fotos a la vez.
    const fits = await page.evaluate(() => ['#rv-stage', '#rv-panel .rv-tray', '#rv-wave [data-track="img"]', '#rv-wave .rv-blkbar'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [q, Math.round(r.top), Math.round(r.bottom), innerHeight]; }));
    // En una ventana normal (≥ 1300 × 800) todo cabe sin bajar; en una muy pequeña se permite desplazar.
    if (await page.evaluate(() => innerWidth >= 1300 && innerHeight >= 800)) assert.ok(fits.every(([, t, b, h]) => t >= 0 && b <= h + 1), 'Sin scroll: ' + JSON.stringify(fits));
    assert.ok(await page.locator('#rv-wave .rv-blkbar .rv-pg').count() >= 13, 'Hay 9 composiciones o más (con espejos)');
    await page.locator('#rv-wave .rv-blkbar').getByRole('button', { name: 'Solo foto', exact: true }).click();
    await page.waitForFunction(t => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && l.layout === 'H2' && l.imageId), picked);
    // Composición en vivo: en un bloque «Solo imagen» se ve la foto a pantalla completa.
    await page.waitForFunction(() => document.querySelector('#rv-live').readyState >= 1, null, { timeout: 30000 });
    await page.evaluate(t => { document.querySelector('#rv-live').currentTime = t; }, picked + 0.1);
    // «Solo foto» ocupa todo lo que permite la forma de la foto (16:9 = pantalla completa; 4:3 = 75 % del ancho).
    await page.waitForFunction(() => {
      const L = window.DirectLayout, D = window.DirectLong.state.project, s = D.sections[1], t = document.querySelector('#rv-live').currentTime;
      const seg = L.fill(s.layouts, s.take.duration).find(x => t >= x.start && t < x.end), img = D.images.find(i => i.id === seg?.imageId);
      if (!img) return false;
      const want = 100 * L.boxes(seg, true, L.cropRatio(img.width, img.height, img.crop)).image.w / L.W;
      return /Solo foto/.test(document.querySelector('#rv-st-badge').textContent) && document.querySelector('#rv-st-img').style.display !== 'none' && Math.abs(parseFloat(document.querySelector('#rv-st-img').style.width) - want) < 0.2 && want >= 74;
    }).catch(async e => {
      throw new Error('Solo foto en vivo: ' + JSON.stringify(await page.evaluate(t => {
        const s = window.DirectLong.state.project.sections[1], v = document.querySelector('#rv-live'), im = document.querySelector('#rv-st-img');
        return { want: t, now: v.currentTime, ready: v.readyState, badge: document.querySelector('#rv-st-badge').textContent, display: im.style.display, width: im.style.width,
          layouts: s.layouts.map(l => [l.start, l.end, l.layout, l.imageId && l.imageId.slice(0, 4)]), images: window.DirectLong.state.project.images.map(i => [i.id.slice(0, 4), i.width, i.height, i.crop]) };
      }, picked + 0.1)) + ' · ' + e.message);
    });
    assert.ok(await page.evaluate(() => document.querySelector('#rv-st-img img').getAttribute('src').length > 0));
    await page.waitForFunction(() => /^url\(/.test(document.querySelector('#rv-st-bg').style.backgroundImage), null, { timeout: 60000 });
    await page.getByRole('button', { name: '🎥 Solo cámara' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-st-img').style.display === 'none' && document.querySelector('#rv-st-pres').style.width === '100%');
    await page.getByRole('button', { name: '🎬 Composición' }).click();
    await page.waitForFunction(() => document.querySelector('#rv-stage').classList.contains('comp') && document.querySelector('#rv-st-img').style.display !== 'none');
    // Un bloque «Solo yo» pone al presentador en el centro (900 px de 1920).
    const solo = (await layOf()).find(l => l.layout === 'A') || { start: 0.05 };
    await page.evaluate(t => { document.querySelector('#rv-live').currentTime = t; }, solo.start + 0.05);
    const expected = await page.evaluate(() => {
      const L = window.DirectLayout, s = window.DirectLong.state.project.sections[1], t = document.querySelector('#rv-live').currentTime;
      const seg = L.fill(s.layouts, s.take.duration).find(x => t >= x.start && t < x.end);
      const box = L.boxes(seg, Boolean(seg.imageId && window.DirectLong.state.project.images.some(i => i.id === seg.imageId)));
      return box.presenter ? 100 * box.presenter.size / L.W : null;
    });
    await page.waitForFunction(w => w === null ? document.querySelector('#rv-st-pres').style.width === '1px' : Math.abs(parseFloat(document.querySelector('#rv-st-pres').style.width) - w) < 0.5, expected, { timeout: 30000 }).catch(async e => {
      throw new Error('Composición: esperado ' + expected + ', hay ' + await page.evaluate(() => document.querySelector('#rv-st-pres').style.width + ' en ' + document.querySelector('#rv-live').currentTime + ' · ' + document.querySelector('#rv-st-badge').textContent) + ' · ' + e.message);
    });
    await page.screenshot({ path: path.join(os.tmpdir(), 'rv-composicion.png') });
    // Estirar el borde inicial hacia la derecha acorta el bloque; deshacer lo devuelve.
    const lay1 = (await layOf()).find(l => Math.abs(l.start - picked) < 0.02);
    await page.locator('#rv-wave [data-track="img"] .rv-blk-on .rv-blk-edge[data-edge="start"]').scrollIntoViewIfNeeded();
    const edge = await page.locator('#rv-wave [data-track="img"] .rv-blk-on .rv-blk-edge[data-edge="start"]').boundingBox();
    const pxPerSec = (await page.locator('#rv-wave-content').boundingBox()).width / (await page.evaluate(() => window.DirectLong.state.project.sections[1].take.duration));
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 + Math.min(pxPerSec * (lay1.end - lay1.start) * 0.4, 120), edge.y + edge.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(([t, end]) => window.DirectLong.state.project.sections[1].layouts.some(l => l.start > t + 0.2 && Math.abs(l.end - end) < 0.02), [picked, lay1.end]);
    await page.getByRole('button', { name: '↶ Deshacer' }).click();
    await page.waitForFunction(([t, end]) => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && Math.abs(l.end - end) < 0.02), [picked, lay1.end]);
    // Arrastrar una foto de la bandeja a la pista la pone en ese momento.
    await center('#rv-stage');
    const tray = page.locator('#rv-panel .rv-tray-img').first();
    const imageId = await tray.getAttribute('data-image');
    const trayBox = await tray.boundingBox();
    const track = await page.locator('#rv-wave [data-track="img"]').boundingBox();
    const content = await page.locator('#rv-wave-content').boundingBox();
    const dur = await page.evaluate(() => window.DirectLong.state.project.sections[1].take.duration);
    await page.mouse.move(trayBox.x + trayBox.width / 2, trayBox.y + trayBox.height / 2);
    await page.mouse.down();
    const view = await page.locator('#rv-wave-scroll').boundingBox();
    const dropX = Math.min(content.x + content.width * 0.7, view.x + view.width - 30);
    await page.mouse.move(dropX, track.y + track.height / 2, { steps: 10 });
    assert.ok(await page.locator('#rv-tray-ghost').count() === 1, 'La foto sigue al ratón');
    await page.mouse.up();
    const dropAt = dur * (dropX - content.x) / content.width;
    await page.waitForFunction(([id, t]) => window.DirectLong.state.project.sections[1].layouts.some(l => l.imageId === id && l.start <= t + 0.1 && l.end >= t - 0.1 && window.DirectLayout.usesImage(l.layout)), [imageId, dropAt]);
    assert.equal(await page.locator('#rv-tray-ghost').count(), 0);
    // Partir el bloque elegido en el cursor y quitar uno.
    const chosen = (await layOf()).find(l => l.imageId === imageId && l.start <= dropAt + 0.1 && l.end >= dropAt - 0.1);
    const count = (await layOf()).length;
    // El bloque elegido es el de la foto recién puesta (en Windows la vista puede recortar la onda).
    await page.evaluate(start => { const W = window.DirectWave; W.state.blk[window.DirectLong.state.project.sections[1].id] = start; W.refresh(); }, chosen.start);
    await page.evaluate(t => { const v = document.querySelector('#rv-live'); v.pause(); document.querySelector('#rv-live').currentTime = t; }, (chosen.start + chosen.end) / 2);
    await page.waitForFunction(t => Math.abs(document.querySelector('#rv-live').currentTime - t) < 0.2, (chosen.start + chosen.end) / 2);
    await page.locator('#rv-wave .rv-blkbar [data-dl="wv-more"]').click();
    await page.locator('#rv-wave .rv-blkbar').getByRole('button', { name: '✂ Partir en el cursor' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].layouts.length === n + 1, count);
    await page.locator('#rv-wave .rv-blkbar').getByRole('button', { name: 'Quitar esta foto' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].layouts.length === n, count);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rv-paso2.png') });
    // Recorte manual desde un bloque con foto: 9:16 cambia de familia y pide composición nueva.
    {
      const target = (await layOf()).find(l => l.imageId && l.layout !== 'A');
      await page.evaluate(start => { const W = window.DirectWave; W.state.blk[window.DirectLong.state.project.sections[1].id] = start; W.refresh(); }, target.start);
      await page.locator('#rv-wave .rv-blkbar').getByRole('button', { name: '✂ Recortar' }).click();
      await page.locator('#dc-modal').waitFor();
      await page.locator('#dc-modal').getByRole('button', { name: '9:16 (TikTok)' }).click();
      await page.waitForFunction(() => /Vertical/.test(document.querySelector('#dc-info').textContent) && document.querySelector('#dc-ok').disabled);
      // Mover el marco a la derecha arrastrándolo.
      const fr = await page.locator('#dc-frame').boundingBox();
      await page.mouse.move(fr.x + fr.width / 2, fr.y + fr.height / 2);
      await page.mouse.down();
      await page.mouse.move(fr.x + fr.width / 2 + 40, fr.y + fr.height / 2, { steps: 4 });
      await page.mouse.up();
      await page.locator('#dc-modal').getByRole('button', { name: 'Pantalla dividida' }).click();
      await page.screenshot({ path: path.join(os.tmpdir(), 'rv-recorte.png') });
      await page.locator('#dc-ok').click();
      await page.waitForFunction(t => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && l.layout === 'V2' && l.crop && l.crop.x > 0 && (img => Math.abs(l.crop.w * img.width / (l.crop.h * img.height) - 9 / 16) < 0.03)(window.DirectLong.state.project.images.find(i => i.id === l.imageId))), target.start);
      // La composición en vivo pone al presentador y la foto en mitades iguales.
      await page.evaluate(t => { document.querySelector('#rv-live').currentTime = t; }, target.start + 0.1);
      await page.waitForFunction(() => /Pantalla dividida/.test(document.querySelector('#rv-st-badge').textContent) && document.querySelector('#rv-st-pres').style.width === document.querySelector('#rv-st-img').style.width);
      // Duración: +0,5 al final y «dura» escrito a mano.
      const before = (await layOf()).find(l => Math.abs(l.start - target.start) < 0.02);
      if (!(await page.locator('#wv-b-len').count())) await page.locator('#rv-wave .rv-blkbar [data-dl="wv-more"]').click();
      await page.locator('#wv-b-len').fill('1.5');
      await page.locator('#wv-b-len').press('Enter');
      await page.waitForFunction(t => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && Math.abs(l.end - l.start - 1.5) < 0.05), target.start);
      await page.locator('#rv-wave .rv-blkbar [data-dl="wv-nudge"][data-edge="end"][data-d="0.5"]').click();
      await page.waitForFunction(t => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && Math.abs(l.end - l.start - 2) < 0.05), target.start);
      await page.locator('#wv-intensity').selectOption('fuerte');
      await page.waitForFunction(t => window.DirectLong.state.project.sections[1].layouts.some(l => Math.abs(l.start - t) < 0.02 && l.intensity === 'fuerte'), target.start);
      assert.ok(before);
    }
    // 🔎 Búsqueda inteligente: llena la sección sola (internet falso local) y cada foto trae «🔄 Otra».
    {
      const manual = (await layOf()).filter(l => l.imageId && !l.autoId).length;
      await page.locator('[data-dl="rv-smart"]').click();
      await page.waitForTimeout(300);
      await page.waitForFunction(() => !document.querySelector('[data-dl="rv-smart"][disabled]'), null, { timeout: 90000 });
      const probe = () => page.evaluate(() => ({ n: (window.DirectLong.state.project.sections[1].layouts || []).filter(l => l.autoId).length, toast: [...document.querySelectorAll('.toast, [role=status], .dl-toast')].map(e => e.textContent).join(' | '), lay: window.DirectLong.state.project.sections[1].layouts.map(l => [l.start, l.end, l.layout, !!l.imageId]), dur: window.DirectLong.state.project.sections[1].take?.duration }));
      let got = await probe();
      assert.equal((await layOf()).filter(l => l.imageId && !l.autoId).length, manual, 'Las fotos que pusiste tú se respetan');
      if (!got.n) {
        // Toma corta y llena de fotos tuyas: no queda hueco. Se quitan y se vuelve a buscar.
        await page.evaluate(async () => { const S = window.DirectLong.state, p = S.project.sections[1]; await window.DirectWave.saveLayouts(p, []); });
        await page.waitForFunction(() => !(window.DirectLong.state.project.sections[1].layouts || []).length);
        await page.locator('[data-dl="rv-smart"]').click();
        await page.waitForTimeout(300);
        await page.waitForFunction(() => !document.querySelector('[data-dl="rv-smart"][disabled]'), null, { timeout: 90000 });
        got = await probe();
      }
      assert.ok(got.n >= 1, 'La búsqueda inteligente puso fotos: ' + JSON.stringify(got));
      const autos = (await layOf()).filter(l => l.autoId);
      await page.evaluate(start => { const W = window.DirectWave; W.state.blk[window.DirectLong.state.project.sections[1].id] = start; W.refresh(); }, autos[0].start);
      const old = autos[0].imageId;
      await page.locator('#rv-wave .rv-blkbar [data-dl="wv-other"]').click();
      await page.waitForFunction(([id, img]) => window.DirectLong.state.project.sections[1].layouts.some(l => l.autoId === id && l.imageId !== img), [autos[0].autoId, old], { timeout: 60000 });
      // 🖼 Elegir: tira con las candidatas del momento; un clic la pone en ese tiempo.
      const before2 = await page.evaluate(id => window.DirectLong.state.project.sections[1].layouts.find(l => l.autoId === id).imageId, autos[0].autoId);
      await page.locator('#rv-wave .rv-blkbar [data-dl="wv-choose"]').click();
      const item = page.locator('#rv-wave .rv-pick [data-dl="wv-pick"]').first();
      if (await item.count()) {
        await page.waitForFunction(() => { const i = document.querySelector('#rv-wave .rv-pick img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 });
        await item.click();
        await page.waitForFunction(([id, img]) => window.DirectLong.state.project.sections[1].layouts.some(l => l.autoId === id && l.imageId !== img), [autos[0].autoId, before2], { timeout: 60000 });
      }
      assert.equal(await page.locator('#rv-wave .rv-blkbar [data-dl="wv-google"]').count(), 1, 'Botón de Google en las fotos automáticas');
    }
    // Extras: el editor inteligente es visible y los controles anteriores se abren bajo demanda.
    await page.getByRole('button', { name: '3 · ⭐ Extras' }).click();
    await page.getByRole('button',{name:'Edición inteligente de memes',exact:true}).waitFor();
    await page.locator('[data-track="img"]').waitFor();
    assert.equal(await page.locator('[data-track="memes"]').count(),0,'Sin pista separada de marcadores de memes');
    await openLegacy();
    await page.evaluate(() => { document.querySelector('#rv-live').currentTime = 1.5; });
    const funN = await page.evaluate(() => window.DirectLong.state.project.sections[1].reactions.length);
    await page.getByRole('button', { name: '＋ Reacción aquí' }).click();
    await page.waitForFunction(n => window.DirectLong.state.project.sections[1].reactions.length === n + 1, funN);
    assert.ok(await page.evaluate(() => window.DirectLong.state.project.sections[1].reactions.some(r => r.source === 'manual' && Math.abs(r.start - 1.5) < 0.3)));
    // Extras: música sugerida para la sección y un llamado a la acción puesto a mano.
    await page.locator('#rv-part-mood').waitFor();
    await page.locator('#rv-part-mood').selectOption('emotiva');
    await page.waitForFunction(() => window.DirectLong.state.project.sections.find(s => s.audio?.mood === 'emotiva'));
    await page.evaluate(() => { document.querySelector('#rv-live').currentTime = 2.5; });
    await page.locator('#rv-cta-type').selectOption('like');
    await page.locator('[data-dl="rv-cta-add"]').click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].ctas.some(c => c.type === 'like' && Math.abs(c.start - 2.5) < 0.3));
    await page.locator('#rv-panel [data-dl="rv-cta-del"][data-source="manual"]').first().waitFor({ timeout: 15000 });
    await page.locator('#rv-panel [data-dl="rv-cta-del"][data-source="manual"]').first().click();
    await page.waitForFunction(() => !window.DirectLong.state.project.sections[1].ctas.length);
    // Biblioteca de clips: intro del canal y un meme; el contador suma la intro.
    const summary = () => page.evaluate(() => window.DirectLong.call('timeline.summary', { id: window.DirectLong.state.project.id }));
    await page.locator('#rv-clock').getByText(/Video final/).waitFor();
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'clips-'));
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=2', '-f', 'lavfi', '-i', 'sine=f=500:d=2', '-shortest', path.join(src, 'Intro canal.mp4')]);
    await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=10:d=1', path.join(src, 'risa.gif')]);
    await page.evaluate(([a, b]) => Promise.all([window.DirectLong.call('clips.addFiles', { kind: 'intro', files: [a] }), window.DirectLong.call('clips.addFiles', { kind: 'meme', files: [b] })]), [path.join(src, 'Intro canal.mp4'), path.join(src, 'risa.gif')]);
    const noIntro = (await summary()).total;
    await drawer();
    await page.getByRole('button', { name: '📚 Biblioteca de clips' }).click();
    await page.locator('.rv-library').getByText('Intro canal').waitFor();
    await page.locator('.rv-shelf').first().getByRole('button', { name: 'Usar' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.settings.clips.intro?.name === 'Intro canal');
    const withIntro = (await summary()).total;
    assert.ok(Math.abs(withIntro - noIntro - 2) < 0.15, 'El contador suma la intro: ' + noIntro + ' → ' + withIntro);
    await page.locator('.rv-library').getByRole('button', { name: '✕ Cerrar', exact: true }).click();
    await drawer();
    assert.equal(await page.locator('#rv-clip-intro').inputValue() !== '', true, 'La intro elegida se ve en el selector');
    await page.waitForFunction(t => document.querySelector('#rv-clock b')?.textContent === Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'), withIntro);
    // Meme de la biblioteca en el segundo donde está el video.
    await page.getByRole('button', { name: '3 · ⭐ Extras' }).click();
    await openLegacy();
    await page.evaluate(() => { document.querySelector('#rv-live').currentTime = 2; });
    await page.locator('[data-dl="rv-meme-lib"]').first().click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].reactions.some(r => r.kind === 'meme' && Math.abs(r.start - 2) < 0.3));
    // Quitar la intro (la prueba exporta más abajo sin ella).
    await page.locator('#rv-clip-intro').selectOption('');
    await page.waitForFunction(() => !window.DirectLong.state.project.settings.clips.intro);
    await page.locator('.rv-topbar [data-dl="rv-drawer"]').click();
    await page.waitForFunction(() => !document.querySelector('.rv-drawer'));
    // Cortar baja el contador.
    {
      await page.getByRole('button', { name: '1 · ✂ Limpiar' }).click();
      const t0 = (await summary()).total;
      const s1 = await page.evaluate(() => window.DirectLong.state.project.sections[1].id);
      await page.evaluate(async id => { const D = window.DirectLong, s = D.state.project.sections.find(x => x.id === id); D.state.project = await D.call('section.update', { id: D.state.project.id, sectionId: id, patch: { cuts: [...s.cuts, { start: 0.2, end: 1.2, auto: false, reason: 'Corte manual' }] } }); }, s1);
      assert.ok(Math.abs(t0 - (await summary()).total - 1) < 0.1, 'Cortar 1 s baja el total');
    }
    // Limpiar: detectar silencios (umbral propio, inicio y final).
    await page.getByRole('button', { name: '1 · ✂ Limpiar' }).click();
    await page.locator('.rv-sil').getByRole('button', { name: 'Fuerte' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.settings.silence.mode === 'fuerte');
    // Al abrir la parte, la app ya detectó y aplicó los cortes sola (corte inteligente).
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].cutProposal, null, { timeout: 60000 });
    await page.locator('[data-dl="rv-silences"]').click();
    await page.locator('#toast').getByText(/cortes en rojo|No encontré nada que cortar/).waitFor({ timeout: 60000 });
    // Borrar un corte automático (ejemplo malo) antes de aprobar.
    const badCut = await page.evaluate(() => window.DirectLong.state.project.sections[1].cuts.find(c => c.auto && c.enabled)?.id);
    if (badCut) {
      await page.locator('[data-dl="rv-cut-del"][data-cut="' + badCut + '"]').click();
      await page.waitForFunction(id => window.DirectLong.state.project.sections[1].cuts.some(c => c.id === id && c.deleted), badCut);
    }
    // 🧠 Lo que aprendí: reglas en palabras sencillas.
    await page.getByRole('button', { name: '🧠 Lo que aprendí' }).click();
    await page.locator('#dc-modal .rv-brain-rules li').first().waitFor({ timeout: 60000 });
    assert.match(await page.locator('#dc-modal').innerText(), /Corto las pausas|Casi no corto/);
    await page.locator('#dc-modal [data-b="close"]').click();
    if (await page.locator('[data-dl="rv-cut-try"]').count()) {
      await page.locator('[data-dl="rv-cut-try"]').first().click();
      await page.waitForFunction(() => window.DirectWave.state.stopAt !== null || document.querySelector('#rv-live').paused === false);
    }
    await page.locator('.rv-sil').getByRole('button', { name: 'Normal' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.settings.silence.mode === 'normal');
    await center('.rv-topbar');
    await page.screenshot({ path: path.join(os.tmpdir(), 'rv-paso1.png') });
    // La sección montada se ve en «🎬 Resultado final» cuando se pide.
    await page.getByRole('button', { name: '🎬 Resultado final' }).click();
    await page.getByRole('button', { name: '🎬 Montar la sección' }).click();
    await page.locator('#rv-video').waitFor({ timeout: 300000 });
    assert.ok(await page.evaluate(() => Boolean(window.DirectLong.state.project.sections[1].preview?.file)), 'Vista previa de la sección');
    await page.getByRole('button', { name: '✂ Editar en vivo' }).click();
    // Aprobar el paso «Limpiar» de esta parte y pasar sola a la siguiente parte grabada (en el mismo paso).
    await page.locator('.rv-topbar [data-dl="rv-tab"][data-tab="limpiar"]').click();
    await page.getByRole('button', { name: '✅ Aprobar y seguir' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].steps.limpiar && !window.DirectLong.state.project.sections[1].steps.imagenes);
    assert.ok(await page.evaluate(() => !window.DirectLong.state.project.sections[1].approved), 'Falta aprobar Imágenes y Extras');
    // Al aprobar, la app aprendió de las correcciones de esta parte.
    assert.ok(await page.evaluate(async () => (await window.DirectLong.call('learn.status', { mic: window.DirectLong.state.project.sections[1].take.mic || '' })).parts >= 1), 'La app aprendió al aprobar');
    const nextId = await page.evaluate(() => window.DirectLong.state.project.sections.slice(2).find(x => x.take && !x.steps.limpiar)?.id);
    await drawer();
    await page.waitForFunction(id => document.querySelector('.rv-seclist button.active')?.dataset.id === id, nextId);
    assert.ok(await page.evaluate(() => !window.DirectLong.state.project.sections[2].steps.limpiar), 'La siguiente sigue sin aprobar');
    assert.equal(await page.locator('.rv-seclist button[data-id="' + secId + '"] .rv-marks i.ok').count(), 1, 'Marca ✂ verde en la parte aprobada');
    // Cambiar algo de un paso aprobado le quita el ✅.
    await page.evaluate(async id => { const D = window.DirectLong, s = D.state.project.sections.find(x => x.id === id); D.state.project = await D.call('section.approve', { id: D.state.project.id, sectionId: id, step: 'extras' }); }, secId);
    await page.evaluate(async id => { const D = window.DirectLong, s = D.state.project.sections.find(x => x.id === id); D.state.project = await D.call('section.update', { id: D.state.project.id, sectionId: id, patch: { reactions: [] , ctas: [{ type: 'like', start: 1 }] } }); }, secId);
    assert.ok(await page.evaluate(id => { const s = window.DirectLong.state.project.sections.find(x => x.id === id); return s.steps.limpiar && !s.steps.extras; }, secId), 'Editar Extras quita solo su ✅');
    // «Editar de nuevo» la desbloquea.
    await page.locator('.rv-seclist button[data-id="' + secId + '"]').click();
    await page.getByRole('button', { name: '✏️ Editar de nuevo' }).click();
    await page.waitForFunction(() => !window.DirectLong.state.project.sections[1].steps.limpiar);
    // ◀ ▶ recorren las partes grabadas sin aprobar.
    const partBefore = await page.locator('.rv-topbar .rv-drawer-btn').innerText();
    await page.locator('.rv-topbar [data-dl="rv-next"]').click();
    await page.waitForFunction(t => document.querySelector('.rv-topbar .rv-drawer-btn').innerText !== t, partBefore);
    await page.locator('.rv-topbar [data-dl="rv-prev"]').click();
    await page.waitForFunction(t => document.querySelector('.rv-topbar .rv-drawer-btn').innerText === t, partBefore);
    // El editor detallado sigue en «Ajuste fino» (modo «Video completo»).
    await drawer();
    await page.getByRole('button', { name: 'Video completo' }).click();
    await page.getByRole('button', { name: 'Ajuste fino' }).click();
    await page.locator('#ed-canvas').waitFor();
    await page.locator('.dl-sections button').nth(1).click();
    await page.getByRole('button', { name: 'Proponer composición' }).click();
    await page.getByRole('button', { name: 'Aplicar propuesta' }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections[1].layouts.length > 0);
    await page.waitForTimeout(800);

    // Exportación rápida y verificación del MP4.
    await page.getByRole('button', { name: '5 · Exportar y publicar' }).click();
    // Cierre: revisión final, enganche y 3 miniaturas.
    await page.getByRole('button', { name: 'Revisar antes de exportar' }).click();
    await page.locator('.dl-review li, .dl-finish .dl-note').first().waitFor();
    await page.getByRole('button', { name: 'Sugerir enganche' }).click();
    await page.getByRole('button', { name: /Ponerlo al inicio/ }).click();
    await page.waitForFunction(() => window.DirectLong.state.project.sections.some(s => (s.reactions || []).some(r => r.trigger === 'enganche')));
    await page.getByRole('button', { name: /Crear 3 miniaturas/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.dl-thumb img').length === 3 || /miniatura/i.test(document.querySelector('.notice, .toast, [role=alert]')?.textContent || ''), null, { timeout: 90000 });
    assert.equal(await page.locator('.dl-thumb img').count(), 3, 'Tres miniaturas: ' + await page.locator('.notice, .toast, [role=alert]').allInnerTexts().catch(() => ''));
    await page.getByRole('button', { name: 'Vista previa rápida (960 × 540)' }).click();
    await page.getByText(/Vista previa lista/).waitFor({ timeout: 240000 });
    const exported = JSON.parse(fs.readFileSync(path.join(root, 'Directos', projectId, 'proyecto.json'), 'utf8')).exports.at(-1);
    const info = await media.probe(path.join(root, 'Directos', projectId, ...exported.file.split('/')));
    assert.equal(info.width, 960);
    assert.ok(info.hasAudio && info.duration > 8, 'MP4 con audio y las tres secciones');
    // 🧠 IA del editor: estado de Whisper, claves gratis y lo aprendido.
    await page.getByRole('button', { name: '🧠 IA del editor' }).click();
    await page.getByText('🤖 IA directa (gratis)').waitFor();
    await page.getByText(/correcciones tuyas aprendidas/).waitFor();
    await page.getByRole('button', { name: '5 · Exportar y publicar' }).click();
    assert.equal(exported.chapters.length, 3);

    // Los apartados existentes siguen funcionando.
    await page.getByRole('button', { name: 'Inicio', exact: true }).click();
    await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor();
    assert.equal(await page.locator('#direct-view').isHidden(), true);
    await page.getByRole('button', { name: '▣   Videos largos' }).click().catch(() => page.locator('[data-action="weeks"]').click());
    await page.locator('#view h1').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('Videos largos directos: flujo completo verificado en Electron');
  } catch (error) {
    if (process.env.DIRECT_DEBUG && page) {
      await page.screenshot({ path: process.env.DIRECT_DEBUG }).catch(() => {});
      console.error('Aviso visible:', await page.locator('#toast').innerText().catch(() => ''));
    }
    throw error;
  } finally {
    fakeWeb?.close();
    await app?.close().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exit(1); });
