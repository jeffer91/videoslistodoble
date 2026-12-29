'use strict';
/**
 * Videos semilargos · lo que se escribe en YouTube: títulos, descripción, capítulos y etiquetas.
 *
 * La IA que escribe el guion los entrega al final, en líneas que no se leen («TÍTULO 1: …», «DESCRIPCIÓN: …»).
 * Si no vienen, se arman con lo que dice el guion. Nada de aquí delata el número 1 ni la respuesta.
 */
const formats = require('./semi-formats.cjs');
const { fold } = formats, tidy = s => String(s ?? '').replace(/[<>]/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const LINE = /^[\s*_>#[•-]*(T[IÍ]TULO\s*[1-3ABC]|DESCRIPCI[OÓ]N|ETIQUETAS)[\s*_]*[:·][\s*_]*(.*)$/i;
const HEADER = /^[\s*_#]*(?:PARA YOUTUBE|T[IÍ]TULOS|MINIATURAS)\s*:?[\s*_]*$/i, EMPTY = /^(?:t[ií]tulo (?:corto|con)|dos o tres frases|lista separada|8 a 12|\.{3}|…)/i;

/** Separa lo de YouTube del guion. `isHead` dice si una línea abre una sección: ahí termina la descripción. */
function unpack(text, isHead = () => false) {
  const keep = [], titles = [], about = []; let tags = [], open = false;
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    const m = LINE.exec(line);
    if (m) { const v = tidy(m[2]).replace(/^["«“]|["»”]$/g, ''), k = fold(m[1]); open = k.startsWith('descrip'); if (EMPTY.test(v)) continue; if (open) { if (v) about.push(v); } else if (k.startsWith('titulo')) { if (v) titles.push(v.slice(0, 100).trim()); } else tags = v.split(/[,;]/).map(t => tidy(t).replace(/^#/, '').replace(/\.$/, '').slice(0, 40)).filter(Boolean).slice(0, 15); continue; }
    if (HEADER.test(line)) { open = false; continue; }
    if (open && (formats.MINI.test(line) || formats.FORMAT.test(line) || isHead(line))) open = false;
    if (open) { if (line.trim()) about.push(tidy(line)); continue; } keep.push(line);
  }
  return { text: keep.join('\n'), pack: { titles: [...new Set(titles)].slice(0, 3), description: about.join(' ').slice(0, 900), tags } };
}
const filled = p => Boolean(p && (p.titles?.length || p.description || p.tags?.length));
/** Palabras del guion con que llegó, para no usar estos textos si después pegas otro guion. */
const mark = text => [...new Set(fold(text).split(' ').filter(w => w.length > 5))].slice(0, 160);
const belongs = (of, text) => { if (!of?.length) return true; const now = new Set(fold(text).split(' ')); return of.filter(w => now.has(w)).length >= of.length / 2; };

/** Tres títulos distintos cuando nadie los escribió: el tema, una pregunta y una duda. */
function titles(key, topic, entry = '') {
  const t = tidy(topic).replace(/[.…]+$/, ''), ask = (/¿[^?]{12,68}\?/.exec(entry) || [])[0] || '', desc = Boolean(formats.FORMATS[key]?.desc), bare = !/[?:]/.test(t);
  return [t, ask, ...(bare && desc ? [t + ': ¿estás de acuerdo?', t + ' (el 1 divide opiniones)'] : bare ? [t + ': la historia completa'] : [])].filter(x => x && x.length <= 100);
}
/** Personas de verdad y una vez cada una: fuera «De Thibaut Courtois» repetido y los premios. */
function persons(list) {
  const out = []; for (const raw of list) { const n = tidy(raw).replace(/^(?:(?:De|Del|Al?|Con|Y|En|Para|Por|Sin|Desde|Es|Era|Fue|Son|Cuando|C[oó]mo|Qu[eé]|Qui[eé]n|Si|S[ií]|Pero|Hoy|Aquel|Entonces|Ese|Este|Seg[uú]n|Tambi[eé]n|Ni|El|La|Los|Las|Ahora|As[ií]|Porque|Solo|Hasta|Tras|Contra|Sobre|Mientras|Aunque|Donde|Ya|No|Y?o|T[uú]|Mira)\s+)+(?=\p{Lu})/u, ''), f = fold(n); if (!f || /\b(?:oro|plata|copa|liga|premio|guantes?|balon|bota|mundial|estadio|trofeo|champions)\b/.test(f)) continue; const last = f.split(' ').at(-1); if (!out.some(o => fold(o) === f || fold(o).split(' ').at(-1) === last && (!f.includes(' ') || !fold(o).includes(' ')))) out.push(n); }
  return out;
}
/** Descripción: lo que engancha arriba, de quién se habla, la pregunta y tres hashtags. */
function describe({ lead, names = [], ask = '', key = '', subject = [] }) {
  const said = fold(lead), missing = names.filter(n => !said.split(' ').includes(fold(n).split(' ').at(-1))).slice(0, 6), tag = n => '#' + fold(n).split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  return [tidy(lead), missing.length ? 'En este video: ' + (missing.length > 1 ? missing.slice(0, -1).join(', ') + ' y ' + missing.at(-1) : missing[0]) + '.' : '', ask ? ask + ' Te leo en los comentarios.' : '', '🔔 Suscríbete a 11 Récords para no perderte el próximo video.',
    [...new Set(['#Fútbol', ...(key === 'adivina' ? ['#AdivinaQuién'] : subject.map(tag)), '#11Récords'])].slice(0, 3).join(' ')].filter(Boolean).join('\n\n');
}
/**
 * Capítulos como los pide YouTube: empiezan en 0:00, son tres o más y cada uno dura 10 segundos o más.
 * Uno muy corto se une al siguiente en lugar de perderlos todos. `list`: [{ at, title, name }].
 */
function chapters(list, end) {
  const out = []; for (const c of list) { const last = out.at(-1); if (!last || c.at - last.at >= 10) { out.push({ ...c }); continue; } if (out.length === 1) continue; last.title = (last.name || last.title) + ' y ' + (c.name || c.title); last.name = last.title; }
  if (out[0]) out[0].at = 0; if (out.length > 1 && end - out.at(-1).at < 10) out.pop();
  return out.length >= 3 ? out.map(({ at, title }) => ({ at, title: tidy(title).slice(0, 80) })) : [];
}
/** Lo que se le pide a la IA, junto con los textos de las miniaturas. */
const ASK = key => ['PARA YOUTUBE:', '- Después de las miniaturas, estas líneas, que tampoco se leen. Todo cierto según el guion' + (formats.FORMATS[key]?.desc ? ' y sin decir quién es el número 1' : key === 'adivina' ? ' y sin decir quién es la respuesta' : '') + '.',
  '- Tres títulos distintos, de 40 a 65 caracteres, con lo más importante al principio, sin emojis ni palabras enteras en mayúsculas: el 1 es una pregunta, el 2 despierta curiosidad y el 3 usa las palabras que la gente escribe en el buscador.',
  '- La descripción son 2 o 3 frases en un solo párrafo. La primera engancha y dice de qué trata; ' + (key === 'adivina' ? 'no da pistas' : 'las otras nombran a los jugadores y clubes del video') + '. Sin enlaces, sin hashtags y sin capítulos: los pone la app.',
  'TÍTULO 1: …', 'TÍTULO 2: …', 'TÍTULO 3: …', 'DESCRIPCIÓN: …', 'ETIQUETAS: 8 a 12, separadas por comas', ''];
module.exports = { unpack, filled, mark, belongs, persons, titles, describe, chapters, ASK };
