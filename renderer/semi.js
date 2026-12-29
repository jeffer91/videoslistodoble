'use strict';
/**
 * Videos semilargos · pantalla. Cinco pasos, uno a la vez: Guion → Grabar → Cortar → Imágenes → Publicar.
 * Usa la vista, la grabadora y el teleprompter de «Videos largos directos» (DirectLong) y habla con semi.cjs.
 */
(function () {
  const D = window.DirectLong, S = D.state, { esc, clock, toast } = D;
  const X = { home: null, v: null, settings: {}, youtube: { connected: false }, slot: null, step: 'guion', busy: '', saved: '', beat: null, upload: null, when: 'programar', custom: '', connect: false, edit: false, shape: 'youtube', peaks: {}, looks: null, orient: 'ancho', shot: null, draft: null, act: null, guess: null, pick: null, count: 0, topic: '', ideas: null, seed: 0, lists: null, hooks: null, tip: null, studio: null };
  const view = () => document.getElementById('direct-view'), q = s => view()?.querySelector(s);
  async function call(action, data) { const r = await window.studio.call('semi:call', { action, data: data || {} }); if (!r.ok) throw Error(r.error || 'Error desconocido'); return r.data; }
  const btn = (action, text, cls = '', more = '') => '<button data-sm="' + action + '" class="' + cls + '" ' + more + '>' + text + '</button>';
  const fileUrl = rel => 'records://direct/file/' + encodeURIComponent(X.v.id) + '/' + rel.split('/').map(encodeURIComponent).join('/');
  const thumbUrl = t => 'records://direct/thumb/' + encodeURIComponent(t);
  const dayText = iso => { const d = new Date(iso), diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000), hour = d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false }); return (diff === 0 ? 'hoy' : diff === 1 ? 'mañana' : d.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' })) + ' a las ' + hour; };
  const active = () => S.active && S.semi, editingText = () => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '') && document.activeElement.type !== 'checkbox' && view()?.contains(document.activeElement);

  // ── Inicio ──
  async function enter() { if (X.v && S.project) { const o = await call('open', { id: X.v.id }).catch(() => null); if (o) { load(o, X.step); return; } } await goHome(); }
  async function goHome() { await D.recorder.close(); window.DirectPrompter.unmount(); X.v = null; X.guess = null; X.pick = null; X.count = 0; X.topic = ''; X.ideas = null; X.lists = null; S.project = null; S.page = 'home'; S.tab = 'guion'; X.home = await call('home'); X.formats = X.home.formats; X.settings = X.home.settings; X.youtube = X.home.youtube; D.render(); }
  function load(o, step) {
    X.v = o.view; X.settings = o.settings; X.youtube = o.youtube; X.slot = o.slot; X.when = o.settings.mode; X.beat = null; X.edit = false; X.peaks = {}; X.looks = null; X.shot = null; X.draft = null; X.act = null; X.lists = null; X.hooks = null; X.tip = null; X.studio = null; D.setProject(o.project); S.page = 'project'; S.sectionId = o.project.sections[0]?.id || null; S.pending ||= [];
    go(step && allowed(step) ? step : stepOf(X.v));
  }
  const stepOf = v => ({ guion: 'guion', grabar: 'grabar', cortando: 'cortar', cortar: 'cortar', imagenes: 'imagenes', error: v.failed === 'cortar' ? 'cortar' : 'publicar' }[v.stage] || 'publicar');
  const allowed = step => { const v = X.v; return step === 'guion' || (step === 'grabar' ? v.measure.words > 0 : step === 'cortar' ? v.take : step === 'imagenes' ? v.ready : v.ready && Boolean(v.video || v.job || v.queued || ['editando', 'listo', 'error'].includes(v.stage))); };
  function go(step) { stopPlay(); if (step === 'cortar') Object.assign(C, { sel: null, pick: null, undo: [], heads: {} }); X.step = step; X.looks = null; X.shot = null; X.draft = null; X.act = null; S.tab = step === 'grabar' ? 'grabacion' : 'semi'; D.render(); }
  async function open(id) { const o = await call('open', { id }); S.pending = await D.call('take.pending', { id }).catch(() => []); load(o); }

  const STATE = c => c.working ? [c.stage === 'cortando' ? 'Cortando…' : 'Armando el video…', 'work'] : c.published ? c.published.publishAt && Date.parse(c.published.publishAt) > Date.now() ? ['Sale ' + dayText(c.published.publishAt), 'ok'] : ['En YouTube', 'ok'] : { guion: ['Guion', ''], grabar: ['Listo para grabar', ''], cortando: ['Cortando', 'work'], cortar: ['Revisa los cortes', 'gold'], imagenes: ['Revisa las imágenes', 'gold'], editando: ['En edición', 'work'], listo: ['Listo para publicar', 'gold'], error: ['Necesita atención', 'bad'] }[c.stage] || ['', ''];
  // ── Formato del video: se reconoce por el tema y se cambia con un toque ──
  const formatOf = key => (X.home?.formats || X.formats || []).find(f => f.key === key) || { key, name: key, hint: '', unit: '' };
  const chip = (action, key, text, on, more = '') => '<button data-sm="' + action + '" data-key="' + key + '" class="sm-chip' + (on ? ' active' : '') + '" aria-pressed="' + on + '" style="--c:' + (formatOf(key).color || '#d4b15f') + '" ' + more + '>' + esc(text) + '</button>';
  /** Elección de formato. `now`: { key, count }, `near`: los que más encajan. */
  function formatHtml(action, now, near, labels = {}, off = '') {
    const all = X.home?.formats || X.formats || [], f = formatOf(now.key), show = [...new Set([now.key, ...near])], rest = all.filter(x => !show.includes(x.key));
    return '<div class="sm-chips">' + show.map(k => chip(action, k, k === 'top' ? 'Top ' + (k === now.key ? now.count : formatOf(k).count) : labels[k] && k !== now.key ? labels[k] : formatOf(k).name, k === now.key, off)).join('') + '<select data-format-more="' + action + '" aria-label="Otro formato" ' + off + '><option value="">Otro formato…</option>' + rest.map(x => '<option value="' + x.key + '">' + esc(x.name) + ' · ' + esc(x.hint) + '</option>').join('') + '</select></div>' +
      (f.unit && !f.fixed ? '<div class="sm-count"><span>' + esc({ Puesto: 'Puestos', Dato: 'Datos', Ronda: 'Rondas', Clave: 'Claves', Paso: 'Pasos', Hecho: 'Hechos', Etapa: 'Etapas', Frase: 'Frases', Pista: 'Pistas' }[f.unit] || f.unit) + '</span><div class="dl-seg">' + [3, 4, 5].map(n => btn(action + '-count', n, n === now.count ? 'active' : '', 'data-count="' + n + '" aria-pressed="' + (n === now.count) + '" ' + off)).join('') + '</div></div>' : '');
  }
  const newFormat = () => { const g = X.guess, key = X.pick || g?.key; return key ? { key, count: X.count || (key === g?.key ? g.count : 0) || formatOf(key).count } : null; };
  function guessHtml() { const g = X.guess, now = newFormat(); if (!g || !now) return ''; return '<p>' + (X.pick ? 'Será este formato:' : g.sure ? 'Esto parece:' : '¿Cuál de estos es?') + ' <small>' + esc(formatOf(now.key).hint) + '</small></p>' + formatHtml('new-format', now, g.options, g.labels) + (g.capped && now.key === g.key ? '<small>Como es un video corto, el máximo es 5.</small>' : ''); }
  let guessing = 0;
  async function guess(text) { const n = ++guessing; X.topic = text; if (!text.trim()) { X.guess = null; X.pick = null; X.count = 0; } else { const g = await call('format.detect', { topic: text }); if (n !== guessing) return; X.guess = g; } const box = q('#sm-guess'); if (box) box.innerHTML = guessHtml(); }
  const ideasHtml = () => X.ideas ? '<div class="sm-ideas">' + X.ideas.map((t, i) => '<button data-sm="idea" data-i="' + i + '"><b>' + esc(t.title) + '</b><small>' + esc(t.label) + (t.list ? ' · para tu lista vacía «' + esc(t.list) + '»' : '') + '</small></button>').join('') + btn('ideas', 'Otras ideas', 'link') + '</div>' : '';
  function homeHtml() {
    const h = X.home; if (!h) return '<div class="dl-shell"><p>Cargando…</p></div>';
    const cards = h.cards.map(c => { const [text, cls] = STATE(c); return '<article class="sm-card"><button class="sm-card-open" data-sm="open" data-id="' + esc(c.id) + '"><span class="sm-card-pic">' + (c.thumb ? '<img src="' + thumbUrl(c.thumb) + '" alt="" loading="lazy">' : '▶') + '</span><b>' + esc(c.title) + '</b><span class="sm-tag ' + cls + '">' + esc(text) + '</span><small><i class="sm-dot" style="background:' + esc(c.color) + '"></i>' + esc(c.format) + ' · ' + clock(c.duration) + '</small></button>' + btn('remove', '✕', 'sm-x', 'data-id="' + esc(c.id) + '" data-title="' + esc(c.title) + '" title="Eliminar" aria-label="Eliminar ' + esc(c.title) + '"') + '</article>'; }).join('');
    const ready = (ok, yes, no, action) => '<li class="' + (ok ? 'ok' : '') + '">' + (ok ? '✓ ' + yes : '○ ' + no + (action || '')) + '</li>';
    return '<div class="dl-shell"><header class="dl-hero"><div><span class="dl-kicker">UN VIDEO AL DÍA</span><h1>Videos semilargos</h1><p>De 3 a 4 minutos, directo a YouTube. Guion, grabar, cortar, imágenes y publicar: un paso a la vez.</p></div></header>' +
      '<section class="sm-new"><label for="sm-title">¿De qué trata el video de hoy?</label><div class="dl-row"><input id="sm-title" maxlength="120" placeholder="Los mejores arqueros de la historia" autocomplete="off" value="' + esc(X.topic) + '">' + btn('create', 'Empezar') + '</div><div id="sm-guess" class="sm-guess" aria-live="polite">' + guessHtml() + '</div>' + (h.series ? '<button data-sm="series" class="sm-series"><small>Sigue tu serie · capítulo ' + h.series.n + ' de ' + h.series.of + '</small><b>' + esc(h.series.title) + '</b></button>' : '') + (X.ideas ? ideasHtml() : btn('ideas', 'Dame ideas de temas', 'link')) + '</section>' +
      (h.remind ? '<section class="sm-remind"><div><b>Ya salió «' + esc(h.remind.title) + '»</b><small>Lo anunciaste en «' + esc(h.remind.from) + '». Ponle ahora su tarjeta: así el video viejo lleva al nuevo.</small></div>' + btn('copy', 'Copiar enlace', 'secondary', 'data-text="' + esc(h.remind.url) + '"') + btn('yt', 'Abrir en Studio', '', 'data-url="' + esc(h.remind.studio) + '"') + btn('remind-done', 'Listo', 'link', 'data-id="' + esc(h.remind.id) + '"') + '</section>' : '') +
      (cards ? '<div class="sm-cards">' + cards + '</div>' : '') +
      '<section class="dl-panel sm-setup"><h2>Preparado para publicar solo</h2><ul>' + ready(h.youtube.connected, 'YouTube: ' + esc(h.youtube.channel?.label || 'conectado'), 'YouTube sin conectar', btn('connect', 'Conectar', 'secondary')) +
      ready(h.whisper, 'Subtítulos y corte de errores listos', 'Sin Whisper todavía: hace los subtítulos y quita frases repetidas', btn('whisper', 'Instalar', 'secondary')) + ready(h.ai, 'IA conectada: elige mejor fotos, música y títulos', 'Sin IA gratis: funciona igual, con menos puntería', btn('ai', 'Conectar', 'secondary')) + '</ul>' +
      (X.connect ? connectHtml() : '') + '<div class="dl-row wrap">' + [['intro', 'Intro'], ['ending', 'Ending']].map(([k, t]) => { const c = h.clips[k]; return '<label class="dl-field inline">' + t + ' de YouTube' + (c.list.length ? '<select id="sm-' + k + '">' + c.list.map(x => '<option value="' + x.id + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.name) + ' · ' + clock(x.duration) + '</option>').join('') + '</select>' : '') + '</label>' + btn('clip-add', c.list.length ? '＋' : 'Agregar ' + k, c.list.length ? 'secondary' : '', 'data-role="' + k + '" aria-label="Agregar ' + k + '"'); }).join('') + '</div>' +
      '<div class="dl-row wrap"><label class="dl-field inline">Hora de publicación<input type="time" id="sm-hour" value="' + esc(h.settings.hour) + '"></label><label class="dl-field inline">Tu voz<select id="sm-voice">' + [['natural', 'Natural y limpia'], ['locutor', 'Locutor de radio'], ['podcast', 'Podcast'], ['original', 'Sin cambios']].map(([k, t]) => '<option value="' + k + '"' + (h.settings.voice === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label></div></section></div>';
  }
  const connectHtml = () => '<div class="sm-connect"><p>Pega los datos de tu cliente de Google (OAuth de escritorio). Es el mismo de Estadísticas → Conexiones y se guarda cifrado en tu equipo.</p><input id="sm-client" placeholder="ID de cliente · termina en .apps.googleusercontent.com" autocomplete="off"><input id="sm-secret" type="password" placeholder="Secreto de cliente" autocomplete="off">' + btn('connect-go', 'Conectar con Google') + '</div>';

  // ── Estructura ──
  function html() {
    if (S.page === 'home' || !X.v) return homeHtml();
    const v = X.v, steps = [['guion', 'Guion', v.measure.words > 0 && (v.some || X.step !== 'guion')], ['grabar', 'Grabar', v.take], ['cortar', 'Cortar', v.ready && !['cortar', 'cortando'].includes(v.stage)], ['imagenes', 'Imágenes', Boolean(v.video)], ['publicar', 'Publicar', Boolean(v.published?.current)]];
    return '<div class="dl-shell sm"><header class="sm-top">' + btn('home', '← Mis videos', 'secondary') + '<h1>' + esc(v.title) + '</h1><nav aria-label="Pasos">' + steps.map(([id, t, done], i) => '<button data-sm="step" data-step="' + id + '" class="' + (X.step === id ? 'active ' : '') + (done ? 'done' : '') + '"' + (X.step === id ? ' aria-current="step"' : '') + (allowed(id) ? '' : ' disabled') + '><i>' + (done ? '✓' : i + 1) + '</i>' + t + '</button>').join('') + '</nav></header>' +
      { guion: scriptHtml, grabar: recordHtml, cortar: cutHtml, imagenes: imagesHtml, publicar: publishHtml }[X.step]() + '</div>';
  }

  // ── 1 · Guion ──
  const MEASURE = m => m.state === 'vacio' ? 'Unas ' + m.goal.best + ' palabras son ' + clock(m.goal.seconds) + ' minutos' : m.words + ' palabras · ' + clock(m.seconds) + ' · ' + { corto: 'le faltan unas ' + (m.goal.best - m.words) + ' para llegar a ' + clock(m.goal.seconds), bien: 'duración perfecta', largo: 'le sobran unas ' + (m.words - m.goal.best) }[m.state];
  const imagesText = v => v.images.searching ? 'Buscando imágenes · ' + v.images.ready + ' de ' + v.images.total : v.images.total ? v.images.ready + ' de ' + v.images.total + ' imágenes listas' : '';
  const partsList = v => v.parts.length ? '<b>Se graba en ' + (v.parts.length === 1 ? '1 parte' : v.parts.length + ' partes') + '</b><ol>' + v.parts.map(p => '<li class="' + (p.take ? 'ok' : '') + '"><span>' + esc(p.title) + '</span><small>' + (p.take ? '✓ ' : '') + clock(p.seconds) + '</small></li>').join('') + '</ol>' : '';
  const formatBox = v => { const f = v.format, off = v.job || v.queued ? 'disabled' : ''; return '<b>Formato</b>' + formatHtml('format', f, f.by === 'auto' && f.options.length > 1 ? f.options : [], {}, off); };
  const promptText = v => 'Pégalo en Claude, ChatGPT o Gemini. Te devuelve el guion ' + (v.format.unit ? 'de tu ' + (v.format.key === 'top' ? v.format.label : 'video en formato ' + v.format.name) + ', con los datos que salen en pantalla.' : 'en 8 secciones, con llamados a la acción naturales.');
  /** Un consejo a la vez: dónde se puede ir la gente y qué frase poner ahí. Después, los datos por revisar. */
  function tipHtml() {
    const h = X.hooks; if (!h || X.v.measure.words < 60) return ''; const all = h.tips.length + h.doubts.length, t = h.tips[0], d = h.doubts[0];
    if (t) { const T = X.tip?.id === t.id ? X.tip : X.tip = { id: t.id, i: 0, say: t.say, asked: false }; return '<div class="sm-tip"><small>' + (all > 1 ? 'Consejo · quedan ' + all : 'Último consejo') + ' · ' + clock(t.at) + '</small><b>' + esc(t.title) + '</b><p>' + esc(t.why) + '</p><q>' + esc(t.remove ? t.find : T.say[T.i]) + '</q><div class="dl-row wrap">' + btn('tip-ok', t.remove ? 'Quitar' : t.swap ? 'Cambiar' : 'Agregar', '', X.busy === 'tip' ? 'disabled' : '') + (t.remove ? '' : btn('tip-other', X.busy === 'tip' ? 'Pensando…' : 'Otra frase', 'secondary', X.busy === 'tip' ? 'disabled' : '')) + btn('tip-skip', 'Ignorar', 'link') + '</div></div>'; }
    if (d) return '<div class="sm-tip data"><small>' + (all > 1 ? 'Datos por revisar · quedan ' + all : 'Dato por revisar') + '</small><b>¿' + esc(d.value + (d.label ? ' ' + d.label : '')) + '?</b><p>No lo encontré en el artículo de ' + esc(d.page) + '. Puede estar bien: míralo antes de grabar.</p><q>' + esc(d.text) + '</q><div class="dl-row wrap">' + btn('wiki', 'Ver en Wikipedia', 'secondary', 'data-url="' + esc(d.url) + '"') + btn('tip-skip', 'Ya lo revisé', '', 'data-id="' + esc(d.id) + '"') + '</div></div>';
    return '<small class="sm-ok">✓ Sin consejos pendientes' + (h.checked ? ' · ' + h.checked + (h.checked === 1 ? ' dato buscado' : ' datos buscados') + ' en Wikipedia' : '') + '</small>';
  }
  /** Qué más puede ver la gente: el video que ya tienes y el que viene. */
  function afterHtml() {
    const h = X.hooks; if (!h) return ''; const pick = h.seen && !h.options.some(o => o.id === h.seen.id) ? [h.seen, ...h.options] : h.options;
    return '<div class="sm-after"><b>Serie y siguiente video</b>' + (h.episode ? '<small>Capítulo ' + h.episode.n + ' de ' + h.episode.of + ' · ' + esc(h.episode.series) + '</small>' : '') +
      (h.models.length ? '<label>Igual que<select id="sm-like"><option value="no"' + (h.like ? '' : ' selected') + '>Ninguno</option>' + h.models.map(m => '<option value="' + esc(m.id) + '"' + (h.like === m.id ? ' selected' : '') + '>' + esc(m.title) + '</option>').join('') + '</select></label>' + (h.like ? '<small>El prompt lleva ese guion como modelo.</small>' : '') : '') +
      (h.known ? '<label>Que vean<select id="sm-seen"><option value="no"' + (h.seen ? '' : ' selected') + '>Ninguno</option>' + pick.map(o => '<option value="' + o.id + '"' + (h.seen?.id === o.id ? ' selected' : '') + '>' + esc(o.title) + (o.year ? ' · ' + o.year : '') + '</option>').join('') + '</select></label>' + (h.seen ? '<small>Porque ' + esc(h.seen.why) + '.</small>' : '') : '<small>' + (h.connected ? h.error ? 'No pude leer tu canal: ' + esc(h.error) : 'Leyendo los videos de tu canal…' : 'Conecta YouTube en «Mis videos» y aquí sale cuál recomendar.') + '</small>') +
      '<label>Lo que viene<input id="sm-coming" maxlength="90" placeholder="Los 5 mejores laterales del mundo" value="' + esc(h.next) + '"></label></div>';
  }
  const hooksHtml = () => (X.v.some ? '' : tipHtml()) + (X.v.some ? '' : afterHtml());
  const paintHooks = () => { const box = q('#sm-hooks'); if (box && !box.contains(document.activeElement?.closest?.('input,select') || null)) box.innerHTML = hooksHtml(); };
  let hooking = 0;
  /** Se pide al abrir el guion y después de cada cambio; los datos se buscan aparte, sin hacer esperar. */
  async function readHooks(check = true) {
    const id = X.v?.id, n = ++hooking; if (!id || X.v.some) return; const mine = () => X.v?.id === id && n === hooking; let h = await call('hooks', { id }).catch(() => null); if (!h || !mine()) return; X.hooks = h; paintHooks();
    if (check && X.v.measure.words >= 60 && h.checked === null) { h = await call('facts.check', { id }).catch(() => null); if (h && mine()) { X.hooks = h; paintHooks(); } }
  }
  function scriptHtml() {
    const v = X.v, lock = v.some && !X.edit;
    return '<section class="sm-script"><div class="sm-paper"><input id="sm-name" aria-label="Título" maxlength="120" value="' + esc(v.title) + '"><textarea id="sm-text" placeholder="Pega aquí tu guion. Si trae secciones, puestos o datos, se graba por partes; si no, la app lo divide sola." ' + (lock ? 'readonly' : '') + '>' + esc(v.text) + '</textarea>' +
      '<div class="sm-measure ' + v.measure.state + '" id="sm-measure"><span style="width:' + Math.min(100, Math.round(100 * v.measure.words / v.measure.goal.max)) + '%"></span><small>' + MEASURE(v.measure) + '</small></div></div>' +
      '<div class="sm-side"><div class="sm-format" id="sm-format">' + formatBox(v) + '</div>' + (X.edit ? '' : '<div id="sm-hooks" class="sm-hooks" aria-live="polite">' + hooksHtml() + '</div>') + (X.edit ? '<p>Cambia lo que quieras. Las partes que no toques conservan su grabación.</p>' + btn('edit-save', 'Guardar cambios', 'big') + btn('edit-cancel', 'Cancelar', 'secondary') :
        lock ? '<p>Ya empezaste a grabar este guion.</p>' + btn('edit', 'Cambiar el guion', 'secondary') :
        btn('prompt', '1 · Copiar prompt para la IA', v.text ? 'secondary' : 'big') + '<small id="sm-prompt-text">' + esc(promptText(v)) + '</small>' + btn('paste', '2 · Pegar el guion', 'big' + (v.text ? ' secondary' : ''))) +
      (X.edit ? '' : '<hr>' + btn('to-record', v.take ? 'Ir a grabar →' : 'Continuar a grabar →', 'big', v.measure.words < 20 ? 'disabled' : '')) + '<div class="sm-parts-mini" id="sm-parts">' + partsList(v) + '</div><small id="sm-saved">' + esc(X.saved) + '</small></div></section>';
  }

  // ── 2 · Grabar (mismos controles que usa la grabadora) ──
  // Lo que elijas (letra, velocidad, ancho) se recuerda en este equipo.
  const CUE = { size: [28, 84, 4], pace: [90, 220, 10], guide: [25, 60, 5] }, WIDE = { normal: 19, amplio: 27, enorme: 36 };
  const cue = () => { if (!X.cue) { let old = {}; try { old = JSON.parse(localStorage.getItem('sm-cue')) || {}; } catch {} const n = (k, d) => Math.min(CUE[k][1], Math.max(CUE[k][0], Number(old[k]) || d)); X.cue = { size: n('size', 46), pace: n('pace', 150), guide: n('guide', 40), wide: WIDE[old.wide] ? old.wide : 'amplio' }; } return X.cue; };
  const cueStyle = c => '--s:' + c.size + 'px;--w:' + WIDE[c.wide];
  function setCue(change) {
    const c = Object.assign(cue(), change); try { localStorage.setItem('sm-cue', JSON.stringify(c)); } catch {}
    q('#dl-cue')?.setAttribute('style', cueStyle(c)); window.DirectPrompter.tune({ size: c.size, pace: c.pace, guide: c.guide });
    const pace = q('#sm-pace'); if (pace) pace.textContent = c.pace; const size = q('#sm-size'); if (size) size.textContent = c.size; view()?.querySelectorAll('[data-wide]').forEach(b => { b.classList.toggle('active', b.dataset.wide === c.wide); b.setAttribute('aria-pressed', b.dataset.wide === c.wide); });
  }
  function recordHtml() {
    const c = cue(), P = window.DirectPrompter, st = P.state(), dl = (a, t, c = '', m = '') => '<button data-dl="' + a + '" class="' + c + '" ' + m + '>' + t + '</button>', v = X.v, now = v.parts.find(p => p.id === S.sectionId) || v.parts[0], left = v.parts.filter(p => !p.take).length, ids = new Set(v.parts.map(p => p.id)), pending = (S.pending || []).filter(t => t.sectionId === S.sectionId || !ids.has(t.sectionId));
    const step = (k, d, t, label) => btn('cue', t, 'secondary', 'data-k="' + k + '" data-d="' + d + '" aria-label="' + label + '"'), after = left - (now.take ? 0 : 1), next = [...v.parts.slice(now.number), ...v.parts.slice(0, now.number - 1)].find(p => !p.take);
    return '<nav class="sm-parts" aria-label="Partes del guion">' + v.parts.map(p => '<button data-sm="part" data-id="' + p.id + '" class="' + (p.id === now.id ? 'active ' : '') + (p.take ? 'done' : '') + '"' + (p.id === now.id ? ' aria-current="true"' : '') + ' title="' + esc(p.text.slice(0, 160)) + '"><i>' + (p.take ? '✓' : p.number) + '</i>' + esc(p.title) + '</button>').join('') + '</nav>' +
      '<section class="sm-record"><div class="sm-read" id="dl-cue" style="' + cueStyle(c) + '"><div class="dl-prompter-host" id="dl-prompter-host"></div><div class="sm-mute" id="dl-mute" role="alert" hidden><b>No se oye tu voz</b> Revisa que el micrófono esté conectado y encendido.</div></div>' +
      '<div class="sm-desk"><div class="dl-stage" id="dl-stage"><video id="dl-camera" autoplay muted playsinline></video><video id="dl-review" controls playsinline hidden></video>' +
      '<div class="dl-rec-badge" id="dl-rec-badge" hidden><b id="dl-rec-state">● REC</b> <span id="dl-clock">0:00</span></div><div class="dl-stage-empty" id="dl-stage-empty">' + dl('camera-on', 'Activar cámara y micrófono', 'big') + '</div></div>' +
      '<div class="sm-rec"><div class="sm-now"><small>Parte ' + now.number + ' de ' + v.parts.length + ' · ' + clock(now.seconds) + '</small><b>' + esc(now.title) + '</b>' + (now.take ? '<span>✓ Ya está grabada (' + clock(now.take.duration) + '). Si grabas otra vez, la nueva la reemplaza.</span>' : '') + '</div>' + (left ? '' : btn('to-cut', 'Todo grabado · Continuar a cortar →', 'big gold')) +
      '<div class="dl-row wrap" id="dl-live">' + dl('rec-start', '● Grabar', 'dl-rec big', 'disabled') + dl('rec-text', 'Pausar texto', 'secondary', 'disabled') + dl('rec-pause', 'Pausar grabación', 'secondary', 'disabled') + dl('rec-stop', '■ Terminé', 'danger', 'disabled') + '</div><div class="sm-mic"><span>Micrófono</span><meter id="dl-meter" min="0" max="60" low="14" high="56" optimum="40"></meter><small id="dl-meter-text"></small></div>' +
      '<div class="sm-tune"><span>Letra ' + step('size', -1, 'A−', 'Letra más pequeña') + '<b id="sm-size">' + c.size + '</b>' + step('size', 1, 'A+', 'Letra más grande') + '</span><span>Velocidad ' + step('pace', -1, '−', 'Más lento') + '<b id="sm-pace">' + c.pace + '</b>' + step('pace', 1, '+', 'Más rápido') + '</span>' +
      '<span>Ancho ' + [['normal', 'Normal'], ['amplio', 'Amplio'], ['enorme', 'Muy amplio']].map(([k, t]) => btn('cue-wide', t, 'secondary' + (c.wide === k ? ' active' : ''), 'data-wide="' + k + '" aria-pressed="' + (c.wide === k) + '"')).join('') + '</span></div>' +
      '<div class="dl-row wrap dl-pretest" id="dl-pretest" role="status" hidden></div>' +
      '<div class="sm-review" id="dl-reviewbar" hidden><strong id="dl-review-info"></strong><div class="dl-row wrap">' + dl('rec-keep', left - (now.take ? 0 : 1) > 0 ? '✓ Usar y seguir' : '✓ Usar y pasar a cortar', 'big') + dl('rec-mark', '✂ Bueno hasta aquí', 'secondary', 'title="Pausa en el último momento bueno y graba solo lo que sigue"') + dl('rec-retry', 'Repetir esta parte', 'secondary') + '</div></div>' +
      '<div class="dl-splice" id="dl-splicebar" hidden><span id="dl-splice-info"></span><div class="dl-row wrap">' + dl('rec-splice-start', '● Grabar desde aquí', 'dl-rec') + dl('rec-splice-cancel', 'Cancelar', 'secondary') + '</div></div>' +
      '<p class="dl-note" id="dl-review-quality" role="status" hidden></p><small id="dl-write"></small> <small id="dl-quality" role="status"></small>' +
      (pending.length ? '<div class="dl-recover"><h3>Tomas que quedaron a medias</h3>' + pending.map(t => '<div class="dl-recover-item"><small>' + new Date(t.at).toLocaleString('es-EC') + (ids.has(t.sectionId) ? '' : ' · de una versión anterior del guion') + '</small><video controls preload="none" src="records://direct/take/' + encodeURIComponent(X.v.id) + '/' + encodeURIComponent(t.id) + '"></video><div class="dl-row">' + (ids.has(t.sectionId) ? btn('take-use', 'Usar esta', '', 'data-id="' + esc(t.id) + '"') : '') + btn('take-drop', 'Descartar', 'secondary', 'data-id="' + esc(t.id) + '"') + '</div></div>').join('') + '</div>' : '') +
      '<details class="sm-options"><summary>Más ajustes: cámara, micrófono y texto</summary><label class="dl-field">Altura de lectura<input type="range" id="sm-guide" min="25" max="60" step="5" value="' + c.guide + '"></label>' +
      '<div class="dl-seg">' + dl('prompter-mode', 'Avanza solo', st.mode === 'auto' ? 'active' : '', 'data-mode="auto"') + dl('prompter-mode', 'Sigue mi voz', st.mode === 'voice' ? 'active' : '', 'data-mode="voice"') + '</div><div class="dl-row wrap">' + dl('prompter-toggle', '▶ Probar texto', 'secondary') + dl('prompter-reset', 'Volver al inicio', 'secondary') + '</div>' +
      '<label class="dl-field">Cámara<select id="dl-cam"></select></label><label class="dl-field">Micrófono<select id="dl-mic"></select></label></details></div>' +
      '<div class="sm-next"><small>' + (next && next.id !== now.id ? 'Sigue' : 'Es la última parte') + '</small>' + (next && next.id !== now.id ? '<b>' + esc(next.title) + '</b><span>' + (after === 1 ? 'Falta 1 parte más' : 'Faltan ' + after + ' partes más') + '</span>' : '') + '<p><b>¿Te equivocaste?</b> Respira y repite la frase, o pulsa «Terminé» y repite solo esta parte.</p></div></div></section>';
  }

  // ── 3 · Cortar ──
  const failHtml = phase => '<section class="sm-error"><h2>' + (phase === 'cortar' ? 'Los cortes no se terminaron' : 'El video no se terminó') + '</h2><p>' + esc(X.v.error) + '</p><div class="dl-row">' + btn('retry', 'Continuar', 'big') + '</div></section>';
  function cutHtml() {
    const v = X.v; if (v.job?.phase === 'cortar' || v.queuedPhase === 'cortar' || v.stage === 'cortando') return jobHtml();
    if (v.stage === 'error' && v.failed === 'cortar') return failHtml('cortar');
    if (!v.ready) return '<section class="sm-error"><h2>Falta cortar lo que grabaste</h2>' + btn('to-cut', 'Cortar ahora', 'big') + '</section>';
    C.part = v.parts.some(p => p.id === C.part) ? C.part : v.parts[0].id;
    return '<section class="sm-cut"><div class="sm-cut-side"><video id="sm-cut-video" preload="auto" playsinline></video>' +
      '<div class="sm-cut-main">' + btn('cut-play', '▶ Play', 'big') + btn('cut-do', 'Cortar', 'big secondary') + btn('cut-undo', '↶ Deshacer', 'big secondary') + '</div>' +
      '<p class="sm-cut-say" id="sm-cut-say" role="status"></p>' + btn('cuts-done', 'Continuar a las imágenes →', 'big gold') + '</div>' +
      '<div class="sm-cut-list">' + v.parts.map(cutPart).join('') + '</div></section>';
  }
  const partOf = id => X.v?.parts.find(p => p.id === id), partBox = id => q('.sm-part[data-part="' + id + '"]');
  const cutPart = p => '<article class="sm-part' + (p.id === C.part ? ' active' : '') + '" data-part="' + p.id + '"><header><b>' + p.number + ' · ' + esc(p.title) + '</b><span class="sm-tools">' + btn('cut-find', 'Buscar de nuevo', '', 'title="Borra los cortes de esta pista y la analiza desde cero"') + btn('cut-less', 'Cortar menos', '') + btn('cut-more', 'Cortar más', '') + btn('part-again', 'Volver a grabar', '', 'data-id="' + p.id + '"') + '</span></header>' +
    '<div class="sm-wave" data-id="' + p.id + '" role="group" aria-label="Onda de ' + esc(p.title) + '"><canvas></canvas><div class="sm-marks">' + marksHtml(p) + '</div><i class="sm-head"></i></div></article>';
  /** Rojo: no sale en el video. Amarillo: quizá sobra, decides tú. Azul: lo que acabas de seleccionar. */
  function marksHtml(p) {
    const at = t => (100 * t / p.take.duration).toFixed(3) + '%', box = (a, b, cls, id = '', ends = false) => '<div class="' + cls + '"' + (id ? ' data-cut="' + id + '"' : '') + ' style="left:' + at(a) + ';width:' + at(b - a) + '">' + (ends ? '<i data-end="start"></i><i data-end="end"></i>' : '') + '</div>', mine = p.id === C.part;
    return p.cuts.filter(c => c.enabled || c.suggested).map(c => box(c.start, c.end, (c.enabled ? 'cut' : 'maybe') + (mine && C.pick === c.id ? ' on' : ''), c.id, mine && C.pick === c.id)).join('') + (mine && C.sel ? box(Math.min(C.sel.a, C.sel.b), Math.max(C.sel.a, C.sel.b), 'sel', '', true) : '');
  }
  /** Dibuja la voz de cada parte. */
  async function drawWaves() {
    for (const box of view()?.querySelectorAll('.sm-wave') || []) {
      const p = X.v.parts.find(x => x.id === box.dataset.id), key = p.take.id;
      try { X.peaks[key] ||= (await D.call('take.waveform', { id: X.v.id, sectionId: p.id })).peaks; } catch { continue; }
      if (!box.isConnected) return; const c = box.querySelector('canvas'), w = c.width = Math.max(200, Math.round(box.clientWidth * devicePixelRatio)), h = c.height = Math.round(box.clientHeight * devicePixelRatio), g = c.getContext('2d'), peaks = X.peaks[key], bar = Math.max(2, Math.round(3 * devicePixelRatio)); g.fillStyle = '#5fb984';
      for (let x = 0; x < w; x += bar) { const a = Math.floor(x / w * peaks.length), b = Math.max(a + 1, Math.floor((x + bar) / w * peaks.length)); let m = 0; for (let i = a; i < b; i++) m = Math.max(m, peaks[i] || 0); const y = Math.max(2, m * h * 0.92); g.fillRect(x, (h - y) / 2, bar - 1, y); }
    }
  }
  // Estado de Cortar: pista elegida, tramo seleccionado (sel) o corte tocado (pick), y lo que se puede deshacer.
  const C = { part: null, sel: null, pick: null, undo: [], heads: {}, busy: false };
  const picked = () => partOf(C.part)?.cuts.find(c => c.id === C.pick) || null, span = () => { const c = picked(); return c ? { a: c.start, b: c.end } : C.sel ? { a: Math.min(C.sel.a, C.sel.b), b: Math.max(C.sel.a, C.sel.b) } : null; };
  function paintPart(id) { const p = partOf(id), box = partBox(id); if (!p || !box) return; box.classList.toggle('active', id === C.part); box.querySelector('.sm-marks').innerHTML = marksHtml(p); const head = box.querySelector('.sm-head'); head.style.left = 100 * (C.heads[id] || 0) / p.take.duration + '%'; }
  function paintSide() {
    const c = picked(), go = q('[data-sm="cut-do"]'), un = q('[data-sm="cut-undo"]'), pl = q('[data-sm="cut-play"]'), text = q('#sm-cut-say'); if (!go) return;
    go.textContent = c?.enabled ? 'Quitar corte' : 'Cortar'; go.disabled = !c && !C.sel; un.disabled = !C.undo.length; pl.textContent = play ? '⏸ Pausa' : '▶ Play';
    const left = clock(X.v.parts.reduce((n, p) => n + keptOf(p), 0)), say = C.busy ? 'Buscando…' : c?.enabled ? 'Suprimir quita este corte: el tramo vuelve al video.' : c ? 'Quizá lo dijiste dos veces. Suprimir lo corta.' : C.sel ? 'Suprimir corta este tramo.' : 'Quedan ' + left + '. Arrastra sobre la onda para cortar.'; if (text.textContent !== say) text.textContent = say;
    const p = partOf(C.part), box = partBox(C.part); if (box) for (const [k, off] of [['find', C.busy], ['less', C.busy || p.level <= 0], ['more', C.busy || p.level >= X.v.levels - 1]]) box.querySelector('[data-sm="cut-' + k + '"]').disabled = off;
  }
  const keptOf = p => window.DirectLayout.keptDuration(p.cuts, p.take.duration);
  const paintCut = () => { paintPart(C.part); paintSide(); };
  /** Elegir una pista: se resalta y el video muestra esa parte. */
  function choose(id, { keep = false } = {}) {
    const old = C.part; if (!keep) { C.sel = null; C.pick = null; } C.part = id; if (old !== id) paintPart(old); paintCut();
    if (old !== id) partBox(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function show(t) { const p = partOf(C.part), video = q('#sm-cut-video'); if (!p || !video) return; C.heads[p.id] = t; const src = fileUrl(p.take.file); if (video.getAttribute('src') !== src) video.src = src; if (video.readyState >= 1) video.currentTime = t; else video.addEventListener('loadedmetadata', () => { if (!play && video.getAttribute('src') === src) video.currentTime = C.heads[p.id] || 0; }, { once: true }); paintPart(p.id); }
  /** Reproduce saltándose lo rojo; al terminar una pista sigue sola con la siguiente. Con un tramo elegido, suena solo ese tramo. */
  let play = null, frame = 0;
  function stopPlay() { cancelAnimationFrame(frame); if (!play) return; play = null; q('#sm-cut-video')?.pause(); paintSide(); }
  const cutAt = (p, t) => p.cuts.find(c => c.enabled && t >= c.start - 0.02 && t < c.end - 0.02);
  function playFrom(from, only = null) {
    stopPlay(); const video = q('#sm-cut-video'), id = C.part, p = partOf(id); if (!video || !p) return;
    const src = fileUrl(p.take.file), mine = play = { id, only }, skip = t => { let c; while (!only && (c = cutAt(partOf(id), t))) t = c.end; return t; };
    const end = () => { const next = !only && X.v.parts[X.v.parts.findIndex(x => x.id === id) + 1]; C.heads[id] = only ? only.a : 0; stopPlay(); paintPart(id); if (next) { choose(next.id); playFrom(0); } };
    const begin = () => { if (play !== mine) return; const t = skip(from); if (t >= p.take.duration - 0.08) return end(); video.currentTime = t; video.play().catch(() => {}); tick(); };
    if (video.getAttribute('src') !== src) { video.src = src; video.addEventListener('loadedmetadata', begin, { once: true }); } else if (video.readyState >= 1) begin(); else video.addEventListener('loadedmetadata', begin, { once: true });
    paintSide();
    function tick() {
      if (play !== mine || !video.isConnected) return; const now = partOf(id); if (!now) return stopPlay();
      if (!video.seeking) {
        const t = video.currentTime, go = skip(t); C.heads[id] = t; const head = partBox(id)?.querySelector('.sm-head'); if (head) head.style.left = 100 * t / now.take.duration + '%';
        if (video.ended || (only ? t >= only.b : go >= now.take.duration - 0.08)) return end(); if (go > t) video.currentTime = go;
      }
      frame = requestAnimationFrame(tick);
    }
  }
  function togglePlay() { if (play) return stopPlay(); const s = span(); if (s) return playFrom(s.a, s); playFrom(C.heads[C.part] || 0); }
  // Los cambios se ven al instante y se guardan por detrás, en orden.
  let saving = Promise.resolve(), waiting = 0;
  function setCuts(id, cuts, { undo = true, level } = {}) {
    const p = partOf(id); if (undo) { C.undo.push({ id, cuts: p.cuts, level: p.level }); if (C.undo.length > 100) C.undo.shift(); }
    p.cuts = [...cuts].sort((a, b) => a.start - b.start); if (level !== undefined) p.level = level; X.v.dirty = X.v.dirty || Boolean(X.v.video); const video = X.v.id, list = p.cuts; waiting++;
    saving = saving.then(() => call('cuts.save', { id: video, sectionId: id, cuts: list, level: p.level })).then(v => { waiting--; freshView(v); }, e => { waiting--; toast(e.message, true); });
    paintPart(id); paintSide();
  }
  /** Datos nuevos de la app sin pisar lo que acabas de cambiar aquí. */
  function freshView(v) { if (!v || X.v?.id !== v.id) return; const mine = new Map(X.v.parts.map(p => [p.id, p])); X.v = waiting ? { ...v, parts: v.parts.map(p => mine.has(p.id) && mine.get(p.id).take?.id === p.take?.id ? { ...p, cuts: mine.get(p.id).cuts, level: mine.get(p.id).level } : p) } : v; }
  /** Un tramo rojo nuevo o movido: si toca a otros, queda uno solo. Lo amarillo que quede debajo ya no hace falta. */
  function mergeCut(cuts, x) {
    let { start, end } = x; const rest = []; let list = cuts.filter(c => c.id !== x.id), grew = true;
    while (grew) { grew = false; for (const c of list) if (c.enabled && c.end > start - 0.03 && c.start < end + 0.03 && (c.start < start || c.end > end)) { start = Math.min(start, c.start); end = Math.max(end, c.end); grew = true; } }
    for (const c of list) if (!(c.end > start - 0.03 && c.start < end + 0.03 && (c.enabled || c.start >= start - 0.1 && c.end <= end + 0.1))) rest.push(c);
    return [...rest, { id: x.id || crypto.randomUUID(), start, end, enabled: true, auto: false, reason: 'Corte tuyo' }];
  }
  /** Suprimir: corta lo seleccionado o lo amarillo; sobre un rojo, quita ese corte. */
  function act() {
    const p = partOf(C.part), c = picked(), s = span(); if (!p || !s || C.busy) return;
    const cuts = c?.enabled ? p.cuts.filter(x => x.id !== c.id) : s.b - s.a < 0.1 ? null : mergeCut(p.cuts, { id: c?.id, start: s.a, end: s.b }), was = play; if (!cuts) return;
    C.sel = null; C.pick = null; if (!was || was.only) { stopPlay(); C.heads[p.id] = c?.enabled ? Math.max(0, s.a - 1) : Math.max(0, s.a - 1.5); show(C.heads[p.id]); } setCuts(p.id, cuts);
  }
  function undoCut() { const u = C.undo.pop(); if (!u || !partOf(u.id)) return paintSide(); C.sel = null; C.pick = null; if (C.part !== u.id) { stopPlay(); choose(u.id); show(C.heads[u.id] || 0); } setCuts(u.id, u.cuts, { undo: false, level: u.level }); }
  /** «Buscar de nuevo» y «Cortar menos / más», solo en la pista elegida. */
  async function findCuts(id, { fresh = false, by = 0 } = {}) {
    if (C.busy) return; if (C.part !== id) { stopPlay(); choose(id); show(C.heads[id] || 0); } const p = partOf(id), before = { id, cuts: p.cuts, level: p.level }; stopPlay(); C.busy = true; C.sel = null; C.pick = null; partBox(id)?.classList.add('busy'); paintCut();
    try {
      await saving; const r = await call('cuts.find', { id: X.v.id, sectionId: id, level: p.level + by, fresh }); C.undo.push(before); freshView(r.view);
      const n = r.silences, m = r.doubts; toast((n ? n + (n === 1 ? ' silencio cortado' : ' silencios cortados') : 'No hay silencios que cortar') + (fresh && m ? ' · ' + m + (m === 1 ? ' duda' : ' dudas') + ' en amarillo' : fresh && !r.heard ? ' · para buscar frases repetidas hace falta Whisper' : ''));
    } finally { C.busy = false; partBox(id)?.classList.remove('busy'); paintCut(); }
  }

  // ── 4 · Imágenes ──
  function imagesHtml() {
    const v = X.v, i = v.images, busy = v.job || v.queued, open = i.total - i.ready;
    return '<section class="sm-images"><header><div><h2>' + (i.searching ? 'Buscando las imágenes…' : i.ready + ' imágenes listas') + '</h2><div class="dl-progress"><span id="sm-images-bar" style="width:' + (i.total ? Math.round(100 * i.ready / i.total) : 0) + '%"></span></div><small id="sm-images">' + esc(i.searching ? imagesText(v) : open > 0 ? 'En ' + open + (open === 1 ? ' momento' : ' momentos') + ' sales tú en cámara.' : 'Toca una para cambiarla.') + '</small></div>' +
      (busy ? '<p>El video se está armando.</p>' : v.video && !v.dirty ? btn('step', 'Ir a publicar →', 'big', 'data-step="publicar"') : btn('make', v.video ? 'Actualizar video →' : 'Armar el video →', 'big gold')) + '</header>' + (i.searching ? '' : designHtml(busy)) + '</section>' + strip();
  }

  // ── 5 · Publicar ──
  const PHASES = { cortar: { title: 'Cortando lo que sobra', steps: ['Quitar los silencios'] }, armar: { title: 'Armando tu video', steps: ['Completar las imágenes', 'Componer la música', 'Unir todo'] } };
  function jobHtml() {
    const v = X.v, j = v.job || { step: 0, percent: 0, message: 'En fila' }, P = PHASES[j.phase || v.queuedPhase || (X.step === 'cortar' ? 'cortar' : 'armar')];
    return '<section class="sm-job" id="sm-job"><div class="sm-ring" style="--p:' + Math.round(j.percent) + '"><b>' + Math.round(j.percent) + '%</b></div><div><h2>' + P.title + '</h2><ol>' + P.steps.map((t, i) => '<li class="' + (i + 1 < j.step ? 'done' : i + 1 === j.step ? 'now' : '') + '">' + t + '</li>').join('') + '</ol><p>' + esc(j.message) + '. Puedes dejarlo trabajando.</p>' + btn('stop', 'Detener', 'secondary') + '</div></section>';
  }
  /** Nombre de un campo con su botón de copiar. */
  const field = (name, id, note = '', more = '') => '<div class="sm-field"><b>' + name + '</b>' + note + '<span></span>' + more + btn('copy-field', 'Copiar', 'secondary', 'data-from="' + id + '" aria-label="Copiar ' + name.toLowerCase() + '"') + '</div>';
  const chapterText = t => (/⏱ CAPÍTULOS\n((?:\d[\d:]* .*(?:\n|$))+)/.exec(t) || [])[1]?.trim() || '';
  function publishHtml() {
    const v = X.v; if (v.job || v.queued) return jobHtml();
    if (v.stage === 'error') return failHtml('armar');
    if (!v.video) return '<section class="sm-error"><h2>Todavía no hay video</h2>' + btn('make', 'Armar el video', 'big') + '</section>';
    const tabs = '<div class="dl-seg sm-shapes">' + [['youtube', 'YouTube · acostado'], ['vertical', 'TikTok · vertical']].map(([k, t]) => btn('shape', t, X.shape === k ? 'active' : '', 'data-shape="' + k + '"')).join('') + '</div>', dirty = v.dirty ? '<div class="sm-dirty"><span>Tienes cambios sin aplicar.</span>' + btn('make', 'Actualizar los dos') + '</div>' : '';
    if (X.shape === 'vertical') return tabs + tallHtml(dirty);
    const c = v.card, p = v.published, sent = p?.current, m = v.music;
    const send = sent ? '<div class="sm-done"><b>✓ ' + (p.publishAt && Date.parse(p.publishAt) > Date.now() ? 'Programado: sale ' + dayText(p.publishAt) : p.privacy === 'public' || p.publishAt ? 'Publicado en YouTube' : 'Subido a YouTube como «' + esc(p.privacy) + '»') + '</b>' + (p.warnings || []).map(w => '<small>' + esc(w) + '</small>').join('') + '<div class="dl-row wrap">' + btn('yt', 'Ver en YouTube', '', 'data-url="' + esc(p.url) + '"') + btn('yt', 'Abrir en YouTube Studio', 'secondary', 'data-url="' + esc(p.studio) + '"') + '</div></div><div id="sm-studio">' + studioHtml() + '</div>'
      : !X.youtube.connected ? '<div class="sm-send"><b>Falta conectar tu canal</b>' + connectHtml() + '</div>'
      : '<div class="sm-send"><div class="dl-seg">' + btn('when', 'A su hora', X.when !== 'ahora' ? 'active' : '', 'data-when="programar"') + btn('when', 'Ahora mismo', X.when === 'ahora' ? 'active' : '', 'data-when="ahora"') + '</div>' +
        (X.when === 'ahora' ? '<small>Se verá en público en cuanto YouTube termine de procesarlo.</small>' : '<label class="dl-field inline">Sale ' + esc(dayText(X.custom || X.slot)) + '<input type="datetime-local" id="sm-when" value="' + local(X.custom || X.slot) + '"></label>') +
        (X.upload ? '<div class="dl-progress"><span style="width:' + X.upload.percent + '%"></span></div><small>' + esc(X.upload.message) + '</small>' : btn('publish', X.when === 'ahora' ? 'Publicar en YouTube ahora' : 'Programar en YouTube', 'big gold', v.dirty ? 'disabled title="Actualiza el video primero"' : '')) + '</div>';
    return tabs + '<section class="sm-final"><div class="sm-left"><video id="sm-video" controls preload="metadata" src="' + fileUrl(v.video.file) + '"></video><div class="sm-facts"><span>' + clock(v.video.duration) + '</span><span>' + v.images.ready + ' imágenes</span>' + (v.cut > 1 ? '<span>quité ' + clock(v.cut) + ' de silencios y cortes</span>' : '') + (v.subtitles ? '<span>con subtítulos</span>' : '') + (v.video.intro ? '<span>con intro</span>' : '') + (v.video.ending ? '<span>con ending</span>' : '') + (v.video.intro && v.video.ending ? '' : '<span class="sm-miss">' + (v.video.intro ? 'Falta tu ending' : v.video.ending ? 'Falta tu intro' : 'Faltan tu intro y tu ending') + ': se agregan en «Mis videos»</span>') + '</div>' +
      dirty +
      '<div class="sm-music"><b>Música</b><div class="dl-seg">' + [['baja', 'Baja'], ['normal', 'Normal'], ['alta', 'Alta']].map(([k, t]) => btn('music', t, m.enabled && m.level === k ? 'active' : '', 'data-level="' + k + '"')).join('') + btn('music-off', 'Sin música', m.enabled ? '' : 'active') + '</div>' + btn('remix', 'Otra música', 'secondary', m.enabled ? '' : 'disabled') + (m.enabled ? '<div class="sm-moods" aria-label="Momentos de la música">' + m.plan.map(x => '<i class="' + esc(x.intent) + '" style="flex:' + Math.max(0.5, x.to - x.from) + '" title="' + esc(x.label) + ' · ' + clock(x.from) + '">' + (x.to - x.from > 14 ? esc(x.label) : '') + '</i>').join('') + '</div>' : '') + '</div></div>' +
      '<div class="sm-publish"><div class="sm-ready"><b>Listo para YouTube</b><small>Si publicas desde aquí, todo esto se sube solo.</small>' + btn('copy-all', 'Copiar todo', 'secondary') + '</div>' + field('Título', 'sm-yt-title', '<small>' + c.title.length + ' de 100' + (c.title.length > 70 ? ' · en el celular se corta' : '') + '</small>') + '<input id="sm-yt-title" maxlength="100" value="' + esc(c.title) + '" aria-label="Título">' + (c.titles.length > 1 ? '<div class="sm-titles">' + c.titles.filter(t => t !== c.title).slice(0, 3).map(t => btn('title', esc(t), 'link', 'data-title="' + esc(t) + '"')).join('') + '</div>' : '') +
      '<div class="sm-thumbs">' + c.thumbs.map((t, i) => '<button data-sm="thumb" data-thumb="' + esc(t) + '" class="' + (t === c.thumb ? 'active' : '') + '" aria-label="Elegir esta miniatura" aria-pressed="' + (t === c.thumb) + '"><img src="' + thumbUrl(t) + '" alt=""><small>' + esc('ABC'[i] || '') + ' · ' + esc(c.ideas[t] || 'Mía') + '</small></button>').join('') + '</div>' +
      '<div class="sm-mobile"><small>Así se ven en el celular</small><div>' + c.thumbs.slice(0, 2).map(t => '<figure><img src="' + thumbUrl(t) + '" alt=""><figcaption>' + esc(c.title) + '</figcaption></figure>').join('') + '</div></div><div class="dl-row wrap"><input id="sm-thumb-text" maxlength="40" aria-label="Texto de la miniatura A" placeholder="Texto A" value="' + esc(c.thumbText) + '"><input id="sm-thumb-text-b" maxlength="40" aria-label="Texto de la miniatura B" placeholder="Texto B" value="' + esc(c.thumbTextB) + '">' + btn('thumbs', 'Rehacer', 'secondary') + btn('thumb-own', 'Subir la mía', 'secondary') + '</div>' +
      field('Descripción', 'sm-desc', '<small>' + (c.chapters ? 'con ' + c.chapters + ' capítulos' : 'sin capítulos: el video es muy corto') + '</small>', c.chapters ? btn('copy-chapters', 'Solo capítulos', 'link') : '') + '<textarea id="sm-desc" rows="11" aria-label="Descripción">' + esc(c.description) + '</textarea>' +
      field('Etiquetas', 'sm-tags') + '<input id="sm-tags" aria-label="Etiquetas" value="' + esc(c.tags.join(', ')) + '">' + field('Primer comentario', 'sm-comment') + '<textarea id="sm-comment" rows="3" maxlength="900" aria-label="Primer comentario">' + esc(c.comment) + '</textarea><div class="sm-lists" id="sm-lists">' + listsHtml() + '</div>' + send +
      '<div class="dl-row wrap">' + btn('step', 'Cambiar imágenes y diseño', 'link', 'data-step="imagenes"') + btn('step', 'Cambiar cortes', 'link', 'data-step="cortar"') + btn('step', 'Repetir una parte', 'link', 'data-step="grabar"') + btn('folder', 'Ver el archivo', 'link') + '</div></div></section>';
  }
  /** Lo que YouTube solo deja hacer a mano, ya resuelto: se copia y se pega. */
  function studioHtml() {
    const s = X.studio; if (!s) return ''; const copy = (t, url) => btn('copy', t, 'secondary', 'data-text="' + esc(url) + '"'), later = r => r.out ? '' : ' <em>(cuando ya sea público)</em>', rows = [];
    if (s.cards.length) rows.push('<li><b>Tarjetas</b>' + s.cards.map(c => '<span><i>' + clock(c.at) + '</i>' + esc(c.title) + later(c) + copy('Copiar', c.url) + '</span>').join('') + '</li>');
    if (s.end) rows.push('<li><b>Pantalla final</b><span>' + (s.end.at !== null ? '<i>' + clock(s.end.at) + '</i>' : '') + 'Video: ' + esc(s.end.title) + later(s.end) + copy('Copiar', s.end.url) + '</span><small>Colócalo sobre el recuadro y añade «Suscribirse» sobre el círculo.</small></li>');
    if (s.comment) rows.push('<li><b>Primer comentario</b><small>Tócalo y elige «Fijar».</small></li>');
    if (s.thumbs > 1) rows.push('<li><b>Prueba A/B</b><span>Miniatura → Experimentos → sube las dos' + btn('thumbs-export', 'Ver las dos', 'secondary') + '</span></li>');
    if (s.series) rows.push('<li><b>Serie</b><span>En la lista, activa «serie oficial» (una sola vez)' + btn('series-done', 'Ya está', 'link') + '</span></li>');
    if (s.shorts.length) rows.push('<li><b>Tus Shorts sobre lo mismo</b>' + s.shorts.map(x => '<span>' + esc(x.title) + btn('yt', 'Abrir', 'secondary', 'data-url="' + esc(x.studio) + '"') + '</span>').join('') + '<span>En «Video relacionado» elige este video' + copy('Copiar enlace', s.mine) + '</span></li>');
    return rows.length ? '<section class="sm-studio"><b>Un minuto más en YouTube Studio</b><small>YouTube no deja que una app haga esto. Aquí está listo para copiar.</small><ol>' + rows.join('') + '</ol></section>' : '';
  }
  /** Listas de YouTube sugeridas: las marcadas se llenan solas al publicar. */
  function listsHtml() {
    const l = X.lists, sent = X.v.published?.current, more = l?.all?.length ? '<select id="sm-list-more" aria-label="Agregar otra lista"><option value="">＋ Otra de mis listas…</option>' + l.all.map(x => '<option value="' + esc(x.id || '') + '">' + esc(x.title) + '</option>').join('') + '</select>' : '';
    if (!l) return '<b>Listas de reproducción</b><small>Buscando las que le van…</small>';
    const row = (kind, i, title, note, on, done) => '<label class="' + (done ? 'done' : '') + '"><input type="checkbox" data-list="' + kind + '" data-i="' + i + '"' + (on || done ? ' checked' : '') + (done ? ' disabled' : '') + '><span>' + esc(title) + '<small>' + esc(note) + '</small></span></label>';
    return '<b>Listas de reproducción</b>' + (l.lists.length || l.fresh.length ? '' : '<small>Ninguna de tus listas encaja con este video. Elige una o crea otra.</small>') + l.lists.map((x, i) => row('own', i, x.title, x.done ? 'guardado en esta lista' : x.why + (x.count === 0 ? ' · está vacía' : ''), x.on, x.done)).join('') + l.fresh.map((x, i) => row('new', i, 'Crear «' + x.title + '»', x.why, x.on, false)).join('') +
      '<div class="dl-row">' + more + btn('list-new', 'Crear lista', 'secondary') + '</div>' + (X.naming ? '<div class="dl-row"><input id="sm-list-name" maxlength="150" placeholder="Nombre de la lista nueva" aria-label="Nombre de la lista nueva">' + btn('list-name', 'Agregar') + '</div>' : '') +
      (sent && (l.lists.some(x => x.on && !x.done) || l.fresh.some(x => x.on)) ? btn('lists-add', 'Guardar el video en estas listas') : '') + (l.known || !X.youtube.connected ? '' : '<small>No pude leer tus listas de YouTube. Se intentará otra vez al publicar.</small>');
  }
  const paintLists = () => { const box = q('#sm-lists'); if (box) box.innerHTML = listsHtml(); };
  async function readLists(fresh = false) { const id = X.v.id, l = await call('lists', { id, fresh }).catch(() => ({ lists: [], fresh: [], all: [], known: false })); if (X.v?.id !== id) return; X.lists = l; paintLists(); }
  async function saveLists() { const l = X.lists; await call('lists.set', { id: X.v.id, lists: l.lists.filter(x => x.on || x.done).map(x => ({ id: x.id, title: x.title })), create: l.fresh.filter(x => x.on).map(x => x.title) }); paintLists(); }
  const tallBar = t => '<div class="sm-tall-wait" id="sm-tall"><b>Haciendo la versión vertical…</b><div class="dl-progress"><span style="width:' + Math.max(2, t.percent) + '%"></span></div><small>Mientras tanto ya puedes publicar en YouTube.</small></div>';
  /** El mismo video, en vertical. */
  function tallHtml(dirty) {
    const v = X.v, t = v.tall;
    return '<section class="sm-tall"><div class="sm-phone">' + (t.file ? '<video id="sm-video" controls preload="metadata" src="' + fileUrl(t.file) + '"></video>' : '<span>9:16</span>') + '</div><div class="sm-tall-side"><h2>Video para TikTok</h2><p>El mismo contenido, con los mismos tiempos y sin intro ni ending. Solo cambia dónde va cada cosa.</p>' +
      (t.working ? tallBar(t) : v.dirty ? dirty : t.current ? '<div class="dl-row wrap">' + btn('tall-folder', 'Ver el archivo', 'big') + btn('tall-title', 'Copiar título', 'secondary') + '</div><small>' + clock(t.duration) + ' · 1080 × 1920 · listo para subir</small>'
        : (t.error ? '<p class="sm-tall-error">No se terminó: ' + esc(t.error) + '</p>' : '') + btn('tall', 'Hacer la versión vertical', 'big')) + '</div></section>';
  }
  const local = iso => { const d = new Date(iso || Date.now()); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  /** Las imágenes en orden: se toca una para cambiarla. */
  const MOOD = { gancho: 'Gancho', tension: 'Tensión', historia: 'Historia', drama: 'Emoción', epica: 'Gloria', cierre: 'Cierre' };
  /** Dibujos mínimos de cada composición, para elegir de un vistazo. */
  const COMP = { transmision: '<rect class="y" x="36" y="7" width="22" height="22"/><path class="o" d="M33 12V4h8M61 24v8h-8M5 13h22M5 20h16"/>', pizarra: '<rect class="y" x="6" y="7" width="22" height="22"/><path class="o" stroke-dasharray="4 3" d="M36 27c4-14 10 4 20-14"/><path class="o" d="M38 9l6 6m0-6l-6 6"/>', estadio: '<rect class="y" x="36" y="9" width="22" height="20"/><path class="o" d="M36 5h8M50 5h8M5 13h22M5 20h16"/>', cromo: '<rect class="y" x="8" y="7" width="20" height="21"/><rect class="o" x="4" y="3" width="28" height="29" rx="3"/><path class="o" d="M40 13h18M40 20h12"/>', marcador: '<rect class="y" x="37" y="8" width="20" height="20"/><rect class="o" stroke-dasharray="1.5 3.5" x="33" y="4" width="28" height="28"/><path class="o" d="M6 13h18M6 20h18"/>', vestuario: '<rect class="y" x="6" y="9" width="22" height="20"/><path class="o" d="M6 5h22M38 8l4-3h8l4 3-3 5h-2v12h-6V13h-2z"/>', panel: '<rect class="f" x="3" y="7" width="33" height="22" rx="2"/><circle class="o" cx="49" cy="18" r="8"/>', duo: '<rect class="f" x="3" y="7" width="28" height="22" rx="2"/><rect class="f" x="33" y="7" width="28" height="22" rx="2"/>', foto: '<rect class="f" width="64" height="36"/>', pip: '<rect class="f" width="64" height="36"/><circle class="y" cx="9" cy="24" r="6"/>', izquierda: '<rect class="f" x="3" y="5" width="37" height="24" rx="2"/><rect class="y" x="43" y="8" width="18" height="18" rx="3"/>', derecha: '<rect class="f" x="24" y="5" width="37" height="24" rx="2"/><rect class="y" x="3" y="8" width="18" height="18" rx="3"/>' };
  function strip() {
    const v = X.v, busy = Boolean(v.job || v.queued), open = v.beats.find(b => b.id === X.beat), L = X.looks?.looks || {};
    return '<section class="sm-strip" id="sm-strip">' + (v.beats.some(b => b.doubt) ? '<small>Las marcadas con ? conviene mirarlas.</small>' : '') + (open ? beatHtml(open, busy) : '') + '<div class="sm-beats">' + v.beats.map(b => { const l = L[b.id]; return '<button data-sm="beat" data-id="' + b.id + '" class="' + [b.imageId ? '' : 'cam', b.doubt ? 'doubt' : '', b.id === X.beat ? 'active' : ''].join(' ').trim() + '" title="' + esc(b.text) + '" aria-label="' + esc((b.imageId ? 'Imagen' : 'Tú en cámara') + ': ' + b.text) + '">' + (b.file ? '<img src="' + fileUrl(b.file) + '" alt="" loading="lazy">' : '<span>' + (b.kind === 'image' && !b.state ? '…' : 'Tú') + '</span>') + (b.at !== null ? '<small>' + clock(b.at) + '</small>' : '') + (l?.anim ? '<em class="act">▶ ' + esc(X.looks.scenes.find(s => s.key === l.anim.kind)?.name || '') + '</em>' : l?.ov ? '<em>' + esc(X.looks.names[l.ov.kind]) + '</em>' : '') + '</button>'; }).join('') + '</div></section>';
  }
  /** Escena animada del momento: elegirla, corregir sus datos y su final, o quitarla. */
  function sceneHtml(l, off) {
    const all = X.looks.scenes || [], a = X.act || l.anim, S = a && all.find(s => s.key === a.kind), groups = [...new Set(all.map(s => s.group))];
    const ends = S?.ends ? [...(S.ends.pick ? a.items.map((n, i) => n ? [String(i + 1), S.ends.pick + ': ' + n] : null) : []), S.ends.yes && ['si', S.ends.yes], S.ends.no && ['no', S.ends.no], S.ends.none && ['nadie', S.ends.none], S.ends.doubt && ['duda', S.ends.doubt]].filter(Boolean) : [];
    return '<div class="sm-scene"><b>Escena animada</b><select id="sm-scene" aria-label="Escena animada" ' + off + '><option value="">' + (a ? 'Sin escena' : 'Ninguna · elige una…') + '</option>' + groups.map(g => '<optgroup label="' + esc(g) + '">' + all.filter(s => s.group === g).map(s => '<option value="' + s.key + '"' + (s.key === a?.kind ? ' selected' : '') + '>' + esc(s.name) + ' · ' + esc(s.use) + '</option>').join('') + '</optgroup>').join('') + '</select>' +
      (S ? '<div class="sm-fields" id="sm-scene-data">' + (S.who ? '<label>Jugador<input data-who maxlength="40" value="' + esc(a.who || '') + '" ' + off + '></label>' : '') + Array.from({ length: S.n[1] }, (_, i) => '<label>' + esc((S.ask[i] || S.ask.at(-1)) + (S.ask.length < S.n[1] && S.n[1] > 1 ? ' ' + (i + 1) : '')) + '<input data-item maxlength="46" value="' + esc(a.items[i] || '') + '" ' + (i < S.n[0] ? '' : 'placeholder="opcional" ') + off + '></label>').join('') + (ends.length ? '<label>Final<select id="sm-scene-end" ' + off + '>' + ends.map(([k, n]) => '<option value="' + k + '"' + (k === a.end ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' : '') + btn('scene-save', 'Aplicar', 'secondary', off) + '</div>' +
        (!X.act && a.crests?.length ? '<div class="dl-row wrap">' + a.crests.map(c => btn('crest', (c.has ? 'Quitar escudo: ' : 'Subir escudo: ') + esc(c.name), 'link', 'data-name="' + esc(c.name) + '" data-has="' + (c.has ? 1 : '') + '" ' + off)).join('') + '</div>' : '') : '') + '</div>';
  }
  const sceneData = () => { const box = q('#sm-scene-data'); return { kind: q('#sm-scene').value, who: box.querySelector('[data-who]')?.value.trim() || '', items: [...box.querySelectorAll('[data-item]')].map(i => i.value.trim()), end: q('#sm-scene-end')?.value || '' }; };
  function beatHtml(open, busy) {
    const l = X.looks?.looks[open.id], off = busy || X.busy ? 'disabled' : '', tall = X.orient === 'vertical', ov = l?.ov, F = ov ? X.looks.fields[ov.kind] : null;
    return '<div class="sm-beat ' + (tall ? 'tall' : '') + '" id="sm-beat"><div><div class="sm-shot" id="sm-shot">' + shotHtml() + '</div><div class="dl-row"><div class="dl-seg">' + btn('orient', 'YouTube', tall ? '' : 'active', 'data-orient="ancho"') + btn('orient', 'TikTok', tall ? 'active' : '', 'data-orient="vertical"') + '</div>' + btn('shot-play', '▶ En movimiento', 'secondary', off) + '</div></div>' +
      '<div class="sm-beat-side"><p>«' + esc(open.text) + '»</p>' + (l ? '<small>' + esc(MOOD[l.mood] || '') + (open.file ? ' · ' + esc((open.by || '') + (open.title ? ': ' + open.title : '')) : '') + '</small>' : '') +
      (l?.comps.length ? '<div class="sm-pick-row" role="group" aria-label="Composición">' + l.comps.map(c => '<button data-sm="comp" data-comp="' + c.key + '" class="' + (c.key === l.comp ? 'active' : '') + '" aria-pressed="' + (c.key === l.comp) + '" title="' + esc(c.name) + '" ' + off + '><svg viewBox="0 0 64 36" aria-hidden="true">' + COMP[c.key] + '</svg><span>' + esc(c.name) + '</span></button>').join('') + '</div>' : '') +
      (l && l.overlays !== undefined && l.comps.length ? '<div class="sm-ov"><b>Overlay</b><div class="dl-seg">' + btn('ov', 'Ninguno', ov ? '' : 'active', 'data-kind="" ' + off) + l.overlays.map(o => btn('ov', esc(o.name), ov?.kind === o.key ? 'active' : '', 'data-kind="' + o.key + '" ' + off)).join('') + (ov && !l.overlays.some(o => o.key === ov.kind) ? btn('ov', esc(X.looks.names[ov.kind]), 'active', 'data-kind="' + ov.kind + '" ' + off) : '') + '</div>' +
        '<select id="sm-ov-add" aria-label="Agregar otro overlay" ' + off + '><option value="">＋ Otro…</option>' + Object.entries(X.looks.names).filter(([k]) => ov?.kind !== k && !l.overlays.some(o => o.key === k)).map(([k, n]) => '<option value="' + k + '">' + esc(n) + '</option>').join('') + '</select></div>' + (X.draft ? fieldsHtml(X.draft, X.looks.fields[X.draft.kind], off) : F ? fieldsHtml(ov, F, off) : '') : '') +
      (l?.emblems?.length ? '<div class="sm-ov"><b>Escudos y trofeos</b><div class="dl-seg">' + btn('tags', l.tags ? 'Se ven' : 'Ocultos', l.tags ? 'active' : '', 'aria-pressed="' + l.tags + '" ' + off) + '</div>' + l.emblems.map(e => btn('crest', (e.has ? 'Cambiar ' : 'Subir ') + esc(e.name), 'link', 'data-name="' + esc(e.name) + '" data-t="' + e.t + '" ' + off)).join('') + '</div>' : '') +
      (l ? sceneHtml(l, off) : '') + '<div class="dl-row wrap">' + (l?.anim ? '' : btn('img-other', X.busy === open.id ? 'Buscando…' : open.file ? 'Otra foto' : 'Buscar foto', '', off) + btn('img-anime', 'Anime', '', 'title="Una ilustración original para esta frase" ' + off) + btn('img-paste', 'Pegar', 'secondary', off) + btn('img-file', 'Subir', 'secondary', off) + (open.file ? btn('img-camera', 'Yo en un marco', 'secondary', off) : '') + (open.doubt ? btn('img-ok', 'Está bien', 'secondary') : '')) + (l?.manual ? btn('look-auto', 'Volver a automático', 'link', off) : '') + '</div></div></div>';
  }
  const fieldsHtml = (o, F, off) => '<div class="sm-fields" data-kind="' + o.kind + '" data-years="' + esc(o.years || '') + '">' + Object.entries(F).map(([k, [name, max]]) => '<label>' + esc(name) + '<input data-field="' + k + '" maxlength="' + max + '" value="' + esc(o[k] || '') + '" ' + off + '></label>').join('') + btn('ov-save', 'Aplicar', 'secondary', off) + '</div>';
  const shotHtml = () => { const s = X.shot; return !s || s.beat !== X.beat || s.orient !== X.orient ? '<span>Dibujando…</span>' : s.error ? '<span>' + esc(s.error) + '</span>' : /\.mp4$/.test(s.file) ? '<video src="' + fileUrl(s.file) + '" autoplay loop muted playsinline></video>' : '<img src="' + fileUrl(s.file) + '" alt="Así se verá este momento">'; };
  /** Dibuja el momento elegido tal como saldrá en el video. */
  async function shoot(moving = false) {
    const beat = X.beat, orient = X.orient, box = () => q('#sm-shot'); if (!beat || !X.v.ready || X.v.job || X.v.queued) return; if (moving && box()) box().classList.add('busy');
    let s; try { const r = await call('preview', { id: X.v.id, beatId: beat, orient, moving }); if (!r.file) return; s = { beat, orient, file: r.file }; } catch (e) { s = { beat, orient, error: e.message }; }
    if (X.beat !== beat || X.orient !== orient) return; X.shot = s; if (box()) { box().classList.remove('busy'); box().innerHTML = shotHtml(); }
  }
  /** Cómo quedó cada momento; se pide al entrar y después de cada cambio. */
  async function readLooks() { if (!X.v?.ready) return; const id = X.v.id; try { const l = await call('looks', { id }); if (X.v?.id === id) X.looks = l; } catch { X.looks = undefined; } if (X.step === 'imagenes') { paint(); shoot(); } }
  async function look(action, data) { X.busy = X.beat || 'todo'; X.draft = null; X.act = null; paint(); try { setView(await call(action, { id: X.v.id, beatId: X.beat, ...data })); } finally { X.busy = ''; await readLooks(); } }
  function designHtml(busy) {
    const l = X.looks; if (!l) return ''; const off = busy || X.busy ? 'disabled' : '', own = l.design.own;
    return '<div class="sm-design"><div class="dl-field">Estilo del video<div class="dl-seg">' + l.styles.map(s => btn('style', s.name, s.key === l.style ? 'active' : '', 'data-style="' + s.key + '" ' + off)).join('') + '</div></div>' +
      '<div class="dl-field">Siempre en pantalla<div class="dl-seg">' + btn('design', 'Marco', l.design.frame ? 'active' : '', 'data-key="frame" aria-pressed="' + l.design.frame + '" ' + off) + btn('design', 'Barra de avance', l.design.bar ? 'active' : '', 'data-key="bar" aria-pressed="' + l.design.bar + '" ' + off) + '</div></div>' +
      (l.cards ? '<div class="dl-field">Entre ' + esc(l.cards.unit.toLowerCase()) + 's<div class="dl-seg">' + [['voz', 'Transición con voz'], ['solo', 'Sin voz'], ['no', 'Sin transición']].map(([k, t]) => btn('cards', t, l.design.cards === k ? 'active' : '', 'data-mode="' + k + '" ' + off)).join('') + '</div>' + (l.design.cards === 'voz' ? '<div class="dl-row">' + btn('cards-hear', '▶ Escuchar', 'secondary', off) + btn('cards-speed', 'Más lenta', 'link', 'data-d="-0.1" ' + off) + btn('cards-speed', 'Más rápida', 'link', 'data-d="0.1" ' + off) + '</div>' : '') + '</div>' : '') +
      '<div class="dl-field">Tu propio overlay<div class="dl-seg">' + [['ancho', 'YouTube'], ['vertical', 'TikTok']].map(([k, t]) => own[k] ? btn('own-off', t + ' ✕', 'active', 'data-orient="' + k + '" title="Quitar ' + esc(own[k]) + '" ' + off) : btn('own', '＋ ' + t, '', 'data-orient="' + k + '" ' + off)).join('') + '</div></div></div>';
  }

  // ── Actualizar sin molestar ──
  function paint() { if (play) stopPlay(); if (active() && X.step !== 'grabar') keepScroll(() => D.render()); }
  function keepScroll(fn) {
    const main = document.getElementById('main'), top = main?.scrollTop, video = q('#sm-video'), at = video?.currentTime, src = video?.getAttribute('src'), playing = video && !video.paused;
    fn(); if (main) main.scrollTop = top;
    const now = q('#sm-video'); if (now && at && now.getAttribute('src') === src) { now.currentTime = at; if (playing) now.play().catch(() => {}); }
  }
  function after() { if (X.v && X.step === 'guion' && S.page === 'project' && !X.hooks && !X.hookAsk) { X.hookAsk = true; readHooks().finally(() => { X.hookAsk = false; }); } if (X.step === 'publicar' && X.v?.published?.current && !X.studio && !X.studioAsk) { X.studioAsk = true; const id = X.v.id; call('studio', { id }).then(s => { if (X.v?.id !== id) return; X.studio = s; const box = q('#sm-studio'); if (box) box.innerHTML = studioHtml(); }).catch(() => {}).finally(() => { X.studioAsk = false; }); } if (!X.v) return; if (X.step === 'publicar' && X.v.video && X.shape === 'youtube' && X.lists === null && !X.listing) { X.listing = true; readLists().finally(() => { X.listing = false; }); } if (X.step === 'imagenes' && X.v.ready && X.looks === null && !X.v.images.searching && !X.v.job && !X.v.queued && !X.reading) { X.reading = true; readLooks().finally(() => { X.reading = false; }); } const t = q('#sm-text'); if (t && !t.value) t.focus(); if (cutting()) { drawWaves(); show(C.heads[C.part] || 0); paintCut(); } }
  function setView(v) { if (v && X.v?.id === v.id) X.v = v; }
  let timer = 0;
  async function saveNow() {
    clearTimeout(timer); timer = 0; const text = q('#sm-text'), name = q('#sm-name'); if (X.edit) return; if (!text || X.v.some) { if (name && name.value.trim() && name.value !== X.v.title) setView(await call('script.save', { id: X.v.id, title: name.value })); return; }
    const value = text.value, v = await call('script.save', { id: X.v.id, title: name.value, text: value }); setView(v); X.saved = 'Guardado'; const list = q('#sm-parts'); if (list) list.innerHTML = partsList(v);
    const m = q('#sm-measure'); if (m) { m.className = 'sm-measure ' + v.measure.state; m.querySelector('span').style.width = Math.min(100, Math.round(100 * v.measure.words / v.measure.goal.max)) + '%'; m.querySelector('small').textContent = MEASURE(v.measure); }
    const fb = q('#sm-format'); if (fb) fb.innerHTML = formatBox(v); const pt = q('#sm-prompt-text'); if (pt) pt.textContent = promptText(v); const next = q('[data-sm="to-record"]'); if (next) next.disabled = v.measure.words < 20; const s = q('#sm-saved'); if (s) s.textContent = X.saved; readHooks();
  }
  /** Copiar pasa por el sistema: la ventana de la app no tiene permiso para hacerlo sola. */
  const copyText = text => call('copy.text', { text });
  const saveCard = patch => call('card.save', { id: X.v.id, ...patch }).then(setView);
  /** Todas las partes grabadas: ahora se corta. */
  async function recorded() { setView(await call('recorded', { id: X.v.id })); S.pending = []; go('cortar'); toast('Todo grabado. Ahora quito los silencios.'); }
  const refresh = async () => setView((await call('open', { id: X.v.id })).view);
  async function change(id, action, data) { X.busy = id; paint(); try { const v = await call(action, { id: X.v.id, beatId: id, ...data }); if (v) setView(v); } finally { X.busy = ''; paint(); if (X.step === 'imagenes') readLooks(); } }

  async function onClick(b) {
    const a = b.dataset.sm, v = X.v;
    if (a === 'create') { const t = q('#sm-title'); if (!t.value.trim()) { t.focus(); throw Error('Escribe de qué trata el video'); } const f = X.pick || X.count ? newFormat() : null; return open((await call('create', { title: t.value, ...(f ? { format: f.key, count: f.count } : {}) })).view.id); }
    if (a === 'new-format') { X.pick = b.dataset.key; X.count = 0; q('#sm-guess').innerHTML = guessHtml(); return; }
    if (a === 'new-format-count') { X.pick ||= X.guess.key; X.count = Number(b.dataset.count); q('#sm-guess').innerHTML = guessHtml(); return; }
    if (a === 'ideas') { X.topic = q('#sm-title').value; X.ideas = await call('ideas', { seed: ++X.seed + new Date().getDate() * 31 }); D.render(); return; }
    if (a === 'idea') { const i = X.ideas[b.dataset.i]; X.pick = null; X.count = 0; q('#sm-title').value = i.title; await guess(i.title); q('#sm-title').focus(); return; }
    if (a === 'series') { const t = X.home.series.title; X.pick = null; X.count = 0; q('#sm-title').value = t; await guess(t); q('#sm-title').focus(); return; }
    if (a === 'copy-field') { await copyText(q('#' + b.dataset.from).value); return toast('Copiado'); }
    if (a === 'copy-chapters') { await copyText(chapterText(q('#sm-desc').value)); return toast('Capítulos copiados'); }
    if (a === 'copy-all') { await copyText('TÍTULO\n' + q('#sm-yt-title').value + '\n\nDESCRIPCIÓN\n' + q('#sm-desc').value + '\n\nETIQUETAS\n' + q('#sm-tags').value + '\n\nPRIMER COMENTARIO\n' + q('#sm-comment').value); return toast('Todo copiado'); }
    if (a === 'copy') { await copyText(b.dataset.text); return toast('Copiado'); }
    if (a === 'remind-done') { await call('remind.done', { id: b.dataset.id }); X.home = await call('home'); return D.render(); }
    if (a === 'wiki') return call('open.wiki', { url: b.dataset.url });
    if (a === 'thumbs-export') { await call('card.export', { id: v.id }); return toast('Ahí están: A y B'); }
    if (a === 'series-done') { await call('series.done'); X.studio.series = ''; q('#sm-studio').innerHTML = studioHtml(); return; }
    if (a === 'tip-skip') { X.hooks = await call('tip.skip', { id: v.id, tipId: b.dataset.id || X.hooks.tips[0].id }); return paintHooks(); }
    if (a === 'tip-ok') { if (timer) await saveNow(); const t = X.hooks.tips[0]; if (!t) return; const r = await call('tip.apply', { id: v.id, tipId: t.id, say: t.remove ? '' : X.tip.say[X.tip.i] }); setView(r.view); X.hooks = r.hooks; D.render(); return toast(t.remove ? 'Frase quitada' : 'Listo: ya está en tu guion'); }
    if (a === 'tip-other') {
      const T = X.tip; if (!T.asked && T.i + 1 >= Math.min(2, T.say.length)) { T.asked = true; X.busy = 'tip'; paintHooks(); try { const more = await call('tip.more', { id: v.id, tipId: T.id }); if (more.length) T.say = [...T.say.slice(0, T.i + 1), ...more, ...T.say.slice(T.i + 1)]; } finally { X.busy = ''; } }
      T.i = (T.i + 1) % T.say.length; return paintHooks();
    }
    if (a === 'format') return setFormat({ format: b.dataset.key });
    if (a === 'format-count') return setFormat({ format: v.format.key, count: Number(b.dataset.count) });
    if (a === 'list-new') { X.naming = !X.naming; paintLists(); q('#sm-list-name')?.focus(); return; }
    if (a === 'list-name') { const name = q('#sm-list-name').value.trim(); if (!name) return; X.naming = false; if (!X.lists.fresh.some(x => x.title === name)) X.lists.fresh.push({ title: name, why: 'nueva', on: true }); return saveLists(); }
    if (a === 'lists-add') { b.disabled = true; b.textContent = 'Guardando…'; await saveLists(); setView(await call('lists.add', { id: v.id })); X.lists = null; paint(); const bad = X.v.published?.warnings?.find(w => w.startsWith('Lista')); return toast(bad || 'Video guardado en tus listas', Boolean(bad)); }
    if (a === 'open') return open(b.dataset.id);
    if (a === 'remove') { if (!confirm('¿Eliminar «' + b.dataset.title + '» con su grabación? No se puede deshacer. Lo que ya esté en YouTube no cambia.')) return; await call('remove', { id: b.dataset.id }); return goHome(); }
    if (a === 'home') { if (D.recorder.busy()) throw Error('Termina la grabación antes de salir'); if (X.step === 'guion') await saveNow(); stopPlay(); await saving; return goHome(); }
    if (a === 'connect') { X.connect = !X.connect; return D.render(); }
    if (a === 'connect-go') { toast('Autoriza tu canal en la ventana de Google…'); X.youtube = await D.call('youtube.connect', { clientId: q('#sm-client').value, clientSecret: q('#sm-secret').value }); if (X.home) X.home.youtube = X.youtube; X.connect = false; D.render(); return toast('Canal conectado'); }
    if (a === 'whisper') { b.disabled = true; b.textContent = 'Instalando…'; toast('Descargando Whisper. Es una sola vez y tarda unos minutos.'); await D.call('whisper.install', { model: 'small' }); X.home = await call('home'); if (!X.v) D.render(); return toast('Whisper instalado: ya tienes subtítulos'); }
    if (a === 'ai') { document.querySelector('#sidebar .nav[data-action="settings"]')?.click(); return; }
    if (a === 'step') { const to = b.dataset.step; if (D.recorder.busy()) throw Error('Termina la grabación primero'); if (X.step === 'guion') await saveNow(); if (to === X.step) return; stopPlay(); await saving; if (X.step === 'grabar') await leaveRecord(); if (!allowed(to)) return D.render(); if (to === 'grabar') return toRecord(); go(to); if (to === 'imagenes' && X.v.images.ready < X.v.images.total && !X.v.job) call('images.start', { id: v.id }).then(x => { setView(x); if (X.step === 'imagenes') paint(); }).catch(() => {}); return; }
    if (a === 'paste') { const t = q('#sm-text'), text = await call('script.paste'); if (!text.trim()) throw Error('No hay texto copiado'); if (t.value.trim() && !confirm('¿Reemplazar el guion actual por el texto copiado?')) return; t.value = text; await saveNow(); D.render(); return; }
    if (a === 'prompt') { await call('script.prompt', { id: v.id, topic: q('#sm-name').value }); return toast('Prompt de «' + v.format.label + '» copiado. Pégalo en tu IA y trae el guion.'); }
    if (a === 'to-record') { await saveNow(); return toRecord(); }
    if (a === 'edit') { X.edit = true; return D.render(); }
    if (a === 'edit-cancel') { X.edit = false; return D.render(); }
    if (a === 'edit-save') { const text = q('#sm-text').value, name = q('#sm-name').value; setView(await call('script.save', { id: v.id, title: name, text, force: true })); X.edit = false; D.render(); const left = X.v.parts.filter(p => !p.take).length; return toast(left ? 'Guardado. ' + (left === 1 ? 'Falta grabar 1 parte.' : 'Faltan ' + left + ' partes por grabar.') : 'Guardado'); }
    if (a === 'part') { if (D.recorder.busy()) throw Error('Termina la grabación primero'); if (D.recorder.reviewing()) throw Error('Decide primero qué hacer con la toma que acabas de grabar'); S.sectionId = b.dataset.id; return D.render(); }
    if (a === 'cue') { const k = b.dataset.k, [min, max, by] = CUE[k]; return setCue({ [k]: Math.min(max, Math.max(min, cue()[k] + by * b.dataset.d)) }); }
    if (a === 'cue-wide') return setCue({ wide: b.dataset.wide });
    if (a === 'part-again') return toRecord(b.dataset.id);
    if (a === 'to-cut') { if (D.recorder.busy()) throw Error('Termina la grabación primero'); await D.recorder.close(); if (X.v.ready) return go('cortar'); return recorded(); }
    if (a === 'cut-play') return togglePlay();
    if (a === 'cut-do') return act();
    if (a === 'cut-undo') return undoCut();
    if (a === 'cut-find' || a === 'cut-less' || a === 'cut-more') return findCuts(b.closest('.sm-part').dataset.part, a === 'cut-find' ? { fresh: true } : { by: a === 'cut-less' ? -1 : 1 });
    if (a === 'cuts-done') { stopPlay(); await saving; setView(await call('cuts.done', { id: v.id })); return go('imagenes'); }
    if (a === 'make') { setView(await call('make', { id: v.id })); return go('publicar'); }
    if (a === 'take-use') { await D.recorder.close(); const r = await D.call('take.inspect', { id: v.id, takeId: b.dataset.id }); if (!r.ok) throw Error('Esa toma no se puede usar'); D.setProject((await D.call('take.commit', { id: v.id, takeId: b.dataset.id })).project); S.pending = S.pending.filter(t => t.id !== b.dataset.id); await refresh(); if (X.v.take) return recorded(); S.sectionId = X.v.parts.find(p => !p.take).id; return D.render(); }
    if (a === 'take-drop') { await D.call('take.discard', { id: v.id, takeId: b.dataset.id }); S.pending = S.pending.filter(t => t.id !== b.dataset.id); b.closest('.dl-recover-item')?.remove(); return; }
    if (a === 'stop') { setView(await call('stop', { id: v.id })); return paint(); }
    if (a === 'retry') { setView(await call('retry', { id: v.id })); return paint(); }
    if (a === 'beat') { X.beat = X.beat === b.dataset.id ? null : b.dataset.id; X.draft = null; X.act = null; X.shot = null; paint(); q('#sm-beat')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); shoot(); return; }
    if (a === 'scene-save') { const d = sceneData(); if (d.items.some((x, i) => !x && d.items.slice(i + 1).some(Boolean))) { const pick = d.items[d.end - 1]; d.items = d.items.filter(Boolean); if (pick) d.end = String(d.items.indexOf(pick) + 1); } d.items = d.items.filter(Boolean); try { return await look('look.set', { anim: d }); } catch (error) { X.act = d; paint(); throw error; } }
    if (a === 'crest') { if (await call('crest.set', { name: b.dataset.name, t: b.dataset.t || 'club', remove: Boolean(b.dataset.has) })) { await refresh(); await readLooks(); X.shot = null; paint(); shoot(); } return; }
    if (a === 'orient') { X.orient = b.dataset.orient; X.shot = null; paint(); shoot(); return; }
    if (a === 'shot-play') return shoot(true);
    if (a === 'tags') return look('look.set', { tags: !X.looks.looks[X.beat].tags });
    if (a === 'cards' || a === 'cards-speed') { const d = X.looks.design; await call('design.set', a === 'cards' ? { cards: b.dataset.mode } : { cardSpeed: Math.max(0.85, Math.min(1.4, d.cardSpeed + Number(b.dataset.d))) }); await refresh(); return readLooks(); }
    if (a === 'cards-hear') { b.disabled = true; b.textContent = 'Preparando…'; try { const r = await call('cards.hear', { id: v.id }); await new Audio(r.audio).play(); } finally { b.disabled = false; b.textContent = '▶ Escuchar'; } return; }
    if (a === 'comp') return look('look.set', { comp: b.dataset.comp });
    if (a === 'ov') { const o = X.looks.looks[X.beat].overlays.find(x => x.key === b.dataset.kind); if (b.dataset.kind && !o) return; return look('look.set', { ov: o ? o.data : null }); }
    if (a === 'ov-save') { const box = b.closest('.sm-fields'), data = { kind: box.dataset.kind, years: box.dataset.years }; box.querySelectorAll('[data-field]').forEach(i => { data[i.dataset.field] = i.value.trim(); }); if (data.kind === 'linea' && !data.years) data.years = data.now; return look('look.set', { ov: data }); }
    if (a === 'look-auto') return look('look.set', { comp: null, ov: 'auto', anim: 'auto' });
    if (a === 'style') return look('style.set', { style: b.dataset.style });
    if (a === 'design') { await call('design.set', { [b.dataset.key]: !X.looks.design[b.dataset.key] }); await refresh(); return readLooks(); }
    if (a === 'own') { if (await call('design.own', { orient: b.dataset.orient })) { await refresh(); await readLooks(); toast('Listo: tu overlay saldrá en todos tus videos.'); } return; }
    if (a === 'own-off') { await call('design.set', { removeOwn: b.dataset.orient }); await refresh(); return readLooks(); }
    if (a === 'img-other') return change(X.beat, 'image.other'); if (a === 'img-anime') return change(X.beat, 'image.anime'); if (a === 'img-paste') return change(X.beat, 'image.paste'); if (a === 'img-file') return change(X.beat, 'image.file'); if (a === 'img-camera') return change(X.beat, 'image.camera'); if (a === 'img-ok') return change(X.beat, 'image.ok');
    if (a === 'music') { setView(await call('music.set', { id: v.id, level: b.dataset.level, enabled: true })); return paint(); }
    if (a === 'music-off') { setView(await call('music.set', { id: v.id, enabled: false })); return paint(); }
    if (a === 'remix') { setView(await call('music.set', { id: v.id, remix: true, enabled: true })); paint(); return toast('Pulsa «Actualizar video» para escuchar la música nueva'); }
    if (a === 'title') { await saveCard({ title: b.dataset.title }); return paint(); }
    if (a === 'thumb') { await saveCard({ thumb: b.dataset.thumb }); return paint(); }
    if (a === 'thumbs') { b.disabled = true; b.textContent = 'Haciendo…'; setView(await call('card.thumbs', { id: v.id, text: q('#sm-thumb-text').value, textB: q('#sm-thumb-text-b').value })); return paint(); }
    if (a === 'thumb-own') { const r = await call('card.own', { id: v.id }); if (r) { setView(r); paint(); } return; }
    if (a === 'when') { X.when = b.dataset.when; return paint(); }
    if (a === 'publish') return publish();
    if (a === 'yt') return D.call('youtube.open', { url: b.dataset.url });
    if (a === 'clip-add') { const role = b.dataset.role, r = await D.call('clips.add', { kind: role }); if (!r) return; const last = r.items.filter(c => c.kind === role).at(-1); if (r.added && last) await call('settings.save', { [role]: last.id }); X.home = await call('home'); D.render(); return toast(r.errors?.length ? r.errors[0] : r.added ? 'Guardado. Saldrá en todos tus videos de YouTube.' : 'Ese video ya estaba en tu biblioteca', Boolean(r.errors?.length)); }
    if (a === 'shape') { X.shape = b.dataset.shape; return paint(); }
    if (a === 'tall') { setView(await call('vertical', { id: v.id })); return paint(); }
    if (a === 'tall-folder') return D.call('open.export', { id: v.id, file: v.tall.file });
    if (a === 'tall-title') { await copyText(v.card.title); return toast('Título copiado'); }
    if (a === 'folder') return D.call('open.export', { id: v.id, file: v.video.file });
  }
  async function setFormat(data) { if (X.step === 'guion') await saveNow(); setView(await call('format.set', { id: X.v.id, ...data })); X.lists = null; X.looks = null; D.render(); }
  /** En Grabar solo se graba: nada de buscar, cortar ni armar hasta que salgas de aquí. */
  async function toRecord(partId) { setView(await call('record', { id: X.v.id })); S.project = await D.call('get', { id: X.v.id }); S.sectionId = partId || X.v.parts.find(p => !p.take)?.id || X.v.parts[0].id; S.pending = await D.call('take.pending', { id: X.v.id }).catch(() => []); go('grabar'); }
  /** Al salir de Grabar con una parte repetida, se corta esa parte antes de seguir. */
  async function leaveRecord() { await D.recorder.close(); await refresh(); }
  async function publish() {
    await Promise.all([q('#sm-yt-title') && saveCard({ title: q('#sm-yt-title').value, description: q('#sm-desc').value, comment: q('#sm-comment').value, tags: q('#sm-tags').value })]);
    const now = X.when === 'ahora'; if (now && !confirm('El video saldrá en público en tu canal. ¿Publicarlo ahora?')) return;
    X.upload = { percent: 0, message: 'Empezando la subida' }; paint();
    try { const r = await call('publish', { id: X.v.id, mode: X.when, when: now ? null : X.custom || X.slot }); X.upload = null; X.custom = ''; X.lists = null; X.studio = null; setView(r.view); paint(); toast(now ? 'Publicado en YouTube' : 'Programado en YouTube'); } catch (e) { X.upload = null; paint(); throw e; }
  }

  document.addEventListener('click', e => { if (!active()) return; const b = e.target.closest('[data-sm]'); if (!b || !view().contains(b) || b.disabled) return; onClick(b).catch(error => toast(error.message, true)); });
  document.addEventListener('keydown', e => { if (active() && e.key === 'Enter' && e.target.id === 'sm-title') { e.preventDefault(); q('[data-sm="create"]').click(); } });
  let typing = 0;
  document.addEventListener('input', e => { if (active() && e.target.id === 'sm-guide') setCue({ guide: Number(e.target.value) }); });
  document.addEventListener('input', e => { if (!active() || e.target.id !== 'sm-title') return; clearTimeout(typing); typing = setTimeout(() => guess(e.target.value).catch(() => {}), 140); });
  document.addEventListener('input', e => { if (!active() || X.edit || !['sm-text', 'sm-name'].includes(e.target.id)) return; X.saved = 'Guardando…'; const s = q('#sm-saved'); if (s) s.textContent = X.saved; clearTimeout(timer); timer = setTimeout(() => saveNow().catch(error => toast(error.message, true)), 700); });
  document.addEventListener('change', e => {
    if (!active()) return; const t = e.target, run = p => p.catch(error => toast(error.message, true));
    if (t.dataset.formatMore) { if (!t.value) return; if (t.dataset.formatMore === 'format') return run(setFormat({ format: t.value })); X.pick = t.value; X.count = 0; q('#sm-guess').innerHTML = guessHtml(); return; }
    if (t.dataset.list) { X.lists[t.dataset.list === 'own' ? 'lists' : 'fresh'][t.dataset.i].on = t.checked; return run(saveLists()); }
    if (t.id === 'sm-list-more') { const l = X.lists.all.find(x => x.id === t.value); if (l) { X.lists.all = X.lists.all.filter(x => x !== l); X.lists.lists.push({ ...l, why: 'la elegiste tú', on: true }); return run(saveLists()); } return; }
    if (t.id === 'sm-scene') { if (!t.value) { X.act = null; return run(X.looks.looks[X.beat].anim ? look('look.set', { anim: null }) : Promise.resolve(paint())); } const now = X.looks.looks[X.beat].anim, S = X.looks.scenes.find(s => s.key === t.value); X.act = { kind: t.value, who: now?.who || '', items: (now?.items || []).slice(0, S.n[1]), end: S.ends?.doubt ? 'duda' : S.ends?.no ? 'no' : '' }; paint(); q('#sm-scene-data input')?.focus(); return; }
    if (t.id === 'sm-ov-add') { if (t.value) { X.draft = { kind: t.value }; paint(); q('.sm-fields input')?.focus(); } return; }
    if (t.id === 'sm-like') { const like = t.value; t.blur(); return run((async () => { await saveNow(); const r = await call('like.set', { id: X.v.id, like }); setView(r.view); X.hooks = r.hooks; X.tip = null; D.render(); toast(like === 'no' ? 'Este video va por su cuenta' : 'Listo. Copia el prompt otra vez'); })()); }
    if (t.id === 'sm-seen' || t.id === 'sm-coming') { const value = t.value.trim(); t.blur(); return run(call('hooks.set', { id: X.v.id, ...(t.id === 'sm-seen' ? { seen: value } : { next: value }) }).then(h => { X.hooks = h; X.tip = null; paintHooks(); })); }
    if (t.id === 'sm-intro' || t.id === 'sm-ending') return run(call('settings.save', { [t.id.slice(3)]: t.value }).then(s => { X.settings = X.home.settings = s; toast('Guardado. Saldrá en tus próximos videos.'); }));
    if (t.id === 'sm-hour' || t.id === 'sm-voice') return run(call('settings.save', { [t.id === 'sm-hour' ? 'hour' : 'voice']: t.value }).then(s => { X.settings = X.home.settings = s; toast('Guardado'); }));
    if (t.id === 'sm-yt-title') return run(saveCard({ title: t.value })); if (t.id === 'sm-desc') return run(saveCard({ description: t.value })); if (t.id === 'sm-tags') return run(saveCard({ tags: t.value })); if (t.id === 'sm-comment') return run(saveCard({ comment: t.value }));
    if (t.id === 'sm-when' && t.value) { X.custom = new Date(t.value).toISOString(); return paint(); }
  });
  window.studio?.onDirectProgress?.(d => {
    if (!active()) return;
    if (d.kind === 'youtube' && X.upload && X.v?.id === d.id) { X.upload = { percent: d.percent || 0, message: d.message || '' }; const bar = q('.sm-send .dl-progress span'), text = q('.sm-send .dl-progress + small'); if (bar) bar.style.width = X.upload.percent + '%'; if (text) text.textContent = X.upload.message; return; }
    if (d.kind !== 'semi') return;
    if (!X.v) { if (d.type === 'view') call('home').then(h => { X.home = h; if (active() && !X.v && !editingText()) D.render(); }).catch(() => {}); return; }
    if (d.id !== X.v.id) return;
    if (d.type === 'notice') return toast(d.message, true);
    if (d.type === 'job') { const had = Boolean(X.v.job); X.v.job = { phase: d.phase, step: d.step, percent: d.percent, message: d.message }; const box = q('#sm-job'); if (X.step === (d.phase === 'cortar' ? 'cortar' : 'publicar') && (!had || !box)) paint(); else if (box) box.outerHTML = jobHtml(); return; }
    if (d.type === 'tall') { const had = X.v.tall?.working; X.v.tall = d.tall; const box = q('#sm-tall'); if (box) box.outerHTML = tallBar(d.tall); else if (!had && X.step === 'publicar' && X.shape === 'vertical') paint(); return; }
    if (d.type === 'images') { X.v.images = d.images; X.v.beats = d.beats; if (!d.images.searching) X.looks = null; if (X.step === 'imagenes' && !X.busy && !editingText()) paint(); return; }
    if (d.type === 'view') { if (d.heard) X.looks = null; if (X.step === 'cortar' && !d.done && q('.sm-cut') && d.view.ready && !d.view.job && !d.view.queued) return freshView(d.view); setView(d.view); if (['cortar', 'imagenes', 'publicar'].includes(X.step) && !editingText()) paint(); if (d.done) toast(d.done === 'cortar' ? 'Cortes listos. Revísalos y continúa.' : d.done === 'vertical' ? 'La versión vertical está lista' : 'Tu video está listo'); }
  });
  // La onda: arrastrar selecciona de A a B, tocar un rojo o un amarillo lo elige, tocar lo verde suena desde ahí.
  let drag = null; const cutting = () => active() && X.step === 'cortar' && q('.sm-cut');
  document.addEventListener('pointerdown', e => {
    if (!cutting() || e.button || C.busy || e.target.closest('button')) return; const art = e.target.closest('.sm-part'); if (!art) return; const id = art.dataset.part, box = e.target.closest('.sm-wave'), p = partOf(id);
    if (id !== C.part) { stopPlay(); choose(id); show(C.heads[id] || 0); } if (!box) return;
    e.preventDefault(); document.activeElement?.blur?.(); const r = box.getBoundingClientRect(), at = x => Math.max(0, Math.min(1, (x - r.left) / r.width)) * p.take.duration, near = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.end && box.contains(x)), s = span();
    // Los tramos muy finos también se pueden tocar: vale con acercarse.
    const t = at(e.clientX), reach = 5 * p.take.duration / r.width, hit = p.cuts.filter(c => (c.enabled || c.suggested) && t >= c.start - reach && t <= c.end + reach).sort((a, b) => Math.abs((a.start + a.end) / 2 - t) - Math.abs((b.start + b.end) / 2 - t))[0];
    drag = { at, x: e.clientX, from: near && s ? near.dataset.end === 'start' ? s.b : s.a : t, edge: Boolean(near && s), cut: near && C.pick, hit: hit?.id || null, moved: false };
  });
  document.addEventListener('pointermove', e => {
    if (!drag || !drag.moved && Math.abs(e.clientX - drag.x) < 4) return; if (!cutting()) { drag = null; return; } drag.moved = true; if (play?.only) stopPlay(); C.pick = null; C.sel = { a: drag.from, b: drag.at(e.clientX) }; paintCut();
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return; const d = drag; drag = null; if (!cutting()) return; const p = partOf(C.part);
    if (d.moved) {
      const s = span(); if (d.cut) { const c = p.cuts.find(x => x.id === d.cut); C.sel = null; if (!c || s.b - s.a < 0.1) return paintCut(); const list = c.enabled ? mergeCut(p.cuts, { id: c.id, start: s.a, end: s.b }) : p.cuts.map(x => x === c ? { ...x, start: s.a, end: s.b } : x); C.pick = c.id; return setCuts(p.id, list); }
      if (s.b - s.a < 0.1) C.sel = null; else if (!play) show(s.a); return paintCut();
    }
    if (d.edge) return; const t = d.from; C.sel = null; C.pick = d.hit; if (d.hit) { stopPlay(); show(picked().start); return paintCut(); } paintCut(); playFrom(t);
  });
  document.addEventListener('pointercancel', () => { drag = null; });
  document.addEventListener('keydown', e => {
    if (!cutting() || /^(input|textarea|select)$/i.test(e.target.tagName) || document.querySelector('dialog[open],.modalback')) return; const k = e.key, stop = () => e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { stop(); return undoCut(); } if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { stop(); if (!e.repeat) togglePlay(); } else if (k === 'Delete' || k === 'Backspace') { stop(); act(); } else if (k === 'Escape') { C.sel = null; C.pick = null; paintCut(); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') { stop(); const list = X.v.parts, to = list[list.findIndex(p => p.id === C.part) + (k === 'ArrowDown' ? 1 : -1)]; if (to) { const on = play; stopPlay(); choose(to.id); if (on) playFrom(0); else show(C.heads[to.id] || 0); } }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { stop(); const p = partOf(C.part), t = Math.max(0, Math.min(p.take.duration - 0.1, (C.heads[p.id] || 0) + (k === 'ArrowLeft' ? -2 : 2))); if (play) playFrom(t); else show(t); }
  });
  window.Semi = { cutting: C, cue, enter, html, after, recorded, refresh, call, state: X };
})();
