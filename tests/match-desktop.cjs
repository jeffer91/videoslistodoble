'use strict';
/**
 * Prueba de extremo a extremo de ⚽ Partidos en Electron: menú → nuevo partido →
 * «Copiar formato» al portapapeles → «Pegar» las alineaciones, los eventos y las
 * estadísticas → marcador, formaciones dibujadas (número y apellido), minuto con
 * cambios y expulsión, momentos clave, escudo pegado y guardado → editar a mano
 * → volver a la lista → salir a otra sección sin dejar la vista abierta.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'partidos-desk-'));
  const switches = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=fps=30', '--disable-gpu'];
  if (process.platform === 'linux' && !process.env.DISPLAY) switches.push('--headless', '--ozone-platform=headless', '--no-sandbox');
  const executablePath = process.env.RECORDS_DESKTOP_EXECUTABLE;
  // YouTube falso + servidor RTMP local para probar la transmisión sin salir a internet.
  const mediaTool = require('../backend/media.cjs');
  const yt = await require('./fake-youtube.cjs').fakeYouTube({ dir: root, ffmpeg: mediaTool.toolPath('ffmpeg') });
  let app, page;
  try {
    app = await electron.launch({ executablePath, args: [...(executablePath ? [] : [path.resolve(__dirname, '..')]), ...switches], env: { ...process.env, RECORDS_TEST_ROOT: root, RECORDS_YT_API: yt.base, RECORDS_YT_TEST_TOKEN: 'token-ok', RECORDS_LIVE_ENCODER: 'libx264' }, timeout: 30000 });
    page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    page.setDefaultTimeout(20000);
    await page.getByRole('heading', { name: 'Estudio de videos' }).waitFor();
    await page.getByRole('button', { name: 'Partidos', exact: true }).click();
    await page.getByRole('heading', { name: '⚽ Partidos' }).waitFor();
    assert.equal(await page.locator('#view').isVisible(), false, 'La vista general queda oculta');
    await page.getByRole('button', { name: '＋ Crear el primero' }).click();
    await page.getByText('Pega las alineaciones para empezar').waitFor();

    // Copiar formato → portapapeles con las instrucciones para la IA.
    await page.locator('.mt-block[data-field="lineups"]').getByRole('button', { name: '📋 Copiar formato' }).click();
    assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /EQUIPO LOCAL: Barcelona[\s\S]*FORMACIÓN: 4-3-3/);
    await page.locator('.mt-block[data-field="events"]').getByRole('button', { name: '📋 Copiar formato' }).click();
    assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /Tipos permitidos: GOL, AUTOGOL/);

    // Pegar los tres bloques (como si vinieran de ChatGPT).
    for (const [field, file] of [['lineups', 'partido-alineaciones.txt'], ['events', 'partido-eventos.txt'], ['stats', 'partido-estadisticas.txt']]) {
      await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), fixture(file));
      await page.locator('.mt-block[data-field="' + field + '"]').getByRole('button', { name: '📥 Pegar' }).click();
      await page.locator('.mt-block[data-field="' + field + '"] .mt-chip.ok').waitFor();
    }
    assert.match(await page.locator('.mt-block[data-field="lineups"] .mt-chip').innerText(), /2 equipos · 11\+11 titulares/);
    assert.equal((await page.locator('.mt-score strong').innerText()).replace(/\s/g, ''), '2-1');
    await page.getByText('LaLiga · Jornada 15 · 2026-11-29 · Estadi Olímpic').waitFor();
    // Formaciones: 22 jugadores con número y apellido.
    assert.equal(await page.locator('.mt-pitch .mt-pl').count(), 22);
    assert.ok(await page.locator('.mt-pitch .mt-name', { hasText: 'Lewandowski' }).count() === 1);
    assert.ok(await page.locator('.mt-pitch .mt-name', { hasText: 'Pedri (C)' }).count() === 1, 'El capitán lleva (C)');
    // Minuto 90: Brahim por Rodrygo y Rüdiger expulsado.
    await page.locator('#mt-minute').fill('90');
    await page.waitForFunction(() => document.querySelectorAll('.mt-pitch .mt-pl').length === 21);
    assert.ok(await page.locator('.mt-pitch .mt-name', { hasText: 'Díaz' }).count() === 1);
    assert.match(await page.locator('.mt-gone').innerText(), /Rodrygo \(🔁 64'\).*Rüdiger \(🟥 85'\)/);
    // Momentos clave y estadísticas.
    assert.deepEqual(await page.locator('.mt-moment > strong').allInnerTexts(), ['Previa · alineaciones', "12' ⚽ Lewandowski · 1-0", "45+2' ⚽ Vinícius Jr. · 1-1", "80' ⚽ Torres · 2-1", "85' 🟥 Expulsión de Rüdiger", 'Conclusión · figuras y veredicto']);
    assert.equal(await page.locator('.mt-stat').count(), 3);

    // Escudo pegado: se guarda para el equipo y sale en el marcador.
    await app.evaluate(({ clipboard, nativeImage }) => {
      const w = 120, h = 120, buf = Buffer.alloc(w * h * 4);
      for (let i = 0; i < w * h; i++) { buf[i * 4] = 68; buf[i * 4 + 1] = 0; buf[i * 4 + 2] = 165; buf[i * 4 + 3] = 255; }
      clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
    });
    await page.locator('[data-mt="crest-paste"][data-team="Barcelona"]').click();
    await page.locator('.mt-score img.mt-crest').first().waitFor();
    assert.ok(fs.existsSync(path.join(root, 'Recursos', 'Partidos', 'Escudos', 'barcelona.png')));

    // Editar a mano: un aviso aparece y se ve.
    await page.locator('.mt-block[data-field="events"]').getByRole('button', { name: '✏️ Ver y editar' }).click();
    const area = page.locator('.mt-text[data-field="events"]');
    await area.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type("\n89' CAMBIO · Barcelona · sale 99 Nadie · entra 7 Ferran Torres");
    await page.locator('.mt-block[data-field="events"] .mt-chip.warn').waitFor({ timeout: 10000 });
    assert.match(await page.locator('.mt-block[data-field="events"] .mt-warn').innerText(), /89' CAMBIO/);
    await page.screenshot({ path: path.join(os.tmpdir(), 'partido.png'), fullPage: true });

    // ── 2 · Estudio en vivo (cámara y micrófono simulados) ──
    await page.getByRole('button', { name: '2 · 🔴 Estudio en vivo' }).click();
    await page.locator('#ml-program').waitFor();
    await page.waitForFunction(() => window.MatchLive.state.camera?.videoWidth > 0, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('#ml-cam option').length >= 1 && document.querySelectorAll('#ml-mic option').length >= 1);
    // El programa empieza en «Empezamos en…» y se dibuja (no está negro).
    const lit = () => page.evaluate(() => { const c = document.getElementById('ml-program'), d = c.getContext('2d').getImageData(0, 0, 1920, 1080).data; let n = 0; for (let i = 0; i < d.length; i += 4000) n += d[i] + d[i + 1] + d[i + 2]; return n; });
    await page.waitForFunction(() => window.MatchLive.state.frame > 5);
    assert.ok(await lit() > 1000);
    // Teclas: 3 = «Solo yo» en vista previa; Enter = al aire.
    await page.locator('.ml-bar').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('3');
    await page.waitForFunction(() => window.MatchLive.state.preview === 'yo' && window.MatchLive.state.program === 'inicio');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.MatchLive.state.program === 'yo');
    assert.equal(await page.locator('.ml-scenes button.pg').innerText().then(t => t.includes('Solo yo')), true);
    // Marca: rótulo y logo pegado (como data: para no bloquear la grabación).
    await page.locator('#ml-handle').fill('@11records');
    await page.locator('#ml-handle').press('Tab');
    await page.waitForFunction(() => window.MatchLive.state.brand.handle === '@11records');
    await app.evaluate(({ clipboard, nativeImage }) => {
      const w = 100, h = 100, buf = Buffer.alloc(w * h * 4);
      for (let i = 0; i < w * h; i++) { buf[i * 4 + 1] = 200; buf[i * 4 + 3] = 255; }
      clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
    });
    await page.locator('[data-ml="brand-paste"][data-kind="logo"]').click();
    await page.waitForFunction(() => window.MatchLive.state.img.logo?.src.startsWith('data:image/png'));
    // Silenciar con M: aviso grande.
    await page.keyboard.press('m');
    await page.locator('.ml-mute-warn').waitFor();
    assert.equal(await page.evaluate(() => window.MatchLive.state.mic.getAudioTracks()[0].enabled), false);
    await page.keyboard.press('m');
    await page.waitForFunction(() => !document.querySelector('.ml-mute-warn'));
    // Grabar ~3 s, mostrar un evento, ⭐ marcar con K, cambiar a Previa y detener.
    await page.getByRole('button', { name: '● Grabar en mi PC' }).click();
    await page.locator('#ml-rec-time').waitFor();
    await page.locator('[data-ml="card"]').first().click();
    assert.ok(await page.evaluate(() => window.MatchLive.state.card?.event.type === 'GOL'));
    await page.keyboard.press('k');
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3000);
    assert.ok(await page.locator('#ml-program').count() === 1, 'El lienzo es el mismo aunque la pantalla se redibuje');
    await page.getByRole('button', { name: '⏹ Detener grabación' }).click();
    await page.getByText(/💾 Guardado: \d{8}-\d{6}\.webm/).waitFor({ timeout: 30000 });
    const lives = path.join(root, 'Partidos', await page.evaluate(() => window.MatchStudio.state.id), 'Lives');
    const webm = fs.readdirSync(lives).find(f => f.endsWith('.webm'));
    const meta = JSON.parse(fs.readFileSync(path.join(lives, webm.replace('.webm', '.json')), 'utf8'));
    assert.equal(meta.markers.length, 1);
    assert.equal(meta.markers[0].scene, 'yo');
    const media = require('../backend/media.cjs');
    const info = await media.probe(path.join(lives, webm));
    assert.ok(info.duration > 2 && info.width === 1920 && info.height === 1080 && info.hasAudio, 'Grabación 1080p con sonido: ' + JSON.stringify(info));
    await page.screenshot({ path: path.join(os.tmpdir(), 'estudio.png') });
    // ── Fase 3: pizarra táctica, yo + jugador, estadísticas y notas ──
    // Guarda lo que está al aire (1920 × 1080) para revisarlo.
    const shot = async name => { const url = await page.evaluate(() => document.getElementById('ml-program').toDataURL('image/png')); fs.writeFileSync(path.join(os.tmpdir(), 'live-' + name + '.png'), Buffer.from(url.split(',')[1], 'base64')); };
    await page.locator('#mb-svg').waitFor();
    const svgPoint = async (u, v) => {
      await page.locator("#mb-svg").scrollIntoViewIfNeeded();
      return page.evaluate(([u, v]) => { const s = document.getElementById('mb-svg'), m = s.getScreenCTM(), pt = s.createSVGPoint(); pt.x = u * 1050; pt.y = v * 680; const r = pt.matrixTransform(m); return [r.x, r.y]; }, [u, v]);
    };
    const dragSvg = async (from, to) => { const [x1, y1] = await svgPoint(...from), [x2, y2] = await svgPoint(...to); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 8 }); await page.mouse.up(); };
    // Mover a Lewandowski (home:9) hacia el área rival.
    const lewa = await page.evaluate(() => window.MatchBoard.players(window.MatchLive.state.data.analysis, window.MatchLive.state.board).find(p => p.key === 'home:9'));
    await page.locator('#mb-svg').scrollIntoViewIfNeeded();
    await dragSvg([lewa.u, lewa.v], [0.85, 0.45]);
    await page.waitForFunction(() => Math.abs(window.MatchLive.state.board.players['home:9']?.x - 0.85) < 0.02);
    // Dibujar un pase, una zona, poner el balón y resaltar a Pedri.
    await page.locator('[data-ml="board-tool"][data-tool="pase"]').click();
    await dragSvg([0.5, 0.5], [0.8, 0.45]);
    await page.waitForFunction(() => window.MatchLive.state.board.lines.length === 1);
    await page.locator('[data-ml="board-tool"][data-tool="rect"]').click();
    await dragSvg([0.75, 0.3], [0.95, 0.7]);
    await page.locator('[data-ml="board-tool"][data-tool="balon"]').click();
    { const [x, y] = await svgPoint(0.8, 0.45); await page.mouse.click(x, y); }
    await page.locator('[data-ml="board-tool"][data-tool="resaltar"]').click();
    { const pedri = await page.evaluate(() => window.MatchBoard.players(window.MatchLive.state.data.analysis, window.MatchLive.state.board).find(p => p.key === 'home:8')); const [x, y] = await svgPoint(pedri.u, pedri.v); await page.mouse.click(x, y); }
    const board = await page.evaluate(() => window.MatchLive.state.board);
    assert.equal(board.lines.length, 1); assert.equal(board.lines[0].type, 'pase');
    assert.equal(board.zones.length, 1); assert.ok(board.ball && Math.abs(board.ball.x - 0.8) < 0.02);
    assert.deepEqual(board.highlight, ['home:8']);
    // Borrar el pase con la goma.
    await page.locator('[data-ml="board-tool"][data-tool="borrar"]').click();
    { const [x, y] = await svgPoint(0.65, 0.475); await page.mouse.click(x, y); }
    await page.waitForFunction(() => window.MatchLive.state.board.lines.length === 0);
    // Media cancha derecha y guardar/cargar la jugada.
    await page.locator('#mb-view').selectOption('right');
    await page.locator('#mb-play-name').fill('Así llegó el 1-0');
    await page.locator('[data-ml="play-save"]').click();
    await page.waitForFunction(() => window.MatchLive.state.data.project.plays.length === 1);
    await page.locator('[data-ml="board-clear"]').click();
    await page.waitForFunction(() => window.MatchLive.state.board.zones.length === 0);
    await page.getByRole('button', { name: '▶ Así llegó el 1-0' }).click();
    await page.waitForFunction(() => window.MatchLive.state.board.zones.length === 1 && window.MatchLive.state.board.view === 'right');
    // Escena 4 al aire.
    await page.locator('.ml-bar').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('4'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.MatchLive.state.program === 'tactica');
    await page.waitForTimeout(300);
    await shot('pizarra');
    // Yo + jugador: Lewandowski, etiqueta propia y foto pegada.
    await page.locator('[data-ml="panel"][data-panel="jugador"]').click();
    await page.locator('#ml-feat-player').selectOption('home:9');
    await page.locator('#ml-new-label').fill('🧱 El muro');
    await page.locator('[data-ml="label-add"]').click();
    await page.waitForFunction(() => window.MatchLive.state.featured.label === '🧱 El muro');
    await app.evaluate(({ clipboard, nativeImage }) => {
      const w = 300, h = 400, buf = Buffer.alloc(w * h * 4);
      for (let i = 0; i < w * h; i++) { buf[i * 4] = 200; buf[i * 4 + 1] = 120; buf[i * 4 + 2] = 40; buf[i * 4 + 3] = 255; }
      clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
    });
    await page.getByRole('button', { name: '📋 Pegar', exact: true }).click();
    await page.waitForFunction(() => window.MatchLive.state.photos['home:9']?.src.startsWith('data:image/png'));
    assert.ok(fs.existsSync(path.join(root, 'Recursos', 'Partidos', 'Jugadores', 'barcelona--robert-lewandowski.png')));
    // Notas: 8,5 para Lewandowski.
    await page.locator('[data-ml="panel"][data-panel="notas"]').click();
    await page.locator('[data-rate="home:9"]').fill('8.5');
    await page.locator('[data-rate="home:9"]').press('Tab');
    await page.waitForFunction(() => window.MatchLive.state.data.project.ratings['home:9'] === 8.5);
    await page.locator('.ml-bar').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('5'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.MatchLive.state.program === 'jugador');
    await page.waitForTimeout(300);
    await shot('jugador');
    for (const [k, sc] of [['6', 'estadisticas'], ['7', 'notas']]) {
      await page.keyboard.press(k); await page.keyboard.press('Enter');
      await page.waitForFunction(s => window.MatchLive.state.program === s, sc);
      await page.waitForTimeout(200);
      await shot(sc);
    }
    assert.ok(await lit() > 1000);
    // ── Fase 4: 📡 YouTube (API falsa y servidor RTMP local) ──
    await page.locator('.ml-yt').getByText('Canal de prueba').waitFor();
    assert.match(await page.locator('#yt-title').inputValue(), /^🔴 EN VIVO · Análisis Barcelona 2-1 Real Madrid/);
    assert.match(await page.locator('#yt-desc').inputValue(), /⚽ 12' Lewandowski · Barcelona/);
    assert.equal(await page.locator('#yt-privacy').inputValue(), 'unlisted', 'Por defecto no listado');
    await page.locator('#yt-title').fill('🔴 Análisis de prueba');
    await page.locator('#yt-title').press('Tab');
    await page.getByRole('button', { name: '1 · Preparar live' }).click();
    await page.locator('.ml-yt.on').getByText(/youtu\.be\/bc\d+/).waitFor({ timeout: 30000 });
    const insert = yt.calls.find(c => c.path === '/youtube/v3/liveBroadcasts' && c.method === 'POST');
    assert.equal(insert.body.snippet.title, '🔴 Análisis de prueba');
    assert.ok(yt.calls.some(c => c.path === '/upload/youtube/v3/thumbnails/set' && c.body > 5000), 'Miniatura automática subida');
    // ── Fase 5: 💬 chat en pantalla, filtro, 🙈, ⭐ destacar, Super Chat y votación !mvp ──
    yt.state.chat = [
      { id: 'c1', snippet: { displayMessage: 'Qué partidazo' }, authorDetails: { displayName: 'Ana' } },
      { id: 'c2', snippet: { displayMessage: 'mira mi canal www.spam.com' }, authorDetails: { displayName: 'Spam' } },
      { id: 'c3', snippet: { type: 'superChatEvent', displayMessage: 'Grande', superChatDetails: { amountDisplayString: '$10.00', amountMicros: '10000000', tier: 3 } }, authorDetails: { displayName: 'Luis' } },
      { id: 'c4', snippet: { displayMessage: '!mvp 9' }, authorDetails: { displayName: 'Ana' } },
      { id: 'c5', snippet: { displayMessage: '!mvp 9' }, authorDetails: { displayName: 'Eva' } }
    ];
    await page.locator('[data-ml="mvp-toggle"]').click();
    await page.waitForFunction(() => window.MatchLive.state.chat.messages.length >= 5, null, { timeout: 30000 });
    const chatState = await page.evaluate(() => { const c = window.MatchLive.state.chat; return { spam: c.messages.find(m => m.id === 'c2').ok, ana: c.messages.find(m => m.id === 'c1').ok, supers: c.supers.length + (c.superShow ? 1 : 0), tally: window.MatchLive.mvpTally() }; });
    assert.equal(chatState.spam, false, 'Los links no salen en pantalla');
    assert.equal(chatState.ana, true);
    assert.equal(chatState.supers, 1, 'El Super Chat sale con su importe');
    assert.equal(chatState.tally[0]?.votes, 2, 'Votos !mvp contados: ' + JSON.stringify(chatState.tally));
    await page.locator('.ml-chat-list li', { hasText: 'Qué partidazo' }).locator('[data-ml="chat-hide"]').click();
    await page.waitForFunction(() => window.MatchLive.state.chat.hidden.has('c1'));
    await page.locator('.ml-chat-list li', { hasText: 'Grande' }).locator('[data-ml="chat-feature"]').click();
    await page.waitForFunction(() => window.MatchLive.state.chat.featured?.id === 'c3');
    await page.locator('#ml-chat-words').fill('partidazo');
    await page.locator('#ml-chat-words').press('Tab');
    await page.waitForFunction(() => window.MatchLive.state.chat.messages.find(m => m.id === 'c1').ok === false);
    // ── Fase 6: la mezcla de audio (micrófono + música + sonidos) es lo que se transmite ──
    assert.ok(await page.evaluate(() => Boolean(window.MatchLive.state.mix?.dest.stream.getAudioTracks().length)), 'Hay mezcla de audio');
    await page.locator('[data-ml="thumb-save"]').click();
    await page.getByText(/🖼 Miniatura guardada/).waitFor();
    await page.getByRole('button', { name: '🔴 Empezar transmisión' }).click();
    await page.getByRole('button', { name: '⏹ Terminar live' }).waitFor();
    assert.equal(await page.evaluate(() => window.MatchLive.busy()), true, 'Mientras transmite no deja salir');
    await page.waitForTimeout(5000);
    yt.state.streamStatus = 'active'; yt.state.status = 'live';
    await page.locator('.ml-chip.live', { hasText: 'EN VIVO' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '⏹ Terminar live' }).click();
    await page.getByText(/⏹ Live terminado/).waitFor({ timeout: 30000 });
    await yt.waitRtmp();
    const sent = await mediaTool.probe(yt.state.received);
    assert.ok(sent.width === 1920 && sent.height === 1080 && sent.hasAudio && sent.duration > 3, 'YouTube recibió 1080p con sonido: ' + JSON.stringify(sent));
    assert.ok(yt.calls.some(c => c.path === '/youtube/v3/liveBroadcasts/transition' && c.query.broadcastStatus === 'complete'));
    assert.equal(await page.evaluate(() => window.MatchLive.busy()), false);

    // Volver a la pestaña del partido apaga la cámara.
    await page.getByRole('button', { name: '1 · Partido' }).click();
    await page.waitForFunction(() => !window.MatchLive.state.on && !window.MatchLive.state.camera);

    // Lista y salida.
    await page.getByRole('button', { name: '← Partidos' }).click();
    await page.locator('.mt-card', { hasText: 'Barcelona' }).waitFor();
    assert.match(await page.locator('.mt-card').innerText(), /2 - 1/);
    await page.getByRole('button', { name: 'Videos largos directos', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('match-view').hidden && !document.getElementById('direct-view').hidden);
    await page.getByRole('button', { name: 'Partidos', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('match-view').hidden && document.getElementById('direct-view').hidden);
    await page.getByRole('button', { name: 'Inicio', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('match-view').hidden && !document.getElementById('view').hidden);
    assert.deepEqual(errors, []);
    console.log('✓ Partidos: datos del partido y estudio en vivo (escenas, teclas, marca, silencio, grabación con ⭐)');
  } catch (error) {
    if (page && process.env.DIRECT_DEBUG) await page.screenshot({ path: process.env.DIRECT_DEBUG, fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await app?.close().catch(() => {});
    await yt.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exit(1); });
