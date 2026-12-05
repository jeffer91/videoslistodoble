'use strict';
/** Búsqueda inteligente de imágenes: fuentes, contexto (Wikidata), tiempo por guion, ubicación, descarga y «🔄 Otra». */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const sharp = require('sharp');
const store = require('../backend/store.cjs');
const directStore = require('../backend/direct-store.cjs');
const sources = require('../backend/image-sources.cjs');
const ctx = require('../backend/image-context.cjs');
const smart = require('../backend/image-smart.cjs');

test('lee los resultados de Bing, DuckDuckGo, Google y Yandex', () => {
  const m = { murl: 'https://img.example.com/messi-2009-final.jpg', purl: 'https://news.example.com/a', t: 'Messi final 2009' };
  const bing = sources.parseBing('<a class="iusc" m="' + JSON.stringify(m).replace(/"/g, '&quot;') + '"></a><span class="nowrap">1920 x 1080</span>');
  assert.equal(bing[0].url, m.murl);
  assert.equal(bing[0].title, 'Messi final 2009');
  assert.equal(bing[0].width, 1920);
  const duck = sources.parseDuck({ results: [{ image: 'https://a.com/x.jpg', width: 2000, height: 1300, title: 'X', url: 'https://a.com' }] });
  assert.deepEqual([duck[0].url, duck[0].width, duck[0].engine], ['https://a.com/x.jpg', 2000, 'duckduckgo']);
  const google = sources.parseGoogle('var a=["https://cdn.site.com/p\\u003d1/messi.jpg",1080,1920],["https://encrypted-tbn0.gstatic.com/x",100,100]');
  assert.equal(google.length, 1);
  assert.equal(google[0].url, 'https://cdn.site.com/p=1/messi.jpg');
  assert.equal(google[0].width, 1920);
  const yandex = sources.parseYandex('{&quot;origUrl&quot;:&quot;https://y.com/big.jpg&quot;,&quot;w&quot;:2400,&quot;h&quot;:1600}');
  assert.equal(yandex[0].url, 'https://y.com/big.jpg');
  assert.ok(sources.STOCK.test('https://media.gettyimages.com/photo.jpg'), 'Bancos con marca de agua fuera');
});

test('año de cada frase: explícito, temporada y «a los N años» con la fecha de nacimiento', () => {
  const messi = { birth: 1987 };
  assert.equal(ctx.yearIn('En 2009 ganó la Champions', messi), 2009);
  assert.equal(ctx.yearIn('La temporada 2008-09 fue histórica', messi), 2009);
  assert.equal(ctx.yearIn('A los 21 años ya era titular', messi), 2008);
  assert.equal(ctx.yearIn('Sin fecha', messi), null);
  assert.deepEqual(ctx.eventsIn('Marcó un gol en la final de la Champions'), ['final', 'Champions League']);
  assert.equal(ctx.clubAt({ teams: [{ name: 'Argentina', from: 2005, to: null, national: true }, { name: 'FC Barcelona', from: 2004, to: 2021 }] }, 2009), 'FC Barcelona');
});

test('el guion se reparte sobre la voz (sin las pausas) o con el registro del teleprompter', () => {
  const text = 'Primera frase corta. Segunda frase que dura más tiempo hablando.';
  const flat = ctx.timeline(text, 10, { pauses: [{ start: 4, end: 6 }] });
  const mid = flat(text.indexOf('Segunda'));
  assert.ok(mid > 2 && mid < 4.5, 'Lo hablado se reparte sin contar la pausa (' + mid.toFixed(2) + ')');
  assert.ok(flat(text.length) <= 10 && flat(text.length) > 9);
  // Teleprompter: la palabra 3 («Segunda») se leyó a los 7 s.
  const timed = ctx.timeline(text, 10, { prompter: [[0, 0], [2, 2], [7, 3], [9.5, 9]] });
  assert.ok(Math.abs(timed(text.indexOf('Segunda')) - 7) < 0.01, 'Con teleprompter es casi exacto');
});

test('momentos y ubicación: foto antes de nombrarla, ~6 s, sin pisarse, opiniones contigo y al menos 3', () => {
  const people = { messi: { name: 'Lionel Messi', birth: 1987, teams: [{ name: 'FC Barcelona', from: 2004, to: 2021 }] } };
  const part = { title: 'La final', text: 'Messi marcó en la final de 2009. Fue un gol de cabeza increíble. Creo que es lo mejor que vi. A los 24 años Messi ganó su tercer Balón de Oro. Messi volvió a la final en 2011 en Wembley.' };
  const timeAt = ctx.timeline(part.text, 40, {});
  const list = ctx.moments(part, { people, base: people.messi, timeAt, duration: 40 });
  assert.ok(list.some(m => /Lionel Messi FC Barcelona final 2009/.test(m.query)), list.map(m => m.query).join(' | '));
  assert.ok(list.some(m => m.year === 2011 && /Ballon d'Or/.test(m.query)), 'A los 24 años → 2011');
  const placed = ctx.place(list, { duration: 40 });
  assert.ok(placed.length >= 3, 'Al menos 3 fotos');
  for (let i = 1; i < placed.length; i++) assert.ok(placed[i].start >= placed[i - 1].end - 1e-6, 'No se pisan');
  for (const p of placed) assert.ok(p.start <= p.at && p.at - p.start <= 1.3, 'Entra antes de nombrarla');
  assert.ok(!placed.some(p => /Creo que/.test(p.sentence)), 'Las opiniones quedan contigo en cámara');
});

test('efecto variado y puntuación (persona, año, tamaño, logos)', () => {
  const seq = [];
  for (let i = 0; i < 12; i++) seq.push(smart.nextEffect(seq, () => (i * 0.37) % 1));
  for (let i = 2; i < seq.length; i++) assert.ok(!seq.slice(i - 2, i).includes(seq[i]), 'No repite los dos anteriores');
  const m = { who: 'Lionel Messi', year: 2009, club: 'FC Barcelona', events: ['final'] };
  const good = smart.score({ url: 'https://a.com/messi-final-2009.jpg', title: 'Messi celebra la final 2009 con el Barcelona', width: 2400, height: 1600 }, m);
  const wrongYear = smart.score({ url: 'https://a.com/messi-2022.jpg', title: 'Messi 2022', width: 2400, height: 1600 }, m);
  const waiter = smart.score({ url: 'https://a.com/mesero.jpg', title: 'Mesero sirviendo café', width: 2400, height: 1600 }, m);
  const logo = smart.score({ url: 'https://a.com/messi-logo.png', title: 'Messi logo vector', width: 2400, height: 1600 }, m);
  assert.ok(good > wrongYear && wrongYear > waiter, [good, wrongYear, waiter].join(' > '));
  assert.ok(good > logo);
});

// ── Búsqueda completa con un «internet» falso (servidor local) ────────────────
async function server(routes) {
  const srv = http.createServer(async (req, res) => {
    const handler = routes.find(([re]) => re.test(req.url));
    if (!handler) { res.writeHead(404); return res.end('no'); }
    const out = await handler[1](req);
    res.writeHead(200, { 'Content-Type': out.type || 'text/html' });
    res.end(out.body);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { srv, base: 'http://127.0.0.1:' + srv.address().port };
}
const jpeg = (w, h, color, mark = '') => sharp({ create: { width: w, height: h, channels: 3, background: color } })
  .composite([{ input: Buffer.from('<svg width="' + w + '" height="' + h + '"><circle cx="' + (w * 0.7) + '" cy="' + (h * 0.4) + '" r="' + (h * 0.18) + '" fill="#e8b48c"/><text x="20" y="80" font-size="60" fill="#fff">' + mark + '</text></svg>') }]).jpeg({ quality: 85 }).toBuffer();

test('búsqueda inteligente de una sección: pone fotos grandes con contexto y «🔄 Otra» las cambia', { timeout: 120000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-'));
  store.ensureRoot(root);
  let s;
  try {
    const imgs = { 'messi-final-2009.jpg': [2400, 1600, '#204080'], 'messi-2009-barcelona.jpg': [1800, 2400, '#802040'], 'messi-balon-oro-2011.jpg': [2600, 1600, '#208040'],
      'messi-panoramica-2011.jpg': [4000, 1400, '#406080'], 'messi-small.jpg': [600, 400, '#999999'], 'messi-wembley-2011.jpg': [2000, 2000, '#605020'], 'messi-otra-2009.jpg': [2200, 1500, '#203060'] };
    const queries = [];
    s = await server([
      [/wbsearchentities/, () => ({ type: 'application/json', body: JSON.stringify({ search: [{ id: 'Q1', label: 'mesero', description: 'oficio' }, { id: 'Q615', label: 'Lionel Messi', description: 'futbolista argentino' }] }) })],
      [/wbgetentities.*ids=Q615/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q615: { labels: { es: { value: 'Lionel Messi' } }, claims: {
        P569: [{ mainsnak: { datavalue: { value: { time: '+1987-06-24T00:00:00Z' } } } }],
        P54: [{ mainsnak: { datavalue: { value: { id: 'Q7156' } } }, qualifiers: { P580: [{ datavalue: { value: { time: '+2004-00-00T00:00:00Z' } } }], P582: [{ datavalue: { value: { time: '+2021-00-00T00:00:00Z' } } }] } }] } } } }) })],
      [/wbgetentities/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q7156: { labels: { es: { value: 'FC Barcelona' } } } } }) })],
      [/images\/search/, req => {
        const q = decodeURIComponent(new URL(req.url, 'http://x').searchParams.get('q') || '');
        queries.push(q);
        const names = Object.keys(imgs).filter(n => q.includes('2011') ? n.includes('2011') || n.includes('small') : !n.includes('2011'));
        const html = names.map(n => '<a class="iusc" m="' + JSON.stringify({ murl: s.base + '/img/' + n, purl: s.base + '/page', t: n.replace(/[-.]/g, ' ') }).replace(/"/g, '&quot;') + '"></a>').join('') +
          '<a class="iusc" m="' + JSON.stringify({ murl: 'https://media.gettyimages.com/x.jpg', t: 'Messi 2009 getty' }).replace(/"/g, '&quot;') + '"></a>';
        return { body: html };
      }],
      [/\/img\//, async req => { const n = req.url.split('/').pop(); const [w, h, c] = imgs[n]; return { type: 'image/jpeg', body: await jpeg(w, h, c, n) }; }]
    ]);
    // Un fetcher que manda todo lo de internet al servidor local.
    const fetcher = (url, opts) => { const u = new URL(url); return fetch(u.hostname === '127.0.0.1' ? url : s.base + '/' + u.hostname + u.pathname + u.search, opts); };
    const searchFn = (q, o) => sources.search(q, { fetcher, order: ['bing'], ...o });
    const p = directStore.createProject(root, { title: 'Messi: la historia' });
    directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · LAS FINALES\n\nMessi marcó en la final de 2009 con el Barcelona. Fue un gol de cabeza increíble. Creo que es lo mejor que vi. A los 24 años Messi ganó otro Balón de Oro. Messi volvió a la final en 2011 en Wembley.' });
    const raw = directStore.read(root, p.id);
    raw.sections[0].take = { id: 'take1', original: 'Tomas/x.webm', duration: 40 };
    directStore.write(root, raw);
    const media = { levels: async () => { throw Error('sin archivo'); } };
    const r = await smart.fillSection({ root, directStore, media, fetcher, searchFn }, { id: p.id, sectionId: raw.sections[0].id });
    if (process.env.DBG) console.log(JSON.stringify({ placed: r.placed, notes: r.notes, queries }, null, 1));
    assert.ok(r.people.some(x => x.name === 'Lionel Messi' && x.birth === 1987), 'Wikidata: el futbolista, no el mesero');
    assert.ok(queries.some(q => /Lionel Messi (FC )?Barcelona .*2009/.test(q)), 'Búsqueda con club y año: ' + queries.join(' | '));
    const sec = r.project.sections[0];
    const auto = sec.layouts.filter(l => l.autoId);
    assert.ok(auto.length >= 3, 'Al menos 3 fotos puestas (' + auto.length + ')');
    for (const l of auto) {
      const img = r.project.images.find(i => i.id === l.imageId);
      assert.ok(Math.max(img.width, img.height) >= 1600, 'Foto grande: ' + img.width + '×' + img.height);
      assert.ok(!/getty/.test(img.source.url), 'Sin marca de agua');
      assert.ok(window_ok(l.layout, img));
    }
    assert.equal(new Set(auto.map(l => l.imageId)).size, auto.length, 'Sin repetir');
    assert.ok(!r.project.images.some(i => /small/.test(i.source?.url || '')), 'Las pequeñas se descartan');
    const pano = r.project.images.find(i => /panoramica/.test(i.source?.url || ''));
    if (pano) assert.ok(pano.crop && pano.crop.w < 0.9, 'La panorámica se recorta sola');
    assert.ok(sec.autoImages.length >= 3 && sec.autoImages[0].candidates.length >= 0);
    // 🔄 Otra: mismo tiempo, otra foto.
    const target = auto[0];
    const before = target.imageId;
    const swapped = await smart.another({ root, directStore, fetcher }, { id: p.id, sectionId: sec.id, autoId: target.autoId }).catch(e => ({ error: e.message }));
    if (!swapped.error) {
      const now = swapped.project.sections[0].layouts.find(l => l.autoId === target.autoId);
      assert.notEqual(now.imageId, before);
      assert.equal(now.start, target.start);
    } else assert.match(swapped.error, /No quedan más fotos/);
    // Una segunda búsqueda reemplaza lo automático (no se duplica).
    const again = await smart.fillSection({ root, directStore, media, fetcher, searchFn }, { id: p.id, sectionId: sec.id });
    const ids = again.project.sections[0].layouts.filter(l => l.autoId);
    assert.ok(ids.length <= auto.length + 1);
  } finally { s?.srv.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

function window_ok(layout, img) {
  const L = require('../renderer/direct-layout.js');
  const fam = L.familyOf(L.cropRatio(img.width, img.height, img.crop));
  return L.FAMILIES[fam].includes(layout);
}

// ── Cuando no hay foto: tarjetas propias y el jugador con gracia ───────────────
const cards = require('../backend/image-cards.cjs');

test('tarjetas propias: todas se dibujan a 1920×1080 y el orden sigue a la frase', { timeout: 120000 }, async () => {
  const base = { who: 'Lionel Messi', year: 2009, club: 'FC Barcelona', events: ['final'], birth: 1987, teams: [{ name: 'FC Barcelona', from: 2004, to: 2021 }, { name: 'Inter Miami', from: 2023 }],
    place: { name: 'Roma', lat: 41.9, lon: 12.5, iso: '380' }, places: ['Roma'], rival: 'Manchester United', sentence: 'Messi ganó 2-0 con 672 goles y cuatro Champions' };
  for (const k of cards.KINDS) {
    const meta = await sharp(await cards.render(k, base)).metadata();
    assert.deepEqual([meta.width, meta.height], [1920, 1080], k);
  }
  assert.deepEqual(cards.numbersIn('Marcó 672 goles en 778 partidos y ganó ocho Balones de Oro').map(x => x.n), [672, 778, 8]);
  assert.deepEqual(cards.scoreIn('Ganaron 3-1 la final'), [3, 1]);
  assert.equal(cards.scoreIn('La temporada 2008-2009'), null);
  assert.equal(cards.emotionOf('Messi lloró tras perder la final'), 'triste');
  assert.equal(cards.emotionOf('Lo expulsaron con roja directa'), 'enojado');
  assert.equal(cards.overlayOf('Levantó la copa como campeón'), 'confeti');
  assert.equal(cards.overlayOf('Una racha imparable'), 'fuego');
  assert.equal(cards.alternatives({ sentence: 'Ganaron 3-1 la final', year: 2009 })[0], 'marcador');
  assert.equal(cards.alternatives({ sentence: 'Marcó 672 goles en 778 partidos' })[0], 'comparativa');
  assert.equal(cards.alternatives({ sentence: 'Messi lloró al perder', year: 2014 }, { hasPerson: true }).find(k => k.startsWith('foto:')), 'foto:anime', 'Con emoción, primero el anime');
  assert.ok(cards.alternatives({ sentence: 'Un día cualquiera' }).includes('misterio'), 'Siempre hay algo que poner');
  assert.ok(!cards.alternatives({ sentence: 'Un día cualquiera' }).some(k => k.startsWith('foto:')), 'Sin foto del jugador, no hay cabezón');
});

test('sin fotos en internet: pone tarjetas o el jugador con gracia y «🔄 Otra» recorre las alternativas', { timeout: 180000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-'));
  store.ensureRoot(root);
  let s;
  try {
    s = await server([
      [/wbsearchentities.*search=Roma/, () => ({ type: 'application/json', body: JSON.stringify({ search: [{ id: 'Q220', label: 'Roma', description: 'capital de Italia' }] }) })],
      [/wbgetentities.*ids=Q220/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q220: { labels: { es: { value: 'Roma' } }, claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 41.9, longitude: 12.5 } } } }], P17: [{ mainsnak: { datavalue: { value: { id: 'Q38' } } } }] } } } }) })],
      [/wbgetentities.*ids=Q38\b/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q38: { labels: { es: { value: 'Italia' } }, claims: { P299: [{ mainsnak: { datavalue: { value: '380' } } }] } } } }) })],
      [/wbsearchentities/, () => ({ type: 'application/json', body: JSON.stringify({ search: [{ id: 'Q615', label: 'Lionel Messi', description: 'futbolista argentino' }] }) })],
      [/wbgetentities.*ids=Q615/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q615: { labels: { es: { value: 'Lionel Messi' } }, claims: {
        P569: [{ mainsnak: { datavalue: { value: { time: '+1987-06-24T00:00:00Z' } } } }],
        P54: [{ mainsnak: { datavalue: { value: { id: 'Q7156' } } }, qualifiers: { P580: [{ datavalue: { value: { time: '+2004-00-00T00:00:00Z' } } }], P582: [{ datavalue: { value: { time: '+2021-00-00T00:00:00Z' } } }] } }] } } } }) })],
      [/wbgetentities.*ids=Q7156/, () => ({ type: 'application/json', body: JSON.stringify({ entities: { Q7156: { labels: { es: { value: 'FC Barcelona' } }, claims: { P154: [{ mainsnak: { datavalue: { value: 'Escudo.svg' } } }] } } } }) })],
      [/Special:FilePath/, async () => ({ type: 'image/png', body: await sharp({ create: { width: 300, height: 300, channels: 4, background: '#a50044' } }).png().toBuffer() })],
      [/images\/search/, () => ({ body: '<html>sin resultados</html>' })]
    ]);
    const fetcher = (url, opts) => { const u = new URL(url); return fetch(s.base + '/' + u.hostname + u.pathname + u.search, opts); };
    const searchFn = (q, o) => sources.search(q, { fetcher, order: ['bing'], ...o });
    const p = directStore.createProject(root, { title: 'Messi sin fotos' });
    directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · RÉCORDS\n\nMessi marcó 672 goles en 778 partidos con el Barcelona. Messi ganó la final de 2009 en Roma. A los 24 años Messi levantó la copa como campeón.' });
    const raw = directStore.read(root, p.id);
    raw.sections[0].take = { id: 'take1', original: 'Tomas/x.webm', duration: 30 };
    directStore.write(root, raw);
    const media = { levels: async () => { throw Error('sin archivo'); } };
    const r = await smart.fillSection({ root, directStore, media, fetcher, searchFn }, { id: p.id, sectionId: raw.sections[0].id });
    const sec = r.project.sections[0];
    const auto = sec.layouts.filter(l => l.autoId);
    assert.ok(auto.length >= 3, 'Aun sin fotos hay algo cada pocos segundos (' + auto.length + ')');
    const kinds = r.placed.map(x => x.kind);
    assert.ok(kinds.includes('comparativa'), 'Las cifras salen como comparativa: ' + kinds.join(', '));
    assert.ok(kinds.includes('mapa') || kinds.includes('fecha'), 'La final en Roma sale como mapa o fecha: ' + kinds.join(', '));
    for (const l of auto) {
      const img = r.project.images.find(i => i.id === l.imageId);
      assert.equal(img.source.provider, 'tarjeta');
      assert.deepEqual([img.width, img.height], [1920, 1080]);
    }
    if (process.env.DBG) console.log(JSON.stringify({ placed: r.placed, fx: auto.map(l => [l.start, l.effect, l.reason]) }));
    assert.ok(auto.some(l => l.effect === 'confeti'), 'El campeón trae confeti');
    // 🔄 Otra: pasa a la siguiente alternativa, mismo tiempo.
    const first = auto[0], item = sec.autoImages.find(a => a.id === first.autoId);
    const next = await smart.another({ root, directStore, fetcher }, { id: p.id, sectionId: sec.id, autoId: first.autoId });
    assert.notEqual(next.kind, item.alternatives[item.alt]);
    const now = next.project.sections[0].layouts.find(l => l.autoId === first.autoId);
    assert.notEqual(now.imageId, first.imageId);
    assert.equal(now.start, first.start);
    // Con una foto del jugador en la biblioteca, ya puede salir el cabezón.
    await directStore.saveImage(root, p.id, await jpeg(1600, 1200, '#335577'), { name: 'Lionel Messi', source: { provider: 'bing', query: 'Lionel Messi', license: 'Sin verificar' } });
    const fun = await smart.makeAlternative({ root, directStore, id: p.id, fetcher }, 'foto:cabezon', { who: 'Lionel Messi', sentence: 'x' }, {});
    assert.equal(fun.effect, 'cabezon');
    const sad = await smart.makeAlternative({ root, directStore, id: p.id, fetcher }, 'foto:anime', { who: 'Lionel Messi', sentence: 'Messi lloró' }, {});
    assert.deepEqual([sad.effect, sad.emotion], ['anime', 'triste']);
  } finally { s?.srv.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

// ── Extras: música sugerida, memes en los momentos, narrador grave, pantalla final ─
test('sugerencias de Extras, tono del narrador, mejora de voz y foto de la pantalla final', async () => {
  const suggest = require('../backend/direct-suggest.cjs');
  const narrator = require('../backend/direct-narrator.cjs');
  const render = require('../backend/direct-render.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'extras-'));
  store.ensureRoot(root);
  try {
    const p = directStore.createProject(root, { title: 'Extras' });
    directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · LA FINAL\n\nMessi lloró tras perder la final. Pero al año siguiente ganó el título y levantó la copa como campeón. Fue un golazo. Imagínate, se cayó al celebrar.' });
    const raw = directStore.read(root, p.id);
    raw.sections[0].take = { id: 't', original: 'Tomas/x.webm', duration: 60 };
    directStore.write(root, raw);
    const project = directStore.read(root, p.id);
    const music = suggest.music(project);
    assert.ok(['epica', 'emotiva', 'tension'].includes(music[project.sections[0].id].mood) && music[project.sections[0].id].why, JSON.stringify(music));
    const clips = [{ id: 'c1', kind: 'meme', name: 'Señor llorando triste' }, { id: 'c2', kind: 'meme', name: 'Baile de celebración' }];
    const fun = suggest.fun(project, project.sections[0], { clips, gap: 5 });
    assert.ok(fun.length >= 3, JSON.stringify(fun));
    assert.ok(fun.some(x => x.kind === 'meme' && x.clipId === 'c1'), 'Meme triste en la derrota');
    assert.ok(fun.some(x => x.kind === 'texto' && x.text === '¡GOLAZO!'), 'Reacción de gol');
    for (let i = 1; i < fun.length; i++) assert.ok(fun[i].start > fun[i - 1].start);
    // Narrador cinematográfico: profundidad moderada, velocidad compensada y reverberación.
    assert.equal(project.settings.transitions.tone, 'trailer');
    assert.notEqual(narrator.hashOf('Sección 1', 'grave'), narrator.hashOf('Sección 1', 'documental'));
    assert.equal(narrator.toneOf(project), 'trailer');
    assert.equal(narrator.VOICE.key, 'es_MX-claude-high');
    assert.ok(/asetrate=48000\*0\.92,aresample=48000,atempo=1\.086957/.test(narrator.TONE_FILTER.grave));
    assert.ok(/asetrate=48000\*0\.9,aresample=48000,atempo=1\.111111/.test(narrator.TONE_FILTER.trailer));
    assert.ok(narrator.TONE_FILTER.trailer.includes('equalizer=f=105'));
    assert.ok(narrator.TONE_FILTER.trailer.includes('aecho='));
    assert.equal(narrator.spokenText('Formato Sudamericano Sub-20 2027'), 'Formato Sudamericano Sub veinte, dos mil veintisiete.');
    assert.notEqual(narrator.TONE_FILTER.trailer,narrator.TONE_FILTER.documental);
    // Pantalla final: la foto más grande usada (no las tarjetas).
    const big = await directStore.saveImage(root, p.id, await jpeg(2400, 1600, '#123456'), { name: 'grande', source: { provider: 'bing', license: 'x' } });
    const small = await directStore.saveImage(root, p.id, await jpeg(1000, 800, '#654321'), { name: 'chica', source: { provider: 'bing', license: 'x' } });
    const card = await directStore.saveImage(root, p.id, await jpeg(3000, 2000, '#000000'), { name: 'tarjeta', source: { provider: 'tarjeta', license: 'x' } });
    const pr = directStore.read(root, p.id);
    pr.sections[0].layouts = [big, small, card].map((x, i) => ({ start: i * 10, end: i * 10 + 5, layout: 'B', imageId: x.image.id }));
    directStore.write(root, pr);
    const file = render.endscreenPhoto(root, directStore.read(root, p.id));
    assert.equal(path.basename(file), path.basename(directStore.read(root, p.id).images.find(i => i.id === big.image.id).file));
    const pr2 = directStore.read(root, p.id); pr2.settings.cta.endscreenImage = 'estadio'; directStore.write(root, pr2);
    assert.equal(render.endscreenPhoto(root, directStore.read(root, p.id)), null);
    assert.equal(directStore.read(root, p.id).settings.voice.enhance, true, 'Mejorar la voz viene activado');
    assert.match(require('../backend/editing.cjs').ENHANCE, /deesser/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// ── Tema de la sección: el partido del que hablas, no fotos sueltas ni otros jugadores ─
test('tema de la sección: Enner Valencia y sus 3 goles; fuera Messi y las fotos sin el protagonista', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tema-'));
  fs.mkdirSync(path.join(root, 'Recursos', 'Directos'), { recursive: true });
  try {
    const enner = { id: 'Q1', name: 'Enner Valencia', birth: 1989, aliases: [], teams: [{ name: 'selección de fútbol de Ecuador', national: true, from: 2012 }, { name: 'West Ham United', from: 2014, to: 2017 }] };
    const messi = { id: 'Q2', name: 'Lionel Messi', birth: 1987, aliases: [], teams: [] };
    const wiki = async () => ({ json: async () => ({ query: { pages: { 1: { extract: 'En la Copa Mundial de 2014 marcó dos goles a Honduras. El 15 de octubre de 2021 anotó tres goles en 23 minutos ante Paraguay en las Eliminatorias.' } } } }) });
    const text = 'Enner Valencia hizo historia esa noche. Marcó tres goles en apenas 23 minutos. Argentina ya estaba clasificada.';
    const topic = await ctx.topicOf(root, { title: 'Tres goles en 23 minutos', text, people: { a: enner, b: messi }, fetcher: wiki });
    assert.deepEqual([topic.name, topic.opponent, topic.year, topic.team, topic.source], ['Enner Valencia', 'Paraguay', 2021, 'Ecuador', 'wikipedia'], 'El rival sale de Wikipedia, no de «Argentina» dicha de pasada');
    const list = ctx.moments({ title: 'x', text }, { people: { 'enner valencia': enner }, topic, timeAt: ctx.timeline(text, 30, {}), duration: 30 });
    assert.ok(list.length >= 2 && list.every(m => m.who === 'Enner Valencia'), 'Una selección nunca es el protagonista: ' + list.map(m => m.who));
    assert.match(list[1].query, /Enner Valencia Ecuador vs Paraguay hat-trick 2021/);
    const m = { ...list[1], team: topic.team };
    const R = c => smart.relevance(c, m, [enner, messi]);
    assert.equal(R({ title: 'Messi celebra con Argentina', url: 'https://a.com/messi.jpg' }).ok, false, 'Messi fuera');
    assert.equal(R({ title: 'Valencia CF entrena en Paterna', url: 'https://a.com/valencia-cf.jpg' }).ok, false, '«Valencia» solo no basta (es un club)');
    const strong = R({ title: 'Enner Valencia hat-trick vs Paraguay 2021', url: 'https://a.com/e.jpg' });
    assert.deepEqual([strong.ok, strong.confidence], [true, 'alta']);
    assert.match(strong.why, /Paraguay/);
    const weak = R({ title: 'Enner Valencia con Ecuador', url: 'https://a.com/e2.jpg' });
    assert.deepEqual([weak.ok, weak.confidence], [true, 'media'], 'Foto suelta del jugador: se puede, pero queda «a revisar»');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// ── Varias personas y épocas en una sección; hechos recientes por noticias ──────
test('cada frase con su persona y su época: Nicolau y Gareca en Boca (no de entrenador); la remontada sale de las noticias', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'epoca-'));
  fs.mkdirSync(path.join(root, 'Recursos', 'Directos'), { recursive: true });
  try {
    const enner = { id: 'Q1', name: 'Enner Valencia', birth: 1989, aliases: [], teams: [{ name: 'selección de fútbol de Ecuador', national: true, from: 2012 }, { name: 'Internacional', from: 2022, to: 2025 }] };
    const gareca = { id: 'Q3', name: 'Ricardo Gareca', birth: 1958, aliases: ['El Tigre'], teams: [{ name: 'Club Atlético Boca Juniors', from: 1981, to: 1984 }, { name: 'Club Atlético Vélez Sarsfield', from: 1989, to: 1992 }] };
    const text = 'Enner Valencia le remontó a Racing con tres goles. Rompió dos rachas históricas. La primera era de Miguel Alberto Nicolau, que en 1971 le hizo tres goles a Racing con Boca. La segunda era de Ricardo Gareca, que marcó con Boca en el clásico. Hoy Gareca es entrenador.';
    const rss = async () => ({ ok: true, json: async () => ({}), text: async () => '<rss><item><title>Boca le remontó 3-2 a Racing con un hat-trick de Enner Valencia por la Copa Argentina</title><pubDate>Sun, 27 Sep 2026 23:00:00 GMT</pubDate></item></rss>' });
    const topic = await ctx.topicOf(root, { title: 'Dos rachas históricas rotas', text, people: { a: enner, b: gareca }, fetcher: rss });
    assert.deepEqual([topic.name, topic.team, topic.opponent, topic.year, topic.competition, topic.source], ['Enner Valencia', 'Boca Juniors', 'Racing Club', 2026, 'Copa Argentina', 'noticias'], 'Club del guion (aunque Wikidata no tenga el fichaje) y datos de las noticias');
    const list = ctx.moments({ title: 'x', text }, { people: { 'enner valencia': enner, 'ricardo gareca': gareca }, topic, timeAt: ctx.timeline(text, 40, {}), duration: 40 });
    const by = who => list.filter(m => m.who === who);
    assert.match(by('Enner Valencia')[0].query, /Enner Valencia Boca Juniors vs Racing Club hat-trick 2026/);
    const nico = by('Miguel Alberto Nicolau')[0];
    assert.ok(nico && /Boca Juniors/.test(nico.query) && nico.year === 1971 && nico.era.past, 'Nicolau con nombre completo, Boca y 1971: ' + JSON.stringify(nico));
    const gar = by('Ricardo Gareca');
    assert.deepEqual([gar[0].era.role, gar[0].era.from, gar[0].era.to], ['jugador', 1981, 1984]);
    assert.equal(gar[1].era.role, 'entrenador', 'La frase de hoy es de entrenador');
    const R = c => smart.relevance({ url: 'https://x.com/a.jpg', ...c }, gar[0], [gareca]);
    assert.equal(R({ title: 'Ricardo Gareca, DT de Perú, en conferencia' }).ok, false, 'Fuera las de entrenador');
    assert.equal(R({ title: 'Ricardo Gareca con Perú en 2022' }).ok, false, 'Fuera las de otra época');
    assert.equal(R({ title: 'Ricardo Gareca' }).ok, false, 'Sin club ni época no basta para hace 40 años');
    assert.equal(R({ title: 'Ricardo Gareca Boca Juniors 1983' }).confidence, 'alta');
    const N = c => smart.relevance({ url: 'https://x.com/a.jpg', ...c }, nico, []);
    assert.equal(N({ title: 'Falleció Miguel Alberto Nicolau, defensor de Boca' }).ok, true);
    assert.equal(N({ title: 'Miguel Nicolau en su casa' }).ok, false, 'Otro Nicolau o él de mayor: fuera');
    // Prensa antes que miniaturas de redes.
    const m = { who: 'Ricardo Gareca' };
    assert.ok(smart.score({ title: 'Gareca', url: 'https://img.tycsports.com/a.jpg', width: 1600, height: 1000 }, m) > smart.score({ title: 'Gareca reacción video', url: 'https://p16.tiktokcdn.com/a.jpg', page: 'https://www.tiktok.com/x', width: 1600, height: 1000 }, m));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
