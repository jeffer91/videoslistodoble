'use strict';
/** IA del editor: proveedores gratis con respaldo, director, ojo, transcripción, cerebro, banco y cierre. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const store = require('../backend/store.cjs');
const directStore = require('../backend/direct-store.cjs');
const editorAI = require('../backend/editor-ai.cjs');
const editorBrain = require('../backend/editor-brain.cjs');
const extras = require('../backend/editor-extras.cjs');
const ctx = require('../backend/image-context.cjs');
const smart = require('../backend/image-smart.cjs');
const sources = require('../backend/image-sources.cjs');

const tmp = name => { const d = fs.mkdtempSync(path.join(os.tmpdir(), name)); fs.mkdirSync(path.join(d, 'Recursos', 'Directos'), { recursive: true }); return d; };
const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });

/** Internet falso de las IAs: Gemini (lista de modelos + respuesta) y Groq. */
function fakeAI({ geminiLimit = false, plan, judge = { index: 1, why: 'es él con Boca' } } = {}) {
  const calls = [];
  const fetcher = async (url, opts = {}) => {
    calls.push(url.replace(/key=[^&]+/, 'key=…'));
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (/generativelanguage.*\/models\?/.test(url)) return json({ models: [{ name: 'models/gemini-9.0-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-9.0-flash-preview-tts', supportedGenerationMethods: ['generateContent'] }] });
    if (/generateContent/.test(url)) {
      if (geminiLimit) return json({ error: 'quota' }, 429);
      const images = body.contents[0].parts.filter(p => p.inline_data).length;
      const out = images ? judge : /Responde solo este JSON/i.test(body.contents[0].parts[0].text) ? { ok: true } : /ENGANCHE/.test(body.contents[0].parts[0].text) ? { frase: 'Nadie lo vio venir', texto: '3 goles en 23 minutos' } : plan;
      return json({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(out) + '\n```' }] } }] });
    }
    if (/api\.groq\.com.*\/models$/.test(url)) return json({ data: [{ id: 'llama-3.3-70b-versatile' }, { id: 'qwen/qwen3.6-27b' }] });
    if (/api\.groq\.com.*chat\/completions/.test(url)) {
      const vision = Array.isArray(body.messages[0].content);
      return json({ choices: [{ message: { content: JSON.stringify(vision ? judge : /Responde solo este JSON/.test(body.messages[0].content) ? { ok: true } : plan) } }] });
    }
    return json({ error: 'no' }, 404);
  };
  return { fetcher, calls };
}

test('IA gratis: Gemini elige su modelo flash; si llega al límite, responde Groq', async () => {
  const root = tmp('ia-');
  try {
    const plan = { momentos: [{ start: 2, end: 8, kind: 'foto', who: 'Ricardo Gareca', role: 'jugador', club: 'Boca Juniors', years: '1981-1984', query: 'Ricardo Gareca Boca Juniors 1983', sound: 'whoosh' }] };
    const a = fakeAI({ plan });
    const ai = editorAI.create(root, null, { fetcher: a.fetcher });
    assert.equal(ai.available(), false, 'Sin claves no hay IA (la app sigue con reglas)');
    ai.setKey('gemini', 'g-123');
    assert.equal((await ai.test('gemini')).ok, true);
    assert.equal(ai.status().gemini.model, 'gemini-9.0-flash', 'Elige el flash estable, no el de voz');
    const r = await ai.plan({ project: { title: 'X' }, section: { title: 'Rachas', take: { duration: 30 } }, lines: [{ start: 0, end: 5, text: 'Gareca marcó con Boca' }] });
    assert.equal(r.provider, 'gemini');
    assert.deepEqual([r.moments[0].who, r.moments[0].role, r.moments[0].club], ['Ricardo Gareca', 'jugador', 'Boca Juniors']);
    const b = fakeAI({ plan, geminiLimit: true });
    const ai2 = editorAI.create(root, null, { fetcher: b.fetcher });
    ai2.setKey('gemini', 'g'); ai2.setKey('groq', 'q');
    const r2 = await ai2.plan({ project: { title: 'X' }, section: { title: 'R', take: { duration: 30 } }, lines: [] });
    assert.equal(r2.provider, 'groq', 'Respaldo automático');
    const j = await ai2.judge({ moment: { who: 'Ricardo Gareca', club: 'Boca', role: 'jugador' }, thumbs: [Buffer.from('a'), Buffer.from('b')] });
    assert.deepEqual([j.index, j.provider], [1, 'groq']);
    assert.deepEqual(editorAI.parseJson('texto {"a": 1} más'), { a: 1 });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('transcripción: el guion toma los tiempos reales (lo improvisado no estorba)', () => {
  const text = 'Enner Valencia rompió dos rachas. La primera era de Nicolau en 1971.';
  const words = [['Bueno', 0, 0.4], ['amigos', 0.4, 0.8], ['Enner', 3, 3.3], ['Valencia', 3.3, 3.8], ['rompió', 3.8, 4.2], ['dos', 4.2, 4.4], ['rachas.', 4.4, 5], ['La', 9, 9.2], ['primera', 9.2, 9.6], ['era', 9.6, 9.8], ['de', 9.8, 9.9], ['Nicolao', 9.9, 10.5], ['en', 10.5, 10.6], ['1971.', 10.6, 11.4]].map(([t, s, e]) => ({ text: t, start: s, end: e }));
  const at = ctx.timelineFromWords(text, words);
  assert.ok(Math.abs(at(0) - 3) < 0.01, 'Empieza cuando dices «Enner», no al inicio de la toma');
  assert.ok(Math.abs(at(text.indexOf('Nicolau')) - 9.9) < 0.3, 'Nicolau ≈ 9,9 s aunque Whisper escriba «Nicolao»: ' + at(text.indexOf('Nicolau')));
  const lines = ctx.linesFromWords(words);
  assert.ok(lines.length >= 2 && lines[1].text.startsWith('Enner'));
});

test('cerebro: aprende fuentes, efectos, duración y ritmo; banco de fotos por jugador y época', async () => {
  const root = tmp('brain-');
  try {
    const b = editorBrain.create(root);
    for (let i = 0; i < 3; i++) b.record({ type: 'pick', url: 'https://www.tycsports.com/nota' });
    b.record({ type: 'reject', url: 'https://www.tiktok.com/@x' });
    b.record({ type: 'reject', url: 'https://www.tiktok.com/@y' });
    assert.ok(b.sourceBonus('https://img.tycsports.com/a.jpg') > 0 && b.sourceBonus('https://www.tiktok.com/z') < 0);
    for (let i = 0; i < 3; i++) b.record({ type: 'effect', from: 'confeti', to: 'in' });
    assert.ok(b.effectWeight('confeti') < b.effectWeight('in'), 'Lo que siempre cambias sale menos');
    for (const l of [4, 4.5, 4.2, 4.8, 4.4, 4.6]) b.record({ type: 'length', length: l });
    assert.ok(b.photoLength() < 5);
    const img = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#123' } }).jpeg().toBuffer();
    b.bankAdd({ who: 'Ricardo Gareca', club: 'Boca Juniors', year: 1983, role: 'jugador', buffer: img });
    assert.equal(b.bankFind({ who: 'Ricardo Gareca', club: 'Boca Juniors', from: 1981, to: 1984, role: 'jugador' }).length, 1);
    assert.equal(b.bankFind({ who: 'Ricardo Gareca', role: 'entrenador', year: 2022 }).length, 0, 'Otra época: no');
    const r0 = b.rhythm();
    b.learnRetention('v1', [[0, 1], [0.3, 0.95], [0.4, 0.7], [0.6, 0.66], [0.7, 0.5]], [{ start: 0, end: 30, type: 'foto' }, { start: 30, end: 100, type: 'quieto' }], 100);
    assert.equal(b.rhythm(),r0,'Una muestra sin vistas no cambia el ritmo');
    assert.equal(b.summary().videosLearned,1);
    const curve=[[0,1],[0.25,0.99],[0.4,0.7],[0.6,0.66],[0.7,0.5]], timeline=[{start:0,end:30,type:'foto'},{start:30,end:100,type:'camara'}];
    for(const id of ['v2','v3','v4'])b.learnRetention(id,curve,timeline,100,150);
    assert.ok(b.rhythm()<r0,'Tres videos con suficientes vistas permiten ajuste conservador');
    b.learnRetention('v4',curve,timeline,100,200);
    assert.equal(b.summary().videosLearned,4,'Volver a sincronizar no duplica un video');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('búsqueda con transcripción + plan de la IA: fotos donde dice la IA, rótulo de dato, redoble y zooms en huecos', { timeout: 120000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-'));
  store.ensureRoot(root);
  try {
    const plan = { momentos: [
      { start: 1, end: 7, kind: 'foto', who: 'Ricardo Gareca', role: 'jugador', club: 'Boca Juniors', years: '1981-1984', query: 'Ricardo Gareca Boca 1983', sound: 'whoosh' },
      { start: 14, end: 17, kind: 'dato', text: '3 goles en 23 minutos' },
      { start: 20, end: 26, kind: 'camara' }] };
    const a = fakeAI({ plan, judge: { index: 0, why: 'Gareca joven con Boca' } });
    const jpg = await sharp({ create: { width: 2000, height: 1300, channels: 3, background: '#224488' } }).jpeg().toBuffer();
    const web = async (url, opts) => {
      if (/bing\.com\/images/.test(url)) return { ok: true, status: 200, text: async () => ['Ricardo Gareca Boca Juniors 1983', 'Ricardo Gareca DT de Perú conferencia'].map((t, i) => '<a m="' + JSON.stringify({ murl: 'https://img.ole.com.ar/g' + i + '.jpg', purl: 'https://www.ole.com.ar/n' + i, t }).replace(/"/g, '&quot;') + '"></a>').join('') };
      if (/ole\.com\.ar\/g\d\.jpg/.test(url)) return { ok: true, status: 200, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => jpg };
      if (/wikidata|wikipedia|news\.google/.test(url)) return json({ search: [], query: { pages: {} } });
      return a.fetcher(url, opts);
    };
    const ai = editorAI.create(root, null, { fetcher: a.fetcher });
    ai.setKey('gemini', 'g');
    const brain = editorBrain.create(root);
    const p = directStore.createProject(root, { title: 'Dos rachas' });
    directStore.importScript(root, { id: p.id, text: 'SECCIÓN 01 · RACHAS\n\nRicardo Gareca marcó con Boca en los ochenta. Y entonces llegó Valencia. Hizo 3 goles en 23 minutos. Creo que es lo mejor del año.' });
    const raw = directStore.read(root, p.id);
    raw.sections[0].take = { id: 't1', original: 'Tomas/x.webm', duration: 40 };
    directStore.write(root, raw);
    const words = 'Ricardo Gareca marcó con Boca en los ochenta. Y entonces llegó Valencia. Hizo 3 goles en 23 minutos. Creo que es lo mejor del año.'.split(' ').map((w, i) => ({ text: w, start: 1 + i * 1.1, end: 1.9 + i * 1.1 }));
    const r = await smart.fillSection({ root, directStore, media: { levels: async () => { throw Error('x'); } }, fetcher: web, searchFn: (q, o) => sources.search(q, { fetcher: web, order: ['bing'], ...o }),
      ai, brain, transcribe: async () => words }, { id: p.id, sectionId: raw.sections[0].id });
    assert.equal(r.timing, 'transcripción');
    assert.equal(r.ai, 'gemini');
    const sec = r.project.sections[0];
    const photo = sec.layouts.find(l => l.autoId);
    assert.ok(photo && Math.abs(photo.start - 1) < 0.01, 'La foto va donde dijo la IA');
    const img = r.project.images.find(i => i.id === photo.imageId);
    assert.match(img.source.title, /Boca Juniors 1983/, 'El ojo de la IA y la época eligen a Gareca jugador');
    const datoCard = sec.layouts.find(l => l.rhythm && l.imageId && r.project.images.find(i => i.id === l.imageId)?.source?.kind === 'dato');
    assert.ok(datoCard && datoCard.layout === 'S1', 'El dato recompone la pantalla (tú a un lado, la tarjeta en el hueco), no tapa tu cara');
    assert.ok(!sec.layouts.some(l => l !== datoCard && l.imageId && l.start < datoCard.end - 0.15 && l.end > datoCard.start + 0.15), 'No pisa otra foto');
    assert.ok(sec.reactions.some(x => x.trigger === 'orquesta-dato' && x.sound === 'dato'), 'Con su sonido');
    assert.ok(sec.reactions.some(x => x.trigger === 'tension' && x.sound === 'redoble'), 'Redoble antes de «Y entonces»');
    assert.ok(sec.layouts.some(l => l.rhythm && l.layout === 'A'), 'Zoom a la cara en los huecos largos');
    // Revisión, enganche y miniaturas.
    const rev = extras.review(r.project);
    assert.ok(rev.items.some(x => /falta aprobar/.test(x.text)));
    const hook = await extras.hook(r.project, ai);
    assert.equal(hook.text, '3 GOLES EN 23 MINUTOS');
    const applied = extras.applyHook(r.project, hook);
    assert.ok(applied.patch.reactions.some(x => x.trigger === 'enganche'));
    const thumbs = await extras.thumbnails(root, r.project, { media: null, text: hook.text, resolve: f => directStore.resolveFile(root, p.id, f) });
    assert.equal(thumbs.length, 3);
    const meta = await sharp(path.join(root, 'Recursos', 'Directos', 'Miniaturas', thumbs[0])).metadata();
    assert.deepEqual([meta.width, meta.height], [1280, 720]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('catálogo de memes automático (GIPHY falso): se llena solo, elige por la frase, no repite y anota lo que falta', async () => {
  const root = tmp('memes-');
  try {
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(5000, 1)]);
    let calls = 0;
    const fetcher = async url => {
      calls++;
      if (/api\.giphy\.com/.test(url)) {
        const q = new URL(url).searchParams.get('q');
        if (/var disallowed/.test(q)) return json({ data: [] });
        return json({ data: [1, 2].map(i => ({ id: q.replace(/\W/g, '') + i + (/stickers/.test(url) ? 's' : 'g'), title: q + ' ' + i, url: 'https://giphy.com/x', images: { original: { url: 'https://media.giphy.com/' + i + '.gif' } } })) });
      }
      if (/media\.giphy\.com/.test(url)) return { ok: true, arrayBuffer: async () => gif };
      return json({}, 404);
    };
    const catalog = require('../backend/meme-catalog.cjs');
    const m = catalog.create(root, { keyOf: k => k === 'giphy' ? 'k' : '', fetcher });
    const r = await m.fill({ batch: 3 });
    assert.ok(r.added >= 3 && m.summary().items >= 3, 'Se llenó solo: ' + JSON.stringify(r));
    assert.equal(m.situationFor('Falló un penal en el último minuto').name, 'falla un penal');
    const a = await m.pick({ sentence: 'Falló un gol increíble, qué papelón' });
    const b = await m.pick({ sentence: 'Falló un gol increíble otra vez' });
    assert.ok(a && b && a.id !== b.id, 'No repite el mismo meme seguido');
    assert.ok(fs.existsSync(a.path));
    const none = await m.pick({ sentence: 'El VAR anula el gol' });
    assert.equal(none, null);
    assert.ok(m.summary().wishes.includes('el VAR anula'), 'Anota el meme que falta');
    assert.ok(calls > 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('foto del partido: vale sin el jugador si nombra a los dos equipos', () => {
  const m = { kind: 'partido', team: 'Boca Juniors', opponent: 'Racing Club', competition: 'Copa Argentina', year: 2026 };
  assert.equal(smart.relevance({ title: 'Boca vs Racing: la remontada en la Copa Argentina 2026', url: 'https://x.com/a.jpg' }, m).confidence, 'alta');
  assert.equal(smart.relevance({ title: 'Boca entrena en Ezeiza', url: 'https://x.com/b.jpg' }, m).ok, false);
});
