'use strict';
/**
 * Videos semilargos · lo que invita a seguir: el aviso de un video tuyo cuando lo nombras y la pantalla final.
 *
 * La pantalla final no se despide: muestra UN video concreto en el sitio donde en YouTube Studio va el elemento «video»,
 * y el círculo de suscripción donde va el suyo. Las miniaturas de tus videos se bajan una vez y quedan guardadas.
 */
const fs = require('node:fs'), path = require('node:path');
const graphics = require('./direct-graphics.cjs'), story = require('./story-cards.cjs'), channel = require('./semi-channel.cjs');
const HEAD = "'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif", BODY = "'Segoe UI','Inter','Arial',sans-serif", GOLD = '#f2d79f', DEEP = '#d4b15f', INK = '#0b1610';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const text = (x, y, size, v, { fill = '#fff', anchor = 'start', body = false, extra = '' } = {}) => '<text x="' + x + '" y="' + y + '" font-family="' + (body ? BODY : HEAD) + '" font-weight="' + (body ? 700 : 900) + '" font-size="' + size + '" fill="' + fill + '" text-anchor="' + anchor + '"' + extra + '>' + esc(v) + '</text>';
const SECONDS = 8, SAY = 'Y ahora, sigue con este video';

const artFile = (root, id) => path.join(root, 'Recursos', 'Semilargos', 'Videos', id + '.jpg');
/** Baja la miniatura de tus videos. Si no se puede, el aviso sale igual, con un botón de reproducir. */
async function prepare(root, ids, { fetcher, signal } = {}) {
  for (const id of [...new Set(ids)].filter(x => /^[\w-]{11}$/.test(x || ''))) {
    const file = artFile(root, id); if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 14 * 86400000) continue;
    for (const size of ['maxresdefault', 'hqdefault']) try {
      const r = await fetcher('https://i.ytimg.com/vi/' + id + '/' + size + '.jpg', { signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]) }); if (!r.ok) continue;
      const buffer = await require('sharp')(Buffer.from(await r.arrayBuffer())).resize(960, 540, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer(); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buffer); break;
    } catch { if (signal?.aborted) return; }
  }
}
const stamp = (root, id) => { try { return fs.statSync(artFile(root, id)).mtimeMs; } catch { return 0; } };
const uri = (root, id) => { try { return 'data:image/jpeg;base64,' + fs.readFileSync(artFile(root, id)).toString('base64'); } catch { return ''; } };
const play = (x, y, k, fill = '#fff') => '<circle cx="' + x + '" cy="' + y + '" r="' + 46 * k + '" fill="#000" fill-opacity=".5"/><path d="M' + (x - 14 * k) + ' ' + (y - 24 * k) + 'v' + 48 * k + 'l' + 40 * k + '-' + 24 * k + 'z" fill="' + fill + '"/>';
const screen = (art, x, y, w, h, id) => '<clipPath id="' + id + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="18"/></clipPath>' + (art ? '<image x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid slice" href="' + art + '" clip-path="url(#' + id + ')"/>' : '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="18" fill="#143021"/>');

/** Aviso del video que nombras: su miniatura, su título y una flecha hacia donde sale la tarjeta de YouTube. */
function notice(o, W, T, art, wide) {
  const w = Math.min(W, 940), h = 236, title = story.block(o.title, 46, w - 480, 3), x = 412;
  return { w, h, svg: '<rect width="' + w + '" height="' + h + '" rx="20" fill="' + INK + '" fill-opacity=".95" stroke="' + T.b + '" stroke-width="5"/>' + screen(art, 20, 24, 334, 188, 'aviso') + play(187, 118, 0.9) +
    text(x - 28, 58, 30, wide ? 'YA ESTÁ EN EL CANAL' : 'EN MI CANAL DE YOUTUBE', { fill: T.a }) + title.lines.map((l, i) => text(x - 28, 112 + i * title.size * 1.12, title.size, l)).join('') +
    (wide ? '<g transform="translate(' + (w - 66) + ',26)"><circle cx="22" cy="24" r="34" fill="' + T.b + '"/><path d="M22 42V10M8 23L22 8l14 15" fill="none" stroke="' + INK + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>' : '') };
}

/** Dónde quedan los huecos, para que en Studio solo haya que colocar los elementos encima. */
const PLACE = { video: { x: 1010, y: 290, w: 800, h: 450 }, sub: { x: 330, y: 560, r: 150 } };
/** Pantalla final. `f`: { video, next, episode }. Devuelve un PNG transparente de 1920 × 1080. */
async function card(root, f = {}) {
  const logo = await require('./semi-cards.cjs').logo(), v = f.video || null; return graphics.cached(root, ['semi-final', 2, v && [v.id, v.title, stamp(root, v.id)], f.next, f.episode], () => {
    const B = PLACE.video, S = PLACE.sub, name = v ? channel.plain(v.title) : '', t = story.block(name || ' ', 48, B.w, 2), big = 'SIGUE CON ESTE VIDEO', next = f.next ? 'LO QUE VIENE: ' + f.next : '';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#030a06" fill-opacity=".62"/>' +
      (f.episode ? '<rect x="100" y="92" width="' + (story.widthOf(f.episode, 34) + 56) + '" height="66" rx="12" fill="' + DEEP + '"/>' + text(128, 137, 34, f.episode, { fill: INK }) : '') +
      story.block(big, 104, 800, 2).lines.map((l, i) => text(100, 262 + i * 112, 100, l, { fill: i ? GOLD : '#fff' })).join('') +
      '<path d="M590 560H930M880 510l55 50-55 50" fill="none" stroke="' + GOLD + '" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="' + (B.x - 10) + '" y="' + (B.y - 10) + '" width="' + (B.w + 20) + '" height="' + (B.h + 20) + '" rx="26" fill="' + INK + '" stroke="' + GOLD + '" stroke-width="7"/>' + screen(v ? uri(root, v.id) : '', B.x, B.y, B.w, B.h, 'sigue') + play(B.x + B.w / 2, B.y + B.h / 2, 1.8) +
      (name ? t.lines.map((l, i) => text(B.x, B.y + B.h + 78 + i * t.size * 1.14, t.size, l)).join('') : '') +
      '<circle cx="' + S.x + '" cy="' + S.y + '" r="' + S.r + '" fill="' + INK + '" stroke="' + GOLD + '" stroke-width="7"/>' + '<image x="' + (S.x - S.r) + '" y="' + (S.y - S.r) + '" width="' + S.r * 2 + '" height="' + S.r * 2 + '" href="' + logo + '"/>' + text(S.x, S.y + S.r + 66, 44, 'Suscríbete', { anchor: 'middle' }) +
      (next ? '<rect x="100" y="930" width="' + Math.min(1720, story.widthOf(next, story.fit(next, 42, 1640)) + 80) + '" height="86" rx="14" fill="' + INK + '" fill-opacity=".9"/><rect x="100" y="930" width="12" height="86" rx="6" fill="' + DEEP + '"/>' + text(140, 988, story.fit(next, 42, 1640), next, { fill: GOLD }) : '') + '</svg>';
  });
}
module.exports = { SECONDS, SAY, PLACE, prepare, artFile, stamp, uri, notice, card };
