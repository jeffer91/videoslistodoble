'use strict';
/**
 * Fuentes de fotos para la búsqueda inteligente (sin claves ni cuentas).
 *
 * La app lee las páginas de resultados de Bing Imágenes, DuckDuckGo, Yandex y
 * Google como lo haría un navegador (en Electron, con una sesión propia que
 * guarda cookies; si un buscador pide captcha se abre esa misma ventana para
 * resolverlo una vez). Wikimedia Commons entra por su API pública.
 *
 * Cada fuente devuelve candidatos { url, page, title, width, height, engine }.
 * width/height pueden ser 0 si la página no los dice (Bing): se miden al bajar.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
// Wikimedia pide un agente que diga quién es (con uno de navegador genérico responde 429/403).
const WIKI_UA = 'OnceRecordsStudio/1.0 (https://github.com/jeffer91/videoslistodoble) videos de futbol';
const isWiki = url => /(^|\.)(wikimedia|wikipedia|wikidata)\.org$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })());
const headersFor = (url, extra = {}) => ({ 'User-Agent': isWiki(url) ? WIKI_UA : UA, ...(isWiki(url) ? { 'Api-User-Agent': WIKI_UA } : {}), 'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8', ...extra });
const PARTITION = 'persist:busqueda-imagenes';
// Bancos de fotos con marca de agua grande: se descartan.
const STOCK = /(gettyimages|alamy|shutterstock|dreamstime|istockphoto|depositphotos|123rf|agefotostock|imago-images|bigstockphoto|stock\.adobe|vectorstock|freepik)\./i;
// Sitios deportivos fiables (y X/Reddit/Pinterest) para la búsqueda dirigida.
const SPORT_SITES = ['x.com', 'twitter.com', 'marca.com', 'as.com', 'ole.com.ar', 'espn.com', 'uefa.com', 'fifa.com', 'reddit.com', 'pinterest.com', 'mundodeportivo.com', 'sport.es', 'goal.com', 'skysports.com', 'bbc.com', 'transfermarkt.com'];

class CaptchaError extends Error {
  constructor(engine, url) { super('El buscador ' + engine + ' pide verificar que eres una persona'); this.engine = engine; this.url = url; this.captcha = true; }
}

const decode = s => String(s || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const unescapeJs = s => String(s || '').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\//g, '/');

/** fetch con aspecto de navegador. En Electron usa la sesión propia (cookies del captcha resuelto). */
function browserFetch() {
  try {
    const { session, app } = require('electron');
    if (app?.isReady?.()) {
      const s = session.fromPartition(PARTITION);
      s.setUserAgent?.(UA);
      return (url, opts = {}) => s.fetch(url, { ...opts, headers: headersFor(url, opts.headers) });
    }
  } catch {}
  return (url, opts = {}) => fetch(url, { ...opts, headers: headersFor(url, opts.headers) });
}

async function page(fetcher, engine, url, opts) {
  const res = await fetcher(url, opts);
  const finalUrl = res.url || url;
  if (res.status === 429 || /\/sorry\/|showcaptcha|captcha/i.test(finalUrl)) throw new CaptchaError(engine, url);
  const text = await res.text();
  if (!res.ok) throw Error(engine + ' respondió ' + res.status);
  if (/id="captcha|g-recaptcha|class="captcha|smart-captcha|unusual traffic/i.test(text) && text.length < 60000) throw new CaptchaError(engine, url);
  return text;
}

// ── Bing ──────────────────────────────────────────────────────────────────
function parseBing(html) {
  const out = [];
  for (const m of String(html).matchAll(/\sm="(\{[^"]*?murl[^"]*?\})"/g)) {
    try {
      const j = JSON.parse(decode(m[1]));
      if (j.murl) out.push({ url: j.murl, page: j.purl || '', title: decode(j.t || j.desc || ''), width: 0, height: 0, engine: 'bing' });
    } catch {}
  }
  if (!out.length) { // otra forma de la página: el JSON va en un atributo con comillas simples o suelto
    for (const m of decode(String(html)).matchAll(/"murl"\s*:\s*"(https?:[^"]+)"(?:[^{}]*?"purl"\s*:\s*"([^"]*)")?(?:[^{}]*?"t"\s*:\s*"([^"]*)")?/g)) out.push({ url: m[1].replace(/\\\//g, '/'), page: m[2] || '', title: m[3] || '', width: 0, height: 0, engine: 'bing' });
  }
  // Tamaños que Bing a veces deja en el texto («1920 x 1080»), en el mismo orden.
  const sizes = [...String(html).matchAll(/class="nowrap"[^>]*>\s*(\d{3,5})\s*[x×]\s*(\d{3,5})/g)];
  sizes.forEach((s, i) => { if (out[i]) { out[i].width = Number(s[1]); out[i].height = Number(s[2]); } });
  return out;
}
async function bing(query, { fetcher, sites = null, count = 35 } = {}) {
  const q = sites ? query + ' (' + sites.map(s => 'site:' + s).join(' OR ') + ')' : query;
  const url = 'https://www.bing.com/images/search?q=' + encodeURIComponent(q) + '&qft=+filterui:imagesize-large&form=IRFLTR&first=1&count=' + count;
  return parseBing(await page(fetcher, 'Bing', url)).map(x => ({ ...x, engine: sites ? 'bing-sitios' : 'bing' }));
}

// ── DuckDuckGo ────────────────────────────────────────────────────────────
function parseDuck(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  return (data?.results || []).filter(r => r.image).map(r => ({ url: r.image, page: r.url || '', title: r.title || '', width: Number(r.width) || 0, height: Number(r.height) || 0, engine: 'duckduckgo' }));
}
async function duck(query, { fetcher } = {}) {
  const home = await page(fetcher, 'DuckDuckGo', 'https://duckduckgo.com/?q=' + encodeURIComponent(query) + '&iax=images&ia=images');
  const vqd = /vqd=["']?([\d-]+)["'&]/.exec(home)?.[1] || /vqd=([\d-]+)/.exec(home)?.[1];
  if (!vqd) throw Error('DuckDuckGo no dio su clave de búsqueda');
  const url = 'https://duckduckgo.com/i.js?l=es-es&o=json&q=' + encodeURIComponent(query) + '&vqd=' + vqd + '&f=size:Large,,,,,&p=1';
  const text = await page(fetcher, 'DuckDuckGo', url, { headers: { Referer: 'https://duckduckgo.com/', Accept: 'application/json' } });
  return parseDuck(text);
}

// ── Google ────────────────────────────────────────────────────────────────
function parseGoogle(html) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/\["(https?:\/\/[^"\]]+?)",(\d{2,5}),(\d{2,5})\]/g)) {
    const url = unescapeJs(m[1]);
    if (/gstatic\.com|googleusercontent\.com\/.*=s\d|encrypted-tbn/.test(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, page: '', title: '', width: Number(m[3]), height: Number(m[2]), engine: 'google' });
  }
  return out;
}
async function google(query, { fetcher, render = renderPage } = {}) {
  const url = 'https://www.google.com/search?udm=2&hl=es-419&tbs=isz:l&q=' + encodeURIComponent(query);
  // Google solo da resultados si se ejecuta su JavaScript: dentro de la app se carga en una ventana oculta
  // (como tu Chrome, misma sesión); fuera de Electron se intenta la página tal cual.
  const html = render ? await render(url).catch(error => { if (error.captcha) throw error; return null; }) : null;
  if (html != null) {
    if (/\/sorry\/|captcha|unusual traffic|tráfico inusual/i.test(html.slice(0, 20000)) && !/\["https?:\/\//.test(html)) throw new CaptchaError('Google', url);
    return parseGoogle(html);
  }
  return parseGoogle(await page(fetcher, 'Google', url));
}

/** Carga una página en una ventana oculta de la app (ejecuta su JavaScript) y devuelve su HTML. null fuera de Electron. */
let renderQueue = Promise.resolve();
function renderPage(url, { wait = 1800, timeout = 20000 } = {}) {
  let electron;
  try { electron = require('electron'); } catch { return Promise.resolve(null); }
  if (!electron?.BrowserWindow || !electron.app?.isReady?.()) return Promise.resolve(null);
  const run = () => new Promise((resolve, reject) => {
    const win = new electron.BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: PARTITION, javascript: true, images: false, sandbox: true } });
    win.webContents.setUserAgent(UA);
    const done = (fn, v) => { clearTimeout(timer); try { win.destroy(); } catch {} fn(v); };
    const timer = setTimeout(() => done(reject, Error('Google tardó demasiado')), timeout);
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        const current = win.webContents.getURL();
        if (/\/sorry\//.test(current)) { const e = new CaptchaError('Google', current); return done(reject, e); }
        // Abre algo de la cuadrícula para que Google cargue más direcciones originales.
        await win.webContents.executeJavaScript('window.scrollTo(0, document.body.scrollHeight); true').catch(() => {});
        await new Promise(r => setTimeout(r, 700));
        done(resolve, await win.webContents.executeJavaScript('document.documentElement.outerHTML'));
      } catch (error) { done(reject, error); }
    }, wait));
    win.loadURL(url).catch(error => done(reject, error));
  });
  const p = renderQueue.then(run, run);
  renderQueue = p.catch(() => {});
  return p;
}

// ── Noticias (Google Noticias RSS, sin claves): para hechos recientes que la enciclopedia aún no tiene ──
function parseNews(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const get = tag => decode((new RegExp('<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>').exec(m[1]) || [])[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').trim();
    const title = get('title');
    if (title) out.push({ title, date: get('pubDate'), source: get('source'), link: get('link') });
  }
  return out;
}
async function news(query, { fetcher = browserFetch() } = {}) {
  const url = 'https://news.google.com/rss/search?hl=es-419&gl=US&ceid=US:es-419&q=' + encodeURIComponent(query);
  const res = await fetcher(url);
  if (!res.ok) throw Error('Noticias: HTTP ' + res.status);
  return parseNews(await res.text()).slice(0, 25);
}

// ── Yandex ────────────────────────────────────────────────────────────────
function parseYandex(html) {
  const out = [], seen = new Set();
  const text = decode(String(html));
  for (const m of text.matchAll(/"(?:origUrl|img_href|url)":"(https?:[^"]+?\.(?:jpe?g|png|webp)[^"]*)"(?:[^{}]{0,200}?"w":(\d+),"h":(\d+))?/g)) {
    const url = unescapeJs(m[1]);
    if (seen.has(url) || /yandex\.(net|ru|com)\/i\?id=/.test(url)) continue;
    seen.add(url);
    out.push({ url, page: '', title: '', width: Number(m[2]) || 0, height: Number(m[3]) || 0, engine: 'yandex' });
  }
  return out;
}
async function yandex(query, { fetcher } = {}) {
  const url = 'https://yandex.com/images/search?isize=large&text=' + encodeURIComponent(query);
  return parseYandex(await page(fetcher, 'Yandex', url));
}

// ── Wikimedia Commons ─────────────────────────────────────────────────────
async function commons(query, { fetcher } = {}) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=' + encodeURIComponent(query + ' filetype:bitmap') +
    '&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=2400';
  const data = JSON.parse(await page(fetcher, 'Commons', url));
  return Object.values(data?.query?.pages || {}).map(p => p.imageinfo?.[0] && ({
    url: p.imageinfo[0].width > 2400 ? p.imageinfo[0].thumburl : p.imageinfo[0].url, page: p.imageinfo[0].descriptionurl || '', title: String(p.title || '').replace(/^File:/, ''),
    description: p.imageinfo[0].extmetadata?.ImageDescription?.value || '', license: p.imageinfo[0].extmetadata?.LicenseShortName?.value || '', credit: p.imageinfo[0].extmetadata?.Artist?.value || '', width: Math.min(2400, p.imageinfo[0].width), height: Math.round(p.imageinfo[0].height * Math.min(1, 2400 / p.imageinfo[0].width)), engine: 'commons'
  })).filter(Boolean);
}

const ENGINES = {
  bing: (q, o) => bing(q, o),
  duckduckgo: duck,
  yandex,
  google,
  sitios: (q, o) => bing(q, { ...o, sites: SPORT_SITES.slice(0, 10) }),
  commons
};

/**
 * Busca en varias fuentes (en orden) hasta juntar `want` candidatos útiles.
 * Las fuentes que fallan o piden captcha se anotan y se sigue con las demás.
 */
async function search(query, { fetcher = browserFetch(), order = ['google', 'duckduckgo', 'yandex', 'bing', 'sitios', 'commons'], want = 30, onCaptcha = null } = {}) {
  const found = [], problems = [], seen = new Set();
  for (const name of order) {
    if (found.length >= want) break;
    try {
      for (const c of await ENGINES[name](query, { fetcher, ...(name === 'google' && fetcher.fake ? { render: null } : {}) })) {
        if (!c.url || seen.has(c.url) || STOCK.test(c.url) || STOCK.test(c.page) || /\.svg(\?|$)|\.gif(\?|$)/i.test(c.url)) continue;
        seen.add(c.url);
        found.push(c);
      }
    } catch (error) {
      problems.push({ engine: name, message: error.message, captcha: Boolean(error.captcha), url: error.url });
      if (error.captcha && onCaptcha) onCaptcha(error);
    }
  }
  return { results: found, problems };
}

/** Abre la ventana del buscador (misma sesión) para que resuelvas un captcha. */
function openCaptcha(url) {
  const { BrowserWindow } = require('electron');
  const win = new BrowserWindow({ width: 1000, height: 760, title: 'Verificación del buscador', webPreferences: { partition: PARTITION } });
  win.loadURL(url);
  return new Promise(resolve => win.on('closed', resolve));
}

module.exports = { news, parseNews, renderPage, WIKI_UA, headersFor, search, bing, duck, google, yandex, commons, parseBing, parseDuck, parseGoogle, parseYandex, browserFetch, openCaptcha, CaptchaError, STOCK, SPORT_SITES, PARTITION, UA };
