'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../backend/match-data.cjs');
const match = require('../backend/match.cjs');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const texts = { lineups: fixture('partido-alineaciones.txt'), events: fixture('partido-eventos.txt'), stats: fixture('partido-estadisticas.txt') };

test('alineaciones: datos del partido, colores, formación, capitán y apellidos, aunque venga con negritas', () => {
  const r = M.parseLineups(texts.lineups);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.info.league, 'LaLiga · Jornada 15');
  assert.equal(r.info.date, '2026-11-29');
  const [home, away] = r.teams;
  assert.equal(home.side, 'home'); assert.equal(away.side, 'away');
  assert.deepEqual(home.colors, ['#a50044', '#004d98']);
  assert.equal(home.formation, '4-3-3');
  assert.equal(home.coach, 'Hansi Flick');
  assert.equal(home.starters.length, 11);
  const pedri = home.starters.find(p => p.number === 8);
  assert.equal(pedri.position, 'MC'); assert.equal(pedri.captain, true); assert.equal(pedri.short, 'Pedri');
  assert.equal(home.starters.find(p => p.number === 21).short, 'de Jong');
  assert.equal(home.starters.find(p => p.number === 19).short, 'Lamine Yamal');
  // Otros separadores: «1. Nombre (POR)» y «20 - Nombre - LI».
  assert.equal(away.starters[0].short, 'Courtois'); assert.equal(away.starters[0].position, 'POR');
  assert.equal(away.starters[1].position, 'LI');
  assert.equal(away.starters.find(p => p.number === 7).short, 'Vinícius Jr.');
});

test('alineaciones con errores: avisos claros (titulares, dorsal repetido, formación, color, falta un equipo)', () => {
  const r = M.parseLineups('EQUIPO LOCAL: Uno\nFORMACIÓN: 4-4-3\nTITULARES:\n1 A · POR\n1 B · DFC\nlínea rara\n');
  const all = r.warnings.join(' | ');
  assert.match(all, /Faltan equipos/);
  assert.match(all, /2 titulares/);
  assert.match(all, /dorsal repetido 1/);
  assert.match(all, /suma 11/);
  assert.match(all, /falta el COLOR/);
  assert.match(all, /No entendí la línea «línea rara»/);
});

test('eventos: minutos con añadido, equipos por nombre parcial, cambios, autogol y marcador', () => {
  const L = M.parseLineups(texts.lineups);
  const E = M.parseEvents(texts.events + "\n88' AUTOGOL · Barcelona · 5 Cubarsí\n90 JUGADA · disparo al palo", L.teams);
  assert.deepEqual(M.minute("45+2'"), { label: "45+2'", value: 45.02, base: 45, extra: 2 });
  assert.deepEqual(E.events.map(e => e.minute), ["12'", "34'", "45+2'", "60'", "64'", "71'", "78'", "80'", "85'", "88'", "90'"]);
  const sub = E.events.find(e => e.minute === "64'");
  assert.equal(sub.team, 'away', '«Madrid» encuentra a Real Madrid');
  assert.equal(sub.out.number, 10); assert.equal(sub.in.number, 21);
  assert.equal(E.events.find(e => e.minute === "12'").assist.number, 19);
  assert.equal(E.events.find(e => e.minute === "45+2'").detail, 'penal');
  assert.equal(E.events.find(e => e.type === 'AUTOGOL').scorer, 'away', 'El autogol suma al rival');
  assert.equal(E.events.at(-1).type, 'CLAVE', 'JUGADA es una jugada clave');
  const sc = M.scoreline(E.events, E.final);
  assert.deepEqual(sc.score, { home: 2, away: 2 });
  assert.match(sc.warnings[0], /FINAL dice 2-1 pero los goles suman 2-2/);
});

test('quién está en la cancha en cada minuto y momentos clave del live', () => {
  const a = M.analyze(texts);
  assert.equal(a.title, 'Barcelona 2-1 Real Madrid');
  assert.deepEqual(a.warnings, { lineups: [], events: [], stats: [] });
  const madrid = a.teams[1];
  assert.equal(M.onField(madrid, a.events, 30).players.length, 11);
  const late = M.onField(madrid, a.events, 90);
  assert.equal(late.players.length, 10, 'Rüdiger expulsado');
  assert.ok(late.players.some(p => p.number === 21) && !late.players.some(p => p.number === 10), 'Brahim por Rodrygo');
  assert.equal(late.players.find(p => p.number === 21).slot, madrid.starters.findIndex(p => p.number === 10), 'El que entra ocupa el sitio del que sale');
  assert.deepEqual(a.moments.map(b => b.kind), ['previa', 'momento', 'momento', 'momento', 'momento', 'conclusion']);
  assert.equal(a.moments[1].title, "12' ⚽ Lewandowski · 1-0");
  assert.equal(a.moments[3].title, "80' ⚽ Torres · 2-1");
  assert.equal(a.moments[3].events.length, 5, 'Del 45+2 al 80: cambios, VAR, jugada clave y el gol');
  assert.match(a.moments[4].title, /Expulsión de Rüdiger/);
  assert.equal(M.positions('4-3-3').length, 11);
  assert.deepEqual(a.stats.map(s => s.label), ['Posesión', 'XG', 'Tiros']);
  assert.equal(a.stats[1].home, 2.31);
  assert.equal(a.stats[0].percent, true);
  // Cambios imposibles avisan.
  const bad = M.analyze({ ...texts, events: "60' CAMBIO · Barcelona · sale 7 Ferran Torres · entra 19 Lamine Yamal" });
  assert.match(bad.warnings.events.join(' '), /no estaba en la cancha/);
});

test('proyectos de partido: crear, pegar, guardar, listar, escudo compartido y borrar', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'partidos-'));
  try {
    const { project } = match.create(root);
    let v = match.save(root, { id: project.id, field: 'lineups', text: texts.lineups });
    v = match.save(root, { id: project.id, field: 'events', text: texts.events });
    assert.equal(v.project.title, 'Barcelona 2-1 Real Madrid');
    assert.equal(v.analysis.teams[0].crest, null);
    const png = await require('sharp')({ create: { width: 300, height: 200, channels: 4, background: { r: 165, g: 0, b: 68, alpha: 1 } } }).png().toBuffer();
    const url = await match.saveCrest(root, 'Barcelona', png);
    assert.match(url, /^records:\/\/direct\/crest\/barcelona\.png\?v=\d+$/);
    assert.ok(match.crestFile(root, 'barcelona.png') && !match.crestFile(root, '../x.png'));
    const list = match.list(root);
    assert.equal(list.length, 1);
    assert.deepEqual(list[0].score, { home: 2, away: 1 });
    assert.ok(list[0].teams[0].crest, 'El escudo sale en la lista y en cualquier partido del Barcelona');
    assert.throws(() => match.save(root, { id: project.id, field: 'otro', text: '' }), /Dato desconocido/);
    assert.throws(() => match.read(root, '../x'), /Partido desconocido/);
    assert.deepEqual(match.remove(root, project.id), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('estudio: marca del canal, imágenes del lienzo como data: y grabación por fragmentos con momentos', async () => {
  const studio = require('../backend/match-studio.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-'));
  try {
    let brand = studio.saveBrand(root, { handle: '@11records<script>', countdown: 99, camera: { id: 'abc', label: 'USB Cam' } });
    assert.equal(brand.handle, '@11recordsscript');
    assert.equal(brand.countdown, 30);
    assert.deepEqual(brand.camera, { id: 'abc', label: 'USB Cam' });
    const png = await require('sharp')({ create: { width: 800, height: 600, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
    brand = await studio.saveBrandImage(root, 'overlay', png);
    const meta = await require('sharp')(path.join(root, 'Recursos', 'Partidos', 'Marca', brand.overlay)).metadata();
    assert.deepEqual([meta.width, meta.height, meta.hasAlpha], [1920, 1080, true], 'El overlay queda a 1920 × 1080 con transparencia');
    brand = await studio.saveBrandImage(root, 'logo', png);
    await assert.rejects(studio.saveBrandImage(root, 'otro', png), /desconocida/);
    const { project } = match.create(root);
    match.save(root, { id: project.id, field: 'lineups', text: texts.lineups });
    await match.saveCrest(root, 'Barcelona', png);
    const imgs = studio.canvasImages(root, project.id);
    assert.match(imgs.crests.home, /^data:image\/png;base64,/);
    assert.equal(imgs.crests.away, null);
    assert.match(imgs.logo, /^data:image\/png;base64,/);
    assert.equal(imgs.sponsor, null);
    assert.equal(studio.removeBrandImage(root, 'logo').logo, null);
    // Grabación local.
    const { rec } = studio.recBegin(root, { id: project.id });
    assert.match(rec, /^\d{8}-\d{6}$/);
    studio.recAppend(root, { id: project.id, rec, sequence: 0, data: Buffer.from('hola ').toString('base64') });
    assert.throws(() => studio.recAppend(root, { id: project.id, rec, sequence: 5, data: 'AA==' }), /Fragmento inválido/);
    studio.recAppend(root, { id: project.id, rec, sequence: 1, data: Buffer.from('mundo').toString('base64') });
    const end = studio.recEnd(root, { id: project.id, rec, duration: 12.34, markers: [{ at: 3.21, scene: 'yo' }, { at: 'x', scene: 'previa' }] });
    assert.equal(fs.readFileSync(path.join(end.folder, end.file), 'utf8'), 'hola mundo');
    assert.deepEqual(end.markers, [{ at: 3.2, scene: 'yo', note: '' }, { at: 0, scene: 'previa', note: '' }]);
    assert.equal(studio.recordings(root, project.id).length, 1);
    assert.throws(() => studio.recAppend(root, { id: project.id, rec, sequence: 2, data: 'AA==' }), /Grabación desconocida/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('pizarra y notas: se limpian y guardan en el partido; fotos de jugadores en la biblioteca', async () => {
  const studio = require('../backend/match-studio.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-'));
  try {
    const board = match.cleanBoard({ view: 'left', teams: 'otro', minute: 300, players: { 'home:9': { x: 2, y: -1 }, 'x:1': { x: 0.5, y: 0.5 } }, ball: { x: 0.3, y: 0.4 },
      lines: [{ type: 'pase', x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.4 }, { type: 'otro' }], zones: [{ shape: 'oval', x: 0.1, y: 0.1, w: 0.2, h: 0.3, color: 'red' }], highlight: ['home:9', 'bad'] });
    assert.deepEqual(board.players, { 'home:9': { x: 1, y: 0 } });
    assert.equal(board.view, 'left'); assert.equal(board.teams, 'both'); assert.equal(board.minute, 130);
    assert.equal(board.lines.length, 1); assert.equal(board.zones[0].shape, 'oval'); assert.deepEqual(board.highlight, ['home:9']);
    const { project } = match.create(root);
    match.save(root, { id: project.id, field: 'lineups', text: texts.lineups });
    let v = match.saveLive(root, { id: project.id, plays: [{ name: 'Así llegó el 1-0 <b>', board }], ratings: { 'home:9': 8.3, 'away:7': '6', 'home:8': '', 'zz:1': 5 } });
    assert.equal(v.project.plays[0].name, 'Así llegó el 1-0 b');
    assert.match(v.project.plays[0].id, /^[a-f0-9]{8}$/, 'Una jugada nueva recibe su id (no «undefined»)');
    assert.deepEqual(v.project.ratings, { 'home:9': 8.5, 'away:7': 6 }, 'Notas de 1 a 10 en medios puntos');
    v = match.saveLive(root, { id: project.id, ratings: { 'home:9': 11 } });
    assert.deepEqual(v.project.ratings, { 'home:9': 10 });
    assert.equal(match.read(root, project.id).plays.length, 1, 'Las jugadas siguen guardadas');
    // Foto de jugador: se guarda por equipo y nombre y vale para cualquier partido.
    const png = await require('sharp')({ create: { width: 1200, height: 1600, channels: 3, background: { r: 10, g: 20, b: 200 } } }).png().toBuffer();
    const url = await studio.savePlayerPhoto(root, { team: 'Barcelona', name: 'Robert Lewandowski' }, png);
    assert.match(url, /^data:image\/png;base64,/);
    assert.deepEqual(studio.playerPhotos(root, project.id), { 'home:9': true });
    const meta = await require('sharp')(path.join(root, 'Recursos', 'Partidos', 'Jugadores', 'barcelona--robert-lewandowski.png')).metadata();
    assert.ok(meta.height === 900 && meta.width === 675, 'Se reduce sin deformar');
    await assert.rejects(studio.savePlayerPhoto(root, { team: '', name: 'x' }, png), /Elige el jugador/);
    assert.ok(studio.LABELS.includes('🪵 El tronco'));
    assert.deepEqual(studio.saveBrand(root, { labels: ['🧱 El muro', '🧱 El muro', '', 'x'.repeat(80)] }).labels, ['🧱 El muro', 'x'.repeat(40)]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('transmisión a YouTube: crea el live, envía la señal H.264/AAC por RTMP y lo cierra', { timeout: 180000 }, async () => {
  const media = require('../backend/media.cjs');
  const { createLive, pickEncoder } = require('../backend/match-youtube.cjs');
  const { fakeYouTube } = require('./fake-youtube.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-live-'));
  const ffmpeg = media.toolPath('ffmpeg');
  process.env.RECORDS_LIVE_ENCODER ??= 'libx264'; // en la máquina de pruebas no hay tarjeta gráfica
  const yt = await fakeYouTube({ dir, ffmpeg });
  try {
    let refreshed = 0;
    const events = [];
    const live = createLive({ root: dir, ffmpeg, base: yt.base, token: async force => { if (force) refreshed++; return refreshed || !force ? 'token-ok' : 'token-ok'; }, send: e => events.push(e) });
    await assert.rejects(live.prepare({ title: '   ' }), /Escribe el título/);
    const thumb = await require('sharp')({ create: { width: 1280, height: 720, channels: 3, background: '#335' } }).jpeg().toBuffer();
    const ready = await live.prepare({ title: '🔴 Análisis <Barcelona 2-1 Real Madrid>', description: 'Notas y táctica', privacy: 'unlisted', latency: 'low', thumbnail: thumb });
    assert.equal(ready.watchUrl, 'https://youtu.be/' + yt.state.broadcast.id);
    assert.equal(ready.liveChatId, 'chat1');
    const insert = yt.calls.find(c => c.path === '/youtube/v3/liveBroadcasts' && c.method === 'POST');
    assert.equal(insert.body.snippet.title, '🔴 Análisis Barcelona 2-1 Real Madrid');
    assert.deepEqual([insert.body.status.privacyStatus, insert.body.status.selfDeclaredMadeForKids], ['unlisted', false]);
    assert.deepEqual([insert.body.contentDetails.enableAutoStart, insert.body.contentDetails.enableAutoStop, insert.body.contentDetails.latencyPreference], [true, false, 'low'], 'Empieza solo; no se cierra si se corta el internet');
    assert.ok(yt.calls.some(c => c.path === '/youtube/v3/liveBroadcasts/bind' && c.query.streamId === 'stream1'));
    assert.ok(yt.calls.some(c => c.path === '/upload/youtube/v3/thumbnails/set' && c.type === 'image/jpeg' && c.body > 1000), 'Miniatura subida');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'Recursos', 'Partidos', 'youtube-live.json'), 'utf8')), { stream1080p: 'stream1' }, 'La clave se reutiliza');
    // Señal: un WebM 1080p con sonido, por fragmentos como los manda la pantalla.
    const webm = path.join(dir, 'lienzo.webm');
    await media.command(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=5', '-f', 'lavfi', '-i', 'sine=f=440:d=5', '-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '4M', '-c:a', 'libopus', '-shortest', webm]);
    assert.equal(pickEncoder(ffmpeg).name, 'libx264');
    const started = live.start();
    assert.equal(started.sending, true);
    const data = fs.readFileSync(webm);
    for (let i = 0; i < data.length; i += 64 * 1024) { live.write(data.subarray(i, i + 64 * 1024).toString('base64')); await new Promise(r => setTimeout(r, 20)); }
    yt.state.streamStatus = 'active'; yt.state.status = 'live';
    const st = await live.status();
    assert.deepEqual([st.stream, st.health, st.lifeCycle], ['active', 'good', 'live']);
    const done = await live.end();
    assert.deepEqual([done.ended, done.closed], [true, true]);
    assert.ok(yt.calls.some(c => c.path === '/youtube/v3/liveBroadcasts/transition' && c.query.broadcastStatus === 'complete'));
    await yt.waitRtmp();
    const info = await media.probe(yt.state.received);
    assert.ok(info.width === 1920 && info.height === 1080 && info.hasAudio && info.duration > 3, 'Llegó la señal 1080p con sonido: ' + JSON.stringify(info));
    const codecs = require('node:child_process').spawnSync(media.toolPath('ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', yt.state.received], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).map(x => x.trim()).sort();
    assert.deepEqual(codecs, ['aac', 'h264']);
    // Si el live nunca salió al aire, avisa en lugar de fallar.
    yt.relisten(); yt.state.status = 'ready';
    await live.prepare({ title: 'Prueba' });
    const notAired = await live.end();
    assert.equal(notAired.closed, false);
    assert.match(notAired.message, /nunca llegó a salir al aire/);
    assert.ok(events.some(e => e.kind === 'stream' && e.state === 'sending'));
  } finally { await yt.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('transmisión: si se corta la conexión avisa para reconectar y vuelve a enviar', { timeout: 120000 }, async () => {
  const media = require('../backend/media.cjs');
  const { createLive } = require('../backend/match-youtube.cjs');
  const { fakeYouTube } = require('./fake-youtube.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-recon-'));
  const ffmpeg = media.toolPath('ffmpeg');
  process.env.RECORDS_LIVE_ENCODER ??= 'libx264';
  const yt = await fakeYouTube({ dir, ffmpeg });
  try {
    const events = [];
    const live = createLive({ root: dir, ffmpeg, base: yt.base, token: async () => 'token-ok', send: e => events.push(e) });
    await live.prepare({ title: 'Reconexión' });
    const webm = path.join(dir, 'a.webm');
    await media.command(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=12', '-f', 'lavfi', '-i', 'sine=d=12', '-c:v', 'libvpx', '-deadline', 'realtime', '-c:a', 'libopus', '-shortest', webm]);
    live.start();
    const data = fs.readFileSync(webm), step = Math.ceil(data.length / 120);
    // Se envía a ritmo real (12 s); a los 3 s el servidor de YouTube se cae.
    let i = 0;
    for (; i < data.length && !events.some(e => e.state === 'reconnecting'); i += step) {
      live.write(data.subarray(i, i + step));
      await new Promise(r => setTimeout(r, 100));
      if (i >= step * 30 && !yt.closed) { yt.closed = true; await yt.close(); }
    }
    for (let k = 0; k < 100 && !events.some(e => e.state === 'reconnecting'); k++) await new Promise(r => setTimeout(r, 100));
    const ev = events.find(e => e.state === 'reconnecting');
    assert.ok(ev, 'Avisa de la reconexión');
    assert.equal(ev.reconnects, 1);
    assert.equal(live.state().sending, false);
    assert.equal(live.state().reconnects, 1);
    assert.equal(live.state().broadcastId.startsWith('bc'), true, 'El live sigue preparado para volver a enviar');
  } finally { await yt.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('transmisión: si la conexión se congela, el vigilante reinicia la señal', { timeout: 120000, skip: process.platform === 'win32' && 'SIGSTOP no existe en Windows' }, async () => {
  const media = require('../backend/media.cjs');
  const { fakeYouTube } = require('./fake-youtube.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stall-'));
  const ffmpeg = media.toolPath('ffmpeg');
  process.env.RECORDS_LIVE_ENCODER ??= 'libx264';
  process.env.RECORDS_LIVE_STALL_MS = '3000';
  delete require.cache[require.resolve('../backend/match-youtube.cjs')];
  const { createLive } = require('../backend/match-youtube.cjs');
  const yt = await fakeYouTube({ dir, ffmpeg });
  try {
    const events = [];
    const live = createLive({ root: dir, ffmpeg, base: yt.base, token: async () => 'token-ok', send: e => events.push(e) });
    await live.prepare({ title: 'Congelado' });
    const webm = path.join(dir, 'b.webm');
    await media.command(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '8M', '-c:a', 'libopus', '-shortest', webm]);
    live.start();
    const data = fs.readFileSync(webm), step = Math.ceil(data.length / 200);
    for (let i = 0, n = 0; i < data.length && !events.some(e => e.state === 'reconnecting'); i += step, n++) {
      live.write(data.subarray(i, i + step));
      if (n === 25) yt.freeze();
      await new Promise(r => setTimeout(r, 100));
    }
    const ev = events.find(e => e.state === 'reconnecting');
    assert.ok(ev, 'El vigilante detectó la señal congelada');
    assert.match(ev.message, /no avanza/);
  } finally { delete process.env.RECORDS_LIVE_STALL_MS; await yt.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('chat del live: mensajes, Super Chats y miembros normalizados; leer el chat de otro live por enlace', { timeout: 60000 }, async () => {
  const media = require('../backend/media.cjs');
  const { createLive } = require('../backend/match-youtube.cjs');
  const { fakeYouTube } = require('./fake-youtube.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-chat-'));
  const yt = await fakeYouTube({ dir, ffmpeg: media.toolPath('ffmpeg') });
  try {
    const live = createLive({ root: dir, ffmpeg: media.toolPath('ffmpeg'), base: yt.base, token: async () => 'token-ok' });
    assert.deepEqual((await live.chat()).ready, false, 'Sin live no hay chat');
    await assert.rejects(live.attachChat('no es un enlace'), /Pega el enlace/);
    const obs = await live.attachChat('https://www.youtube.com/watch?v=abcdefghijk');
    assert.equal(obs.liveChatId, 'chat-obs');
    live.detachChat();
    await live.prepare({ title: 'Chat' });
    yt.state.chat = [
      { id: 'm1', snippet: { type: 'textMessageEvent', displayMessage: 'Vamos Barça', publishedAt: 'x' }, authorDetails: { displayName: 'Ana', isChatSponsor: true } },
      { id: 'm2', snippet: { type: 'superChatEvent', displayMessage: 'Gran análisis', superChatDetails: { amountDisplayString: '$5.00', amountMicros: '5000000', tier: 2, userComment: 'Gran análisis' } }, authorDetails: { displayName: 'Luis' } },
      { id: 'm3', snippet: { type: 'newSponsorEvent', displayMessage: '' }, authorDetails: { displayName: 'Eva' } }
    ];
    const r = await live.chat();
    assert.equal(r.ready, true);
    assert.equal(r.wait, 2000, 'Respeta el intervalo (mínimo 2 s)');
    assert.deepEqual(r.messages.map(m => m.author), ['Ana', 'Luis', 'Eva']);
    assert.equal(r.messages[0].member, true);
    assert.equal(r.messages[1].amount, '$5.00');
    assert.equal(r.messages[1].micros, 5000000);
    assert.equal(r.messages[2].newMember, true);
    yt.state.chat.push({ id: 'm4', snippet: { displayMessage: '!mvp 9' }, authorDetails: { displayName: 'Ana' } });
    const again = await live.chat({ pageToken: r.next });
    assert.deepEqual(again.messages.map(m => m.id), ['m4'], 'Solo lo nuevo');
  } finally { await yt.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
