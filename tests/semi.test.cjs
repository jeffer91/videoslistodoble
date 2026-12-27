'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const semi = require('../backend/semi.cjs'), music = require('../backend/semi-music.cjs'), ds = require('../backend/direct-store.cjs'), media = require('../backend/media.cjs'), Layout = require('../renderer/direct-layout.js');
const TEXT = "Con once años, a Lionel Messi le dijeron que nunca sería futbolista. ¿Cómo terminó levantando la Copa del Mundo con Argentina?\nMessi creció en Rosario y jugaba en Newell's. [IMAGEN: Messi debut Barcelona 2004] En 2004 debutó con el Barcelona. Perdió la final con Argentina y lloró en el campo.\nPero en Catar marcó dos goles en la final y Argentina fue campeón del mundo. ¿Es Messi el mejor de la historia? Te leo en los comentarios.";
const ff = (...a) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...a]);

test('guion: se limpia lo que no se lee y se mide la duración', () => {
  const clean = semi.cleanScript('━━━━━\nSECCIÓN 01 · EL INICIO\n━━━━━\n▸ SUBSECCIÓN 1.1 · LA FAMILIA\n**GANCHO:** Hola mundo.\n- Una viñeta [MÚSICA: épica] aquí.\n[IMAGEN: Messi 2004] Debutó.');
  assert.equal(clean, 'Hola mundo.\nUna viñeta aquí.\n[IMAGEN: Messi 2004] Debutó.');
  assert.equal(Layout.subsections(clean).length, 0); assert.equal(semi.measure('').state, 'vacio'); assert.equal(semi.measure('gol '.repeat(600)).state, 'bien'); assert.equal(semi.measure('gol '.repeat(900)).state, 'largo');
  assert.ok(Math.abs(semi.measure('gol '.repeat(600)).seconds - 240) < 10, '600 palabras son unos 4 minutos');
});
test('golpes: cubren todo el guion, cortos, y empiezas y terminas tú', () => {
  const beats = semi.beatsOf(TEXT), n = Layout.tokens(TEXT).length;
  assert.equal(beats[0].a, 0); assert.equal(beats.at(-1).b, n); beats.slice(1).forEach((b, i) => assert.equal(b.a, beats[i].b));
  assert.ok(beats.every(b => b.b - b.a <= 16)); assert.equal(beats[0].kind, 'camera'); assert.equal(beats.at(-1).kind, 'camera');
  assert.equal(beats.filter(b => b.query).length, 1); assert.equal(beats.find(b => b.query).query, 'Messi debut Barcelona 2004'); assert.equal(new Set(beats.map(b => b.id)).size, beats.length);
  assert.ok(beats.filter(b => b.kind === 'image').length > beats.length / 2);
});
test('montaje: sigue la voz, salta lo cortado y nada queda quieto', () => {
  const beats = semi.beatsOf(TEXT).map((b, i) => ({ ...b, imageId: b.kind === 'image' ? 'img-' + i : null })), words = Layout.stripMarks(TEXT).match(/\S+/g).map((text, i) => ({ text, start: 1 + i * 0.4, end: 1.35 + i * 0.4 }));
  const section = { text: TEXT, cuts: [{ start: 0, end: 0.9, enabled: true }, { start: 12, end: 14, enabled: true }], take: { id: 't', duration: 32 }, transcript: { takeId: 't', words } }, { list, total } = semi.timeline(section, beats);
  assert.equal(list[0].from, 0); assert.ok(Math.abs(list.at(-1).to - total) < 1e-6); list.slice(1).forEach((x, i) => assert.ok(Math.abs(x.from - list[i].to) < 1e-6));
  assert.ok(list.every(x => x.to - x.from <= 5.5), 'máximo 5,4 s'); assert.ok(list.every(x => x.to - x.from >= 1.1), 'sin parpadeos: ' + list.map(x => (x.to - x.from).toFixed(2)));
  const lay = semi.layoutsFor(section, beats); lay.slice(1).forEach((l, i) => assert.ok(Math.abs(l.start - lay[i].end) < 1e-6));
  // Improvisar mucho en una frase no deja la foto congelada.
  const slow = { ...section, cuts: [], take: { id: 't', duration: 60 }, transcript: { takeId: 't', words: words.map(w => ({ ...w, start: w.start * 1.8, end: w.end * 1.8 })) } }; assert.ok(semi.timeline(slow, beats).list.every(x => x.to - x.from <= 5.5));
});
test('hora de publicación: la próxima libre, un video por día', () => {
  const at = new Date(2026, 11, 26, 10, 0).getTime(), a = new Date(semi.nextSlot('19:30', [], at)); assert.deepEqual([a.getDate(), a.getHours(), a.getMinutes()], [26, 19, 30]);
  assert.equal(new Date(semi.nextSlot('19:30', [], new Date(2026, 11, 26, 19, 20).getTime())).getDate(), 27, 'muy justo: mañana'); assert.equal(new Date(semi.nextSlot('19:30', [a.toISOString()], at)).getDate(), 27, 'ese día ya tiene video');
});
test('música: entiende la intención y no la palabra', () => {
  assert.ok(music.feel('Perdió la final y se quedó sin el título.').drama > 0); assert.equal(music.feel('Perdió la final y se quedó sin el título.').epica, 0); assert.ok(music.feel('Levantó la copa: campeón del mundo.').epica > 1);
  const lines = ['Nadie creía en él.', '¿Cómo llegó a la cima?', 'Creció en un barrio de Rosario con su familia.', 'Jugaba cada tarde en la misma cancha.', 'Perdió la final y lloró en el vestuario.', 'Volvió a fallar y pensó en el retiro.', 'Hasta que llegó Catar.', 'Marcó dos goles y fue campeón del mundo.', 'Una leyenda con todos los títulos y un récord histórico.', '¿Quién es el mejor?', 'Te leo.'].map((text, i, all) => ({ text, from: i * 240 / all.length, to: (i + 1) * 240 / all.length }));
  const plan = music.plan(lines, 240), names = plan.map(x => x.intent); assert.equal(names[0], 'gancho'); assert.equal(names.at(-1), 'cierre'); assert.ok(names.includes('drama') && names.includes('epica')); assert.equal(names[names.indexOf('silencio') + 1], 'epica', 'silencio justo antes de la gloria');
  assert.equal(plan[0].from, 0); assert.equal(plan.at(-1).to, 240); plan.slice(1).forEach((x, i) => assert.equal(x.from, plan[i].to));
  const guided = music.plan(lines, 240, [{ sentence: 3, intent: 'tension' }, { sentence: 7, intent: 'epica' }]), at = lines[7].from; assert.equal(guided.find(x => Math.abs(x.from - at) < 0.01).intent, 'epica', 'manda lo que entendió la IA'); assert.equal(guided.find(x => Math.abs(x.from - lines[3].from) < 0.01).intent, 'tension'); guided.slice(1).forEach((x, i) => assert.notEqual(x.intent, guided[i].intent));
});
test('música: compone la duración exacta, distinta en cada video, y puede cancelarse', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musica-')), plan = [{ from: 0, to: 6, intent: 'gancho' }, { from: 6, to: 13, intent: 'drama' }, { from: 13, to: 21.4, intent: 'epica' }];
  try {
    const a = path.join(dir, 'a.wav'), b = path.join(dir, 'b.wav'); await music.compose(a, plan, 21.4, { seed: 'uno' }); await music.compose(b, plan, 21.4, { seed: 'dos' });
    const info = await media.probe(a); assert.ok(Math.abs(info.duration - 21.4) < 0.01); assert.ok(!fs.readFileSync(a).equals(fs.readFileSync(b)));
    const pcm = new Int16Array(fs.readFileSync(a).buffer.slice(44)), rms = (x, y) => { let s = 0, n = 0; for (let i = Math.round(x * 96000); i < y * 96000 && i < pcm.length; i++) { s += pcm[i] ** 2; n++; } return Math.sqrt(s / n); }; assert.ok(rms(14, 20) > rms(7, 12) * 1.2, 'lo épico suena más grande que lo emotivo'); assert.ok(pcm.at(-1) === 0 || Math.abs(pcm.at(-1)) < 40);
    const stop = new AbortController(); stop.abort(); await assert.rejects(music.compose(path.join(dir, 'c.wav'), plan, 21.4, { signal: stop.signal }), /Cancelado/); assert.ok(!fs.existsSync(path.join(dir, 'c.wav')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('música: se ajusta a tu voz, fuerte o bajita', () => {
  const db = x => 20 * Math.log10(x); for (const voice of [-30, -22, -14]) { const b = semi.balance(voice, -18, 'normal'); assert.ok(Math.abs(-18 + db(b.gain) - (voice - semi.LEVELS.normal)) < 0.1, 'siempre a la misma distancia de tu voz'); assert.ok(semi.balance(voice, -18, 'baja').gain < b.gain && b.gain < semi.balance(voice, -18, 'alta').gain); assert.ok(b.threshold < Math.pow(10, voice / 20)); }
});

async function studio(root, web, more = {}) {
  process.env.RECORDS_IMAGE_FAKE = web.base; process.env.RECORDS_PIPER = 'off'; process.env.RECORDS_TEST_ROOT = root; const calls = {}, events = [], reg = (n, f) => { calls[n] = f; };
  const win = { isDestroyed: () => false, webContents: { send: (_c, d) => events.push(d) } }, clipboard = { text: '', writeText(t) { this.text = t; }, readText() { return this.text; }, readImage: () => ({ isEmpty: () => true }) };
  const direct = require('../backend/direct-long.cjs').install({ app: {}, root, register: reg, dialog: {}, shell: {}, clipboard, safeStorage: null, window: () => win });
  const uploads = []; direct.tools.youtube.status = () => ({ connected: more.connected !== false, channel: { label: 'Canal' } });
  direct.handlers['youtube.upload'] = async ({ id, file, thumbFile }) => { const p = ds.read(root, id); uploads.push({ file, thumbFile, ...p.youtube }); p.youtube.lastUpload = { id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', studio: '', file, publishAt: p.youtube.publishAt, privacy: p.youtube.privacy, warnings: [] }; ds.write(root, p); return p.youtube.lastUpload; };
  semi.install({ root, register: reg, dialog: {}, clipboard, shell: {}, window: () => win, direct });
  return { direct, events, uploads, call: (action, data) => Promise.resolve().then(() => calls['semi:call']({ action, data })), old: (action, data) => calls['direct:call']({ action, data }) };
}
test('de la toma al MP4 programado: cortes, fotos, música, subtítulos, miniaturas y una sola subida', { timeout: 600000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semi-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const s = await studio(root, web), id = (await s.call('create', { title: 'Messi: el niño que no crecía' })).view.id; let v = await s.call('script.save', { id, text: TEXT }); assert.ok(v.beats.length > 8);
    assert.equal((await s.old('list')).projects.length, 0, 'no aparece en Videos largos directos');
    const words = Layout.stripMarks(TEXT).match(/\S+/g).map((text, i) => ({ text, start: 0.8 + i * 0.36, end: 1.1 + i * 0.36 })), duration = Math.ceil(words.at(-1).end + 1.5), take = path.join(root, 't.webm');
    await ff('-f', 'lavfi', '-i', 'testsrc2=s=640x640:r=30:d=' + duration, '-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*220*t)*gt(sin(2*PI*0.45*t),-0.6)*(0.7+0.3*sin(2*PI*4*t))*between(t,0.8," + words.at(-1).end + ")':d=" + duration, '-c:v', 'libvpx', '-b:v', '900k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', take);
    // Volver a la portada y escribir no toca nada más; la búsqueda empieza antes de grabar y se detiene al hacerlo.
    await s.call('images.start', { id }); await s.old('capture.reserve'); const section = ds.read(root, id).sections[0], draft = await s.old('take.begin', { id, sectionId: section.id }), data = fs.readFileSync(take);
    for (let i = 0, n = 0; i < data.length; i += 400000, n++) await s.old('take.append', { id, takeId: draft.id, sequence: n, data: data.subarray(i, i + 400000).toString('base64') });
    await s.old('take.commit', { id, takeId: draft.id }); await s.old('capture.release');
    let p = ds.read(root, id); p.sections[0].transcript = { takeId: p.sections[0].take.id, words, edited: false, engine: 'prueba' }; ds.write(root, p);
    await assert.rejects(s.call('script.save', { id, text: 'Otro guion distinto.' }), /Ya grabaste/);
    await s.call('recorded', { id }); const wait = async () => { for (;;) { const o = (await s.call('open', { id })).view; if (!o.job && !o.queued && o.stage !== 'editando') return o; await new Promise(r => setTimeout(r, 300)); } };
    v = await wait(); assert.equal(v.stage, 'listo', v.error); assert.ok(v.images.ready >= 5); assert.ok(v.subtitles); assert.equal(v.card.thumbs.length, 3); assert.ok(v.cut > 1, 'quitó el silencio del inicio y del final: ' + JSON.stringify([v.cut, v.take, ds.read(root, id).sections[0].cuts]));
    p = ds.read(root, id); const file = ds.resolveFile(root, id, v.video.file), used = p.sections[0].layouts.map(l => l.imageId).filter(Boolean); assert.equal(new Set(used).size, used.length, 'ninguna imagen se repite'); assert.ok(fs.existsSync(ds.resolveFile(root, id, p.semi.music.file)));
    assert.equal(p.exports.at(-1).ctas, 1, 'la tarjeta de comentar sale cuando lo dices'); assert.ok(p.exports.at(-1).burnedSubtitles); assert.ok(Math.abs((await media.probe(file)).duration - v.video.duration) < 0.1);
    // Cambiar una foto exige actualizar antes de publicar.
    const beat = v.beats.find(b => b.by === 'foto'); v = await s.call('image.other', { id, beatId: beat.id }); assert.ok(v.dirty); assert.notEqual(v.beats.find(b => b.id === beat.id).imageId, beat.imageId); await assert.rejects(s.call('publish', { id, mode: 'programar' }), /cambios sin aplicar/);
    v = await s.call('image.camera', { id, beatId: beat.id }); v = await s.call('music.set', { id, enabled: false }); await s.call('update', { id }); v = await wait(); assert.equal(v.dirty, false); assert.ok(!fs.existsSync(file));
    await s.call('card.save', { id, title: 'Mi título', thumb: v.card.thumbs[1] });
    const r = await s.call('publish', { id, mode: 'programar' }); assert.equal(s.uploads.length, 1); assert.equal(s.uploads[0].title, 'Mi título'); assert.equal(s.uploads[0].thumbFile, v.card.thumbs[1]); assert.equal(s.uploads[0].privacy, 'private'); assert.ok(Date.parse(s.uploads[0].publishAt) > Date.now()); assert.ok(r.view.published.current);
    await assert.rejects(s.call('publish', { id, mode: 'ahora' }), /ya está en YouTube/);
    const other = (await s.call('create', { title: 'Mañana' })); assert.notEqual(new Date(other.slot).toDateString(), new Date(s.uploads[0].publishAt).toDateString(), 'el siguiente va otro día');
    await s.call('remove', { id }); assert.equal((await s.call('home')).cards.length, 1);
  } finally { web.close(); for (const k of ['RECORDS_IMAGE_FAKE', 'RECORDS_PIPER', 'RECORDS_TEST_ROOT']) delete process.env[k]; fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
