'use strict';
/**
 * Videos semilargos · revisar los datos del guion con Wikipedia, antes de grabar.
 *
 * No juzga: busca cada año y cada cifra en el artículo de quien se habla (en español y, si no está, en inglés) y señala
 * solo lo que no aparece. No se usa la memoria de una IA, porque también se equivoca. Sin internet, no dice nada.
 */
const facts = require('./semi-facts.cjs'), stages = require('./semi-scenes.cjs');
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const KEYS = [['champions', /champions|liga de campeones|copa de europa/], ['mundial', /mundial|world cup/], ['balon de oro', /balon de oro|ballon d'?.?or/], ['libertadores', /libertadores/], ['copa america', /copa america/], ['eurocopa', /eurocopa|european championship|\beuro\b/], ['premier', /premier/], ['bota de oro', /bota de oro|golden (?:boot|shoe)/], ['guante de oro', /guante de oro|golden glove/]];

/** Lo comprobable de una frase: años y cifras grandes. Los números chicos están en cualquier artículo: no prueban nada. */
function claims(text) {
  const f = fold(text), out = [], now = new Date().getFullYear(), keys = KEYS.filter(([, re]) => re.test(f)).map(([, re]) => re);
  for (const m of f.matchAll(/(?<![\d.,])(1[89]\d{2}|20\d{2})(?![\d.,]*\d)/g)) if (Number(m[1]) <= now && !out.some(c => c.value === m[1])) out.push({ kind: 'year', value: m[1], keys });
  for (const x of facts.read(text)) { const v = String(x.value).replace(/^\+/, '').replace(/[.\s](?=\d{3})/g, ''); if (['dato', 'copas'].includes(x.kind) && /^\d+$/.test(v) && Number(v) >= 13) out.push({ kind: 'number', value: v, label: x.label || '', keys: [] }); }
  return out;
}
/** Artículo sin referencias, con las temporadas abiertas («2018-19» también es 2019) y los miles juntos. */
function readable(raw) {
  return fold(String(raw || '').replace(/<ref[^>/]*\/>/gi, ' ').replace(/<ref[\s\S]*?<\/ref>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')).replace(/(\d)[.,\u00a0 ](\d{3})(?!\d)/g, '$1$2').replace(/\b((?:19|20)(\d{2}))\s*[-–/]\s*(\d{2})\b/g, (m, y, a, b) => y + ' ' + (Number(b) < Number(a) ? Number(y.slice(0, 2)) + 1 : y.slice(0, 2)) + b);
}
/** ¿Aparece? El año, además, cerca del torneo que dices, si nombras uno. */
function holds(article, c) {
  const at = [...article.matchAll(new RegExp('(?<!\\d)' + c.value + '(?!\\d)', 'g'))].map(m => m.index); if (!at.length) return false; if (!c.keys.length) return true;
  return c.keys.some(re => !re.test(article)) || at.some(i => { const near = article.slice(Math.max(0, i - 260), i + 260); return c.keys.some(re => re.test(near)); });
}
async function article(name, lang, fetcher, signal) {
  const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: name + (stages.clubOf(name) ? '' : lang === 'es' ? ' futbolista' : ' footballer'), gsrlimit: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main' });
  const r = await fetcher('https://' + lang + '.wikipedia.org/w/api.php?' + q, { headers: { 'User-Agent': '11RecordsStudio/1.0 (verificar guion)' }, signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]) }); if (!r.ok) return null;
  const page = (await r.json()).query?.pages?.[0], raw = page?.revisions?.[0]?.slots?.main?.content, last = fold(name).split(/\s+/).at(-1); if (!raw || raw.length < 1500 || !fold(page.title).includes(last)) return null;
  return { title: page.title, url: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_')), text: readable(raw) };
}
/**
 * `parts`: [{ id, name, sentences: [{ text }] }] · `title`: del video. Devuelve { items, checked }: lo que conviene mirar
 * (máximo cinco) y cuántos datos se pudieron buscar.
 */
async function check({ parts, title = '', fetcher, signal }) {
  const pages = new Map(), get = (name, lang) => { const k = lang + name; if (!pages.has(k)) pages.set(k, article(name, lang, fetcher, signal).catch(() => null)); return pages.get(k); }, items = []; let checked = 0, asked = new Set();
  const main = stages.peopleIn(title)[0] || stages.clubsIn(title)[0] || '';
  for (const p of parts) {
    let who = p.name || main; for (const [n, s] of p.sentences.entries()) {
      const named = stages.peopleIn(s.text); if (named.length) who = named.at(-1); const subject = who || stages.clubsIn(s.text)[0]; if (!subject) continue;
      for (const c of claims(s.text)) {
        if (asked.size >= 8 && !asked.has(subject)) continue; asked.add(subject); const es = await get(subject, 'es'), all = [es]; let ok = es && holds(es.text, c);
        if (!ok) { const en = await get(subject, 'en'); all.push(en); ok = en && holds(en.text, c); const club = stages.clubsIn(s.text)[0]; if (!ok && club && (all[0] || en)) { const team = await get(club, 'es'); ok = Boolean(team && holds(team.text, c)); } }
        const page = all.find(Boolean); if (!page) continue; checked++; if (!ok && items.length < 5) items.push({ id: 'dato:' + p.id + ':' + n + ':' + c.value, part: p.index, a: s.a, value: c.value, label: c.label || '', text: s.text, who: subject, page: page.title, url: page.url });
      }
    }
  }
  return { items, checked };
}
module.exports = { claims, readable, holds, check };
