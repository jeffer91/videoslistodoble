'use strict';
/** «Internet» falso para probar la búsqueda inteligente sin red: Wikidata, Bing y las fotos. */
const http = require('node:http');
const sharp = require('sharp');

/** Cuadros propios de cada nombre: sin ellos, todas parecerían la misma foto al detector de repetidas. */
function blocks(name, w, h) {
  let s = [...name].reduce((a, c) => (Math.imul(a, 33) + c.charCodeAt(0)) >>> 0, 5381);
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  return Array.from({ length: 14 }, () => '<rect x="' + next() * w * 0.85 + '" y="' + next() * h * 0.85 + '" width="' + w * 0.18 + '" height="' + h * 0.18 + '" fill="hsl(' + Math.round(next() * 360) + ',60%,' + Math.round(15 + next() * 70) + '%)"/>').join('');
}

async function start() {
  const imgs = new Map();
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (/wbsearchentities/.test(req.url)) {
      const q = u.searchParams.get('search') || '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ search: [{ id: 'Q' + Math.abs([...q].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 99999), label: q, description: 'futbolista' }] }));
    }
    if (/wbgetentities/.test(req.url)) {
      const id = (u.searchParams.get('ids') || 'Q1').split('|')[0];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ entities: { [id]: { labels: { es: { value: 'Jugador ' + id } }, claims: { P569: [{ mainsnak: { datavalue: { value: { time: '+1993-07-28T00:00:00Z' } } } }] } } } }));
    }
    if (/images\/search/.test(req.url)) {
      const q = (u.searchParams.get('q') || 'foto').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
      const html = [0, 1, 2, 3, 4, 5].map(i => {
        const name = q + '-' + i + '.jpg';
        imgs.set(name, [[2400, 1600], [1800, 2400], [2000, 2000], [2600, 1500], [2200, 1400], [1700, 2300]][i]);
        return '<a class="iusc" m="' + JSON.stringify({ murl: base + '/img/' + name, purl: base + '/p', t: q.replace(/-/g, ' ') + ' ' + i }).replace(/"/g, '&quot;') + '"></a>';
      }).join('');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(html);
    }
    if (req.url.startsWith('/img/')) {
      const name = req.url.slice(5);
      const [w, h] = imgs.get(name) || [2000, 1400];
      const hue = [...name].reduce((a, c) => (a + c.charCodeAt(0) * 13) % 360, 0);
      const buf = await sharp({ create: { width: w, height: h, channels: 3, background: 'hsl(' + hue + ',60%,40%)' } })
        .composite([{ input: Buffer.from('<svg width="' + w + '" height="' + h + '"><circle cx="' + (w * (0.3 + (hue % 40) / 100)) + '" cy="' + (h * 0.45) + '" r="' + (h * 0.2) + '" fill="hsl(' + ((hue + 180) % 360) + ',70%,60%)"/>' + blocks(name, w, h) + '</svg>') }]).jpeg().toBuffer();
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      return res.end(buf);
    }
    res.writeHead(404); res.end('no');
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  return { base, close: () => srv.close() };
}
module.exports = { start };
