'use strict';
/**
 * IA del editor (todo gratis):
 *  - En la nube con tu clave gratuita: Gemini (principal) y Groq (respaldo). Si una llega a su
 *    límite del día, se usa la otra; si no hay ninguna, la IA local (Ollama) si está instalada.
 *  - «Director»: lee la sección, la subsección y lo que dijiste (con tiempos) y devuelve el plan de
 *    momentos: quién, época, partido, qué tipo de imagen, sonido, y dónde vas tú en cámara.
 *  - «Ojo»: mira las fotos candidatas (miniaturas) y elige la que encaja o ninguna.
 * Sin IA todo sigue funcionando con las reglas.
 */
const fs = require('node:fs');
const path = require('node:path');

const PROVIDERS = ['gemini', 'groq', 'ollama'];
const KINDS = ['foto', 'partido', 'marcador', 'escudo', 'dato', 'meme', 'tarjeta', 'camara'];
/** Reconoce qué clave hay en el portapapeles (Gemini «AIza…», Groq «gsk_…», GIPHY/Klipy 32+ caracteres). */
function detectKey(text) {
  const t = String(text || '').trim();
  if (/^AIza[0-9A-Za-z_-]{30,}$/.test(t)) return { provider: 'gemini', key: t };
  if (/^gsk_[0-9A-Za-z]{30,}$/.test(t)) return { provider: 'groq', key: t };
  if (/^[0-9A-Za-z]{32}$/.test(t)) return { provider: 'giphy', key: t };
  if (/^[0-9A-Za-z_-]{30,80}$/.test(t)) return { provider: 'klipy', key: t };
  return null;
}
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const GROQ = 'https://api.groq.com/openai/v1';
const OLLAMA = 'http://127.0.0.1:11434';

function create(root, vault = null, { fetcher = (...a) => fetch(...a) } = {}) {
  const file = path.join(root, 'Recursos', 'Directos', 'ia.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = data => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); };
  const seal = text => vault?.isEncryptionAvailable?.() ? { cipher: vault.encryptString(text).toString('base64') } : { plain: text };
  const open = v => { if (!v) return ''; try { return v.cipher ? vault.decryptString(Buffer.from(v.cipher, 'base64')) : v.plain || ''; } catch { return ''; } };
  const keyOf = name => process.env['RECORDS_' + name.toUpperCase() + '_KEY'] || open(read().keys?.[name]);
  const exhausted = new Map(); // proveedor → hora hasta la que no se usa (límite del día alcanzado)

  const accountOf = () => process.env.RECORDS_CLOUDFLARE_ACCOUNT || read().cloudflareAccount || '';
  /** Datos para el motor de imágenes anime (la clave no sale nunca hacia la interfaz). */
  const cloud = () => { const a = read().anime || {}; return { key: keyOf('cloudflare'), account: accountOf(), enabled: a.enabled !== false, local: a.local === true, localUrl: a.localUrl || '' }; };
  function setCloudflare({ key, account } = {}) {
    const id = String(account || '').trim().toLowerCase(), token = String(key || '').trim(), c = read();
    if (!id && !token) { if (c.keys) delete c.keys.cloudflare; delete c.cloudflareAccount; write(c); return status(); }
    if (!/^[0-9a-f]{32}$/.test(id)) throw Error('El Account ID son 32 letras y números. Cópialo de la página «Use REST API» de Cloudflare');
    if (!/^[0-9A-Za-z_-]{30,200}$/.test(token)) throw Error('La clave (API Token) no parece completa. Cópiala otra vez');
    c.keys ||= {}; c.keys.cloudflare = seal(token); c.cloudflareAccount = id; write(c); return status();
  }

  function status() {
    const c = read();
    return {
      gemini: { connected: Boolean(keyOf('gemini')), model: c.models?.gemini || null },
      groq: { connected: Boolean(keyOf('groq')), model: c.models?.groq || null, vision: c.models?.groqVision || null },
      ollama: { model: c.models?.ollama || null, url: c.ollamaUrl || OLLAMA },
      giphy: { connected: Boolean(keyOf('giphy')) }, klipy: { connected: Boolean(keyOf('klipy')) },
      cloudflare: { connected: Boolean(keyOf('cloudflare') && accountOf()), account: accountOf() ? '…' + accountOf().slice(-4) : '' }, anime: { enabled: c.anime?.enabled !== false, local: c.anime?.local === true, localUrl: c.anime?.localUrl || '' },
      enabled: c.enabled !== false, searchWhileRecording: c.searchWhileRecording !== false
    };
  }
  function setKey(name, key) {
    if (!['gemini', 'groq', 'giphy', 'klipy'].includes(name)) throw Error('Proveedor desconocido');
    const c = read();
    c.keys ||= {};
    if (key) c.keys[name] = seal(String(key).trim()); else delete c.keys[name];
    if (c.models) { delete c.models[name]; if (name === 'gemini') delete c.models.geminiLite; }
    write(c);
    return status();
  }
  function setOptions({ enabled, ollamaModel, ollamaUrl, searchWhileRecording, animeEnabled, animeLocal, animeLocalUrl } = {}) {
    const c = read();
    if (animeEnabled !== undefined || animeLocal !== undefined || animeLocalUrl !== undefined) {
      c.anime ||= {}; if (animeEnabled !== undefined) c.anime.enabled = animeEnabled !== false; if (animeLocal !== undefined) c.anime.local = animeLocal === true;
      if (animeLocalUrl !== undefined) { const u = String(animeLocalUrl || '').trim().replace(/\/$/, ''); if (u && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u)) throw Error('La IA local debe estar en este PC, por ejemplo http://127.0.0.1:7860'); c.anime.localUrl = u; }
    }
    if (enabled !== undefined) c.enabled = enabled !== false;
    if (searchWhileRecording !== undefined) c.searchWhileRecording = searchWhileRecording !== false;
    if (ollamaModel !== undefined) { c.models ||= {}; c.models.ollama = String(ollamaModel || '').trim() || null; }
    if (ollamaUrl) c.ollamaUrl = String(ollamaUrl).replace(/\/$/, '');
    write(c);
    return status();
  }
  const remember = (name, model) => { const c = read(); c.models ||= {}; c.models[name] = model; write(c); };

  // ── Elegir modelo gratuito disponible (los nombres cambian: se piden a cada servicio) ──
  /** `light`: el modelo sencillo, con muchas más consultas gratis al día. Para tareas cortas alcanza. */
  async function geminiModel(signal, light = false) {
    const c = read(), slot = light ? 'geminiLite' : 'gemini';
    if (c.models?.[slot]) return c.models[slot];
    const r = await fetcher(GEMINI + '/models?pageSize=200&key=' + encodeURIComponent(keyOf('gemini')), {signal});
    if (!r.ok) throw Error('Gemini: ' + r.status + ' ' + (await r.text()).slice(0, 160));
    const list = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
    const rank = n => (/flash/.test(n) ? 100 : 0) + (/lite/.test(n) ? light ? 40 : -5 : 0) + (/preview|exp|tts|image|live|audio|embedding|thinking/.test(n) ? -50 : 0) + (Number((/(\d+(?:\.\d+)?)/.exec(n) || [])[1]) || 0) + (/latest/.test(n) ? 3 : 0);
    const best = list.filter(n => /gemini/.test(n)).sort((a, b) => rank(b) - rank(a))[0];
    if (!best) throw Error('Gemini no ofrece modelos con esta clave');
    remember(slot, best);
    return best;
  }
  async function groqModels(signal) {
    const c = read();
    if (c.models?.groq) return { text: c.models.groq, vision: c.models.groqVision || null };
    const r = await fetcher(GROQ + '/models', { signal,headers: { Authorization: 'Bearer ' + keyOf('groq') } });
    if (!r.ok) throw Error('Groq: ' + r.status + ' ' + (await r.text()).slice(0, 160));
    const ids = ((await r.json()).data || []).map(m => m.id);
    const text = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'].find(x => ids.includes(x)) || ids.find(x => /70b|120b|qwen/.test(x)) || ids[0];
    const vision = ids.find(x => /qwen3\.\d|vision|vl|scout|maverick/i.test(x)) || null;
    const cc = read(); cc.models ||= {}; cc.models.groq = text; cc.models.groqVision = vision; write(cc);
    return { text, vision };
  }

  // ── Llamada a cada proveedor (texto + imágenes opcionales en base64 JPEG) ──
  async function gemini(prompt, images = [], signal, light = false, again = false) {
    const model = await geminiModel(signal, light);
    const parts = [{ text: prompt }, ...images.map(b => ({ inline_data: { mime_type: 'image/jpeg', data: b.toString('base64') } }))];
    const r = await fetcher(GEMINI + '/models/' + model + ':generateContent?key=' + encodeURIComponent(keyOf('gemini')), {
      signal,method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json' } })
    });
    // Un modelo retirado se olvida y se elige otro; si el bueno se agotó, sigue el sencillo, que tiene su propio límite.
    if (r.status === 404 && !again) { const c = read(); delete c.models?.[light ? 'geminiLite' : 'gemini']; write(c); return gemini(prompt, images, signal, light, true); }
    if (r.status === 429 && !light && await geminiModel(signal, true).catch(() => model) !== model) return gemini(prompt, images, signal, true, again);
    if (r.status === 429) throw Object.assign(Error('Gemini: límite del día'), { limit: true });
    if (!r.ok) throw Error('Gemini: ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const data = await r.json();
    return (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
  async function groq(prompt, images = [], signal) {
    const { text, vision } = await groqModels(signal);
    if (images.length && !vision) throw Error('Groq: sin modelo de visión');
    const content = images.length ? [{ type: 'text', text: prompt }, ...images.slice(0, 3).map(b => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b.toString('base64') } }))] : prompt;
    const r = await fetcher(GROQ + '/chat/completions', {
      signal,method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keyOf('groq') },
      body: JSON.stringify({ model: images.length ? vision : text, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'user', content }] })
    });
    if (r.status === 429) throw Object.assign(Error('Groq: límite alcanzado'), { limit: true });
    if (!r.ok) throw Error('Groq: ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return (await r.json()).choices?.[0]?.message?.content || '';
  }
  async function ollama(prompt, images = [], signal) {
    const c = read();
    const model = c.models?.ollama;
    if (!model) throw Error('IA local sin modelo');
    const r = await fetcher((c.ollamaUrl || OLLAMA) + '/api/chat', {
      signal,method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format: 'json', options: { temperature: 0.2 }, messages: [{ role: 'user', content: prompt, ...(images.length ? { images: images.slice(0, 3).map(b => b.toString('base64')) } : {}) }] })
    });
    if (!r.ok) throw Error('IA local: ' + r.status);
    return (await r.json()).message?.content || '';
  }
  const CALL = { gemini, groq, ollama };
  const usable = name => name === 'ollama' ? Boolean(read().models?.ollama) : Boolean(keyOf(name));

  /** Pregunta en JSON con el primer proveedor disponible; pasa al siguiente si uno falla o llega a su límite. */
  async function ask(prompt, { images = [],signal,timeoutMs,light = false } = {}) {
    const stop=timeoutMs?AbortSignal.timeout(timeoutMs):null;
    const requestSignal=signal&&stop?AbortSignal.any([signal,stop]):signal||stop||undefined;
    if (read().enabled === false) return null;
    const errors = [];
    for (const name of PROVIDERS) {
      if(requestSignal?.aborted)throw Error('Consulta IA cancelada o sin respuesta');
      if (!usable(name) || (exhausted.get(name) || 0) > Date.now()) continue;
      try {
        const raw = await CALL[name](prompt, images,requestSignal,light);
        const json = parseJson(raw);
        if (json) return { provider: name, data: json };
        errors.push(name + ': respuesta sin JSON');
      } catch (error) {
        if (error.limit) exhausted.set(name, Date.now() + 60 * 60000);
        errors.push(error.message);
      }
    }
    if (errors.length) throw Error('IA no disponible: ' + errors.join(' · '));
    return null;
  }
  const available = () => read().enabled !== false && PROVIDERS.some(n => usable(n) && (exhausted.get(n) || 0) <= Date.now());

  /** Prueba un proveedor (botón «Probar»). */
  async function test(name) {
    const raw = await CALL[name]('Responde solo este JSON: {"ok": true, "mensaje": "listo"}');
    return { ok: Boolean(parseJson(raw)?.ok), model: status()[name]?.model || read().models?.[name] || null };
  }

  /**
   * Director: plan de momentos para una parte. `lines` = frases con su tiempo real [{start,end,text}].
   * Devuelve [{start,end,kind,who,club,years,opponent,event,query,sound,why}] o null.
   */
  async function plan({ project, section, lines, rhythm = 5, examples = [], prefs = '', facts = '' }) {
    if (!available()) return null;
    const prompt = [
      'Eres el editor de un canal de YouTube de fútbol en español. Decide qué se ve en pantalla en cada momento.',
      'Video: «' + project.title + '». Sección: «' + (section.groupTitle || section.title) + '»' + (section.part ? ' · subsección «' + section.title + '»' : '') + '.',
      'Lo que dice el presentador, con segundos:',
      ...lines.map(l => '[' + l.start.toFixed(1) + '-' + l.end.toFixed(1) + '] ' + l.text),
      'Perfil editorial: '+require('../renderer/direct-profiles.js').get(project.title,project.settings?.editorialProfile).guide,
      'Referencia de cadencia aprendida: '+rhythm+' s para planos normales; adapta al contexto, sin acortar cámara o gráficos por obligación.',
      'Reglas: gancho rápido 1,5–3 s por imagen, desarrollo 4–6 s, explicaciones 6–8 s. Reserva pocos planos de cámara exclusivos de 4–6 s para opiniones, preguntas y revelaciones. No uses emojis ni pegatinas.',
      'Para cada persona indica la ÉPOCA exacta de la que se habla (club y años de esa etapa, si era jugador o entrenador) y si es un partido concreto, el rival y el año.',
      'kind: "foto" (foto real), "partido", "marcador", "escudo", "dato", "meme" (solo si aporta), "tarjeta" (didáctica si no existe foto), "camara" (presentador exclusivo).',
      'Mezcla fotografías, partidos, estadísticas y cámara; evita adornos, no rellenes por obligación y no repitas imágenes. Meme como máximo cada 25 s.',
      facts ? 'Datos verificados: ' + facts : '',
      prefs ? 'Preferencias del editor (aprendidas): ' + prefs : '',
      ...(examples.length ? ['Ejemplos de cómo edita este canal (imítalo):', ...examples] : []),
      'query: lo que escribirías en Google Imágenes para encontrar ESA foto (nombre completo + club + rival/año). sound: "whoosh", "impacto", "dato", "redoble" o "ninguno".',
      'Responde SOLO JSON: {"momentos":[{"start":0,"end":5,"kind":"foto","who":"","role":"jugador|entrenador|","club":"","years":"","opponent":"","event":"","query":"","text":"","sound":"","why":""}]}'
    ].filter(Boolean).join('\n');
    let r = await ask(prompt);
    // Segunda pasada: un revisor corrige repeticiones, huecos, épocas y saturación.
    if (r?.data?.momentos?.length) {
      const review = await ask('Eres el revisor de edición de un video de fútbol. Corrige este plan: quita repeticiones seguidas del mismo tipo, rellena huecos de más de ' + (rhythm + 1) +
        ' s con algo nuevo, revisa que cada persona sea de la época correcta, no más de un meme cada 25 s ni emojis, pegatinas o cómics, nada encima de opiniones (camara). Devuelve el plan corregido con el mismo formato JSON.\n' +
        'Frases: ' + lines.map(l => '[' + l.start.toFixed(1) + '] ' + l.text).join(' | ').slice(0, 5000) + '\nPlan: ' + JSON.stringify(r.data).slice(0, 8000)).catch(() => null);
      if (Array.isArray(review?.data?.momentos) && review.data.momentos.length >= Math.ceil(r.data.momentos.length / 2)) r = { ...r, data: review.data, reviewed: true };
    }
    const list = Array.isArray(r?.data?.momentos) ? r.data.momentos : Array.isArray(r?.data) ? r.data : null;
    if (!list) return null;
    const dur = section.take?.duration || 1e9;
    return { provider: r.provider, moments: list.map(m => ({
      start: clamp(Number(m.start), 0, dur), end: clamp(Number(m.end), 0, dur), kind: KINDS.includes(m.kind) ? m.kind : 'foto',
      who: str(m.who), role: ['jugador', 'entrenador'].includes(m.role) ? m.role : null, club: str(m.club), years: str(m.years), opponent: str(m.opponent), event: str(m.event),
      query: str(m.query, 160), text: str(m.text, 60), sound: ['whoosh', 'impacto', 'dato', 'redoble', 'ninguno'].includes(m.sound) ? m.sound : 'whoosh', why: str(m.why, 160)
    })).filter(m => m.end - m.start >= 1).sort((a, b) => a.start - b.start) };
  }

  /** Ojo: de hasta 6 miniaturas, ¿cuál encaja con el momento? Devuelve {index (-1 = ninguna), why}. */
  async function judge({ moment, thumbs }) {
    if (!available() || !thumbs.length) return null;
    const desc = [moment.who && 'persona: ' + moment.who, moment.role && 'como ' + moment.role, moment.club && 'club/selección: ' + moment.club,
      (moment.years || moment.year) && 'época: ' + (moment.years || moment.year), moment.opponent && 'rival: ' + moment.opponent, moment.event && 'hecho: ' + moment.event].filter(Boolean).join(', ');
    const sheet = thumbs.slice(0, 6);
    const prompt = 'Fotos numeradas del 0 al ' + (sheet.length - 1) + ' (en ese orden). Momento del video de fútbol: ' + desc + '. Frase: «' + (moment.sentence || '') + '».\n' +
      'Elige la foto que muestre a ESA persona en ESA época (no de entrenador si se habla de cuando jugaba, no otro jugador), mejor de partido o de prensa, sin titulares grandes ni caras de presentadores encima. Si ninguna sirve, -1.\n' +
      'Responde SOLO JSON: {"index": 0, "why": "razón corta"}';
    let r = null;
    // Groq ve hasta 3 imágenes por petición: se mandan de 3 en 3 si hace falta.
    try { r = await ask(prompt, { images: sheet }); } catch { r = null; }
    if (!r) return null;
    const index = Number(r.data.index);
    return { index: Number.isInteger(index) && index >= -1 && index < sheet.length ? index : -1, why: str(r.data.why, 120), provider: r.provider };
  }

  return { status, cloud, setCloudflare, setKey, setOptions, ask, available, test, plan, judge, keyOf };
}

function parseJson(raw) {
  if (!raw) return null;
  const text = String(raw).replace(/^```(?:json)?|```$/gm, '').trim();
  try { return JSON.parse(text); } catch {}
  const m = /[{[][\s\S]*[}\]]/.exec(text);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
const str = (v, n = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

module.exports = { create, parseJson, detectKey, PROVIDERS, KINDS };
