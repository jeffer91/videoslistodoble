'use strict';
/**
 * Videos largos directos · corte inteligente que aprende en tu PC.
 *
 * 1. `detect()` busca candidatos en la onda (cada 10 ms, banda de voz):
 *    pausas, respiraciones, muletillas tipo «eeh/mmm», clics o ruidos, frases
 *    repetidas (parecido acústico) y lo que sobra al inicio y al final de la toma.
 * 2. Cada candidato tiene unas pocas medidas (duración, profundidad respecto
 *    a la voz, variación, pico…) y se decide con lo aprendido: vecinos más
 *    cercanos entre tus ejemplos del mismo tipo + una regla de partida. Lo
 *    seguro se aplica; lo dudoso queda como sugerencia (sin cortar).
 * 3. `learn()` al aprobar una parte compara la propuesta con tus cortes finales:
 *    - corte borrado o restaurado = ejemplo malo;
 *    - corte que dejaste o sugerencia que activaste = ejemplo bueno;
 *    - corte nuevo tuyo = algo que faltó (se mide en la onda y se guarda);
 *    - bordes movidos = margen antes/después (también el del inicio de la toma).
 *
 * Todo se guarda en `Recursos/Directos/corte-inteligente.json`, por micrófono.
 * Nada sale del equipo.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store.cjs');

const VERSION = 1;
const TYPES = ['pausa', 'respiracion', 'muletilla', 'click', 'repeticion', 'inicio', 'final'];
const NAMES = { pausa: 'Pausas', respiracion: 'Respiraciones', muletilla: 'Muletillas («eeh», «mmm»)', click: 'Clics y ruidos', repeticion: 'Frases repetidas', inicio: 'Inicio de la toma', final: 'Final de la toma' };
// Probabilidad de partida (sin ejemplos) de que el corte sea bueno.
const PRIOR = { respiracion: 0.6, muletilla: 0.42, click: 0.62, repeticion: 0.42, inicio: 0.88, final: 0.88 };
const MODES = {
  suave: { minSilence: 0.9, before: 0.22, after: 0.32 },
  normal: { minSilence: 0.65, before: 0.16, after: 0.24 },
  fuerte: { minSilence: 0.45, before: 0.12, after: 0.2 },
};
const MAX_EXAMPLES = 300;

const file = root => path.join(root, 'Recursos', 'Directos', 'corte-inteligente.json');
const micKey = mic => String(mic || '').trim().toLowerCase().replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').slice(0, 120) || 'predeterminado';
const r3 = v => Math.round(v * 1000) / 1000;
const ema = (old, value, k) => old === null || old === undefined ? value : old * (1 - k) + value * k;

function emptyProfile(name = '') {
  return { name, pad: { before: null, after: null, start: null, end: null }, examples: [], history: [], parts: 0, updatedAt: null };
}
function readAll(root) {
  try {
    const data = JSON.parse(fs.readFileSync(file(root), 'utf8'));
    if (data?.version === VERSION && data.mics && typeof data.mics === 'object') return data;
  } catch {}
  return { version: VERSION, enabled: true, mics: {}, bootstrapped: false };
}
function writeAll(root, data) {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  store.atomic(file(root), data);
}
function profileOf(root, mic) {
  const all = readAll(root);
  return all.mics[micKey(mic)] || emptyProfile(mic);
}

// ── Medidas de la onda ─────────────────────────────────────────────────────
/** Envolvente (máximo en ±20 ms), suelo de ruido y nivel de voz de una toma. */
function analyse(levels, perSecond, duration) {
  const n = Math.min(levels.length, Math.ceil(duration * perSecond));
  const r = Math.max(1, Math.round(perSecond * 0.02));
  const env = new Array(n);
  for (let i = 0; i < n; i++) { let m = -200; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) m = Math.max(m, levels[j]); env[i] = m; }
  const sorted = env.slice().sort((a, b) => a - b);
  const low20 = sorted.slice(0, Math.max(1, Math.floor(n * 0.2)));
  const floor = low20[Math.floor(low20.length / 2)] ?? -90, voice = sorted[Math.floor(n * 0.95)] ?? -20;
  return { n, env, floor, voice, range: voice - floor, perSecond };
}
/** Medidas de un tramo [a, b) en segundos. */
function measure(an, a, b, duration) {
  const i0 = Math.max(0, Math.floor(a * an.perSecond)), i1 = Math.min(an.n, Math.max(i0 + 1, Math.ceil(b * an.perSecond)));
  const part = an.env.slice(i0, i1);
  const mean = part.reduce((x, y) => x + y, 0) / Math.max(1, part.length);
  const peak = Math.max(...part, -200);
  const std = Math.sqrt(part.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, part.length));
  const range = Math.max(8, an.range);
  return {
    dur: r3(b - a),
    depth: r3(Math.max(0, Math.min(1.5, (an.voice - mean) / range))), // 0 = como la voz, 1 = como el silencio
    peak: r3(Math.max(0, Math.min(1.5, (an.voice - peak) / range))),
    std: r3(Math.min(3, std / 6)),
    pos: r3(Math.min(1, Math.max(0, a / Math.max(0.1, duration)))),
  };
}

/** Tramos de voz con doble umbral (como el detector clásico) pero sin descartar los muy cortos. */
function runs(an, low, high) {
  const out = [];
  for (let i = 0; i < an.n;) {
    if (an.env[i] <= high) { i++; continue; }
    let a = i, b = i;
    while (b + 1 < an.n && an.env[b + 1] > high) b++;
    while (a > 0 && an.env[a - 1] > low) a--;
    while (b + 1 < an.n && an.env[b + 1] > low) b++;
    if (!out.length || a > out.at(-1).b + 1) out.push({ a, b }); else out.at(-1).b = Math.max(out.at(-1).b, b);
    i = b + 1;
  }
  return out.map(x => ({ start: x.a / an.perSecond, end: (x.b + 1) / an.perSecond }));
}

/** Envolvente de un tramo remuestreada a `k` puntos (para comparar frases). */
function shape(an, a, b, k = 40) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const t0 = a + (b - a) * i / k, t1 = a + (b - a) * (i + 1) / k;
    const i0 = Math.floor(t0 * an.perSecond), i1 = Math.max(i0 + 1, Math.ceil(t1 * an.perSecond));
    let m = -200; for (let j = i0; j < Math.min(an.n, i1); j++) m = Math.max(m, an.env[j]);
    out.push(m);
  }
  return out;
}
function correlation(x, y) {
  const n = Math.min(x.length, y.length), mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

// ── Decisión ───────────────────────────────────────────────────────────────
const VEC = f => [Math.log((f.dur || 0.01) + 0.05) * 1.2, f.depth * 1.5, f.peak, f.std, (f.sim || 0) * 1.5];
function knn(examples, type, f, k = 9) {
  const v = VEC(f);
  const near = examples.filter(e => e.type === type).map(e => ({ e, d: VEC(e.f).reduce((s, x, i) => s + (x - v[i]) ** 2, 0) })).sort((a, b) => a.d - b.d).slice(0, k);
  let w = 0, yes = 0;
  for (const { e, d } of near) { const q = Math.exp(-d / 0.2) * (e.weight || 1); w += q; yes += q * (e.good ? 1 : 0); }
  return { w, yes };
}
/** Probabilidad de que el corte sea bueno: regla de partida + tus ejemplos parecidos. */
function score(profile, type, f, mode) {
  const cfg = MODES[mode] || MODES.normal;
  // Respiración: solo se corta sola si es claramente más suave que la voz (una palabra dicha bajito queda como sugerencia).
  const prior = type === 'pausa' ? (f.dur >= cfg.minSilence ? 0.85 : f.dur >= cfg.minSilence * 0.7 ? 0.45 : 0.2)
    : type === 'respiracion' ? (f.peak >= 0.45 ? PRIOR.respiracion : 0.42) : PRIOR[type] ?? 0.5;
  // Pausas: si cortas una, cortas las más largas; si dejas una, dejas las más cortas (no se extrapola al revés).
  const examples = type !== 'pausa' ? profile.examples : profile.examples.filter(e => e.type !== 'pausa' || (e.good ? e.f.dur <= f.dur * 1.2 : e.f.dur >= f.dur / 1.2));
  const { w, yes } = knn(examples, type, f);
  return (prior * 2 + yes) / (2 + w);
}

/**
 * Candidatos de una toma con su decisión.
 * Devuelve [{ start, end, kind, reason, auto, enabled, suggested, f, p }].
 */
function detect(levels, perSecond, duration, { mode = 'normal', profile = emptyProfile() } = {}) {
  if (!levels?.length || duration < 1) return [];
  const an = analyse(levels, perSecond, duration);
  if (an.range < 8) return [];
  const cfg = MODES[mode] || MODES.normal;
  const pad = {
    before: profile.pad.before ?? cfg.before, after: profile.pad.after ?? cfg.after,
    start: profile.pad.start ?? cfg.before, end: profile.pad.end ?? cfg.after,
  };
  const low = an.floor + Math.max(4, an.range * 0.1), high = an.floor + Math.max(10, an.range * 0.25);
  const voiced = runs(an, low, high);
  if (!voiced.length) return [];
  const events = voiced.map(x => ({ ...x, f: measure(an, x.start, x.end, duration) }));
  // Habla «de verdad»: tramo de al menos 0,45 s que llega cerca del nivel de la voz.
  const real = e => e.end - e.start >= 0.45 && e.f.peak < 0.3;
  const firstReal = events.find(real), lastReal = [...events].reverse().find(real);
  if (!firstReal) return [];
  const out = [];
  const add = (type, start, end, reason, extra = {}) => {
    start = Math.max(0, start); end = Math.min(duration, end);
    if (end - start < 0.12) return;
    const f = { ...measure(an, start, end, duration), ...extra };
    out.push({ start: r3(start), end: r3(end), kind: type, reason, f, p: r3(score(profile, type, f, mode)) });
  };
  // Inicio y final de la toma: clic, respiración, «ok/eh» antes de hablar.
  if (firstReal.start - pad.start > 0.2) add('inicio', 0, firstReal.start - pad.start, 'Inicio antes de hablar (' + (firstReal.start).toFixed(1).replace('.', ',') + ' s)');
  if (duration - lastReal.end - pad.end > 0.2) add('final', lastReal.end + pad.end, duration, 'Final después de hablar');
  const inside = events.filter(e => e.start >= firstReal.start && e.end <= lastReal.end);
  // Sonidos cortos entre pausas: clic (muy corto y seco), respiración (suave) o muletilla (sostenida y plana).
  const lone = [];
  for (const [i, e] of inside.entries()) {
    const len = e.end - e.start, gapL = i ? e.start - inside[i - 1].end : 1, gapR = i < inside.length - 1 ? inside[i + 1].start - e.end : 1;
    if (len > 1.6 || gapL < 0.12 || gapR < 0.12 || e === firstReal || e === lastReal) continue;
    let type = null;
    if (len < 0.14) type = 'click';
    else if (len <= 0.9 && e.f.peak >= 0.28) type = 'respiracion';
    else if (len >= 0.25 && e.f.std < 0.45) type = 'muletilla';
    if (type) lone.push({ e, type });
  }
  const loneSet = new Set(lone.map(x => x.e));
  // Pausas entre sonidos de voz (los sonidos cortos se tratan aparte, así la pausa se mide entera).
  const speech = inside.filter(e => !loneSet.has(e));
  for (let i = 1; i < speech.length; i++) {
    const a = speech[i - 1].end, b = speech[i].start;
    if (b - a < 0.25) continue;
    const between = lone.filter(x => x.e.start >= a && x.e.end <= b);
    // Si en medio hay un sonido corto, cada lado es su propia pausa.
    const cuts = [a, ...between.flatMap(x => [x.e.start, x.e.end]), b];
    for (let k = 0; k < cuts.length; k += 2) {
      const s0 = cuts[k], s1 = cuts[k + 1];
      // En pausas cortas el margen se reduce (como mucho un 30 % por lado) para que quede algo que cortar.
      const g = s1 - s0;
      if (g >= 0.25) add('pausa', s0 + Math.min(pad.after, g * 0.3), s1 - Math.min(pad.before, g * 0.3), 'Pausa de ' + (s1 - s0).toFixed(1).replace('.', ',') + ' s', { dur: r3(s1 - s0) });
    }
  }
  for (const { e, type } of lone) add(type, e.start - 0.03, e.end + 0.03, { click: 'Clic o ruido', respiracion: 'Respiración', muletilla: 'Muletilla («eeh», «mmm»)' }[type]);
  // Frases repetidas: dos frases seguidas con la misma forma de onda → se quita la primera (el intento fallido).
  const phrases = [];
  for (const e of speech) { const last = phrases.at(-1); if (last && e.start - last.end < 0.35) last.end = e.end; else phrases.push({ start: e.start, end: e.end }); }
  for (let i = 1; i < phrases.length; i++) {
    const A = phrases[i - 1], B = phrases[i], la = A.end - A.start, lb = B.end - B.start, gap = B.start - A.end;
    if (la < 0.6 || la > 7 || gap > 3 || lb < la * 0.8) continue; // B puede seguir hablando después de repetir
    const sim = correlation(shape(an, A.start, A.end), shape(an, B.start, B.start + la));
    // Solo la frase A: la pausa entre las dos ya es su propio corte (no se pisan).
    if (sim >= 0.72) add('repeticion', A.start - 0.05, A.end + Math.min(pad.after, gap / 2), 'Frase repetida (parecido ' + Math.round(sim * 100) + ' %)', { sim: r3(sim) });
  }
  // Seguro → se aplica; dudoso → sugerencia sin cortar; improbable → no se muestra.
  const list = out.filter(c => c.p >= 0.3).map(c => ({ ...c, auto: true, enabled: c.p >= 0.5, suggested: c.p < 0.5 }));
  list.sort((a, b) => a.start - b.start);
  // Sin solapes: gana el más probable.
  const clean = [];
  for (const c of list) {
    const o = clean.find(x => Math.min(x.end, c.end) - Math.max(x.start, c.start) > 0.02);
    if (!o) { clean.push(c); continue; }
    if (c.p > o.p) clean.splice(clean.indexOf(o), 1, c);
  }
  return clean.sort((a, b) => a.start - b.start);
}

// ── Aprendizaje ────────────────────────────────────────────────────────────
const overlap = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/**
 * Aprende de una parte aprobada. `proposal.cuts` es lo que propuso la app (con
 * ids y medidas); `finalCuts` lo que quedó. `levels` (opcional) mide tus cortes nuevos.
 * Devuelve el perfil actualizado y un resumen.
 */
function learn(profile, proposal, finalCuts, { levels = null, perSecond = 100, duration = 0 } = {}) {
  const p = JSON.parse(JSON.stringify(profile || emptyProfile()));
  const sum = { good: 0, bad: 0, missed: 0, moved: 0, applied: 0, kept: 0 };
  const byId = new Map(finalCuts.map(c => [c.id, c]));
  const example = (type, f, good, weight = 1) => { p.examples.push({ type, f, good, weight, at: Date.now() }); good ? sum.good++ : sum.bad++; };
  for (const c of proposal.cuts || []) {
    const fin = byId.get(c.id);
    // También cuenta como «bien» si lo cortaste tú a mano encima (con tus propios bordes).
    const mine = finalCuts.find(x => !x.auto && x.enabled !== false && overlap(x, c) > 0.5 * Math.min(c.end - c.start, x.end - x.start));
    const on = Boolean(fin && fin.enabled !== false && !fin.deleted) || Boolean(mine);
    if (c.suggested) {
      // Una sugerencia que activaste es buena; una que dejaste sin activar cuenta poco como mala.
      if (on) { example(c.kind, c.f, true, 1.5); sum.missed++; } else example(c.kind, c.f, false, 0.4);
      continue;
    }
    sum.applied++;
    if (!on) { example(c.kind, c.f, false, 1.5); continue; }
    sum.kept++;
    example(c.kind, c.f, true);
    if (!fin || fin.enabled === false) continue; // lo rehiciste a mano: sin margen que aprender
    // Bordes movidos: margen que deja antes/después de la voz.
    const ds = fin.start - c.start, de = fin.end - c.end;
    if ((Math.abs(ds) > 0.02 || Math.abs(de) > 0.02) && Math.abs(ds) < 0.8 && Math.abs(de) < 0.8) {
      sum.moved++;
      if (c.kind === 'inicio') p.pad.start = r3(Math.max(0.02, Math.min(0.8, ema(p.pad.start, (proposal.pad?.start ?? 0.16) - de, 0.5))));
      else if (c.kind === 'final') p.pad.end = r3(Math.max(0.02, Math.min(0.8, ema(p.pad.end, (proposal.pad?.end ?? 0.24) + ds, 0.5))));
      else {
        if (Math.abs(ds) > 0.02) p.pad.after = r3(Math.max(0.02, Math.min(0.8, ema(p.pad.after, (proposal.pad?.after ?? 0.24) + ds, 0.35))));
        if (Math.abs(de) > 0.02) p.pad.before = r3(Math.max(0.02, Math.min(0.8, ema(p.pad.before, (proposal.pad?.before ?? 0.16) - de, 0.35))));
      }
    }
  }
  // Cortes tuyos que la app no propuso: se miden en la onda y se guardan como lo que faltó.
  const own = finalCuts.filter(c => !c.auto && c.enabled !== false && !(proposal.cuts || []).some(x => overlap(x, c) > 0.5 * Math.min(c.end - c.start, x.end - x.start)));
  const an = levels && duration ? analyse(levels, perSecond, duration) : null;
  for (const c of own) {
    sum.missed++;
    if (!an) continue;
    const f = measure(an, c.start, c.end, duration);
    const type = c.start < 0.05 ? 'inicio' : c.end > duration - 0.05 ? 'final' : f.depth > 0.75 ? 'pausa' : f.dur < 0.14 ? 'click' : f.dur <= 0.9 && f.peak >= 0.28 ? 'respiracion' : f.dur > 1.2 ? 'repeticion' : 'muletilla';
    if (type === 'pausa') {
      // Duración de la pausa entera (hasta la voz a cada lado), igual que la miden los candidatos.
      const low = an.floor + Math.max(4, an.range * 0.1);
      let i0 = Math.floor(c.start * perSecond), i1 = Math.min(an.n - 1, Math.ceil(c.end * perSecond));
      while (i0 > 0 && an.env[i0 - 1] <= low) i0--;
      while (i1 < an.n - 1 && an.env[i1 + 1] <= low) i1++;
      f.dur = r3((i1 - i0 + 1) / perSecond);
    }
    if (type === 'repeticion') f.sim = 0.8;
    example(type, f, true, 1.5);
  }
  // Se quedan los ejemplos más recientes de cada tipo.
  const keep = [];
  for (const t of TYPES) keep.push(...p.examples.filter(e => e.type === t).slice(-MAX_EXAMPLES));
  p.examples = keep;
  const total = sum.applied + sum.missed;
  p.history = [...(p.history || []), { at: new Date().toISOString(), ...sum, accuracy: total ? r3(sum.kept / total) : null }].slice(-30);
  p.parts = (p.parts || 0) + 1;
  p.updatedAt = new Date().toISOString();
  return { profile: p, summary: sum };
}

/** Reglas en palabras sencillas + precisión de las últimas partes. */
function explain(profile, mode = 'normal') {
  const cfg = MODES[mode] || MODES.normal;
  const p = profile || emptyProfile();
  const s = v => v.toFixed(2).replace('.', ',');
  const rules = [];
  // Pausa mínima: la duración más corta que ya se corta (con medidas típicas de silencio).
  let min = null;
  for (let d = 0.25; d <= 2.5; d += 0.05) if (score(p, 'pausa', { dur: d, depth: 1, peak: 0.9, std: 0.2, pos: 0.5 }, mode) >= 0.5) { min = d; break; }
  rules.push(min === null ? 'Casi no corto pausas.' : 'Corto las pausas desde ' + s(min) + ' s.');
  rules.push('Dejo ' + s(p.pad.before ?? cfg.before) + ' s antes de que hables y ' + s(p.pad.after ?? cfg.after) + ' s después.');
  rules.push('Al empezar la toma dejo ' + s(p.pad.start ?? cfg.before) + ' s antes de la primera palabra; al terminar, ' + s(p.pad.end ?? cfg.after) + ' s.');
  for (const t of ['respiracion', 'muletilla', 'click', 'repeticion', 'inicio']) {
    const ex = p.examples.filter(e => e.type === t);
    const w = ex.reduce((a, e) => a + (e.weight || 1), 0), yes = ex.reduce((a, e) => a + (e.good ? e.weight || 1 : 0), 0);
    const rate = (PRIOR[t] * 2 + yes) / (2 + w);
    const what = NAMES[t];
    if (ex.length < 3) rules.push(what + ': aún aprendiendo (' + (PRIOR[t] >= 0.5 ? 'los corto' : 'te los sugiero sin cortar') + ').');
    else rules.push(what + ': ' + (rate >= 0.65 ? 'los corto' : rate >= 0.45 ? 'depende del caso' : rate >= 0.3 ? 'te los sugiero sin cortar' : 'los dejo') + ' (' + ex.length + ' ejemplos).');
  }
  const recent = (p.history || []).slice(-10).filter(h => h.accuracy !== null);
  const accuracy = recent.length ? Math.round(100 * recent.reduce((a, h) => a + h.kept, 0) / Math.max(1, recent.reduce((a, h) => a + h.applied + h.missed, 0))) : null;
  return { rules, accuracy, parts: p.parts || 0, examples: p.examples.length, trend: (p.history || []).slice(-10).map(h => h.accuracy === null ? null : Math.round(h.accuracy * 100)) };
}

// ── Guardar, olvidar, arrancar desde proyectos ya editados ─────────────────
function save(root, mic, profile) {
  const all = readAll(root);
  all.mics[micKey(mic)] = { ...profile, name: profile.name || mic || 'Micrófono predeterminado' };
  writeAll(root, all);
  return all.mics[micKey(mic)];
}
function forget(root, mic = null) {
  const all = readAll(root);
  if (mic === null) all.mics = {}; else delete all.mics[micKey(mic)];
  all.bootstrapped = true; // «empezar de cero»: no vuelve a aprender solo de los proyectos anteriores
  writeAll(root, all);
  return all;
}
function status(root, mic, mode) {
  const all = readAll(root);
  const p = all.mics[micKey(mic)] || emptyProfile(mic);
  return { enabled: all.enabled !== false, mic: micKey(mic), name: p.name || mic || 'Micrófono predeterminado', bootstrapped: all.bootstrapped, mics: Object.entries(all.mics).map(([k, v]) => ({ key: k, name: v.name || k, parts: v.parts || 0 })), ...explain(p, mode) };
}
function setEnabled(root, enabled) { const all = readAll(root); all.enabled = enabled !== false; writeAll(root, all); return all.enabled; }

/**
 * Primer arranque: aprende de las partes ya aprobadas en tus proyectos de este PC
 * (sus cortes finales son lo que tú dejaste). `levelsOf(project, section)` mide la onda.
 */
async function bootstrap(root, projects, levelsOf, { mode = 'normal', limit = 40, onProgress = () => {} } = {}) {
  const all = readAll(root);
  const parts = [];
  for (const project of projects) for (const s of project.sections || []) if ((s.approved || s.steps?.limpiar) && s.take && (s.cuts || []).length) parts.push({ project, s });
  let done = 0;
  for (const { project, s } of parts.slice(-limit)) {
    onProgress({ done, total: Math.min(limit, parts.length) });
    try {
      const levels = await levelsOf(project, s);
      const key = micKey(s.take.mic);
      const profile = all.mics[key] || emptyProfile(s.take.mic);
      // Lo que la app habría propuesto (sin aprendizaje) frente a lo que quedó aprobado.
      const proposed = detect(levels, 100, s.take.duration, { mode, profile: emptyProfile() }).map((c, i) => ({ ...c, id: 'b' + i }));
      const finals = s.cuts.map(c => ({ ...c }));
      for (const c of proposed) {
        const f = finals.find(x => x.enabled !== false && overlap(x, c) > 0.5 * (c.end - c.start));
        if (f) f.id = c.id;
      }
      const { profile: next } = learn(profile, { cuts: proposed, pad: MODES[mode] }, finals.map(c => ({ ...c, auto: proposed.some(x => x.id === c.id) })), { levels, perSecond: 100, duration: s.take.duration });
      next.history = next.history.slice(0, -1); // el arranque no cuenta para la precisión
      all.mics[key] = next;
      done++;
    } catch {}
  }
  all.bootstrapped = true;
  writeAll(root, all);
  return { parts: done };
}

module.exports = { TYPES, NAMES, MODES, micKey, detect, learn, explain, score, analyse, measure, readAll, profileOf, save, forget, status, setEnabled, bootstrap, emptyProfile, file };
