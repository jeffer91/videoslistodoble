'use strict';
/**
 * Videos semilargos · los datos que dices, listos para dibujar al lado.
 *
 * Lee una frase y devuelve qué cifra trae y cómo se entiende mejor: un porcentaje es un anillo, un precio una etiqueta,
 * una altura una regla, un tiempo un calendario, varios títulos sus copas. Solo usa cifras escritas en el guion:
 * si no entiende una, no dibuja nada.
 */
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const WORDS = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100 };
const N = '(\\d{1,3}(?:[.\\s]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?|' + Object.keys(WORDS).join('|') + ')';
const shown = raw => WORDS[raw] !== undefined ? String(WORDS[raw]) : raw.replace(/\s/g, '.'), value = raw => WORDS[raw] ?? Number(/^\d{1,3}([.\s]\d{3})+$/.test(raw) ? raw.replace(/[.\s]/g, '') : raw.replace(',', '.'));
const re = (body, flags = 'g') => new RegExp('(?<![\\w.,-])' + body, flags);
const TITLES = 'titulos?|trofeos?|copas?(?: america| del rey| del mundo| libertadores)?|champions|mundiales|ligas?|eurocopas?|balones de oro|guantes? de oro|botas? de oro|zamoras?|europa leagues?|supercopas?|campeonatos?';
const COUNT = { final: 'finales', gol: 'goles', partido: 'partidos', encuentro: 'partidos', atajada: 'atajadas', parada: 'atajadas', penal: 'penales', penalti: 'penales', asistencia: 'asistencias', punto: 'puntos', minuto: 'minutos', jornada: 'jornadas', voto: 'votos', remate: 'remates', disparo: 'remates', tiro: 'tiros', pase: 'pases', regate: 'regates', tarjeta: 'tarjetas', expulsion: 'expulsiones', convocatoria: 'convocatorias', temporada: 'temporadas', victoria: 'victorias', triunfo: 'victorias', derrota: 'derrotas', empate: 'empates', club: 'clubes', equipo: 'equipos', jugador: 'jugadores', hincha: 'hinchas', aficionado: 'aficionados', hattrick: 'hat-tricks', kilometro: 'kilómetros', seguidor: 'seguidores', espectador: 'espectadores' };
const NOUN = 'arcos? en cero|porterias? a cero|vallas? invictas?|(?:finales|goles|gol|partidos?|encuentros?|atajadas?|paradas?|penal(?:es|tis?)?|asistencias?|puntos?|minutos?|jornadas?|votos?|remates?|disparos?|tiros?|pases?|regates?|tarjetas?|expulsion(?:es)?|convocatorias?|temporadas?|victorias?|triunfos?|derrotas?|empates?|clubes|club|equipos?|jugador(?:es)?|hinchas?|aficionados?|kilometros?|seguidores|espectadores)';
const nounOf = raw => /arco|porteria|valla/.test(raw) ? 'arcos en cero' : COUNT[Object.keys(COUNT).filter(k => raw.startsWith(k)).sort((a, b) => b.length - a.length)[0]] || raw;
const cut = (s, n) => { let t = String(s || '').replace(/\s+/g, ' ').trim(); if (t.length > n) { t = t.slice(0, n + 1).replace(/\s+\S*$/, ''); } return t.replace(/[\s,;:]+(?:de|del|la|el|los|las|que|en|con|y|a|le|un|una|por|para|su|al)?$/i, ''); };
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

/** Datos de una frase, en el orden en que se dicen: [{ kind, at, raw, ...campos }]. */
function read(text) {
  const src = String(text || '').normalize('NFC'), f = fold(src), out = [], used = []; if (f.length !== src.length) return [];
  const free = (a, b) => !used.some(([x, y]) => a < y && b > x), put = (m, o, len = m[0].length) => { if (!free(m.index, m.index + len)) return; used.push([m.index, m.index + len]); out.push({ at: m.index, raw: m[1], ...o }); }, more = m => /\b(mas de|por encima de|superando los) $/.test(f.slice(Math.max(0, m.index - 22), m.index)) ? '+' : '', year = /\b(19[5-9]\d|20[0-4]\d)\b/.exec(f)?.[1] || '';
  for (const m of f.matchAll(re(N + '\\s*(?:%|por ciento)'))) { const v = value(m[1]); if (!(v > 0 && v <= 100)) continue; const tail = src.slice(m.index + m[0].length), after = cut(tail.split(/[.,;:!?…]| que | y /)[0].replace(/^\s*(?:de|del)\s+/, m => m.trim() + ' '), 34); put(m, { kind: 'anillo', value: shown(m[1]), label: after }); }
  for (const m of f.matchAll(re(N + '\\s*(mil millones|millones|millon|mil)?\\s*(?:de\\s+)?(euros|dolares|libras|€|\\$)(?!\\w)'))) put(m, { kind: 'precio', value: more(m) + shown(m[1]), unit: [m[2] === 'millon' ? 'millones' : m[2], { dolares: 'dólares', '€': 'euros', $: 'dólares' }[m[3]] || m[3]].filter(Boolean).join(' de ').replace('mil de', 'mil'), note: year });
  for (const m of f.matchAll(re(N + '\\s*millones(?!\\w)'))) if (/\b(cost\w*|pag\w*|vale\w*|valor|precio|clausula|fich\w*|traspas\w*|oferta\w*|por|invirt\w*|salario|gan\w*)\b/.test(f.slice(Math.max(0, m.index - 60), m.index + 60))) put(m, { kind: 'precio', value: more(m) + shown(m[1]), unit: 'millones', note: year });
  for (const m of f.matchAll(re('([12][.,]\\d{2})\\s*(?:metros|m\\b)'))) put(m, { kind: 'altura', value: m[1].replace('.', ',') });
  for (const m of f.matchAll(re('(1[4-9]\\d|2[0-2]\\d)\\s*(?:cm|centimetros)'))) put(m, { kind: 'altura', value: m[1][0] + ',' + m[1].slice(1) });
  for (const m of f.matchAll(re(N + '\\s+(' + TITLES + ')(?!\\w)'))) { const n = value(m[1]); if (Number.isInteger(n) && n >= 2 && n <= 40) put(m, { kind: 'copas', value: String(n), label: cap(src.slice(m.index + m[0].length - m[2].length, m.index + m[0].length)) }); }
  for (const m of f.matchAll(re(N + '\\s+(anos|meses|semanas|dias)(?!\\w)'))) { const before = f.slice(Math.max(0, m.index - 34), m.index), after = f.slice(m.index, m.index + 60), n = value(m[1]); if (!(n >= 2)) continue; const age = m[2] === 'anos' && /\b(con|tiene|tenia|cumpl\w+|a los|de)( solo| apenas)? $/.test(before) && n >= 5 && n <= 60, out = /\b(fuera|sin jugar|de baja|lesion\w*|recuper\w*|ausent\w*)\b/.test(before + after); put(m, { kind: 'tiempo', value: more(m) + shown(m[1]), unit: { anos: 'años', dias: 'días' }[m[2]] || m[2], label: age ? 'de edad' : out ? 'fuera de las canchas' : '' }); }
  for (const m of f.matchAll(re(N + '\\s+(?:\\w+\\s+)?(' + NOUN + ')(?!\\w)'))) {
    const n = value(m[1]); if (!(n >= 2) || /\bcada $/.test(f.slice(Math.max(0, m.index - 8), m.index))) continue; const before = f.slice(Math.max(0, m.index - 40), m.index), after = f.slice(m.index + m[0].length, m.index + m[0].length + 34); let label = nounOf(m[2]);
    if (label === 'goles') label = /\b(recibi\w*|encaj\w*|le (?:hicieron|marcaron|metieron)|concedi\w*)\b/.test(before + ' ' + after) ? 'goles recibidos' : label; if (label === 'partidos' && /^\s*(?:sin (?:recibir|encajar)|invict)/.test(after)) label = /invict/.test(after) ? 'partidos invicto' : 'partidos sin recibir goles'; if (label === 'penales' && /\b(ataj\w*|detuv\w*|par\w*|tap\w*)\b/.test(before)) label = 'penales atajados';
    put(m, { kind: 'dato', value: more(m) + shown(m[1]), label });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** ¿Se dice esa cifra en este trozo de la frase? */
const says = (beat, raw) => new RegExp('(?<![\\w.,])' + raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s/g, '\\s') + '(?![\\w]|[.,]\\d)').test(fold(beat));
/**
 * El dibujo de un momento. `beat`: lo que se dice ahí; `sentence`: la frase completa, por si la cifra y lo que cuenta
 * quedaron en momentos distintos. Dos cifras juntas se vuelven barras.
 */
function overlayOf(beat, sentence = beat) {
  let list = read(beat); if (!list.length && sentence !== beat) list = read(sentence).filter(x => says(beat, x.raw)); if (!list.length) return null;
  // «Recibió 26 goles en 38 jornadas»: se entienden juntas, aunque se digan en dos momentos.
  if (list.length === 1 && list[0].kind === 'dato' && sentence !== beat) { const all = read(sentence).filter(x => x.kind === 'dato'); if (all.length >= 2 && all.some(x => x.raw === list[0].raw && x.label === list[0].label)) list = all; }
  const special = list.find(x => x.kind !== 'dato'), pair = list.filter(x => x.kind === 'dato');
  if (pair.length >= 2 && pair[0].label !== pair[1].label && (!special || special.kind === 'tiempo')) return { kind: 'cifras', items: pair.slice(0, 3).map(x => cap(x.label) + ': ' + x.value).join('; ') };
  const { at, raw, ...one } = special || list[0]; return one;
}
module.exports = { read, overlayOf, says, fold };
