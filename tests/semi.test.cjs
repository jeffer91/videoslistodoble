'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const semi = require('../backend/semi.cjs'), music = require('../backend/semi-music.cjs'), ds = require('../backend/direct-store.cjs'), media = require('../backend/media.cjs'), Layout = require('../renderer/direct-layout.js');
const TEXT = "Con once años, a Lionel Messi le dijeron que nunca sería futbolista. ¿Cómo terminó levantando la Copa del Mundo con Argentina?\nMessi creció en Rosario y jugaba en Newell's. [IMAGEN: Messi debut Barcelona 2004] En 2004 debutó con el Barcelona. Perdió la final con Argentina y lloró en el campo.\nPero en Catar marcó dos goles en la final y Argentina fue campeón del mundo. ¿Es Messi el mejor de la historia? Te leo en los comentarios.";
const ff = (...a) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...a]);

test('guion: se limpia lo que no se lee y se mide la duración', () => {
  const clean = semi.cleanScript('━━━━━\nSECCIÓN 01 · EL INICIO\n━━━━━\n▸ SUBSECCIÓN 1.1 · LA FAMILIA\n**GANCHO:** Hola mundo.\n- Una viñeta [MÚSICA: épica] aquí.\n[IMAGEN: Messi 2004] Debutó.');
  assert.equal(clean, 'SECCIÓN 1 · EL INICIO\n\nSECCIÓN 2 · LA FAMILIA\n\nHola mundo.\nUna viñeta aquí.\n[IMAGEN: Messi 2004] Debutó.'); assert.equal(semi.cleanScript(clean), clean, 'limpiar dos veces no cambia nada');
  assert.deepEqual(semi.partsOf(clean), [{ title: 'LA FAMILIA', text: 'Hola mundo.\nUna viñeta aquí.\n[IMAGEN: Messi 2004] Debutó.' }], 'las secciones vacías no cuentan'); assert.equal(semi.measure(clean).words, 6, 'los títulos no se leen'); assert.equal(semi.measure('').state, 'vacio'); assert.equal(semi.measure('gol '.repeat(600)).state, 'bien'); assert.equal(semi.measure('gol '.repeat(900)).state, 'largo');
  assert.ok(Math.abs(semi.measure('gol '.repeat(600)).seconds - 240) < 10, '600 palabras son unos 4 minutos');
});
test('secciones: las tuyas se respetan; sin títulos se divide sola y siempre en frases completas', () => {
  const mine = semi.partsOf('Aquí tienes el guion:\n**SECCIÓN 1 · GANCHO (30 segundos)**\nPerdió la final. ¿Por qué?\n## El origen\nNació en Rosario.\nParte 3: El debut\nDebutó en 2004.\nParte 2 de la historia empieza aquí y casi nadie la recuerda bien.');
  assert.deepEqual(mine.map(x => x.title), ['GANCHO', 'El origen', 'El debut']); assert.match(mine[2].text, /Parte 2 de la historia/, 'una frase leída no es un título');
  const line = 'Lionel Messi jugaba cada tarde en la misma cancha de su barrio en Rosario.', auto = semi.partsOf(Array.from({ length: 45 }, () => line).join(' ')); assert.ok(auto.length >= 7 && auto.length <= 9, 'partes: ' + auto.length); assert.ok(auto.every(x => x.text.endsWith('.') && Layout.tokens(x.text).length <= 115)); assert.equal(auto[0].title, 'Parte 1');
  assert.ok(semi.partsOf('SECCIÓN 1 · LARGA\n' + Array.from({ length: 20 }, () => line).join(' ')).length >= 3, 'una sección larguísima también se divide'); assert.equal(semi.partsOf(TEXT).length, 1);
  const p = semi.scriptPrompt('Messi'); for (const w of ['SECCIÓN 1 · TÍTULO', 'suscríbete', '«like»', '«comentarios»', 'Messi', '580 y 640']) assert.ok(p.includes(w), w);
});
test('golpes: ninguno salta de una parte a otra', () => {
  const texts = ['Con once años, a Messi le dijeron que nunca sería futbolista. ¿Cómo llegó tan lejos?', 'Creció en Rosario y jugaba en Newell\'s. En 2004 debutó con el Barcelona.', 'Y fue campeón del mundo.'], beats = semi.beatsOf(texts);
  texts.forEach((t, i) => { const mine = beats.filter(b => b.part === i); assert.equal(mine[0].a, 0); assert.equal(mine.at(-1).b, Layout.tokens(t).length); mine.slice(1).forEach((b, k) => assert.equal(b.a, mine[k].b)); }); assert.deepEqual(beats.map(b => b.order), beats.map((_, i) => i + 1));
});
test('golpes: cubren todo el guion, cortos, y empiezas y terminas tú', () => {
  const beats = semi.beatsOf(TEXT), n = Layout.tokens(TEXT).length;
  assert.equal(beats[0].a, 0); assert.equal(beats.at(-1).b, n); beats.slice(1).forEach((b, i) => assert.equal(b.a, beats[i].b));
  assert.ok(beats.every(b => b.b - b.a <= 16)); assert.deepEqual(beats.slice(0, 2).map(b => b.kind), ['image', 'camera'], 'abre con una imagen de impacto y enseguida tú'); assert.equal(beats.at(-1).kind, 'camera');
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
  const shelf = [{ id: 'PLh', title: 'Historias y curiosidades del fútbol mundial', count: 0 }, { id: 'PLp', title: 'Premier League: noticias, récords e historia', count: 0 }], filed = []; direct.tools.youtube.ownLists = async () => shelf; direct.tools.youtube.addToList = async (v, l) => { if (more.failLists?.()) throw Error('sin cuota'); filed.push(l); return true; }; direct.tools.youtube.createList = async title => { const l = { id: 'PLnew' + shelf.length, title, count: 0 }; shelf.push(l); return l; };
  direct.handlers['youtube.upload'] = async ({ id, file, thumbFile }) => { const p = ds.read(root, id); uploads.push({ file, thumbFile, ...p.youtube }); p.youtube.lastUpload = { id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', studio: '', file, publishAt: p.youtube.publishAt, privacy: p.youtube.privacy, warnings: [] }; ds.write(root, p); return p.youtube.lastUpload; };
  semi.install({ root, register: reg, dialog: more.showOpenDialog ? { showOpenDialog: more.showOpenDialog } : {}, clipboard, shell: {}, window: () => win, direct });
  return { direct, events, uploads, filed, clipboard, call: (action, data) => Promise.resolve().then(() => calls['semi:call']({ action, data })), old: (action, data) => calls['direct:call']({ action, data }) };
}
const PARTS = 'SECCIÓN 1 · Gancho\n' + TEXT.split('\n')[0] + '\nSECCIÓN 2 · El camino\n' + TEXT.split('\n')[1] + '\nSECCIÓN 3 · La gloria\n' + TEXT.split('\n')[2];
/** Graba una parte de mentira: voz con pausas y una transcripción que coincide. */
async function shoot(s, root, id, sectionId) {
  const section = ds.read(root, id).sections.find(x => x.id === sectionId), words = Layout.stripMarks(section.text).match(/\S+/g).map((text, i) => ({ text, start: 0.8 + i * 0.36, end: 1.1 + i * 0.36 })), duration = Math.ceil(words.at(-1).end + 1.5), take = path.join(root, 't.webm');
  await ff('-f', 'lavfi', '-i', 'testsrc2=s=640x640:r=30:d=' + duration, '-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*220*t)*gt(sin(2*PI*0.45*t),-0.6)*(0.7+0.3*sin(2*PI*4*t))*between(t,0.8," + words.at(-1).end + ")':d=" + duration, '-c:v', 'libvpx', '-b:v', '900k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', take);
  await s.old('capture.reserve'); const draft = await s.old('take.begin', { id, sectionId }), data = fs.readFileSync(take);
  for (let i = 0, n = 0; i < data.length; i += 400000, n++) await s.old('take.append', { id, takeId: draft.id, sequence: n, data: data.subarray(i, i + 400000).toString('base64') });
  await s.old('take.commit', { id, takeId: draft.id }); await s.old('capture.release');
  const p = ds.read(root, id), x = p.sections.find(z => z.id === sectionId); x.transcript = { takeId: x.take.id, words, edited: false, engine: 'prueba' }; ds.write(root, p); return x.take.id;
}
test('serie: el capítulo nuevo sale con el molde del anterior', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semi-m-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const director = require('../backend/semi-director.cjs'), s = await studio(root, web), talk = n => ('Este arquero sale rápido y manda en su área con mucha calma durante todo el partido ' + n + '. ').repeat(3), script = 'FORMATO: TOP 3\nENTRADA\nUna frase única del modelo. ' + talk(0) + '\nPUESTO 3 · Jan Oblak\n' + talk(3) + '\nPUESTO 2 · David Raya\n' + talk(2) + '\nPUESTO 1 · Thibaut Courtois\n' + talk(1) + '\nCIERRE\n¿A quién pondrías tú?';
    const one = (await s.call('create', { title: 'Los 3 mejores arqueros del mundo', format: 'top', count: 3 })).view.id; await s.call('script.save', { id: one, text: script }); await s.call('style.set', { id: one, style: Object.keys(director.STYLES).at(-1) }); await s.call('music.set', { id: one, level: 'alta' });
    // Entre medio, otro top con otro estilo y otra cantidad: no debe contagiar a la serie.
    const mid = (await s.call('create', { title: 'Los 5 mejores estadios', format: 'top', count: 5 })).view.id; await s.call('style.set', { id: mid, style: Object.keys(director.STYLES)[0] });
    const two = (await s.call('create', { title: 'Los 5 mejores defensas centrales del mundo' })).view; assert.equal(two.format.count, 3); assert.equal(two.title, 'Los 3 mejores defensas centrales del mundo'); const p = ds.read(root, two.id); assert.equal(p.semi.style, Object.keys(director.STYLES).at(-1)); assert.equal(p.semi.music.level_name, 'alta'); assert.notEqual(p.semi.music.seed, ds.read(root, one).semi.music.seed, 'la melodía es otra');
    let h = await s.call('hooks', { id: two.id }); assert.equal(h.like, one); assert.deepEqual(h.models.map(m => m.id), [one], 'solo los que tienen guion'); await s.call('script.prompt', { id: two.id, topic: two.title }); for (const w of [/MISMO MOLDE/, /capítulo 2 de/, /Una frase única del modelo/, /PUESTO 3 \d+/, /No copies ninguna frase/, /\nPUESTO 3 · Jan Oblak\n/, /mandan las instrucciones/]) assert.match(s.clipboard.text, w); assert.ok(s.clipboard.text.indexOf('MISMO MOLDE') < s.clipboard.text.indexOf('MINIATURA A'));
    let r = await s.call('like.set', { id: two.id, like: 'no' }); assert.equal(r.hooks.like, ''); await s.call('script.prompt', { id: two.id, topic: two.title }); assert.ok(!/MISMO MOLDE/.test(s.clipboard.text)); await assert.rejects(s.call('like.set', { id: two.id, like: mid }), /guion guardado/);
    // Cualquier otra serie: lo eliges tú, y trae también el formato.
    const other = (await s.call('create', { title: 'Sudamérica en el arco' })).view; assert.equal((await s.call('hooks', { id: other.id })).like, ''); r = await s.call('like.set', { id: other.id, like: one }); assert.deepEqual([r.view.format.key, r.view.format.count, r.hooks.like], ['top', 3, one]);
    // Si pediste otra cantidad, se respeta; y con guion escrito ya no se toca nada.
    const asked = (await s.call('create', { title: 'Los 5 mejores laterales del mundo', format: 'top', count: 5 })).view; assert.equal(asked.format.count, 5);
  } finally { web.close(); for (const k of ['RECORDS_IMAGE_FAKE', 'RECORDS_PIPER', 'RECORDS_TEST_ROOT']) delete process.env[k]; fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
let failing = false;
test('ganchos de principio a fin: el video que ya tienes sale en pantalla, en los enlaces y en la lista para Studio', { timeout: 600000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semi-g-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const s = await studio(root, web), item = (id, title, more) => ({ id, title, at: '2026-01-01T00:00:00Z', seconds: 240, views: 50, privacy: 'public', publishAt: null, tall: false, ...more }); let calls = 0;
    s.direct.tools.youtube.ownVideos = async () => { calls++; return [item('arqueros123', 'Los 5 mejores arqueros del mundo'), item('hincapie123', 'Piero Hincapié: su historia'), item('shorthinca1', 'Piero Hincapié en un minuto', { tall: true })]; };
    const id = (await s.call('create', { title: 'Los 3 mejores defensas del mundo', format: 'top', count: 3 })).view.id; let h = await s.call('hooks', { id }); assert.equal(h.seen.id, 'arqueros123'); assert.equal(h.next, 'Los 5 mejores laterales del mundo'); assert.equal(calls, 1);
    await s.call('script.prompt', { id, topic: 'Los 3 mejores defensas del mundo' }); assert.match(s.clipboard.text, /OTROS VIDEOS DEL CANAL[\s\S]*Los 5 mejores arqueros del mundo[\s\S]*Piero Hincapié/); await s.call('hooks', { id }); assert.equal(calls, 1, 'no se vuelve a leer el canal a cada rato');
    const body = 'Es un central rápido que lee el juego antes que nadie. Aprendió a defender lejos de su arco, y pocos le ganan la espalda. ';
    let v = await s.call('script.save', { id, text: 'FORMATO: TOP 3\nENTRADA\nHola a todos. Hoy ordenamos a los tres mejores del momento.\nPUESTO 3 · Piero Hincapié\nPANTALLA: Ecuador | 2 finales\n' + body + 'Mide bien cada cruce con el rival.\nPUESTO 2 · William Saliba\nPANTALLA: Francia | 38 partidos\n' + body + 'Ya tenemos un video de los mejores arqueros, y está aquí, en el canal.\nPUESTO 1 · Virgil van Dijk\nPANTALLA: Países Bajos\n' + body + '\nCIERRE\nEse es mi orden. ¿A quién pondrías tú? Te leo en los comentarios.\nMINIATURA A: ES INTOCABLE\nMINIATURA B: ÉL O ÉL\nTÍTULO 1: ¿Quién es el mejor defensa del mundo?\nTÍTULO 2: Van Dijk es el mejor defensa del mundo\nDESCRIPCIÓN: Tres defensas y un solo lugar arriba.\nETIQUETAS: defensas, Saliba' }); assert.ok(!/MINIATURA/.test(v.text));
    h = await s.call('hooks', { id }); const hello = h.tips.find(t => t.kind === 'saludo'); assert.ok(hello); let r = await s.call('tip.apply', { id, tipId: hello.id }); assert.ok(!/Hola a todos/.test(r.view.text)); assert.equal(r.view.parts.length, 5); assert.ok(!r.hooks.tips.some(t => t.id === hello.id)); const more = r.hooks.tips.find(t => t.kind === 'viene'); r = await s.call('tip.apply', { id, tipId: more.id }); assert.match(r.view.text, /laterales/); r.hooks = await s.call('tip.skip', { id, tipId: r.hooks.tips[0].id }); assert.deepEqual(await s.call('tip.more', { id, tipId: 'no' }), []); v = r.view;
    for (const p of v.parts) await shoot(s, root, id, p.id); const wait = async () => { for (;;) { const o = (await s.call('open', { id })).view; if (!o.job && !o.queued && !o.images.searching && !o.tall.working) return o; await new Promise(z => setTimeout(z, 300)); } };
    assert.deepEqual((await s.call('hooks', { id })).tips, [], 'con algo grabado ya no hay consejos'); await s.call('recorded', { id }); await wait(); await s.call('cuts.done', { id }); await wait(); await s.call('make', { id }); v = await wait(); assert.equal(v.stage, 'listo', v.error);
    const p = ds.read(root, id), entry = p.exports.at(-1); assert.equal(entry.pieces.at(-1).kind, 'endscreen'); assert.equal(entry.pieces.at(-1).duration, 8); assert.ok(p.sections[2].layouts.some(l => l.scene?.ov?.kind === 'video' && l.scene.ov.id === 'arqueros123'), 'sale en pantalla cuando lo dices'); assert.ok(p.sections.filter((_, i) => i !== 2).every(x => x.layouts.every(l => l.scene?.ov?.kind !== 'video')));
    assert.match(v.card.description, /^Tres defensas y un solo lugar arriba\.\n\n▶ Sigue con este: Los 5 mejores arqueros del mundo https:\/\/youtu\.be\/arqueros123/); assert.match(v.card.description, /Capítulo 2 de 7/); assert.match(v.card.comment, /youtu\.be\/arqueros123/); assert.ok(!/Dijk/.test(v.card.thumbText + v.card.thumbTextB)); assert.deepEqual([v.card.thumbText, v.card.thumbTextB], ['ES INTOCABLE', 'ÉL O ÉL']); assert.ok(Math.abs(v.tall.duration - v.video.duration + 8) < 0.4, 'el vertical no lleva pantalla final');
    assert.equal(v.card.title, '¿Quién es el mejor defensa del mundo?'); assert.ok(!v.card.titles.some(t => /Dijk/.test(t)) && v.card.titles.length >= 3, 'ningún título delata el número 1'); assert.match(v.card.description, /\n\nEn este video: Piero Hincapié y William Saliba/); assert.ok(!/Dijk/.test(v.card.description)); assert.ok(v.card.tags.includes('Saliba')); if (v.card.chapters) assert.match(v.card.description, /⏱ CAPÍTULOS\n0:00 /);
    const files = await s.call('card.export', { id }); assert.equal(files.length, 2); for (const f of files) assert.ok(fs.existsSync(ds.resolveFile(root, id, f)), f);
    const before = v.card.description; await s.call('publish', { id, mode: 'programar' }); assert.equal(s.uploads[0].description, before, 'publicar no repite los enlaces'); const st = await s.call('studio', { id }); assert.equal(st.cards.length, 1); assert.ok(st.cards[0].at > entry.pieces.find(x => x.sectionId === p.sections[2].id && x.kind === 'section').start); assert.equal(st.end.url, 'https://youtu.be/arqueros123'); assert.ok(Math.abs(st.end.at - (entry.duration - 8)) < 0.1); assert.equal(st.shorts.length, 1); assert.match(st.series, /posición por posición/);
    // Cuando sale el video prometido, la portada avisa de ponerle la tarjeta a este.
    let home = await s.call('home'); assert.equal(home.remind, null); assert.equal(home.series.title, 'Los 5 mejores laterales del mundo'); const file = path.join(root, 'Recursos', 'Semilargos', 'canal.json'), mem = JSON.parse(fs.readFileSync(file)); s.direct.tools.youtube.ownVideos = async () => [item('laterales12', 'Los 5 mejores laterales del mundo'), ...mem.items]; await s.call('hooks', { id, fresh: true }); home = await s.call('home'); assert.equal(home.remind.url, 'https://youtu.be/laterales12'); await s.call('remind.done', { id: home.remind.id }); assert.equal((await s.call('home')).remind, null);
  } finally { web.close(); for (const k of ['RECORDS_IMAGE_FAKE', 'RECORDS_PIPER', 'RECORDS_TEST_ROOT']) delete process.env[k]; fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
test('por partes: grabar → cortar → imágenes → armar → publicar, y repetir solo una', { timeout: 900000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'semi-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const s = await studio(root, web, { failLists: () => failing }), id = (await s.call('create', { title: 'Messi: el niño que no crecía' })).view.id; let v = await s.call('script.save', { id, text: PARTS }); assert.deepEqual(v.parts.map(p => p.title), ['Gancho', 'El camino', 'La gloria']); assert.ok(v.beats.length > 8);
    assert.equal((await s.old('list')).projects.length, 0, 'no aparece en Videos largos directos');
    const wait = async () => { for (;;) { const o = (await s.call('open', { id })).view; if (!o.job && !o.queued) return o; await new Promise(r => setTimeout(r, 300)); } };
    // Grabar: solo se graba.
    v = await s.call('record', { id }); assert.equal(v.stage, 'grabar'); for (const p of v.parts.slice(0, 2)) await shoot(s, root, id, p.id);
    v = await wait(); assert.equal(v.take, false); assert.equal(v.stage, 'grabar'); assert.deepEqual([v.images.ready, v.images.searching], [0, false], 'no se busca nada mientras grabas'); await assert.rejects(s.call('recorded', { id }), /Faltan partes/); await assert.rejects(s.call('make', { id }), /cortes/);
    // Un guion pegado antes con las fuentes de la IA se limpia al abrirlo, sin perder lo ya grabado.
    const dirty = ds.read(root, id), kept = dirty.sections.map(x => x.take?.id || null), clean = dirty.sections.map(x => x.text); for (const x of dirty.sections) { const t = x.text; x.text += ' tribuna.com+2'; dirty.semi.script = dirty.semi.script.replace(t, () => x.text); } ds.write(root, dirty);
    v = (await s.call('open', { id })).view; assert.ok(!/tribuna/.test(v.text)); assert.deepEqual(ds.read(root, id).sections.map(x => x.text), clean); assert.deepEqual(v.parts.map(p => p.take?.id || null), kept); assert.equal(v.stage, 'grabar');
    await assert.rejects(s.call('script.save', { id, text: 'Otro guion distinto.' }), /Ya grabaste/);
    await shoot(s, root, id, v.parts[2].id);
    // Cortar: solo corta, y te espera.
    await s.call('recorded', { id }); v = await wait(); assert.equal(v.stage, 'cortar', v.error); assert.ok(v.ready && v.cut > 3, 'quitó el silencio de cada parte: ' + v.cut); assert.equal(v.images.ready, 0); assert.equal(v.video, null);
    const one = v.parts[0], added = await s.call('cuts.save', { id, sectionId: one.id, cuts: [...one.cuts, { start: 3, end: 3.5, enabled: true, auto: false }] }); assert.ok(added.kept < v.kept); await s.call('cuts.save', { id, sectionId: one.id, cuts: one.cuts });
    // «Buscar de nuevo» empieza desde cero en esa parte; «Cortar más» respeta tus cortes.
    { const part = i => ds.read(root, id).sections[i], own = c => c.filter(x => !x.auto).length; assert.ok(v.parts.every(p => p.cuts.every(c => c.auto && c.enabled && ['inicio', 'pausa', 'final'].includes(c.kind)))); await s.call('cuts.save', { id, sectionId: one.id, cuts: [...one.cuts, { id: 'mio-12345', start: 3, end: 3.5, enabled: true, auto: false }] });
      let r = await s.call('cuts.find', { id, sectionId: one.id, level: 3 }); assert.equal(r.view.parts[0].level, 3); assert.equal(own(part(0).cuts), 1); r = await s.call('cuts.find', { id, sectionId: one.id, level: 2, fresh: true }); assert.equal(own(part(0).cuts), 0); assert.ok(Math.abs(r.view.parts[0].kept - one.kept) < 0.05); assert.deepEqual(part(1).cuts, ds.read(root, id).sections[1].cuts);
      // Un video cortado con la versión anterior (quitaba voz) se vuelve a analizar al abrirlo, sin perder tus cortes.
      const old = ds.read(root, id); delete old.semi.cutVersion; for (const x of old.sections) x.cuts = [{ id: 'malo-1234', start: 1, end: 4, enabled: true, auto: true, kind: 'repeticion' }]; old.sections[1].cuts.push({ id: 'mio-12345', start: 5, end: 5.4, enabled: true, auto: false }); ds.write(root, old); await s.call('open', { id }); v = await wait(); assert.equal(v.stage, 'cortar'); assert.ok(v.parts.every(p => p.cuts.every(c => c.kind !== 'repeticion'))); assert.equal(own(v.parts[1].cuts), 1); await s.call('cuts.save', { id, sectionId: v.parts[1].id, cuts: v.parts[1].cuts.filter(c => c.auto) }); v = (await s.call('open', { id })).view; }
    // Intro y ending del canal, con sonido propio.
    const clips = require('../backend/direct-clips.cjs'), brandFile = (n, d, hz) => ff('-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=' + d, '-f', 'lavfi', '-i', 'sine=f=' + hz + ':d=' + d, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(root, n)); await brandFile('intro.mp4', 2, 700); await brandFile('ending.mp4', 4, 500);
    for (const kind of ['intro', 'ending']) assert.deepEqual((await clips.add(root, { kind, files: [path.join(root, kind + '.mp4')] })).errors, []); assert.ok((await s.call('home')).clips.intro.id);
    // Imágenes.
    v = await s.call('cuts.done', { id }); assert.equal(v.stage, 'imagenes'); for (;;) { v = (await s.call('open', { id })).view; if (!v.images.searching) break; await new Promise(r => setTimeout(r, 300)); } assert.ok(v.images.ready >= 5); assert.equal(v.video, null, 'no arma el video hasta que lo pidas'); assert.ok(v.beats.every(b => b.at === null || b.at <= v.kept));
    await s.call('make', { id }); v = await wait(); assert.equal(v.stage, 'listo', v.error); assert.ok(v.subtitles); assert.equal(v.card.thumbs.length, 2); assert.ok(Math.abs(v.video.duration - v.kept - 6) < 0.5, 'YouTube: contenido + intro + ending: ' + v.video.duration + ' / ' + v.kept); assert.deepEqual(ds.read(root, id).exports.at(-1).pieces.map(x => x.kind + (x.role ? ':' + x.role : '')).map(x => x.split(':')[0]), ['section', 'clip', 'section', 'section', 'clip'], 'gancho, intro, contenido y ending');
    let p = ds.read(root, id); const file = ds.resolveFile(root, id, v.video.file), used = p.sections.flatMap(x => x.layouts.map(l => l.imageId)).filter(Boolean); assert.equal(new Set(used).size, used.length, 'ninguna imagen se repite'); assert.ok(fs.existsSync(ds.resolveFile(root, id, p.semi.music.file)));
    assert.equal(p.exports.at(-1).ctas, 1, 'la tarjeta de comentar sale cuando lo dices'); assert.ok(p.exports.at(-1).burnedSubtitles); assert.ok(Math.abs((await media.probe(file)).duration - v.video.duration) < 0.1);
    // La versión vertical: el mismo video, fotograma por fotograma; solo cambia la composición.
    const tall = async () => { for (;;) { const o = (await s.call('open', { id })).view; if (!o.tall.working && !o.job && !o.queued) return o; await new Promise(r => setTimeout(r, 300)); } };
    v = await tall(); assert.equal(v.tall.error, ''); assert.ok(v.tall.current); const vfile = ds.resolveFile(root, id, v.tall.file), vi = await media.probe(vfile); assert.deepEqual([vi.width, vi.height, vi.hasAudio], [1080, 1920, true]); assert.ok(Math.abs(vi.duration - v.kept) < 0.4 && Math.abs(vi.duration - v.video.duration + 6) < 0.3, 'mismos tiempos, sin intro ni ending');
    const formats = require('../backend/direct-formats.cjs'), F = formats.FORMATS.vertical; p = ds.read(root, id); const history = [];
    for (const x of p.sections) { const parts = Layout.pieces(Layout.fill(x.layouts, x.take.duration), Layout.kept(x.cuts, x.take.duration)), list = formats.slots(p, x, 'vertical', history); assert.deepEqual(list.map(c => c.frames), parts.map(c => c.frames), 'cambia cuando cambia el de YouTube, nunca antes ni después'); assert.deepEqual(list.map(c => c.imageId), parts.map(c => c.imageId || null)); }
    for (const [k, c] of Object.entries(formats.CATALOG.vertical)) { const b = c.build(F.w, F.h), line = [b.subs - 170, b.subs]; if (b.photo) assert.ok(b.photo.y + b.photo.h <= line[0] + 20 && b.photo.y >= F.brand.y + 76, k + ': la foto no toca la marca ni los subtítulos'); if (b.photo && b.presenter) assert.ok(b.presenter.y >= line[1], k + ': los subtítulos no caen sobre ti'); assert.ok(b.subs <= F.h - F.safe.bottom); }
    // Repetir solo una parte: las otras conservan toma, cortes e imágenes.
    const takes = v.parts.map(x => x.take.id), pics = v.beats.map(b => b.imageId); await s.call('record', { id }); const again = await shoot(s, root, id, v.parts[1].id); await s.call('recorded', { id }); v = await wait(); assert.equal(v.stage, 'cortar', v.error); assert.deepEqual(v.parts.map(x => x.take.id), [takes[0], again, takes[2]]); assert.deepEqual(v.beats.map(b => b.imageId), pics); assert.ok(v.dirty); await assert.rejects(s.call('publish', { id, mode: 'programar' }), /todavía no está listo|cambios sin aplicar/);
    // Cambiar una foto y quitar la música; actualizar.
    await s.call('cuts.done', { id }); const beat = v.beats.find(b => b.by === 'foto'); for (;;) { if (!(await s.call('open', { id })).view.images.searching) break; await new Promise(r => setTimeout(r, 200)); }
    v = await s.call('image.other', { id, beatId: beat.id }); assert.notEqual(v.beats.find(b => b.id === beat.id).imageId, beat.imageId); await s.call('image.camera', { id, beatId: beat.id }); await s.call('music.set', { id, enabled: false }); await s.call('make', { id }); v = await wait(); assert.equal(v.stage, 'listo', v.error); assert.equal(v.dirty, false); assert.ok(!fs.existsSync(file)); v = await tall(); assert.ok(v.tall.current, v.tall.error); assert.ok(!fs.existsSync(vfile), 'solo queda la última vertical');
    await s.call('card.save', { id, title: 'Mi título', thumb: v.card.thumbs[1] });
    const r = await s.call('publish', { id, mode: 'programar' }); assert.equal(s.uploads.length, 1); assert.equal(s.uploads[0].title, 'Mi título'); assert.equal(s.uploads[0].thumbFile, v.card.thumbs[1]); assert.equal(s.uploads[0].privacy, 'private'); assert.ok(Date.parse(s.uploads[0].publishAt) > Date.now()); assert.ok(r.view.published.current); assert.deepEqual(s.filed, ['PLh'], 'se guarda sola en su lista'); assert.ok((await s.call('lists', { id })).lists[0].done);
    failing = true; await s.call('lists.set', { id, lists: [{ id: 'PLh', title: 'x' }, { id: 'PLp', title: 'Premier League: noticias, récords e historia' }], create: ['Mi serie'] }); let pend = await s.call('lists.add', { id }); assert.match(pend.published.warnings.join(), /Listas pendientes.*sin cuota/); failing = false; pend = await s.call('lists.add', { id }); assert.ok(!pend.published.warnings.some(w => /^Lista/.test(w))); assert.equal(s.filed.length, 3, 'reintentar no repite lo que ya estaba: ' + s.filed);
    await assert.rejects(s.call('publish', { id, mode: 'ahora' }), /ya está en YouTube/);
    // Cambiar el texto de una parte: solo esa pierde su grabación.
    v = await s.call('script.save', { id, text: PARTS.replace('Pero en Catar', 'Y en Catar'), force: true }); assert.deepEqual(v.parts.map(x => x.take?.id || null), [takes[0], again, null]); assert.equal(v.stage, 'grabar');
    const other = (await s.call('create', { title: 'Mañana' })); assert.notEqual(new Date(other.slot).toDateString(), new Date(s.uploads[0].publishAt).toDateString(), 'el siguiente va otro día');
    // Un video creado con la versión anterior (todo en una sola parte) se reparte al abrirlo.
    const old = ds.read(root, other.view.id), long = Array.from({ length: 30 }, () => 'Lionel Messi jugaba cada tarde en la misma cancha de su barrio en Rosario.').join(' '); ds.addSection(root, { id: old.id, title: 'Mañana', text: long }); const x = ds.read(root, old.id); delete x.semi.script; delete x.semi.cut; x.semi.stage = 'grabar'; ds.write(root, x);
    v = (await s.call('open', { id: old.id })).view; assert.ok(v.parts.length >= 4); assert.equal(v.stage, 'grabar'); assert.equal(v.beats.at(-1).id !== undefined, true);
    await s.call('remove', { id }); assert.equal((await s.call('home')).cards.length, 1);
  } finally { web.close(); for (const k of ['RECORDS_IMAGE_FAKE', 'RECORDS_PIPER', 'RECORDS_TEST_ROOT']) delete process.env[k]; fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
test('un top de principio a fin: tema, texto para la IA, guion, partes y memoria', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'top-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const s = await studio(root, web), d = await s.call('format.detect', { topic: 'Los 10 mejores arqueros' }); assert.deepEqual([d.key, d.count, d.capped], ['top', 5, true]); let v = (await s.call('create', { title: 'Los mejores arqueros', format: 'top', count: 3 })).view, id = v.id; assert.equal(v.format.label, 'Top 3');
    await s.call('script.prompt', { id, topic: 'Los mejores arqueros' }); assert.match(s.clipboard.text, /FORMATO: TOP 3/); for (const w of [/PARA QUE LA GENTE SE QUEDE/, /MINIATURA B/, /terminando con las líneas de MINIATURA, TÍTULO/]) assert.match(s.clipboard.text, w); assert.ok(!/Ya lo tenemos|Historia de un jugador/.test(s.clipboard.text), 'sin canal leído no se inventa ningún video');
    const item = (n, name, x) => 'PUESTO ' + n + ' · ' + name + '\nPANTALLA: ' + x + '\n' + name + ' ganó mucho con su equipo. En 2006 fue campeón. Nadie lo hizo mejor.\n';
    v = await s.call('script.save', { id, text: 'FORMATO: TOP 3\nENTRADA\nHoy ordenamos a los mejores. ¿Quién es el primero?\n' + item(3, 'Iker Casillas', 'España | 3 Champions') + item(2, 'Gianluigi Buffon', 'Italia') + item(1, 'Lev Yashin', 'Balón de Oro') + 'CIERRE\n¿Cuál elegirías tú? Te leo en los comentarios.' });
    assert.deepEqual(v.parts.map(p => p.title), ['Entrada', 'Puesto 3 · Iker Casillas', 'Puesto 2 · Gianluigi Buffon', 'Puesto 1 · Lev Yashin', 'Cierre']); assert.ok(v.parts.every(p => !/PANTALLA/.test(p.text))); assert.match(v.text, /PANTALLA: España/, 'en el editor sí se ve y se puede corregir'); assert.equal(v.measure.goal.best, 345);
    // Pegar el guion de otro formato lo cambia solo; elegirlo a mano manda sobre lo que se deduce.
    v = await s.call('script.save', { id, text: 'FORMATO: CURIOSIDADES\nENTRADA\nEsto parece mentira.\nDATO 1 · LA COPA ROBADA\nUn perro encontró la copa en 1966.\nDATO 2 · SIN FINAL\nEn 1950 no hubo final.\nDATO 3 · EL MÁS RÁPIDO\nUn gol a los 11 segundos.\nCIERRE\n¿Cuál te gustó?' }); assert.equal(v.format.key, 'curiosidades'); assert.equal(v.parts[1].title, 'Dato 1 · La copa robada');
    v = await s.call('format.set', { id, format: 'historia' }); assert.equal(v.format.key, 'historia'); v = await s.call('script.save', { id, text: v.text + ' Dímelo.' }); assert.equal(v.format.key, 'historia', 'lo que eliges tú no se cambia solo');
    assert.equal((await s.call('create', { title: 'Los peores fichajes' })).view.format.label, 'Top 5'); const other = (await s.call('create', { title: 'Los peores goles' })).view.id; await s.call('format.set', { id: other, format: 'top', count: 4 }); assert.equal((await s.call('create', { title: 'Las mejores finales' })).view.format.label, 'Top 4', 'recuerda cuántos puestos usas');
    assert.equal((await s.call('create', { title: 'Los 10 mejores estadios', format: 'top', count: 5 })).view.title, 'Los 5 mejores estadios', 'el título dice los que hay'); assert.equal((await s.call('create', { title: 'El 11 ideal de Brasil' })).view.title, 'El 11 ideal de Brasil');
    const l = await s.call('lists', { id: other }); assert.ok(l.known && l.all.length); assert.equal((await s.call('ideas', { seed: 2 })).length, 5); await assert.rejects(s.call('format.set', { id: other, format: 'x' }), /desconocido/);
  } finally { web.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
test('una toma con saltos pequeños se puede usar en semilargos', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'saltos-')); require('../backend/store.cjs').ensureRoot(root);
  try {
    const clip = path.join(root, 's.webm'); await ff('-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=6', '-f', 'lavfi', '-i', 'sine=d=6', '-vf', "select='not(between(t,2,2.3))'", '-vsync', 'vfr', '-c:v', 'libvpx', '-c:a', 'libopus', clip); const data = fs.readFileSync(clip).toString('base64');
    for (const format of ['semilargo', null]) {
      const p = ds.createProject(root, { title: 'x' }); if (format) { p.format = format; p.semi = { stage: 'grabar', beats: [] }; ds.write(root, p); } const sectionId = ds.addSection(root, { id: p.id, title: 'a', text: 'Hola.' }).sections[0].id, t = ds.beginTake(root, { id: p.id, sectionId, native: true }); ds.appendTake(root, { id: p.id, takeId: t.id, sequence: 0, data });
      const info = await ds.inspectTake(root, { id: p.id, takeId: t.id }); assert.equal(info.quality.ok, false); assert.equal(info.approvable, Boolean(format)); if (format) assert.ok((await ds.commitTake(root, { id: p.id, takeId: t.id })).take);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
const D = require('../backend/semi-director.cjs'), scene = require('../backend/semi-scene.cjs');
test('dirección: overlays solo con datos del guion, uno por momento y sin pegarse', () => {
  const texts = ['Con once años, a Lionel Messi le dijeron que nunca sería futbolista.', 'En el año 2000 viajó de Rosario a Barcelona con su padre.', 'En 2004 debutó con el Barcelona.', 'El Barcelona venció 5-0 al Real Madrid en 2010.', 'En 2012 Messi marcó 91 goles.', '¿Cómo terminó levantando la Copa del Mundo?', 'Suscríbete para la próxima historia.'], beats = texts.map((text, i) => ({ id: 'b' + i, text, order: i + 1 }));
  const VS = require('../backend/direct-visual-search.cjs'), p = { title: 'Messi' }, s = { title: 'Messi', text: texts.join(' ') }, offers = D.overlaysOf(beats, texts, b => VS.anchors(p, s, b)), picked = D.pickOverlays(beats, offers);
  assert.deepEqual([offers[0].ficha.name, offers[0].ficha.fact], ['Lionel Messi', '11 años']); assert.deepEqual([offers[3].marcador.a, offers[3].marcador.sa, offers[3].marcador.sb, offers[3].marcador.b], ['Barcelona', '5', '0', 'Real Madrid']); assert.equal(offers[4].dato.value, '91'); assert.equal(offers[2].linea.now, '2004'); assert.match(offers[5].pregunta.text, /^¿Cómo/); assert.deepEqual(offers[6], {}, 'nada compite con el llamado a la acción');
  assert.ok(offers.every(o => !o.ficha || o.ficha.name !== 'Rosario'), 'una ciudad no es un jugador'); assert.equal(picked[0].kind, 'ficha'); assert.equal(picked[1], null); assert.equal(picked[3].kind, 'marcador');
  beats[3].look = { ov: null }; assert.equal(D.pickOverlays(beats, offers)[3], null, 'lo que quitas a mano no vuelve');
  assert.equal(D.overlay({ kind: 'marcador', a: 'Barcelona' }), null, 'sin todos los datos no hay marcador'); assert.equal(D.overlay({ kind: 'ficha', name: '<b>Pelé</b>' }).name, 'bPelé/b');
});
test('dirección: mapa solo si alguien viaja, titular solo si hay cita de prensa', () => {
  const t = x => D.tripOf(x)?.data; assert.deepEqual([t('Viajó de Rosario a Barcelona').from.name, t('Viajó de Rosario a Barcelona').to.name], ['Rosario', 'Barcelona']); assert.equal(t('Llegó al Chelsea desde Buenos Aires').from.name, 'Buenos Aires');
  for (const x of ['El Barcelona goleó en Madrid', 'Ganó en Brasil. Y entonces llegó Catar 2022', 'Fichó por el Real Madrid']) assert.equal(D.tripOf(x), null, x); assert.equal(D.headlineOf('La portada de Marca tituló: «El niño que no crecía»').data.paper, 'Marca'); assert.equal(D.headlineOf('Messi dijo: «Vengo a ganar títulos»'), null);
  assert.equal(D.teamOfText('El Barcelona lo fichó. Argentina esperaba. El Barcelona ganó.'), 'Barcelona');
});
test('escenas: cambian con la emoción y nada tapa tu cara, los subtítulos ni la marca', () => {
  const beat = (i, text) => ({ id: 'b' + i, text, order: i + 1 }), items = [0, 1, 2, 3].map(i => ({ beat: beat(i, 'Fue campeón del mundo.'), imageId: i % 2 ? 'x' : null, from: i * 4, to: i * 4 + 4, part: i >> 1 })), images = new Map([['x', { id: 'x', width: 1500, height: 1000, source: {} }]]);
  const run = (intent, style) => D.direct(items, { images, style, moments: [{ from: 0, to: 16, intent }] }), epic = run('epica'), sad = run('drama'); assert.ok([...epic, ...sad].every((s, i) => i % 2 || D.framed(s.comp)), 'nunca tú solo con tu fondo: siempre un marco'); assert.equal(new Set([0, 2].map(i => epic[i].comp)).size, 2, 'y van rotando'); assert.ok(epic.some(s => s.joy) && sad.every(s => !s.joy)); assert.equal(epic[2].cut, 'destello'); assert.equal(sad[2].cut, 'negro'); assert.ok(run('gancho', 'rapido')[2].punch > run('gancho', 'emotivo')[2].punch); for (const s of [...epic, ...sad]) assert.deepEqual(JSON.parse(JSON.stringify(D.clean(s))), JSON.parse(JSON.stringify(D.clean(D.clean(s)))));
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const orient of ['ancho', 'vertical']) for (const comp of [...Object.keys(D.COMPS), 'grafico']) for (const ratio of [0.7, 1.5, 1.78]) for (const kind of [null, ...Object.keys(D.OVERLAYS)]) {
    if (kind && (comp === 'grafico' || comp === 'duo' && D.BIG.includes(kind))) continue; const b = scene.boxes(comp, orient, ratio, kind && { kind }), F = scene.FORMATS[orient], label = [orient, comp, ratio, kind].join(' '), logo = orient === 'ancho' ? { x: 1468, y: 40, w: 410, h: 92 } : { x: 330, y: 132, w: 420, h: 76 }, subs = { x: 300, y: b.subs - 130, w: F.w - 600, h: 130 };
    if (b.photo?.r || b.you?.r) for (const q of [b.photo, b.you]) if (q?.r) assert.ok(!hit(q, logo), label + ': marca libre');
    if (kind && b.you && !(b.you.w >= F.w && b.you.h >= F.h)) assert.ok(!hit(b.zone, b.you), label + ': tu cara libre'); if (kind) assert.ok(b.zone.y + b.zone.h <= subs.y + 20, label + ': subtítulos libres');
  }
});
test('tu overlay: exige transparencia de verdad', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-')), web = await require('./fake-image-web.cjs').start(); require('../backend/store.cjs').ensureRoot(root);
  try {
    const sharp = require('sharp'), clear = path.join(root, 'marco.png'), solid = path.join(root, 'solido.png'); await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect y="1000" width="1920" height="80" fill="red"/></svg>')).png().toFile(clear); await sharp({ create: { width: 640, height: 360, channels: 3, background: 'red' } }).png().toFile(solid);
    let file = solid; const s = await studio(root, web, { showOpenDialog: async () => ({ canceled: false, filePaths: [file] }) }); await assert.rejects(s.call('design.own', { orient: 'ancho' }), /transparente/); file = clear; assert.equal(await s.call('design.own', { orient: 'ancho' }), true);
    const own = (await s.call('home')).settings.own; assert.ok(scene.ownFile(root, own.ancho)); assert.equal(scene.ownFile(root, '../x.png'), null); await s.call('design.set', { removeOwn: 'ancho' }); assert.equal((await s.call('home')).settings.own.ancho, undefined);
  } finally { web.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});
test('quita las fuentes que pega la IA y no toca lo que sí se lee', () => {
  const n = semi.noSources, same = ['Marcó al 90+2 y ganó.', '¡Gol! Minuto 90+2 y locura.', 'Lo contó marca.com ese día.', 'Jugó con la Sub-20. Argentina ganó 3-1.', '[IMAGEN: Messi 2004 https://x.com/a.jpg] Debutó.', '¿Quién gana? Él.\n\nOtra línea.', 'Costó 45.5 millones (30 al inicio).', 'El campo mide 7000 m² en total.', 'Dijo: «Me voy.» Y se fue.'];
  for (const t of same) assert.equal(n(t), t);
  for (const [a, b] of [['Jugó allí. [IMAGEN: Messi] Ganó. as.com+1', 'Jugó allí. [IMAGEN: Messi] Ganó.'], ['Lo superaron en la votación. tribuna.com+2', 'Lo superaron en la votación.'], ['Lo superaron.\ntribuna.com+2\nSigue.', 'Lo superaron.\n\nSigue.'], ['Ganó en 2022 [1]. Luego otra [2, 3].', 'Ganó en 2022. Luego otra.'], ['Fue campeón ([marca.com](https://marca.com/x?a=1)).', 'Fue campeón.'], ['Es [Emiliano Martínez](https://es.wikipedia.org/wiki/E) el quinto.', 'Es Emiliano Martínez el quinto.'],
    ['Fue el mejor.【4†source】', 'Fue el mejor.'], ['Fue el mejor. Diario AS+2', 'Fue el mejor.'], ['Fue el mejor. Wikipedia+1 Luego cayó.', 'Fue el mejor. Luego cayó.'], ['Ganó todo. marca.com as.com', 'Ganó todo.'], ['Ganó todo (fifa.com, uefa.com).', 'Ganó todo.'], ['Ganó todo.¹² Fin.', 'Ganó todo. Fin.'], ['Ganó. https://a.com/b Sigue.', 'Ganó. Sigue.'], ['Ganó. :contentReference[oaicite:0]{index=0}', 'Ganó.'], ['Fuente: Marca\nHola.', '\nHola.']]) { assert.equal(n(a), b); assert.equal(n(n(a)), n(a)); }
  assert.equal(semi.cleanScript('SECCIÓN 1 · A\nPANTALLA: Campeón | 2006 [1]\nHola a todos. tribuna.com+2\ntribuna.com+2'), 'SECCIÓN 1 · A\n\nPANTALLA: Campeón | 2006\nHola a todos.');
  assert.match(semi.scriptPrompt('Messi'), /sin fuentes, enlaces/); assert.match(require('../backend/semi-formats.cjs').prompt.toString(), /CLEAN/);
});
