'use strict';
/**
 * Videos semilargos · dos miniaturas con ideas distintas, para comparar cuál funciona mejor en YouTube.
 *
 *   A · Rostro: un solo futbolista, grande, y una frase corta.
 *   B · Duelo: dos frente a frente. Si no hay dos fotos (o delatarían la respuesta), Misterio: una silueta y la duda.
 *
 * Pensadas para el celular: como mucho cuatro palabras, letra enorme y nada en la esquina donde YouTube pone la duración.
 */
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const story = require('./story-cards.cjs');
const W = 1280, H = 720, HEAD = "'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif", GOLD = '#ffd400', INK = '#07110b';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
/** Como mucho cuatro palabras, en mayúsculas. */
const words = t => String(t || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ').toLocaleUpperCase('es');
const letters = (lines, x, y, size, anchor = 'start') => lines.map((l, i) => '<text x="' + x + '" y="' + Math.round(y + i * size * 1.04) + '" font-family="' + HEAD + '" font-weight="900" font-size="' + size + '" text-anchor="' + anchor + '" fill="' + (i % 2 ? '#fff' : GOLD) + '" stroke="#000" stroke-width="' + Math.round(size * 0.17) + '" stroke-linejoin="round" paint-order="stroke">' + esc(l) + '</text>').join('');
const svg = (body, defs = '') => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><defs>' + defs + '</defs>' + body + '</svg>');
const wash = '<linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#020805" stop-opacity=".9"/><stop offset=".45" stop-color="#020805" stop-opacity=".45"/><stop offset=".75" stop-color="#020805" stop-opacity="0"/></linearGradient><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".88"/></linearGradient>';

async function photo(sharp, file, w, h) { return sharp(fs.readFileSync(file)).rotate().resize(w, h, { fit: 'cover', position: 'attention' }).modulate({ brightness: 1.05, saturation: 1.22 }).sharpen({ sigma: 0.8 }).toBuffer(); }
async function save(sharp, root, base, layers, logo) {
  const badge = logo && fs.existsSync(logo) ? [{ input: await sharp(fs.readFileSync(logo)).resize(104, 104).png().toBuffer(), left: 28, top: 24 }] : [], buffer = await sharp(base).composite([...layers, ...badge]).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
  const dir = path.join(root, 'Recursos', 'Directos', 'Miniaturas'), name = createHash('sha1').update(buffer).digest('hex').slice(0, 24) + '.jpg'; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), buffer); return name;
}
const plain = sharp => sharp({ create: { width: W, height: H, channels: 3, background: '#0f3a22' } }).png().toBuffer();

/** A · Rostro. */
async function face(root, { file, text, logo }) {
  const sharp = require('sharp'), t = story.block(words(text), 190, file ? 700 : 1120, 3), top = Math.round(H / 2 - (t.lines.length - 1) * t.size * 0.52 + t.size * 0.36 + 30); let base = await plain(sharp); const layers = [];
  if (file) {
    base = await sharp(fs.readFileSync(file)).rotate().resize(W, H, { fit: 'cover', position: 'attention' }).blur(70).modulate({ brightness: 0.4, saturation: 1.3 }).toBuffer();
    // El futbolista ocupa la derecha y se funde con el fondo por la izquierda.
    const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="860" height="' + H + '"><defs><linearGradient id="m" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff"/></linearGradient></defs><rect width="860" height="' + H + '" fill="url(#m)"/></svg>');
    layers.push({ input: await sharp(await photo(sharp, file, 860, H)).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer(), left: W - 860, top: 0 });
  }
  layers.push({ input: svg('<rect width="' + W + '" height="' + H + '" fill="url(#g)"/><rect y="' + (H - 14) + '" width="' + W + '" height="14" fill="' + GOLD + '"/>' + letters(t.lines, 46, top, t.size), wash) }); return save(sharp, root, base, layers, logo);
}
/** B · Duelo: `files` son dos futbolistas distintos. */
async function duel(root, { files, text, logo, versus = false }) {
  const sharp = require('sharp'), half = 720, t = story.block(words(text), 158, 1120, 1), cut = left => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + half + '" height="' + H + '"><path d="' + (left ? 'M0 0H' + half + 'L' + (half - 160) + ' ' + H + 'H0z' : 'M160 0H' + half + 'V' + H + 'H0z') + '" fill="#fff"/></svg>');
  const [a, b] = await Promise.all(files.slice(0, 2).map(async (f, i) => sharp(await photo(sharp, f, half, H)).ensureAlpha().composite([{ input: cut(!i), blend: 'dest-in' }]).png().toBuffer()));
  return save(sharp, root, await plain(sharp), [{ input: a, left: 0, top: 0 }, { input: b, left: W - half, top: 0 }, { input: svg('<rect width="' + W + '" height="' + H + '" fill="url(#p)"/><path d="M712 0h16L568 ' + H + 'h-16z" fill="' + GOLD + '"/><circle cx="640" cy="300" r="92" fill="' + INK + '" stroke="' + GOLD + '" stroke-width="12"/><text x="640" y="' + (versus ? 330 : 346) + '" font-family="' + HEAD + '" font-weight="900" font-size="' + (versus ? 84 : 130) + '" text-anchor="middle" fill="#fff">' + (versus ? 'VS' : '?') + '</text>' + letters(t.lines, 640, 660, t.size, 'middle'), wash) }], logo);
}
/** B · Misterio: `file`, si viene, ya está desenfocado. */
async function mystery(root, { file, text, logo }) {
  const sharp = require('sharp'), t = story.block(words(text), 176, 720, 3), top = Math.round(H / 2 - (t.lines.length - 1) * t.size * 0.52 + t.size * 0.36 + 30), base = file ? await sharp(fs.readFileSync(file)).rotate().resize(W, H, { fit: 'cover', position: 'attention' }).blur(40).modulate({ brightness: 0.45 }).toBuffer() : await plain(sharp);
  return save(sharp, root, base, [{ input: svg('<rect width="' + W + '" height="' + H + '" fill="url(#g)"/><circle cx="980" cy="330" r="380" fill="' + GOLD + '" fill-opacity=".16"/><g transform="translate(980,470) scale(1.35)"><path d="M0-240c44 0 72 32 72 80 0 34-14 60-32 76l4 20c60 10 118 36 138 92 14 40 20 110 22 412H-204c2-302 8-372 22-412 20-56 78-82 138-92l4-20c-18-16-32-42-32-76 0-48 28-80 72-80z" fill="#010302" stroke="' + GOLD + '" stroke-width="7"/><text y="110" font-family="' + HEAD + '" font-weight="900" font-size="190" text-anchor="middle" fill="' + GOLD + '">?</text></g>' + letters(t.lines, 46, top, t.size), wash) }], logo);
}
module.exports = { words, face, duel, mystery };
