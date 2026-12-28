'use strict';
/**
 * Apartado 3 · Once Records — Videos largos directos.
 * Interfaz independiente: vive en #direct-view y no toca las vistas de
 * Shorts (apartado 1) ni de compilaciones (apartado 2).
 */
(function () {
  const L = window.DirectLayout;
  const S = {
    active: false, page: 'home', tab: 'guion', projects: [], storage: null, paths: null, project: null, sectionId: null,
    saving: '', progress: null, preview: null, proposal: null, search: null, entities: null, youtube: null, catalog: null, whisper: null,
    pending: [], segmentId: null, time: 0, exportBusy: false, uploadBusy: false, renderHistory: [], renderClock: null
  };
  // Sin transcripción (por defecto) no hay pestaña de subtítulos.
  // Pasos numerados (la IA del editor no es un paso: va aparte, a la derecha).
  const tabs = () => TABS.filter(([id]) => id !== 'subtitulos' || S.project?.settings?.autopilot?.transcribe || S.tab === 'subtitulos')
    .map(([id, text], i) => [id, id === 'ia' ? text : (i + 1) + ' · ' + text.replace(/^\d+ · /, '')]);
  /** Estado corto de cada paso («3/3», «MP4 listo»…) y si está completo. */
  function stepStatus(id) {
    const p = S.project, all = p.sections.length, rec = p.sections.filter(s => s.take).length;
    const appr = p.sections.filter(s => s.take && s.steps?.limpiar && s.steps?.imagenes && s.steps?.extras).length;
    if (id === 'guion') return all ? { text: all + (all === 1 ? ' parte' : ' partes'), done: true } : { text: 'vacío', done: false };
    if (id === 'grabacion') return { text: rec + '/' + all, done: all > 0 && rec === all };
    if (id === 'corte') { const cut = p.sections.filter(s => s.take && s.steps?.limpiar).length; return { text: cut + '/' + all, done: all > 0 && cut === all }; }
    if (id === 'imagenes') { const ok = p.sections.filter(s => s.take && s.steps?.imagenes).length; return { text: p.images.length ? p.images.filter(i => i.kind !== 'video' && p.sections.some(s => s.layouts.some(l => l.imageId === i.id))).length + ' fotos' : '', done: all > 0 && ok === all }; }
    if (id === 'edicion') return { text: appr + '/' + rec + ' ✓', done: rec > 0 && appr === rec };
    if (id === 'exportar') { const last = (p.exports || []).filter(e => e.quality === 'final').map(e => e.at || e.createdAt || '').sort().at(-1), fin = (p.exports || []).some(e => e.quality === 'final');
      // Si reabriste o volviste a aprobar algo después de exportar, ese MP4 ya no es tu última versión.
      const touched = p.sections.some(s => !s.approved || Object.values(s.steps || {}).some(x => x?.at && last && x.at > last));
      return { text: !fin ? '' : touched ? 'MP4 anterior' : 'MP4 listo', done: fin && !touched }; }
    return { text: '', done: false };
  }
  const TABS = [['guion', '1 · Guion'], ['grabacion', '2 · Grabación'], ['corte', '3 · Corte'], ['imagenes', '4 · Imágenes'], ['edicion', '5 · Edición'], ['subtitulos', '6 · Subtítulos'], ['exportar', '7 · Exportar'], ['ia', '🧠 IA del editor']];
  const MOODS = { auto: 'Automática según el contenido', epica: 'Épica', emotiva: 'Emotiva', tension: 'Tensión', ambiental: 'Ambiental deportiva', ninguna: 'Sin música' };
  const SOUND_NAMES = { ninguno: 'Sin sonido', impacto: 'Impacto', whoosh: 'Transición (whoosh)', estadio: 'Sonido de estadio', multitud: 'Multitud que celebra', cinematico: 'Efecto cinematográfico', musica: 'Música deportiva breve' };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const view = () => document.getElementById('direct-view');
  const q = selector => view()?.querySelector(selector);
  const toast = (message, error = false) => (typeof window.notice === 'function' ? window.notice(message, error) : console[error ? 'error' : 'log'](message));
  const clock = s => { const n = Math.max(0, Number(s) || 0); return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0'); };
  const btn = (action, label, cls = '', attrs = '') => '<button data-dl="' + action + '" class="' + cls + '" ' + attrs + '>' + label + '</button>';
  const fileUrl = (rel, project = S.project) => 'records://direct/file/' + encodeURIComponent(project.id) + '/' + rel.split('/').map(encodeURIComponent).join('/');

  async function call(action, data) {
    const response = await window.studio.call('direct:call', { action, data: data || {} });
    if (!response.ok) throw Error(response.error || 'Error desconocido');
    return response.data;
  }

  function section(id = S.sectionId) { return S.project?.sections.find(s => s.id === id) || null; }
  function label(s) { return s.intro ? 'Intro' : s.part ? s.part.label : String(s.number).padStart(2, '0'); }
  /** Lo siguiente por grabar: primero lo que viene después (1.1 → 1.2 → 1.3), luego lo que quedó atrás. */
  function nextPending(fromId = S.sectionId) {
    const list = S.project.sections;
    const at = list.findIndex(s => s.id === fromId);
    return list.slice(at + 1).find(s => !s.take) || list.find(s => !s.take) || null;
  }
  /** «PAPÁ Y MAMÁ» → «Papá y mamá» (los títulos en mayúsculas se leen mejor así). */
  function niceTitle(title) {
    const t = String(title || '').trim();
    const letters = t.replace(/[^\p{L}]/gu, '');
    if (!letters || letters !== letters.toUpperCase()) return t;
    const lower = t.toLocaleLowerCase('es');
    return lower.charAt(0).toLocaleUpperCase('es') + lower.slice(1);
  }
  /** Nombre visible: las subsecciones muestran su propio título («Los hermanos»). */
  function name(s) { return s.part ? (niceTitle(s.part.title) || 'Subsección ' + s.part.label) : s.title; }
  /** Nombre completo: «Wayne Rooney · 1.2 Los hermanos». */
  function fullName(s) { return s.part ? s.title + ' · ' + s.part.label + ' ' + name(s) : s.title; }
  /** Nombre corto: «1.2 Los hermanos» o el título de la sección. */
  function shortName(s) { return s.part ? s.part.label + ' ' + name(s) : s.title; }

  // ── Activación del apartado ────────────────────────────────────────────────
  async function activate(semi = false) {
    if (S.active && S.semi === semi) return;
    if (S.active) deactivate();
    // «Videos semilargos» comparte esta vista y la grabadora, con sus propias pantallas (semi.js).
    if (S.semi !== semi) { S.semi = semi; S.page = 'home'; S.project = null; S.sectionId = null; S.progress = null; }
    S.active = true;
    document.body.classList.add('direct-active');
    document.body.classList.toggle('semi-active', semi);
    document.getElementById('view').hidden = true;
    view().hidden = false;
    if (semi) return window.Semi.enter();
    if (S.page === 'home') await loadHome();
    render();
  }

  function deactivate() {
    if (!S.active) return;
    stopPrewarm();
    Recorder.close();
    window.DirectEditor?.stop();
    S.active = false;
    document.body.classList.remove('direct-active', 'semi-active');
    view().hidden = true;
    document.getElementById('view').hidden = false;
  }

  async function loadHome() {
    const data = await call('list');
    S.projects = data.projects;
    S.storage = data.storage;
    S.paths = data.paths || null;
    S.library = await call('library.list').catch(() => []);
    S.narrator = await call('narrator.preferences');
  }

  async function openProject(id, tab) {
    S.project = await call('get', { id });
    window.DirectReview?.resetSequence?.();
    S.narrator = await call('narrator.preferences');
    S.renderHistory = await call('render.history', { id }).catch(e => { toast(e.message, true); return []; });
    S.page = 'project';
    S.tab = tab || (S.project.sections.length ? (!S.project.sections.every(s => s.take) ? 'grabacion' : !S.project.sections.every(s => s.steps?.limpiar) ? 'corte' : S.project.sections.some(s => s.steps?.imagenes || s.visualSearch || s.layouts.some(l => l.imageId)) ? 'edicion' : 'imagenes') : 'guion');
    S.sectionId = S.project.sections.find(s => !s.take)?.id || S.project.sections[0]?.id || null;
    S.pending = await call('take.pending', { id }).catch(() => []);
    S.finalChapters = await call('chapters.get', {id}).catch(e=>{toast(e.message,true);return null;});
    S.proposal = S.search = S.entities = null;
    render();
  }

  function setProject(project) {
    S.project = project;
    if (!section()) S.sectionId = project.sections[0]?.id || null;
  }

  async function refresh() { setProject(await call('get', { id: S.project.id })); }

  // ── Vistas ────────────────────────────────────────────────────────────────
  function render() {
    if (!S.active || Recorder.busy() || Recorder.reviewing()) return;
    const root = view();
    if (S.semi) { root.innerHTML = window.Semi.html(); if (S.tab === 'grabacion' && S.project) Recorder.mountStage(); window.Semi.after(); return; }
    if (S.page === 'home') root.innerHTML = homePage();
    else root.innerHTML = projectPage();
    after();
    if (S.exportBusy) updateRenderClock();
  }

  function after() {
    if (S.page !== 'project') return;
    if (S.tab === 'grabacion') Recorder.mountStage();
    if (S.tab === 'imagenes') window.DirectReview?.mountImages(S, { call, render, toast });
    if (S.tab === 'edicion' || S.tab === 'corte') {
      if (S.fine && S.tab === 'edicion') window.DirectEditor?.mount(S, { call, refresh, render, toast, section });
      else window.DirectReview?.mount(S, { call, render, toast });
    }
    if (S.tab === 'guion') loadCards();
    // «Regrabar desde aquí» desde la edición: se abre la toma en ese segundo y se marca «Bueno hasta aquí».
    if (S.tab === 'grabacion' && S.resumeAt && S.resumeAt.sectionId === S.sectionId) {
      const at = S.resumeAt.at;
      S.resumeAt = null;
      const details = view().querySelector('details.dl-panel');
      const video = view().querySelector('#dl-active-video');
      if (details && video) {
        details.open = true;
        const go = () => { video.currentTime = Math.max(1, at); video.addEventListener('seeked', () => Recorder.mark('active').catch(e => toast(e.message, true)), { once: true }); };
        if (video.readyState >= 1) go(); else video.addEventListener('loadedmetadata', go, { once: true });
        toast('Activa la cámara y pulsa «● Grabar desde aquí»: se conserva lo anterior.');
      }
    }
  }

  function storagePanel() {
    const st = S.storage, p = S.paths;
    if (!st) return '';
    const gb = n => (n / 1073741824).toFixed(1).replace('.', ',') + ' GB';
    const paths = p ? '<details><summary>Rutas internas del sistema</summary><div class="dl-note" style="overflow-wrap:anywhere">' +
      '<p><b>Datos, caché Chromium y GPU</b><small>' + esc(p.userData || 'No disponible') + '</small></p>' +
      '<p><b>Temporales y procesos (TEMP/TMP)</b><small>' + esc(p.temp || 'No disponible') + '</small></p>' +
      '<p><b>Registros y volcados</b><small>' + esc(p.logs || 'No disponible') + ' · ' + esc(p.crashDumps || 'No disponible') + '</small></p></div></details>' +
      (p.allOnLibrary ? '<p class="dl-ok">✓ Datos de Electron, caché, GPU y temporales dentro de la biblioteca del disco D.</p>' :
        '<p class="dl-warn">Hay alguna ruta del sistema fuera de la biblioteca. Revisa las rutas anteriores.</p>') +
      (p.migration?.status === 'copied' ? '<p class="dl-note">La configuración anterior se migró. La carpeta original se conserva.</p>' :
        p.migration?.status === 'error' ? '<p class="dl-warn">No se pudo migrar la configuración anterior: ' + esc(p.migration.message || 'error de copia') + '. La carpeta original se conserva.</p>' : '') : '';
    return '<section class="dl-panel dl-storage"><div><strong>Almacenamiento local</strong><small>' + esc(st.root) + '</small></div>' +
      (st.free !== null ? '<div class="dl-meter"><span style="width:' + Math.min(100, 100 * (1 - st.free / st.total)).toFixed(1) + '%"></span></div><small>' + gb(st.free) + ' libres de ' + gb(st.total) + '</small>' : '') +
      (st.low ? '<p class="dl-warn">Queda poco espacio. Cada minuto de grabación ocupa unos 50 MB.</p>' : '') +
      paths +
      '<p class="dl-note">Las grabaciones se guardan en el disco del equipo, no en los datos del navegador. Desinstalar o actualizar la aplicación no las borra; eliminar esa carpeta sí. Usa «Copia de seguridad» para llevar un proyecto a otro disco.</p></section>';
  }

  function homePage() {
    const cards = S.projects.map(p => {
      const pr = p.progress;
      const chips = [['Guion', pr.total > 0], ['Grabado ' + pr.recorded + '/' + pr.total, pr.total > 0 && pr.recorded === pr.total], ['Editado', pr.total > 0 && pr.edited === pr.total], ['Exportado', pr.exported]];
      return '<article class="dl-card"><div class="dl-card-head"><span class="dl-badge">' + pr.percent + '%</span><small>' + new Date(p.updatedAt).toLocaleString('es-EC') + '</small></div>' +
        '<h3>' + esc(p.title) + '</h3><div class="dl-progress"><span style="width:' + pr.percent + '%"></span></div>' +
        '<div class="dl-chips">' + chips.map(([text, ok]) => '<span class="dl-chip ' + (ok ? 'ok' : '') + '">' + (ok ? '✓ ' : '') + esc(text) + '</span>').join('') + '</div>' +
        '<small>' + pr.total + ' secciones · ' + clock(pr.duration) + ' grabados' + (p.youtube ? ' · en YouTube' : '') + '</small>' +
        '<div class="dl-row">' + btn('open', 'Abrir', '', 'data-id="' + esc(p.id) + '"') + btn('rename', 'Renombrar', 'secondary', 'data-id="' + esc(p.id) + '"') +
        btn('backup', 'Copia de seguridad', 'secondary', 'data-id="' + esc(p.id) + '"') + btn('delete', 'Eliminar', 'danger', 'data-id="' + esc(p.id) + '"') + '</div></article>';
    }).join('');
    return '<div class="dl-shell"><header class="dl-hero"><div><span class="dl-kicker">ONCE RECORDS · ESTUDIO</span><h1>Videos largos directos</h1>' +
      '<p>Graba tu narración por secciones con teleprompter y conviértela en una producción deportiva 16:9 para YouTube.</p></div>' +
      '<div class="dl-row">' + btn('new', '＋ Nuevo proyecto') + btn('restore', 'Restaurar copia', 'secondary') + '</div></header>' +
      '<section class="dl-panel dl-new" id="dl-new" hidden><label>Título del proyecto<input id="dl-new-title" maxlength="120" placeholder="Harry Kane: la historia completa"></label>' + btn('create', 'Crear proyecto') + '</section>' +
      (cards ? '<div class="dl-grid">' + cards + '</div>' : '<div class="dl-empty"><h2>Tu primer video largo empieza aquí</h2><p>Crea un proyecto, sube tu guion de Once Records y graba sección por sección.</p>' + btn('new', 'Empezar un proyecto') + '</div>') +
      '<section class="dl-panel">' + narratorSettings() + '</section>' + libraryPanel() + storagePanel() + '</div>';
  }

  function libraryPanel() {
    const items = S.library || [];
    return '<section class="dl-panel"><div class="dl-row between"><div><h2>Biblioteca de fotos</h2><p class="dl-note">Fotos que el piloto automático reutiliza cuando un guion menciona a alguien. Etiqueta cada foto con el jugador, club o estadio que muestra (separados por comas). Las imágenes que descargas o etiquetas en un proyecto también se guardan aquí.</p></div>' +
      '<div class="dl-row"><input id="dl-lib-tags" placeholder="Etiquetas: Harry Kane, Bayern">' + btn('lib-add', 'Añadir fotos') + '</div></div>' +
      (items.length ? '<div class="dl-library">' + items.slice().reverse().map(i => '<figure><img src="records://direct/photo/' + esc(i.file) + '" alt="" loading="lazy"><figcaption><input data-lib-tags="' + esc(i.id) + '" value="' + esc(i.tags.join(', ')) + '" placeholder="Sin etiquetas" aria-label="Etiquetas">' +
        '<small>' + esc(i.source?.license || '') + (i.uses ? ' · usada ' + i.uses + ' vez/veces' : '') + '</small></figcaption>' + btn('lib-remove', '✕', 'danger', 'data-id="' + esc(i.id) + '" title="Quitar"') + '</figure>').join('') + '</div>' :
        '<p class="dl-note">Aún no hay fotos. Añade tus fotos de jugadores para que se usen solas.</p>') + '</section>';
  }

  function projectHeader() {
    const p = S.project;
    const recorded = p.sections.filter(s => s.take).length;
    return '<header class="dl-top"><div class="dl-row">' + btn('home', '← Proyectos', 'secondary') + '<div><span class="dl-kicker">VIDEOS LARGOS DIRECTOS</span><h1>' + esc(p.title) + '</h1></div></div>' +
      '<div class="dl-top-meta"><span>' + p.sections.length + ' secciones · ' + recorded + ' grabadas · ' + clock(p.sections.reduce((n, s) => n + (s.take?.duration || 0), 0)) + '</span>' +
      '<span class="dl-save" id="dl-save">' + esc(S.saving || 'Guardado automáticamente') + '</span></div></header>' +
      '<nav class="dl-tabs" aria-label="Pasos del video">' + tabs().map(([id, text]) => {
        const st = stepStatus(id);
        return '<button data-dl="tab" data-tab="' + id + '" class="' + [S.tab === id ? 'active' : '', st.done ? 'done' : '', id === 'ia' ? 'dl-tab-side' : ''].join(' ').trim() + '"' +
          (st.text ? ' data-status="' + esc(st.text) + '"' : '') + (S.tab === id ? ' aria-current="step"' : '') + '>' + text + '</button>';
      }).join('') + '</nav>' + (S.tab === 'grabacion' || S.tab === 'guion' ? pilotBar() : '');
  }

  /** Avisos técnicos del piloto, en palabras claras. */
  const friendly = n => /fetch failed|ENOTFOUND|ECONN|network/i.test(n) ? 'Sin conexión: no se pudieron buscar imágenes en internet' : n;

  function pilotBar() {
    const a = S.project.settings.autopilot;
    // La edición es a mano: sin piloto encendido no se muestra nada.
    if (!a.enabled) return '';
    const done = S.project.sections.filter(s => s.auto?.state === 'listo').length;
    const working = S.project.sections.find(s => s.auto?.state === 'trabajando');
    const notes = [...new Set(S.project.sections.flatMap(s => s.auto?.notes || []).map(friendly))].slice(0, 4);
    return '<section class="dl-pilot on" title="Al guardar cada toma: corta silencios, busca imágenes, compone y añade llamados a la acción. El video se une al pulsar «Exportar».">' +
      '<strong>⚡ Piloto automático</strong><span>' + done + '/' + S.project.sections.length + ' partes listas' + (working ? ' · trabajando en «' + esc(working.title) + '»' : '') + '</span>' +
      (notes.length ? '<details class="dl-pilot-notes"><summary>' + notes.length + (notes.length === 1 ? ' aviso' : ' avisos') + '</summary>' + notes.map(n => '<small>' + esc(n) + '</small>').join('') + '</details>' : '') +
      '<span class="dl-pilot-btns">' + btn('pilot-run', 'Procesar ahora', 'secondary', S.project.sections.some(s => s.take) ? '' : 'disabled') + btn('pilot-settings', 'Configurar', 'secondary') + '</span></section>';
  }

  function pilotSettings() {
    const st = S.project.settings;
    const check = (id, value, label) => '<label class="dl-check"><input type="checkbox" id="' + id + '" ' + (value ? 'checked' : '') + '> ' + label + '</label>';
    const root = modal('<h2>Piloto automático</h2>' +
      check('ps-enabled', st.autopilot.enabled, 'Procesar cada toma al guardarla') +
      check('ps-cuts', st.autopilot.cuts, 'Cortar silencios (se detectan por el sonido)') +
      check('ps-transcribe', st.autopilot.transcribe, 'Transcribir con Whisper (opcional: subtítulos y quitar frases repetidas)') +
      '<p class="dl-note">Imágenes: exclusivamente mediante el prompt y ZIP de cada subsección.</p>' +
      '<p class="dl-note">El piloto nunca une ni exporta el video: eso se hace al final, cuando pulses «Exportar».</p>' +
      '<h3>Grabación</h3>' + check('ps-autostop', st.recording.autoStop, 'Detener sola al terminar el texto y dejar de hablar (siempre pasa a revisión; nunca graba lo siguiente sin que pulses «Grabar»)') +
      '<h3>Llamados a la acción</h3>' + check('ps-cta', st.cta.enabled, 'Mostrar «Suscríbete», «Dale like» y la pregunta para comentar') +
      check('ps-reminders', st.cta.reminders, 'Recordatorios automáticos hacia el minuto 1:30 y al final') +
      check('ps-endscreen', st.cta.endscreen, 'Pantalla final con espacio para los elementos de YouTube') +
      '<label class="dl-field">Duración de la pantalla final (5–20 s)<input type="number" id="ps-end-dur" min="5" max="20" value="' + st.cta.endscreenDuration + '"></label>' +
      '<label class="dl-field">Fondo de la pantalla final<select id="ps-end-image"><option value="auto"' + ((st.cta.endscreenImage || 'auto') === 'auto' ? ' selected' : '') + '>La mejor foto del video (automático)</option><option value="estadio"' + (st.cta.endscreenImage === 'estadio' ? ' selected' : '') + '>Estadio (sin foto)</option>' +
        S.project.images.filter(i => DirectLayout.visualSelectable(i,S.project) && i.source?.provider !== 'tarjeta' && !i.source?.stat).slice(-30).map(i => '<option value="' + esc(i.id) + '"' + (st.cta.endscreenImage === i.id ? ' selected' : '') + '>Foto · ' + esc(i.name || i.id).slice(0, 60) + '</option>').join('') + '</select></label>' +
      '<h3>Voz</h3><label class="dl-field">Limpieza de voz<select id="ps-voice">' + [['natural', 'Natural (limpieza con IA)'], ['locutor', 'Locutor de radio'], ['podcast', 'Podcast'], ['limpia', 'Solo reducir ruido'], ['exterior', 'Exterior'], ['original', 'Sin procesar']]
        .map(([k, v]) => '<option value="' + k + '"' + (st.voice.profile === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<div class="dl-row"><button id="ps-save">Guardar</button><button class="secondary" id="dl-modal-close">Cancelar</button></div>');
    root.querySelector('#dl-modal-close').onclick = closeModal;
    root.querySelector('#ps-save').onclick = async () => {
      const v = id => root.querySelector('#' + id);
      try {
        setProject(await call('settings.save', { id: S.project.id, settings: {
          autopilot: { enabled: v('ps-enabled').checked, cuts: v('ps-cuts').checked, transcribe: v('ps-transcribe').checked, images: false, export: false, publish: false },
          recording: { continuous: false, autoStop: v('ps-autostop').checked },
          cta: { enabled: v('ps-cta').checked, reminders: v('ps-reminders').checked, endscreen: v('ps-endscreen').checked, endscreenDuration: Number(v('ps-end-dur').value), endscreenImage: v('ps-end-image').value },
          voice: { profile: v('ps-voice').value } } }));
        closeModal(); render(); toast('Piloto automático guardado');
      } catch (e) { toast(e.message, true); }
    };
  }

  function projectPage() {
    // Edición sencilla (revisión en 5 pasos) o, si se pide, el editor detallado («Ajuste fino»).
    const editing = () => S.fine && S.tab === 'edicion' ? '<div class="dl-row"><button class="rv-link" data-dl="rv-back">← Volver a la edición sencilla</button></div>' + (window.DirectEditor ? window.DirectEditor.html(S) : '') : (window.DirectReview ? window.DirectReview.html(S) : '');
    const body = { guion: scriptTab, grabacion: recordTab, corte: editing, imagenes: () => window.DirectReview?.imagesPage(S) || '', edicion: editing, subtitulos: subtitlesTab, exportar: exportTab, ia: aiTab }[S.tab]();
    return '<div class="dl-shell">' + projectHeader() + body + progressPanel() + '</div>';
  }

  const renderTime = seconds => {
    if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return 'Calculando…';
    const n = Math.max(0, Math.floor(Number(seconds)));
    return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(x => String(x).padStart(2, '0')).join(':');
  };
  const renderLabels = { completed: 'Renderizado completado', error: 'Error de renderizado', cancelled: 'Renderizado cancelado', interrupted: 'Renderizado interrumpido', running: 'En curso' };
  const renderMode = () => {
    let mode=S.renderMode;
    if(!mode)try{mode=localStorage.getItem('records-render-mode')}catch{}
    return ['auto','fast','nvidia','quality','safe'].includes(mode)?mode:'auto';
  };
  function saveRenderMode(){
    S.renderMode=q('#dl-render-mode')?.value||renderMode();
    try{localStorage.setItem('records-render-mode',S.renderMode)}catch{}
  }
  function warmEnabled(){try{return localStorage.getItem('records-render-warm')!=='0'}catch{return true}}
  let warmBusy=false,warmSectionId=null,lastInput=Date.now(),warmLabel='',warmSeen=new Set();
  function stopPrewarm(){
    lastInput=Date.now();
    if(warmBusy)call('render.prewarm.cancel').catch(()=>{});
  }
  for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{lastInput=Date.now();if(warmBusy)stopPrewarm();},true);
  async function idlePrewarm(){
    if(!warmEnabled()||warmBusy||!S.active||S.page!=='project'||!['corte','imagenes','edicion','exportar'].includes(S.tab)||S.exportBusy||S.uploadBusy||S.progress||Recorder.busy()||Recorder.reviewing()||Date.now()-lastInput<20000)return;
    if(Array.from(view().querySelectorAll('video,audio')).some(el=>!el.paused&&!el.ended))return;
    const project=S.project;
    if(!project?.sections.every(s=>s.take))return;
    const candidate=project.sections.find(s=>s.approved&&s.take?.master&&!warmSeen.has(project.id+':'+s.id+':'+s.approved.at+':'+renderMode()));
    if(!candidate)return;
    const key=project.id+':'+candidate.id+':'+candidate.approved.at+':'+renderMode();
    warmBusy=true;warmSectionId=candidate.id;warmLabel='Preparando '+candidate.title;
    try{
      const r=await call('render.prewarm',{id:project.id,sectionId:candidate.id,mode:renderMode()});
      if(r.status==='completed'||r.status==='skipped'||r.status==='error')warmSeen.add(key);
      warmLabel=r.status==='completed'?'Tramos preparados: '+(r.cached+r.rendered):r.status==='error'?'Preparación no completada':r.status==='cancelled'?'Preparación pausada':'';
    }catch{warmLabel='Preparación no completada';}
    finally{warmBusy=false;warmSectionId=null;lastInput=Date.now();}
  }
  setInterval(()=>idlePrewarm().catch(()=>{}),5000);
  function startRenderClock(kind) {
    const now = Date.now();
    S.renderClock = { started: now, received: now, elapsedSeconds: 0, lastAdvanceSeconds: 0, etaSeconds: null, speed: null, percent: 0 };
    S.progress = { kind, percent: 0, message: 'Preparando la exportación' };
  }
  function updateRenderClock() {
    const c = S.renderClock, panel = q('.dl-render-metrics');
    if (!c || !panel) return;
    const drift = Math.max(0, (Date.now() - c.received) / 1000);
    const elapsed = c.elapsedSeconds + drift, idle = c.lastAdvanceSeconds + drift;
    const slow = idle >= 30, stalled = idle >= 120;
    // No descontar tiempo de la estimación si no se confirma avance.
    const remaining = c.etaSeconds === null || slow || c.retrying ? null : c.etaSeconds;
    const set = (id, value) => { const el = panel.querySelector('[data-clock="' + id + '"]'); if (el) el.textContent = value; };
    set('elapsed', renderTime(elapsed));
    set('remaining', remaining === null ? (slow ? 'Sin avance' : 'Calculando…') : renderTime(remaining));
    set('remaining-label',c.etaScope==='phase'?'Tiempo restante de esta etapa':'Tiempo restante estimado');
    set('total', remaining === null || c.etaScope==='phase' ? '—' : renderTime(elapsed + remaining));
    set('speed', c.speed === null || slow ? '—' : c.speed.toFixed(2).replace('.', ',') + '×');
    set('last', renderTime(idle));
    set('percent', Math.floor(c.percent) + '%');
    set('engine', c.engine || 'Detectando…');
    set('scheduler', c.schedulerNote || 'Cola continua');
    set('diagnostics',(c.diagnostics||[]).join('\n')||'Sin resultados todavía');
    set('workers', c.workers == null ? '—' : String(c.workers)+(c.targetWorkers!=null?' / '+c.targetWorkers:''));
    set('cached', c.cached == null ? '—' : String(c.cached));
    set('resources', (c.cpuPercent == null ? 'CPU —' : 'CPU '+c.cpuPercent+'%')+' · '+(c.ramPercent == null?'RAM —':'RAM '+c.ramPercent+'%')+' · '+(c.diskFreeBytes == null?'Disco —':(c.diskFreeBytes/1024**3).toFixed(1)+' GB libres'));
    set('state', c.retrying ? 'Reintentando en modo seguro' : stalled ? 'Sin avance confirmado · revisa el proceso' : slow ? 'Renderizado lento · esperando avance' : 'Procesando');
    panel.dataset.state = stalled ? 'stalled' : slow || c.retrying ? 'slow' : 'normal';
  }
  setInterval(() => { if (S.active && S.exportBusy) updateRenderClock(); }, 1000);
  function progressPanel() {
    const pr = S.progress;
    if (!pr) return '';
    const exporting = pr.kind === 'export' || pr.kind === 'formats';
    return '<div class="dl-progress-float" role="status"><strong>' + esc(pr.message || 'Procesando…') + '</strong><div class="dl-progress"><span style="width:' + Math.max(0, Math.min(100, Number(pr.percent) || 0)) + '%"></span></div>' +
      (exporting ? '<div class="dl-render-metrics" data-state="normal"><div class="dl-render-metric-head"><span>Progreso general</span><b data-clock="percent">0%</b></div><div class="dl-render-grid"><div><small>Tiempo transcurrido</small><b data-clock="elapsed">00:00:00</b></div><div><small data-clock="remaining-label">Tiempo restante estimado</small><b data-clock="remaining">Calculando…</b></div><div><small>Tiempo total estimado</small><b data-clock="total">—</b></div><div><small>Velocidad de renderizado</small><b data-clock="speed">—</b></div></div><div class="dl-render-engine"><span>Motor: <b data-clock="engine">Detectando…</b></span><span>Procesos: <b data-clock="workers">—</b> · Reutilizados: <b data-clock="cached">—</b></span><small data-clock="scheduler">Cola continua</small><small data-clock="resources">CPU — · RAM — · Disco —</small><details><summary>Diagnóstico del motor</summary><pre data-clock="diagnostics" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:120px;overflow:auto">Sin resultados todavía</pre></details></div><div class="dl-render-state"><span data-clock="state">Procesando</span><small>Último avance: <span data-clock="last">00:00:00</span></small></div></div>' + btn('export-cancel', 'Cancelar renderizado', 'danger') : '') + '</div>';
  }
  function renderResultHtml() {
    const row = S.renderHistory.find(r => r.status !== 'running' && !r.dismissed);
    if (!row) return '';
    const label = renderLabels[row.status] || 'Resultado de renderizado';
    return '<div class="dl-render-result" data-result="' + esc(row.status) + '" role="alert"><div class="dl-row between"><h3>' + esc(label) + '</h3>' + btn('render-dismiss','Cerrar aviso','secondary','data-job="' + esc(row.id) + '"') + '</div><strong>' + esc(row.title) + ' · ' + esc(row.format) + '</strong><p>Tiempo empleado: ' + renderTime(row.elapsedSeconds) + ' · ' + esc(new Date(row.endedAt || row.updatedAt).toLocaleString('es-EC')) + '</p>' +
      (row.error ? '<p class="dl-render-error">' + esc(row.error) + '</p>' : '') + (row.diagnostics?.length ? '<details><summary>Diagnóstico del motor</summary><pre class="dl-render-error">' + esc(row.diagnostics.join('\n')) + '</pre></details>' : '') +
      (row.status === 'completed' ? (row.files || []).map(f => '<div class="dl-row wrap"><small>' + esc(f.format) + ' · ' + (f.width || '') + ' × ' + (f.height || '') + '</small>' + btn('render-play','Reproducir','secondary','data-file="' + esc(f.file) + '"') + btn('export-show','Abrir carpeta','secondary','data-file="' + esc(f.file) + '"') + '</div>').join('') : '<p class="dl-note">Las tomas originales se conservan. Puedes volver a exportar.</p>') + '</div>';
  }
  function renderHistoryHtml() {
    const rows = S.renderHistory;
    return '<details class="dl-panel dl-render-history"><summary>Historial de renderizados (' + rows.length + ')</summary>' + (rows.length ? rows.map(r => '<div class="dl-render-record"><div class="dl-row between"><b>' + esc(r.format) + '</b><span data-result="' + esc(r.status) + '">' + esc(renderLabels[r.status] || r.status) + '</span></div><small>' + esc(new Date(r.startedAt).toLocaleString('es-EC')) + ' · ' + renderTime(r.elapsedSeconds) + '</small>' + (r.error ? '<p class="dl-render-error">' + esc(r.error) + '</p>' : '') + (r.files || []).map(f => '<div class="dl-row wrap">' + btn('render-play','Reproducir','secondary','data-file="' + esc(f.file) + '"') + btn('export-show','Abrir carpeta','secondary','data-file="' + esc(f.file) + '"') + '</div>').join('') + '</div>').join('') : '<p class="dl-note">Aquí aparecerán los nuevos intentos. Las exportaciones anteriores siguen en el reproductor de abajo.</p>') + '</details>';
  }
  async function reloadRenderHistory(id) {
    const rows = await call('render.history', { id });
    if (S.project?.id === id) S.renderHistory = rows;
  }

  function sectionList(selectable = true) {
    return '<ol class="dl-sections">' + S.project.sections.map(s => groupHead(s) + '<li class="' + (s.id === S.sectionId ? 'active' : '') + (s.part ? ' dl-subpart' : '') + '">' +
      '<button data-dl="select" data-id="' + esc(s.id) + '" ' + (selectable ? '' : 'disabled') + '><span class="dl-num">' + label(s) + '</span><span class="dl-sec-title">' + esc(name(s)) + '</span>' +
      '<span class="dl-sec-state ' + (s.take ? 'ok' : '') + '">' + (s.take ? '● ' + clock(s.take.duration) + autoChip(s) : 'Sin grabar') + '</span></button></li>').join('') + '</ol>';
  }

  /** Encabezado de una sección con subsecciones, encima de la primera. */
  function groupHead(s) {
    if (!s.part || s.part.index > 0) return '';
    const parts = S.project.sections.filter(x => x.part?.group === s.part.group);
    const done = parts.filter(x => x.take).length;
    return '<li class="dl-group"><span class="dl-num">' + String(s.number).padStart(2, '0') + '</span> ' + esc(s.title) + ' <small>' + done + '/' + parts.length + ' subsecciones · se unen al exportar</small></li>';
  }

  function autoChip(s) {
    const state = s.auto?.state;
    return state === 'listo' ? ' · ⚡ lista' : state === 'trabajando' ? ' · ⚡ procesando…' : state === 'error' ? ' · ⚠ revisar' : '';
  }

  // ── Cartela de transición en la pestaña Guion ─────────────────────────────
  function photoOptions(selected) {
    const photos = S.project.images.filter(i => DirectLayout.visualSelectable(i,S.project)&&!i.source?.stat);
    return '<option value="auto"' + (selected === 'auto' ? ' selected' : '') + '>Automático: primera foto de la sección</option>' +
      '<option value="none"' + (selected === 'none' ? ' selected' : '') + '>Solo fondo gráfico</option>' +
      (photos.length ? '<optgroup label="Fotos del proyecto">' + photos.map(i => '<option value="' + esc(i.id) + '"' + (selected === i.id ? ' selected' : '') + '>' + esc(String(i.name || 'Foto').slice(0, 70)) + '</option>').join('') + '</optgroup>' : '');
  }

  function animeSettings(p){
    const t=p.settings.transitions||{},disabled=S.exportBusy?' disabled':'';
    const choices=[['auto','Automático · alternar estilos'],['electric','Energía eléctrica'],['manga','Impacto manga'],['epic','Épico cinematográfico'],['neon','Neón juvenil']];
    return '<div class="dl-panel"><h3>Cartelas · anime deportivo</h3><label class="dl-field">Estilo<select id="dl-card-style"'+disabled+'>'+choices.map(([k,v])=>'<option value="'+k+'"'+((t.cardStyle||'auto')===k?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
      '<label class="dl-field">Intensidad de efectos <output>'+Number(t.cardIntensity??75)+'%</output><input type="range" id="dl-card-intensity" min="0" max="100" step="5" value="'+Number(t.cardIntensity??75)+'"'+disabled+'></label>'+
      '<label class="dl-check"><input type="checkbox" id="dl-card-photo" '+(t.cardPhoto!==false?'checked':'')+disabled+'> Fotografía real de fondo</label>'+
      '<label class="dl-check"><input type="checkbox" id="dl-card-voice" '+(t.narrator!==false?'checked':'')+disabled+'> Narrador en los títulos</label>'+
      '<p class="dl-note">La intro de marca y las grabaciones se conservan. Los estilos solo afectan a las cartelas de sección.</p></div>';
  }
  function cardBlock(s) {
    if(s.intro||s.part?.index>0)return '';
    const id = esc(s.id);
    return '<div class="dl-tcard"><div class="dl-card-thumb" data-card="' + id + '"><span class="dl-card-wait">Preparando cartela…</span></div>' +
      '<div class="dl-card-side"><strong>Cartela de transición</strong><small class="dl-card-info" data-card-info="' + id + '"></small>' +
      '<label class="dl-field">Fondo<select data-card-image="' + id + '">' + photoOptions(s.transition.image || 'auto') + '</select></label>' +
      '<div class="dl-row wrap">' +
      btn('card-upload', 'Subir foto', 'secondary', 'data-id="' + id + '"') + '</div></div></div>';
  }

  const cardCache = new Map();
  function cardKey(s, index) {
    return JSON.stringify([S.project.title, index, s.title, s.number, s.intro, s.transition, s.imageIds, S.project.images.length,
      S.project.settings.transitions, S.project.sections.filter(x=>!x.intro&&!(x.part?.index>0)).map(x=>x.id), index ? S.project.sections[index - 1].transition.style : '']);
  }

  function loadCards(only = null) {
    if (S.tab !== 'guion' || !S.project) return;
    S.project.sections.forEach((s, index) => {
      if(s.intro||s.part?.index>0)return;
      if (only && s.id !== only) return;
      const key = cardKey(s, index);
      let entry = cardCache.get(s.id);
      if (!entry || entry.key !== key) { entry = { key, data: call('graphics.transition', { id: S.project.id, sectionId: s.id }) }; cardCache.set(s.id, entry); }
      entry.data.then(d => paintCard(s.id, d)).catch(error => {
        cardCache.delete(s.id);
        const el = q('[data-card="' + CSS.escape(s.id) + '"]');
        if (el) el.innerHTML = '<span class="dl-card-wait">' + esc(error.message) + '</span>';
      });
    });
  }

  function paintCard(sectionId, d) {
    const el = q('[data-card="' + CSS.escape(sectionId) + '"]');
    if (!el) return;
    el.innerHTML = '<img alt="" src="' + esc(d.background) + '"><img alt="Cartela" src="' + esc(d.title) + '">';
    el.classList.toggle('off', !d.enabled);
    const info = q('[data-card-info="' + CSS.escape(sectionId) + '"]');
    if (info) info.textContent = (d.animeStyle?d.animeStyle+' · ':'')+(d.image ? 'Fondo: foto «' + String(d.image.name || '').slice(0, 50) + '»' : 'Fondo: gráfico · ' + (L.BACKGROUND_NAMES[d.style] || d.style)) +
      (d.enabled ? '' : ' · transición desactivada (actívala en Edición)');
  }

  async function setCardImage(sectionId, image) {
    setProject(await call('section.update', { id: S.project.id, sectionId, patch: { transition: { image } } }));
    render();
  }

  function partsNote(text) {
    const parts = L.subsections(text);
    return parts.length ? ' · ' + parts.length + ' subsecciones (' + parts[0].label + '–' + parts.at(-1).label + ')' : '';
  }

  function scriptTab() {
    const p = S.project;
    const preview = S.preview;
    const budget=window.DirectProfiles.budget(p.settings.scriptBudget),wordCount=t=>window.DirectLayout.tokens(window.DirectLayout.stripMarks(t||'')).length;
    const actual=p.sections.reduce((n,s)=>n+wordCount(s.text),0);
    const controls='<div class="dl-row wrap"><label class="dl-field">Minutos objetivo<input type="number" id="dl-budget-minutes" min="3" max="30" value="'+budget.minutes+'"></label><label class="dl-field">Palabras/minuto<input type="number" id="dl-budget-wpm" min="100" max="220" value="'+budget.wpm+'"></label><label class="dl-field">Segundos de intro, transiciones y ending<input type="number" id="dl-budget-overhead" min="0" max="180" value="'+budget.overhead+'"></label></div><p class="dl-note">Presupuesto: <b>'+budget.words+' palabras narrables</b> · guion: '+actual+' · estimación total '+clock(actual/budget.wpm*60+budget.overhead)+'. Las marcas no cuentan.</p>';
    const importer = '<section class="dl-panel"><h2>Importar guion</h2><p class="dl-note">PDF, Word (.docx), texto (.txt) o Markdown (.md). Los separadores ━━━ y los encabezados «SECCIÓN 01 · TÍTULO» se reconocen solos y no pasan al teleprompter.</p>' +
      '<p class="dl-note">Para grabar en tomas cortas, divide una sección con líneas <code>▸ SUBSECCIÓN 1.1 · TÍTULO</code>, <code>▸ SUBSECCIÓN 1.2 · …</code> (1.x en la sección 01, 2.x en la 02). Cada subsección se graba, se aprueba y se edita por separado (ruido, imágenes, cortes); se unen solo al exportar. El título no se lee ni sale en el video.</p>' +
      '<details class="dl-marks"><summary>Marcas para automatizar el video</summary><p class="dl-note">Escríbelas dentro del texto, donde deben ocurrir. No se leen en el teleprompter.</p><ul>' +
      '<li><code>[IMAGEN: Harry Kane Bayern 2024]</code> muestra esa foto en ese momento</li><li><code>[DATO: 44 goles]</code> crea un gráfico de la cifra</li>' +
      '<li>Sin música de fondo durante la narración.</li><li><code>[TRANSICIÓN: estadio | túnel | césped | luces | gráfico | movimiento]</code></li>' +
      '<li><code>[COMPOSICIÓN: A–E]</code> fuerza una distribución</li><li><code>[PREGUNTA: ¿Kane ganará la Champions?]</code> tarjeta «Comenta» y primer comentario en YouTube</li>' +
      '<li><code>[CTA: suscribir | like | comentar]</code> antes de una frase hablada natural.</li><li><code>[TARJETA: ID | título]</code> sugiere una tarjeta de una lista pública real; se agrega en YouTube Studio después de exportar.</li></ul></details>' +
      controls + '<label class="dl-field">Tipo de video<select id="dl-script-profile"><option value="auto">Automático · '+esc(window.DirectProfiles.get(p.title).name)+'</option>'+Object.entries(window.DirectProfiles.profiles).map(([k,v])=>'<option value="'+k+'"'+(p.settings.editorialProfile===k?' selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></label>' +
      '<div class="dl-row wrap">' + btn('script-file', 'Subir documento') + btn('copy-template', '📋 Copiar formato del guion', 'secondary', 'title="Copia las instrucciones y el formato exacto para pedir el guion a Claude"') + '</div>' +
      '<p class="dl-note">«Copiar formato» copia las instrucciones con el tema de este proyecto. Pégalas en Claude y sube o pega aquí el guion que te devuelva.</p>' +
      '<label class="dl-field">O pega el guion completo, una sección o un párrafo<textarea id="dl-paste" rows="8" placeholder="━━━━━━━━━━━━━━━━━━\nSECCIÓN 01 · EL COMIENZO\n━━━━━━━━━━━━━━━━━━\n\nDurante años…"></textarea></label>' +
      '<div class="dl-row wrap"><label class="dl-field inline">Cómo añadirlo<select id="dl-mode">' +
      (p.sections.length ? '<option value="append">Como nuevas secciones al final</option><option value="append-text">Al final del texto de la sección seleccionada</option>' : '') +
      '<option value="replace"' + (p.sections.length ? '' : ' selected') + '>Reemplazar todas las secciones</option></select></label>' + btn('script-detect', 'Detectar secciones', 'secondary') + '</div>' +
      (preview ? '<div class="dl-preview-sections"><h3>' + preview.sections.length + ' secciones detectadas' + (preview.name ? ' en ' + esc(preview.name) : '') + '</h3><ol>' +
        preview.sections.map(s => '<li><strong>' + (s.intro ? 'Introducción' : 'Sección ' + String(s.number).padStart(2, '0')) + ' · ' + esc(s.title) + '</strong><small>' + esc(s.text.slice(0, 140)) + (s.text.length > 140 ? '…' : '') + ' · ' + s.text.split(/\s+/).filter(Boolean).length + ' palabras' + partsNote(s.text) + '</small></li>').join('') +
        '</ol><div class="dl-row">' + btn('script-apply', 'Aplicar al proyecto') + btn('script-cancel', 'Descartar', 'secondary') + '</div></div>' : '') + '</section>';
    const list = '<section class="dl-panel"><div class="dl-row between"><h2>Secciones</h2>' + btn('section-add', '＋ Añadir sección', 'secondary') + '</div>' +
      (p.sections.length ? p.sections.map((s, i) => '<article class="dl-script-sec' + (s.part ? ' dl-subpart' : '') + '" data-section="' + esc(s.id) + '">' +
        (s.part && s.part.index === 0 ? '<div class="dl-row"><span class="dl-num">' + String(s.number).padStart(2, '0') + '</span><input class="dl-title-input" data-field="title" value="' + esc(s.title) + '" maxlength="140" aria-label="Título de la sección"></div>' : '') +
        '<div class="dl-row between"><span class="dl-num">' + label(s) + '</span>' +
        (s.part ? '<input class="dl-title-input" data-field="partTitle" value="' + esc(s.part.title) + '" maxlength="140" aria-label="Título de la subsección" placeholder="Título de la subsección">' :
          '<input class="dl-title-input" data-field="title" value="' + esc(s.title) + '" maxlength="140" aria-label="Título de la sección">') +
        '<div class="dl-row">' + btn('section-up', '↑', 'secondary', 'data-id="' + esc(s.id) + '" ' + (i ? '' : 'disabled') + ' title="Subir"') +
        btn('section-down', '↓', 'secondary', 'data-id="' + esc(s.id) + '" ' + (i < p.sections.length - 1 ? '' : 'disabled') + ' title="Bajar"') +
        btn('section-remove', '✕', 'danger', 'data-id="' + esc(s.id) + '" title="Eliminar sección"') + '</div></div>' +
        '<textarea data-field="text" rows="5" aria-label="Texto narrable">' + esc(s.text) + '</textarea>' +
        '<small>' + wordCount(s.text) + ' palabras · ≈ ' + clock(wordCount(s.text)*60/budget.wpm) + ' de lectura' + partsNote(s.text) + (s.take ? ' · grabada (' + clock(s.take.duration) + ')' : '') + '</small>' + cardBlock(s) + '</article>').join('') :
        '<p class="dl-note">Aún no hay secciones. Importa o pega tu guion.</p>') + '</section>';
    return '<div class="dl-two">' + '<div>'+importer+animeSettings(p)+'</div>' + list + '</div>';
  }

  function recordTab() {
    if (!S.project.sections.length) return '<div class="dl-empty"><h2>Primero importa el guion</h2><div class="dl-row">' + btn('tab', 'Ir al guion', '', 'data-tab="guion"') + btn('copy-template', '📋 Copiar formato del guion', 'secondary', 'title="Copia al portapapeles las instrucciones para pedir el guion a Claude"') + '</div></div>';
    const s = section();
    const pending = S.pending.filter(t => S.project.sections.some(x => x.id === t.sectionId));
    return '<div class="dl-record">' +
      '<div class="dl-panel">' + '<h2>Secciones</h2>' + sectionList() + (pending.length ? '<div class="dl-recover"><h3>Tomas recuperables</h3>' + pending.map(t => {
        const sec = S.project.sections.find(x => x.id === t.sectionId);
        return '<div class="dl-recover-item"><small>' + esc(sec?.title || '') + ' · ' + new Date(t.at).toLocaleString('es-EC') + '</small><video controls preload="none" src="records://direct/take/' + encodeURIComponent(S.project.id) + '/' + encodeURIComponent(t.id) + '"></video>' +
          '<div class="dl-row">' + btn('recover-use', 'Usar', '', 'data-id="' + esc(t.id) + '"') + btn('recover-discard', 'Descartar', 'secondary', 'data-id="' + esc(t.id) + '"') + '</div></div>';
      }).join('') + '</div>' : '') + '</div>' +
      '<section class="dl-stage-wrap"><div class="dl-row between"><h2>' + esc(s.part ? fullName(s) : label(s) + ' · ' + s.title) + '</h2><span class="dl-take-state">' + (s.take ? 'Toma activa: ' + clock(s.take.duration) + (s.take.master ? '' : ' · preparando copia MP4') : 'Sin toma') + '</span></div>' +
      '<div class="dl-stage" id="dl-stage"><video id="dl-camera" autoplay muted playsinline></video><video id="dl-review" controls playsinline hidden></video>' +
      '<div class="dl-prompter-host" id="dl-prompter-host"></div><div class="dl-rec-badge" id="dl-rec-badge" hidden><b id="dl-rec-state">● REC</b> <span id="dl-clock">0:00</span></div>' +
      '<div class="dl-stage-empty" id="dl-stage-empty"><p>La cámara se mostrará en formato cuadrado 1:1, centrada.</p>' + btn('camera-on', 'Activar cámara y micrófono') + '</div></div>' +
      '<div class="dl-controls"><div class="dl-row wrap" id="dl-live">' + btn('rec-start', '● Grabar', 'dl-rec', 'disabled title="Empieza a grabar tras una cuenta de 3 s"') + btn('rec-text', 'Pausar texto', 'secondary', 'disabled') + btn('rec-pause', 'Pausar grabación', 'secondary', 'disabled') + btn('rec-stop', '■ Terminar grabación', 'danger', 'disabled') + '<small>' + (S.project.settings.recording.autoStop ? 'Final automático' : 'Final manual') + '</small>' +
      '<span class="dl-mic"><meter id="dl-meter" min="0" max="60" low="25" high="55" optimum="45"></meter><small id="dl-meter-text">Micrófono</small></span><small id="dl-write"></small><small id="dl-quality" role="status"></small></div>' +
      '<div class="dl-row wrap dl-pretest" id="dl-pretest" role="status" hidden></div>' +
      '<div class="dl-row wrap" id="dl-reviewbar" hidden><strong id="dl-review-info"></strong>' + btn('rec-keep', s.take ? '✓ Aprobar (reemplaza la toma activa)' : '✓ Aprobar') + btn('rec-retry', 'Descartar y repetir', 'secondary') +
        btn('rec-mark', '✂ Bueno hasta aquí', 'secondary', 'title="Pausa el video en el último momento bueno: se conserva hasta ahí y grabas solo lo que sigue"') + '</div>' +
      '<p class="dl-note" id="dl-review-quality" role="status" hidden></p>' + '<div class="dl-row wrap dl-splice" id="dl-splicebar" hidden><span id="dl-splice-info"></span>' + btn('rec-splice-start', '● Grabar desde aquí', 'dl-rec') + btn('rec-splice-cancel', 'Cancelar', 'secondary') + '</div>' +
      (s.take ? '<p class="dl-note">Una sola toma por sección. Si grabas de nuevo, la toma actual se conserva hasta que la nueva quede verificada en el disco.</p>' : '') +
      '<div class="dl-two tight"><label class="dl-field">Cámara<select id="dl-cam"></select></label><label class="dl-field">Micrófono<select id="dl-mic"></select></label></div></div>' +
      (s.take ? '<details class="dl-panel"><summary>Ver la toma activa</summary><video id="dl-active-video" controls preload="metadata" src="' + fileUrl(s.take.master || s.take.original) + '"></video>' +
        '<div class="dl-row wrap">' + btn('rec-mark-active', '✂ Bueno hasta aquí · seguir grabando desde este punto', 'secondary') + btn('rec-analyze', 'Analizar fluidez', 'secondary') + '</div><p id="dl-active-quality" class="dl-note">' + (s.take.quality ? esc(s.take.quality.fps.toFixed(1) + ' FPS · ' + s.take.quality.issueCount + ' alerta(s) detectadas') : 'Sin análisis de fluidez') + '</p><p class="dl-note">Pausa el video en el último momento bueno. Se conserva hasta ahí y grabas solo lo que sigue; la toma activa no cambia hasta que guardes la nueva.</p></details>' : '') + '</section>' +
      '<div class="dl-panel dl-prompter-panel"><h2>Teleprompter</h2>' +
      '<div class="dl-seg"><button data-dl="prompter-mode" data-mode="auto" class="' + (DirectPrompter.state().mode === 'auto' ? 'active' : '') + '">A · Automático</button><button data-dl="prompter-mode" data-mode="voice" class="' + (DirectPrompter.state().mode === 'voice' ? 'active' : '') + '">B · Seguimiento por voz</button></div>' +
      '<div class="dl-row wrap">' + btn('prompter-toggle', '▶ Iniciar / pausar', 'secondary') + btn('prompter-back', '⟲ Retroceder', 'secondary') + btn('prompter-forward', 'Avanzar ⟳', 'secondary') + btn('prompter-reset', 'Inicio', 'secondary') + '</div>' +
      '<label class="dl-field">Altura de lectura<input type="range" id="dl-guide" min="35" max="65" value="' + DirectPrompter.guide() + '"></label>' +
      '<label class="dl-field">Velocidad<input type="range" id="dl-speed" min="0.5" max="12" step="0.5" value="' + DirectPrompter.state().speed + '"></label>' +
      '<label class="dl-field">Tamaño de letra<input type="range" id="dl-size" min="24" max="110" step="2" value="' + DirectPrompter.state().size + '"></label>' +
      '<label class="dl-field">Opacidad del fondo<input type="range" id="dl-opacity" min="0.2" max="0.95" step="0.05" value="' + DirectPrompter.state().opacity + '"></label>' +
      '<p class="dl-note">El teleprompter es una capa de la pantalla: no se graba ni aparece en el video exportado. Atajos: espacio (pausa), ↑/↓ (retroceder/avanzar). Al iniciar la grabación arranca solo.</p>' +
      '<p class="dl-note">Modo B: se detiene cuando dejas de hablar. Durante la grabación prioritaria avanza por detección de voz, sin ejecutar Whisper en segundo plano.</p></div></div>';
  }

  /** 🧠 IA del editor: transcripción, IA gratis (Gemini/Groq), IA local y lo que aprendió el cerebro. */
  function aiTab() {
    const a = S.ai;
    if (!a) return '<section class="dl-panel"><p class="dl-note">Cargando…</p></section>';
    const chip = (ok, yes, no) => '<span class="dl-chip ' + (ok ? 'ok' : '') + '">' + (ok ? yes : no) + '</span>';
    const key = (p, name, help) => '<div class="dl-ai-row"><b>' + name + '</b> ' + chip(a[p].connected, '✔ conectada' + (a[p].model ? ' · ' + esc(a[p].model) : ''), 'sin clave') +
      '<input id="dl-ai-key-' + p + '" type="password" placeholder="Pega tu clave gratuita" autocomplete="off">' + btn('ai-save', 'Guardar', 'secondary', 'data-p="' + p + '"') +
      (a[p].connected ? btn('ai-test', 'Probar', 'secondary', 'data-p="' + p + '"') + btn('ai-forget', 'Quitar', 'secondary', 'data-p="' + p + '"') : '') +
      btn('ai-open', '🔑 Crear clave gratis', 'secondary', 'data-p="' + p + '"') + '<small class="dl-note">' + help + '</small></div>';
    const b = a.brain || {};
    return '<div class="dl-grid2"><section class="dl-panel"><h3>👂 Escuchar (transcripción en tu PC)</h3>' +
      '<p>Whisper ' + chip(a.whisper.ready, '✔ ' + esc(a.whisper.model || 'instalado'), 'no instalado') + '</p>' +
      '<p class="dl-note">Da el segundo exacto de cada palabra: las fotos entran justo cuando nombras a alguien y lo que improvisas también cuenta.</p>' +
      (/small/.test(a.whisper.model || '') ? '' : btn('whisper-small', a.whisper.ready ? '⬆ Mejorar a «small» (466 MB, entiende mejor los nombres)' : '⬇ Instalar Whisper «small» (466 MB)', '')) +
      '<h3>🤖 IA directa (gratis)</h3><p class="dl-note">Lee tu sección y decide qué poner, dónde y cuándo; mira las fotos antes de ponerlas. Si una llega a su límite del día, se usa la otra; sin ninguna, la app sigue con sus reglas.</p>' +
      key('gemini', 'Gemini (principal)', 'Google AI Studio → «Create API key». Gratis con límite diario; en el plan gratis Google puede usar los datos para mejorar sus productos.') +
      key('groq', 'Groq (respaldo)', 'console.groq.com → API Keys. Gratis y sin tarjeta, con límites por minuto y por día.') +
      '<label class="dl-check"><input type="checkbox" id="dl-ai-on"' + (a.enabled ? ' checked' : '') + '> Usar la IA al buscar fotos</label>' +
      '<h3>💻 IA local (opcional, sin internet)</h3><p class="dl-note">Gratis con Ollama. Ocupa 3–5 GB: solo si quieres que funcione sin internet.</p>' +
      '<p>' + chip(Boolean(a.ollama.model), '✔ ' + esc(a.ollama.model || ''), 'sin modelo') + '</p>' +
      btn('ai-open', '1 · Instalar Ollama', 'secondary', 'data-p="ollama"') + btn('ai-pull', '2 · Bajar modelo de visión (qwen2.5vl:3b)', 'secondary') + '</section>' +
      '<section class="dl-panel"><h3>🧠 Lo que aprendió de ti</h3>' +
      '<ul class="dl-note"><li>' + (b.events || 0) + ' correcciones tuyas aprendidas</li><li>Algo nuevo cada <b>' + String(b.rhythm || 5).replace('.', ',') + ' s</b></li>' +
      '<li>Fotos de unos <b>' + String(b.photoLength || 6).replace('.', ',') + ' s</b></li><li>Banco: <b>' + (b.bank || 0) + '</b> fotos verificadas de <b>' + (b.people || 0) + '</b> jugadores</li>' +
      '<li>Videos de los que aprendió la retención: ' + (b.videosLearned || 0) + '</li>' +
      (b.favorites?.length ? '<li>Fuentes que más eliges: ' + b.favorites.map(f => esc(f.domain)).join(', ') + '</li>' : '') + '</ul>' +
      '<p class="dl-note">Aprende cuando eliges otra foto, cambias un efecto o apruebas «🖼 Imágenes» (las fotos aprobadas pasan a tu banco para los próximos videos).</p>' +
      '<h3>Estadísticas de YouTube</h3><p>'+esc(a.youtube?.channel?.label||'Canal no conectado')+'</p><p class="dl-note">Conexión compartida con Estadísticas mediante autorización de Google. Aprende del montaje exportado, no del proyecto modificado. Las correlaciones no prueban causalidad.</p>'+btn('brain-retention-channel','Sincronizar retención del canal','secondary')+btn('brain-retention', 'Aprender de este video', 'secondary') + (S.retentionReport?'<p class="dl-note">Medidos: '+S.retentionReport.measured+' · pendientes: '+S.retentionReport.pending+' · sin mapa: '+S.retentionReport.missing+' · errores: '+S.retentionReport.errors.length+'</p>':'')+btn('brain-reset', 'Olvidar lo aprendido (el banco se queda)', 'secondary') + '</section></div>';
  }

  function narratorSettings() {
    const n = S.narrator;
    if (!n) return '';
    return '<h2>Narrador de transiciones · todos los proyectos</h2>' +
      '<p class="dl-note">Selecciona una voz real, escucha una muestra y guarda la que prefieras. Las nuevas exportaciones usarán tu selección, incluso en proyectos anteriores.</p>' +
      '<label class="dl-field">Voz<select id="dl-narrator-voice">' + n.voices.map(v => '<option value="' + esc(v.key) + '"' + (v.key === n.voice ? ' selected' : '') + '>' + esc(v.label) + '</option>').join('') + '</select></label>' +
      '<label class="dl-field">Velocidad <output>' + Math.round(n.speed * 100) + '%</output><input type="range" id="dl-narrator-speed" min="0.85" max="1.4" step="0.05" value="' + n.speed + '"></label>' +
      '<label class="dl-field">Frase de prueba<input id="dl-narrator-text" maxlength="200" value="El nuevo formato del Sudamericano Sub-20."></label>' +
      '<div class="dl-row">' + btn('narrator-sample', 'Escuchar voz', 'secondary') + btn('narrator-save', 'Guardar como predeterminada') + '</div>' +
      '<audio id="dl-narrator-player" controls hidden></audio>' +
      '<p class="dl-note">Primera escucha: descarga de 63–114 MB por voz. Después funciona sin internet. Modelos y licencias de sus datasets: ' + n.voices.map(v => esc(v.label + ' · ' + v.license)).join(' | ') + '.</p>';
  }

  /** Sonido que no es música de fondo: cartelas, efectos, intro y narrador. La voz se ajusta en Corte. */
  function soundSettings() {
    const p = S.project, m = p.settings.music;
    return '<label class="dl-check"><input type="checkbox" id="dl-transition-music-on" ' + (m.transitionEnabled !== false ? 'checked' : '') + '> Música corta en las transiciones entre secciones</label>' +
      '<label class="dl-field">Volumen de esa música <output>' + Math.round((m.transitionVolume ?? 0.25) * 100) + '%</output><input type="range" id="dl-transition-music-volume" min="0" max="0.6" step="0.01" value="' + (m.transitionVolume ?? 0.25) + '"></label>' +
      '<label class="dl-check"><input type="checkbox" id="dl-intro-audio" ' + (p.settings.clips?.introAudio === true ? 'checked' : '') + '> Audio original del intro del canal</label>' +
      '<label class="dl-field">Sonidos de los efectos de foto <output>' + Math.round((p.settings.photoFx?.volume ?? 1) * 100) + '%</output><input type="range" id="dl-photofx-volume" min="0" max="2" step="0.05" value="' + (p.settings.photoFx?.volume ?? 1) + '"></label>' +
      narratorSettings();
  }

  function cueLines(s) {
    if (!s.take || s.transcript?.takeId !== s.take.id) return '';
    const words = s.transcript.words;
    const lines = [];
    let current = [];
    for (const w of words) {
      current.push(w);
      if (/[.!?…]$/.test(w.text) || current.length >= 12) { lines.push(current); current = []; }
    }
    if (current.length) lines.push(current);
    return lines.map((line, i) => '<div class="dl-cue"><span>' + clock(line[0].start) + '</span><input data-cue="' + i + '" value="' + esc(line.map(w => w.text).join(' ')) + '"></div>').join('');
  }

  function subtitlesTab() {
    const st = S.project.settings.subtitles;
    const s = section();
    return '<div class="dl-two"><section class="dl-panel"><h2>Subtítulos automáticos</h2>' +
      '<label class="dl-check"><input type="checkbox" id="dl-sub-on" ' + (st.enabled ? 'checked' : '') + '> Generar subtítulos sincronizados (archivo .srt)</label>' +
      '<label class="dl-check"><input type="checkbox" id="dl-sub-burn" ' + (st.burn ? 'checked' : '') + '> Integrarlos en el video final</label>' +
      '<label class="dl-field">Estilo<select id="dl-sub-style">' + [['impacto', 'Impacto (mayúsculas con resaltado)'], ['clasico', 'Clásico con caja'], ['karaoke', 'Karaoke (relleno progresivo)'], ['minimal', 'Minimalista']].map(([k, v]) => '<option value="' + k + '"' + (st.style === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<label class="dl-field">Tamaño <output>' + st.size + '</output><input type="range" id="dl-sub-size" min="30" max="96" step="2" value="' + st.size + '"></label>' +
      '<label class="dl-field">Posición<select id="dl-sub-pos">' + [['bottom', 'Abajo'], ['middle', 'Centro'], ['top', 'Arriba']].map(([k, v]) => '<option value="' + k + '"' + (st.position === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<label class="dl-check"><input type="checkbox" id="dl-sub-highlight" ' + (st.highlight ? 'checked' : '') + '> Resaltar la palabra que se pronuncia</label>' +
      '<p class="dl-note">Los subtítulos salen de la transcripción local (Whisper). Corrígela a la derecha; el resultado se usa en el .srt y en el video.</p></section>' +
      '<section class="dl-panel"><div class="dl-row between"><h2>Transcripción editable</h2><select id="dl-sub-section">' + S.project.sections.map(x => '<option value="' + esc(x.id) + '"' + (x.id === S.sectionId ? ' selected' : '') + '>' + esc(x.part ? fullName(x) : label(x) + ' · ' + x.title) + '</option>').join('') + '</select></div>' +
      (!s?.take ? '<p class="dl-note">Graba esta sección para transcribirla.</p>' : s.transcript?.takeId === s.take.id ? '<div class="dl-cues">' + cueLines(s) + '</div>' + btn('cues-save', 'Guardar correcciones') :
        '<p class="dl-note">Sin transcripción.</p>' + btn('transcribe', 'Transcribir esta sección en el equipo', '', 'data-scope="one"')) +
      '<div class="dl-row">' + btn('transcribe', 'Transcribir todas las secciones', 'secondary', 'data-scope="all"') + '</div></section></div>';
  }

  /** Revisión final, enganche de 5 s y miniaturas sugeridas. */
  function finishHtml() {
    const r = S.review, h = S.hook, th = S.thumbs;
    return '<div class="dl-finish"><h3>🔍 Revisión final</h3>' + (r ? (r.items.length ? '<ul class="dl-review">' + r.items.map(x => '<li class="' + x.level + '">' + (x.level === 'warn' ? '⚠ ' : 'ℹ ') + esc(x.text) +
        (x.sectionId ? ' ' + btn('review-go', 'Ir', 'secondary', 'data-section="' + esc(x.sectionId) + '"') : '') + '</li>').join('') + '</ul>' : '<p class="dl-note">✔ Todo en orden.</p>') : '') +
      btn('review-check', r ? '↻ Revisar otra vez' : 'Revisar antes de exportar', 'secondary') +
      '<h3>✨ Enganche de los primeros 5 s</h3>' + (h ? '<p><b>' + esc(h.text) + '</b><br><small class="dl-note">' + esc(h.line || '') + '</small></p>' + btn('hook-apply', 'Ponerlo al inicio (rótulo + foto fuerte)', '') : '') +
      btn('hook-suggest', h ? '↻ Otra idea' : 'Sugerir enganche', 'secondary') +
      '<h3>🖼 Miniatura</h3>' + (th ? '<div class="dl-thumbs">' + th.map(n => '<button class="dl-thumb' + (S.thumbPick === n ? ' on' : '') + '" data-dl="thumb-pick" data-name="' + esc(n) + '"><img src="records://direct/thumb/' + esc(n) + '" alt="Miniatura"></button>').join('') + '</div>' +
        (S.thumbPick ? '<p class="dl-note">Se subirá con «Publicar en YouTube».</p>' : '<p class="dl-note">Elige una para subirla al publicar.</p>') : '') +
      btn('thumbs-make', th ? '↻ Otras miniaturas' : 'Crear 3 miniaturas (foto fuerte + tu cara + texto)', 'secondary') + '</div>';
  }

  /**
   * 📱 TikTok y Facebook: la misma edición en vertical y en cuadrado. Cambian solo las composiciones
   * (11 por formato, cada 5 s, automáticas y cambiables aquí por bloque); el audio es el del MP4 de YouTube.
   */
  function formatsHtml() {
    const fm = S.fmt || {};
    const data = fm.data;
    const f = fm.format || 'tiktok';
    if (!data) return '<div class="dl-fmt-box"><h3>📱 TikTok y Facebook</h3><p class="dl-note">Cargando…</p></div>';
    const tab = id => '<button data-dl="fmt-tab" data-format="' + id + '" class="' + (f === id ? 'active' : '') + '">' + (id === 'tiktok' ? 'TikTok · 9:16' : 'Facebook · 1:1') + '</button>';
    const lasts = ['tiktok', 'facebook'].map(id => fm.lasts?.[id]).filter(Boolean);
    const rows = data.plan.map(b => {
      const opts = (b.kind === 'yo' ? data.options.yo : data.options.foto);
      const thumb = fm.stills?.[f + b.key];
      return '<li class="dl-fmt-row' + (b.manual ? ' manual' : '') + '"><span class="dl-fmt-time">' + clock(b.start) + '</span>' +
        '<span class="dl-fmt-what"><b>' + esc(b.section) + '</b><small>' + (b.kind === 'yo' ? 'Sin foto' : b.kind === 'foto' ? 'Solo foto en YouTube' : 'Foto + tú') + ' · ' + b.duration.toFixed(1).replace('.', ',') + ' s</small></span>' +
        '<select class="dl-fmt-comp" data-key="' + esc(b.key) + '" aria-label="Composición">' + '<option value="">' + (b.manual ? 'Automática' : '✨ Auto: ' + esc(b.name)) + '</option>' +
        opts.map(o => '<option value="' + o.id + '"' + (b.manual && o.id === b.comp ? ' selected' : '') + '>' + esc(o.name) + '</option>').join('') + '</select>' +
        (thumb ? '<img class="dl-fmt-thumb ' + f + '" src="' + thumb + '" alt="Vista del bloque">' : btn('fmt-still', '👁', 'secondary', 'data-key="' + esc(b.key) + '" title="Ver cómo queda"')) + '</li>';
    }).join('');
    const manual = data.plan.filter(b => b.manual).length;
    return '<div class="dl-fmt-box"><div class="dl-fmt-head"><h3>📱 TikTok y Facebook</h3>' +
      btn('fmt-export', fm.busy ? 'Exportando…' : 'Exportar TikTok + Facebook', '', data.source.ok && !fm.busy && !S.exportBusy ? '' : 'disabled') + '</div>' +
      '<p class="dl-note">' + (data.source.ok ? 'Misma edición y mismo audio que tu MP4 de YouTube; la composición cambia sola cada 5 s (11 por formato). Si algún bloque no te gusta, cámbialo aquí: solo cambia en ese formato.' : esc(data.source.message)) + '</p>' +
      (lasts.length ? '<div class="dl-fmt-pub">' + lasts.map(publishRow).join('') + '</div>' : '') +
      '<div class="dl-fmt-tabs">' + tab('tiktok') + tab('facebook') + '<span>' + data.plan.length + ' bloques' + (manual ? ' · ✋ ' + manual + ' a mano ' : ' ') + '</span>' + (manual ? btn('fmt-reset', '↺ Todo automático', 'secondary') : '') + '</div>' +
      '<ol class="dl-fmt-list">' + (rows || '<li class="dl-note">Graba al menos una parte.</li>') + '</ol></div>';
  }

  /** Una fila por versión exportada: abrirla, publicarla y el estado real que devuelve la cola de publicación. */
  function publishRow(l) {
    const net = l.format === 'tiktok' ? 'TikTok' : 'Facebook';
    const job = (S.fmt.jobs?.[l.format] || []).find(j => j.status !== 'cancelado');
    const words = { programado: '🕒 Programado', pendiente: '⏳ En cola', enviando: '⏳ Publicando…', procesando: '⏳ ' + net + ' lo está procesando',
      publicado: '✅ Publicado', revisar: '⚠️ Revísalo en ' + net, fallo: '❌ No se publicó' };
    const state = job ? '<span class="dl-fmt-state ' + job.status + '" title="' + esc(job.message || '') + '">' + (words[job.status] || job.status) +
      (job.status === 'publicado' && !job.url ? ' · compruébalo en ' + net : '') + (job.status === 'fallo' && job.message ? ' · ' + esc(job.message.slice(0, 90)) : '') + '</span>' +
      (job.url ? btn('fmt-link', 'Ver en ' + net, 'secondary', 'data-url="' + esc(job.url) + '"') : '') : '';
    const busy = S.fmt.publishing === l.format;
    return '<div class="dl-fmt-pubrow"><span>' + (l.format === 'tiktok' ? '📱' : '🟦') + ' <b>' + net + '</b> · ' + clock(l.duration) + '</span>' +
      btn('export-show', 'Abrir', 'secondary', 'data-file="' + esc(l.file) + '"') +
      (!job || job.status === 'fallo' ? btn('fmt-publish', busy ? 'Preparando…' : 'Publicar en ' + net, '', 'data-format="' + l.format + '"' + (busy ? ' disabled' : '')) : '') + state + '</div>';
  }

  async function loadJobs() {
    if (!window.StudioWorkflow?.flow || !S.project) return;
    try { S.fmt.jobs = await window.StudioWorkflow.flow('direct.published', { id: S.project.id }); } catch { /* sin cola */ }
  }

  async function loadFormats(format = S.fmt?.format || 'tiktok') {
    S.fmt ||= { format, stills: {}, lasts: {} };
    S.fmt.format = format;
    const data = await call('formats.plan', { id: S.project.id, format });
    S.fmt.data = data;
    S.fmt.lasts[format] = data.last;
    await loadJobs();
    const other = format === 'tiktok' ? 'facebook' : 'tiktok';
    if (!(other in S.fmt.lasts)) call('formats.plan', { id: S.project.id, format: other }).then(d => { S.fmt.lasts[other] = d.last; if (S.tab === 'exportar') render(); }).catch(() => {});
    if (S.tab === 'exportar') render();
  }

  /** 🎬 Intro (después de tu presentación) y ending (al final) del canal, elegidos aquí mismo antes de exportar. */
  function introEndingHtml() {
    const lib = S.clipList || [];
    const chosen = S.project.settings.clips || {};
    const select = role => '<label class="dl-ie"><span>' + (role === 'intro' ? '🎬 Intro (después de tu presentación)' : '🏁 Ending (al final)') + '</span><select id="dl-exp-' + role + '">' +
      '<option value="">' + (role === 'intro' ? 'Sin intro' : 'Pantalla final generada') + '</option>' +
      lib.filter(x => x.kind === role).map(x => '<option value="' + esc(x.id) + '"' + (chosen[role]?.id === x.id ? ' selected' : '') + '>' + esc(x.name) + ' · ' + clock(x.duration) + '</option>').join('') + '</select></label>';
    return '<div class="dl-ie-box"><h3>Intro y ending del canal</h3>' + select('intro') + select('ending') +
      btn('ie-upload', S.ieBusy === 'intro' ? 'Subiendo…' : '＋ Subir intro', 'secondary', 'data-kind="intro"' + (S.ieBusy ? ' disabled' : '')) +
      btn('ie-upload', S.ieBusy === 'ending' ? 'Subiendo…' : '＋ Subir ending', 'secondary', 'data-kind="ending"' + (S.ieBusy ? ' disabled' : '')) +
      '<p class="dl-note">Videos de hasta 60 s (MP4, MOV, WEBM…). Se ajustan solos a 1920 × 1080 y quedan guardados para todos tus videos.</p></div>';
  }

  function finalChaptersPanel(){
    const r=S.finalChapters, busy=Boolean(S.chapterBusy),disabled=busy?'disabled':'';
    const rows=(r?.chapters||[]).map((c,i)=>'<div class="dl-panel" style="padding:10px;margin:8px 0"><strong>'+esc(c.originalTitle)+'</strong><p class="dl-note">'+esc(c.method)+' · '+esc(c.confidence)+(c.anchor!==null?' · voz '+clock(c.anchor):'')+'</p><div class="dl-row wrap"><label>Inicio (segundos) <input data-chapter-time="'+i+'" type="number" min="0" step="1" value="'+esc(c.start??'')+'" '+disabled+'></label>'+btn('chapter-seek','▶ Ver inicio','secondary','data-index="'+i+'" '+disabled)+btn('chapter-current','Usar posición actual','secondary','data-index="'+i+'" '+disabled)+'</div><label class="dl-field">Título para YouTube<input data-chapter-title="'+i+'" maxlength="100" value="'+esc(c.title)+'" '+disabled+'></label><label class="dl-check"><input type="checkbox" data-chapter-confirm="'+i+'" '+(c.confirmed?'checked':'')+' '+disabled+'> Verifiqué el inicio y el título</label></div>').join('');
    return '<section class="dl-panel" id="dl-final-chapters"><h3>Capítulos inteligentes de YouTube · video definitivo</h3><p class="dl-note">Importa el MP4 que devuelve tu editor. Se conserva el video original. El análisis local identifica las mismas secciones en el audio nuevo; verifica el inicio de cada cartela o sección antes de copiar.</p><div id="dl-chapter-drop" style="border:1px dashed currentColor;padding:12px;border-radius:8px"><p>Arrastra aquí el MP4 definitivo o selecciónalo.</p>'+btn('chapter-import',busy?'Analizando…':'Seleccionar y analizar MP4','secondary',disabled)+'</div><p id="dl-chapter-progress" role="status">'+(busy?esc(S.chapterMessage||'Preparando análisis…'):'')+'</p>'+
    (r?'<p><strong>'+esc(r.name)+'</strong> · '+clock(r.duration)+' · '+r.chapters.length+' secciones</p><p class="dl-note">Títulos: '+esc(r.titleProvider)+'</p>'+(r.warning?'<p class="dl-warn">'+esc(r.warning)+'</p>':'')+'<video id="dl-chapter-video" controls preload="metadata" style="width:100%" src="'+fileUrl(r.file)+'"></video>'+rows+'<div class="dl-row wrap">'+btn('chapter-save','Guardar y validar','secondary',disabled)+btn('chapter-copy','Validar y copiar para YouTube','',disabled)+btn('chapter-txt','Abrir carpeta del TXT','secondary',r.valid&&!busy?'':'disabled')+'</div>'+(r.valid?'<pre class="dl-pre">'+esc(r.text)+'</pre>':'<p class="dl-warn">'+esc(r.errors.join(' · '))+'</p>'):'')+'</section>';
  }
  async function importFinalChapterVideo(source){
    if(S.chapterBusy||!S.project)return;
    const id=S.project.id;
    S.chapterBusy=true;S.chapterMessage='Preparando análisis…';render();
    try{
      const r=await call('chapters.import',{id,source});
      if(r&&S.project?.id===id){S.finalChapters=r;toast('Revisa los capítulos del video definitivo');}
    }finally{S.chapterBusy=false;S.chapterMessage='';render();}
  }
  function editedChapters(){
    return S.finalChapters.chapters.map((c,i)=>{
      const time=q('[data-chapter-time="'+i+'"]')?.value;
      return {id:c.id,start:time===''||time==null?null:Number(time),title:q('[data-chapter-title="'+i+'"]')?.value||'',confirmed:Boolean(q('[data-chapter-confirm="'+i+'"]')?.checked)};
    });
  }
  function playlistCardsHtml(entry){
    if(!entry?.playlistCards?.length)return '';
    return '<section class="dl-panel"><h3>Tarjetas de YouTube sugeridas</h3><p class="dl-note">Añádelas manualmente en YouTube Studio → Editor → Tarjetas de información. Comprueba que la lista siga pública. '+(entry.playlistCards.some(c=>c.approximate)?'Tiempos aproximados si no hay transcripción; revisa el video.':'')+'</p>'+
      entry.playlistCards.map(c=>'<p><b>'+clock(c.time)+'</b> · '+esc(c.title)+' <button data-dl="yt-guide" data-url="https://www.youtube.com/playlist?list='+encodeURIComponent(c.id)+'" class="secondary">Ver lista</button></p>').join('')+'</section>';
  }
  // Los bloques abiertos siguen abiertos cuando la pantalla se redibuja.
  document.addEventListener('toggle', e => { const key = e.target?.dataset?.exp; if (key) (S.expOpen ||= new Set())[e.target.open ? 'add' : 'delete'](key); }, true);
  function exportTab() {
    const p = S.project;
    const missing = p.sections.filter(s => !s.take),unapproved=p.sections.filter(s=>s.take&&!s.approved);
    const last = (p.exports || []).at(-1);
    const finals = (p.exports || []).filter(e => e.quality === 'final');
    const yt = S.youtube;
    const chapters = last?.chaptersText ? '<pre class="dl-pre">' + esc(last.chaptersText) + '</pre>' + (last.chaptersValid ? '' : '<p class="dl-warn">' + esc(last.chapterProblems.join(' · ')) + '</p>') : '<p class="dl-note">Se calculan al exportar, con la duración real de cada sección y transición.</p>';
    const view = S.expView || 'video', open = S.expOpen ||= new Set();
    const box = (key, title, note, inner) => '<details class="dl-exp-box" data-exp="' + key + '"' + (open.has(key) ? ' open' : '') + '><summary><b>' + title + '</b><small>' + note + '</small></summary>' + inner + '</details>';
    const clips = p.settings.clips || {}, named = role => (S.clipList || []).find(x => x.id === clips[role]?.id)?.name;
    const state = !p.sections.length ? ['Aún no hay video', 'Importa el guion y graba tus partes.', btn('tab', 'Ir a Guion', '', 'data-tab="guion"')] :
      missing.length ? ['Faltan ' + missing.length + ' por grabar', missing.slice(0, 4).map(s => esc(fullName(s))).join(', ') + (missing.length > 4 ? '…' : ''), btn('tab', 'Ir a Grabación', '', 'data-tab="grabacion"')] :
      unapproved.length ? ['Falta aprobar ' + unapproved.length + (unapproved.length === 1 ? ' parte' : ' partes'), 'Revísalas en Edición y vuelve aquí.', btn('tab', 'Ir a Edición', '', 'data-tab="edicion"')] :
      [finals.length ? 'Tu video está exportado' : 'Listo para exportar', 'MP4 1920 × 1080 · 30 fps · subtítulos ' + (p.settings.subtitles.burn ? 'integrados' : 'en .srt'), ''];
    const ready = Boolean(p.sections.length) && !missing.length && !unapproved.length, off = S.exportBusy ? ' disabled' : '';
    const tab = (id, text) => '<button role="tab" aria-selected="' + (view === id) + '" data-dl="exp-view" data-view="' + id + '" class="' + (view === id ? 'active' : '') + '">' + text + '</button>';
    const pane = (id, inner) => '<div class="dl-exp-pane" data-pane="' + id + '"' + (view === id ? '' : ' hidden') + '>' + inner + '</div>';
    const youtube = '<section class="dl-exp-yt"><h2>Publicar en YouTube</h2>' + (!yt ? '<p class="dl-note">Comprobando la conexión…</p>' : yt.connected ?
        '<p class="dl-ok">Canal conectado: <strong>' + esc(yt.channel.label) + '</strong></p>' :
        '<details class="dl-yt-setup"><summary>🔌 Conectar tu canal de YouTube (se hace una sola vez)</summary>' +
        '<p class="dl-note">Conecta tu canal con la autorización oficial de Google. Necesitas un proyecto de Google Cloud con YouTube Data API v3 y un cliente OAuth de tipo «App de escritorio». Es la misma conexión de Estadísticas → Conexiones.</p>' +
        '<div class="dl-row wrap">' + btn('yt-guide', 'Abrir Google Cloud', 'secondary', 'data-url="https://console.cloud.google.com/apis/library/youtube.googleapis.com"') + btn('yt-guide', 'Crear cliente OAuth', 'secondary', 'data-url="https://console.cloud.google.com/apis/credentials"') + '</div>' +
        '<label class="dl-field">ID de cliente OAuth<input id="dl-yt-id" placeholder="…apps.googleusercontent.com"></label><label class="dl-field">Secreto de cliente<input id="dl-yt-secret" type="password" autocomplete="off"></label>' + btn('yt-connect', 'Autorizar en el navegador') + '</details>') +
      '<div class="dl-row wrap">'+btn('thumbs-prompts','Tres propuestas de miniatura','secondary')+'</div>'+ '<div class="dl-row between"><h3>Datos del video</h3>' + btn('yt-suggest', 'Rellenar automáticamente', 'secondary') + '</div>' +
      '<label class="dl-field">Título<input id="dl-yt-title" maxlength="100" value="' + esc(p.youtube.title || p.title) + '"></label>' +
      '<label class="dl-field">Descripción<textarea id="dl-yt-desc" rows="5" maxlength="4000">' + esc(p.youtube.description || '') + '</textarea></label>' +
      '<p class="dl-note">Se añadirán automáticamente los capítulos y los créditos de las imágenes con licencia.</p>' +
      '<label class="dl-field">Etiquetas (separadas por comas)<input id="dl-yt-tags" value="' + esc((p.youtube.tags || []).join(', ')) + '"></label>' +
      '<div class="dl-two tight"><label class="dl-field">Visibilidad<select id="dl-yt-privacy">' + [['private', 'Privado'], ['unlisted', 'No listado'], ['public', 'Público']].map(([k, v]) => '<option value="' + k + '"' + (p.youtube.privacy === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<label class="dl-check"><input type="checkbox" id="dl-yt-kids" ' + (p.youtube.madeForKids ? 'checked' : '') + '> Contenido creado para niños</label></div>' +
      '<label class="dl-field">Programar publicación (opcional)<input type="datetime-local" id="dl-yt-when" value="' + esc(p.youtube.publishAt ? localInput(p.youtube.publishAt) : '') + '"></label>' +
      '<label class="dl-field">Primer comentario (tu pregunta para el público)<input id="dl-yt-comment" maxlength="500" value="' + esc(p.youtube.comment || '') + '" placeholder="¿Qué opinas? Te leo en los comentarios"></label>' +
      '<div class="dl-row wrap">' + btn('yt-upload', 'Publicar en YouTube', '', (yt?.connected && finals.length && !S.uploadBusy ? '' : 'disabled')) + btn('yt-upload-thumb', 'Publicar con mi miniatura', 'secondary', (yt?.connected && finals.length && !S.uploadBusy ? '' : 'disabled')) + '</div>' +
      (!finals.length ? '<p class="dl-note">Exporta el MP4 final para habilitar la publicación.</p>' : '') +
      (p.youtube.lastUpload ? '<div class="dl-ok"><p>Último envío: <strong>' + esc(p.youtube.lastUpload.title) + '</strong> · ' + esc(p.youtube.lastUpload.privacy) + (p.youtube.lastUpload.processing ? ' · ' + esc(p.youtube.lastUpload.processing) : '') + '</p>' +
        '<div class="dl-row wrap">' + btn('yt-guide', 'Ver en YouTube', 'secondary', 'data-url="' + esc(p.youtube.lastUpload.url) + '"') + btn('yt-guide', 'Abrir en YouTube Studio', 'secondary', 'data-url="' + esc(p.youtube.lastUpload.studio) + '"') + btn('yt-check', 'Comprobar estado', 'secondary') + '</div>' +
        (p.youtube.lastUpload.warnings || []).map(w => '<p class="dl-warn">' + esc(w) + '</p>').join('') + '</div>' : '') +
      '<p class="dl-note">Desde noviembre de 2026 YouTube ya no obliga a que los videos subidos por API queden privados. Si alguno queda así, cámbialo en YouTube Studio.</p></section>';
    return '<div class="dl-exp"><nav class="dl-exp-tabs" role="tablist">' + tab('video', 'Video') + tab('youtube', 'YouTube') + tab('redes', 'TikTok y Facebook') + '</nav>' +
      pane('video', '<header><div><h2>' + state[0] + '</h2><p>' + state[1] + '</p></div><div class="dl-row">' + (p.sections.some(s => s.take) ? btn('export', 'Vista previa rápida', 'secondary', 'data-quality="draft"' + off) : '') +
        (ready ? btn('export', finals.length ? 'Exportar otra vez' : 'Exportar MP4 final', 'dl-exp-main', 'data-quality="final"' + off) : state[2]) + '</div></header>' +
        renderResultHtml() + (last ? '<div class="dl-export"><h3>' + (last.quality === 'final' ? 'Último MP4 final' : 'Última vista previa') + ' · ' + clock(last.duration) + ' · ' + last.width + '×' + last.height + '</h3>' +
        '<video controls preload="metadata" src="' + fileUrl(last.file) + '"></video><div class="dl-row wrap">' + btn('export-show', 'Mostrar en la carpeta', 'secondary', 'data-file="' + esc(last.file) + '"') +
        (last.srt ? btn('export-show', 'Archivo .srt', 'secondary', 'data-file="' + esc(last.srt) + '"') : '') + '</div></div>' : '') + reviewPanel(finals.at(-1)) +
        box('clips', 'Intro y ending', (named('intro') ? esc(named('intro')) : 'Sin intro') + ' · ' + (named('ending') ? esc(named('ending')) : 'Pantalla final generada'), introEndingHtml()) +
        box('sonido', 'Ajustes de sonido y cartelas', 'Música de transición, narrador y cartelas', soundSettings() + animeSettings(p)) +
        box('revision', 'Revisión, enganche y miniatura', 'Últimos detalles antes de exportar', finishHtml()) +
        box('motor', 'Opciones técnicas', 'Motor, preparación anticipada e historial', '<label class="dl-field">Motor de renderizado<select id="dl-render-mode" ' + (S.exportBusy?'disabled':'') + '>' + [['auto','Automático (recomendado)'],['fast','Máxima velocidad'],['nvidia','NVIDIA NVENC + composición CPU'],['quality','Calidad CPU'],['safe','Modo seguro']].map(([k,v])=>'<option value="'+k+'" '+(renderMode()===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><p class="dl-note">Full HD · 30 fps · reutilización automática de tramos válidos. El motor prueba los codificadores compatibles.</p>' + '<div class="dl-row wrap">'+btn('render-warm-toggle',warmEnabled()?'Preparación anticipada: activada':'Preparación anticipada: desactivada','secondary')+'</div><p class="dl-note">Prepara en caché las partes aprobadas cuando no estás grabando, reproduciendo ni editando activamente. No publica ni exporta automáticamente.'+(warmLabel?' '+esc(warmLabel):'')+'</p>' + renderHistoryHtml())) +
      pane('youtube', youtube + box('capitulos', 'Capítulos', last?.chaptersText ? 'Listos para la descripción' : 'Se calculan al exportar', chapters + playlistCardsHtml(finals.at(-1))) +
        box('definitivo', 'Video editado por fuera', 'Capítulos para el MP4 que devuelve tu editor', finalChaptersPanel())) +
      pane('redes', formatsHtml()) + '</div>';
  }

  function localInput(iso) {
    const d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function reviewPanel(entry) {
    if (!entry?.review) return '';
    const icon = { ok: '✓', aviso: '⚠', error: '✕', info: 'ℹ' };
    return '<h3>Revisión final</h3><ul class="dl-review">' + entry.review.items.map(i => '<li class="' + i.level + '"><span>' + icon[i.level] + '</span>' + esc(i.text) + '</li>').join('') + '</ul>';
  }

  // ── Grabación ─────────────────────────────────────────────────────────────
  const Recorder = (function () {
    let stream = null, recorder = null, draw = 0, meter = 0, audioCtx = null, take = null, started = 0, inspecting = false;
    let priority = false;
    let session = null, starting = false, opening = false, committing = false, prerolling = false;
    const live = () => Boolean(stream?.getVideoTracks().some(t => t.readyState === 'live') && stream?.getAudioTracks().some(t => t.readyState === 'live'));
    const status = message => { const el = q('#dl-write'); if (el) el.textContent = message; };
    const qualityText = report => report ? report.fps.toFixed(1) + ' FPS · ' + (report.ok ? 'Sin interrupciones detectadas' : report.issueCount + ' alerta(s) · ' + qualityIssues(report)) : 'Sin análisis';
    const issueLabels = {hueco:'Salto de imagen',fps:'FPS insuficientes',congelado:'Posible congelamiento',sincronizacion:'Desfase de audio/video',audio:'Salto de audio',pistas:'Falta imagen o sonido',tiempo:'Tiempo incorrecto',decodificacion:'Error de decodificación',interrumpida:'Grabación interrumpida'};
    const qualityIssues = report => (report?.issues || []).slice(0, 5).map(i => (issueLabels[i.kind] || i.kind) + ' ' + i.start.toFixed(2) + '–' + i.end.toFixed(2) + ' s').join(' · ');
    async function reserve() {
      status('Preparando grabación prioritaria · esperando que termine el procesamiento activo…');
      await call('capture.reserve');
      priority = true; DirectPrompter.capturePriority?.(true);
    }
    function releasePriority() {
      if (!priority) return Promise.resolve();
      priority = false; DirectPrompter.capturePriority?.(false);
      return call('capture.release').catch(() => {});
    }
    function showQuality(current) {
      const node = q('#dl-quality'); if (!node) return;
      const l = current.live, running = recorder?.state === 'recording';
      node.classList.toggle('dl-warn', Boolean(l && l.pending >= 6));
      if (S.semi) { node.textContent = inspecting || !recorder || recorder.state === 'inactive' ? '' : !running ? 'En pausa' : l && l.pending >= 6 ? 'El disco va lento, pero se sigue guardando' : 'Grabando sin parar'; return; }
      node.textContent = !running ? 'En pausa' : !l ? 'Comprobando…' : '✓ ' + Math.round(l.fps) + ' imágenes por segundo, sin trabas' + (l.pending >= 6 ? ' · disco lento' : '');
    }
    function reviewQuality(info) {
      const node = q('#dl-review-quality'), keep = q('[data-dl="rec-keep"]');
      if (node && S.semi) { const n = info?.quality?.issues?.filter(i => i.kind !== 'interrumpida').length || 0; node.hidden = !n; node.textContent = n ? 'Hay ' + (n === 1 ? 'un salto pequeño' : n + ' saltos pequeños') + ' de imagen (' + (info.quality.issues.filter(i => i.kind !== 'interrumpida').slice(0, 3).map(i => clock(i.start)).join(', ')) + '). Mírala: si se ve bien, úsala.' : ''; }
      else if (node) { node.hidden = !info; node.textContent = info ? qualityText(info.quality) : ''; node.classList.toggle('dl-warn', Boolean(info?.quality && !info.quality.ok)); }
      if (keep) keep.disabled = Boolean(info && info.approvable === false);
    }
    const bounded = (promise, ms, label) => {
      let timer;
      return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(label)), ms); })]).finally(() => clearTimeout(timer));
    };
    let lastVoice = 0, watcher = 0, countdown = 0, promptLog = [], promptTimer = 0;
    // Continuación: { source, sectionId, cut, snapped, heard, index, drafts } mientras se graba «desde aquí».
    let splice = null;
    const PREROLL = 3;

    let pausedAt = 0, resumedAt = 0, resumeText = false;
    /** Semilargos: mientras grabas solo quedan el texto, tu cámara y los controles. */
    function focusMode() {
      const on = Boolean(S.active && S.semi && !inspecting && q('#dl-cue') && (countdown || prerolling || starting || recorder && recorder.state !== 'inactive'));
      if (document.body.classList.contains('semi-rec') === on) return;
      document.body.classList.toggle('semi-rec', on);
      if (on) document.getElementById('main')?.scrollTo(0, 0);
      DirectPrompter.tune();
    }
    const over = () => S.semi && q('#dl-cue') || q('#dl-stage'); // la cuenta atrás se ve donde estás mirando
    function controls() {
      focusMode();
      const active = recorder && recorder.state !== 'inactive' && !inspecting;
      const paused = recorder?.state === 'paused';
      if (!q('#dl-live')) return;
      q('#dl-live').classList.toggle('dl-recording-controls', Boolean(active));
      q('#dl-rec-state').textContent = paused ? 'Ⅱ EN PAUSA' : '● REC';
      const text = q('[data-dl="rec-text"]'), pause = q('[data-dl="rec-pause"]');
      text.disabled = !active || paused;
      text.textContent = DirectPrompter.state().running ? 'Pausar texto' : 'Continuar texto';
      pause.disabled = !active;
      pause.textContent = paused ? 'Reanudar grabación' : 'Pausar grabación';
      q('[data-dl="rec-stop"]').disabled = !active;
      q('[data-dl="rec-start"]').disabled = busy() || Boolean(take) || !live() || !cleared();
      showTest();
      for (const id of ['#dl-cam', '#dl-mic']) if (q(id)) q(id).disabled = busy();
      q('[data-dl="prompter-toggle"]').disabled = paused || inspecting;
      const cameraOn = q('[data-dl="camera-on"]'); if (cameraOn) cameraOn.disabled = busy();
    }
    function toggleText() {
      if (recorder?.state === 'paused') return;
      DirectPrompter.toggle();
      lastVoice = performance.now();
      if (recorder) controls();
    }
    function pause() {
      if (!recorder || inspecting) return;
      if (recorder.state === 'recording') {
        recorder.pause();
        pausedAt = performance.now();
        resumeText = DirectPrompter.state().running;
        DirectPrompter.stop();
        status('Grabación pausada · ' + clock((pausedAt - started) / 1000));
      } else if (recorder.state === 'paused') {
        recorder.resume();
        started += performance.now() - pausedAt;
        if (session) session.lastChunk = Date.now();
        pausedAt = 0;
        lastVoice = resumedAt = performance.now();
        if (resumeText) DirectPrompter.start();
        status('Grabando · ' + clock((performance.now() - started) / 1000));
      }
      controls();
    }
    const cap = (op, data) => call('capture.device', { op, data });
    const chosen = () => ({ cam: stream?.getVideoTracks()[0]?.getSettings().deviceId || '', mic: stream?.getAudioTracks()[0]?.getSettings().deviceId || '' });
    // ── Prueba antes de grabar ──
    let testing = false, check = null, testKey = '';
    const CAUSE = { camara: r => 'La cámara entrega ' + Math.round(r.camera || 0) + ' imágenes por segundo y hacen falta 30. Pon más luz de frente, cierra otros programas que usen la cámara o conéctala directo a otro puerto USB.',
      disco: () => 'El disco está escribiendo muy lento. Cierra descargas o copias y libera espacio.', equipo: () => 'El equipo no alcanza a grabar sin trabarse. Cierra otros programas (navegador, juegos, editores) y conecta el cargador.' };
    function showTest() {
      const el = q('#dl-pretest'); if (!el) return;
      el.hidden = !live() || Boolean(take) || recorder?.state === 'recording';
      const html = testing ? '<span>' + esc(check?.message || 'Probando la grabación…') + '</span>' : !check ? '' : check.ok ? '<span class="dl-ok">✓ Listo: grabación fluida en ' + esc(check.name) + '</span>' + btn('rec-test', 'Probar otra vez', 'secondary') :
        '<span class="dl-warn">' + esc(check.text) + '</span>' + btn('rec-test', 'Probar otra vez') + (check.forced ? '' : btn('rec-force', 'Grabar con vigilancia', 'secondary', 'title="Puedes grabar; si el video se traba, la app se detiene al momento"').replace('Grabar con vigilancia', S.semi ? 'Grabar así' : 'Grabar con vigilancia').replace(/title="Puedes[^"]*"/, m => S.semi ? '' : m));
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    async function pretest(force = false) {
      if (!live() || testing || recorder || take) return;
      const id = JSON.stringify(chosen()); if (!force && testKey === id && check?.ok) return showTest();
      testing = true; testKey = id; check = null; controls(); showTest();
      const mine = !priority;
      try {
        await reserve(); status('');
        await cap('open', chosen());
        const r = await cap('test', { seconds: 6 });
        check = r.ok ? r : { ok: false, text: (CAUSE[r.cause] || CAUSE.equipo)(r) };
      } catch (error) { check = { ok: false, text: 'No se pudo probar la grabación: ' + error.message }; }
      finally { testing = false; if (mine && !session && !S.semi) await releasePriority(); controls(); showTest(); } // en semilargos nada vuelve a trabajar hasta salir de Grabar
    }
    function force() { if (check) { check = { ...check, forced: true }; controls(); showTest(); } }
    const cleared = () => Boolean(check?.ok || check?.forced);
    /** Avisos del proceso de grabación. */
    function captureEvent(d) {
      if (d.type === 'test') { if (testing) { check = { message: d.message }; showTest(); } return; }
      const current = session; if (!current || inspecting) return;
      if (d.type === 'live') { current.live = d; current.lastChunk = Date.now(); if (recorder?.state === 'recording') status('Grabando · Guardando en disco · ' + clock(((pausedAt || performance.now()) - started) / 1000)); return showQuality(current); }
      if (d.type === 'ended') return stop(d.reason, current).catch(e => toast(e.message, true));
      if (d.type === 'issue') {
        if (d.minor) return; // no se corta: se mira al revisar la toma
        const at = d.issue.at;
        stop(d.text, current).then(() => resumeBefore(at, d.text)).catch(e => toast(e.message, true));
      }
    }
    /** Se trabó: se conserva lo bueno hasta la pausa anterior y queda listo para seguir desde ahí. */
    async function resumeBefore(at, reason) {
      if (splice) { toast(reason + '. Esa continuación no se usa; pulsa «Grabar desde aquí» para repetir solo esa frase.', true); return; }
      const review = q('#dl-review'); if (!take || !review) return;
      if (at < 2.5) { await retry(); toast(reason + ' al empezar. No se guardó nada: pulsa «Grabar» otra vez.', true); return; }
      await bounded(new Promise(r => { if (review.readyState >= 1) r(); else review.addEventListener('loadedmetadata', r, { once: true }); }), 10000, 'No se pudo abrir la toma').catch(() => {});
      review.currentTime = Math.max(1, at - .2);
      await mark('review');
      toast(reason + '. Me detuve al momento y guardé lo bueno: pulsa «Grabar desde aquí» y repite solo la última frase.', true);
    }
    function busy() { return Boolean(testing || recorder || starting || opening || inspecting || committing || prerolling || countdown); }

    function mountStage() {
      const s = section();
      DirectPrompter.mount(q('#dl-prompter-host'), s?.text || '', S.semi ? window.Semi.cue() : null);
      if (splice && splice.sectionId !== s?.id) splice = null;
      if (stream) attach();
      applySplice();
    }

    const takeUrl = takeId => 'records://direct/take/' + encodeURIComponent(S.project.id) + '/' + encodeURIComponent(takeId);
    const sourceUrl = source => source.kind === 'draft' ? takeUrl(source.takeId) : fileUrl(S.project.sections.find(x => x.id === source.sectionId).take.original);

    function applySplice() {
      const bar = q('#dl-splicebar');
      if (!bar) return;
      const setup = Boolean(splice) && !take && !recorder;
      bar.hidden = !setup;
      if (!setup) { DirectPrompter.pickable(false); return; }
      q('#dl-splice-info').textContent = 'Se conserva hasta ' + clock(splice.cut) + (splice.snapped ? ' (ajustado a la pausa)' : '') + '. ' +
        (splice.heard ? 'El teleprompter quedó en la frase siguiente; si no es ahí, toca la palabra correcta.' : 'Toca en el teleprompter la palabra desde la que sigues.') +
        ' Antes de grabar escucharás los últimos ' + PREROLL + ' s.';
      DirectPrompter.seek(splice.index);
      DirectPrompter.pickable(true, i => { if (splice) splice.index = i; });
    }

    /** «Bueno hasta aquí»: marca el punto de la toma en revisión ('review') o de la toma activa ('active'). */
    async function mark(kind) {
      if (busy()) return;
      const s = section();
      const video = q(kind === 'active' ? '#dl-active-video' : '#dl-review');
      if (kind === 'review' && !take) return;
      if (!video || !(video.currentTime >= 1)) throw Error('Adelanta el video hasta el último momento bueno y vuelve a pulsar «Bueno hasta aquí»');
      video.pause();
      const source = kind === 'active' ? { kind: 'active', sectionId: s.id } : { kind: 'draft', takeId: take.id };
      toast('Buscando la pausa más cercana…');
      const point = await call('take.resume', { id: S.project.id, source, at: video.currentTime });
      const words = DirectPrompter.state().words;
      const guess = Math.round(words * Math.min(1, point.cut / (point.duration || point.cut)));
      const found = point.heard ? DirectPrompter.locate(point.heard, guess) : -1;
      const drafts = [...(splice?.drafts || []), ...(source.kind === 'draft' ? [source.takeId] : [])];
      splice = { source, sectionId: s.id, cut: point.cut, snapped: point.snapped, heard: found >= 0, index: found >= 0 ? found : guess, drafts };
      // El borrador marcado pasa a ser la base: no se borra hasta guardar la toma unida.
      take = null;
      closeReview();
      showCamera();
      controls();
      applySplice();
    }

    function showCamera() {
      const review = q('#dl-review');
      if (review) review.hidden = true;
      if (q('#dl-camera')) q('#dl-camera').hidden = false;
      if (q('#dl-reviewbar')) q('#dl-reviewbar').hidden = true;
      if (q('#dl-review-quality')) q('#dl-review-quality').hidden = true;
      if (q('#dl-live')) q('#dl-live').hidden = false;
      if (q('#dl-stage-empty')) q('#dl-stage-empty').hidden = live();
    }

    /** Preroll: reproduce los últimos segundos buenos y después graba solo la continuación. */
    async function startSplice() {
      if (!splice || busy()) return;
      if (!live()) await open();
      if (!live()) throw Error('Activa cámara y micrófono antes de continuar');
      prerolling = true;
      controls();
      try {
      DirectPrompter.pickable(false);
      q('#dl-splicebar').hidden = true;
      const review = q('#dl-review');
      const from = Math.max(0, splice.cut - PREROLL);
      review.src = sourceUrl(splice.source);
      q('#dl-camera').hidden = true;
      review.hidden = false;
      const w = q('#dl-write');
      if (w) w.textContent = 'Preroll: escucha el final de la parte buena…';
      await bounded(new Promise((resolve, reject) => { review.addEventListener('loadedmetadata', resolve, { once: true }); review.addEventListener('error', () => reject(Error('No se pudo abrir la toma de referencia')), { once: true }); }), 15000, 'La toma de referencia no respondió');
      review.currentTime = from;
      await review.play().catch(() => {});
      await new Promise(resolve => {
        const limit = setTimeout(done, (splice.cut - from + 1.5) * 1000);
        function done() { clearTimeout(limit); review.removeEventListener('timeupdate', check); resolve(); }
        function check() { if (review.currentTime >= splice.cut - 0.05 || review.ended) done(); }
        review.addEventListener('timeupdate', check);
      });
      review.pause();
      closeReview();
      showCamera();
      if (w) w.textContent = '';
      } catch (error) { closeReview(); showCamera(); applySplice(); status(error.message); throw error; }
      finally { prerolling = false; controls(); }
      await start();
    }

    function cancelSplice() {
      if (!splice) return;
      const base = splice.source;
      splice = null;
      DirectPrompter.pickable(false);
      DirectPrompter.reset();
      q('#dl-splicebar').hidden = true;
      if (base.kind === 'draft') reviewDraft(base.takeId, 'Toma en revisión');
    }

    async function reviewDraft(takeId, label, at = 0) {
      take = { id: takeId };
      reviewQuality(null);
      q('#dl-live').hidden = true;
      q('#dl-reviewbar').hidden = false;
      q('#dl-review-info').textContent = label;
      q('#dl-camera').hidden = true;
      q('#dl-stage-empty').hidden = true;
      const review = q('#dl-review');
      review.hidden = false;
      review.src = takeUrl(takeId);
      if (at > 0) review.addEventListener('loadedmetadata', () => { review.currentTime = at; }, { once: true });
    }

    async function open() {
      if (opening || recorder || inspecting || committing || prerolling || take) return;
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Este equipo no ofrece cámara');
      const cam = q('#dl-cam')?.value, mic = q('#dl-mic')?.value;
      release();
      opening = true;
      controls();
      try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 }, ...(cam ? { deviceId: { exact: cam } } : {}) },
          audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, ...(mic ? { deviceId: { exact: mic } } : {}) } });
      } catch (error) {
        const reasons = { NotAllowedError: 'Permiso denegado. Autoriza la cámara y el micrófono para 11 Récords Studio en la configuración de privacidad de Windows.',
          NotFoundError: 'No se encontró cámara o micrófono.', NotReadableError: 'Otra aplicación está usando la cámara o el micrófono.', OverconstrainedError: 'El dispositivo elegido no está disponible.' };
        throw Error(reasons[error.name] || 'Cámara o micrófono: ' + error.message);
      }
      const connected = stream;
      for (const track of connected.getTracks()) track.addEventListener('ended', () => {
        if (stream !== connected) return;
        const reason = (track.kind === 'audio' ? 'Micrófono' : 'Cámara') + ' desconectado';
        if (session) stop(reason, session).catch(e => toast(e.message, true));
        else { release(); if (take && q('#dl-stage-empty')) q('#dl-stage-empty').hidden = true; controls(); status(reason + '. Vuelve a activar cámara y micrófono.'); }
      }, { once: true });
      attach();
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const [id, kind, track] of [['#dl-cam', 'videoinput', stream.getVideoTracks()[0]], ['#dl-mic', 'audioinput', stream.getAudioTracks()[0]]]) {
        const select = q(id);
        if (!select) continue;
        const current = track?.getSettings().deviceId;
        select.innerHTML = devices.filter(d => d.kind === kind).map((d, i) => '<option value="' + esc(d.deviceId) + '"' + (d.deviceId === current ? ' selected' : '') + '>' + esc(d.label || (kind === 'videoinput' ? 'Cámara ' : 'Micrófono ') + (i + 1)) + '</option>').join('');
      }
      } finally { opening = false; controls(); }
      pretest().catch(e => toast(e.message, true));
    }

    function attach() {
      const video = q('#dl-camera');
      if (!video || !stream) return;
      video.srcObject = stream;
      video.play().catch(() => {});
      q('#dl-stage-empty')?.setAttribute('hidden', '');
      const start = q('[data-dl="rec-start"]');
      if (start) start.disabled = busy() || Boolean(take) || !live() || !cleared();
      levels();
    }

    let heardAt = 0, loud = [];
    /** Semilargos: dice con palabras cómo se oye y avisa en grande si grabas sin sonido. */
    function hearing(db) {
      const now = performance.now(), max = Math.max(...(loud = [...loud, db].slice(-20))), on = recorder?.state === 'recording' && !inspecting;
      if (db > -48) heardAt = now;
      const since = now - Math.max(heardAt, started, resumedAt), mute = q('#dl-mute');
      // Al empezar basta con 3 s sin oírte; después se respeta una pausa larga.
      const silent = on && since > (heardAt > Math.max(started, resumedAt) ? 8000 : 3000);
      if (mute && mute.hidden === silent) mute.hidden = !silent;
      return max > -5 ? 'Muy fuerte' : max > -38 ? 'Se oye bien' : max > -48 ? 'Se oye bajo' : heardAt ? 'En silencio' : 'Di algo para probar';
    }

    function levels() {
      clearTimeout(meter);
      if (audioCtx) audioCtx.close().catch(() => {});
      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      heardAt = 0; loud = [];
      const tick = () => {
        const m = q('#dl-meter');
        if (!m) return;
        analyser.getFloatTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((a, x) => a + x * x, 0) / data.length);
        const db = Math.max(-60, Math.round(20 * Math.log10(Math.max(0.001, rms))));
        m.value = db + 60;
        if (db > -40) lastVoice = performance.now();
        q('#dl-meter-text').textContent = S.semi ? hearing(db) : db <= -60 ? 'Sin señal' : db + ' dBFS';
        meter = setTimeout(tick, 100);
      };
      tick();
    }

    function release() {
      cap('close').catch(() => {});
      clearInterval(draw);
      clearTimeout(meter);
      if (audioCtx) audioCtx.close().catch(() => {});
      audioCtx = null;
      const previous = stream;
      stream = null;
      previous?.getTracks().forEach(t => t.stop());
      q('#dl-stage-empty')?.removeAttribute('hidden');
    }

    async function start() {
      if (busy() || take) return;
      starting = true;
      controls();
      try {
      if (!live()) await open();
      const camera = q('#dl-camera');
      if (!camera || !live()) throw Error('Activa una cámara y un micrófono disponibles');
      const ready = new Promise(resolve => {
        const check = () => { if (camera.videoWidth && camera.readyState >= 2) resolve(); else if (starting) setTimeout(check, 100); };
        check();
      });
      await bounded(ready, 10000, 'La cámara no está lista');
      if (!live()) throw Error('La cámara o el micrófono se desconectaron');
      const s = section();
            await reserve();
      take = await bounded(call('take.begin', { native: true, id: S.project.id, sectionId: s.id, mic: stream.getAudioTracks()[0]?.label || '' }), 15000, 'No se pudo preparar la toma en disco');
      if (!live()) throw Error('La cámara o el micrófono se desconectaron');
      const current = { projectId: S.project.id, draft: take, writes: Promise.resolve(), sequence: 0, pending: 0, pendingBytes: 0, error: null, reason: '', accepting: true, stopped: false, lastChunk: Date.now() };
      session = current;
      const updateClock = () => {
        const c = q('#dl-clock');
        if (c) c.textContent = clock(((pausedAt || performance.now()) - started) / 1000);
      };
      // La cámara se graba en otro proceso: si esta pantalla se atasca, el video no pierde imágenes.
      await bounded(cap('open', chosen()), 15000, 'El grabador no abrió la cámara');
      const began = await bounded(cap('start', { id: S.project.id, takeId: take.id, tolerant: Boolean(S.semi) }), 20000, 'El grabador no arrancó');
      let finish; current.done = new Promise(resolve => { finish = resolve; });
      recorder = { state: 'recording', pause() { this.state = 'paused'; cap('pause').catch(() => {}); }, resume() { this.state = 'recording'; cap('resume').catch(() => {}); },
        stop() {
          if (this.state === 'inactive') return; this.state = 'inactive';
          cap('stop').then(r => { if (r.error) current.error ||= Error(r.error); }, e => { current.error ||= e; }).finally(() => { current.stopped = true; finish(); });
        } };
      const active = recorder;
      if (session !== current) { active.stop(); return; }
      pausedAt = 0;
      started = performance.now() - began.elapsed * 1000;
      updateClock();
      draw = setInterval(updateClock, 250);
      showQuality(current);
      starting = false;
      status('Grabando · esperando primer fragmento…');
      // El teleprompter anota por qué palabra vas (cada medio segundo): así las fotos se ubican casi exacto.
      promptLog = [];
      clearInterval(promptTimer);
      promptTimer = setInterval(() => { if (recorder?.state === 'recording') promptLog.push([Math.round((performance.now() - started) / 100) / 10, DirectPrompter.readingIndex()]); }, 500);
      q('#dl-rec-badge').hidden = false;
      q('[data-dl="rec-start"]').disabled = true;
      q('[data-dl="rec-stop"]').disabled = false;
      for (const id of ['#dl-cam', '#dl-mic']) if (q(id)) q(id).disabled = true;
      controls();
      lastVoice = performance.now();
      // Detención automática: texto terminado y 2 s sin voz.
      clearInterval(watcher);
      watcher = setInterval(() => {
        if (session !== current || inspecting) return;
        showQuality(current);
        if (!live() || recorder?.state === 'inactive' || (recorder?.state === 'recording' && Date.now() - current.lastChunk > 20000)) {
          stop('Captura interrumpida: cámara, micrófono o flujo de video no disponible', current).catch(e => toast(e.message, true)); return;
        }
        if (recorder?.state !== 'recording' || !DirectPrompter.state().running || !S.project.settings.recording.autoStop) return;
        if (performance.now() - started > 4000 && DirectPrompter.atEnd() && performance.now() - lastVoice > 2000) { clearInterval(watcher); stop().catch(e => toast(e.message, true)); }
      }, 250);
      if (DirectPrompter.state().mode === 'voice') await bounded(DirectPrompter.setMode('voice', stream), 10000, 'El seguimiento de voz no respondió').catch(e => toast(e.message, true));
      if (session === current && recorder?.state === 'recording' && !inspecting) { DirectPrompter.start(); controls(); }
      } catch (error) {
        starting = false;
        if (session && recorder && recorder.state !== 'inactive') { await stop(error.message, session); }
        else {
          const draft = session?.draft || take;
          if (recorder === null) cap('stop').catch(() => {}); session = null; recorder = null; take = null;
          if (draft) await call('take.capture-ended', { id: S.project.id, takeId: draft.id, interrupted: error.message }).catch(() => {});
          await releasePriority();
          clearInterval(draw); clearInterval(watcher); clearInterval(promptTimer);
          q('#dl-rec-badge').hidden = true; controls(); status('No se pudo iniciar: ' + error.message);
        }
        throw error;
      } finally { starting = false; if (q('#dl-live')) controls(); }
    }

    // Se detenga sola (texto terminado y silencio) o con «Detener», la toma
    // siempre queda en revisión: nada se guarda ni se graba sin tu clic.
    async function stop(reason = '', current = session) {
      if (!current || session !== current || inspecting) return;
      const active = recorder;
      if (!active) return;
      inspecting = true;
      current.reason = reason;
      clearInterval(watcher);
      clearInterval(promptTimer);
      DirectPrompter.stop();
      controls();
      status('Finalizando grabación · guardando últimos fragmentos…'); if (S.semi && q('#dl-quality')) q('#dl-quality').textContent = '';
      try {
        if (active.state !== 'inactive') active.stop();
        await bounded(current.done, 55000, 'La grabadora no confirmó el cierre');
        current.accepting = false;
        if (current.error) throw current.error;
        clearInterval(draw);
        if (!live()) release();
        status('Verificando toda la toma · FPS, congelamientos y audio…');
        const info = await call('take.inspect', { id: current.projectId, takeId: current.draft.id, interrupted: reason });
        if (!info.ok) throw Error('La toma no tiene suficiente imagen y sonido');
        if (splice && !reason && info.approvable) {
          status('Uniendo con la parte buena…');
          const joined = await bounded(call('take.join', { id: current.projectId, source: splice.source, cut: splice.cut, takeId: current.draft.id }), 300000, 'No se confirmó la unión de las tomas');
          take = { id: joined.id };
          DirectPrompter.reset();
          await reviewDraft(joined.id, 'Toma unida de ' + clock(joined.duration) + ' · revisa la unión en ' + clock(joined.cut), Math.max(0, joined.cut - PREROLL));
          reviewQuality(await call('take.inspect', { id: current.projectId, takeId: joined.id }));
        } else {
          if (splice && (reason || !info.approvable)) {
            // Una continuación incompleta nunca sustituye por sí sola la base.
            throw Error((reason || qualityText(info.quality)) + '. La continuación quedó en Tomas recuperables; la parte anterior sigue intacta');
          }
          await reviewDraft(current.draft.id, (reason ? 'Toma interrumpida · revisa antes de aprobar · ' : 'Toma de ') + clock(info.duration) + ' · ' + Math.round(info.size / 1048576) + ' MB');
          reviewQuality(info);
          if (!info.approvable) toast('La toma no pasó el control de fluidez. Marca «Bueno hasta aquí» o repite.', true);
          else if (reason) toast(reason + '. Se recuperó la grabación; revísala antes de aprobar.', true);
        }
      } catch (error) {
        current.accepting = false;
        current.error = current.error || error;
        // Nunca borrar automáticamente una captura que ya llegó al disco.
        take = null;
        closeReview();
        showCamera();
        S.pending = await bounded(call('take.pending', { id: current.projectId }), 10000, 'No se pudo cargar la recuperación').catch(() => S.pending);
        toast('Grabación interrumpida: ' + error.message + '. Revisa Tomas recuperables antes de repetir.', true);
      } finally {
        current.accepting = false;
        await call('take.capture-ended', { id: current.projectId, takeId: current.draft.id, interrupted: current.reason || current.error?.message || '' }).catch(() => {});
        clearInterval(draw);
        clearInterval(watcher);
        clearInterval(promptTimer);
        if (active.state !== 'inactive') { try { active.stop(); } catch {} }
        if (!live() || !current.stopped) release();
        recorder = null; session = null; inspecting = false;
        q('#dl-rec-badge').hidden = true;
        if (!take) {
          S.saving = 'Grabación interrumpida · revisa Tomas recuperables';
          render();
          status('Grabación interrumpida · revisa Tomas recuperables');
        } else status('');
        controls();
      }
    }

    /** «● Grabar»: cuenta de 3 s para acomodarte (se puede cancelar) y empieza a grabar. */
    function begin() {
      if (busy() || take) return;
      if (!live()) { toast('Activa la cámara y el micrófono antes de grabar', true); return; }
      if (!cleared()) { pretest(true).catch(e => toast(e.message, true)); return; }
      if (splice) return startSplice(); // «Bueno hasta aquí» ya tiene su preroll.
      const stage = over();
      if (!stage) return;
      q('#dl-rest')?.remove();
      q('#dl-countdown')?.remove();
      let n = 3;
      stage.insertAdjacentHTML('beforeend', '<div class="dl-countdown" id="dl-countdown"><small>Grabando ' + esc(shortName(section())) + ' en…</small><strong>3</strong>' + btn('rec-count-cancel', 'Cancelar', 'secondary') + '</div>');
      for (const el of document.querySelectorAll('[data-dl="rec-start"], [data-dl="rec-rest-start"]')) el.disabled = true;
      clearInterval(countdown);
      countdown = setInterval(() => {
        n--;
        const el = q('#dl-countdown strong');
        if (!el) { clearInterval(countdown); countdown = 0; return; }
        if (n > 0) { el.textContent = String(n); return; }
        clearInterval(countdown); countdown = 0;
        q('#dl-countdown')?.remove();
        start().catch(e => toast(e.message, true));
      }, 1000);
      focusMode();
    }

    function cancelCount() {
      clearInterval(countdown); countdown = 0;
      q('#dl-countdown')?.remove();
      focusMode();
      for (const el of document.querySelectorAll('[data-dl="rec-start"]')) el.disabled = !live() || !cleared();
    }

    /** Tras aprobar: pantalla de descanso, sin cuenta atrás, hasta que pulses «Grabar». */
    function rest(approved, next) {
      const stage = over();
      if (!stage || !stream) return;
      stage.insertAdjacentHTML('beforeend', '<div class="dl-rest" id="dl-rest"><span>✓ ' + esc(approved) + (S.semi ? ' guardada</span>' : ' aprobada</span>') +
        (S.semi ? '' : next ? '<strong>Lista para grabar: ' + esc(shortName(next)) + '</strong><small>Grabación prioritaria: procesamiento en espera. No se grabará nada hasta que pulses «Grabar».</small>' + btn('rec-rest-start', '● Grabar', 'dl-rec')
          : '<strong>¡Todo grabado!</strong><small>Revisa y edita cada parte; el video se une al pulsar «Exportar».</small>') + '</div>');
    }

    async function keep() {
      if (!take || committing) return;
      committing = true;
      const current = take;
      if (q('[data-dl="rec-keep"]')?.disabled) { committing = false; return; }
      for (const action of ['rec-retry', 'rec-mark']) { const button = q('[data-dl="' + action + '"]'); if (button) button.disabled = true; }
      S.saving = 'Verificando y guardando la toma…';
      const el = q('[data-dl="rec-keep"]');
      if (el) el.disabled = true;
      clearInterval(promptTimer);
      let result;
      try { result = await call('take.commit', { id: S.project.id, takeId: current.id, prompter: splice ? null : promptLog }); }
      catch (error) { S.saving = 'No se pudo aprobar la toma'; if (el) el.disabled = false; committing = false; for (const action of ['rec-retry', 'rec-mark']) { const button = q('[data-dl="' + action + '"]'); if (button) button.disabled = false; } throw error; }
      take = null;
      if (splice) {
        // Ya está guardada la toma unida: los borradores intermedios sobran.
        for (const id of splice.drafts) if (id !== current.id) await call('take.discard', { id: S.project.id, takeId: id }).catch(() => {});
        splice = null;
        S.pending = await call('take.pending', { id: S.project.id }).catch(() => S.pending);
      }
      setProject(result.project);
      committing = false;
      S.saving = 'Toma guardada';
      const approved = S.project.sections.find(x => x.id === result.sectionId);
      const next = nextPending(result.sectionId);
      if (S.semi && !next) { closeReview(); await close(); return window.Semi.recorded(); }
      if (next) S.sectionId = next.id;
      else await releasePriority();
      closeReview();
      if (S.semi) await window.Semi.refresh();
      render();
      rest(approved ? shortName(approved) : 'Toma', next);
    }

    async function retry() {
      if (committing || inspecting) return;
      if (take) await call('take.discard', { id: S.project.id, takeId: take.id }).catch(() => {});
      take = null;
      closeReview();
      if (splice) { showCamera(); controls(); return applySplice(); } // Repite solo desde la misma marca.
      DirectPrompter.reset();
      render();
    }

    function closeReview() {
      const review = q('#dl-review');
      if (review) { review.pause(); review.removeAttribute('src'); }
    }

    function close() {
      if (session) { session.accepting = false; session = null; }
      if (recorder) { try { recorder.stop(); } catch { /* detenido */ } recorder = null; }
      clearInterval(draw);
      clearInterval(watcher);
      clearInterval(countdown); countdown = 0;
      clearInterval(promptTimer);
      document.body.classList.remove('semi-rec');
      release();
      DirectPrompter.unmount();
      // Una toma sin confirmar no se borra: queda en «Tomas recuperables».
      take = null;
      splice = null;
      return releasePriority();
    }

    return { reviewing: () => Boolean(take), captureEvent, pretest, force, pause, toggleText, mountStage, open, start, begin, cancelCount, stop, keep, retry, close, busy, mark, startSplice, cancelSplice, splicing: () => Boolean(splice) && !take, stream: () => stream };
  })();

  // ── Eventos ───────────────────────────────────────────────────────────────
  async function onClick(target) {
    const action = target.dataset.dl;
    const id = target.dataset.id;
    if(action==='chapter-import')return importFinalChapterVideo();
    if(action==='chapter-seek'||action==='chapter-current'){
      const i=Number(target.dataset.index),input=q('[data-chapter-time="'+i+'"]'),video=q('#dl-chapter-video');
      if(!input||!video)return;
      if(action==='chapter-seek'){
        if(input.value==='')throw Error('Introduce un tiempo o usa la posición actual del video');
        video.currentTime=Math.max(0,Math.min(S.finalChapters.duration,Number(input.value)));
      }else{
        input.value=i===0?'0':String(Math.floor(video.currentTime));
        q('[data-chapter-confirm="'+i+'"]').checked=false;
      }
      return;
    }
    if(action==='chapter-save'||action==='chapter-copy'||action==='chapter-txt'){
      const r=S.finalChapters;if(!r||S.chapterBusy)return;
      const result=await call('chapters.save',{id:S.project.id,version:r.version,changes:editedChapters()});
      S.finalChapters=result;render();
      if(!result.valid){toast('Hay capítulos pendientes de verificar o corregir',true);return;}
      if(action==='chapter-copy'){await call('clipboard.write',{text:result.text});toast('Capítulos copiados para YouTube');}
      else if(action==='chapter-txt'){await call('open.export',{id:S.project.id,file:result.file.replace(/\.mp4$/,'.capitulos.txt')});}
      else toast('Capítulos guardados y validados');
      return;
    }
    if (action === 'home') { if (S.exportBusy) throw Error('Espera a que termine o cancela la exportación'); if (Recorder.busy()) throw Error('Detén la grabación antes de salir'); await Recorder.close(); window.DirectEditor?.stop(); S.page = 'home'; S.project = null; await loadHome(); return render(); }
    if (action === 'new') { const panel = q('#dl-new'); panel.hidden = false; return q('#dl-new-title').focus(); }
    if (action === 'create') { const p = await call('create', { title: q('#dl-new-title').value }); return openProject(p.id, 'guion'); }
    if (action === 'open') return openProject(id);
    if (action === 'rename') return modalRename(id);
    if (action === 'delete') return modalDelete(id);
    if (action === 'backup') { const r = await call('backup.export', { id }); if (r) toast('Copia guardada: ' + r.file); return; }
    if (action === 'restore') { const r = await call('backup.import'); if (r) { toast('Proyecto restaurado: ' + r.title); await loadHome(); render(); } return; }
    if (action === 'ai-save' || action === 'ai-forget') {
      const p = target.dataset.p, key = action === 'ai-forget' ? '' : (document.getElementById('dl-ai-key-' + p)?.value || '').trim();
      if (action === 'ai-save' && !key) throw Error('Pega primero la clave');
      await call('ai.key', { provider: p, key });
      if (key) { toast('Probando…'); try { const t = await call('ai.test', { provider: p }); toast(t.ok ? '✔ ' + p + ' funciona' + (t.model ? ' (' + t.model + ')' : '') : 'La IA respondió algo raro', !t.ok); } catch (e) { toast(e.message, true); } }
      S.ai = await call('ai.status'); return render();
    }
    if (action === 'fmt-tab') { S.fmt.data = null; render(); return loadFormats(target.dataset.format); }
    if (action === 'fmt-still') {
      target.disabled = true; target.textContent = '…';
      const f = S.fmt.format;
      try { S.fmt.stills[f + target.dataset.key] = await call('formats.still', { id: S.project.id, format: f, key: target.dataset.key }); }
      catch (e) { toast(e.message, true); }
      return render();
    }
    if (action === 'fmt-link') return call('youtube.open', { url: target.dataset.url });
    if (action === 'fmt-publish') {
      const f = target.dataset.format, net = f === 'tiktok' ? 'TikTok' : 'Facebook';
      if (!confirm('¿Publicar ahora la versión ' + net + ' en tu cuenta de ' + net + '?\n\nTexto: el título y la descripción de YouTube, adaptados a ' + net + ' (hashtags y cierre de Publicación automática).')) return;
      S.fmt.publishing = f; render();
      try {
        const r = await window.StudioWorkflow.flow('direct.publish', { id: S.project.id, format: f });
        toast(net + ': en la cola de publicación' + (r.readiness?.note ? ' · ' + r.readiness.note : ''));
      } catch (e) { toast(e.message, true); }
      finally { S.fmt.publishing = null; }
      await loadJobs();
      // La cola publica en segundo plano: se consulta el estado unos minutos hasta que la red responda.
      clearInterval(S.fmt.poll);
      let n = 0;
      S.fmt.poll = setInterval(async () => {
        if (!S.active || S.tab !== 'exportar' || ++n > 60) return clearInterval(S.fmt.poll);
        await loadJobs();
        const open = Object.values(S.fmt.jobs || {}).flat().some(j => ['pendiente', 'enviando', 'procesando'].includes(j.status));
        const box = view().querySelector('.dl-fmt-pub');
        if (box) box.innerHTML = ['tiktok', 'facebook'].map(x => S.fmt.lasts[x]).filter(Boolean).map(publishRow).join('');
        if (!open) clearInterval(S.fmt.poll);
      }, 10000);
      return render();
    }
    if (action === 'fmt-reset') {
      if (!confirm('¿Volver a las composiciones automáticas en todo el video de ' + (S.fmt.format === 'tiktok' ? 'TikTok' : 'Facebook') + '?')) return;
      S.fmt.data = await call('formats.reset', { id: S.project.id, format: S.fmt.format }); S.fmt.stills = {};
      return render();
    }
    if (action === 'fmt-export') {
      if (S.exportBusy) return;
      const id = S.project.id;
      saveRenderMode();
      S.fmt.busy = true; S.exportBusy = true; startRenderClock('formats'); render();
      try {
        const r = await call('formats.export', { id, list: ['tiktok', 'facebook'], mode: renderMode() });
        if (S.project?.id === id) { setProject(r.project); for (const x of r.results) S.fmt.lasts[x.format] = x; }
        toast('TikTok y Facebook listos');
      } catch (e) { toast(e.message, true); }
      finally { S.fmt.busy = false; S.exportBusy = false; S.progress = null; S.renderClock = null; await reloadRenderHistory(id).catch(e => toast(e.message, true)); render(); }
      if (S.project?.id === id) return loadFormats();
    }
    if (action === 'ie-upload') {
      const kind = target.dataset.kind;
      S.ieBusy = kind; render();
      try {
        const r = await call('clips.add', { id: S.project.id, kind });
        if (r) {
          S.clipList = r.items;
          const fresh = r.items.filter(x => x.kind === kind).at(-1);
          if (r.added && fresh) setProject(await call('clips.use', { id: S.project.id, role: kind, clipId: fresh.id }));
          toast(r.added ? (kind === 'intro' ? 'Intro' : 'Ending') + ' subido y elegido para este video' : (r.errors?.[0] || 'No se añadió nada'), !r.added);
          if (S.review) S.review = await call('review.check', { id: S.project.id }).catch(() => S.review);
        }
      } finally { S.ieBusy = null; }
      return render();
    }
    if (action === 'review-check') { S.review = await call('review.check', { id: S.project.id }); return render(); }
    if (action === 'review-go') { S.sectionId = target.dataset.section; const x = section(); S.tab = !x?.take ? 'grabacion' : x.steps?.limpiar ? 'edicion' : 'corte'; window.DirectReview?.open(S.sectionId); return render(); }
    if (action === 'hook-suggest') { target.disabled = true; S.hook = await call('hook.suggest', { id: S.project.id }); return render(); }
    if (action === 'hook-apply') { S.project = await call('hook.apply', { id: S.project.id, hook: S.hook }); render(); return toast('✨ Enganche puesto al inicio'); }
    if(action==='thumbs-prompts'){const plans=window.DirectProfiles.thumbnailPlans(S.project.title,S.project.settings.editorialProfile);const box=modal('<h2>Miniaturas y publicación</h2>'+plans.map((x,i)=>'<section class="dl-panel"><h3>'+esc(x.name)+'</h3><p>'+esc(x.title)+' · '+esc(x.text)+'</p><p>'+esc(x.composition)+'</p><textarea rows="5" readonly>'+esc(x.prompt)+'</textarea><button data-thumb-copy="'+i+'">Copiar prompt</button></section>').join('')+'<button id="dl-modal-close">Cerrar</button>');box.querySelector('#dl-modal-close').onclick=closeModal;box.querySelectorAll('[data-thumb-copy]').forEach(b=>b.onclick=()=>copyText(plans[Number(b.dataset.thumbCopy)].prompt).then(()=>toast('Prompt copiado')));return;}
    if (action === 'thumbs-make') { target.disabled = true; toast('Creando miniaturas…'); S.thumbs = await call('thumbs.make', { id: S.project.id, text: S.hook?.text || '' }); S.thumbPick = S.thumbs[0]; return render(); }
    if (action === 'thumb-pick') { S.thumbPick = target.dataset.name; return render(); }
    if (action === 'ai-test') { const t = await call('ai.test', { provider: target.dataset.p }); S.ai = await call('ai.status'); render(); return toast(t.ok ? '✔ Funciona' + (t.model ? ' (' + t.model + ')' : '') : 'No respondió bien', !t.ok); }
    if (action === 'ai-open') return call('ai.open', { provider: target.dataset.p });
    if (action === 'ai-pull') { toast('Bajando el modelo en Ollama (puede tardar)…'); await call('ai.ollama.pull', {}); S.ai = await call('ai.status'); render(); return toast('✔ IA local lista'); }
    if (action === 'whisper-small') { target.disabled = true; toast('Descargando Whisper «small» (una sola vez)…'); await call('whisper.install', { model: 'small' }); S.ai = await call('ai.status'); render(); return toast('✔ Whisper listo'); }
    if (action === 'brain-reset') { if (!confirm('¿Olvidar lo aprendido? Tu banco de fotos se conserva.')) return; await call('brain.reset'); S.ai = await call('ai.status'); return render(); }
    if(action==='brain-retention-channel'){target.disabled=true;try{S.retentionReport=await call('brain.retention.channel');S.ai=await call('ai.status');render();return toast('Retención sincronizada: '+S.retentionReport.measured+' videos');}finally{target.disabled=false;}}
    if (action === 'brain-retention') { const r = await call('brain.retention', { id: S.project.id }); S.ai = await call('ai.status'); render(); return toast('📈 Aprendido: algo nuevo cada ' + r.rhythm + ' s'); }
    if (action === 'tab') {
      if (Recorder.busy()) throw Error('Detén la grabación antes de cambiar de pestaña');
      if (S.tab === 'grabacion') await Recorder.close();
      window.DirectEditor?.stop();
      S.tab = target.dataset.tab;
      if (S.tab === 'grabacion') S.pending = await call('take.pending', { id: S.project.id }).catch(() => []);
      if (S.tab === 'ia') { S.ai = null; call('ai.status').then(a => { S.ai = a; if (S.tab === 'ia') render(); }).catch(e => toast(e.message, true)); }
      if (S.tab === 'exportar') {
        S.youtube = null; call('youtube.status').then(y => { S.youtube = y; if (S.tab === 'exportar') render(); }).catch(() => {});
        call('clips.list').then(list => { S.clipList = list; if (S.tab === 'exportar') render(); }).catch(() => {});
        loadFormats().catch(() => {});
      }
      return render();
    }
    if (action === 'select') {
      if (Recorder.busy()) throw Error('Detén la grabación antes de cambiar de sección');
      const cameraWasOn = Boolean(Recorder.stream());
      if (S.tab === 'grabacion' && Recorder.reviewing()) { await Recorder.close(); S.pending = await call('take.pending', { id: S.project.id }).catch(() => S.pending); }
      S.sectionId = id; S.proposal = null; S.entities = null; S.search = null; S.time = 0;
      if (S.tab === 'grabacion') { render(); if (cameraWasOn) Recorder.open().catch(e => toast(e.message, true)); return; }
      return render();
    }
    // Guion
    if (action === 'script-file') { const r = await call('script.file'); if (r) { S.preview = r; q('#dl-paste').value = r.text; render(); q('#dl-paste').value = r.text; } return; }
    if (action === 'script-detect') {
      const text = q('#dl-paste').value;
      if (!text.trim()) throw Error('Pega o sube un guion primero');
      S.preview = { text, name: S.preview?.name || '', format: S.preview?.format || 'pegado', sections: await call('script.parse', { text }) };
      const mode = q('#dl-mode').value;
      render();
      q('#dl-paste').value = text; q('#dl-mode').value = mode;
      return;
    }
    if (action === 'script-apply') {
      const mode = q('#dl-mode')?.value || 'replace';
      setProject(await call('script.apply', { id: S.project.id, text: S.preview.text, mode, at: S.sectionId, source: { name: S.preview.name, format: S.preview.format } }));
      S.preview = null;
      toast('Guion aplicado');
      return render();
    }
    if (action === 'script-cancel') { S.preview = null; return render(); }
    if (action === 'section-add') { setProject(await call('section.add', { id: S.project.id, title: 'Nueva sección', text: '' })); return render(); }
    if (action === 'section-up' || action === 'section-down') { setProject(await call('section.move', { id: S.project.id, sectionId: id, delta: action === 'section-up' ? -1 : 1 })); return render(); }
    if (action === 'section-remove') {
      const s = section(id);
      if (!confirm('¿Eliminar «' + fullName(s) + '»' + (s.take ? ' y su grabación' : '') + '?')) return;
      setProject(await call('section.remove', { id: S.project.id, sectionId: id, confirm: true }));
      return render();
    }
    // Grabación
    if (action === 'camera-on') return Recorder.open();
    if (action === 'rec-test') return Recorder.pretest(true);
    if (action === 'rec-force') return Recorder.force();
    if (action === 'pilot-settings') return pilotSettings();
    if (action === 'pilot-run') { const r = await call('auto.run', { id: S.project.id }); toast('Piloto automático: procesando ' + r.queued + ' sección(es)'); return; }
    if (action === 'copy-template') { await copyTemplate(); return; }
    if (action === 'card-find') {
      target.disabled = true; target.textContent = 'Buscando…';
      try {
        const r = await call('transition.findPhoto', { id: S.project.id, sectionId: id });
        setProject(r.project); toast('Foto para la cartela: ' + r.image.name + ' (búsqueda: ' + r.query + ')');
      } finally { render(); }
      return;
    }
    if (action === 'card-upload') {
      const r = await call('image.import', { id: S.project.id, sectionId: id });
      if (r.errors?.length) toast(r.errors[0], true);
      setProject(r.project);
      if (r.added?.length) return setCardImage(id, r.added[0].id);
      return render();
    }
    if (action === 'yt-suggest') {
      const meta = await call('youtube.suggest', { id: S.project.id });
      q('#dl-yt-title').value = meta.title; q('#dl-yt-desc').value = meta.description; q('#dl-yt-tags').value = meta.tags.join(', ');
      if (meta.comment && !q('#dl-yt-comment').value) q('#dl-yt-comment').value = meta.comment;
      await saveYouTube(); toast('Título, descripción, etiquetas y comentario sugeridos'); return;
    }
    if (action === 'lib-add') { const r = await call('library.add', { tags: q('#dl-lib-tags').value }); if (r.errors.length) toast(r.errors[0], true); S.library = r.items; return render(); }
    if (action === 'lib-remove') { if (!confirm('¿Quitar esta foto de la biblioteca?')) return; S.library = await call('library.remove', { id }); return render(); }
    if (action === 'rec-start' || action === 'rec-rest-start') return Recorder.begin();
    if (action === 'rec-count-cancel') return Recorder.cancelCount();
    if (action === 'rec-mark') return Recorder.mark('review');
    if (action === 'rec-mark-active') return Recorder.mark('active');
    if (action === 'rec-analyze') {
      if (Recorder.busy() || Recorder.reviewing()) throw Error('Finaliza la grabación antes de analizar');
      const id = S.project.id, sectionId = section().id;
      target.disabled = true; target.textContent = 'Analizando…'; toast('Analizando la toma original completa…');
      try {
        const report = await call('take.analyze', { id, sectionId });
        if (S.project?.id !== id) return;
        const s = S.project.sections.find(x => x.id === sectionId);
        if (s?.take) s.take.quality = report;
        const labels = { hueco:'Salto de imagen', fps:'FPS bajos', congelado:'Posible congelamiento', sincronizacion:'Desfase A/V', audio:'Salto de audio', pistas:'Pistas incompletas', tiempo:'Tiempos incorrectos', decodificacion:'Error al decodificar' };
        const box = modal('<h2>Fluidez de la toma original</h2><p>' + esc(report.fps.toFixed(2) + ' FPS · ' + report.frames + ' fotogramas · ' + report.missing + ' fotogramas posiblemente perdidos · ' + report.issueCount + ' alertas') + '</p>' +
          (report.ok ? '<p class="dl-ok">No se detectaron interrupciones con los umbrales de análisis.</p>' : '<p class="dl-warn">Revisa los intervalos señalados. No se cambió ninguna toma.</p><ul>' + report.issues.map(i=>'<li>'+esc((labels[i.kind]||i.kind)+' · '+i.start.toFixed(2)+'–'+i.end.toFixed(2)+' s')+'</li>').join('')+'</ul>') + '<button id="dl-modal-close">Cerrar</button>');
        box.querySelector('#dl-modal-close').onclick = closeModal;
        const note=q('#dl-active-quality'); if(note)note.textContent=report.fps.toFixed(1)+' FPS · '+report.issueCount+' alertas';
      } finally { target.disabled=false; target.textContent='Analizar fluidez'; }
      return;
    }
    if (action === 'rec-splice-start') return Recorder.startSplice();
    if (action === 'rec-splice-cancel') return Recorder.cancelSplice();
    if (action === 'rec-pause') return Recorder.pause();
    if (action === 'rec-stop') return Recorder.stop();
    if (action === 'rec-keep') return Recorder.keep();
    if (action === 'rec-retry') return Recorder.retry();
    if (action === 'recover-use') { if (Recorder.busy() || Recorder.reviewing()) throw Error('Finaliza primero la revisión de la grabación'); await call('take.inspect', { id: S.project.id, takeId: id }); const r = await call('take.commit', { id: S.project.id, takeId: id }); setProject(r.project); S.pending = await call('take.pending', { id: S.project.id }); toast('Toma recuperada'); return render(); }
    if (action === 'recover-discard') { if (Recorder.busy() || Recorder.reviewing()) throw Error('Finaliza primero la revisión de la grabación'); await call('take.discard', { id: S.project.id, takeId: id }); S.pending = await call('take.pending', { id: S.project.id }); return render(); }
    if (action === 'prompter-mode') {
      const mode = target.dataset.mode;
      await DirectPrompter.setMode(mode, Recorder.stream()).catch(e => { toast(e.message, true); return DirectPrompter.setMode('auto'); });
      view().querySelectorAll('[data-dl="prompter-mode"]').forEach(b => b.classList.toggle('active', b.dataset.mode === DirectPrompter.state().mode));
      return;
    }
    if (action === 'prompter-toggle' || action === 'rec-text') return Recorder.toggleText();
    if (action === 'prompter-back') return DirectPrompter.jump(-3);
    if (action === 'prompter-forward') return DirectPrompter.jump(3);
    if (action === 'prompter-reset') return DirectPrompter.reset();
    // Audio
    if (action === 'narrator-sample' || action === 'narrator-save') {
      if (S.exportBusy) throw Error('Termina o cancela la exportación antes de cambiar el narrador.');
      const voice = q('#dl-narrator-voice').value, speed = Number(q('#dl-narrator-speed').value);
      if (action === 'narrator-save') {
        S.narrator = await call('narrator.save', { voice, speed });
        if (S.project) setProject(await call('get', { id: S.project.id }));
        toast('Voz predeterminada guardada para todos los videos');
        return render();
      }
      const player = q('#dl-narrator-player');
      player.pause();
      target.disabled = true; const label = target.textContent; target.textContent = 'Preparando voz…';
      try {
        const sample = await call('narrator.sample', { voice, speed, text: q('#dl-narrator-text').value });
        player.hidden = false; player.src = sample.url; await player.play();
      } finally { target.disabled = false; target.textContent = label; }
      return;
    }
    if (action === 'audio-play') {
      target.disabled = true;
      try { const player = q('#dl-audio-player'); player.hidden = false; player.src = await call('audio.sample', { kind: target.dataset.kind, name: target.dataset.name }); await player.play(); }
      finally { target.disabled = false; }
      return;
    }
    if (action === 'audio-import') { const r = await call('audio.import', { id: S.project.id, kind: 'music', license: q('#dl-license').value }); if (r) { setProject(r.project); render(); } return; }
    if (action === 'audio-remove') { setProject(await call('audio.remove', { id: S.project.id, audioId: id })); return render(); }
    // Subtítulos
    if (action === 'transcribe') {
      const scope = target.dataset.scope;
      const r = await call('intel.transcribe', { id: S.project.id, sectionIds: scope === 'one' ? [S.sectionId] : null });
      setProject(r.project); S.progress = null; toast(r.sections.length + ' sección(es) transcritas en el equipo');
      return render();
    }
    if (action === 'cues-save') return saveCues();
    // Exportar
    if (action === 'export') {
      if (S.exportBusy) return;
      const id = S.project.id;
      S.exportBusy = true;
      saveRenderMode();
      startRenderClock('export');
      render();
      try {
        const entry = await call('export.start', { id, quality: target.dataset.quality, mode: renderMode() });
        if (S.project?.id === id) await refresh();
        toast((entry.quality === 'final' ? 'MP4 final listo · ' : 'Vista previa lista · ') + clock(entry.duration));
      } catch (e) { toast(e.message, true); }
      finally { S.exportBusy = false; S.progress = null; S.renderClock = null; await reloadRenderHistory(id).catch(e => toast(e.message, true)); render(); }
      if (S.project?.id === id && S.tab === 'exportar') loadFormats().catch(() => {});
      return;
    }
    if (action === 'render-warm-toggle') {try{localStorage.setItem('records-render-warm',warmEnabled()?'0':'1')}catch{};if(!warmEnabled())stopPrewarm();return render();}
    if (action === 'render-dismiss') { S.renderHistory = await call('render.dismiss', { id: S.project.id, jobId: target.dataset.job }); return render(); }
    if (action === 'render-play') return call('render.play', { id: S.project.id, file: target.dataset.file });
    if (action === 'export-cancel') { target.disabled = true; target.textContent = 'Cancelando…'; return call('export.cancel'); }
    if (action === 'exp-view') {
      S.expView = target.dataset.view;
      view().querySelectorAll('.dl-exp-pane').forEach(x => { x.hidden = x.dataset.pane !== S.expView; });
      view().querySelectorAll('.dl-exp-tabs button').forEach(x => { const on = x.dataset.view === S.expView; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on)); });
      return;
    }
    if (action === 'export-show') return call('open.export', { id: S.project.id, file: target.dataset.file });
    if (action === 'yt-guide') return call('youtube.open', { url: target.dataset.url });
    if (action === 'yt-connect') { S.youtube = await call('youtube.connect', { clientId: q('#dl-yt-id').value, clientSecret: q('#dl-yt-secret').value }); toast('YouTube conectado'); return render(); }
    if (action === 'yt-upload' || action === 'yt-upload-thumb') {
      await saveYouTube();
      S.uploadBusy = true;
      S.progress = { kind: 'youtube', percent: 0, message: 'Conectando con YouTube' };
      render();
      try {
        const result = await call('youtube.upload', { id: S.project.id, withThumbnail: action === 'yt-upload-thumb', thumbFile: S.thumbPick || null });
        if (result) toast('Publicado en YouTube: ' + result.url);
        await refresh();
      } finally { S.uploadBusy = false; S.progress = null; render(); }
      return;
    }
    if (action === 'yt-check') { await call('youtube.check', { id: S.project.id }); await refresh(); return render(); }
    if (action === 'rv-back') { S.fine = false; return render(); }
    if (window.DirectReview?.handles(action)) return window.DirectReview.click(action, target);
    if (window.DirectEditor?.handles(action)) return window.DirectEditor.click(action, target);
  }

  async function saveYouTube() {
    if (!q('#dl-yt-title')) return;
    const when = q('#dl-yt-when').value;
    setProject(await call('youtube.save', { id: S.project.id, youtube: { title: q('#dl-yt-title').value, description: q('#dl-yt-desc').value,
      tags: q('#dl-yt-tags').value.split(','), privacy: q('#dl-yt-privacy').value, madeForKids: q('#dl-yt-kids').checked,
      publishAt: when ? new Date(when).toISOString() : null, comment: q('#dl-yt-comment').value } }));
  }

  const RULE = '━━━━━━━━━━━━━━━━━━';
  function scriptTemplate(topic, selected = 'auto', config={}, playlists=[]) {
    const budget=window.DirectProfiles.budget(config);
    const tema = String(topic || '').trim() || '<TEMA>';
    return ['Escribe el guion de un video largo para el canal de fútbol Once Records sobre: ' + tema + '.',
      '',
      'PERFIL EDITORIAL: '+window.DirectProfiles.get(tema,selected).name+'. '+window.DirectProfiles.get(tema,selected).guide,
      'REGLAS DE FORMATO (obligatorias, el guion se importa automáticamente):',
      '1. Empieza con un gancho de 2-3 frases ANTES de la SECCIÓN 01, sin encabezado (será la introducción).',
      '2. Divide el resto en secciones numeradas. Cada sección empieza exactamente con estas tres líneas:',
      RULE, 'SECCIÓN 01 · TÍTULO CORTO', RULE,
      '3. Numera 01, 02, 03… sin saltos. Después del encabezado, deja una línea en blanco y escribe el texto narrable.',
      '4. SUBSECCIONES: divide cada sección en subsecciones de unos 30-45 segundos de lectura (80-110 palabras), cada una con una idea completa. Son solo para grabar en tomas cortas: no se leen en voz alta.',
      '   Cada subsección empieza con una línea propia, con el número de la sección, un punto y el número de la subsección:',
      '   ▸ SUBSECCIÓN 1.1 · TÍTULO CORTO',
      '   En la SECCIÓN 01 van 1.1, 1.2, 1.3…; en la SECCIÓN 02, 2.1, 2.2…; y así sucesivamente, sin saltos. Una sección corta (menos de 45 segundos) puede llevar una sola subsección.',
      '   La introducción (el gancho) no lleva subsecciones. Pon la marca [TRANSICIÓN] antes de la primera subsección. No uses marcas de música.',
      '5. Frases cortas, fáciles de leer en teleprompter. Nada de viñetas, tablas, negritas ni markdown.',
      'DURACIÓN: objetivo de '+budget.minutes+' minutos, con '+budget.overhead+' s de recursos no narrados. Escribe unas '+budget.words+' palabras narrables a '+budget.wpm+' palabras/minuto.',
      window.DirectProfiles.retentionGuide(config),
      ...window.DirectProfiles.engagementGuide(playlists),
      'Investiga y verifica nombres completos, clubes, temporadas, cifras y valores de mercado con fecha y moneda; no inventes datos. Prioriza información concreta y evita repetir ideas.',
      'DIRECCIÓN VISUAL: arranca con un gancho de montaje rápido, luego alterna fotografías relevantes y breves planos del presentador. No uses emojis, pegatinas ni textos decorativos. Cada fotografía debe aportar información distinta; no pidas imágenes solo para llenar tiempo.',
      '6. Cada subsección debe poder leerse sola: que no termine a mitad de una idea y que la siguiente empiece con una frase que enlace bien.',
      '7. Responde SOLO con el guion: sin introducciones, notas ni comentarios tuyos.',
      '',
      'MARCAS (van entre corchetes dentro del texto, justo donde deben ocurrir; no se leen en voz alta):',
      'Sin música de fondo. Conserva la voz y no insertes marcas de música;',
      '[TRANSICIÓN: estadio|túnel|césped|luces|gráfico|movimiento] al inicio de cada sección;',
      '[IMAGEN: jugador, club o estadio y año] justo antes de la frase correspondiente; especifica contexto, época y acontecimiento;',
      '[RITMO: rápido] en el gancho (1,5–3 s por imagen); [RITMO: normal] al desarrollar (4–6 s); [RITMO: lento] en explicaciones o emoción (6–8 s). Dura hasta la siguiente marca dentro de la toma;',
      '[CÁMARA: primer plano] en unas pocas opiniones, preguntas o afirmaciones: reserva 4–6 s solo para el presentador. No pongas IMAGEN en esa misma frase;',
      'Sugiere movimiento según el contenido: acercamiento breve para una revelación, paneo suave en equipos/estadios, movimiento lento en historia; sin efectos estridentes ni cambios mecánicos.',
      '[DATO: cifra y concepto] para cada estadística importante (ej. [DATO: 44 goles]);',
      'GRÁFICOS LOCALES: solo datos comprobados. [GRÁFICO: ficha | Nombre | Edad=19 años | Club=Equipo | Posición=Delantero]; [GRÁFICO: barras | Goles por año | 2024=12 | 2025=14]; [GRÁFICO: linea | Valor en millones EUR | 2024=8 | 2025=12]; [GRÁFICO: cronologia | Trayectoria | 2022=Debut | 2025=Nuevo club]; [GRÁFICO: comparacion | Goles en 2025 | Jugador A=12 | Jugador B=15]. Usa datos reales, no los de ejemplo. Máximo 4 filas.',
      'IDENTIDAD VISUAL: plantillas Once Records en verde oscuro/dorado. [GRÁFICO: ranking | Clasificación | 1=Nombre | 2=Nombre]; [GRÁFICO: marcador | Partido y fecha | Local=2 | Visitante=1]; [GRÁFICO: tactica | Esquema explicado | Zona A=Movimiento verificado | Zona B=Movimiento verificado]. No simules escudos ni banderas: usa recursos reales aprobados mediante IMAGEN. No inventes posiciones tácticas.',
      'Para comparar dos fotos aprobadas usa [GRÁFICO: fotos | Comparación | Jugador A=consulta exacta de imagen | Jugador B=consulta exacta de imagen]. No inventes fotos ni datos.',
      '[COMPOSICIÓN: A|B|C|D|E] solo si quieres forzar una distribución concreta;',
      '[CTA: suscribir] y [CTA: like] antes de sus respectivas frases habladas; [PREGUNTA: pregunta para los comentarios] antes de la pregunta hablada, una sola vez. Usa [TARJETA: ID | título] únicamente si la lista figura en el catálogo real.',
      '',
      'EJEMPLO DEL FORMATO:',
      '[RITMO: rápido] Gancho de dos o tres frases que atrapen desde el primer segundo.',
      '',
      RULE, 'SECCIÓN 01 · EL COMIENZO', RULE,
      '',
      '[TRANSICIÓN: estadio]',
      '',
      '▸ SUBSECCIÓN 1.1 · LA FAMILIA',
      'Texto narrable de la primera parte… [IMAGEN: Estadio Azteca 1986] Más texto…',
      '',
      '▸ SUBSECCIÓN 1.2 · EL PRIMER CLUB',
      'Texto narrable de la segunda parte… [DATO: 44 goles]',
      '',
      RULE, 'SECCIÓN 02 · SIGUIENTE TÍTULO', RULE,
      '',
      '[TRANSICIÓN: túnel]',
      '',
      '▸ SUBSECCIÓN 2.1 · TÍTULO CORTO',
      'Texto narrable…',
      '',
      '▸ SUBSECCIÓN 2.2 · TÍTULO CORTO',
      'Texto narrable…'].join('\n');
  }

  /** Portapapeles de Windows (proceso principal); si no responde, el del navegador. */
  async function copyText(text) {
    try { await call('clipboard.write', { text }); }
    catch { await navigator.clipboard.writeText(text); }
  }

  async function copyTemplate() {
    const project=S.project;
    let playlists=[];
    try { playlists=await call('youtube.playlists'); } catch(error){toast('No se pudieron consultar las listas de YouTube; el prompt no recomendará tarjetas.',true);}
    if(S.project?.id!==project?.id)return;
    const text = scriptTemplate(project?.title,q('#dl-script-profile')?.value || project?.settings?.editorialProfile || 'auto',project?.settings?.scriptBudget,playlists);
    try { await copyText(text); toast('Formato copiado' + (S.project?.title ? ' con el tema «' + S.project.title + '»' : '') + '. Pégalo en Claude.'); }
    catch { const root = modal('<h2>Formato del guion para Claude</h2><p class="dl-note">No se pudo copiar automáticamente. Selecciona el texto y cópialo con Ctrl+C.</p><textarea rows="16" readonly>' + esc(text) + '</textarea><div class="dl-row"><button class="secondary" id="dl-modal-close">Cerrar</button></div>'); root.querySelector('#dl-modal-close').onclick = closeModal; root.querySelector('textarea')?.select(); }
  }

  async function saveCues() {
    const s = section();
    const lines = [];
    let current = [];
    for (const w of s.transcript.words) { current.push(w); if (/[.!?…]$/.test(w.text) || current.length >= 12) { lines.push(current); current = []; } }
    if (current.length) lines.push(current);
    const words = [];
    view().querySelectorAll('[data-cue]').forEach(input => {
      const line = lines[Number(input.dataset.cue)];
      if (!line) return;
      const parts = input.value.trim().split(/\s+/).filter(Boolean);
      const start = line[0].start, end = line.at(-1).end;
      // Reparte las palabras corregidas en el tiempo original de la línea.
      parts.forEach((text, i) => words.push({ text, start: start + (end - start) * i / parts.length, end: start + (end - start) * (i + 1) / parts.length - 0.01 }));
      if (parts.length === line.length) parts.forEach((text, i) => Object.assign(words[words.length - parts.length + i], { start: line[i].start, end: line[i].end }));
    });
    setProject(await call('section.update', { id: S.project.id, sectionId: s.id, patch: { transcript: { takeId: s.take.id, words } } }));
    toast('Transcripción corregida');
    render();
  }

  function modal(html) {
    const root = document.getElementById('modal-root');
    root.hidden = false;
    root.innerHTML = '<div class="modalback"><div class="modal dl-modal">' + html + '</div></div>';
    return root;
  }
  function closeModal() { const root = document.getElementById('modal-root'); root.hidden = true; root.innerHTML = ''; }

  function modalRename(id) {
    const p = S.projects.find(x => x.id === id);
    const root = modal('<h2>Renombrar proyecto</h2><label class="dl-field">Título<input id="dl-rename" maxlength="120" value="' + esc(p.title) + '"></label><div class="dl-row">' +
      '<button id="dl-rename-ok">Guardar</button><button class="secondary" id="dl-modal-close">Cancelar</button></div>');
    root.querySelector('#dl-rename-ok').onclick = async () => { try { await call('rename', { id, title: root.querySelector('#dl-rename').value }); closeModal(); await loadHome(); render(); } catch (e) { toast(e.message, true); } };
    root.querySelector('#dl-modal-close').onclick = closeModal;
  }

  function modalDelete(id) {
    const p = S.projects.find(x => x.id === id);
    const root = modal('<h2>Eliminar proyecto</h2><p>Se borrarán el guion, las grabaciones, las imágenes y las exportaciones de <strong>' + esc(p.title) + '</strong>. No se puede deshacer.</p>' +
      '<label class="dl-field">Escribe el título para confirmar<input id="dl-confirm" autocomplete="off"></label><div class="dl-row"><button class="danger" id="dl-delete-ok" disabled>Eliminar definitivamente</button><button class="secondary" id="dl-modal-close">Cancelar</button></div>');
    const input = root.querySelector('#dl-confirm'), ok = root.querySelector('#dl-delete-ok');
    input.oninput = () => { ok.disabled = input.value !== p.title; };
    ok.onclick = async () => { try { await call('delete', { id, confirm: input.value }); closeModal(); await loadHome(); render(); toast('Proyecto eliminado'); } catch (e) { toast(e.message, true); } };
    root.querySelector('#dl-modal-close').onclick = closeModal;
  }

  // Guardado automático del guion (título y texto de cada sección).
  const timers = new Map();
  function autosave(sectionId, patch) {
    S.saving = 'Guardando…';
    const el = q('#dl-save'); if (el) el.textContent = S.saving;
    clearTimeout(timers.get(sectionId));
    timers.set(sectionId, setTimeout(async () => {
      try {
        const updated = await call('section.update', { id: S.project.id, sectionId, patch });
        const fresh = updated.sections.find(s => s.id === sectionId);
        const local = section(sectionId);
        if (local && fresh) Object.assign(local, { title: fresh.title, text: fresh.text });
        if (patch.title !== undefined) loadCards(sectionId);
        S.saving = 'Guardado automáticamente · ' + new Date().toLocaleTimeString('es-EC');
      } catch (error) { S.saving = 'No se pudo guardar: ' + error.message; toast(error.message, true); }
      const el2 = q('#dl-save'); if (el2) el2.textContent = S.saving;
    }, 600));
  }

  function settingsPatch(path, value) {
    const [group, key] = path;
    return call('settings.save', { id: S.project.id, settings: { [group]: { [key]: value } } }).then(p => { setProject(p); S.saving = 'Guardado automáticamente'; });
  }

  document.addEventListener('click', event => {
    const nav = event.target.closest('#sidebar [data-action]');
    if (nav) {
      const mine = { 'direct-long': false, 'semi-long': true }[nav.dataset.action];
      if (mine !== undefined && !(S.active && S.semi !== mine && Recorder.busy())) { event.preventDefault(); activate(mine).catch(e => toast(e.message, true)); return; }
      if (Recorder.busy()) { event.stopImmediatePropagation(); event.preventDefault(); toast('Detén la grabación antes de salir', true); return; }
      deactivate();
      return;
    }
    if (!S.active) return;
    if (event.target.id === 'dl-modal-close') return;
    const target = event.target.closest('[data-dl]');
    if (!target || !view().contains(target)) return;
    onClick(target).catch(error => { toast(error.message, true); console.error(error); });
  }, true);

  document.addEventListener('input', event => {
    if (!S.active || !view().contains(event.target)) return;
    const t = event.target;
    const sec = t.closest('[data-section]');
    if (S.tab === 'guion' && sec && t.dataset.field) {
      const s = section(sec.dataset.section);
      if (t.dataset.field === 'partTitle' && s.part) { s.part.title = t.value; return autosave(s.id, { partTitle: t.value, text: s.text }); }
      if (t.dataset.field === 'title') {
        s.title = t.value;
        for (const x of S.project.sections) if (s.part && x.part?.group === s.part.group) x.title = t.value;
      } else s.text = t.value;
      return autosave(s.id, { title: s.title, text: s.text });
    }
    if (t.id === 'dl-speed') DirectPrompter.setSpeed(t.value);
    if (t.id === 'dl-guide') DirectPrompter.setGuide(t.value);
    if (t.id === 'dl-size') DirectPrompter.setSize(t.value);
    if (t.id === 'dl-opacity') DirectPrompter.setOpacity(t.value);
    const out = t.parentElement?.querySelector('output');
    if (out && t.type === 'range') out.textContent = t.id === 'dl-sub-size' ? t.value : Math.round(t.value * 100) + '%';
    window.DirectEditor?.input(t);
  });

  document.addEventListener('change', event => {
    if (S.active && S.project && event.target?.classList?.contains('dl-fmt-comp')) {
      const t = event.target, f = S.fmt.format;
      call('formats.set', { id: S.project.id, format: f, key: t.dataset.key, comp: t.value || null })
        .then(d => { S.fmt.data = d; delete S.fmt.stills[f + t.dataset.key]; toast(t.value ? 'Composición elegida solo para ' + (f === 'tiktok' ? 'TikTok' : 'Facebook') : 'Vuelve a ser automática'); render(); }).catch(e => toast(e.message, true));
      return;
    }
    const ie = event.target?.id;
    if (S.active && S.project && (ie === 'dl-exp-intro' || ie === 'dl-exp-ending')) {
      const role = ie === 'dl-exp-intro' ? 'intro' : 'ending', t = event.target;
      call('clips.use', { id: S.project.id, role, clipId: t.value || null }).then(async p => { setProject(p); if (S.review) S.review = await call('review.check', { id: p.id }).catch(() => S.review); toast(t.value ? (role === 'intro' ? 'Intro: ' : 'Ending: ') + t.selectedOptions[0].textContent : role === 'intro' ? 'Sin intro' : 'Con la pantalla final generada'); render(); }).catch(e => toast(e.message, true));
      return;
    }
    if (!S.active || !view().contains(event.target)) return;
    const t = event.target;
    const run = promise => promise.catch(error => toast(error.message, true));
    if (t.id === 'dl-cam' || t.id === 'dl-mic') return run(Recorder.open());
    if (t.dataset.cardImage) return run(setCardImage(t.dataset.cardImage, t.value));
    if (t.id === 'dl-music-on') return run(settingsPatch(['music', 'enabled'], t.checked));
    if (t.id === 'dl-transition-music-on') return run(settingsPatch(['music', 'transitionEnabled'], t.checked));
    if (t.id === 'dl-transition-music-volume') return run(settingsPatch(['music', 'transitionVolume'], Number(t.value)));
    if (t.id === 'dl-intro-audio') return run(settingsPatch(['clips', 'introAudio'], t.checked));
    if (t.id === 'dl-ducking') return run(settingsPatch(['music', 'ducking'], t.checked));
    if (t.id === 'dl-music-volume') return run(settingsPatch(['music', 'volume'], Number(t.value)));
    if (t.id === 'dl-photofx-volume') return run(settingsPatch(['photoFx', 'volume'], Number(t.value)));
    if (t.id === 'dl-music-default') return run(settingsPatch(['music', 'defaultMood'], t.value));
    if (t.id === 'dl-voice') return run(settingsPatch(['voice', 'gain'], Number(t.value)));
    if(t.id.startsWith('dl-budget-')){const k=t.id.slice(10);call('settings.save',{id:S.project.id,settings:{scriptBudget:{[k]:Number(t.value)}}}).then(p=>{S.project=p;render();}).catch(e=>toast(e.message,true));return;}
    if(t.id==='dl-script-profile'){call('settings.save',{id:S.project.id,settings:{editorialProfile:t.value}}).then(p=>{S.project=p;}).catch(e=>toast(e.message,true));return;}
    if (t.id === 'dl-ai-on') { call('ai.options', { enabled: t.checked }).then(a => { S.ai = { ...S.ai, ...a }; }).catch(e => toast(e.message, true)); return; }
    if (t.id === 'dl-voice-enhance') return run(settingsPatch(['voice', 'enhance'], t.checked));
    if(t.id==='dl-card-style')return run(settingsPatch(['transitions','cardStyle'],t.value));
    if(t.id==='dl-card-intensity')return run(settingsPatch(['transitions','cardIntensity'],Number(t.value)));
    if(t.id==='dl-card-photo')return run(settingsPatch(['transitions','cardPhoto'],t.checked));
    if(t.id==='dl-card-voice')return run(settingsPatch(['transitions','narrator'],t.checked));
    if (t.id === 'dl-narrator-tone') return run(settingsPatch(['transitions', 'tone'], t.value));
    if (t.id === 'dl-sub-on') return run(settingsPatch(['subtitles', 'enabled'], t.checked));
    if (t.id === 'dl-sub-burn') return run(settingsPatch(['subtitles', 'burn'], t.checked));
    if (t.id === 'dl-sub-style') return run(settingsPatch(['subtitles', 'style'], t.value));
    if (t.id === 'dl-sub-size') return run(settingsPatch(['subtitles', 'size'], Number(t.value)));
    if (t.id === 'dl-sub-pos') return run(settingsPatch(['subtitles', 'position'], t.value));
    if (t.id === 'dl-sub-highlight') return run(settingsPatch(['subtitles', 'highlight'], t.checked));
    if (t.id === 'dl-sub-section') { S.sectionId = t.value; return render(); }
    if (['dl-yt-title', 'dl-yt-desc', 'dl-yt-tags', 'dl-yt-privacy', 'dl-yt-kids', 'dl-yt-when', 'dl-yt-comment'].includes(t.id)) return run(saveYouTube());
    if (t.dataset.libTags) return run(call('library.retag', { id: t.dataset.libTags, tags: t.value }).then(async () => { S.library = await call('library.list'); }));
    const row = t.closest('tr[data-section]');
    if (row && t.dataset.audio) {
      const sectionId = row.dataset.section;
      let patch;
      if (t.dataset.audio === 'music') patch = t.value.startsWith('own:') ? { musicId: t.value.slice(4) } : { musicId: null, mood: t.value.slice(5) };
      else patch = { volume: t.value === '' ? null : Number(t.value) / 100 };
      return run(call('section.update', { id: S.project.id, sectionId, patch: { audio: patch } }).then(setProject));
    }
    window.DirectEditor?.change(t);
  });

  document.addEventListener('keydown', event => {
    if (!S.active || S.tab !== 'grabacion' || /input|textarea|select/i.test(event.target.tagName)) return;
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) Recorder.toggleText(); }
    if (event.key === 'ArrowUp') { event.preventDefault(); DirectPrompter.jump(-1); }
    if (event.key === 'ArrowDown') { event.preventDefault(); DirectPrompter.jump(1); }
  });

  document.addEventListener('input',event=>{
    const t=event.target;if(!S.active||!S.project||!view().contains(t))return;
    const i=t.dataset?.chapterTime??t.dataset?.chapterTitle;
    if(i!==undefined){const c=q('[data-chapter-confirm="'+i+'"]');if(c)c.checked=false;}
  });
  document.addEventListener('dragover',event=>{
    if(S.active&&event.target.closest?.('#dl-chapter-drop'))event.preventDefault();
  });
  document.addEventListener('drop',event=>{
    if(!S.active||!event.target.closest?.('#dl-chapter-drop'))return;
    event.preventDefault();
    const file=event.dataTransfer?.files?.[0];
    if(!file)return;
    const source=window.studio.pathForFile?.(file);
    if(!source){toast('Usa Seleccionar MP4 para abrir el archivo',true);return;}
    importFinalChapterVideo(source).catch(e=>toast(e.message,true));
  });
  window.studio?.onDirectProgress?.(detail => {
    if(detail.kind==='final-chapters'){
      if(S.project?.id===detail.id){
        S.chapterMessage=detail.message+' · '+detail.percent+'%';
        const node=q('#dl-chapter-progress');if(node)node.textContent=S.chapterMessage;
      }
      return;
    }
    if (detail.kind==='render-warm'){if(warmSectionId===detail.sectionId)warmLabel='Preparación anticipada: '+detail.done+'/'+detail.total+' tramos';return;}
    if (detail.type === 'narrator') return toast(detail.message);
    if (detail.kind === 'render-result') {
      if (S.project?.id === detail.id) {
        S.renderHistory = [detail.result, ...S.renderHistory.filter(r => r.id !== detail.result.id)];
        if (S.active && !S.exportBusy) render();
      }
      return;
    }
    if (!S.active) return;
    if (detail.kind === 'capture') return Recorder.captureEvent(detail);
    if (S.semi || String(detail.kind || '').startsWith('semi')) return; // lo atiende semi.js
    if (detail.kind === 'master') {
      const s = S.project?.sections.find(x => x.id === detail.sectionId);
      if (s && detail.state === 'ready' && detail.take && s.take?.id === detail.take.id) { s.take = detail.take; if (S.tab === 'edicion') window.DirectEditor?.takeReady(s); }
      return;
    }
    if (detail.id && S.project && detail.id !== S.project.id) return;
    // Durante «Editar automáticamente» todo el avance va a la barra de la edición sencilla.
    if ((detail.kind === 'edit' || detail.kind === 'preview' || detail.kind === 'auto' || detail.kind === 'images') && window.DirectReview?.progress(detail)) return;
    if(detail.kind==='transcript-ready'){const s=S.project?.sections.find(x=>x.id===detail.sectionId);if(s?.take?.id===detail.transcript?.takeId&&!s.transcript?.edited)s.transcript=detail.transcript;return;}
    if (detail.kind === 'images-bg' || detail.kind === 'whisper') return;
    if(detail.kind==='visual-update'&&detail.project?.id===S.project?.id){S.project=detail.project;window.DirectReview?.visualUpdate?.(detail.project);return;}
    if (detail.kind === 'compose') {
      // Composiciones por foto listas: se actualizan las fotos y los bloques automáticos (lo manual no cambia).
      if (!S.project || S.project.id !== detail.id || !detail.project) return;
      S.project.images = detail.project.images;
      for (const s of S.project.sections) { const f = detail.project.sections.find(x => x.id === s.id); if (f) s.layouts = f.layouts; }
      if (!Recorder.busy() && !S.exportBusy) { render(); if (window.DirectWave?.refresh) window.DirectWave.refresh(); }
      return;
    }
    if(detail.kind==='meme-montage'){window.DirectReview?.progress(detail);return;}
    if (detail.kind === 'meme-pack') { window.DirectReview?.packProgress?.(detail); return; }
    if (detail.kind === 'images') {
      // Foto elegida desde la ventana de Google: se actualiza el editor al momento.
      if (detail.project && S.project?.id === detail.project.id) { S.project = detail.project; window.DirectWave?.refresh?.(); render(); }
      if (detail.project || detail.error) toast(detail.message || '', Boolean(detail.error));
      return;
    }
    // El avance de la edición y de las vistas previas solo se muestra en la propia edición (nunca como aviso flotante).
    if (detail.kind === 'edit' || detail.kind === 'preview' || detail.kind === 'memes') { view().querySelector('.dl-progress-float')?.remove(); S.progress = null; return; }
    if (detail.kind === 'auto') {
      if (detail.project && S.project) {
        // Solo se actualizan los datos que el piloto cambia; la toma en revisión y los textos abiertos se conservan.
        const fresh = detail.project;
        for (const s of S.project.sections) { const f = fresh.sections.find(x => x.id === s.id); if (f) Object.assign(s, { auto: f.auto, cuts: f.cuts, layouts: f.layouts, imageIds: f.imageIds, transcript: f.transcript, take: f.take, audio: f.audio, transition: f.transition }); }
        Object.assign(S.project, { images: fresh.images, youtube: fresh.youtube, exports: fresh.exports, autopilot: fresh.autopilot });
      }
      if (detail.state === 'listo' || detail.state === 'error' || detail.state === 'terminado') {
        S.progress = null;
        view().querySelector('.dl-progress-float')?.remove();
        if (detail.state !== 'listo' || S.tab !== 'grabacion') toast(detail.message, detail.state === 'error');
        const bar = view().querySelector('.dl-pilot');
        if (bar) bar.outerHTML = pilotBar();
        if (S.tab !== 'grabacion' && !Recorder.busy() && detail.state !== 'listo') render();
        return;
      }
      if (S.tab === 'grabacion') { const bar = view().querySelector('.dl-pilot small'); if (bar) bar.textContent = detail.message; return; }
    }
    const rendering = detail.kind === 'export' || detail.kind === 'formats';
    if (S.exportBusy && !rendering) return;
    if (rendering && S.renderClock) {
      const c = S.renderClock;
      S.renderClock = { ...c, received: Date.now(), elapsedSeconds: detail.elapsedSeconds ?? (Date.now() - c.started) / 1000, lastAdvanceSeconds: detail.lastAdvanceSeconds ?? 0, etaSeconds: detail.etaSeconds ?? null, etaScope:detail.etaScope||'total', speed: detail.speed ?? null, percent: detail.percent || 0, retrying: Boolean(detail.retrying), engine:detail.engine||c.engine,workers:detail.workers??c.workers,cached:detail.cached??c.cached,cpuPercent:detail.cpuPercent??c.cpuPercent,ramPercent:detail.ramPercent??c.ramPercent,diskFreeBytes:detail.diskFreeBytes??c.diskFreeBytes,diagnostics:detail.diagnostics??c.diagnostics,targetWorkers:detail.targetWorkers??c.targetWorkers,schedulerNote:detail.schedulerNote??c.schedulerNote };
    }
    S.progress = { kind: detail.kind, percent: detail.percent || 0, message: detail.message };
    const float = view().querySelector('.dl-progress-float');
    if (float) { float.querySelector('strong').textContent = detail.message || ''; float.querySelector('.dl-progress span').style.width = Math.max(0, Math.min(100, Number(detail.percent) || 0)) + '%'; }
    else if (S.page === 'project') { view().querySelector('.dl-shell')?.insertAdjacentHTML('beforeend', progressPanel()); }
    if (rendering) updateRenderClock();
  });

  window.DirectLong = { recorder: Recorder, setProject, activate, deactivate, busy: () => Recorder.busy() || S.exportBusy || S.uploadBusy || S.chapterBusy, state: S, call, render, refresh, section, fileUrl, esc, clock, btn, label, name, fullName, niceTitle, toast };
})();
