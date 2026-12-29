'use strict';
/**
 * Videos semilargos · que los capítulos de una serie parezcan hermanos.
 *
 * El capítulo nuevo toma el molde del anterior: el prompt lleva aquel guion como modelo y el video hereda sus ajustes.
 * Se repite la forma (puestos, largo, tono, tipo de cierre); nunca el contenido.
 */
const channel = require('./semi-channel.cjs'), short = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const words = t => (String(t || '').match(/[\p{L}\d]+/gu) || []).length, ENOUGH = 120;

/** Videos que pueden servir de modelo: hechos aquí y con guion. El más nuevo primero. */
const models = (list, id = '') => list.filter(p => p.id !== id && words(p.semi?.script) >= ENOUGH).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
/** El capítulo más cercano hacia atrás de la misma serie; si no hay, cualquiera de ella. `chosen`: el que elegiste tú, o «no». */
function modelOf(title, list, chosen, id = '') {
  const all = models(list, id); if (chosen === 'no') return null; if (chosen) { const hit = all.find(p => p.id === chosen); if (hit) return hit; }
  const slot = channel.slotOf(title); if (slot < 0) return null; const near = all.map(p => ({ p, s: channel.slotOf(p.title) })).filter(x => x.s >= 0 && x.s !== slot);
  return near.sort((a, b) => (a.s < slot ? slot - a.s : 50 + a.s) - (b.s < slot ? slot - b.s : 50 + b.s))[0]?.p || null;
}
/** Lo que el prompt cuenta del capítulo anterior. `m`: { title, label, same, episode, script, parts: [{ title, words }], titles, thumbs }. */
function guide(m) {
  const total = m.parts.reduce((n, x) => n + x.words, 0), script = String(m.script).replace(/\r/g, '').replace(/[<>]/g, '').replace(/^SECCIÓN \d+ · (?=(?:ENTRADA|CIERRE|RESPUESTA|\p{Lu}+ \d+)(?:\s|$))/gmu, '').replace(/\n{2,}/g, '\n').trim().slice(0, 9000);
  return ['MISMO MOLDE QUE EL VIDEO ANTERIOR DE LA SERIE:',
    '- ' + (m.episode ? 'Este video es el ' + m.episode + '. ' : '') + 'El anterior fue «' + short(m.title, 110) + '» (' + m.label + ', ' + total + ' palabras). Quien vio aquel tiene que reconocer este como parte de lo mismo.',
    m.same ? '- Se mantiene: la cantidad y el orden de las partes, el largo parecido de cada una, el tono, la manera de abrir, el tipo de dato que se da de cada uno, la manera de pasar al siguiente y la forma del cierre.' : '- Aquel tenía otro formato: toma de él solo el tono, el ritmo de las frases y la manera de abrir y de cerrar. La estructura es la que se pide arriba.',
    '- Cambia siempre: los jugadores, los datos, la primera frase, los ganchos, las comparaciones y las preguntas. No copies ninguna frase del modelo ni des por hecho que vieron el otro video.',
    ...(m.same && m.parts.length > 2 ? ['- Largo de cada parte en el anterior: ' + m.parts.map(x => short(x.title, 24).split(' · ')[0] + ' ' + x.words).join(' · ') + ' palabras.'] : []),
    ...(m.titles ? ['- Su título fue «' + short(m.titles, 100) + '»' + (m.thumbs.length ? ' y sus miniaturas decían «' + m.thumbs.join('» y «') + '»' : '') + '. Los nuevos siguen el mismo estilo, con otras palabras.'] : []),
    '- Si el modelo contradice alguna instrucción de este texto, mandan las instrucciones. Sus menciones a otros videos del canal no se copian.',
    'MODELO (solo como referencia de forma):', '"""', script, '"""', ''];
}
module.exports = { models, modelOf, guide, words };
