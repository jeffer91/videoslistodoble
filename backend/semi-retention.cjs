'use strict';
/**
 * Videos semilargos · que la gente se quede. Lee el guion que pegaste y dice dónde se pueden ir y qué frase poner ahí.
 *
 * Son consejos: nada cambia si no lo aceptas. Las frases no afirman datos (la app no los sabe); solo abren una duda,
 * recuerdan lo que falta o quitan lo que sobra. Lo mismo se pide en el texto para la IA, para que el guion ya venga bien.
 */
const formats = require('./semi-formats.cjs'), channel = require('./semi-channel.cjs');
const { fold } = formats, WPS = 2.55, MAX = 5;

const HELLO = /^(?:hola|holi|buenas|buenos dias|que tal|muy buenas|saludos|bienvenid[oa]s?|hoy (?:te |les |os )?(?:vamos a|voy a|traigo|traemos|hablamos|hablaremos)|en este video|en el video de hoy|antes de (?:empezar|comenzar)|como estan)\b/;
const BYE = /\b(?:gracias por (?:ver|llegar|acompanar\w*|estar)|nos vemos|hasta (?:la proxima|luego|pronto|el proximo)|chao|adios|esto (?:ha sido|fue) todo|me despido|cuidense)\b/;
const PROMISE = /\?|\b(?:al final|hasta el final|numero (?:1|uno|2|dos)|el ultimo|la ultima|el primero|vas a (?:descubrir|saber|entender|ver)|descubr\w+|nadie (?:espera\w*|sabe|sabia|cuenta)|te (?:va|vas) a|quedate|vamos a (?:ver|descubrir))\b/;
const OPEN = /\?\s*$|…\s*$|\b(?:pero|siguiente|sigue|falta\w*|todavia|aun no|espera\w*|ahora viene|lo que viene|numero (?:1|2|3|4|uno|dos|tres|cuatro)|queda\w*|proximo)\b/;
const TURN = /[?¿!¡«"“]|\b(?:pero|sin embargo|hasta que|de repente|nadie|nunca|jamas|imagina\w*|sabias|increible|entonces|resulta que|lo peor|lo mejor|y ahi|aquel dia|esa noche|minuto)\b/;
const FIRST = /\b(?:numero (?:1|uno)|el primer(?:o| lugar| puesto)|quien es el (?:1|uno|mejor)|lo mas alto)\b/;

const unitOf = key => formats.FORMATS[key]?.unit || '';
const LINES = {
  promise: (key, desc) => desc ? ['Quédate, porque el número 1 va a dividir opiniones.', 'Y te aviso: con el número 1 no todos van a estar de acuerdo.', '¿Quién crees que es el número 1? Guárdate la respuesta hasta el final.'] : ['Quédate hasta el final, porque ahí se entiende todo.', '¿Cómo terminó todo esto? Vamos por partes.', 'Al final vas a ver esta historia de otra manera.'],
  close: (key, desc) => desc ? ['Pero el siguiente es todavía más discutido.', '¿Muy arriba o muy abajo? Espera a ver quién sigue.', 'Y todavía falta lo más difícil de elegir.', 'Pero espera, porque el que sigue le gana el lugar por algo.'] : ['Pero eso no fue lo más difícil de creer.', '¿Y sabes qué vino después?', 'Pero todavía falta la parte que casi nadie cuenta.', 'Y ahí no terminó todo.'],
  turn: () => ['¿Y por qué importa tanto?', 'Imagina ese momento por un segundo.', 'Pero aquí viene lo interesante.', '¿Tú qué habrías hecho?'],
  middle: () => ['Y todavía falta el número 1. ¿Ya sabes quién es?', 'Vamos por la mitad, y del número 1 aún no he dicho nada.', 'Guarda tu número 1 en la cabeza: al final comparamos.'],
  first: () => ['Llegamos al número 1. Piensa un nombre antes de que lo diga.', 'Y ahora sí, el número 1. ¿Tienes tu respuesta lista?', 'Solo queda uno. ¿Coincidimos?'],
  ask: () => ['¿Tú a quién habrías puesto? Te leo en los comentarios.', '¿Estás de acuerdo? Te leo en los comentarios.']
};

/**
 * Consejos para un guion. `parts`: [{ id, role, sentences: [{ text, a, b }] }] · `links`: lo que eligió la memoria del canal.
 * `off`: los que ya descartaste. Van en el orden en que más ayudan; como mucho cinco.
 */
function tips({ key = 'historia', parts = [], links = null, off = [], people = [] } = {}) {
  const out = [], desc = Boolean(formats.FORMATS[key]?.desc), rank = key === 'top', starts = []; let words = 0;
  for (const p of parts) { starts.push(words); words += p.sentences.at(-1)?.b || 0; }
  if (words < 60 || !parts.length) return [];
  const secondsAt = (i, w = 0) => Math.round((starts[i] + w) / WPS), textOf = i => parts[i].sentences.map(s => s.text).join(' '), last = parts.length - 1, whole = parts.map((_, i) => textOf(i)).join(' ');
  const add = (rankAt, kind, i, o) => { const id = kind + ':' + parts[i].id + (o.n === undefined ? '' : ':' + o.n); if (!off.includes(id)) out.push({ rank: rankAt, id, kind, part: i, at: o.at ?? secondsAt(i), ...o }); };
  const points = parts.map((p, i) => ({ p, i })).filter(x => x.p.role === 'punto' || !unitOf(key) && x.i && x.i < last), first = parts[0].sentences;

  // 1. El inicio: es donde se va más gente.
  const hello = first.slice(0, 2).findIndex(s => HELLO.test(fold(s.text)) && s.b - s.a < 26);
  if (hello >= 0 && first.length > 1) add(0, 'saludo', 0, { n: hello, at: 0, title: 'Empieza sin saludar', why: 'Los primeros segundos deciden si se quedan. Quita esta frase y entra directo.', find: first[hello].text, say: [], remove: true });
  const opening = first.filter(s => s.a < 20 * WPS).map(s => s.text).join(' ');
  if (!PROMISE.test(fold(opening) + (/[?]/.test(opening) ? '?' : ''))) add(1, 'promesa', 0, { at: secondsAt(0, first.at(-1).b), title: 'Falta una promesa', why: 'En los primeros 20 segundos no dices qué van a descubrir.', find: first.at(-1).text, say: LINES.promise(key, desc) });

  // 2. El final: nada de despedirse, y una sola invitación concreta.
  const tail = parts[last].sentences, bye = tail.find(s => BYE.test(fold(s.text)));
  if (bye) add(2, 'adios', last, { at: secondsAt(last, bye.a), title: 'No te despidas', why: 'Al decir adiós, la gente cierra. Invítala a seguir con otro video.', find: bye.text, say: links?.end ? channel.SAY.end(links.end.video, links.end.name) : LINES.ask(), swap: true });
  else if (links?.end && !tail.some(s => channel.cites(s.text)) && last) add(3, 'final', last, { at: secondsAt(last, tail.at(-1).b), title: 'Termina invitando a otro video', why: 'La última frase es la que los lleva al siguiente: «' + channel.plain(links.end.video.title) + '».', find: tail.at(-1).text, say: channel.SAY.end(links.end.video, links.end.name) });

  // 3. Las menciones: lo que ya tienes, la historia de un jugador y lo que viene.
  const cited = parts.map((p, i) => p.sentences.some(s => channel.cites(s.text)) ? i : -1).filter(i => i > 0 && i < last), solo = i => rank && parts[i].n === 1;
  if (links?.seen && !cited.length) { const spot = points.find(x => secondsAt(x.i, x.p.sentences.at(-1).b) >= 45 && !solo(x.i)); if (spot) add(4, 'tenemos', spot.i, { at: secondsAt(spot.i, spot.p.sentences.at(-1).b), title: 'Menciona un video que ya tienes', why: '«' + channel.plain(links.seen.video.title) + '» ' + links.seen.why + '.', find: spot.p.sentences.at(-1).text, say: channel.SAY.seen(links.seen.video, links.seen.name), video: links.seen.video.id }); }
  if (links?.people?.length && cited.length < 2) for (const h of links.people) {
    if (h.video.id === links.seen?.video.id && !cited.length) continue; const key1 = fold(h.name).split(' ').at(-1); if (parts.some(p => p.sentences.some((s, k) => channel.cites(s.text) && fold(s.text + ' ' + (p.sentences[k - 1]?.text || '')).includes(key1)))) continue;
    const late = (x, s) => secondsAt(x.i, s.b) >= 40, spot = points.find(x => !solo(x.i) && late(x, x.p.sentences.at(-1)) && (fold(x.p.name || '').includes(key1) || x.p.sentences.some(s => fold(s.text).includes(key1)))); if (!spot) continue;
    // Justo después de nombrarlo; si todavía es muy pronto en el video, en la primera frase que ya pase de los 40 segundos.
    const from = Math.max(0, spot.p.sentences.findIndex(z => fold(z.text).includes(key1))), s = spot.p.sentences.slice(from).find(z => late(spot, z)); add(4.4, 'historia', spot.i, { n: h.video.id, at: secondsAt(spot.i, s.b), title: 'De ' + h.name + ' ya tienes un video', why: '«' + channel.plain(h.video.title) + '»' + (channel.year(h.video.at) ? ', de ' + channel.year(h.video.at) : '') + '.', find: s.text, say: channel.SAY.person(h.video, h.name), video: h.video.id }); break;
  }
  if (links?.next && !parts.some(p => p.sentences.some(s => channel.announces(s.text))) && last) { const k = tail.findIndex(z => channel.cites(z.text) || z === bye), s = tail[k > 0 ? k - 1 : k < 0 && tail.length > 1 ? tail.length - 2 : 0], before = !k; add(4.7, 'viene', last, { at: secondsAt(last, s.b), before, title: 'Anuncia lo que viene', why: 'Así se suscriben por una razón: ' + links.next.title + '.', find: s.text, say: channel.SAY.next(links.next) }); }

  // 4. En medio: que cada parte deje algo pendiente y que no pase mucho rato igual.
  let given = 0;
  for (const x of points) {
    const next = points.find(y => y.i > x.i); if (!next || x.p.cont && parts[x.i + 1]?.cont) continue; const end = x.p.sentences.slice(-2).map(s => s.text).join(' '); if (OPEN.test(fold(end) + (/[?]\s*$/.test(end) ? '?' : ''))) continue;
    const list = LINES.close(key, desc), turn = given++ % list.length; add(5 + given * 0.6, 'cierre', x.i, { at: secondsAt(x.i, x.p.sentences.at(-1).b), title: 'Aquí se pueden ir', why: 'Termina «' + (x.p.title || 'esta parte') + '» sin dejar nada pendiente.', find: x.p.sentences.at(-1).text, say: [...list.slice(turn), ...list.slice(0, turn)] });
  }
  if (rank && points.length > 2) {
    const mid = points[Math.floor((points.length - 1) / 2)], after = points.filter(x => x.i >= mid.i && !solo(x.i)).some(x => FIRST.test(fold(textOf(x.i))));
    if (!after && !solo(mid.i)) add(5.5, 'mitad', mid.i, { at: secondsAt(mid.i, mid.p.sentences.at(-1).b), title: 'Recuerda que falta el número 1', why: 'A la mitad conviene repetir la promesa, sin decir quién es.', find: mid.p.sentences.at(-1).text, say: LINES.middle() });
    const one = points.find(x => solo(x.i)), open = one?.p.sentences[0]; if (open && !/[?]/.test(open.text) && !FIRST.test(fold(open.text)) && one.p.name && fold(open.text).includes(fold(one.p.name).split(' ').at(-1))) add(6.5, 'primero', one.i, { at: secondsAt(one.i), title: 'Dale suspenso al número 1', why: 'Dices el nombre en la primera frase. Espera un segundo más.', find: open.text, say: LINES.first(), before: true });
  }
  for (const [i, p] of parts.entries()) {
    let from = 0; for (const s of p.sentences) { if (TURN.test(fold(s.text) + (/[?!«"“]/.test(s.text) ? '?' : ''))) { from = s.b; continue; } if (s.b - from < 30 * WPS || s === p.sentences.at(-1)) continue; add(8, 'giro', i, { n: s.a, at: secondsAt(i, s.a), title: 'Mucho rato igual', why: 'Llevas ' + Math.round((s.b - from) / WPS) + ' segundos seguidos solo con información. Una pregunta despierta.', find: s.text, say: LINES.turn() }); break; }
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, MAX).sort((a, b) => a.at - b.at || a.rank - b.rank).map(({ rank: _, ...t }) => t);
}
/** Pone (o quita) la frase en el guion. Devuelve el texto nuevo, o null si la frase de referencia ya no está. */
function apply(script, tip, say) {
  const text = String(script), rx = tip.find.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), m = new RegExp(rx).exec(text); if (!m) return null;
  const line = String(say || '').replace(/\s+/g, ' ').trim(), a = m.index, b = a + m[0].length;
  if (tip.remove) return (text.slice(0, a) + text.slice(b).replace(/^[ \t]+/, '')).replace(/\n{3,}/g, '\n\n'); if (!line) return null;
  if (tip.swap) return text.slice(0, a) + line + text.slice(b); return tip.before ? text.slice(0, a) + line + ' ' + text.slice(a) : text.slice(0, b) + ' ' + line + text.slice(b);
}

/** Las mismas ideas, como instrucciones para la IA que escribe el guion. */
function rules(key, n = 0) {
  const F = formats.FORMATS[key], U = (F?.unit || 'SECCIÓN').toUpperCase(), top = key === 'top';
  return ['PARA QUE LA GENTE SE QUEDE (es lo más importante):',
    '- La mitad del público decide en los primeros 15 segundos. La primera frase es la más fuerte de todo el guion, y antes de la tercera queda planteada una duda que solo se resuelve al final.',
    '- Cada ' + U + ', menos ' + (F?.desc ? 'el número 1' : 'la última') + ', termina con una frase que deja algo pendiente y empuja a lo que sigue. Siempre distinta, y sin adelantar el nombre ni la respuesta.',
    '- Cada 20 o 30 segundos pasa algo nuevo: una pregunta, una escena contada como si se viera, una comparación o un giro. Nunca tres datos seguidos.',
    ...(top ? ['- En el ' + U + ' ' + Math.ceil(n / 2) + ' recuerda que falta el número 1, sin decir quién es ni dar su país o su club.', '- El PUESTO 1 es la excepción a «empieza por el nombre»: da antes dos pistas, en dos frases cortas, y después el nombre.'] : []),
    '- La pregunta para los comentarios se responde en dos palabras: «¿Tú pondrías a este o a aquel?», con nombres del guion' + (key === 'adivina' ? ' (nunca el de la respuesta)' : '') + ', no «¿qué opinas?».',
    '- Prohibido despedirse: nada de «gracias por ver», «nos vemos» ni «hasta la próxima».', ''];
}
const THUMBS = key => ['MINIATURAS:', '- Al final de todo, dos líneas que no se leen, cada una con un texto de 2 a 4 palabras y una idea distinta: la A da emoción y la B enfrenta a dos o plantea una duda. ' + (formats.FORMATS[key]?.desc || key === 'adivina' ? 'Sin delatar la respuesta ni al número 1. ' : '') + 'Lo que prometen se tiene que plantear en los primeros 10 segundos del guion.', 'MINIATURA A: TEXTO CORTO', 'MINIATURA B: TEXTO CORTO', ''];
module.exports = { tips, apply, rules, THUMBS, PROMISE, HELLO, BYE };
