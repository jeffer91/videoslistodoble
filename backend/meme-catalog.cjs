'use strict';
/**
 * Catálogo de memes automático: la app busca, baja y guarda sola (GIPHY o Klipy con tu clave gratis).
 *
 *  - SITUATIONS: situaciones típicas de un video de fútbol, con su emoción y palabras de búsqueda.
 *  - fill(): en segundo plano llena el catálogo (pocas llamadas: respeta el límite gratis).
 *  - pick(): el orquestador pide un meme para una emoción/situación; si no hay, lo busca y lo guarda.
 * Prioriza stickers y GIFs cortos sin audio (menos riesgo de reclamos). Todo queda en Recursos/Directos/Memes.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const SITUATIONS = [
  ['falla un gol increíble', 'risa', 'missed goal fail'], ['falla un penal', 'risa', 'penalty miss'], ['el arquero se come un gol', 'risa', 'goalkeeper fail'],
  ['golazo', 'feliz', 'goal celebration'], ['gol en el último minuto', 'sorpresa', 'last minute goal'], ['remontada', 'sorpresa', 'comeback celebration'],
  ['hat-trick', 'feliz', 'hat trick celebration'], ['récord histórico', 'sorpresa', 'mind blown'], ['nadie lo esperaba', 'sorpresa', 'shocked surprised'],
  ['no puede ser', 'sorpresa', 'no way shocked'], ['qué está pasando', 'duda', 'confused what'], ['hace cuentas', 'duda', 'math confused calculating'],
  ['el rival se burla', 'risa', 'laughing at you'], ['silencia al estadio', 'feliz', 'shh silence celebration'], ['hinchas lloran', 'triste', 'fans crying'],
  ['derrota dolorosa', 'triste', 'sad crying'], ['eliminados', 'triste', 'eliminated sad'], ['descenso', 'triste', 'devastated'],
  ['tarjeta roja', 'enojado', 'red card angry'], ['pelea en la cancha', 'enojado', 'fight angry'], ['el VAR anula', 'enojado', 'var disallowed'],
  ['el árbitro se equivoca', 'enojado', 'referee angry'], ['polémica', 'enojado', 'drama tea'], ['el técnico desesperado', 'enojado', 'coach frustrated'],
  ['el mejor de la historia', 'amor', 'goat greatest'], ['ídolo', 'amor', 'king crown'], ['la afición lo ama', 'amor', 'love heart fans'],
  ['campeones', 'feliz', 'champions trophy celebration'], ['levanta la copa', 'feliz', 'lifting trophy'], ['fiesta en el vestuario', 'feliz', 'party dance'],
  ['baile de celebración', 'feliz', 'dance celebration'], ['aplausos', 'feliz', 'applause clapping'], ['respeto', 'amor', 'respect salute'],
  ['tensión', 'duda', 'nervous waiting'], ['nervios en los penales', 'duda', 'nervous nail biting'], ['suspenso', 'duda', 'suspense drumroll'],
  ['palomitas viendo el drama', 'risa', 'popcorn watching drama'], ['me lo dijo un pajarito', 'duda', 'thinking hmm'], ['facepalm', 'enojado', 'facepalm'],
  ['qué vergüenza', 'risa', 'embarrassed cringe'], ['ridículo', 'risa', 'clown'], ['se cae solo', 'risa', 'fall fail'],
  ['velocidad', 'sorpresa', 'speed fast running'], ['fuerza', 'feliz', 'strong flex'], ['inteligencia táctica', 'duda', 'big brain'],
  ['fichaje bomba', 'sorpresa', 'breaking news shock'], ['millones', 'sorpresa', 'money rain'], ['se va del club', 'triste', 'goodbye leaving'],
  ['regresa al club', 'feliz', 'welcome back'], ['lesión', 'triste', 'injury pain'], ['vuelve de la lesión', 'feliz', 'comeback strong'],
  ['clásico', 'enojado', 'rivalry'], ['goleada', 'sorpresa', 'destroyed'], ['humillación', 'risa', 'humiliated'],
  ['el que no salta', 'feliz', 'jumping crowd'], ['ok perfecto', 'feliz', 'ok perfect'], ['espera un momento', 'duda', 'wait a minute'],
  ['la verdad incómoda', 'duda', 'awkward truth'], ['emocionado', 'amor', 'emotional tears joy'], ['frío total', 'sorpresa', 'ice cold'],
  ['en llamas', 'feliz', 'on fire'], ['imparable', 'feliz', 'unstoppable'], ['nostalgia', 'triste', 'nostalgia old times'],
  ['mirada intensa', 'duda', 'stare intense'], ['ni lo intentes', 'risa', 'nope'], ['victoria', 'feliz', 'victory'], ['alarma', 'sorpresa', 'alarm alert']
].map(([name, emotion, query]) => ({ name, emotion, query }));

const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function create(root, { keyOf = () => '', fetcher = (...a) => fetch(...a) } = {}) {
  const dir = path.join(root, 'Recursos', 'Directos', 'Memes');
  const file = path.join(dir, 'catalogo.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { items: [], used: [], wishes: [], blocked: [], filledAt: null, cursor: 0 }; } };
  const write = c => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(c, null, 1)); };
  const provider = () => keyOf('giphy') ? 'giphy' : keyOf('klipy') ? 'klipy' : null;

  /** Busca en el proveedor conectado: stickers/GIFs cortos (MP4 sin audio cuando hay). */
  async function search(query, { limit = 6 } = {}) {
    const p = provider();
    if (!p) return [];
    if (p === 'giphy') {
      const out = [];
      for (const kind of ['stickers', 'gifs']) {
        const r = await fetcher('https://api.giphy.com/v1/' + kind + '/search?api_key=' + encodeURIComponent(keyOf('giphy')) + '&q=' + encodeURIComponent(query) + '&limit=' + limit + '&rating=pg-13&lang=es');
        if (r.status === 429) throw Object.assign(Error('GIPHY: límite de la hora'), { limit: true });
        if (!r.ok) throw Error('GIPHY: ' + r.status);
        for (const g of (await r.json()).data || []) {
          const im = g.images || {};
          const mp4 = im.original_mp4?.mp4 || im.fixed_height?.mp4;
          const url = kind === 'stickers' ? im.original?.url : mp4 || im.original?.url;
          if (url) out.push({ id: 'giphy-' + g.id, url, ext: /\.mp4/.test(url) ? 'mp4' : 'gif', title: g.title || query, page: g.url || '', provider: 'giphy', sticker: kind === 'stickers', attribution: 'Powered by GIPHY' });
        }
      }
      return out;
    }
    const r = await fetcher('https://api.klipy.com/api/v1/' + encodeURIComponent(keyOf('klipy')) + '/gifs/search?q=' + encodeURIComponent(query) + '&per_page=' + limit + '&locale=es');
    if (r.status === 429) throw Object.assign(Error('Klipy: límite'), { limit: true });
    if (!r.ok) throw Error('Klipy: ' + r.status);
    const data = await r.json();
    return ((data.data?.data || data.data || [])).map(g => {
      const f = g.file?.hd || g.file?.md || g.file || {};
      const url = f.mp4?.url || f.gif?.url || f.webp?.url;
      return url ? { id: 'klipy-' + (g.id || g.slug), url, ext: /\.mp4/.test(url) ? 'mp4' : /\.webp/.test(url) ? 'webp' : 'gif', title: g.title || query, page: '', provider: 'klipy', sticker: false, attribution: 'KLIPY' } : null;
    }).filter(Boolean);
  }

  /** Baja y guarda un resultado en el catálogo con sus etiquetas. */
  async function save(hit, situation) {
    const c = read();
    if (c.items.some(x => x.id === hit.id) || c.blocked.includes(hit.id)) return c.items.find(x => x.id === hit.id) || null;
    const res = await fetcher(hit.url);
    if (!res.ok) throw Error('No se pudo bajar el meme');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2000 || buf.length > 15 * 1024 * 1024) return null;
    const name = createHash('sha1').update(buf).digest('hex').slice(0, 16) + '.' + hit.ext;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), buf);
    const item = { id: hit.id, file: name, title: String(hit.title).slice(0, 120), situation: situation.name, emotion: situation.emotion, tags: [situation.name, situation.emotion, ...String(hit.title).toLowerCase().split(/\W+/).filter(w => w.length > 3).slice(0, 6)],
      provider: hit.provider, page: hit.page, sticker: hit.sticker, attribution: hit.attribution, added: new Date().toISOString(), uses: 0 };
    const fresh = read();
    fresh.items.push(item);
    write(fresh);
    return item;
  }

  /** Llena el catálogo en segundo plano: 2 memes por situación, pocas llamadas por tanda. */
  async function fill({ batch = 12, onProgress = () => {} } = {}) {
    if (!provider()) return { added: 0, reason: 'sin conexión' };
    const c = read();
    let added = 0;
    for (let k = 0; k < batch && c.cursor < SITUATIONS.length; k++, c.cursor++) {
      const s = SITUATIONS[c.cursor];
      if (read().items.filter(x => x.situation === s.name).length >= 2) continue;
      try {
        for (const hit of (await search(s.query, { limit: 3 })).slice(0, 2)) if (await save(hit, s).catch(() => null)) added++;
      } catch (error) { if (error.limit) break; }
      onProgress({ done: c.cursor + 1, total: SITUATIONS.length });
    }
    const fresh = read(); fresh.cursor = c.cursor; fresh.filledAt = new Date().toISOString(); write(fresh);
    return { added, total: fresh.items.length, cursor: fresh.cursor };
  }

  /** Situación del catálogo que mejor encaja con una frase. */
  function situationFor(sentence, emotion = null) {
    const t = plain(sentence);
    const toks = t.split(/[^a-z0-9ñ]+/).filter(Boolean);
    const words = s => plain(s.name).split(' ').filter(w => w.length > 3);
    const stem = w => w.slice(0, Math.max(4, w.length - 2));   // «falla» ≈ «falló», «burla» ≈ «burló»
    let best = null;
    for (const s of SITUATIONS) {
      const hit = words(s).filter(w => toks.some(x => x.startsWith(stem(w)))).length;
      const score = hit * 2 + (emotion && s.emotion === emotion ? 1 : 0);
      if (score >= 2 && (!best || score > best.score)) best = { s, score };
    }
    return best?.s || (emotion ? SITUATIONS.find(s => s.emotion === emotion) : null);
  }

  /**
   * Meme para un momento: del catálogo (menos usados primero, sin repetir los recientes); si no hay,
   * lo busca y lo guarda; si tampoco, lo anota en la lista de deseos.
   */
  async function pick({ sentence = '', emotion = null, avoid = [] } = {}) {
    const s = situationFor(sentence, emotion);
    if (!s) return null;
    const c = read();
    const recent = new Set([...c.used.slice(-25), ...avoid]);
    const pool = c.items.filter(x => (x.situation === s.name || (x.emotion === s.emotion && !c.items.some(y => y.situation === s.name))) && !recent.has(x.id) && fs.existsSync(path.join(dir, x.file)));
    let item = pool.sort((a, b) => a.uses - b.uses)[0] || null;
    if (!item && provider()) {
      try { for (const hit of await search(s.query, { limit: 3 })) { item = await save(hit, s).catch(() => null); if (item && !recent.has(item.id)) break; } } catch {}
    }
    if (!item) {
      const w = read();
      if (!w.wishes.includes(s.name)) { w.wishes.push(s.name); write(w); }
      return null;
    }
    const u = read();
    const it = u.items.find(x => x.id === item.id);
    if (it) { it.uses++; u.used.push(it.id); if (u.used.length > 200) u.used.splice(0, u.used.length - 200); write(u); }
    return { ...item, path: path.join(dir, item.file), situationName: s.name };
  }

  function block(id) { const c = read(); c.blocked.push(id); c.items = c.items.filter(x => x.id !== id); write(c); return summary(); }
  function summary() {
    const c = read();
    return { provider: provider(), items: c.items.length, situations: SITUATIONS.length, covered: new Set(c.items.map(x => x.situation)).size, wishes: c.wishes.slice(-10), filledAt: c.filledAt };
  }
  return { search, save, fill, pick, situationFor, block, summary, dir };
}

module.exports = { create, SITUATIONS };
