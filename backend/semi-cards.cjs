'use strict';
/**
 * Videos semilargos · transición entre partes: «Puesto número cinco».
 *
 * Una cartela corta que arma la app sola: el número golpea, una voz de mujer lo anuncia y el tablero se va llenando
 * con los que ya salieron (los que faltan, tapados). El número 1 tiene su propia revelación: se oscurece, aparece una
 * silueta y explota en luces. La primera, si va justo después de tu intro, entra suave para no chocar con ella.
 * Se dibuja cuadro a cuadro una vez por orientación y queda guardada.
 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawn } = require('node:child_process');
const Layout = require('../renderer/direct-layout.js'), story = require('./story-cards.cjs'), formats = require('./semi-formats.cjs'), stage = require('./semi-stage.cjs');
const { FPS } = Layout, VERSION = 1, VOICE = 'es_AR-daniela-high', INK = '#07110b', GREEN = '#0f6b38';
const FONT = "'Arial Black','Segoe UI Black','Archivo Black','Inter',sans-serif", BODY = "'Segoe UI','Inter','Arial',sans-serif";
const CREDIT = 'Voz de las transiciones: Daniela (Piper TTS), licencia CC BY-SA 4.0.';
const fold = formats.fold, NUM = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'], NTH = ['', 'Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta', 'Sexta', 'Séptima', 'Octava', 'Novena', 'Décima'];
/** Lo que dice la voz. Nunca el nombre: ese lo revelas tú. */
const SAY = { top: r => r.k === r.of ? 'Y el número ' + NUM[r.n] : 'Puesto número ' + NUM[r.n], curiosidades: r => 'Dato número ' + NUM[r.n], comparacion: r => 'Ronda ' + NUM[r.n], record: r => 'Clave número ' + NUM[r.n], explicacion: r => 'Paso ' + NUM[r.n], dia: r => 'Hecho número ' + NUM[r.n], noticia: r => 'Clave número ' + NUM[r.n], once: r => r.name || 'Línea ' + NUM[r.n], quepaso: r => NTH[r.n] + ' etapa', mito: r => 'Frase número ' + NUM[r.n], adivina: r => NTH[r.n] + ' pista' };
/** ¿Ya lo dices tú al empezar la parte? Entonces la cartela va sin voz, para que no se repita. */
const told = (text, unit) => new RegExp('^\\W*(?:y |en |el |la |vamos |con |ahora |pasamos |al |a )*(?:' + fold(unit) + '|numero|primer\\w*|segund\\w*|tercer\\w*|cuart\\w*|quint\\w*)\\b').test(fold(Layout.stripMarks(text)).slice(0, 60));

/** Cartelas de un guion. `voice`: segundos de cada locución ya preparada (por texto). `intro`: hay intro de canal. */
function plan(format, roles, sections, { mode = 'voz', intro = false, voice = new Map() } = {}) {
  const F = formats.FORMATS[format]; if (!F?.unit || mode === 'no') return [];
  const points = roles.map((r, i) => ({ ...r, i })).filter(r => r.role === 'punto' && !r.cont && r.n >= 1 && r.n <= 10), out = []; if (points.length < 2) return [];
  for (const [j, r] of points.entries()) {
    if (!r.i) continue; const say = SAY[format]?.(r) || F.unit + ' ' + NUM[r.n], mute = mode !== 'voz' || told(sections[r.i]?.text || '', F.unit), big = format === 'top' && r.k === r.of && r.n === 1, spoken = mute ? null : voice.get(say) || null, soft = intro && j === 0 && r.i === 1;
    // Rival de la silueta: solo su forma, nunca su nombre.
    const base = big ? 3.4 : soft ? 1.7 : 1.9, at = big ? 0.5 : soft ? 0.35 : 0.3, duration = Math.round(Math.max(base, spoken ? at + spoken.duration + (big ? 1.7 : 0.4) : 0) * FPS) / FPS;
    out.push({ sectionId: sections[r.i].id, format, n: r.n, k: r.k, of: r.of, unit: F.unit, say, mute, soft, big, at, duration, hit: big ? Math.round((spoken ? at + spoken.duration + 0.15 : 1.4) * 100) / 100 : 0.1,
      board: format === 'top' ? points.map((p, z) => ({ n: p.n, name: z < j ? p.name : '', on: z === j })) : null, ...(spoken ? { narration: { hash: spoken.hash, duration: spoken.duration, text: say } } : {}) });
  }
  return out;
}
/** Sonidos de la cartela, en segundos desde su inicio. Aquí no hablas tú: es donde el estadio puede sonar. */
function soundsOf(c) {
  if (c.soft) return [{ name: 'dato', volume: 0.26, delay: 0.25 }];
  if (c.big) return [{ name: 'redoble', volume: 0.2, delay: 0.1, length: Math.min(1.8, c.hit) }, { name: 'impacto', volume: 0.62, delay: c.hit }, { name: 'multitud', volume: 0.42, delay: c.hit + 0.05, length: Math.max(1.4, c.duration - c.hit + 0.5) }];
  return [{ name: 'whoosh', volume: 0.3, length: 0.9 }, { name: 'impacto', volume: 0.38, delay: 0.1, length: 1.5 }, { name: 'estadio', volume: 0.13, length: Math.min(c.duration + 0.2, 3) }];
}

// ── Dibujo ──
const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), out3 = p => 1 - Math.pow(1 - cl(p), 3), back = p => { p = cl(p); return 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2); }, R = v => Math.round(v * 10) / 10;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const text = (x, y, size, v, o = {}) => '<text x="' + R(x) + '" y="' + R(y) + '" font-family="' + (o.body ? BODY : FONT) + '" font-weight="' + (o.body ? 700 : 900) + '" font-size="' + R(size) + '" fill="' + (o.fill || '#fff') + '" text-anchor="' + (o.anchor || 'middle') + '"' + (o.more || '') + '>' + esc(v) + '</text>';
let badge = null;
async function logo() { if (!badge) badge = 'data:image/png;base64,' + (await require('sharp')(fs.readFileSync(path.join(__dirname, '..', 'assets', 'logo-11-records.png'))).resize(260, 260).png().toBuffer()).toString('base64'); return badge; }
const SIZE = { ancho: [1920, 1080], vertical: [1080, 1920] };
/** Fondo quieto: noche de estadio con los colores del formato. */
function back0(c, orient, T) {
  const [W, H] = SIZE[orient], g = orient === 'ancho' ? H * 0.72 : H * 0.78; let s = '<rect width="' + W + '" height="' + H + '" fill="url(#n)"/>';
  for (let i = 0; i < 26; i++) s += '<path d="M' + (i * W / 13 - W * 0.6) + ' 0h' + (W / 60) + 'l' + (H * 0.5) + ' ' + H + 'h-' + (W / 60) + 'z" fill="' + T.b + '" fill-opacity=".05"/>';
  let x = 11; const r = () => (x = (x * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 420; i++) s += '<circle cx="' + R(r() * W) + '" cy="' + R(g - 8 - r() * H * 0.13) + '" r="' + R(2 + r() * 3.5) + '" fill="' + ['#2f6d47', '#d4b15f', '#8fb79c', '#173d28'][Math.floor(r() * 4)] + '" fill-opacity=".5"/>';
  s += '<path d="M0 ' + g + 'H' + W + 'V' + H + 'H0z" fill="#0c4a28"/>'; for (let i = -6; i < 7; i++) s += '<path d="M' + (W / 2 + i * W * 0.08) + ' ' + g + 'L' + (W / 2 + i * W * 0.34) + ' ' + H + 'h' + (W * 0.17) + 'L' + (W / 2 + (i + 0.5) * W * 0.08) + ' ' + g + 'z" fill="#fff" fill-opacity=".04"/>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><defs><linearGradient id="n" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050b08"/><stop offset="1" stop-color="#0d3a22"/></linearGradient><radialGradient id="v" cx=".5" cy=".45" r=".75"><stop offset=".4" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".8"/></radialGradient></defs>' + s + '<rect width="' + W + '" height="' + H + '" fill="url(#v)"/></svg>';
}
/** Un cuadro (transparente) en el segundo `t`. */
function frame(c, orient, t, T, art) {
  const [W, H] = SIZE[orient], wide = orient === 'ancho', D = c.duration, end = out3((t - (D - 0.26)) / 0.26), s = [], cx = wide && c.board && !c.big ? W * 0.31 : W / 2, cy = wide ? H * 0.5 : c.board ? H * 0.325 : H * 0.42, u = wide ? 1 : 1.02;
  const beam = (k, a) => { for (let i = 0; i < 16; i++) { const g = i * 22.5 + t * 14; s.push('<path d="M0 0L' + -k * 0.07 + ' ' + -k + 'H' + k * 0.07 + 'z" fill="' + T.a + '" fill-opacity="' + R(a * 10) / 10 + '" transform="translate(' + R(cx) + ',' + R(cy) + ') rotate(' + R(g) + ')"/>'); } };
  if (c.big && t < c.hit) {
    // Suspenso: todo oscuro, dos focos y una silueta que se acerca.
    const p = cl(t / c.hit), k = (wide ? 1.55 : 2.3) + 0.28 * p; s.push('<rect width="' + W + '" height="' + H + '" fill="#000" fill-opacity="' + R(cl(0.55 + t * 0.8, 0, 0.86) * 100) / 100 + '"/>');
    for (const [x, d] of [[0.3, 1], [0.7, -1]]) s.push('<path d="M' + W * x + ' -40L' + (cx - 330 + d * 70 * Math.sin(t * 2)) + ' ' + H + 'h560z" fill="' + T.a + '" fill-opacity=".13"/>');
    s.push('<g transform="translate(' + R(W / 2) + ',' + R(wide ? H * 0.64 : H * 0.66) + ') scale(' + R(k * 100) / 100 + ')"><ellipse cy="0" rx="230" ry="250" fill="' + T.a + '" fill-opacity="' + R(0.1 + 0.1 * p) + '"/><path d="M0-240c44 0 72 32 72 80 0 34-14 60-32 76l4 20c60 10 118 36 138 92 14 40 20 110 22 412H-204c2-302 8-372 22-412 20-56 78-82 138-92l4-20c-18-16-32-42-32-76 0-48 28-80 72-80z" fill="#010302" stroke="' + T.b + '" stroke-opacity="' + R(0.35 + 0.5 * p) + '" stroke-width="5"/></g>', ...(wide ? ['¿QUIÉN ES EL NÚMERO 1?'] : ['¿QUIÉN ES', 'EL NÚMERO 1?']).map((v, i) => text(W / 2, (wide ? H * 0.2 : H * 0.17) + i * 120, (wide ? 92 : 104) * (1 + 0.05 * Math.sin(t * 9)), v, { fill: T.a, more: ' stroke="#000" stroke-width="12" paint-order="stroke" stroke-linejoin="round" opacity="' + R(cl(t / 0.3)) + '"' })));
    return wrap(W, H, s);
  }
  const t0 = c.big ? t - c.hit : t, hit = c.soft ? out3(t0 / 0.55) : back(t0 / 0.3);
  if (!c.soft) { beam(Math.max(W, H), c.big ? 0.2 : 0.09); if (t0 < 0.24) s.push('<rect width="' + W + '" height="' + H + '" fill="#fff" fill-opacity="' + R((c.big ? 0.95 : 0.55) * (1 - t0 / 0.24) * 100) / 100 + '"/>'); }
  // El número: entra golpeando y al final vuela a su esquina, donde se queda durante toda la parte.
  const corner = wide ? { x: 85, y: 79 } : { x: 106, y: 170 }, size = (c.big ? 700 : 560) * u, k = c.soft ? 0.86 + 0.14 * hit : 2.1 - 1.1 * hit, X = cx + (corner.x - cx) * end, Y = cy + (corner.y - cy) * end, Z = k * (1 - 0.91 * end) * (1 + 0.015 * Math.sin(t * 5)), shake = !c.soft && t0 < 0.4 ? 16 * Math.exp(-t0 * 9) * Math.sin(t0 * 60) : 0, fade = c.soft ? cl(t0 / 0.4) : cl(t0 / 0.08);
  const num = '<g transform="translate(' + R(X + shake) + ',' + R(Y) + ') scale(' + Math.round(Z * 1000) / 1000 + ')" opacity="' + R(fade) + '">' + (end < 0.05 ? '<circle r="' + size * 0.56 + '" fill="' + INK + '" fill-opacity=".55" stroke="' + T.b + '" stroke-width="10"/><circle r="' + size * 0.6 + '" fill="none" stroke="' + T.a + '" stroke-width="5" stroke-dasharray="' + size * 0.3 + ' ' + size * 0.64 + '" transform="rotate(' + R(t * 120) + ')"/>' : '') + text(0, size * 0.36, size, c.n, { fill: 'url(#oro)', more: ' stroke="#04100a" stroke-width="26" paint-order="stroke" stroke-linejoin="round"' }) + '</g>';
  const label = c.unit.toLocaleUpperCase('es'), ly = cy - size * 0.66, lp = out3((t0 - 0.12) / 0.3) * (1 - end);
  if (!c.big || !wide) s.push('<g opacity="' + R(lp) + '" transform="translate(' + R(-60 * (1 - out3((t0 - 0.12) / 0.3))) + ',0)"><rect x="' + R(cx - story.widthOf(label, 74) / 2 - 40) + '" y="' + R(ly - 62) + '" width="' + R(story.widthOf(label, 74) + 80) + '" height="88" rx="12" fill="' + T.b + '"/>' + text(cx, ly + 10, 74, label, { fill: INK }) + '</g>');
  // Tablero: los que ya salieron, el que toca y los tapados.
  if (c.board && !(c.big && wide)) {
    const rows = c.board.slice(0, 5), bw = wide ? 800 : 900, bh = wide ? 112 : 104, x0 = wide ? W * 0.55 : (W - bw) / 2, y0 = wide ? H / 2 - rows.length * (bh + 14) / 2 : H * 0.55;
    rows.forEach((r, i) => { const p = out3((t0 - 0.1 - i * 0.05) / 0.3), y = y0 + i * (bh + 14), dx = (1 - p) * 260 + end * 500, on = r.on, pulse = on ? 0.5 + 0.5 * Math.sin(t * 8) : 0, name = r.name || (on ? '¿Quién será?' : ''), f = story.fit(name || ' ', 50, bw - 190);
      s.push('<g transform="translate(' + R(x0 + dx) + ',' + R(y) + ')" opacity="' + R(p * (1 - end)) + '"><rect width="' + bw + '" height="' + bh + '" rx="16" fill="' + (on ? T.b : '#06140d') + '" fill-opacity="' + (on ? 1 : 0.88) + '" stroke="' + (on ? T.a : '#2a5a3d') + '" stroke-width="' + (on ? R(4 + 5 * pulse) : 3) + '"/><rect width="118" height="' + bh + '" rx="16" fill="' + (on ? INK : r.name ? GREEN : '#0d2417') + '"/>' + text(59, bh * 0.69, 64, r.n, { fill: on ? T.a : r.name ? '#fff' : '#6f9480' }) + (name ? text(148, bh * 0.655, f, name, { anchor: 'start', fill: on ? INK : '#fff' }) : '<rect x="148" y="' + bh * 0.38 + '" width="' + (bw - 220) + '" height="' + bh * 0.24 + '" rx="8" fill="#1a3a28"/>') + '</g>'); });
  } else if (!c.board) { const w = 54, x0 = cx - (c.of - 1) * w / 2; for (let i = 0; i < c.of; i++) s.push('<circle cx="' + R(x0 + i * w) + '" cy="' + R(cy + size * 0.72) + '" r="' + (i + 1 === c.k ? 19 : 12) + '" fill="' + (i < c.k ? T.b : '#ffffff40') + '" opacity="' + R(lp) + '"/>'); }
  s.push('<image x="' + (wide ? W - 176 : W / 2 - 78) + '" y="' + (wide ? 34 : c.board ? H * 0.885 : H * 0.72) + '" width="' + (wide ? 138 : 156) + '" height="' + (wide ? 138 : 156) + '" href="' + art + '" opacity="' + R(cl(t / 0.3)) + '"/>', num);
  if (c.big) { let x = 7; const r = () => (x = (x * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 90; i++) { const a = r() * 6.283, v = 500 + r() * 1500, px = cx + Math.cos(a) * v * t0, py = cy + Math.sin(a) * v * t0 + 900 * t0 * t0; s.push('<rect x="' + R(px) + '" y="' + R(py) + '" width="' + R(12 + r() * 18) + '" height="' + R(8 + r() * 9) + '" fill="' + [T.a, '#fff', '#31c870', T.b][Math.floor(r() * 4)] + '" transform="rotate(' + R(r() * 360 + t0 * 400) + ' ' + R(px) + ' ' + R(py) + ')"/>'); } if (wide) s.push('<g opacity="' + R(lp) + '">' + text(cx, H * 0.95, 96, 'EL NÚMERO 1', { fill: '#fff', more: ' stroke="#04100a" stroke-width="16" paint-order="stroke" stroke-linejoin="round"' }) + '</g>'); }
  // Barridos: abre y cierra con dos franjas doradas, menos después de la intro.
  if (!c.soft && !c.big && t < 0.34) { const p = out3(t / 0.34), x = -W * 0.2 + W * 1.5 * p; s.push('<path d="M' + R(x) + ' 0H' + W * 1.6 + 'V' + H + 'H' + R(x - 300) + 'z" fill="' + INK + '"/><path d="M' + R(x) + ' 0h60l-300 ' + H + 'h-60z" fill="' + T.b + '"/><path d="M' + R(x - 110) + ' 0h22l-300 ' + H + 'h-22z" fill="' + T.a + '"/>'); }
  if (c.soft && t < 0.3) s.push('<rect width="' + W + '" height="' + H + '" fill="#000" fill-opacity="' + R(1 - t / 0.3) + '"/>');
  return wrap(W, H, s);
}
const wrap = (W, H, s) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="oro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#f0c14b"/><stop offset="1" stop-color="#a8720f"/></linearGradient></defs>' + s.join('') + '</svg>';
const themeOf = format => { const [a, b] = formats.FORMATS[format].colors; return { a, b }; };

const pending = new Map();
/** Clip de la cartela (sin sonido), guardado en Recursos/Semilargos/Cartelas. */
async function clip({ root, media, signal }, card, orient) {
  const dir = path.join(root, 'Recursos', 'Semilargos', 'Cartelas'), { sectionId, narration, say, mute, ...look } = card, key = crypto.createHash('sha1').update(JSON.stringify([VERSION, orient, look])).digest('hex').slice(0, 20), out = path.join(dir, key + '.mp4'); fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(out)) return out; if (pending.has(out)) return pending.get(out).catch(error => { if (signal?.aborted || !/Cancelado/.test(error.message)) throw error; return clip({ root, media, signal }, card, orient); });
  const c = orient === 'vertical' ? { ...card, soft: false } : card; // sin intro delante, la primera también entra con fuerza
  const job = (async () => {
    const sharp = require('sharp'), tmp = fs.mkdtempSync(path.join(dir, 'tmp-')), [W, H] = SIZE[orient], T = themeOf(card.format), frames = Math.round(card.duration * FPS), ground = path.join(tmp, 'fondo.png'), part = path.join(tmp, 'c.mp4'), art = await logo();
    try {
      await sharp(Buffer.from(back0(c, orient, T))).png({ compressionLevel: 1 }).toFile(ground);
      const child = spawn(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', String(FPS), '-i', ground, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', W + 'x' + H, '-r', String(FPS), '-i', 'pipe:0', '-filter_complex', '[0][1]overlay=shortest=1:format=yuv420,format=yuv420p[v]', '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-g', '15', part], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
      let err = ''; child.stderr.on('data', d => { err = (err + d).slice(-1500); }); child.stdin.on('error', () => {}); const closed = new Promise((ok, no) => { child.on('error', no); child.on('close', code => code ? no(Error('No se pudo dibujar la transición: ' + err)) : ok()); }); closed.catch(() => {});
      const draw = i => sharp(Buffer.from(frame(c, orient, i / FPS, T, art))).ensureAlpha().raw().toBuffer(), ahead = Math.max(2, Math.min(6, require('node:os').cpus().length - 1)), queue = [];
      try { for (let i = 0; i < frames; i++) { while (queue.length < ahead && i + queue.length < frames) { const p = draw(i + queue.length); p.catch(() => {}); queue.push(p); } if (signal?.aborted) throw Error('Cancelado'); const b = await queue.shift(); if (child.exitCode !== null) break; if (!child.stdin.write(b)) await Promise.race([new Promise(r => child.stdin.once('drain', r)), closed.catch(() => {})]); } child.stdin.end(); await closed; }
      catch (error) { child.kill('SIGKILL'); await closed.catch(() => {}); throw error; }
      fs.renameSync(part, out); return out;
    } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
  })().finally(() => pending.delete(out));
  pending.set(out, job); return job;
}
function tidy(root, keep = 60) { try { const d = path.join(root, 'Recursos', 'Semilargos', 'Cartelas'); for (const f of fs.readdirSync(d).filter(f => f.endsWith('.mp4')).map(f => path.join(d, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(keep)) fs.rmSync(f, { force: true }); } catch {} }

/** Prepara las locuciones. Sin voz (sin internet la primera vez, por ejemplo) las cartelas salen igual, en silencio. */
async function voices(root, says, { signal, speed = 1.05, send } = {}, media) {
  const out = new Map(); let error = ''; const narrator = require('./direct-narrator.cjs');
  for (const say of [...new Set(says)]) { try { const n = await narrator.speak(root, say, { signal, send, voice: VOICE, speed, tone: 'documental' }, media); out.set(say, { hash: n.hash, duration: n.duration, file: n.file }); } catch (e) { if (signal?.aborted) throw e; error = e.message; break; } }
  return { voice: out, error };
}
module.exports = { VOICE, CREDIT, SAY, told, plan, soundsOf, frame, back0, clip, tidy, voices, themeOf, logo, SIZE };
