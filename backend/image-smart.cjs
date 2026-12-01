'use strict';
/**
 * 🔎 Búsqueda inteligente de imágenes de una sección.
 *
 * Por cada parte grabada: entiende quién y cuándo (Wikidata + guion), ubica los
 * momentos en la voz, busca en varias fuentes, puntúa (persona, año, tamaño, sin
 * marca de agua, sin repetir), baja la mejor foto grande, la recorta si es muy
 * panorámica o muy alta (recorte por atención: cara/sujeto) y la pone en la pista con
 * su composición y un efecto que va variando. Los demás candidatos quedan para «🔄 Otra».
 */
const Layout = require('../renderer/direct-layout.js');
const intel = require('./direct-intel.cjs');
const auto = require('./direct-auto.cjs');
const sources = require('./image-sources.cjs');
const ctx = require('./image-context.cjs');

const SOFT = ['in', 'out', 'pan', 'pan-r'];
const FANCY = ['pegatina', 'foco', 'marcador', 'periodico', 'polaroid', 'cromo', 'var', 'sale', 'duotono', 'pelicula', 'tinta', 'mosaico', 'lapiz', 'pintura', 'profundidad', 'destacado', 'impacto'];
const DRAWN = ['lapiz', 'pintura'];
const BAD_WORDS = /\b(logo|escudo|crest|badge|vector|clipart|icon|icono|png ?transparent|silhouette|cartoon|drawing|dibujo|fifa ?\d{2}|efootball|pes ?20\d\d|wallpaper ?hd ?4k ?free)\b/i;
const norm = s => Layout.normalize(String(s || '').replace(/[_\-./]+/g, ' ')).replace(/\s+/g, ' ');
const words = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9ñ]+/).filter(Boolean);

/** Efecto que va variando: no repite los dos anteriores, uno llamativo cada ~3 fotos, nunca dos dibujos seguidos. */
function nextEffect(before, rnd = Math.random) {
  const recent = before.slice(-2), last = before.at(-1);
  const gapFancy = before.length - before.map(e => FANCY.includes(e)).lastIndexOf(true) - 1;
  const wantFancy = before.length ? gapFancy >= 2 : rnd() < 0.34;
  let pool = (wantFancy ? FANCY : SOFT).filter(e => !recent.includes(e) && !(DRAWN.includes(last) && DRAWN.includes(e)));
  if (!pool.length) pool = SOFT.filter(e => e !== last);
  return pool[Math.floor(rnd() * pool.length)];
}

/** Puntuación de un candidato para un momento (persona, año, club, evento, tamaño, forma). */
function score(c, m, people = []) {
  const text = words([c.title, c.url, c.page].join(' ')).join(' ');
  const has = w => w && text.includes(words(w).join(' '));
  let s = 0;
  const big = Math.max(c.width || 0, c.height || 0);
  if (big) s += big >= 1600 ? 2 : big >= 1200 ? 1 : big < 800 ? -4 : -1;
  const who = words(m.who);
  const surname = who.at(-1);
  const aliases = (people.find(p => p.name === m.who)?.aliases || []).map(a => words(a).at(-1));
  if (surname && (text.includes(surname) || aliases.some(a => a && text.includes(a)))) s += 3;
  else if (text.length > 12) s -= 2;
  if (m.year) {
    const years = [...text.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(x => Number(x[1]));
    if (years.includes(m.year)) s += 2;
    else if (years.some(y => Math.abs(y - m.year) <= 1)) s += 1;
    else if (years.length) s -= 2;
  }
  if (m.club && has(m.club.split(' ').slice(-1)[0])) s += 1;
  for (const ev of m.events || []) if (has(ev)) s += 1;
  if (BAD_WORDS.test([c.title, c.url].join(' '))) s -= 4;
  const r = c.width && c.height ? c.width / c.height : 1.5;
  if (r > 3 || r < 0.33) s -= 2;
  if (c.engine === 'commons' && m.year && !text.includes(String(m.year))) s -= 1; // Commons acierta persona, no siempre la época
  return s + (c.agree || 0);
}

/** Huella perceptual (dHash 64 bits) para no repetir la misma foto aunque cambie de tamaño. */
async function dhash(buffer) {
  const sharp = require('sharp');
  const px = await sharp(buffer).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
  return BigInt('0b' + bits).toString(16).padStart(16, '0');
}
const distance = (a, b) => { if (!a || !b) return 64; let x = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

/** Baja un candidato y comprueba que es una foto real y grande. */
async function download(c, { fetcher, min = 1600 } = {}) {
  const sharp = require('sharp');
  const res = await fetcher(c.url, { headers: { Referer: c.page || new URL(c.url).origin + '/', Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } });
  if (!res.ok) throw Error('HTTP ' + res.status);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 15000) throw Error('Muy pequeña');
  const meta = await sharp(buffer, { limitInputPixels: 120e6 }).metadata();
  if (!meta.width || !meta.height) throw Error('No es una imagen');
  const big = Math.max(meta.width, meta.height);
  if (big < Math.min(min, 1000)) throw Error('Pequeña (' + meta.width + '×' + meta.height + ')');
  return { buffer, width: meta.width, height: meta.height, big, hash: await dhash(buffer) };
}

/**
 * Recorte inteligente: solo si la foto es muy panorámica (> 2:1) o muy alta (< 1:2).
 * Usa la estrategia «attention» de sharp (zonas con piel, contraste y color: la cara/jugador).
 */
async function smartCrop(buffer, width, height) {
  const r = width / height;
  const target = r > 2 ? 16 / 9 : r < 0.5 ? 9 / 16 : null;
  if (!target) return null;
  const sharp = require('sharp');
  const W = target > 1 ? 800 : Math.round(800 * target), H = target > 1 ? Math.round(800 / target) : 800;
  const { info } = await sharp(buffer).resize(W, H, { fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
  const scale = Math.max(W / width, H / height);
  const x = Math.abs(info.cropOffsetLeft || 0) / (width * scale), y = Math.abs(info.cropOffsetTop || 0) / (height * scale);
  return Layout.cropOf({ x, y, w: W / (width * scale), h: H / (height * scale) });
}

/** Une los resultados de varias búsquedas, premia las fotos que salen en varios buscadores. */
function merge(lists) {
  const byKey = new Map();
  for (const list of lists) for (const c of list) {
    const key = (c.url.split('?')[0].split('/').pop() || c.url).toLowerCase();
    const prev = byKey.get(key);
    if (prev) { prev.agree = Math.min(2, (prev.agree || 0) + 1); if ((c.width || 0) > (prev.width || 0)) Object.assign(prev, { url: c.url, width: c.width, height: c.height }); }
    else byKey.set(key, { ...c });
  }
  return [...byKey.values()];
}

/**
 * Busca, baja y ubica las fotos de toda una sección (todas sus partes grabadas).
 * deps: { root, directStore, media, fetcher, searchFn, send, signal }
 */
async function fillSection(deps, { id, groupKey, sectionId }) {
  const { root, directStore, media } = deps;
  const fetcher = deps.fetcher || sources.browserFetch();
  const searchFn = deps.searchFn || ((q, o) => sources.search(q, { fetcher, ...o }));
  const send = deps.send || (() => {});
  let project = directStore.read(root, id);
  const target = project.sections.find(s => s.id === sectionId);
  const key = groupKey || target?.group || sectionId;
  const parts = project.sections.filter(s => s.take && (s.id === key || s.group === key || s.id === sectionId || (target?.group && s.group === target.group)));
  if (!parts.length) throw Error('Graba esta sección antes de buscar imágenes');
  // Personas de todo el guion de la sección (+ título del proyecto) en Wikidata.
  const names = new Map();
  for (const e of intel.entities([project.title, ...parts.map(p => p.title + '. ' + p.text)].join('. '))) if (['jugador', 'entrenador', 'nombre', 'club'].includes(e.type)) names.set(Layout.normalize(e.name), e.name);
  const people = {};
  for (const [k, name] of [...names].slice(0, 12)) { const r = await ctx.resolve(root, name, { fetcher }); if (r) people[k] = r; }
  const base = Object.values(people).find(p => p.birth && (project.title || '').toLowerCase().includes(p.name.split(' ').at(-1).toLowerCase())) || Object.values(people).find(p => p.birth) || null;
  const known = new Set(project.images.map(i => i.source?.hash).filter(Boolean));
  const usedUrls = new Set(project.images.map(i => i.source?.url).filter(Boolean));
  const notes = [], placed = [];
  let effects = [];
  for (const [pi, part] of parts.entries()) {
    send({ stage: 'Buscando fotos · ' + (part.title || 'parte ' + (pi + 1)), percent: Math.round(100 * pi / parts.length) });
    // Pausas de la toma (para repartir el guion solo sobre lo hablado).
    let pauses = [];
    try {
      const file = directStore.resolveFile(root, id, part.take.master || part.take.original);
      const levels = await media.levels(file, { seconds: part.take.duration + 1, perSecond: 100 });
      pauses = auto.voiceCuts(levels, 100, part.take.duration, { mode: 'normal' });
    } catch {}
    const duration = part.take.duration;
    const timeAt = ctx.timeline(part.text, duration, { prompter: part.take.prompter, pauses });
    const list = ctx.moments(part, { people, base, timeAt, duration });
    const manual = (part.layouts || []).filter(l => l.imageId && Layout.usesImage(l.layout) && !l.autoId);
    const kept = Layout.kept(part.cuts, duration);
    const chosen = ctx.place(list, { duration, kept, busy: manual.map(l => ({ start: l.start, end: l.end })) });
    if (!chosen.length) { notes.push('Sin momentos con foto en «' + (part.title || '') + '»'); continue; }
    const autoList = [];
    const layouts = (part.layouts || []).filter(l => !l.autoId); // lo de una búsqueda anterior se reemplaza
    effects = layouts.filter(l => l.imageId).map(l => l.effect);
    for (const m of chosen) {
      const queries = [m.query, [m.who, m.year].filter(Boolean).join(' '), m.who].filter((q, i, a) => q && a.indexOf(q) === i);
      const lists = [];
      for (const q of queries) {
        const r = await searchFn(q, { want: 24 });
        lists.push(r.results);
        for (const p of r.problems || []) if (p.captcha) notes.push('captcha:' + p.engine + ':' + p.url);
        if (r.results.length >= 18) break;
      }
      const cands = merge(lists).filter(c => !usedUrls.has(c.url)).map(c => ({ ...c, score: score(c, m, Object.values(people)) })).sort((a, b) => b.score - a.score).slice(0, 14);
      let got = null, tried = 0;
      for (const c of cands) {
        if (tried >= 6) break;
        tried++;
        try {
          const d = await download(c, { fetcher });
          if ([...known].some(h => distance(h, d.hash) <= 6)) continue;
          if (!got || (got.d.big < 1600 && d.big > got.d.big)) got = { c, d };
          if (d.big >= 1600) break;
        } catch {}
      }
      const autoId = 'ai' + Math.random().toString(36).slice(2, 10);
      if (!got) { notes.push('Sin foto para «' + m.query + '»'); autoList.push({ id: autoId, start: m.start, end: m.end, query: m.query, sentence: m.sentence, candidates: cands.slice(0, 10), imageId: null }); continue; }
      known.add(got.d.hash); usedUrls.add(got.c.url);
      const saved = await directStore.saveImage(root, id, got.d.buffer, { name: (m.who + (m.year ? ' ' + m.year : '')).slice(0, 120),
        source: { provider: got.c.engine, title: got.c.title, pageUrl: got.c.page, url: got.c.url, license: 'Sin verificar', attribution: '', query: m.query, year: m.year, hash: got.d.hash } });
      const image = saved.image;
      const crop = await smartCrop(got.d.buffer, image.width, image.height).catch(() => null);
      if (crop) directStore.setImageCrop(root, { id, imageId: image.id, crop });
      const fam = Layout.familyOf(Layout.cropRatio(image.width, image.height, crop));
      const options = Layout.FAMILIES[fam];
      const prevLayout = layouts.filter(l => l.imageId).at(-1)?.layout;
      const layout = options.find(o => o !== prevLayout) || options[0];
      const effect = nextEffect(effects);
      effects.push(effect);
      layouts.push({ start: m.start, end: m.end, layout, side: Math.random() < 0.5 ? 'left' : 'right', corner: 'br', scale: 1, imageId: image.id, effect, intensity: 'normal', source: 'auto', reason: m.sentence.slice(0, 150), autoId });
      autoList.push({ id: autoId, start: m.start, end: m.end, query: m.query, sentence: m.sentence, who: m.who, year: m.year, imageId: image.id, candidates: cands.filter(c => c.url !== got.c.url).slice(0, 10) });
      placed.push({ part: part.id, query: m.query, start: m.start, engine: got.c.engine, size: got.d.width + '×' + got.d.height });
      project = directStore.read(root, id);
      if (!project.sections.find(s => s.id === part.id).imageIds.includes(image.id)) {
        const p = project.sections.find(s => s.id === part.id); p.imageIds.push(image.id); directStore.write(root, project);
      }
    }
    directStore.updateSection(root, { id, sectionId: part.id, patch: { layouts } });
    directStore.setAutoImages(root, { id, sectionId: part.id, list: autoList });
  }
  send({ stage: 'Fotos listas', percent: 100 });
  return { project: directStore.read(root, id), placed, notes: [...new Set(notes)], people: Object.values(people).map(p => ({ name: p.name, birth: p.birth })) };
}

/** «🔄 Otra»: cambia la foto de un momento por el siguiente mejor candidato (mismo tiempo). */
async function another(deps, { id, sectionId, autoId }) {
  const { root, directStore } = deps;
  const fetcher = deps.fetcher || sources.browserFetch();
  let project = directStore.read(root, id);
  const part = project.sections.find(s => s.id === sectionId);
  const item = (part?.autoImages || []).find(a => a.id === autoId);
  if (!item) throw Error('Esta foto no viene de la búsqueda inteligente');
  const known = new Set(project.images.map(i => i.source?.hash).filter(Boolean));
  while (item.candidates.length) {
    const c = item.candidates.shift();
    try {
      const d = await download(c, { fetcher });
      if ([...known].some(h => distance(h, d.hash) <= 6)) continue;
      const saved = await directStore.saveImage(root, id, d.buffer, { name: (item.who || item.query).slice(0, 120),
        source: { provider: c.engine, title: c.title, pageUrl: c.page, url: c.url, license: 'Sin verificar', attribution: '', query: item.query, year: item.year, hash: d.hash } });
      const crop = await smartCrop(d.buffer, saved.image.width, saved.image.height).catch(() => null);
      if (crop) directStore.setImageCrop(root, { id, imageId: saved.image.id, crop });
      project = directStore.read(root, id);
      const sec = project.sections.find(s => s.id === sectionId);
      if (!sec.imageIds.includes(saved.image.id)) sec.imageIds.push(saved.image.id);
      directStore.write(root, project);
      const fam = Layout.familyOf(Layout.cropRatio(saved.image.width, saved.image.height, crop));
      const layouts = sec.layouts.map(l => l.autoId === autoId ? { ...l, imageId: saved.image.id, crop: null, layout: Layout.familyOfLayout(l.layout) === fam ? l.layout : Layout.FAMILIES[fam][0] } : l);
      directStore.updateSection(root, { id, sectionId, patch: { layouts } });
      item.imageId = saved.image.id;
      directStore.setAutoImages(root, { id, sectionId, list: directStore.read(root, id).sections.find(s => s.id === sectionId).autoImages.map(a => a.id === autoId ? item : a) });
      return { project: directStore.read(root, id), image: saved.image };
    } catch {}
  }
  directStore.setAutoImages(root, { id, sectionId, list: part.autoImages.map(a => a.id === autoId ? item : a) });
  throw Error('No quedan más fotos para este momento: busca a mano o vuelve a buscar la sección');
}

module.exports = { fillSection, another, score, merge, dhash, distance, smartCrop, download, nextEffect };
