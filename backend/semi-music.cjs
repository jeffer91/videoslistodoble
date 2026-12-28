'use strict';
/**
 * Videos semilargos · música original que sigue la historia.
 *
 * La app compone y toca cada pista en el equipo, nota por nota: no usa grabaciones, muestras
 * ni canciones de nadie. Cada video recibe su propia tonalidad, tempo, acordes y melodía (dependen de la semilla).
 *
 *   plan()    lee el guion y decide qué emoción lleva cada momento (la IA puede afinarlo antes);
 *   compose() escribe un WAV del largo exacto del video, con un cambio en cada momento.
 *
 * Cada parte lleva su tema: otra melodía, otros acordes, otro tempo y otra banda (piano, guitarra, urbano, marcha, electro o latino).
 * Todas comparten tonalidades vecinas, así el video cambia de verdad y sigue sonando a uno solo.
 */
const fs = require('node:fs');

const RATE = 48000;
const INTENTS = ['gancho', 'tension', 'historia', 'drama', 'silencio', 'epica', 'cierre'];
const LABELS = { gancho: 'Gancho', tension: 'Tensión', historia: 'Historia', drama: 'Emoción', silencio: 'Silencio', epica: 'Épica', cierre: 'Cierre' };
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ── Entender la intención ──────────────────────────────────────────────────
const CUES = {
  drama: /\b(murio|muerte|fallec\w*|llor\w*|lagrima\w*|triste\w*|dolor\w*|lesion\w*|pobre\w*|hambre|humild\w*|soledad|abandon\w*|retir\w*|despedida|adios|perdi(?:o|eron|mos)|derrota\w*|fracas\w*|elimin(?:ado|ados|aron)|descendi\w*|enferm\w*|accidente|padre|madre|abuel\w*|sacrific\w*|nunca pudo|no pudo|fall(?:o|aron))\b/g,
  tension: /\b(pero|sin embargo|problema\w*|polemic\w*|escandalo\w*|enfrent\w*|rival\w*|amenaz\w*|crisis|presion|nadie (?:sabia|esperaba|imaginaba)|secreto|misterio|de repente|entonces|penal\w*|ultimo minuto|traicion\w*|conflicto|pelea\w*|critic\w*|sospech\w*|por que|como es posible|riesgo|dud\w*|expuls\w*)\b/g,
  epica: /\b(campeon\w*|record\w*|historic\w*|leyenda\w*|gol(?:es|azo|azos)?|levant\w* (?:la|el) (?:copa|trofeo)|remont\w*|consagr\w*|gloria|hazana\w*|imparable|gano|ganaron|conquist\w*|invict\w*|triunf\w*|victoria\w*|el mejor|mas grande|increible|balon de oro|titulo\w*|final)\b/g
};
// «Perdió la final», «no ganó», «se quedó sin el título»: la palabra es de gloria, pero la frase no.
const DENIED = /\b(perdi(?:o|eron|mos)|fall(?:o|aron)|no (?:gano|pudo|logro|alcanzo|fue|llego)|sin (?:ganar|el titulo|la copa|gloria)|jamas (?:gano|levanto)|nunca (?:gano|levanto)|se (?:escapo|quedo sin)|elimin(?:ado|ados))\b/;

/** Emoción de una frase: { drama, tension, epica }. */
function feel(sentence) {
  const t = fold(sentence), n = k => (t.match(CUES[k]) || []).length;
  const out = { drama: n('drama') * 1.3, tension: n('tension') + (/\?/.test(sentence) ? 1.4 : 0), epica: n('epica') + (/!/.test(sentence) ? 0.5 : 0) };
  if (DENIED.test(t)) { out.drama += out.epica * 0.9 + 0.6; out.epica = 0; }
  return out;
}

/**
 * Momentos musicales del guion. `sentences` = [{ text, from, to }] en segundos del video final;
 * `hints` = [{ sentence, intent }] que propone la IA (opcional). Devuelve tramos seguidos que cubren todo el video.
 */
function plan(sentences, total, hints = []) {
  const list = (sentences || []).filter(s => s.to > s.from).sort((a, b) => a.from - b.from);
  if (!list.length || total < 12) return [{ from: 0, to: total, intent: 'historia' }];
  const hookEnd = (list.find(s => s.to >= Math.min(9, total * 0.12)) || list[0]).to;
  const closing = [...list].reverse().find(s => total - s.from >= Math.min(9, total * 0.08)) || list.at(-1);
  const asked = new Map((hints || []).filter(h => INTENTS.includes(h?.intent) && !['silencio', 'gancho', 'cierre'].includes(h.intent)).map(h => [Number(h.sentence), h.intent]));
  const raw = []; let last = 'historia', carried = 0;
  for (const [i, s] of list.entries()) {
    let intent;
    if (s.from < hookEnd - 0.01) intent = 'gancho';
    else if (s.from >= closing.from - 0.01) intent = 'cierre';
    else if (asked.has(i)) intent = last = asked.get(i);
    else if (asked.size) intent = last; // la IA marca dónde empieza cada momento; sigue hasta el próximo
    else {
      const f = feel(s.text), best = Object.entries(f).sort((a, b) => b[1] - a[1])[0];
      if (best[1] >= 1.2) { intent = last = best[0]; carried = 0; }
      else if (best[1] > 0 && best[0] === last) intent = last;
      else if (last !== 'historia' && carried++ < 1) intent = last; // una emoción no se apaga en una sola frase
      else intent = last = 'historia';
    }
    raw.push({ from: s.from, to: s.to, intent });
  }
  // Tramos seguidos, sin huecos y sin cambios nerviosos (nada dura menos de 9 s, salvo gancho y cierre).
  let out = [];
  for (const r of raw) { const p = out.at(-1); if (p && p.intent === r.intent) p.to = r.to; else out.push({ ...r }); }
  const min = Math.min(9, total / 6), fixed = x => x.intent === 'gancho' || x.intent === 'cierre';
  for (let i = 1; i < out.length - 1; i++) {
    if (fixed(out[i]) || out[i].to - out[i].from >= min) continue;
    const prev = out[i - 1], next = out[i + 1], into = !fixed(prev) && (fixed(next) || prev.to - prev.from <= next.to - next.from) ? prev : !fixed(next) ? next : null;
    if (!into) continue;
    if (into === prev) prev.to = out[i].to; else next.from = out[i].from;
    out.splice(i, 1); i = Math.max(0, i - 2);
  }
  out = out.reduce((a, r) => { const p = a.at(-1); if (p && p.intent === r.intent) p.to = r.to; else a.push(r); return a; }, []);
  // Un tramo larguísimo igual aburre: se parte y la segunda mitad lleva otra energía.
  for (let i = 0; i < out.length; i++) {
    const r = out[i], len = r.to - r.from; if (len < 55 || fixed(r)) continue;
    const cut = list.filter(s => s.from > r.from + 18 && s.from < r.to - 18).sort((a, b) => Math.abs(a.from - r.from - len / 2) - Math.abs(b.from - r.from - len / 2))[0]?.from;
    if (!cut) continue;
    const other = { historia: ['tension', 'drama'], tension: ['historia', 'drama'], epica: ['historia', 'tension'], drama: ['historia', 'tension'] }[r.intent].find(x => x !== out[i + 1]?.intent);
    out.splice(i + 1, 0, { from: cut, to: r.to, intent: other }); r.to = cut;
  }
  out[0].from = 0; out.at(-1).to = total;
  for (let i = 1; i < out.length; i++) out[i].from = out[i - 1].to;
  // La gran revelación llega después de un instante de silencio (una sola vez).
  const peak = out.map((r, i) => ({ r, i })).filter(x => x.r.intent === 'epica' && x.i > 0 && x.r.from > total * 0.3).sort((a, b) => (b.r.to - b.r.from) - (a.r.to - a.r.from))[0];
  if (peak && out[peak.i - 1].to - out[peak.i - 1].from > 6) { const before = out[peak.i - 1], at = before.to - 1.3; before.to = at; out.splice(peak.i, 0, { from: at, to: at + 1.3, intent: 'silencio' }); }
  return out.map(r => ({ from: Math.round(r.from * 1000) / 1000, to: Math.round(r.to * 1000) / 1000, intent: r.intent }));
}

/**
 * Momentos de un video por partes (puestos, datos, rondas…): cada una cambia de tema y la energía sube hacia el final.
 * `list` = [{ from, to, role, k, of, intent, hush }] en orden; `hush`: segundos de silencio antes de la gran revelación.
 */
function partsPlan(list, total) {
  const out = [], put = (from, to, intent, theme) => { if (to - from > 0.05) out.push({ from, to, intent, theme }); };
  list.forEach((x, i) => {
    let from = i ? x.from : 0; const to = i + 1 < list.length ? list[i + 1].from : total;
    if (x.hush) { put(from, from + x.hush, 'silencio', i); from += x.hush; }
    const intent = x.role === 'entrada' ? 'gancho' : x.role === 'cierre' ? 'cierre' : x.intent || 'historia', len = to - from;
    // Una parte larga respira a la mitad: baja un instante y vuelve con más fuerza.
    if (len > 26 && x.role === 'punto') { const cut = from + len * 0.46; put(from, cut, intent === 'epica' ? 'epica' : intent === 'tension' ? 'historia' : intent, i); put(cut, to, intent === 'historia' ? 'tension' : intent, i); }
    else put(from, to, intent, i);
  });
  return out.map(r => ({ from: Math.round(r.from * 1000) / 1000, to: Math.round(r.to * 1000) / 1000, intent: r.intent, theme: r.theme }));
}

// ── Composición ────────────────────────────────────────────────────────────
function random(seed) {
  let x = 2166136261; for (const c of String(seed)) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => { x = (x + 0x6D2B79F5) >>> 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
// Grados de la escala menor: siempre progresiones que funcionan en bandas sonoras.
const PROGRESSIONS = [[0, 5, 2, 6], [0, 3, 5, 6], [0, 6, 5, 6], [0, 2, 6, 3], [5, 6, 0, 0], [0, 5, 3, 6]];
const BRIGHT = [[0, 4, 5, 3], [0, 3, 4, 3], [0, 5, 3, 4], [3, 4, 0, 5]];
const MOTIFS = [[4, 2, 1, 0], [0, 2, 4, 2], [4, 5, 4, 2], [0, 1, 2, 4], [2, 4, 7, 4], [7, 4, 5, 2]];
const hz = midi => 440 * Math.pow(2, (midi - 69) / 12);

/** `tone`: { major, bpm } según el formato: más ligero en unas curiosidades, más lento en un recuerdo. */
function character(seed, tone = {}) {
  const r = random('banda|' + seed), pick = list => list[Math.floor(r() * list.length)];
  return { root: 45 + Math.floor(r() * 8), bpm: (92 + Math.floor(r() * 6) * 3) * (tone?.bpm || 1), scale: tone?.major ? MAJOR : MINOR, chords: pick(tone?.major ? BRIGHT : PROGRESSIONS), motif: pick(MOTIFS), answer: pick(MOTIFS), arp: pick([[0, 1, 2, 1], [0, 2, 1, 2], [2, 1, 0, 1], [0, 1, 2, 3]]) };
}

const BANDS = ['piano', 'guitarra', 'urbano', 'marcha', 'electro', 'latino'];
/** El tema de una parte: vecino del principal, pero con su propia melodía, acordes, tempo y banda. */
function themeOf(c, seed, i, tone = {}) {
  const r = random('tema|' + seed), first = Math.floor(r() * BANDS.length), turn = Math.floor(r() * 5) + 1, list = tone?.major ? BRIGHT : PROGRESSIONS, at = n => ((n % list.length) + list.length) % list.length, base = list.indexOf(c.chords), step = turn % BANDS.length === 5 ? 5 : 1;
  const motif = MOTIFS[(MOTIFS.indexOf(c.motif) + i * 2 + (i > 2 ? 1 : 0)) % MOTIFS.length], answer = MOTIFS[(MOTIFS.indexOf(c.motif) + i * 2 + 3) % MOTIFS.length];
  return { ...c, root: c.root + [0, 3, -2, 5, 2, 7, -4][i % 7], bpm: c.bpm * [1, 1.12, 0.9, 1.2, 1.03, 1.26, 0.95][i % 7], chords: list[at(base + i)], motif, answer, arp: [[0, 1, 2, 1], [0, 2, 1, 2], [2, 1, 0, 1], [0, 1, 2, 3]][(i + turn) % 4], band: BANDS[(first + i * step) % BANDS.length] };
}

/** Instrumentos: cada nota se calcula una vez y se reutiliza. */
function orchestra() {
  const cache = new Map(), noise = random('ruido');
  const TAU = Math.PI * 2;
  const make = {
    // Cuerdas: varias sierras apenas desafinadas, suavizadas.
    strings(freq, len) {
      const n = Math.round((len + 0.5) * RATE), L = new Float32Array(n), R = new Float32Array(n), det = [-0.0045, -0.0016, 0.0019, 0.0048], ph = [0.1, 0.43, 0.71, 0.9];
      let a = 0, b = 0, c = 0, d = 0; const cut = Math.min(0.5, 1 - Math.exp(-TAU * Math.min(2600, freq * 5 + 300) / RATE)), att = Math.min(0.5, len * 0.35);
      for (let i = 0; i < n; i++) {
        const t = i / RATE, env = Math.min(1, t / att) * (t > len ? Math.exp(-(t - len) * 9) : 1) * Math.min(1, (n - i) / 900); let l = 0, r = 0;
        for (let k = 0; k < 4; k++) { ph[k] += freq * (1 + det[k]) / RATE; if (ph[k] >= 1) ph[k] -= 1; const s = ph[k] * 2 - 1; if (k % 2) r += s; else l += s; }
        a += (l - a) * cut; b += (a - b) * cut; c += (r - c) * cut; d += (c - d) * cut; L[i] = (b * 0.8 + d * 0.3) * env * 0.5; R[i] = (d * 0.8 + b * 0.3) * env * 0.5;
      }
      return [L, R];
    },
    // Arco corto y rítmico.
    spiccato(freq) {
      const n = Math.round(0.34 * RATE), L = new Float32Array(n); let p = 0, q = 0.5, a = 0, b = 0;
      for (let i = 0; i < n; i++) { const t = i / RATE; p += freq / RATE; if (p >= 1) p -= 1; q += freq * 1.004 / RATE; if (q >= 1) q -= 1; const cut = 1 - Math.exp(-TAU * (500 + 2600 * Math.exp(-t * 16)) / RATE); a += (p + q - 1 - a) * cut; b += (a - b) * cut; L[i] = b * Math.min(1, t / 0.006) * Math.exp(-t * 11) * 0.8 * Math.min(1, (n - i) / 400); }
      return [L, L];
    },
    piano(freq, len) {
      const n = Math.round(Math.min(4, len + 1.4) * RATE), L = new Float32Array(n), w = [1, 0.42, 0.22, 0.11, 0.06, 0.03], dec = 1.5 + freq / 480;
      for (let k = 0; k < w.length; k++) { const f = freq * (k + 1) * Math.sqrt(1 + 0.0004 * (k + 1) * (k + 1)); if (f > 9000) break; const step = TAU * f / RATE, c2 = 2 * Math.cos(step); let s0 = 0, s1 = Math.sin(step); const dk = Math.exp(-(dec * (1 + k * 0.55)) / RATE); let e = w[k] * 0.5; for (let i = 0; i < n; i++) { L[i] += s0 * e; const s2 = c2 * s1 - s0; s0 = s1; s1 = s2; e *= dk; } }
      for (let i = 0; i < 90; i++) L[i] *= i / 90; for (let i = 0; i < 1200; i++) L[n - 1 - i] *= i / 1200;
      return [L, L];
    },
    // Metales graves para lo épico.
    brass(freq, len) {
      const n = Math.round((len + 0.35) * RATE), L = new Float32Array(n), R = new Float32Array(n); let p = 0, q = 0.3, a = 0, b = 0, c = 0;
      for (let i = 0; i < n; i++) { const t = i / RATE; p += freq / RATE; if (p >= 1) p -= 1; q += freq * 1.006 / RATE; if (q >= 1) q -= 1; const swell = Math.min(1, t / 0.14), env = swell * (t > len ? Math.exp(-(t - len) * 12) : 1) * (0.82 + 0.18 * Math.exp(-t * 2)) * Math.min(1, (n - i) / 700), cut = 1 - Math.exp(-TAU * (250 + 1300 * swell * env) / RATE); a += (p * 2 - 1 - a) * cut; b += (q * 2 - 1 - b) * cut; c += ((a + b) * 0.5 - c) * cut; L[i] = (c * 0.7 + a * 0.3) * env * 0.7; R[i] = (c * 0.7 + b * 0.3) * env * 0.7; }
      return [L, R];
    },
    bass(freq, len) {
      const n = Math.round((len + 0.12) * RATE), L = new Float32Array(n); let p = 0, a = 0, b = 0; const cut = 1 - Math.exp(-TAU * 420 / RATE), step = TAU * freq / RATE;
      for (let i = 0; i < n; i++) { const t = i / RATE; p += freq / RATE; if (p >= 1) p -= 1; a += (p * 2 - 1 - a) * cut; b += (a - b) * cut; L[i] = (Math.sin(step * i) * 0.7 + b * 0.55) * Math.min(1, t / 0.012) * (t > len ? Math.exp(-(t - len) * 40) : 1 - 0.35 * Math.min(1, t / len)) * 0.62 * Math.min(1, (n - i) / 500); }
      return [L, L];
    },
    kick() { const n = Math.round(0.42 * RATE), L = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / RATE; ph += TAU * (46 + 95 * Math.exp(-t * 34)) / RATE; L[i] = Math.sin(ph) * Math.exp(-t * 9) * 0.95 * Math.min(1, (n - i) / 400); } return [L, L]; },
    // Tambor grande de tráiler.
    taiko() { const n = Math.round(1.1 * RATE), L = new Float32Array(n), R = new Float32Array(n); let ph = 0, a = 0; for (let i = 0; i < n; i++) { const t = i / RATE; ph += TAU * (62 + 58 * Math.exp(-t * 20)) / RATE; a += ((noise() * 2 - 1) - a) * 0.09; const s = Math.sin(ph) * Math.exp(-t * 4.6) * 0.9 + a * Math.exp(-t * 17) * 1.4; L[i] = s * Math.min(1, (n - i) / 900); R[i] = L[i] * 0.94; } return [L, R]; },
    hat() { const n = Math.round(0.07 * RATE), L = new Float32Array(n); let prev = 0; for (let i = 0; i < n; i++) { const x = noise() * 2 - 1; L[i] = (x - prev) * 0.32 * Math.exp(-i / RATE * 75); prev = x; } return [L, L]; },
    clap() { const n = Math.round(0.24 * RATE), L = new Float32Array(n), R = new Float32Array(n); let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { const t = i / RATE, e = Math.exp(-t * 24); a += ((noise() * 2 - 1) - a) * 0.35; b += (a - b) * 0.05; c += ((noise() * 2 - 1) - c) * 0.35; L[i] = (a - b) * e * 0.62; R[i] = (c - b) * e * 0.62; } return [L, R]; },
    crash() { const n = Math.round(2.6 * RATE), L = new Float32Array(n), R = new Float32Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / RATE, x = noise() * 2 - 1, y = noise() * 2 - 1, e = Math.exp(-t * 2.1) * Math.min(1, (n - i) / 3000); L[i] = (x - a) * e * 0.2; R[i] = (y - b) * e * 0.2; a = x; b = y; } return [L, R]; },
    // Cuerda pulsada (Karplus-Strong): guitarra.
    pluck(freq) { const n = Math.round(1.5 * RATE), L = new Float32Array(n), N = Math.max(8, Math.round(RATE / freq)), buf = new Float32Array(N); let a = 0; for (let i = 0; i < N; i++) { a += ((noise() * 2 - 1) - a) * 0.55; buf[i] = a; } const loss = Math.pow(0.0009, 1 / (freq * 1.7)); let p = 0; for (let i = 0; i < n; i++) { const q = p + 1 === N ? 0 : p + 1, y = buf[p]; buf[p] = (buf[p] * 0.5 + buf[q] * 0.5) * loss; p = q; L[i] = y * 1.15 * Math.min(1, (n - i) / 1500); } return [L, L]; },
    marimba(freq) { const n = Math.round(0.6 * RATE), L = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE; L[i] = (Math.sin(TAU * freq * t) * Math.exp(-t * 8) + 0.32 * Math.sin(TAU * freq * 3.93 * t) * Math.exp(-t * 26)) * 0.7 * Math.min(1, t / 0.002) * Math.min(1, (n - i) / 400); } return [L, L]; },
    bell(freq) { const n = Math.round(1.7 * RATE), L = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE; L[i] = (Math.sin(TAU * freq * t + 1.6 * Math.exp(-t * 5) * Math.sin(TAU * freq * 2.01 * t)) * 0.6 + 0.16 * Math.sin(TAU * freq * 4.2 * t) * Math.exp(-t * 6)) * Math.exp(-t * 2.8) * Math.min(1, t / 0.003) * Math.min(1, (n - i) / 2000); } return [L, L]; },
    synth(freq) { const n = Math.round(0.3 * RATE), L = new Float32Array(n), R = new Float32Array(n); let p = 0, q = 0.37, a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / RATE, cut = 1 - Math.exp(-TAU * (400 + 5200 * Math.exp(-t * 18)) / RATE), e = Math.exp(-t * 9) * Math.min(1, t / 0.003) * Math.min(1, (n - i) / 500); p += freq / RATE; if (p >= 1) p -= 1; q += freq * 1.007 / RATE; if (q >= 1) q -= 1; a += ((p < 0.5 ? 1 : -1) * 0.6 + (q * 2 - 1) * 0.6 - a) * cut; b += (a - b) * cut; L[i] = b * e * 0.6; R[i] = (b * 0.6 + a * 0.4) * e * 0.55; } return [L, R]; },
    pad(freq, len) { const n = Math.round((len + 0.6) * RATE), L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE, e = Math.min(1, t / 0.6) * (t > len ? Math.exp(-(t - len) * 5) : 1) * Math.min(1, (n - i) / 1200), v = 1 + 0.003 * Math.sin(TAU * 4.6 * t), x = TAU * freq * t; L[i] = (Math.sin(x * v) + 0.45 * Math.sin(2 * x * 1.002) + 0.2 * Math.sin(3 * x)) * e * 0.34; R[i] = (Math.sin(x * 1.003) + 0.45 * Math.sin(2 * x * 0.998) + 0.2 * Math.sin(3 * x * v)) * e * 0.34; } return [L, R]; },
    sub(freq, len) { const n = Math.round((len + 0.15) * RATE), L = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / RATE; ph += TAU * freq * (1 + 1.6 * Math.exp(-t * 45)) / RATE; L[i] = Math.tanh(Math.sin(ph) * 1.7) * Math.exp(-t * 1.5) * (t > len ? Math.exp(-(t - len) * 30) : 1) * 0.75 * Math.min(1, (n - i) / 500); } return [L, L]; },
    snare() { const n = Math.round(0.2 * RATE), L = new Float32Array(n), R = new Float32Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / RATE, x = noise() * 2 - 1; a += (x - a) * 0.6; const s = (x - a) * Math.exp(-t * 26) * 0.55 + Math.sin(TAU * 190 * t) * Math.exp(-t * 34) * 0.5; b = x; L[i] = s * Math.min(1, (n - i) / 300); R[i] = L[i] * 0.9; } return [L, R]; },
    shaker() { const n = Math.round(0.11 * RATE), L = new Float32Array(n); let prev = 0; for (let i = 0; i < n; i++) { const t = i / RATE, x = noise() * 2 - 1; L[i] = (x - prev) * 0.24 * Math.min(1, t / 0.025) * Math.exp(-t * 34); prev = x; } return [L, L]; },
    conga(freq) { const n = Math.round(0.32 * RATE), L = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / RATE; ph += TAU * freq * (1 + 0.45 * Math.exp(-t * 60)) / RATE; L[i] = (Math.sin(ph) + (noise() * 2 - 1) * 0.35 * Math.exp(-t * 130)) * Math.exp(-t * 14) * 0.75 * Math.min(1, (n - i) / 400); } return [L, L]; },
    clave() { const n = Math.round(0.09 * RATE), L = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE; L[i] = Math.sin(TAU * 2480 * t) * Math.exp(-t * 62) * 0.4 * Math.min(1, t / 0.001); } return [L, L]; },
    riser(_f, len) { const n = Math.round(len * RATE), L = new Float32Array(n), R = new Float32Array(n); let a = 0, b = 0, c = 0, d = 0; for (let i = 0; i < n; i++) { const k = i / n, cut = 0.01 + 0.4 * k * k, e = k * k * 0.42 * Math.min(1, (n - i) / 240); a += ((noise() * 2 - 1) - a) * cut; b += (a - b) * cut * 0.3; c += ((noise() * 2 - 1) - c) * cut; d += (c - d) * cut * 0.3; L[i] = (a - b) * e; R[i] = (c - d) * e; } return [L, R]; }
  };
  return (name, midi = 0, len = 0) => { const key = name + '|' + midi + '|' + len.toFixed(2); if (!cache.has(key)) cache.set(key, make[name](hz(midi), len)); return cache.get(key); };
}

/** Un compás de cada banda. `hot`: energía (0–1); `grow`: cuánto avanzó la parte, para que nunca suene igual de principio a fin. */
function groove(band, { add, t, b, k, bar, chord, tune, degree, on, len, grow, hot, arp }) {
  const g = hot * (0.86 + 0.2 * grow), each = (step, fn) => { for (let i = 0; on(i * step); i++) fn(i, t + i * step * b); }, full = grow > 0.3 || k > 1, sing = bar % 2 === 1 || grow > 0.55;
  if (band === 'guitarra') {
    each(0.5, (i, at) => add(at, 'pluck', chord[arp[i % 4] % 3] + (i % 8 === 6 ? 24 : 12), 0, (i % 4 ? 0.34 : 0.48) * g, i % 2 ? 0.35 : -0.35, 0.22));
    add(t, 'pad', chord[0], len, 0.2 * g, 0, 0.35); add(t, 'bass', chord[0] - 12, len * 0.45, 0.42 * g, 0, 0.02); if (on(2.5)) add(t + 2.5 * b, 'bass', chord[0] - 12, b, 0.34 * g, 0, 0.02);
    each(0.5, (i, at) => add(at, 'shaker', 0, 0, (i % 2 ? 0.62 : 0.4) * g, 0.25, 0.05)); if (full) each(2, (i, at) => { add(at, 'kick', 0, 0, 0.42 * g, 0, 0.03); if (on(i * 2 + 1)) add(at + b, 'clap', 0, 0, 0.24 * g); });
    if (sing) each(1, (i, at) => add(at, 'pluck', degree(tune[i % 4], 2), 0, 0.42 * g, 0.1, 0.35));
  } else if (band === 'urbano') {
    add(t, 'sub', chord[0] - 12, 1.4 * b, 0.66 * g, 0, 0.02); if (on(2.5)) add(t + 2.5 * b, 'sub', chord[0] - 12, 1.1 * b, 0.52 * g, 0, 0.02); add(t, 'kick', 0, 0, 0.6 * g, 0, 0.02); if (on(2.5)) add(t + 2.5 * b, 'kick', 0, 0, 0.44 * g, 0, 0.02);
    if (on(2)) add(t + 2 * b, 'snare', 0, 0, 0.62 * g, 0, 0.16); each(0.25, (i, at) => add(at, 'hat', 0, 0, (i % 4 ? 0.2 : 0.36) * g, i % 2 ? 0.2 : -0.1, 0.03)); if (full && on(3.5)) for (let i = 0; i < 4; i++) add(t + (3.5 + i / 8) * b, 'hat', 0, 0, (0.18 + i * 0.05) * g, 0.2, 0.03);
    add(t, 'pad', chord[1], len, 0.17 * g, -0.3, 0.4); if (sing) for (const [i, x] of [0, 0.75, 1.5, 3].entries()) if (on(x)) add(t + x * b, 'bell', degree(tune[i], 2), 0, 0.27 * g, 0.15, 0.45);
  } else if (band === 'marcha') {
    each(0.25, (i, at) => add(at, 'snare', 0, 0, ([0.5, 0.14, 0.2, 0.14, 0.34, 0.14, 0.26, 0.2][i % 8]) * g, i % 2 ? 0.12 : -0.12, 0.14)); each(1, (i, at) => { if (i % 2 === 0) add(at, 'taiko', 0, 0, 0.36 * g, 0, 0.2); });
    each(0.5, (i, at) => add(at, 'spiccato', (i % 4 === 3 ? chord[1] : chord[0]) + 12, 0, (i % 2 ? 0.2 : 0.32) * g, i % 2 ? 0.35 : -0.35)); add(t, 'brass', chord[0], b * 1.4, 0.24 * g, -0.2, 0.25); if (on(2)) add(t + 2 * b, 'brass', chord[2], b * 1.4, 0.2 * g, 0.2, 0.25);
    if (sing) each(1, (i, at) => add(at, 'strings', degree(tune[i % 4], 2), b * 0.95, 0.2 * g, 0.1, 0.35));
  } else if (band === 'electro') {
    each(1, (i, at) => { add(at, 'kick', 0, 0, 0.6 * g, 0, 0.02); if (i % 2) add(at, 'clap', 0, 0, 0.34 * g); add(at + b / 2, 'hat', 0, 0, 0.36 * g, 0.2, 0.04); if (on(i + 0.5)) add(at + b / 2, 'bass', chord[0] - 12, b * 0.4, 0.5 * g, 0, 0.02); });
    each(0.25, (i, at) => add(at, 'synth', chord[arp[i % 4] % 3] + (i % 8 > 5 ? 24 : 12), 0, (i % 4 ? 0.17 : 0.27) * (full ? 1 : 0.6) * g, i % 2 ? 0.45 : -0.45, 0.2)); add(t, 'pad', chord[2], len, 0.16 * g, 0, 0.4);
    if (sing) each(1, (i, at) => add(at, 'bell', degree(tune[i % 4], 2), 0, 0.22 * g, 0.1, 0.4));
  } else {
    for (const x of [0, 1.5, 2.5, 3]) if (on(x)) add(t + x * b, 'clave', 0, 0, 0.34 * g, 0.4, 0.16); each(0.5, (i, at) => add(at, 'conga', [50, 57, 57, 50, 50, 57, 62, 57][i % 8], 0, (i % 4 === 3 ? 0.4 : 0.24) * g, i % 2 ? 0.25 : -0.25, 0.1));
    for (const [x, n] of [[0, 0], [1.5, 1], [3, 2]]) if (on(x)) add(t + x * b, 'bass', chord[n] - 12, b * 0.7, 0.44 * g, 0, 0.02); for (const [i, x] of [0.5, 1, 2, 2.5, 3.5].entries()) if (on(x)) for (const n of [0, 1]) add(t + x * b, 'marimba', chord[(i + n) % 3] + 24, 0, 0.26 * g, n ? 0.3 : -0.3, 0.2);
    each(0.25, (i, at) => add(at, 'shaker', 0, 0, (i % 2 ? 0.26 : 0.44) * g, -0.3, 0.04)); if (full) each(2, (i, at) => add(at, 'kick', 0, 0, 0.4 * g, 0, 0.03)); if (sing) each(1, (i, at) => add(at, 'marimba', degree(tune[i % 4], 3), 0, 0.32 * g, 0.05, 0.3));
  }
}

/** Partitura: lista de notas { at, inst, midi, len, gain, pan, wet }. */
function score(segments, total, seed, tone) {
  const main = character(seed, tone), notes = [], beats = []; let c = main, beat0 = 60 / c.bpm;
  const degree = (d, oct = 0) => c.root + 12 * (oct + Math.floor(d / 7)) + c.scale[((d % 7) + 7) % 7];
  const add = (at, inst, midi, len, gain, pan = 0, wet = 0.2) => { if (at < total - 0.03) notes.push({ at: Math.max(0, at), inst, midi, len: Math.min(len, Math.max(0.1, total - at)), gain, pan, wet }); };
  let bar = 0;
  for (const [index, seg] of segments.entries()) {
    const span = seg.to - seg.from, intent = seg.intent, next = segments[index + 1]?.intent, themed = Number.isInteger(seg.theme);
    c = themed ? themeOf(main, seed, seg.theme, tone) : main; beat0 = 60 / c.bpm; if (themed && segments[index - 1]?.theme !== seg.theme) bar = 0;
    if (intent === 'silencio') { add(seg.from, 'riser', 0, Math.max(0.3, span - 0.15), 0.35, 0, 0.3); continue; }
    // El compás se estira un poco para que el cambio caiga justo donde cambia la historia.
    const half = beat0 * 2, halves = Math.max(1, Math.round(span / half)), b = span / halves / 2, bars = Math.ceil(halves / 2);
    for (let i = 0; seg.from + i * b < seg.to - 0.05; i++) beats.push({ t: seg.from + i * b, down: i % 4 === 0 });
    // Cambio de tema: un golpe corto que se siente aunque estés hablando.
    if (themed && index && segments[index - 1].theme !== seg.theme && intent !== 'epica') { add(seg.from, 'crash', 0, 0, 0.22, 0, 0.3); add(seg.from, 'taiko', 0, 0, 0.36, 0, 0.3); }
    for (let k = 0; k < bars; k++, bar++) {
      const t = seg.from + k * 4 * b, beats = Math.min(4, (seg.to - t) / b), d = c.chords[bar % 4], len = beats * b, grow = bars > 1 ? k / (bars - 1) : 1, on = x => x < beats - 0.01;
      const chord = [degree(d), degree(d + 2), degree(d + 4)], tune = (bar >> 2) % 2 ? c.answer : c.motif;
      if (themed && c.band !== 'piano' && ['historia', 'tension', 'cierre'].includes(intent)) { groove(c.band, { add, t, b, k, bars, bar, chord, tune, d, degree, on, len, grow, hot: intent === 'tension' ? 1 : intent === 'cierre' ? 0.7 : 0.78, arp: c.arp }); if (intent === 'tension' && k === bars - 1 && next === 'epica') add(t, 'riser', 0, len, 0.5, 0, 0.3); continue; }
      if (intent === 'gancho') {
        if (!k) { add(t, 'taiko', 0, 0, 0.75, 0, 0.35); add(t, 'crash', 0, 0, 0.35, 0, 0.3); }
        for (let i = 0; on(i / 2); i++) add(t + i * b / 2, 'bass', chord[0] - 12, b * 0.42, i % 2 ? 0.34 : 0.46, 0, 0.02);
        for (let i = 0; on(i / 4); i++) add(t + i * b / 4, 'spiccato', chord[c.arp[i % 4] % 3] + 12, 0, i % 4 ? 0.26 : 0.4, i % 2 ? 0.35 : -0.35);
        for (let i = 0; on(i); i++) { if (i % 2 === 0) add(t + i * b, 'kick', 0, 0, 0.55, 0, 0.03); else add(t + i * b, 'clap', 0, 0, 0.3); add(t + (i + 0.5) * b, 'hat', 0, 0, 0.3, 0.2, 0.05); }
      } else if (intent === 'tension') {
        add(t, 'strings', chord[0], len, 0.3 + 0.1 * grow, 0, 0.35); if (k % 2) add(t, 'strings', chord[2], len, 0.17, 0.4, 0.35);
        for (let i = 0; on(i / 2); i++) add(t + i * b / 2, 'spiccato', (i % 4 === 3 ? chord[1] : chord[0]) + 12, 0, 0.17 + 0.11 * grow, i % 2 ? 0.3 : -0.3);
        for (let i = 0; on(i); i += 2) { add(t + i * b, 'kick', 0, 0, 0.42, 0, 0.08); add(t + (i + 0.35) * b, 'kick', 0, 0, 0.24, 0, 0.08); }
        for (let i = 0; grow > 0.5 && on(i / 2 + 0.25); i++) add(t + (i / 2 + 0.25) * b, 'hat', 0, 0, 0.18, 0.25, 0.05);
        if (k === bars - 1 && next === 'epica') add(t, 'riser', 0, len, 0.5, 0, 0.3);
      } else if (intent === 'historia') {
        for (const [i, n] of chord.entries()) add(t, 'strings', n + (i ? 0 : 12), len, 0.12, i - 1 && 0.4 * (i - 1), 0.35);
        for (let i = 0; on(i / 2); i++) add(t + i * b / 2, 'piano', chord[c.arp[i % 4] % 3] + 12 + (c.arp[i % 4] === 3 ? 12 : 0), b * 0.9, i % 4 ? 0.21 : 0.3, i % 2 ? 0.22 : -0.22, 0.28);
        add(t, 'bass', chord[0] - 12, len * 0.9, 0.36, 0, 0.02);
        if (bar % 2) for (let i = 0; on(i); i += 2) add(t + i * b, 'piano', degree(tune[(i / 2 + (bar >> 1)) % 4], 2), b * 1.8, 0.25, 0.1, 0.35);
        if (bars < 4 || k >= 2) { for (let i = 0; on(i); i++) { if (i % 2 === 0) add(t + i * b, 'kick', 0, 0, 0.38, 0, 0.03); add(t + (i + 0.5) * b, 'hat', 0, 0, 0.22, 0.2, 0.05); if (i % 2) add(t + i * b, 'hat', 0, 0, 0.3, -0.2, 0.05); } }
      } else if (intent === 'drama') {
        for (const [i, n] of chord.entries()) add(t, 'strings', n + 12, len, 0.15 + 0.05 * grow, (i - 1) * 0.5, 0.45);
        add(t, 'piano', chord[0], len, 0.34, -0.1, 0.4); if (on(2)) add(t + 2 * b, 'piano', chord[2], len / 2, 0.22, 0.1, 0.4);
        for (let i = 0; i < 2 && on(i * 2 + 1); i++) add(t + (i * 2 + 1) * b, 'piano', degree(tune[(i + (bar % 2) * 2) % 4], 2), b * 2, 0.27, 0.15, 0.5);
      } else if (intent === 'epica') {
        if (!k) { add(t, 'taiko', 0, 0, 0.95, 0, 0.4); add(t, 'crash', 0, 0, 0.55, 0, 0.35); }
        for (const [i, n] of chord.entries()) { add(t, 'strings', n + 12, len, 0.23, (i - 1) * 0.6, 0.35); add(t, 'brass', n, len * 0.92, 0.17, (i - 1) * 0.3, 0.3); }
        for (let i = 0; on(i / 4); i++) add(t + i * b / 4, 'spiccato', chord[c.arp[i % 4] % 3] + 12, 0, i % 4 ? 0.15 : 0.25, i % 2 ? 0.45 : -0.45);
        for (let i = 0; on(i / 2); i++) add(t + i * b / 2, 'bass', chord[0] - 12, b * 0.44, i % 2 ? 0.3 : 0.44, 0, 0.02);
        for (const x of [0, 1.5, 2, 3.5]) if (on(x)) add(t + x * b, 'taiko', 0, 0, x === 0 ? 0.62 : 0.4, x % 2 ? 0.2 : -0.1, 0.3);
        for (const x of [1, 3]) if (on(x)) add(t + x * b, 'clap', 0, 0, 0.34);
        for (let i = 0; on(i); i++) add(t + i * b, 'strings', degree(tune[i % 4], 2), b * 0.95, 0.24, 0.1, 0.4);
      } else {
        const fade = 1 - 0.45 * grow;
        for (const [i, n] of chord.entries()) add(t, 'strings', n + 12, len, 0.17 * fade, (i - 1) * 0.5, 0.4);
        for (let i = 0; on(i / 2); i++) add(t + i * b / 2, 'piano', chord[c.arp[i % 4] % 3] + 12, b, 0.24 * fade, i % 2 ? 0.2 : -0.2, 0.3);
        add(t, 'bass', chord[0] - 12, len * 0.9, 0.32 * fade, 0, 0.02);
        for (let i = 0; k < bars - 1 && on(i); i += 2) add(t + i * b, 'kick', 0, 0, 0.32 * fade, 0, 0.03);
      }
    }
  }
  // Acorde final: termina, no se corta.
  const end = Math.max(0, total - 2.4); for (const [i, n] of [0, 2, 4].entries()) { add(end, 'piano', degree(n, 1), 2.2, 0.3, (i - 1) * 0.3, 0.45); add(end, 'strings', degree(n, 1), 1.9, 0.14, (i - 1) * 0.5, 0.45); }
  add(end, 'taiko', 0, 0, 0.35, 0, 0.45);
  return { notes, character: main, beats };
}

/** Toca la partitura y la guarda como WAV estéreo de 16 bits. Cede el turno para no congelar la app. */
async function compose(file, segments, total, { seed = 1, signal, tone } = {}) {
  const frames = Math.round(total * RATE), L = new Float32Array(frames), R = new Float32Array(frames), WL = new Float32Array(frames), WR = new Float32Array(frames);
  const { notes, character: who } = score(segments, total, seed, tone), play = orchestra();
  const breathe = async () => { await new Promise(r => setImmediate(r)); if (signal?.aborted) throw Error('Cancelado.'); };
  let slice = Date.now(); const pause = async () => { if (Date.now() - slice > 22) { await breathe(); slice = Date.now(); } };
  for (const n of notes) {
    const [a, b] = play(n.inst, n.midi, ['strings', 'piano', 'brass', 'bass', 'riser', 'pad', 'sub'].includes(n.inst) ? Math.round(n.len * 20) / 20 || 0.05 : 0), at = Math.round(n.at * RATE), count = Math.min(a.length, frames - at);
    const gl = n.gain * Math.min(1, 1 - n.pan), gr = n.gain * Math.min(1, 1 + n.pan), wet = n.wet;
    for (let i = 0; i < count; i++) { const x = a[i] * gl, y = b[i] * gr, j = at + i; L[j] += x; R[j] += y; WL[j] += x * wet; WR[j] += y * wet; }
    await pause();
  }
  // Sala: ecos con amortiguación (Schroeder), distinta en cada lado.
  const room = async (src, dst, combs) => {
    const out = new Float32Array(frames), CHUNK = 96000;
    for (const [size, gain] of combs) { const buf = new Float32Array(size); let p = 0, low = 0; for (let from = 0; from < frames; from += CHUNK) { const to = Math.min(frames, from + CHUNK); for (let i = from; i < to; i++) { const y = buf[p]; low += (y - low) * 0.42; buf[p] = src[i] + low * gain; if (++p === size) p = 0; out[i] += y * 0.25; } await pause(); } }
    for (const size of [1051, 337]) { const buf = new Float32Array(size); let p = 0; for (let from = 0; from < frames; from += CHUNK * 5) { const to = Math.min(frames, from + CHUNK * 5); for (let i = from; i < to; i++) { const y = buf[p], x = out[i] + y * 0.5; buf[p] = x; out[i] = y - x * 0.5; if (++p === size) p = 0; } await pause(); } }
    for (let i = 0; i < frames; i++) dst[i] += out[i] * 0.9;
  };
  await room(WL, L, [[2473, .8], [2767, .79], [3217, .77], [3557, .76]]); await room(WR, R, [[2531, .8], [2843, .79], [3163, .77], [3617, .76]]);
  // Cierre suave y nivel seguro.
  const fade = Math.min(frames, Math.round(1.1 * RATE)); let peak = 0;
  for (let i = 0; i < fade; i++) { const k = i / fade; L[frames - 1 - i] *= k; R[frames - 1 - i] *= k; }
  const STEP = 240000, each = async work => { for (let from = 0; from < frames; from += STEP) { const to = Math.min(frames, from + STEP); for (let i = from; i < to; i++) work(i); await pause(); } };
  await each(i => { L[i] = Math.tanh(L[i] * 0.85); R[i] = Math.tanh(R[i] * 0.85); const m = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (m > peak) peak = m; });
  const g = 28000 / Math.max(peak, 0.05), pcm = new Int16Array(frames * 2); await each(i => { pcm[i * 2] = L[i] * g; pcm[i * 2 + 1] = R[i] * g; });
  const head = Buffer.alloc(44), bytes = pcm.byteLength; head.write('RIFF', 0); head.writeUInt32LE(36 + bytes, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(bytes, 40);
  const temp = file + '.parcial'; fs.writeFileSync(temp, Buffer.concat([head, Buffer.from(pcm.buffer)])); fs.renameSync(temp, file);
  return { file, notes: notes.length, character: who };
}

/** Dónde cae cada golpe de la música: así los cambios de imagen pueden caer con él. */
const grid = (segments, total, seed, tone) => score(segments, total, seed, tone).beats;
/** Los temas de un video, para comprobar que de verdad cambian. */
const themes = (seed, n, tone) => { const c = character(seed, tone); return Array.from({ length: n }, (_, i) => themeOf(c, seed, i, tone)); };

module.exports = { INTENTS, LABELS, BANDS, feel, plan, partsPlan, score, grid, themes, compose, character };
