'use strict';
/**
 * Videos semilargos · pantalla. Tres pasos: Guion → Grabar → Publicar.
 * Usa la vista, la grabadora y el teleprompter de «Videos largos directos» (DirectLong) y habla con semi.cjs.
 */
(function () {
  const D = window.DirectLong, S = D.state, { esc, clock, toast } = D;
  const X = { home: null, v: null, settings: {}, youtube: { connected: false }, slot: null, step: 'guion', busy: '', saved: '', beat: null, upload: null, when: 'programar', custom: '', connect: false, music: false };
  const view = () => document.getElementById('direct-view'), q = s => view()?.querySelector(s);
  async function call(action, data) { const r = await window.studio.call('semi:call', { action, data: data || {} }); if (!r.ok) throw Error(r.error || 'Error desconocido'); return r.data; }
  const btn = (action, text, cls = '', more = '') => '<button data-sm="' + action + '" class="' + cls + '" ' + more + '>' + text + '</button>';
  const fileUrl = rel => 'records://direct/file/' + encodeURIComponent(X.v.id) + '/' + rel.split('/').map(encodeURIComponent).join('/');
  const thumbUrl = t => 'records://direct/thumb/' + encodeURIComponent(t);
  const dayText = iso => { const d = new Date(iso), diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000), hour = d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false }); return (diff === 0 ? 'hoy' : diff === 1 ? 'mañana' : d.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' })) + ' a las ' + hour; };
  const active = () => S.active && S.semi, editingText = () => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '') && view()?.contains(document.activeElement);

  // ── Inicio ──
  async function enter() { if (X.v && S.project) { const o = await call('open', { id: X.v.id }).catch(() => null); if (o) { load(o, X.step); return; } } await goHome(); }
  async function goHome() { await D.recorder.close(); window.DirectPrompter.unmount(); X.v = null; S.project = null; S.page = 'home'; S.tab = 'guion'; X.home = await call('home'); X.settings = X.home.settings; X.youtube = X.home.youtube; D.render(); }
  function load(o, step) {
    X.v = o.view; X.settings = o.settings; X.youtube = o.youtube; X.slot = o.slot; X.when = o.settings.mode; X.beat = null; D.setProject(o.project); S.page = 'project'; S.sectionId = o.project.sections[0]?.id || null; S.pending ||= [];
    const v = X.v; go(step || (v.stage === 'guion' ? 'guion' : v.stage === 'grabar' || !v.take ? 'grabar' : 'publicar'));
  }
  function go(step) { X.step = step; S.tab = step === 'grabar' ? 'grabacion' : 'semi'; D.render(); }
  async function open(id) { const o = await call('open', { id }); S.pending = await D.call('take.pending', { id }).catch(() => []); load(o); }

  const STATE = c => c.working ? ['Editándose sola…', 'work'] : c.published ? c.published.publishAt && Date.parse(c.published.publishAt) > Date.now() ? ['Sale ' + dayText(c.published.publishAt), 'ok'] : ['En YouTube', 'ok'] : { guion: ['Guion', ''], grabar: ['Listo para grabar', ''], editando: ['En edición', 'work'], listo: ['Listo para publicar', 'gold'], error: ['Necesita atención', 'bad'] }[c.stage] || ['', ''];
  function homeHtml() {
    const h = X.home; if (!h) return '<div class="dl-shell"><p>Cargando…</p></div>';
    const cards = h.cards.map(c => { const [text, cls] = STATE(c); return '<article class="sm-card"><button class="sm-card-open" data-sm="open" data-id="' + esc(c.id) + '"><span class="sm-card-pic">' + (c.thumb ? '<img src="' + thumbUrl(c.thumb) + '" alt="" loading="lazy">' : '▶') + '</span><b>' + esc(c.title) + '</b><span class="sm-tag ' + cls + '">' + esc(text) + '</span><small>' + clock(c.duration) + '</small></button>' + btn('remove', '✕', 'sm-x', 'data-id="' + esc(c.id) + '" data-title="' + esc(c.title) + '" title="Eliminar" aria-label="Eliminar ' + esc(c.title) + '"') + '</article>'; }).join('');
    const ready = (ok, yes, no, action) => '<li class="' + (ok ? 'ok' : '') + '">' + (ok ? '✓ ' + yes : '○ ' + no + (action || '')) + '</li>';
    return '<div class="dl-shell"><header class="dl-hero"><div><span class="dl-kicker">UN VIDEO AL DÍA</span><h1>Videos semilargos</h1><p>Unos 4 minutos, directo a YouTube. Pegas el guion, grabas una sola toma y la app corta, pone fotos, música y subtítulos.</p></div></header>' +
      '<section class="sm-new"><label for="sm-title">¿De qué trata el video de hoy?</label><div class="dl-row"><input id="sm-title" maxlength="120" placeholder="Messi: el niño que no crecía" autocomplete="off">' + btn('create', 'Empezar') + '</div></section>' +
      (cards ? '<div class="sm-cards">' + cards + '</div>' : '') +
      '<section class="dl-panel sm-setup"><h2>Preparado para publicar solo</h2><ul>' + ready(h.youtube.connected, 'YouTube: ' + esc(h.youtube.channel?.label || 'conectado'), 'YouTube sin conectar', btn('connect', 'Conectar', 'secondary')) +
      ready(h.whisper, 'Subtítulos y corte de errores listos', 'Sin Whisper todavía: hace los subtítulos y quita frases repetidas', btn('whisper', 'Instalar', 'secondary')) + ready(h.ai, 'IA conectada: elige mejor fotos, música y títulos', 'Sin IA gratis: funciona igual, con menos puntería', btn('ai', 'Conectar', 'secondary')) + '</ul>' +
      (X.connect ? connectHtml() : '') +
      '<div class="dl-row wrap"><label class="dl-field inline">Hora de publicación<input type="time" id="sm-hour" value="' + esc(h.settings.hour) + '"></label><label class="dl-field inline">Tu voz<select id="sm-voice">' + [['natural', 'Natural y limpia'], ['locutor', 'Locutor de radio'], ['podcast', 'Podcast'], ['original', 'Sin cambios']].map(([k, t]) => '<option value="' + k + '"' + (h.settings.voice === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label></div></section></div>';
  }
  const connectHtml = () => '<div class="sm-connect"><p>Pega los datos de tu cliente de Google (OAuth de escritorio). Es el mismo de Estadísticas → Conexiones y se guarda cifrado en tu equipo.</p><input id="sm-client" placeholder="ID de cliente · termina en .apps.googleusercontent.com" autocomplete="off"><input id="sm-secret" type="password" placeholder="Secreto de cliente" autocomplete="off">' + btn('connect-go', 'Conectar con Google') + '</div>';

  // ── Estructura ──
  function html() {
    if (S.page === 'home' || !X.v) return homeHtml();
    const v = X.v, steps = [['guion', 'Guion', v.measure.words > 0], ['grabar', 'Grabar', Boolean(v.take) && v.stage !== 'grabar'], ['publicar', 'Publicar', Boolean(v.published?.current)]];
    return '<div class="dl-shell sm"><header class="sm-top">' + btn('home', '← Mis videos', 'secondary') + '<h1>' + esc(v.title) + '</h1><nav aria-label="Pasos">' + steps.map(([id, t, done], i) => '<button data-sm="step" data-step="' + id + '" class="' + (X.step === id ? 'active ' : '') + (done ? 'done' : '') + '"' + (X.step === id ? ' aria-current="step"' : '') + (id === 'publicar' && !v.take || id === 'grabar' && !v.measure.words ? ' disabled' : '') + '><i>' + (done ? '✓' : i + 1) + '</i>' + t + '</button>').join('') + '</nav></header>' +
      { guion: scriptHtml, grabar: recordHtml, publicar: publishHtml }[X.step]() + '</div>';
  }

  // ── 1 · Guion ──
  const MEASURE = m => m.state === 'vacio' ? 'Unas 600 palabras son 4 minutos' : m.words + ' palabras · ' + clock(m.seconds) + ' · ' + { corto: 'le faltan unas ' + (m.goal.best - m.words) + ' para llegar a 4 minutos', bien: 'duración perfecta', largo: 'le sobran unas ' + (m.words - m.goal.best) }[m.state];
  const imagesText = v => v.images.searching ? 'Buscando imágenes · ' + v.images.ready + ' de ' + v.images.total : v.images.total ? v.images.ready + ' de ' + v.images.total + ' imágenes listas' : '';
  function scriptHtml() {
    const v = X.v, lock = Boolean(v.take);
    return '<section class="sm-script"><div class="sm-paper"><input id="sm-name" aria-label="Título" maxlength="120" value="' + esc(v.title) + '"><textarea id="sm-text" placeholder="Pega aquí tu guion completo, de corrido. Sin secciones ni títulos." ' + (lock ? 'readonly' : '') + '>' + esc(v.text) + '</textarea>' +
      '<div class="sm-measure ' + v.measure.state + '" id="sm-measure"><span style="width:' + Math.min(100, Math.round(100 * v.measure.words / v.measure.goal.max)) + '%"></span><small>' + MEASURE(v.measure) + '</small></div></div>' +
      '<div class="sm-side">' + (lock ? '<p>Este guion ya está grabado. Para cambiarlo hay que volver a grabar.</p>' + btn('rerecord', 'Volver a grabar', 'secondary') :
        btn('paste', 'Pegar guion', 'big' + (v.text ? ' secondary' : '')) + btn('prompt', 'Copiar instrucciones para la IA', 'secondary') + '<small>Pégalas en Claude, ChatGPT o Gemini. Te devuelve un guion de 4 minutos con gancho, tres momentos y cierre.</small>') +
      '<hr>' + btn('to-record', 'Continuar a grabar →', 'big', v.measure.words < 20 ? 'disabled' : '') + '<small id="sm-images">' + esc(imagesText(v) || 'Al continuar, la app busca las imágenes mientras te preparas.') + '</small><small id="sm-saved">' + esc(X.saved) + '</small></div></section>';
  }

  // ── 2 · Grabar (mismos controles que usa la grabadora) ──
  function recordHtml() {
    const P = window.DirectPrompter, st = P.state(), dl = (a, t, c = '', m = '') => '<button data-dl="' + a + '" class="' + c + '" ' + m + '>' + t + '</button>', pending = (S.pending || []).filter(t => t.sectionId === S.sectionId);
    return '<section class="sm-record"><div class="dl-stage" id="dl-stage"><video id="dl-camera" autoplay muted playsinline></video><video id="dl-review" controls playsinline hidden></video><div class="dl-prompter-host" id="dl-prompter-host"></div>' +
      '<div class="dl-rec-badge" id="dl-rec-badge" hidden><b id="dl-rec-state">● REC</b> <span id="dl-clock">0:00</span></div><div class="dl-stage-empty" id="dl-stage-empty"><p>Mira a la cámara y léelo de corrido.</p>' + dl('camera-on', 'Activar cámara y micrófono', 'big') + '</div></div>' +
      '<div class="sm-rec"><div class="dl-row wrap" id="dl-live">' + dl('rec-start', '● Grabar', 'dl-rec big', 'disabled') + dl('rec-text', 'Pausar texto', 'secondary', 'disabled') + dl('rec-pause', 'Pausar grabación', 'secondary', 'disabled') + dl('rec-stop', '■ Terminé', 'danger', 'disabled') + '<span class="dl-mic"><meter id="dl-meter" min="0" max="60" low="25" high="55" optimum="45"></meter><small id="dl-meter-text">Micrófono</small></span></div>' +
      '<div class="dl-row wrap dl-pretest" id="dl-pretest" role="status" hidden></div>' +
      '<div class="sm-review" id="dl-reviewbar" hidden><strong id="dl-review-info"></strong><div class="dl-row wrap">' + dl('rec-keep', '✓ Usar esta toma y editar', 'big') + dl('rec-mark', '✂ Bueno hasta aquí', 'secondary', 'title="Pausa en el último momento bueno y graba solo lo que sigue"') + dl('rec-retry', 'Repetir desde cero', 'secondary') + '</div></div>' +
      '<div class="dl-splice" id="dl-splicebar" hidden><span id="dl-splice-info"></span><div class="dl-row wrap">' + dl('rec-splice-start', '● Grabar desde aquí', 'dl-rec') + dl('rec-splice-cancel', 'Cancelar', 'secondary') + '</div></div>' +
      '<p class="dl-note" id="dl-review-quality" role="status" hidden></p><small id="dl-write"></small> <small id="dl-quality" role="status"></small>' +
      '<p class="sm-tip"><b>¿Te equivocaste?</b> ' + (X.home?.whisper ? 'No pares: respira y repite la frase. La app se queda con la última.' : 'Repite desde «✂ Bueno hasta aquí» al terminar. Cuando Whisper esté instalado, la app quitará sola las frases repetidas.') + '</p>' +
      (pending.length ? '<div class="dl-recover"><h3>Tomas que quedaron a medias</h3>' + pending.map(t => '<div class="dl-recover-item"><small>' + new Date(t.at).toLocaleString('es-EC') + '</small><video controls preload="none" src="records://direct/take/' + encodeURIComponent(X.v.id) + '/' + encodeURIComponent(t.id) + '"></video><div class="dl-row">' + btn('take-use', 'Usar esta', '', 'data-id="' + esc(t.id) + '"') + btn('take-drop', 'Descartar', 'secondary', 'data-id="' + esc(t.id) + '"') + '</div></div>').join('') + '</div>' : '') +
      '<details class="sm-options"><summary>Teleprompter, cámara y micrófono</summary><label class="dl-field">Velocidad<input type="range" id="dl-speed" min="0.5" max="12" step="0.5" value="' + st.speed + '"></label><label class="dl-field">Tamaño de letra<input type="range" id="dl-size" min="24" max="110" step="2" value="' + st.size + '"></label><label class="dl-field">Altura de lectura<input type="range" id="dl-guide" min="35" max="65" value="' + P.guide() + '"></label>' +
      '<div class="dl-seg">' + dl('prompter-mode', 'Avanza solo', st.mode === 'auto' ? 'active' : '', 'data-mode="auto"') + dl('prompter-mode', 'Sigue mi voz', st.mode === 'voice' ? 'active' : '', 'data-mode="voice"') + '</div><div class="dl-row wrap">' + dl('prompter-toggle', '▶ Probar texto', 'secondary') + dl('prompter-reset', 'Volver al inicio', 'secondary') + '</div>' +
      '<label class="dl-field">Cámara<select id="dl-cam"></select></label><label class="dl-field">Micrófono<select id="dl-mic"></select></label></details><small id="sm-images">' + esc(imagesText(X.v)) + '</small></div></section>';
  }

  // ── 3 · Publicar ──
  const STEPS = ['Preparar tu toma', 'Quitar silencios y errores', 'Poner las imágenes', 'Componer la música', 'Armar el video'];
  function jobHtml() {
    const v = X.v, j = v.job || { step: 0, percent: 0, message: 'En fila' };
    return '<section class="sm-job" id="sm-job"><div class="sm-ring" style="--p:' + Math.round(j.percent) + '"><b>' + Math.round(j.percent) + '%</b></div><div><h2>' + (v.video ? 'Actualizando tu video' : 'Tu video se está editando solo') + '</h2><ol>' + STEPS.map((t, i) => '<li class="' + (i + 1 < j.step ? 'done' : i + 1 === j.step ? 'now' : '') + '">' + t + '</li>').join('') + '</ol><p>' + esc(j.message) + '. Puedes dejarlo trabajando.</p>' + btn('stop', 'Detener', 'secondary') + '</div></section>';
  }
  function publishHtml() {
    const v = X.v; if (v.job || v.queued) return jobHtml() + (v.video ? '' : strip());
    if (v.stage === 'error') return '<section class="sm-error"><h2>El video no se terminó</h2><p>' + esc(v.error) + '</p><div class="dl-row">' + btn('retry', 'Continuar', 'big') + btn('rerecord', 'Volver a grabar', 'secondary') + '</div></section>' + strip();
    if (!v.video) return '<section class="sm-error"><h2>Todavía no hay video</h2>' + btn('retry', 'Armar el video', 'big') + '</section>';
    const c = v.card, p = v.published, sent = p?.current, m = v.music;
    const send = sent ? '<div class="sm-done"><b>✓ ' + (p.publishAt && Date.parse(p.publishAt) > Date.now() ? 'Programado: sale ' + dayText(p.publishAt) : p.privacy === 'public' || p.publishAt ? 'Publicado en YouTube' : 'Subido a YouTube como «' + esc(p.privacy) + '»') + '</b>' + (p.warnings || []).map(w => '<small>' + esc(w) + '</small>').join('') + '<div class="dl-row wrap">' + btn('yt', 'Ver en YouTube', '', 'data-url="' + esc(p.url) + '"') + btn('yt', 'Abrir en YouTube Studio', 'secondary', 'data-url="' + esc(p.studio) + '"') + '</div></div>'
      : !X.youtube.connected ? '<div class="sm-send"><b>Falta conectar tu canal</b>' + connectHtml() + '</div>'
      : '<div class="sm-send"><div class="dl-seg">' + btn('when', 'A su hora', X.when !== 'ahora' ? 'active' : '', 'data-when="programar"') + btn('when', 'Ahora mismo', X.when === 'ahora' ? 'active' : '', 'data-when="ahora"') + '</div>' +
        (X.when === 'ahora' ? '<small>Se verá en público en cuanto YouTube termine de procesarlo.</small>' : '<label class="dl-field inline">Sale ' + esc(dayText(X.custom || X.slot)) + '<input type="datetime-local" id="sm-when" value="' + local(X.custom || X.slot) + '"></label>') +
        (X.upload ? '<div class="dl-progress"><span style="width:' + X.upload.percent + '%"></span></div><small>' + esc(X.upload.message) + '</small>' : btn('publish', X.when === 'ahora' ? 'Publicar en YouTube ahora' : 'Programar en YouTube', 'big gold', v.dirty ? 'disabled title="Actualiza el video primero"' : '')) + '</div>';
    return '<section class="sm-final"><div class="sm-left"><video id="sm-video" controls preload="metadata" src="' + fileUrl(v.video.file) + '"></video><div class="sm-facts"><span>' + clock(v.video.duration) + '</span><span>' + v.images.ready + ' imágenes</span>' + (v.cut > 1 ? '<span>quité ' + clock(v.cut) + ' de pausas y errores</span>' : '') + (v.subtitles ? '<span>con subtítulos</span>' : '') + '</div>' +
      (v.dirty ? '<div class="sm-dirty"><span>Tienes cambios sin aplicar.</span>' + btn('update', 'Actualizar video') + '</div>' : '') +
      '<div class="sm-music"><b>Música</b><div class="dl-seg">' + [['baja', 'Baja'], ['normal', 'Normal'], ['alta', 'Alta']].map(([k, t]) => btn('music', t, m.enabled && m.level === k ? 'active' : '', 'data-level="' + k + '"')).join('') + btn('music-off', 'Sin música', m.enabled ? '' : 'active') + '</div>' + btn('remix', 'Otra música', 'secondary', m.enabled ? '' : 'disabled') + (m.enabled ? '<div class="sm-moods" aria-label="Momentos de la música">' + m.plan.map(x => '<i class="' + esc(x.intent) + '" style="flex:' + Math.max(0.5, x.to - x.from) + '" title="' + esc(x.label) + ' · ' + clock(x.from) + '">' + (x.to - x.from > 14 ? esc(x.label) : '') + '</i>').join('') + '</div>' : '') + '</div></div>' +
      '<div class="sm-publish"><label class="dl-field">Título<input id="sm-yt-title" maxlength="100" value="' + esc(c.title) + '"></label>' + (c.titles.length > 1 ? '<div class="sm-titles">' + c.titles.filter(t => t !== c.title).slice(0, 3).map(t => btn('title', esc(t), 'link', 'data-title="' + esc(t) + '"')).join('') + '</div>' : '') +
      '<div class="sm-thumbs">' + c.thumbs.map(t => '<button data-sm="thumb" data-thumb="' + esc(t) + '" class="' + (t === c.thumb ? 'active' : '') + '" aria-label="Elegir esta miniatura" aria-pressed="' + (t === c.thumb) + '"><img src="' + thumbUrl(t) + '" alt=""></button>').join('') + '</div><div class="dl-row"><input id="sm-thumb-text" maxlength="40" aria-label="Texto de la miniatura" placeholder="Texto de la miniatura" value="' + esc(c.thumbText) + '">' + btn('thumbs', 'Rehacer', 'secondary') + btn('thumb-own', 'Subir la mía', 'secondary') + '</div>' +
      '<details><summary>Descripción y primer comentario</summary><textarea id="sm-desc" rows="6" aria-label="Descripción">' + esc(c.description) + '</textarea><label class="dl-field">Primer comentario<input id="sm-comment" maxlength="500" value="' + esc(c.comment) + '"></label></details>' + send +
      '<div class="dl-row wrap">' + btn('rerecord', 'Volver a grabar', 'link') + btn('folder', 'Ver el archivo', 'link') + '</div></div></section>' + strip();
  }
  const local = iso => { const d = new Date(iso || Date.now()); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  /** Las imágenes en orden: se toca una para cambiarla. */
  function strip() {
    const v = X.v, busy = Boolean(v.job || v.queued), open = v.beats.find(b => b.id === X.beat);
    return '<section class="sm-strip" id="sm-strip"><header><h2>Imágenes</h2><small>' + (v.images.searching ? 'Buscando… ' + v.images.ready + ' de ' + v.images.total : v.beats.some(b => b.doubt) ? 'Las marcadas con ? conviene mirarlas.' : 'Toca una para cambiarla.') + '</small></header><div class="sm-beats">' + v.beats.map(b => '<button data-sm="beat" data-id="' + b.id + '" class="' + [b.imageId ? '' : 'cam', b.doubt ? 'doubt' : '', b.id === X.beat ? 'active' : ''].join(' ').trim() + '" title="' + esc(b.text) + '" aria-label="' + esc((b.imageId ? 'Imagen' : 'Tú en cámara') + ': ' + b.text) + '">' + (b.file ? '<img src="' + fileUrl(b.file) + '" alt="" loading="lazy">' : '<span>' + (b.kind === 'image' && !b.state ? '…' : 'Tú') + '</span>') + (b.at !== null ? '<small>' + clock(b.at) + '</small>' : '') + '</button>').join('') + '</div>' +
      (open ? '<div class="sm-beat" id="sm-beat"><div class="sm-beat-pic">' + (open.file ? '<img src="' + fileUrl(open.file) + '" alt="' + esc(open.title) + '">' : '<span>Tú en cámara</span>') + '</div><div><p>«' + esc(open.text) + '»</p>' + (open.file ? '<small>' + esc((open.by || '') + (open.title ? ' · ' + open.title : '')) + '</small>' : '') + '<div class="dl-row wrap">' + btn('img-other', X.busy === open.id ? 'Buscando…' : open.file ? 'Otra' : 'Buscar imagen', '', busy || X.busy ? 'disabled' : '') + btn('img-paste', 'Pegar', 'secondary', busy || X.busy ? 'disabled' : '') + btn('img-file', 'Subir', 'secondary', busy || X.busy ? 'disabled' : '') + (open.file ? btn('img-camera', 'Mejor yo', 'secondary', busy || X.busy ? 'disabled' : '') : '') + (open.doubt ? btn('img-ok', '✓ Está bien', 'secondary') : '') + (v.video && open.at !== null ? btn('img-play', '▶ Ver ese momento', 'link') : '') + '</div></div></div>' : '') + '</section>';
  }

  // ── Actualizar sin molestar ──
  function paint() { if (active() && X.step !== 'grabar') keepScroll(() => D.render()); }
  function keepScroll(fn) {
    const main = document.getElementById('main'), top = main?.scrollTop, row = q('.sm-beats')?.scrollLeft, video = q('#sm-video'), at = video?.currentTime, src = video?.getAttribute('src'), playing = video && !video.paused;
    fn(); if (main) main.scrollTop = top; const r = q('.sm-beats'); if (r && row) r.scrollLeft = row;
    const now = q('#sm-video'); if (now && at && now.getAttribute('src') === src) { now.currentTime = at; if (playing) now.play().catch(() => {}); }
  }
  function after() { const t = q('#sm-text'); if (t && !t.value) t.focus(); }
  function setView(v) { if (v && X.v?.id === v.id) X.v = v; }
  let timer = 0;
  async function saveNow() {
    clearTimeout(timer); timer = 0; const text = q('#sm-text'), name = q('#sm-name'); if (!text || X.v.take) { if (name && name.value.trim() && name.value !== X.v.title) setView(await call('script.save', { id: X.v.id, title: name.value })); return; }
    const value = text.value, v = await call('script.save', { id: X.v.id, title: name.value, text: value }); setView(v); X.saved = 'Guardado';
    const m = q('#sm-measure'); if (m) { m.className = 'sm-measure ' + v.measure.state; m.querySelector('span').style.width = Math.min(100, Math.round(100 * v.measure.words / v.measure.goal.max)) + '%'; m.querySelector('small').textContent = MEASURE(v.measure); }
    const next = q('[data-sm="to-record"]'); if (next) next.disabled = v.measure.words < 20; const s = q('#sm-saved'); if (s) s.textContent = X.saved;
  }
  const saveCard = patch => call('card.save', { id: X.v.id, ...patch }).then(setView);
  /** La toma quedó guardada: empieza la edición. */
  async function recorded() { setView(await call('recorded', { id: X.v.id })); S.pending = []; go('publicar'); toast('Toma guardada. Ya puedes descansar: el video se está editando.'); }
  async function change(id, action, data) { X.busy = id; paint(); try { const v = await call(action, { id: X.v.id, beatId: id, ...data }); if (v) setView(v); } finally { X.busy = ''; paint(); } }

  async function onClick(b) {
    const a = b.dataset.sm, v = X.v;
    if (a === 'create') { const t = q('#sm-title'); if (!t.value.trim()) { t.focus(); throw Error('Escribe de qué trata el video'); } return open((await call('create', { title: t.value })).view.id); }
    if (a === 'open') return open(b.dataset.id);
    if (a === 'remove') { if (!confirm('¿Eliminar «' + b.dataset.title + '» con su grabación? No se puede deshacer. Lo que ya esté en YouTube no cambia.')) return; await call('remove', { id: b.dataset.id }); return goHome(); }
    if (a === 'home') { if (D.recorder.busy()) throw Error('Termina la grabación antes de salir'); if (X.step === 'guion') await saveNow(); return goHome(); }
    if (a === 'connect') { X.connect = !X.connect; return D.render(); }
    if (a === 'connect-go') { toast('Autoriza tu canal en la ventana de Google…'); X.youtube = await D.call('youtube.connect', { clientId: q('#sm-client').value, clientSecret: q('#sm-secret').value }); if (X.home) X.home.youtube = X.youtube; X.connect = false; D.render(); return toast('Canal conectado'); }
    if (a === 'whisper') { b.disabled = true; b.textContent = 'Instalando…'; toast('Descargando Whisper. Es una sola vez y tarda unos minutos.'); await D.call('whisper.install', { model: 'small' }); X.home = await call('home'); if (!X.v) D.render(); return toast('Whisper instalado: ya tienes subtítulos'); }
    if (a === 'ai') { document.querySelector('#sidebar .nav[data-action="settings"]')?.click(); return; }
    if (a === 'step') { if (D.recorder.busy()) throw Error('Termina la grabación primero'); if (X.step === 'guion') await saveNow(); if (b.dataset.step === 'grabar') { if (v.take && v.stage !== 'grabar') return rerecord(); return toRecord(); } if (X.step === 'grabar') await D.recorder.close(); return go(b.dataset.step); }
    if (a === 'paste') { const t = q('#sm-text'), text = await call('script.paste'); if (!text.trim()) throw Error('No hay texto copiado'); if (t.value.trim() && !confirm('¿Reemplazar el guion actual por el texto copiado?')) return; t.value = text; await saveNow(); t.value = X.v.text; return; }
    if (a === 'prompt') { await call('script.prompt', { topic: q('#sm-name').value }); return toast('Instrucciones copiadas. Pégalas en tu IA y trae el guion.'); }
    if (a === 'to-record') { await saveNow(); return toRecord(); }
    if (a === 'rerecord') return rerecord();
    if (a === 'take-use') { await D.recorder.close(); const r = await D.call('take.inspect', { id: v.id, takeId: b.dataset.id }); if (!r.ok) throw Error('Esa toma no se puede usar'); await D.call('take.commit', { id: v.id, takeId: b.dataset.id }); return recorded(); }
    if (a === 'take-drop') { await D.call('take.discard', { id: v.id, takeId: b.dataset.id }); S.pending = S.pending.filter(t => t.id !== b.dataset.id); b.closest('.dl-recover-item')?.remove(); return; }
    if (a === 'stop') { setView(await call('stop', { id: v.id })); return paint(); }
    if (a === 'retry' || a === 'update') { setView(await call(a, { id: v.id })); return paint(); }
    if (a === 'beat') { X.beat = X.beat === b.dataset.id ? null : b.dataset.id; paint(); q('#sm-beat')?.scrollIntoView({ block: 'nearest' }); return; }
    if (a === 'img-other') return change(X.beat, 'image.other'); if (a === 'img-paste') return change(X.beat, 'image.paste'); if (a === 'img-file') return change(X.beat, 'image.file'); if (a === 'img-camera') return change(X.beat, 'image.camera'); if (a === 'img-ok') return change(X.beat, 'image.ok');
    if (a === 'img-play') { const x = q('#sm-video'), beat = v.beats.find(z => z.id === X.beat); if (x && beat) { x.currentTime = Math.max(0, beat.at - 0.5); x.play().catch(() => {}); x.scrollIntoView({ behavior: 'smooth', block: 'center' }); } return; }
    if (a === 'music') { setView(await call('music.set', { id: v.id, level: b.dataset.level, enabled: true })); return paint(); }
    if (a === 'music-off') { setView(await call('music.set', { id: v.id, enabled: false })); return paint(); }
    if (a === 'remix') { setView(await call('music.set', { id: v.id, remix: true, enabled: true })); paint(); return toast('Pulsa «Actualizar video» para escuchar la música nueva'); }
    if (a === 'title') { await saveCard({ title: b.dataset.title }); return paint(); }
    if (a === 'thumb') { await saveCard({ thumb: b.dataset.thumb }); return paint(); }
    if (a === 'thumbs') { b.disabled = true; b.textContent = 'Haciendo…'; setView(await call('card.thumbs', { id: v.id, text: q('#sm-thumb-text').value })); return paint(); }
    if (a === 'thumb-own') { const r = await call('card.own', { id: v.id }); if (r) { setView(r); paint(); } return; }
    if (a === 'when') { X.when = b.dataset.when; return paint(); }
    if (a === 'publish') return publish();
    if (a === 'yt') return D.call('youtube.open', { url: b.dataset.url });
    if (a === 'folder') return D.call('open.export', { id: v.id, file: v.video.file });
  }
  async function toRecord() { S.project = await D.call('get', { id: X.v.id }); S.sectionId = S.project.sections[0]?.id || null; if (!S.sectionId) throw Error('Pega primero tu guion'); S.pending = await D.call('take.pending', { id: X.v.id }).catch(() => []); call('images.start', { id: X.v.id }).then(setView).catch(() => {}); go('grabar'); }
  async function rerecord() { if (!confirm('¿Grabar otra toma? La actual se conserva hasta que uses la nueva.')) return; const o = await call('rerecord', { id: X.v.id }); X.v = o.view; return toRecord(); }
  async function publish() {
    await Promise.all([q('#sm-yt-title') && saveCard({ title: q('#sm-yt-title').value, description: q('#sm-desc').value, comment: q('#sm-comment').value })]);
    const now = X.when === 'ahora'; if (now && !confirm('El video saldrá en público en tu canal. ¿Publicarlo ahora?')) return;
    X.upload = { percent: 0, message: 'Empezando la subida' }; paint();
    try { const r = await call('publish', { id: X.v.id, mode: X.when, when: now ? null : X.custom || X.slot }); X.upload = null; X.custom = ''; setView(r.view); paint(); toast(now ? 'Publicado en YouTube' : 'Programado en YouTube'); } catch (e) { X.upload = null; paint(); throw e; }
  }

  document.addEventListener('click', e => { if (!active()) return; const b = e.target.closest('[data-sm]'); if (!b || !view().contains(b) || b.disabled) return; onClick(b).catch(error => toast(error.message, true)); });
  document.addEventListener('keydown', e => { if (active() && e.key === 'Enter' && e.target.id === 'sm-title') { e.preventDefault(); q('[data-sm="create"]').click(); } });
  document.addEventListener('input', e => { if (!active() || !['sm-text', 'sm-name'].includes(e.target.id)) return; X.saved = 'Guardando…'; const s = q('#sm-saved'); if (s) s.textContent = X.saved; clearTimeout(timer); timer = setTimeout(() => saveNow().catch(error => toast(error.message, true)), 700); });
  document.addEventListener('change', e => {
    if (!active()) return; const t = e.target, run = p => p.catch(error => toast(error.message, true));
    if (t.id === 'sm-hour' || t.id === 'sm-voice') return run(call('settings.save', { [t.id === 'sm-hour' ? 'hour' : 'voice']: t.value }).then(s => { X.settings = X.home.settings = s; toast('Guardado'); }));
    if (t.id === 'sm-yt-title') return run(saveCard({ title: t.value })); if (t.id === 'sm-desc') return run(saveCard({ description: t.value })); if (t.id === 'sm-comment') return run(saveCard({ comment: t.value }));
    if (t.id === 'sm-when' && t.value) { X.custom = new Date(t.value).toISOString(); return paint(); }
  });
  window.studio?.onDirectProgress?.(d => {
    if (!active()) return;
    if (d.kind === 'youtube' && X.upload && X.v?.id === d.id) { X.upload = { percent: d.percent || 0, message: d.message || '' }; const bar = q('.sm-send .dl-progress span'), text = q('.sm-send .dl-progress + small'); if (bar) bar.style.width = X.upload.percent + '%'; if (text) text.textContent = X.upload.message; return; }
    if (d.kind !== 'semi') return;
    if (!X.v) { if (d.type === 'view') call('home').then(h => { X.home = h; if (active() && !X.v && !editingText()) D.render(); }).catch(() => {}); return; }
    if (d.id !== X.v.id) return;
    if (d.type === 'notice') return toast(d.message, true);
    if (d.type === 'job') { const had = Boolean(X.v.job); X.v.job = { step: d.step, percent: d.percent, message: d.message }; const box = q('#sm-job'); if (X.step === 'publicar' && (!had || !box)) paint(); else if (box) box.outerHTML = jobHtml(); return; }
    if (d.type === 'images') { X.v.images = d.images; X.v.beats = d.beats; const s = q('#sm-images'); if (s) s.textContent = imagesText(X.v); const row = q('#sm-strip'); if (row && !X.busy) { const at = q('.sm-beats').scrollLeft; row.outerHTML = strip(); q('.sm-beats').scrollLeft = at; } return; }
    if (d.type === 'view') { setView(d.view); if (X.step === 'publicar' && !editingText()) paint(); if (d.done) toast(d.view.video ? 'Tu video está listo' : ''); }
  });
  window.Semi = { enter, html, after, recorded, call, state: X };
})();
