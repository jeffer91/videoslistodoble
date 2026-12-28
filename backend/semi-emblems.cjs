'use strict';
/**
 * Videos semilargos · escudos, banderas y trofeos de lo que nombras.
 *
 * Cada emblema se consigue una sola vez y queda guardado en Recursos/Semilargos/Escudos: sirve para todos los videos.
 * Orden: el que subiste tú → el de «Partidos» → Wikidata/Commons → una búsqueda de imágenes. Si no aparece ninguno
 * bueno, se dibuja uno sencillo con los colores del equipo; nunca se deja un hueco.
 */
const fs = require('node:fs'), path = require('node:path');
const context = require('./image-context.cjs'), stages = require('./semi-scenes.cjs'), { kitOf } = require('./anime-scene.cjs');
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const KINDS = { club: 'Escudo', pais: 'Bandera', seleccion: 'Selección', trofeo: 'Trofeo' };
/** Trofeos que se reconocen, con el dibujo sencillo que les toca si no hay foto. */
const TROPHIES = [['Champions League', /\b(?:uefa )?champions(?: league)?\b/, 'orejona'], ['Copa del Mundo', /\b(?:copa del mundo|(?:gano|ganaron|ganar|levanto|levantaron|campeon(?:es)?|titulo|consagr\w*)\b[^.]{0,24}\bmundial(?:es)?)\b/, 'copa'], ['Copa América', /\bcopas? america\b/, 'copa'], ['Eurocopa', /\beurocopas?\b/, 'copa'], ['Europa League', /\beuropa league\b/, 'copa'], ['Copa Libertadores', /\blibertadores\b/, 'copa'], ['Copa Sudamericana', /\bsudamericana\b/, 'copa'], ['Mundial de Clubes', /\bmundial de clubes\b/, 'copa'], ['Balón de Oro', /\bbalon(?:es)? de oro\b/, 'balon'], ['Bota de Oro', /\bbotas? de oro\b/, 'bota'], ['Guante de Oro', /\bguantes? de oro\b/, 'guante'], ['Trofeo Zamora', /\bzamoras?\b/, 'guante'], ['Trofeo Yashin', /\b(?:trofeo|premio) (?:lev )?yashin\b/, 'guante'], ['Copa del Rey', /\bcopa del rey\b/, 'copa'], ['Premier League', /\b(?:gano|ganaron|campeon(?:es)?|titulo)\b[^.]{0,24}\bpremier\b/, 'copa'], ['La Liga', /\b(?:gano|ganaron|campeon(?:es)?|titulo)\b[^.]{0,24}\b(?:la liga|laliga)\b/, 'copa']];
const COUNTRY = new Map(context.COUNTRIES.map(c => [fold(c), c === 'Qatar' ? 'Catar' : c === 'Holanda' ? 'Países Bajos' : c]));
/** Las banderas van dentro de la app (flag-icons, licencia MIT): siempre exactas y sin internet. */
const FLAGS = (() => { try { return new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'banderas', 'indice.json'), 'utf8'))).map(([k, v]) => [fold(k), v])); } catch { return new Map(); } })();
const flagFile = name => { const c = FLAGS.get(fold(name)); return c ? path.join(__dirname, '..', 'assets', 'banderas', c + '.svg') : null; };
/** Asociación de cada selección: el nombre con el que se encuentra su escudo. */
const ASSOCIATION = { Argentina: 'AFA Asociación del Fútbol Argentino', Brasil: 'CBF Confederação Brasileira de Futebol', Uruguay: 'AUF Asociación Uruguaya de Fútbol', Chile: 'Federación de Fútbol de Chile', Colombia: 'FCF Federación Colombiana de Fútbol', Ecuador: 'FEF Federación Ecuatoriana de Fútbol', 'Perú': 'FPF Federación Peruana de Fútbol', Paraguay: 'APF Asociación Paraguaya de Fútbol', Venezuela: 'FVF Federación Venezolana de Fútbol', Bolivia: 'FBF Federación Boliviana de Fútbol', 'México': 'FMF Federación Mexicana de Fútbol', 'España': 'RFEF Real Federación Española de Fútbol', Francia: 'FFF Fédération Française de Football', Alemania: 'DFB Deutscher Fußball-Bund', Italia: 'FIGC Federazione Italiana Giuoco Calcio', Inglaterra: 'The FA England Three Lions', Portugal: 'FPF Federação Portuguesa de Futebol', 'Países Bajos': 'KNVB', 'Bélgica': 'RBFA Royal Belgian Football Association', Croacia: 'HNS Hrvatski nogometni savez', Rusia: 'RFS Russian Football Union', Marruecos: 'FRMF Fédération Royale Marocaine de Football', 'Estados Unidos': 'USSF U.S. Soccer Federation' };
const NATIONAL = /\b(seleccion|mundial|copa america|eurocopa|eliminatorias|albiceleste|amistoso|nacional|internacional|convocad\w*|campeon\w*|gan\w*|final|partido|gol|titular|arquero|portero|defend\w*|jug\w*|debut\w*|con)\b/;

/** Todo lo que se nombra en una frase, en orden: [{ t, name }]. */
function named(text) {
  const src = String(text || ''), f = fold(src), out = [], add = (t, name, at) => { if (!out.some(x => x.t === t && fold(x.name) === fold(name))) out.push({ t, name, at }); }, where = name => { const i = f.indexOf(fold(name)); return i < 0 ? 999 : i; };
  for (const [name, rx] of TROPHIES) { const m = rx.exec(f); if (m) add('trofeo', name, m.index); }
  for (const name of [...context.teamsIn(src), ...stages.clubsIn(src).map(c => typeof c === 'string' ? c : c.name)]) {
    const country = COUNTRY.get(fold(name)); if (country) { if (/\b(?:copa|liga|torneo) (?:de )?$/.test(f.slice(0, where(name)))) continue; add(NATIONAL.test(f) ? 'seleccion' : 'pais', country, where(name)); continue; }
    if (out.some(x => x.t === 'club' && (fold(x.name).includes(fold(name)) || fold(name).includes(fold(x.name))))) continue; if (/\b(copa|liga|mundial|champions|eurocopa|balon|bota|guante)\b/.test(fold(name)) || out.some(x => x.t === 'trofeo' && fold(x.name).includes(fold(name)))) continue; add('club', name, where(name));
  }
  return out.sort((a, b) => a.at - b.at).map(({ t, name }) => ({ t, name }));
}

const folder = root => { const d = path.join(root, 'Recursos', 'Semilargos', 'Escudos'); fs.mkdirSync(d, { recursive: true }); return d; }, slug = s => fold(s).replace(/ /g, '-').slice(0, 60);
/** Archivo de un emblema. Los clubes usan el mismo nombre que las escenas animadas: un escudo vale para todo. */
const fileOf = (root, t, name) => t === 'club' ? stages.crestFile(root, name) : path.join(folder(root), t + '--' + slug(name) + '.png');
const has = (root, t, name) => { const f = fileOf(root, t, name); return fs.existsSync(f) ? f : t === 'pais' ? flagFile(name) : null; };

/** Deja el emblema solo: quita el fondo blanco o liso de alrededor y lo recorta. null si no parece un emblema. */
async function isolate(buffer, { size = 420, photo = false } = {}) {
  const sharp = require('sharp'), meta = await sharp(buffer).metadata(); if (Math.min(meta.width || 0, meta.height || 0) < 110) return null; const shape = meta.width / meta.height; if (shape > 1.9 || shape < 0.42) return null;
  const { data, info } = await sharp(buffer).resize(size, size, { fit: 'inside', withoutEnlargement: false }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), w = info.width, h = info.height, px = (x, y) => (y * w + x) * 4, corners = [px(1, 1), px(w - 2, 1), px(1, h - 2), px(w - 2, h - 2)];
  let clear = 0; for (let i = 3; i < data.length; i += 4) if (data[i] < 40) clear++;
  if (clear < w * h * 0.04 || corners.some(c => data[c + 3] > 60)) {
    // Fondo liso: las cuatro esquinas del mismo color. Se vacía desde el borde, sin tocar el blanco de adentro.
    const c = [0, 1, 2].map(k => corners.reduce((n, i) => n + data[i + k], 0) / 4); if (corners.some(i => [0, 1, 2].some(k => Math.abs(data[i + k] - c[k]) > 16))) return null; if (photo && c.reduce((a, b) => a + b) < 600) return null;
    const near = i => data[i + 3] < 40 || Math.max(Math.abs(data[i] - c[0]), Math.abs(data[i + 1] - c[1]), Math.abs(data[i + 2] - c[2])) < 30, seen = new Uint8Array(w * h), stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    let gone = 0; while (stack.length) { const p = stack.pop(); if (seen[p]) continue; seen[p] = 1; if (!near(p * 4)) continue; data[p * 4 + 3] = 0; gone++; const x = p % w; if (x) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (p >= w) stack.push(p - w); if (p < w * (h - 1)) stack.push(p + w); }
    if (gone < w * h * 0.06 || gone > w * h * 0.9) return null;
  } else if (clear > w * h * 0.93) return null;
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).trim({ threshold: 4 }).resize(size, size, { fit: 'contain', background: '#0000' }).png().toBuffer();
}

const flights = new Map();
/** Consigue un emblema y lo guarda. `web`: { search(query), fetcher }. Devuelve el archivo o null. */
function ensure(root, t, name, web, signal) {
  const file = fileOf(root, t, name), own = has(root, t, name); if (own) return Promise.resolve(own); if (flights.has(file)) return flights.get(file);
  const miss = file + '.falta'; try { if (Date.now() - fs.statSync(miss).mtimeMs < 6 * 3600e3) return Promise.resolve(null); } catch {}
  const job = (async () => {
    const save = async (buffer, opts) => { if (!buffer) return null; const png = opts === 'flag' ? await require('sharp')(buffer).resize(480, 320, { fit: 'cover' }).png().toBuffer() : await isolate(buffer, opts || {}); if (!png) return null; fs.writeFileSync(file + '.parcial', png); fs.renameSync(file + '.parcial', file); return file; };
    const quick = (job, ms = 9000) => Promise.race([Promise.resolve(job).catch(() => null), new Promise(r => setTimeout(() => r(null), ms).unref?.())]), read = f => f && fs.existsSync(f) ? fs.readFileSync(f) : null;
    if (t === 'pais') { const place = await quick(context.placeOf(root, name, { fetcher: web.fetcher })); if (place?.id) { const done = await save(read(await quick(context.entityImage(root, place.id, ['P41'], { fetcher: web.fetcher, width: 600 }))), 'flag').catch(() => null); if (done) return done; } }
    else if (t === 'club') {
      try { const m = require('./match.cjs'), own = m.crestFile(root, m.slug(name) + '.png'); if (own && fs.existsSync(own)) { fs.copyFileSync(own, file); return file; } } catch {}
      const club = await quick(context.resolve(root, name, { fetcher: web.fetcher })); if (club?.id && [club.name, ...(club.aliases || [])].some(n => fold(n) === fold(name) || fold(n).includes(fold(name)))) { const done = await save(read(await quick(context.entityImage(root, club.id, ['P154'], { fetcher: web.fetcher, width: 600 })))).catch(() => null); if (done) return done; }
    }
    if (signal?.aborted) return null;
    const asked = { club: ['escudo ' + name + ' png transparente', name + ' logo png'], pais: ['bandera de ' + name + ' png'], seleccion: ['escudo selección ' + name + ' ' + (ASSOCIATION[name] || '') + ' png', 'escudo selección de fútbol de ' + name + ' logo png'], trofeo: ['trofeo ' + name + ' png transparente', 'trofeo ' + name + ' fondo blanco'] }[t];
    const want = { club: /escudo|logo|crest|badge|emblem|shield|vector/, pais: /bandera|flag/, seleccion: /escudo|logo|crest|badge|federaci|asociaci|afa|cbf|rfef/, trofeo: /trofeo|copa|trophy|cup|balon|bota|guante|ballon|png/ }[t], keys = fold(t === 'trofeo' ? name.replace(/^(Copa|Trofeo|Balón|Bota|Guante) (de(l)? )?/i, '') || name : name).split(' ').filter(w => w.length > 3 && !/^(club|real|atletico|deportivo|futbol)$/.test(w));
    for (const q of asked) {
      const found = await quick(web.search(q), 12000) || []; let tries = 0;
      for (const c of found) {
        if (signal?.aborted || tries >= 6) break; let link = ''; try { link = decodeURIComponent(new URL(c.url).pathname); } catch {} const told = ' ' + fold([c.title, link].join(' ')) + ' ';
        if (!want.test(told) || keys.length && !keys.some(k => told.includes(k)) || /\b(camiseta|jersey|shirt|wallpaper|quiz|mapa|plantilla|kit)\b/.test(told)) continue; tries++;
        try { const res = await web.fetcher(c.url, { headers: { Accept: 'image/*' }, signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]) }); if (!res.ok) continue; const buffer = Buffer.from(await res.arrayBuffer()); if (buffer.length < 2500) continue; const done = await save(buffer, t === 'pais' ? 'flag' : { photo: t === 'trofeo' }); if (done) return done; } catch {}
      }
    }
    if (!signal?.aborted) try { fs.writeFileSync(miss, ''); } catch {} return null;
  })().catch(() => null).finally(() => flights.delete(file));
  flights.set(file, job); return job;
}
/** Un emblema subido por ti: manda sobre todos. */
async function put(root, t, name, input) { const file = fileOf(root, t, name); await require('sharp')(input).rotate().resize(420, 420, { fit: 'contain', background: '#0000' }).png().toFile(file + '.parcial'); fs.renameSync(file + '.parcial', file); return file; }
function drop(root, t, name) { const f = fileOf(root, t, name); fs.rmSync(f, { force: true }); fs.rmSync(f + '.falta', { force: true }); }

// ── Dibujos sencillos (cuando no hay archivo) ──
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])), GOLD = ['#ffe9a8', '#e0ac35', '#9a6a12'];
const initials = name => { const w = fold(name).split(' ').filter(x => !/^(de|del|la|el|fc|cf|club)$/.test(x)); return (w.length > 1 ? w.map(x => x[0]).join('').slice(0, 3) : (w[0] || '?').slice(0, 3)).toUpperCase(); };
/** Copa, balón, bota o guante de oro genéricos en un cuadro de 200. */
const trophy = (kind = 'copa') => { const s = ' stroke="' + GOLD[2] + '" stroke-width="4" stroke-linejoin="round"', base = '<path d="M84 142h32l6 22H78z" fill="' + GOLD[1] + '"' + s + '/><rect x="62" y="164" width="76" height="20" rx="4" fill="#123524"' + s + '/>';
  if (kind === 'balon') return base + '<circle cx="100" cy="88" r="56" fill="' + GOLD[1] + '"' + s + '/><path d="M100 62l24 18-9 28H85l-9-28z" fill="' + GOLD[2] + '"/><path d="M100 62V34M124 80l28-10M115 108l17 25M85 108l-17 25M76 80L48 70" stroke="' + GOLD[2] + '" stroke-width="5"/><path d="M62 60a50 50 0 0 1 26-20" stroke="' + GOLD[0] + '" stroke-width="8" fill="none" stroke-linecap="round"/>';
  if (kind === 'guante') return base + '<path d="M66 140V84c-10-6-20-20-16-28 4-7 14-3 20 8l4 6V34c0-12 16-12 16 0v26h3V24c0-12 17-12 17 0v36h3V30c0-12 16-12 16 0v34h3V46c0-11 14-11 14 0v52c0 18-8 32-12 42z" fill="' + GOLD[1] + '"' + s + '/><path d="M72 120h62" stroke="' + GOLD[0] + '" stroke-width="8"/>';
  if (kind === 'bota') return base + '<path d="M44 128c-4-30 10-44 12-72l44-6c0 26 16 36 44 44 20 6 22 26 18 38z" fill="' + GOLD[1] + '"' + s + '/><path d="M56 56l44-6M104 76l18-10M112 88l18-10" stroke="' + GOLD[0] + '" stroke-width="7" stroke-linecap="round"/><path d="M52 132v10M76 132v10M112 132v10M144 132v10" stroke="' + GOLD[2] + '" stroke-width="8"/>';
  const ears = kind === 'orejona' ? '<path d="M66 40C18 28 22 104 78 116M134 40c48-12 44 64-12 76" fill="none" stroke="' + GOLD[1] + '" stroke-width="13"/>' : '<path d="M62 42H36c0 34 12 50 36 54M138 42h26c0 34-12 50-36 54" fill="none" stroke="' + GOLD[1] + '" stroke-width="10"/>';
  return ears + base + '<path d="M58 24h84c2 62-12 92-28 104v16H86v-16C70 116 56 86 58 24z" fill="' + GOLD[1] + '"' + s + '/><path d="M74 38c0 36 6 58 16 72" stroke="' + GOLD[0] + '" stroke-width="9" fill="none" stroke-linecap="round"/>'; };
/** Dibujo de respaldo de un emblema, en un cuadro de 200. */
function drawn(t, name) {
  const font = "font-family=\"'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif\" font-weight=\"900\" text-anchor=\"middle\"";
  if (t === 'trofeo') return trophy(TROPHIES.find(x => x[0] === name)?.[2]);
  const [a, b] = kitOf(name) || ['#1f7a45', '#f2d79f'], dark = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 < 150; }, ink = dark(a) ? '#fff' : '#0b1610';
  if (t === 'pais') return '<rect x="14" y="44" width="172" height="112" rx="8" fill="' + a + '"/><rect x="14" y="81" width="172" height="38" fill="' + b + '"/><rect x="14" y="44" width="172" height="112" rx="8" fill="none" stroke="#ffffffaa" stroke-width="4"/>';
  return '<path d="M24 26c28 6 52 2 76-12 24 14 48 18 76 12v78c0 42-34 66-76 84-42-18-76-42-76-84z" fill="' + a + '" stroke="' + b + '" stroke-width="10" stroke-linejoin="round"/><path d="M86 20h28v158c-9 5-19 5-28 0z" fill="' + b + '" fill-opacity=".34"/><text x="100" y="122" ' + font + ' font-size="' + (initials(name).length > 2 ? 48 : 58) + '" fill="' + ink + '" stroke="' + (ink === '#fff' ? '#00000066' : '#ffffff66') + '" stroke-width="6" paint-order="stroke">' + esc(initials(name)) + '</text>';
}
const cache = new Map();
/** El emblema como trozo de SVG en un cuadro de 200×200: el archivo real o el dibujo. */
async function art(root, t, name) {
  const file = has(root, t, name); if (!file) return drawn(t, name); const st = fs.statSync(file), key = file + st.mtimeMs + st.size;
  if (!cache.has(key)) { const wide = t === 'pais'; cache.set(key, '<image ' + (wide ? 'x="8" y="39" width="184" height="123"' : 'x="6" y="6" width="188" height="188"') + ' href="data:image/png;base64,' + (await require('sharp')(fs.readFileSync(file)).resize(wide ? 480 : 420, wide ? 320 : 420, { fit: wide ? 'cover' : 'contain', background: '#0000' }).png().toBuffer()).toString('base64') + '"/>' + (wide ? '<rect x="8" y="39" width="184" height="123" rx="5" fill="none" stroke="#ffffffb0" stroke-width="3"/>' : '')); if (cache.size > 80) cache.delete(cache.keys().next().value); }
  return cache.get(key);
}
const stamp = (root, t, name) => { const f = has(root, t, name); return f ? Math.round(fs.statSync(f).mtimeMs) : 0; };
/** «El belga del Real Madrid»: el país de un gentilicio, o null. */
const FROM = 'argentin:Argentina|brasiler:Brasil|brasilen:Brasil|uruguay:Uruguay|chilen:Chile|colombian:Colombia|ecuatorian:Ecuador|peruan:Perú|paraguay:Paraguay|venezolan:Venezuela|bolivian:Bolivia|mexican:México|espanol:España|frances:Francia|aleman:Alemania|italian:Italia|ingles:Inglaterra|portugues:Portugal|holandes:Países Bajos|neerlandes:Países Bajos|belga:Bélgica|croata:Croacia|ruso:Rusia|polac:Polonia|suec:Suecia|norueg:Noruega|danes:Dinamarca|suiz:Suiza|serbi:Serbia|esloven:Eslovenia|eslovac:Eslovaquia|austriac:Austria|turc:Turquía|georgian:Georgia|ucranian:Ucrania|hungar:Hungría|marroqui:Marruecos|senegales:Senegal|camerunes:Camerún|nigerian:Nigeria|egipci:Egipto|japones:Japón|corean:Corea del Sur|costarricense:Costa Rica|panamen:Panamá|estadounidense:Estados Unidos'.split('|').map(x => x.split(':'));
function originOf(text) { const m = /\b(?:el|un|la|una|arquero|portero|guardameta|delantero|defensa|mediocampista|futbolista|jugador|extremo|lateral) ([a-z]+)\b/g, f = fold(text); for (const [, w] of f.matchAll(m)) { const hit = FROM.find(([k]) => w.startsWith(k) && w.length <= k.length + 3); if (hit) return hit[1]; } return null; }
/** Qué es un nombre escrito a mano: trofeo, selección o club. */
const kindOf = name => { const f = fold(name); return TROPHIES.some(([n, rx]) => fold(n) === f || rx.test(f)) ? 'trofeo' : COUNTRY.has(f) ? 'seleccion' : 'club'; };
module.exports = { originOf, kindOf, KINDS, TROPHIES, named, fileOf, has, isolate, ensure, put, drop, art, drawn, trophy, stamp, initials, countryOf: n => COUNTRY.get(fold(n)) || null };
