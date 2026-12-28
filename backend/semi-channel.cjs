'use strict';
/**
 * Videos semilargos · memoria del canal: qué videos tienes, de quién habla cada uno y cuál va con el que estás haciendo.
 *
 * La lista sale de tu propio canal (YouTube Data API) y se guarda en este equipo. Todo lo que se menciona en un guion,
 * en una tarjeta o en la pantalla final sale de aquí: la IA solo redacta, no puede inventar un video que no existe.
 */
const formats = require('./semi-formats.cjs'), stages = require('./semi-scenes.cjs');
const { fold } = formats, short = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n), DAY = 86400000;

// ── La serie: los mejores del mundo, posición por posición ─────────────────
const SERIES = 'Los mejores del mundo, posición por posición';
/** `say`: cómo se nombra en voz alta · `re`: cómo se reconoce en un título. El orden es el de los capítulos. */
const SLOTS = [
  { key: 'arqueros', say: 'los mejores arqueros', re: /\b(arquer[oa]s?|porter[oa]s?|guardametas?)\b/, title: 'Los 5 mejores arqueros del mundo' },
  { key: 'centrales', say: 'los mejores defensas centrales', re: /\b(centrales|defensas?(?: centrales?)?|defensores|zaguer[oa]s?)\b/, title: 'Los 5 mejores defensas centrales del mundo' },
  { key: 'laterales', say: 'los mejores laterales', re: /\blateral(?:es)?\b/, title: 'Los 5 mejores laterales del mundo' },
  { key: 'mediocampistas', say: 'los mejores mediocampistas', re: /\b(mediocampistas?|centrocampistas?|volantes?|mediocentros?|medios)\b/, title: 'Los 5 mejores mediocampistas del mundo' },
  { key: 'extremos', say: 'los mejores extremos', re: /\b(extremos?|punteros?)\b/, title: 'Los 5 mejores extremos del mundo' },
  { key: 'delanteros', say: 'los mejores delanteros', re: /\b(delanter[oa]s?|goleador(?:es)?|centrodelanteros?)\b/, title: 'Los 5 mejores delanteros del mundo' },
  { key: 'once', say: 'el 11 ideal del mundo', re: /\b(?:once|11) ideal\b/, title: 'El 11 ideal del mundo' }
];
const OTHER = /\b(historias?|historic\w+|todos los tiempos|siglo|ecuador\w*|ecuatorian\w*|champions|premier|liga\w*|copa|mundial(?:es)?|libertadores|sudamerican\w*|peores|sub ?\d+)\b/;
/** Capítulo de la serie al que corresponde un título, o -1. «Los mejores arqueros de la historia» es otro video. */
const slotOf = title => { const t = fold(title); if (!/\b(mejor(?:es)?|ideal)\b/.test(t) || OTHER.test(t)) return -1; const i = SLOTS.findLastIndex(s => s.re.test(t)); return i; };

// ── De quién habla un video ────────────────────────────────────────────────
const LINK = new Set(['de', 'del', 'la', 'el', 'los', 'di', 'van', 'der', 'dos', 'da', 'junior', 'jr']);
/** Apellidos que comparten muchos futbolistas: solos no alcanzan para saber de quién es el video. */
const COMMON = new Set('martinez rodriguez gonzalez fernandez lopez perez sanchez garcia gomez diaz torres silva santos alvarez hernandez jimenez romero ramirez suarez ruiz castro vargas mendez valencia moreno medina ronaldo nunez herrera costa pereira oliveira araujo paz plata'.split(' '));
/** Cuánto trata un video de una persona: 3 es su nombre completo al empezar el título, 2 su apellido, 1 solo la menciona. */
function about(name, video) {
  const n = fold(name).split(' ').filter(w => w.length > 1 && !LINK.has(w)); if (!n.length) return 0;
  const raw = String(video.title).match(/[\p{L}\d'’]+/gu) || [], t = raw.map(w => fold(w).replace(/ /g, '')), at = t.indexOf(n.at(-1)); if (at < 0) return 0;
  const first = at <= 5; if (n.length > 1 && n.every(w => t.includes(w))) return first ? 3 : 1;
  if (n.at(-1).length < 5 || COMMON.has(n.at(-1))) return 0;
  // «Lautaro Martínez» no es «Emiliano Martínez»: si el título trae otro nombre delante, es otra persona.
  if (n.length > 1 && at && /^\p{Lu}\p{Ll}+$/u.test(raw[at - 1]) && !LINK.has(t[at - 1])) return 0; return first ? 2 : 1;
}
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu;
/** El título sin emojis, etiquetas ni signos repetidos, para leerlo o mostrarlo. */
const plain = title => short(String(title || '').replace(EMOJI, ' ').replace(/#[\p{L}\d_]+/gu, ' ').replace(/[:|–—-]{2,}/g, ' ').replace(/([!¡?¿])\1+/g, '$1').replace(/\s+([,.;:!?])/g, '$1'), 100).replace(/^[\s:|–—-]+|[\s:|–—-]+$/g, '');
const year = iso => Number(String(iso || '').slice(0, 4)) || 0;

/** ¿Se puede recomendar? Horizontal, público cuando salga el video nuevo y que no sea una transmisión. */
const usable = (v, at = Date.now(), not = '') => Boolean(v.id && v.id !== not && !v.tall && !/\ben vivo\b/.test(fold(v.title)) && !(v.seconds > 0 && v.seconds < 45) && (v.privacy === 'public' || v.publishAt && Date.parse(v.publishAt) <= at));
/** Noticias viejas: como recomendación general no sirven. */
const stale = (v, at) => at - Date.parse(v.at || 0) > 365 * DAY && /\b(sale|llega|llego|fichajes?|refuerzo|suspendid\w*|hoy|fuera|vs|analisis|previa|noticia\w*|gana|falla)\b/.test(fold(v.title));

/**
 * Los videos que van con este guion. `ctx`: { id, title, text, people, clubs, format, at }.
 * Devuelve { slot, people: [{ name, video }], options, seen, end, next, episode }.
 */
function choose(ctx, videos, own = {}) {
  const at = ctx.at || Date.now(), ok = videos.filter(v => usable(v, at, ctx.id)), slot = slotOf(ctx.title), title = fold(ctx.title), text = fold(ctx.text);
  const people = []; for (const name of [...new Set(ctx.people || [])]) { const best = ok.map(v => ({ v, n: about(name, v) })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n || String(b.v.at).localeCompare(String(a.v.at)))[0]; if (best && !people.some(p => p.video.id === best.v.id)) people.push({ name, video: best.v }); }
  const words = new Set(title.split(' ').filter(w => w.length > 4 && !/^(mejor|mejores|mundo|futbol|historia|jugador\w*)$/.test(w))), clubs = new Set((ctx.clubs || []).map(fold));
  const score = v => {
    const t = fold(v.title), s = slotOf(v.title), hero = people.find(p => p.video.id === v.id); let n = 0, why = '';
    if (slot >= 0 && s >= 0 && s !== slot) { n = 12 - Math.abs(slot - s) + (s < slot ? 1 : 0); why = 'es de la misma serie'; }
    else if (hero) { n = 6 + (title.includes(fold(hero.name).split(' ').at(-1)) ? 4 : 0); why = 'habla de ' + hero.name; }
    else { const same = t.split(' ').filter(w => words.has(w)).length, club = stages.clubsIn(v.title).find(c => clubs.has(fold(c))); if (same) { n += Math.min(6, same * 2.5); why = 'es del mismo tema'; } if (club) { n += 2.5; why ||= 'habla de ' + club; } if (v.format && v.format === ctx.format) { n += 1.5; why ||= 'es del mismo formato'; } if (stale(v, at)) n -= 5; }
    const age = (at - Date.parse(v.at || 0)) / DAY; return { video: v, ...(hero ? { name: hero.name } : {}), why: why || 'es de los más vistos', fit: n, n: n + Math.max(0, 1.5 - age / 240) + Math.min(1.2, Math.log10((v.views || 0) + 1) / 4) };
  };
  const options = ok.map(score).sort((a, b) => b.n - a.n), pick = id => options.find(o => o.video.id === id) || null;
  const auto = options[0] && options[0].n > 1 ? options[0] : null, seen = own.seen === 'no' ? null : pick(own.seen) || (auto && auto.fit >= 2 ? auto : null), end = seen || auto && own.seen !== 'no' && auto || (people[0] && own.seen !== 'no' ? pick(people[0].video.id) : null);
  // Lo que viene: el siguiente capítulo que aún no existe. Si lo escribiste tú, manda lo tuyo.
  const done = new Set(videos.filter(v => !v.tall).map(v => slotOf(v.title)).filter(s => s >= 0)); let next = null;
  if (own.next) next = { title: short(own.next, 90), say: short(own.next, 90).replace(/^\p{Lu}/u, c => /^(los|las|el|la|un|una)\b/i.test(own.next) ? c.toLowerCase() : c), mine: true };
  else if (own.next !== '' && slot >= 0) { const free = k => k !== slot && !done.has(k), later = SLOTS.findIndex((s, k) => k > slot && free(k)), i = later === SLOTS.length - 1 && SLOTS.some((s, k) => k < slot && free(k)) ? SLOTS.findIndex((s, k) => free(k)) : later; if (i >= 0) next = { title: SLOTS[i].title, say: SLOTS[i].say, slot: i }; }
  return { slot, episode: slot >= 0 ? { n: slot + 1, of: SLOTS.length, series: SERIES } : null, people: people.slice(0, 6), options: options.slice(0, 12), seen, end, next };
}
/** Siguiente capítulo de la serie que falta en el canal, si ya la empezaste. */
function pending(videos) { const done = new Set(videos.filter(v => !v.tall).map(v => slotOf(v.title)).filter(s => s >= 0)); if (!done.size) return null; const i = [...SLOTS.keys()].find(k => !done.has(k)); return i === undefined ? null : { title: SLOTS[i].title, slot: i, n: i + 1, of: SLOTS.length }; }

// ── Cómo se dice ───────────────────────────────────────────────────────────
const lower = s => /^(Los|Las|El|La|Un|Una|Cómo|Qué|Quién)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
/** De qué trata un video, dicho en pocas palabras. */
function topicOf(video, name = '') { const s = slotOf(video.title); if (s >= 0) return SLOTS[s].say; if (name) return name; return lower(plain(video.title).split(/\s*[:|…]\s*/)[0].replace(/[¿?¡!]/g, '').trim()); }
/** Frases para mencionar un video. Dicen «en el canal»: así sirven igual en YouTube y en TikTok. */
const SAY = {
  seen: (v, name = '') => { if (name && slotOf(v.title) < 0) return SAY.person(v, name); const t = topicOf(v), s = slotOf(v.title) >= 0; return s ? ['Ya tenemos un video de ' + t + ', y está aquí, en el canal. A ver si coincides conmigo.', 'Si te perdiste el video de ' + t + ', ya está en el canal.', 'De ' + t + ' ya hablamos: ese video está en el canal, para cuando termines este.'] : ['Ya tenemos un video sobre este tema, y está aquí, en el canal: ' + t + '.', 'Si esto te gusta, en el canal ya tenemos otro video: ' + t + '.']; },
  person: (v, name) => ['De ' + name + ' ya tenemos un video en el canal. Te espera cuando termines este.', 'La historia de ' + name + ' ya está en el canal, para después de este video.', 'Si quieres conocer mejor a ' + name + ', en el canal ya tenemos su video.'],
  next: n => ['No te pierdas el video de ' + n.say + '. Suscríbete y te llega.', 'Lo que viene en el canal: ' + n.say + '. Suscríbete para no perdértelo.', 'Y falta el video de ' + n.say + '. Suscríbete, que ahí habrá discusión.'],
  end: (v, name = '') => { const t = topicOf(v, name && 'la historia de ' + name); return [...(slotOf(v.title) >= 0 || name ? ['Si quieres seguir, en el canal ya tenemos el video de ' + t + ', y también vas a querer discutirlo.', 'Ahora mira el video de ' + t + ': está aquí mismo, en el canal.'] : ['Y si te quedaste con ganas, en el canal ya tenemos otro video: ' + t + '.', 'Ahora mira este otro video, que ya está en el canal: ' + t + '.'])]; }
};
const SAID = /\b(?:ya (?:tenemos|tengo|hicimos|hice|hay|hablamos|esta)\b.*\b(?:video|canal)|video\b.*\b(?:en el canal|aqui arriba|te lo dejo)|(?:esta|estan|te lo dejo|te espera) (?:aqui|arriba|en el canal)|en el canal (?:ya )?(?:tenemos|hay|esta)|mira (?:el|nuestro|este otro) video|ya esta en el canal)/;
const COMING = /\b(?:no te pierdas (?:el|nuestro|lo)|(?:proximo|siguiente) video|saldra (?:pronto|la|el)|lo que viene en el canal|falta el video|viene el video|pronto (?:sale|viene|haremos))\b/;
/**
 * Menciones que ya están escritas en el guion. `parts`: [[{ text, a, b }]], las frases de cada parte.
 * Un video sale una sola vez, salvo en la despedida, donde se puede repetir (`again`: se ve en pantalla, sin otra tarjeta).
 * Cada una sale con el video que nombra: en ese momento aparece en pantalla y ahí va su tarjeta.
 */
function mentions(parts, videos, links, at = Date.now(), not = '') {
  const ok = videos.filter(v => usable(v, at, not)), out = [], used = new Set(), preferred = [links?.seen?.video, links?.end?.video, ...(links?.people || []).map(p => p.video)].filter(Boolean);
  for (const [part, list] of parts.entries()) for (const [i, s] of list.entries()) {
    const f = fold(s.text); if (!SAID.test(f) || /\bsin video\b/.test(f)) continue; if (COMING.test(f) && !/\bya\b/.test(f)) continue;
    const near = [s.text, list[i + 1]?.text, list[i - 1]?.text].filter(Boolean); let hit = null;
    for (const [k, t] of near.entries()) {
      if (hit) break; const g = fold(t), names = [...stages.peopleIn(t), ...(links?.people || []).filter(p => g.includes(fold(p.name).split(' ').at(-1))).map(p => p.name)], pool = [...preferred, ...ok], slot = SLOTS.findIndex(x => x.re.test(g));
      hit = pool.find(v => names.some(n => about(n, v) >= 2)) || slot >= 0 && slot !== links?.slot && pool.find(v => slotOf(v.title) === slot) || null; if (hit || k) continue;
      const w = new Set(g.split(' ').filter(x => x.length > 4)), like = pool.map(v => ({ v, n: fold(v.title).split(' ').filter(x => w.has(x)).length })).sort((a, b) => b.n - a.n)[0]; if (like?.n >= 2) hit = like.v;
    }
    hit ||= part === parts.length - 1 ? links?.end?.video : links?.seen?.video; if (!hit) continue; const again = used.has(hit.id); if (again && (part < parts.length - 1 || out.some(m => m.part === part && m.video.id === hit.id))) continue; used.add(hit.id); out.push({ ...(again ? { again } : {}), part, sentence: i, a: s.a, b: s.b, text: s.text, video: hit });
  }
  return out.slice(0, 5);
}
const announces = text => COMING.test(fold(text)), cites = text => SAID.test(fold(text));

/** Lo que el prompt le cuenta a la IA de tu canal: solo videos reales, dónde nombrarlos y cómo. */
function guide(links, videos, { unit = 'SECCIÓN', middle = 3, last = '', at = Date.now(), not = '' } = {}) {
  const ok = videos.filter(v => usable(v, at, not)), named = ok.map(v => ({ v, who: stages.peopleIn(plain(v.title))[0] })).filter(x => x.who && !stale(x.v, at) && (x.v.seconds || 90) >= 60).sort((a, b) => (b.v.views || 0) - (a.v.views || 0)), who = []; for (const x of named) if (who.length < 25 && !who.some(y => fold(y.who) === fold(x.who))) who.push(x);
  if (!links?.seen && !links?.end && !links?.next && !who.length) return [];
  const out = ['OTROS VIDEOS DEL CANAL (una sola frase corta cada mención, dentro del tema y nunca como anuncio):'];
  if (links.seen) out.push('- Ya lo tenemos: al terminar ' + unit + ' ' + middle + ', di que ya tenemos en el canal el video de «' + short(links.seen.video.title, 100) + '» y deja una curiosidad sin contar lo que pasa en él. Ejemplo del tono: «' + SAY.seen(links.seen.video, links.seen.name)[0] + '»');
  if (who.length) out.push('- Historia de un jugador: si en este guion hablas de alguno de estos, justo después di que de él ya tenemos un video en el canal. Como máximo uno, y solo si ya ibas a hablar de él: ' + who.map(x => x.who).join(', ') + '.');
  if (links.next) out.push('- Lo que viene: en el cierre, anuncia el video de ' + links.next.say + ' con las palabras «no te pierdas», unido a la suscripción. No digas fechas ni «pronto»: el video se verá durante meses.');
  if (links.end) out.push('- La última frase de todo el guion invita a ver ahora «' + short(links.end.video.title, 100) + '», que ya está en el canal, con una duda que solo se resuelve viéndolo. No te despidas.');
  out.push('- Di siempre «en el canal». No nombres ningún otro video: solo existen estos.', '- Ninguna mención en los primeros 40 segundos' + (last ? ' ni en ' + last : '') + '.'); return out;
}
module.exports = { SERIES, SLOTS, SAY, slotOf, about, plain, usable, choose, pending, mentions, announces, cites, topicOf, guide, year };
