'use strict';
/**
 * Comprobación real (con internet) de las fuentes de la búsqueda inteligente.
 * No falla la compilación: solo informa cuántos resultados da cada buscador.
 */
const sources = require('../backend/image-sources.cjs');
const ctx = require('../backend/image-context.cjs');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const fetcher = sources.browserFetch();
  const query = 'Lionel Messi FC Barcelona final 2009';
  for (const name of ['bing', 'duckduckgo', 'sitios', 'yandex', 'google', 'commons']) {
    const t = Date.now();
    try {
      const r = await sources.search(query, { fetcher, order: [name], want: 50 });
      const big = r.results.filter(x => Math.max(x.width, x.height) >= 1600).length;
      console.log('[fuente] ' + name.padEnd(11) + ' ' + String(r.results.length).padStart(3) + ' resultados (' + big + ' grandes con tamaño conocido) en ' + (Date.now() - t) + ' ms' +
        (r.problems.length ? ' · ' + r.problems.map(p => p.message).join(' / ') : '') + (r.results[0] ? ' · ej.: ' + r.results[0].url.slice(0, 90) : ''));
    } catch (e) { console.log('[fuente] ' + name + ' ERROR ' + e.message); }
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-'));
  fs.mkdirSync(path.join(root, 'Recursos', 'Directos'), { recursive: true });
  const messi = await ctx.resolve(root, 'Messi', { fetcher });
  console.log('[wikidata] Messi → ' + JSON.stringify(messi && { name: messi.name, birth: messi.birth, clubes: messi.teams.slice(0, 6).map(t => t.name + ' ' + (t.from || '') + '-' + (t.to || '')) }));
})();
