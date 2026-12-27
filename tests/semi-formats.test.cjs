'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const f = require('../backend/semi-formats.cjs'), semi = require('../backend/semi.cjs'), D = require('../backend/semi-director.cjs'), scene = require('../backend/semi-scene.cjs'), entrance = require('../backend/semi-entrance.cjs'), music = require('../backend/semi-music.cjs'), media = require('../backend/media.cjs');
const TOP = `Claro, aquí tienes:
**FORMATO: TOP 5**
ENTRADA
Un arquero ganó el Balón de Oro. Hoy ordenamos a los mejores.
## PUESTO 5 · PETER SCHMEICHEL
PANTALLA: Dinamarca | Eurocopa 1992
Peter Schmeichel cambió el arco del Manchester United. En 1992 ganó la Eurocopa.
PUESTO 4 · DINO ZOFF
[PANTALLA: Italia | Mundial 1982]
Dino Zoff fue campeón con 40 años. En 1982 ganó el Mundial con Italia.
**PUESTO 3 · IKER CASILLAS**
PANTALLA: España | 3 Champions
Iker Casillas ganó 3 Champions. Suscríbete, porque faltan dos.
PUESTO 2: GIANLUIGI BUFFON
Gianluigi Buffon jugó hasta los 45 años. En 2006 fue campeón del mundo.
PUESTO 1 · LEV YASHIN
PANTALLA: Unión Soviética | Balón de Oro 1963
Lev Yashin ganó el Balón de Oro. Es el campeón de los arqueros.
CIERRE
¿A quién pondrías primero? Te leo en los comentarios.`;

test('formato: se reconoce por el tema y nunca pasa de 5', () => {
  const cases = { 'Los mejores arqueros de la historia': 'top', 'Top 10 estadios más grandes': 'top', 'Los jugadores más caros del mundo': 'top', '5 cosas que no sabías de Messi': 'curiosidades', 'Curiosidades del Mundial': 'curiosidades', 'Messi vs Cristiano': 'comparacion', 'Messi o Cristiano': 'comparacion', 'El récord de goles de Messi': 'record', 'Cómo funciona la Champions': 'explicacion', 'El nuevo formato del Mundial de Clubes': 'explicacion', 'Un día como hoy: nació Maradona': 'dia', 'Fichaje de Mbappé al Real Madrid': 'noticia', 'El 11 ideal de Brasil': 'once', 'Qué pasó con Adriano': 'quepaso', 'Mito o verdad: la mano de Dios': 'mito', 'Adivina quién: el arquero': 'adivina', 'Messi: el niño que no crecía': 'historia', 'La historia del Maracanazo': 'historia', 'Messi 91 goles en 2012': 'historia' };
  for (const [t, key] of Object.entries(cases)) assert.equal(f.detect(t).key, key, t);
  const big = f.detect('Los 10 mejores estadios'); assert.equal(big.count, 5); assert.ok(big.capped); assert.equal(f.detect('Los 3 goles más raros').count, 3); assert.equal(f.detect('Los 3 goles más raros').capped, false);
  const doubt = f.detect('La historia de los mejores arqueros'); assert.equal(doubt.sure, false); assert.deepEqual(doubt.options.slice(0, 2).sort(), ['historia', 'top']); for (const k of f.KEYS) assert.ok(f.countOf(k, 99) <= 5, k); assert.equal(f.countOf('once', 3), 5, 'una alineación siempre lleva sus cinco líneas');
});
test('guion por formato: puestos, datos de pantalla que no se leen y papeles', () => {
  const d = f.declared(TOP); assert.deepEqual([d.key, d.count, d.said], ['top', 5, true]); const clean = semi.cleanScript(TOP); assert.equal(semi.cleanScript(clean), clean, 'limpiar dos veces no cambia nada'); assert.doesNotMatch(clean, /FORMATO/);
  const parts = semi.partsOf(clean), roles = f.rolesOf('top', parts); assert.equal(parts.length, 7); assert.ok(parts.every(p => !/PANTALLA/.test(p.text)), 'lo de pantalla no va al teleprompter'); assert.deepEqual(roles.map(r => r.role), ['entrada', 'punto', 'punto', 'punto', 'punto', 'punto', 'cierre']); assert.deepEqual(roles.slice(1, 6).map(r => r.n), [5, 4, 3, 2, 1]);
  assert.deepEqual(roles[1].screen, ['Dinamarca', 'Eurocopa 1992']); assert.deepEqual(roles[2].screen, ['Italia', 'Mundial 1982']); assert.equal(f.titleOf('top', roles[3], ''), 'Puesto 3 · Iker Casillas'); assert.equal(semi.measure(TOP).words, parts.reduce((n, p) => n + p.text.split(/\s+/).length, 0));
  // Sin números ni entrada: igual se ordena, y una frase leída nunca es un título.
  const loose = f.rolesOf('top', ['Hola', 'Casillas', 'Buffon', 'Yashin', 'Final'].map(title => ({ title }))); assert.deepEqual(loose.map(r => r.role[0] + r.n), ['e0', 'p3', 'p2', 'p1', 'c0']); assert.equal(f.headOf('Dato 3: esto lo dijo él mismo en una entrevista.'), null); assert.equal(f.headOf('Paso 2 horas en el estadio'), null);
  assert.equal(f.declared('PISTA 1 · A\nx\nPISTA 2 · B\nx\nPISTA 3 · C').key, 'adivina', 'sin la línea FORMATO se entiende por los títulos'); assert.equal(f.declared('Una historia normal.'), null);
  const secret = f.rolesOf('adivina', [{ title: 'ENTRADA' }, { title: 'PISTA 1 · SU ORIGEN' }, { title: 'RESPUESTA · LEV YASHIN' }]); assert.equal(secret[2].name, 'Lev Yashin'); assert.equal(f.titleOf('adivina', secret[2], 'x'), 'Respuesta', 'la respuesta no se escribe en los títulos');
  const long = semi.partsOf('PUESTO 1 · PELÉ\n' + 'Pelé ganó tres Mundiales con Brasil y marcó en dos finales. '.repeat(20)); assert.ok(long.length > 1); assert.ok(f.rolesOf('top', long).slice(1).every(r => r.cont), 'una parte larga se divide sin repetir la entrada');
});
test('texto para la IA: cada formato pide lo suyo y la app entiende su propia plantilla', () => {
  for (const key of f.KEYS.filter(k => k !== 'historia')) {
    const n = f.countOf(key), p = f.prompt(key, 'Tema de prueba', n, { list: 'Mi serie' }), U = f.FORMATS[key].unit.toUpperCase(), g = f.goalOf(key, n); for (const w of ['Tema de prueba', 'FORMATO: ', 'ENTRADA', U + ' ', 'PANTALLA: ', 'suscríbete', '«like»', '«comentarios»', 'Mi serie']) assert.ok(p.includes(w), key + ': ' + w);
    const line = p.split('\n').find(l => /^FORMATO: /.test(l)); assert.equal(f.declared(line).key, key, line); assert.ok(g.best / 2.55 > 150 && g.best / 2.55 < 240, key + ' dura ' + Math.round(g.best / 2.55) + ' s'); assert.ok(g.min < g.best && g.best < g.max);
    const eg = f.screenOf(p.split('\n').find(l => /^PANTALLA: /.test(l))); assert.ok(eg.every(x => x.length <= 32), key + ': los ejemplos cumplen el largo que piden');
  }
  assert.equal(semi.measure('gol '.repeat(525), f.goalOf('top', 5)).state, 'bien'); assert.match(f.prompt('top', 'x', 3), /TOP 3/); assert.match(f.prompt('top', 'x', 5, { video: 'Otro video' }), /«Otro video»/);
});
test('pantallas: ranking, duelo que suma, barras, cancha y sello salen del guion', () => {
  const R = (name, screen, k, of, role = 'punto') => ({ role, n: k, k, of, name, screen }), duel = [R('', [], 0, 0, 'entrada'), R('Balones', ['Balones de Oro', 'Messi 8', 'Cristiano 5'], 1, 3), R('Champions', ['Champions', 'Cristiano 5', 'Messi 4', 'gana Cristiano'], 2, 3), R('Mundial', ['Mundiales', 'Messi 1', 'Cristiano 0'], 3, 3), R('', [], 0, 0, 'cierre')];
  const s = i => f.screensOf('comparacion', duel, i)[0].data; assert.deepEqual([s(1).sa, s(1).sb], ['1', '0']); assert.deepEqual([s(2).sa, s(2).sb, s(2).va, s(2).vb], ['1', '1', '4', '5'], 'aunque la IA cambie el orden de los nombres'); assert.deepEqual([s(4).sa, s(4).sb], ['2', '1']);
  const roles = f.rolesOf('top', semi.partsOf(TOP)), list = f.screensOf('top', roles, 6)[0]; assert.equal(list.kind, 'lista'); assert.match(list.data.items, /^1 Lev Yashin; 2 Gianluigi Buffon/); assert.equal(f.screensOf('top', roles, 4).length, 0, 'sin datos no se inventa nada');
  assert.equal(f.screensOf('record', [R('El año', ['Goles', 'Messi 91', 'Müller 85'], 1, 1)], 0)[0].kind, 'barras'); assert.equal(f.screensOf('mito', [R('X', ['MITO', 'La prueba'], 1, 1)], 0)[0].data.text, 'MITO'); assert.equal(f.num('1.283'), 1283); assert.equal(f.num('0,85'), 0.85);
  for (const [kind, data] of Object.entries({ puntos: { title: 'Pelé', items: 'Brasil; 3 Mundiales' }, lista: { items: '1 Pelé; 2 Messi' }, duelo: { a: 'A', b: 'B', va: '3', vb: '2' }, barras: { items: 'A 3; B 2' }, pasos: { items: 'Uno; Dos', now: '2' }, cancha: { portero: 'Yashin', defensa: 'Cafú, Maldini' } })) { const o = D.overlay({ kind, ...data }), d = scene.DRAW[kind](o, 960, 630, { a: '#fff', b: '#000' }); assert.ok(d.w <= 960 && d.h > 20 && !/undefined|NaN/.test(d.svg), kind); }
  assert.equal(D.overlay({ kind: 'barras', items: 'solo texto' }), null); assert.equal(D.overlay({ kind: 'sello', text: 'quizás' }), null); assert.ok(!('duelo' in D.namesFor('top')) && 'lista' in D.namesFor('top') && 'ficha' in D.namesFor('historia'));
});
test('dirección por formato: sube hasta el número 1, una entrada por parte y nada delata la respuesta', () => {
  const parts = semi.partsOf(TOP), roles = f.rolesOf('top', parts), beats = semi.beatsOf(parts.map(p => p.text), { photo: roles.map(r => r.role === 'punto') }); for (const [i, r] of roles.entries()) if (r.role === 'punto') assert.equal(beats.find(b => b.part === i).kind, 'image', 'cada puesto empieza con su foto');
  const offers = beats.map(() => ({})), { own, quiet } = D.formatOverlays(beats, offers, 'top', roles), picked = D.pickOverlays(beats, offers, own, quiet); assert.equal(quiet.size, 5); assert.ok([...quiet].every(i => !picked[i]), 'al entrar no hay otro cartel encima'); assert.equal(picked[beats.findIndex(b => b.part === 6)].kind, 'lista'); const fact = beats.findIndex(b => /Eurocopa/.test(b.text)); assert.equal(picked[fact].kind, 'puntos', 'el dato sale cuando lo dices');
  const images = new Map([['x', { id: 'x', width: 1500, height: 1000, source: {} }]]), items = beats.map((b, i) => ({ beat: b, imageId: b.kind === 'image' ? 'x' : null, from: i * 3, to: i * 3 + 3, part: b.part })), run = (format, r) => D.direct(items, { images, moments: [{ from: 0, to: 999, intent: 'epica' }], overlays: new Map(beats.map((b, i) => [b.id, picked[i]])), format, roles: r }).map(D.clean);
  const top = run('top', roles); assert.equal(top.filter(s => s.fx?.enter).length, 5); assert.ok(top.every(s => !s.cut), 'la entrada reemplaza al cambio de escena'); assert.ok(top.filter(s => s.joy).every(s => s.fx.n === 1), 'confeti solo en el número 1'); assert.ok(run('historia', []).every(s => !s.fx));
  const hide = run('adivina', roles.map((r, i) => i === 6 ? { ...r, name: 'Lev Yashin' } : r)); items.forEach((x, i) => { if (x.imageId && x.part < 6) assert.ok(hide[i].fx.hide, 'foto oculta'); }); assert.ok(!JSON.stringify(hide.filter((s, i) => items[i].part === 6).map(s => s.fx)).includes('Yashin'));
  assert.equal(music.character(7).bpm, music.character(7, {}).bpm); assert.ok(music.character(7, { bpm: 1.1 }).bpm > music.character(7).bpm);
});
test('entradas: todas se dibujan en los dos formatos, duran poco y no se repiten tras un corte', { timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entradas-')), seen = new Set();
  try {
    for (const key of f.KEYS.filter(k => f.FORMATS[k].enter)) for (const [W, H, box] of [[1920, 1080, { x: 200, y: 130, w: 1520, h: 720 }], [1080, 1920, { x: 60, y: 230, w: 960, h: 630 }]]) {
      const doc = o => entrance.ass({ f: key, role: 'punto', n: 2, k: 2, of: 5, name: 'Un nombre bastante largo {con} trampas', data: '91 goles' }, { W, H, box, o, span: 3 }), a = doc(0); assert.ok(a, key); assert.doesNotMatch(a, /NaN|undefined|\{con/, key); const ends = [...a.matchAll(/^Dialogue: \d+,([\d:.]+),([\d:.]+)/gm)].map(m => Number(m[2].split(':').at(-1))); assert.ok(Math.max(...ends) <= entrance.LENGTH + 0.02, key); assert.equal(doc(2), null, key + ': no vuelve a salir');
      if (W < 1920) continue; fs.writeFileSync(path.join(dir, 'e.ass'), a); const r = await media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=1920x1080:r=30:d=1', '-vf', 'ass=e.ass,select=eq(n\\,18),scale=96:54,format=gray', '-frames:v', '1', '-y', path.join(dir, key + '.png')], undefined, undefined, dir).catch(e => e); if (fs.existsSync(path.join(dir, key + '.png'))) seen.add((await require('sharp')(path.join(dir, key + '.png')).raw().toBuffer()).toString('base64')); else throw r;
    }
    assert.equal(seen.size, 11, 'cada formato tiene la suya');
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
test('listas: sugiere por formato y por tema, entiende las que no conoce y propone nuevas con 3 videos', () => {
  const mine = [...f.LISTS.map((l, i) => ({ id: 'PL' + i, title: l.title, count: 0 })), { id: 'PLx', title: 'Goles de Haaland', count: 2 }], on = v => f.suggest(v, mine).lists.filter(l => l.on).map(l => l.title.split(':')[0]);
  assert.deepEqual(on({ title: 'Los mejores arqueros de la Champions', text: '', format: 'top' }), ['Rankings y estadísticas del fútbol mundial', 'UEFA Champions League']); assert.deepEqual(on({ title: 'Un día como hoy: 22 de junio', text: '', format: 'dia' }), ['Un día como hoy']); assert.ok(on({ title: 'Los 5 mejores jugadores ecuatorianos', text: '', format: 'top' }).includes('Fútbol ecuatoriano')); assert.ok(on({ title: 'Cómo funciona la Copa Libertadores', text: '', format: 'explicacion' }).includes('Copa Libertadores y Sudamericana'));
  assert.ok(f.suggest({ title: 'Los goles de Haaland en el City', text: 'Haaland Haaland Haaland', format: 'historia' }, mine).lists.some(l => l.id === 'PLx'), 'una lista creada después también se entiende'); assert.ok(!f.suggest({ title: 'El Barcelona SC de Ecuador', text: '', format: 'historia' }, mine).lists.some(l => /LaLiga/.test(l.title)));
  const v = t => ({ title: t, text: '', format: 'comparacion' }), one = f.suggest(v('Messi vs Cristiano'), mine).fresh[0]; assert.match(one.title, /^Duelos/); assert.equal(one.ready, false); assert.equal(f.suggest(v('Messi vs Cristiano'), mine, [v('Pelé vs Maradona'), v('Xavi vs Iniesta')]).fresh[0].ready, true); assert.ok(!f.suggest(v('Messi vs Cristiano'), [...mine, { id: 'D', title: one.title, count: 1 }]).fresh.some(x => x.title === one.title));
  const ideas = f.ideas({ seed: 3, done: ['Messi vs Cristiano Ronaldo: el duelo definitivo'], lists: mine, date: '28 de diciembre' }); assert.equal(ideas.length, 5); assert.equal(new Set(ideas.map(i => i.format)).size, 5); assert.ok(ideas.filter(i => i.list).length >= 2, 'ayudan a llenar listas vacías'); assert.ok(!ideas.some(i => /duelo definitivo/.test(i.title)));
});
test('YouTube: lee tus listas vacías, no repite un video y crea listas públicas', async () => {
  const calls = [], reply = (data, status = 200) => ({ ok: status < 300, status, json: async () => data, headers: new Headers() }); let inside = false;
  const fetcher = async (url, o = {}) => { const u = new URL(url), m = o.method || 'GET'; calls.push(m + ' ' + u.pathname.split('/').pop()); if (/oauth2|token/.test(url)) return reply({ access_token: 't', expires_in: 3600 }); if (/playlistItems/.test(url)) return m === 'POST' ? (inside = true, reply({ id: 'i' })) : reply({ items: inside ? [{ id: 'i' }] : [] }); if (m === 'POST') { const b = JSON.parse(o.body); assert.equal(b.status.privacyStatus, 'public'); return reply({ id: 'PLnueva' }); } return reply({ items: [{ id: 'PL1', snippet: { title: 'Vacía' }, status: { privacyStatus: 'public' }, contentDetails: { itemCount: 0 } }] }); };
  const publishing = { accounts: () => ({ youtube: { id: 'c', label: 'Canal' } }), accountFor: async () => ({ accessToken: 't' }) };
  const yt = require('../backend/direct-youtube.cjs').createYouTube(os.tmpdir(), publishing, { fetcher }); assert.deepEqual(await yt.ownLists(), [{ id: 'PL1', title: 'Vacía', count: 0, privacy: 'public' }]); assert.equal(await yt.addToList('abcdefghijk', 'PL1'), true); assert.equal(await yt.addToList('abcdefghijk', 'PL1'), false, 'ya estaba'); assert.equal((await yt.createList('Duelos <x>', 'd')).title, 'Duelos x'); await assert.rejects(yt.addToList('mal', 'PL1'), /inválido/);
});
