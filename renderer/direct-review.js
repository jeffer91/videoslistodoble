/**
 * Videos largos directos · Edición sencilla.
 *
 * Modo «Por secciones» (el normal): edición a mano, una subsección a la vez, en
 * 3 pasos (✂ Limpiar · 🖼 Imágenes y pantalla · ⭐ Extras) y «✅ Aprobar y
 * seguir». Nada se compone solo: la subsección empieza con tu toma tal cual.
 *
 * Modo «Video completo» (antiguo):
 * «✨ Editar automáticamente» lo hace todo (silencios, voz, ritmo con imágenes
 * en movimiento, transiciones con narrador, Suscríbete, música, subtítulos) y
 * prepara una vista previa del video completo. Después se revisa en 5 pasos,
 * cada uno con una lista de lo que hizo la app: ✓ dejar, ✗ quitar, ✎ cambiar.
 * El editor detallado queda en «Ajuste fino».
 */
(() => {
  const L = window.DirectLayout, Seq=window.DirectSequence;
  const STEPS = [['limpiar', '① Limpiar'], ['imagenes', '② Imágenes'], ['diversion', '③ Diversión'], ['ajustes', '④ Ajustes'], ['exportar', '⑤ Exportar']];
  const EFFECT_NAMES = { aparecer: 'Aparecer', deslizar: 'Deslizar', brillo: 'Brillo', in: 'Acercar', out: 'Alejar', pan: 'Paneo →', 'pan-r': 'Paneo ←', lapiz: 'Lápiz', pintura: 'Pintura', profundidad: 'Profundidad 2.5D', destacado: 'Jugador destacado', impacto: 'Impacto' };
  const EFFECT_ORDER = ['aparecer', 'deslizar', 'brillo', 'pintura', 'lapiz', 'destacado', 'impacto'];
  const SOUND_NAMES = { ding: 'Ding', boing: 'Boing', rasguno: 'Rasguño de disco', trombon: 'Trombón triste', pop: 'Pop', tambor: 'Ba-dum-tss', impacto: 'Impacto', whoosh: 'Whoosh' };
  const SOUND_ORDER = ['ding', 'boing', 'tambor', 'rasguno', 'trombon', 'pop', 'impacto', 'whoosh', 'dato', 'redoble', 'ninguno'];
  const R = { step: 'limpiar', busy: false, status: '', percent: 0, summary: null, mode: 'secciones', sec: null, tab: 'limpiar', search: null, timeline: null, clips: null, library: false, libPreview: null, busySection: null, view: 'editar', part: null, autoTried: {}, brain: null };
  const KIND = { pausa: 'Pausa', respiracion: 'Respiración', muletilla: 'Muletilla', click: 'Clic/ruido', repeticion: 'Frase repetida', inicio: 'Inicio de la toma', final: 'Final de la toma' };
  const LAYOUT_BUTTONS = [['A', 'Solo yo'], ['B', 'Los dos'], ['C', 'Yo pequeño'], ['D', 'Solo imagen'], ['E', 'Yo + fondo']];
  const TABS = [['imagenes', '🖼 Imágenes'], ['extras', '⭐ Extras']];
  /** Corte (paso 3) limpia todas las partes; Edición (paso 5) revisa imágenes y extras de cada una. */
  const phase = () => S?.tab === 'corte' ? 'corte' : 'edicion';
  let api = null, S = null;

  const D = () => window.DirectLong;
  const esc = v => D().esc(v);
  const clock = v => D().clock(v);
  const btn = (...a) => D().btn(...a);
  const project = () => S.project;
  const recorded = () => project().sections.filter(s => s.take);
  const pAllRecorded=()=>project().sections.length>0&&project().sections.every(s=>s.take);
  const imageOf = id => project().images.find(i => i.id === id);

  // ── Tiempos: toma → video completo de la vista previa ─────────────────────
  const groupKey = s => s.part?.group || s.id;
  /** Primeras partes de cada sección del guion (la lista de la izquierda). */
  const groups = () => project().sections.filter(s => !(s.part?.index > 0));
  const partsOf = first => project().sections.filter(s => groupKey(s) === groupKey(first));
  /** Subsección (o sección sin partes) que se edita: la elegida o la primera grabada sin aprobar. */
  const stepOk = (x, k = R.tab) => Boolean(x?.steps?.[k]);
  const cur = () => {const p=project(),all=p.sections;
    if(R.projectId!==p.id){R.projectId=p.id;R.sec=null;R.tab='limpiar';R.mode='secciones';R.search=null;R.library=false;R.view='editar';}
    const f=phase(),s=Seq.current(all,R.sec,f);if(s&&(R.sec!==s.id||!Seq.stepsOf(f).includes(R.tab)||!Seq.stepAllowed(s,R.tab))){R.sec=s.id;R.tab=Seq.nextStep(s,f);}return s;
  };
  const canVisit=id=>Seq.allowed(project().sections,id,phase());
  function goPart(id){if(!canVisit(id)){api.toast('Termina y aprueba la subsección anterior antes de avanzar.',true);return false;}R.sec=id;R.tab=Seq.nextStep(project().sections.find(s=>s.id===id),phase());R.search=null;R.view='editar';R.drawer=false;R.library=false;return true;}
  const STEP_NAME = { limpiar: 'Corte', imagenes: 'Imágenes', extras: 'Extras' };
  const currentGroup = () => { const c = cur(); return c ? partsOf(c)[0] : null; };
  const editingPart = () => cur();
  const labelOf = x => x.intro ? 'Intro' : x.part ? x.part.label : String(x.number).padStart(2, '0');
  const titleOf = x => x.part ? x.part.title || x.title : x.title;
  /** Vista previa en uso: la de la sección (modo por secciones) o la del video completo. */
  const activePreview = () => R.mode === 'secciones' ? currentGroup()?.preview : project().preview;
  function startOf(section) {
    const piece = activePreview()?.pieces?.find(p => p.kind === 'section' && p.sectionId === section.id);
    return piece ? piece.start : null;
  }
  const rangesOf = s => L.kept(s.cuts, s.take.duration);
  const outAt = (s,t) => {
    const base=startOf(s);if(base===null)return null;
    const pieces=activePreview()?.pieces?.filter(p=>p.kind==='section'&&p.sectionId===s.id)||[];
    const at=L.mapTime(rangesOf(s),t);
    const part=pieces.findLast(p=>p.baseStart!==undefined&&p.baseStart<=at+1e-6);
    return part?part.start+Math.min(part.duration,Math.max(0,at-part.baseStart)):base+at;
  };
  function takeAt(s, out) {
    const absolute=out+startOf(s);
    const piece=activePreview()?.pieces?.find(p=>p.kind==='section'&&p.sectionId===s.id&&absolute>=p.start&&absolute<p.start+p.duration);
    if(piece?.baseStart!==undefined)out=piece.baseStart+absolute-piece.start;
    let acc = 0;
    for (const r of rangesOf(s)) { const len = r.end - r.start; if (out <= acc + len) return r.start + Math.max(0, out - acc); acc += len; }
    return s.take.duration;
  }
  /** Parte (sección o subsección) que se ve en el segundo `t` de la vista previa. */
  function sectionAtTime(t) {
    const piece = (activePreview()?.pieces || []).filter(p => p.kind === 'section').find(p => t >= p.start && t < p.start + p.duration);
    return piece ? project().sections.find(s => s.id === piece.sectionId) : null;
  }
  // La app compara la huella del proyecto con la de la vista previa (edit.summary).
  const stale = () => R.mode === 'secciones' ? Boolean(currentGroup()?.preview && R.summary?.groups?.[groupKey(currentGroup())]?.stale) : Boolean(project().preview && R.summary?.stale);
  const nameOf = s => D().fullName(s);

  // ── Pantalla ──────────────────────────────────────────────────────────────
  const legacyKey=()=>project().id+'|'+R.mode+'|'+(R.mode==='secciones'?cur()?.id:'video');
  const legacyAttrs=()=> ' data-key="'+esc(legacyKey())+'"'+(R.mmLegacyOpen===legacyKey()?' open':'');
  // A panel refresh must not collapse the controls currently being edited.
  document.addEventListener('toggle',e=>{
    const el=e.target;if(!el?.matches?.('details.rv-mm-legacy')||!el.isConnected||el.dataset.key!==legacyKey())return;
    const body=el.querySelector('.rv-mm-legacy-body');
    if(el.open){R.mmLegacyOpen=el.dataset.key;if(body&&!body.dataset.loaded){body.innerHTML=legacyMemePanel(cur());body.dataset.loaded='1';}const panel=el.closest('#rv-panel');if(panel)panel._lastHtml=null;}
    else if(R.mmLegacyOpen===el.dataset.key){R.mmLegacyOpen=null;if(body){body.replaceChildren();delete body.dataset.loaded;}const panel=el.closest('#rv-panel');if(panel)panel._lastHtml=null;}
  },true);
  function html(state) {
    S = state;closeQuick();closeBrowser();
    const p = project();cur();if(phase()==='corte'||!p.sections.every(s=>Seq.done(s)))R.mode='secciones';
    if (!p.sections.some(s => s.take)) return '<div class="dl-empty"><h2>Primero graba y aprueba alguna parte</h2>' + btn('tab', 'Ir a Grabación', '', 'data-tab="grabacion"') + '</div>';
    const preview = p.preview;
    const seconds = p.settings.rhythm?.seconds || 4;
    const modes = phase() === 'corte' ? '' : '<nav class="rv-modes">' + btn('rv-mode', 'Por secciones', R.mode === 'secciones' ? 'active' : '', 'data-mode="secciones"') + btn('rv-mode', 'Video completo', R.mode === 'video' ? 'active' : '', 'data-mode="video"') + '</nav>';
    if (R.mode === 'secciones') return '<div class="rv rv-compact">' + sectionsHtml(modes) + '</div>';
    return '<div class="rv">' + modes +
      '<div class="rv-top">' + btn('rv-auto', preview ? '✨ Volver a editar automáticamente' : '✨ Editar automáticamente', 'rv-auto', R.busy ? 'disabled' : '') +
        '<label class="rv-rhythm">Ritmo <select id="rv-rhythm">' + [[3, 'Intenso · cambio cada 3 s'], [4, 'Normal · cada 4 s'], [5, 'Tranquilo · cada 5 s']]
          .map(([v, t]) => '<option value="' + v + '"' + (v === seconds ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        '<span class="rv-status" id="rv-status">' + statusHtml() + '</span>' +
        '<button class="rv-link" data-dl="rv-fine">Ajuste fino</button></div>' +
      '<nav class="rv-steps">' + STEPS.map(([id, t]) => '<button data-dl="rv-step" data-step="' + id + '" class="' + (R.step === id ? 'active' : '') + '">' + t + '</button>').join('') + '</nav>' +
      '<div class="rv-main"><section class="rv-player">' + playerHtml() + '</section><div class="rv-panel" id="rv-panel">' + panelHtml() + '</div></div></div>';
  }

  function statusHtml() {
    if (R.busy) return '<span class="rv-bar"><span style="width:' + R.percent + '%"></span></span> ' + esc(R.status);
    if (!project().preview) return 'Pulsa el botón y la app edita todo sola. Después revisas y cambias lo que quieras.';
    return '';
  }

  function playerHtml() {
    const p = project();
    if (R.mode === 'secciones') {
      const g = currentGroup();
      const parts = partsOf(g);
      const views = '';
      if (R.view === 'editar') return window.DirectWave ? window.DirectWave.html(editingPart(g), S) : '';
      if (!g?.preview) return views + '<div class="rv-empty"><p>Aquí ves la sección montada (intro, imágenes animadas, narrador)' + (parts.length > 1 ? ', con sus ' + parts.length + ' partes unidas' : '') + '.</p>' + btn('rv-refresh', '🎬 Montar la sección', '', R.busy ? 'disabled' : '') + '</div>';
      return views + (stale() ? '<div class="rv-stale">Hiciste cambios ' + btn('rv-refresh', '↻ Actualizar vista previa', 'secondary', R.busy ? 'disabled' : '') + '</div>' : '') +
        '<video id="rv-video" controls preload="metadata" src="' + D().fileUrl(g.preview.file) + '"></video>' + underHtml();
    }
    if (!p.preview) return '<div class="rv-empty"><p>Aquí verás el video completo, ya editado.</p></div>';
    return (stale() ? '<div class="rv-stale">Hiciste cambios ' + btn('rv-refresh', '↻ Actualizar vista previa', 'secondary', R.busy ? 'disabled' : '') + '</div>' : '') +
      '<video id="rv-video" controls preload="metadata" src="' + D().fileUrl(p.preview.file) + '"></video>' + underHtml();
  }

  function underHtml() {
    return '<div class="rv-under"><small id="rv-where">' + esc(watching()) + '</small><span>' +
        btn('rv-rerecord', '🎙 Volver a grabar esta parte', 'secondary', 'title="Graba de nuevo la sección o subsección que estás viendo"') +
        btn('rv-resume', '🎙 Regrabar desde aquí', 'secondary', 'title="Conserva lo bueno hasta este segundo y grabas solo lo que sigue"') + '</span></div>';
  }

  function watching(t = 0) {
    const s = sectionAtTime(t);
    return s ? 'Estás viendo: ' + nameOf(s) : 'Transición o pantalla final';
  }

  /** Fila de una lista: momento (salta en el video), texto y acciones. */
  function row({ at, thumb = '', text, sub = '', actions = '', off = false }) {
    return '<li class="rv-item' + (off ? ' off' : '') + '">' +
      (at !== null && at !== undefined ? '<button class="rv-time" data-dl="rv-seek" data-t="' + at.toFixed(2) + '">' + clock(at) + '</button>' : '<span class="rv-time muted">—</span>') +
      (thumb ? '<img class="rv-thumb" src="' + thumb + '" alt="">' : '') +
      '<span class="rv-text">' + esc(text) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="rv-actions">' + actions + '</span></li>';
  }
  const list = (items, empty) => items.length ? '<ol class="rv-list">' + items.join('') + '</ol>' : '<p class="dl-note">' + empty + '</p>';
  const data = (s, extra) => 'data-section="' + esc(s.id) + '" ' + extra;

  function panelHtml() {
    const p = project();
    if (R.step === 'limpiar') {
      const removed = recorded().reduce((n, s) => n + s.take.duration - L.keptDuration(s.cuts, s.take.duration), 0);
      const total = recorded().reduce((n, s) => n + L.keptDuration(s.cuts, s.take.duration), 0);
      const cuts = recorded().flatMap(s => (s.cuts || []).filter(c => c.auto).map(c => ({ s, c })));
      const profile = p.settings.voice.profile;
      return '<h2>Limpiar</h2><p class="rv-big">Se quitaron <strong>' + clock(removed) + '</strong> de silencios y repeticiones · quedan ' + clock(total) + ' de voz</p>' +
        '<div class="rv-choice"><span>Voz</span>' + [['natural', 'Limpia'], ['locutor', 'Locutor'], ['original', 'Original']].map(([v, t]) =>
          '<button data-dl="rv-voice" data-voice="' + v + '" class="' + (profile === v ? 'active' : '') + '">' + t + '</button>').join('') + '</div>' +
        '<p class="dl-note">«Limpia» quita el ruido con IA; «Locutor» además da más presencia. Se aplica al exportar.</p>' +
        list(cuts.slice(0, 300).map(({ s, c }) => row({ at: outAt(s, c.start), text: c.reason || 'Corte', sub: nameOf(s) + ' · ' + (c.end - c.start).toFixed(1).replace('.', ',') + ' s', off: c.enabled === false,
          actions: c.enabled === false ? btn('rv-cut', '✓ Quitar de nuevo', 'secondary', data(s, 'data-cut="' + esc(c.id) + '" data-on="1"')) : btn('rv-cut', '✗ Dejarlo', 'secondary', data(s, 'data-cut="' + esc(c.id) + '" data-on="0" title="Recupera este trozo en el video"')) })),
          'Sin cortes automáticos. Pulsa «✨ Editar automáticamente».');
    }
    if (R.step === 'imagenes') {
      const images = recorded().flatMap(s => s.layouts.filter(l => l.imageId && DirectLayout.usesImage(l.layout)).map(l => ({ s, l })));
      const transitions = p.sections.filter(s => !s.intro && !(s.part?.index > 0) && s.take);
      return '<h2>Imágenes y transiciones</h2><p class="rv-big"><strong>' + new Set(images.map(x => x.l.imageId)).size + '</strong> imágenes distintas, todas en movimiento</p>' +
        list(images.map(({ s, l }) => { const img = imageOf(l.imageId); return row({ at: outAt(s, l.start), thumb: img ? D().fileUrl(img.file) : '', text: img?.name || 'Imagen', sub: (EFFECT_NAMES[l.effect] || 'Movimiento') + ' · ' + nameOf(s),
          actions: btn('rv-effect', '✎ Efecto', 'secondary', data(s, 'data-layout="' + esc(l.id) + '" title="Cambia el movimiento de la imagen"')) + btn('rv-swap', '↻ Otra', 'secondary', data(s, 'data-layout="' + esc(l.id) + '" title="Otra imagen distinta"')) + btn('rv-unimage', '✗', 'secondary', data(s, 'data-layout="' + esc(l.id) + '" title="Quitar la imagen (se ve tu cara)"')) }); }),
          'Aún no hay imágenes.') +
        '<h3>Transiciones</h3>' + list(transitions.map(s => row({ at: startOf(s) !== null ? Math.max(0, startOf(s) - 0.1) : null, text: s.transition.title || s.title,
          sub: (s.transition.enabled === false ? 'Sin transición' : s.transition.narrator === false ? 'Sin narrador' : '🎙 Con narrador'),
          actions: btn('rv-transition', s.transition.enabled === false ? '✓ Activar' : '✗ Quitar', 'secondary', data(s, '')) + (s.transition.enabled === false ? '' : btn('rv-narrator', s.transition.narrator === false ? '🎙 Narrador' : '✗ Narrador', 'secondary', data(s, ''))) })), 'Sin transiciones.');
    }
    if (R.step === 'diversion') {
      const zooms = recorded().flatMap(s => s.layouts.filter(l => l.layout === 'A' && l.punch > 1.01).map(l => ({ s, l })));
      const fun = recorded().flatMap(s => (s.reactions || []).filter(r => r.source !== 'sugerido' && r.source !== 'descartado').map(r => ({ s, r }))).sort((a, b) => (outAt(a.s, a.r.start) ?? 0) - (outAt(b.s, b.r.start) ?? 0));
      const memes = p.memes || [];
      const memeOf = id => memes.find(m => m.id === id);
      return montagePanel()+'<details class="rv-mm-legacy"'+legacyAttrs()+'><summary>Reacciones anteriores y zooms</summary><h2>Diversión</h2><p class="rv-big"><strong>' + fun.length + '</strong> reacciones · ' + memes.length + ' memes en tu carpeta</p>' +
        '<div class="rv-choice">' + btn('rv-fun-add', '＋ Reacción aquí', '', 'title="Añade un texto con sonido en el segundo que estás viendo"') + btn('rv-global-library', 'Biblioteca general', 'secondary') + '</div>' +
        list(fun.map(({ s, r }) => {
          const meme = r.kind === 'meme' ? memeOf(r.memeId) : null;
          const body = r.kind === 'meme' ? (meme?.name || 'Meme') : r.text;
          return '<li class="rv-item"><button class="rv-time" data-dl="rv-seek" data-t="' + (outAt(s, r.start) ?? 0).toFixed(2) + '">' + clock(outAt(s, r.start) ?? 0) + '</button>' +
            (meme ? '<span class="rv-thumb rv-meme">' + (meme.kind === 'image' ? '<img src="' + D().fileUrl(meme.file) + '" alt="">' : '🎞') + '</span>' : '<span class="rv-thumb rv-emoji">💥</span>') +
            '<span class="rv-text">' + (r.kind === 'texto' ? '<input class="rv-fun-text" data-section="' + esc(s.id) + '" data-reaction="' + esc(r.id) + '" value="' + esc(r.text) + '" maxlength="24">' : esc(body)) +
            '<small>' + (r.sound && r.sound !== 'ninguno' ? '🔊 ' + esc(SOUND_NAMES[r.sound] || r.sound) : 'Sin sonido') + ' · ' + esc(nameOf(s)) + '</small></span>' +
            '<span class="rv-actions">' + btn('rv-fun-sound', '🔊', 'secondary', data(s, 'data-reaction="' + esc(r.id) + '" title="Cambiar el sonido"')) +
              btn('rv-fun-del', '✗', 'secondary', data(s, 'data-reaction="' + esc(r.id) + '" title="Quitar"')) + '</span></li>';
        }), 'Sin reacciones. Pulsa «✨ Editar automáticamente» o «＋ Reacción aquí».') +
        '<p class="dl-note">Los memes se administran en la Biblioteca general.</p>' +
        (memes.length ? '<h3>Tus memes</h3><div class="rv-memes">' + memes.map(m => '<span class="rv-memebox" title="' + esc(m.name) + '">' + (m.kind === 'image' ? '<img src="' + D().fileUrl(m.file) + '" alt="">' : '<video src="' + D().fileUrl(m.file) + '" muted preload="metadata"></video>') +
          btn('rv-meme-del', '✗', 'secondary', 'data-meme="' + esc(m.id) + '" title="Quitar de este proyecto"') + '</span>').join('') + '</div>' : '') +
        '<h3>Zooms a tu cara</h3>' + list(zooms.map(({ s, l }) => row({ at: outAt(s, l.start), text: 'Zoom a la cara', sub: nameOf(s), actions: btn('rv-unzoom', '✗', 'secondary', data(s, 'data-layout="' + esc(l.id) + '" title="Quitar el zoom"')) })), 'Sin zooms.')+'</details>';
    }
    if (R.step === 'ajustes') {
      return '<h2>Ajustes</h2>' +
        '<div class="rv-choice"><span>Suscríbete cada</span>' + [2, 3, 4].map(n => '<button data-dl="rv-every" data-every="' + n + '" class="' + ((p.settings.cta.every || 3) === n ? 'active' : '') + '">' + n + ' min</button>').join('') + '</div>' +
        '<label class="dl-check"><input type="checkbox" id="rv-subs" ' + (p.settings.subtitles.enabled && p.settings.subtitles.burn ? 'checked' : '') + '> Subtítulos grandes palabra a palabra en el video</label>';
    }
    const sum = R.summary;
    const seconds = p.settings.rhythm?.seconds || 4;
    const missing = p.sections.filter(s => !s.take);
    const check = (ok, text) => '<li class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ ' : '⚠ ') + esc(text) + '</li>';
    return '<h2>Exportar</h2><ul class="rv-checks">' +
      check(!missing.length, missing.length ? missing.length + ' partes sin grabar' : 'Todo grabado y aprobado') +
      (sum ? check(sum.longest <= seconds + 0.1, 'Tramo más largo sin cambios: ' + sum.longest.toFixed(1).replace('.', ',') + ' s (máx. ' + seconds + ' s)') +
        check(sum.repeated === 0, sum.images + ' imágenes distintas' + (sum.repeated ? ' · ' + sum.repeated + ' repetidas' : ' · ninguna repetida')) : '<li>Calculando…</li>') +
      check(Boolean(p.preview) && !stale(), p.preview ? (stale() ? 'La vista previa no tiene tus últimos cambios' : 'Vista previa al día · ' + clock(p.preview.duration)) : 'Sin vista previa') +
      '</ul>' + btn('rv-export', '⬇ Exportar el video final', 'rv-auto') + '<p class="dl-note">Aquí se une todo. Después podrás publicarlo en YouTube.</p>';
  }

  // ── Por secciones ─────────────────────────────────────────────────────────
  function stateOf(x) {
    if (!x.take) return ['🎙', 'Falta grabar'];
    if (Seq.done(x, phase())) return ['✅', phase() === 'corte' ? 'Corte listo' : 'Aprobada'];
    return ['✏️', 'Falta ' + (phase() === 'corte' ? ['limpiar'] : ['limpiar', 'imagenes', 'extras']).filter(k => !stepOk(x, k)).map(k => STEP_NAME[k]).join(', ')];
  }
  /** Marcas ✂ 🖼 ⭐ de una parte: verdes = paso aprobado. */
  const marks = x => x.take && phase() === 'edicion' ? '<span class="rv-marks">' + [['imagenes', '🖼'], ['extras', '⭐']].map(([k, i]) => '<i class="' + (stepOk(x, k) ? 'ok' : '') + '" title="' + STEP_NAME[k] + (stepOk(x, k) ? ' aprobado' : ' pendiente') + '">' + i + '</i>').join('') + '</span>' : '';
  /** Partes grabadas en orden (para ◀ ▶). */
  const takenParts = () => project().sections.filter(x => x.take);

  function sectionsHtml(modes = '') {
    const c = cur();
    if (!c) return '';
    R.sec = c.id;
    const item = x => { const [icon, label] = stateOf(x); return '<li><button data-dl="rv-sec" data-id="' + esc(x.id) + '" '+(canVisit(x.id)?'':'disabled title="Aprueba primero las partes anteriores"')+' class="' + (x.id === c.id ? 'active' : '') + (x.part ? ' rv-sub' : '') + '"><span class="rv-sec-icon">' + icon + '</span><span><strong>' + esc(labelOf(x) + ' · ' + titleOf(x)) + '</strong><small>' + esc(label) + '</small></span>' + marks(x) + '</button></li>'; };
    const gdur = g => R.timeline?.groups?.[groupKey(g)];
    const list = groups().map(g => {
      const parts = partsOf(g);
      const d = gdur(g) ? ' · ' + clock(gdur(g)) : '';
      return parts.length > 1 ? '<li class="rv-grp">' + esc(String(g.number).padStart(2, '0') + ' · ' + g.title + d) + '</li>' + parts.map(item).join('') : item(g);
    }).join('');
    const all = project().sections, done = all.filter(x => Seq.done(x, phase())).length;
    const allDone = all.every(x => x.approved);
    // Barra única arriba: parte (abre la lista), pasos, reloj, ver, regrabar y aprobar.
    const bar = '<div class="rv-topbar">' + btn('rv-prev', '◀', 'secondary rv-nav', 'title="Parte anterior" aria-label="Parte anterior"') +
      btn('rv-drawer', '☰ ' + labelOf(c) + ' · ' + titleOf(c) + ' ▾', 'secondary rv-drawer-btn', 'title="Ver todas las secciones (' + done + '/' + all.length + ' listas)"') + btn('rv-next', '▶', 'secondary rv-nav', 'title="Parte siguiente" aria-label="Parte siguiente" '+(Seq.done(c,phase())&&all[all.indexOf(c)+1]&&canVisit(all[all.indexOf(c)+1].id)?'':'disabled')) +
      (c.take && !R.library && phase() === 'edicion' ? '<nav class="rv-steps3">' + TABS.map(([id, t]) => '<button data-dl="rv-tab" data-tab="' + id + '" '+(Seq.stepAllowed(c,id)?'':'disabled title="Aprueba el paso anterior"')+' class="' + (R.tab === id ? 'active' : '') + (stepOk(c, id) ? ' done' : '') + '">' + t + '</button>').join('') + '</nav>' : '') +
      clockHtml(c) +
      '<span class="rv-topbar-right">' +
      (c.take && !R.library ? '<span class="rv-views">' + btn('rv-view', '✂ En vivo', R.view === 'editar' ? 'active' : '', 'data-view="editar" aria-label="✂ Editar en vivo" title="Editar en vivo"') + btn('rv-view', '🎬 Final', R.view === 'resultado' ? 'active' : '', 'data-view="resultado" aria-label="🎬 Resultado final" title="El video ya montado (intro, imágenes animadas, narrador)"') + '</span>' +
        '<details class="rv-menu"><summary title="Volver a grabar">🎙</summary><div>' + btn('rv-rerecord', '🎙 Volver a grabar esta parte', 'secondary') + btn('rv-resume', '🎙 Regrabar desde aquí', 'secondary') + '</div></details>' : '') +
      (!c.take || R.library ? '' : stepOk(c) ? '<span class="rv-ok">✅ ' + STEP_NAME[R.tab] + ' aprobado</span>' + btn('rv-unapprove', '✏️ Editar de nuevo', 'secondary') :
        btn('rv-approve', '✅ Aprobar', 'rv-auto', 'aria-label="✅ Aprobar y seguir" ' + (R.busy ? 'disabled' : 'title="Aprueba y pasa a lo siguiente"'))) +
      '</span><div class="rv-status" id="rv-status">' + (R.busy ? statusHtml()+(R.visualRunning?btn('rv-visual-cancel','Detener búsqueda','secondary'):'') : '') + '</div></div>';
    // Lista de secciones, intro/ending y exportar: solo cuando la abres.
    const drawer = R.drawer ? '<div class="rv-drawer"><div class="rv-drawer-head">' + modes + btn('rv-drawer', '✕', 'secondary', 'title="Cerrar"') + '</div><small>' + done + '/' + all.length + ' partes listas</small><ol class="rv-seclist">' + list + '</ol>' + (phase() === 'corte' ? '' : clipsBox()) +
      (phase() === 'corte' ? '' : allDone ? btn('rv-export', '⬇ Ir a exportar', 'rv-auto') : '<p class="dl-note">Cuando todas estén ✅ se une y se exporta el video.</p>') + '</div>' : '';
    if (R.library) return bar + drawer + '<div class="rv-sec-main">' + libraryHtml() + '</div>';
    if (!c.take) return bar + drawer + '<div class="rv-sec-main"><p class="dl-note">Graba esta parte para editarla. ' + btn('tab', 'Ir a Grabación', 'secondary', 'data-tab="grabacion"') + '</p></div>';
    if (!Seq.stepAllowed(c, R.tab)) return bar + drawer + '<div class="dl-empty"><h2>Falta el corte de «' + esc(labelOf(c) + ' · ' + titleOf(c)) + '»</h2><p>Termina el corte de esta parte para editar sus imágenes.</p>' + btn('rv-open', 'Ir a Corte', '', 'data-to="corte" data-id="' + esc(c.id) + '"') + '</div>';
    S.rvStep = R.tab;
    return bar + drawer + '<div class="rv-work rv-work-' + R.tab + '"><section class="rv-player">' + playerHtml() + '</section><div class="rv-panel" id="rv-panel">' + sectionPanel(c) + '</div></div>' +
      (R.view === 'editar' && window.DirectWave ? window.DirectWave.bottom(editingPart(), S) : '');
  }

  const usedImages = parts => new Set(parts.flatMap(x => x.layouts.filter(l => l.imageId && DirectLayout.usesImage(l.layout)).map(l => l.imageId)));
  const effectSelect = (attrs, value) => '<select class="rv-effect" ' + attrs + '>' + EFFECT_ORDER.map(e => '<option value="' + e + '"' + (e === value ? ' selected' : '') + '>' + EFFECT_NAMES[e] + '</option>').join('') + '</select>';

  // ── Contador del tiempo del video ──────────────────────────────────────────
  /** Duración del video final (intro, transiciones, partes sin lo cortado, ending) y de la parte que editas. */
  function clockHtml(c) {
    const t = R.timeline;
    const part = c?.take ? L.keptDuration(c.cuts, c.take.duration) : null;
    const extra=c?.id?(t?.memesBySection?.[c.id]||0):0;
    const removed = c?.take ? c.take.duration - part : 0;
    const tip = t ? [t.intro ? 'Intro ' + clock(t.intro) : '', 'Partes ' + clock(t.sections), t.memes ? 'Memes +' + clock(t.memes) : '', t.transitions ? 'Transiciones ' + clock(t.transitions) : '', t.ending ? 'Ending ' + clock(t.ending) : '', t.endscreen ? 'Pantalla final ' + clock(t.endscreen) : '', t.removed ? 'Cortado ' + clock(t.removed) : ''].filter(Boolean).join(' · ') : '';
    return '<div class="rv-clock" id="rv-clock" title="' + esc(tip) + '"><span>⏱ Video final <b>' + (t ? clock(t.total) : '…') + '</b></span>' +
      (part !== null ? '<span>Esta parte <b>' + clock(part+extra) + '</b>' + (extra>0?' <small>(+'+clock(extra)+' memes)</small>':'') + (removed > 0.05 ? ' <small>(−' + clock(removed) + ')</small>' : '') + '</span>' : '') +
      (t ? '<small class="rv-clock-tip">' + esc(tip) + '</small>' : '') + '</div>';
  }
  let clockTimer = null;
  /** Vuelve a pedir la duración al backend (tras cada cambio) y actualiza el contador sin redibujar. */
  function refreshClock(delay = 250) {
    clearTimeout(clockTimer);
    clockTimer = setTimeout(async () => {
      if (!S || !api || !project()) return;
      const id=project().id,version=project().updatedAt,key=id+'|'+version;if(R.timelineFor===key||R.timelinePending===key)return;
      R.timelinePending=key;
      try{const result=await api.call('timeline.summary',{id});if(project()?.id!==id||project().updatedAt!==version)return;R.timeline=result;R.timelineFor=key;}catch{return;}finally{if(R.timelinePending===key)R.timelinePending=null;}
      const el = document.getElementById('rv-clock');
      if (el) el.outerHTML = clockHtml(cur());
      for (const g of groups()) {
        const li = [...document.querySelectorAll('.rv-seclist .rv-grp')].find(x => x.textContent.startsWith(String(g.number).padStart(2, '0') + ' · '));
        const d = R.timeline?.groups?.[groupKey(g)];
        if (li && d) li.textContent = String(g.number).padStart(2, '0') + ' · ' + g.title + ' · ' + clock(d);
      }
    }, delay);
  }

  // ── Intro y ending del canal (biblioteca de clips) ─────────────────────────
  const clipThumb = c => 'records://direct/clip/' + c.id + '.jpg';
  const clipFile = c => 'records://direct/clip/' + c.id + '.' + c.file.split('.').pop();
  function clipsBox() {
    const lib = R.clips || [];
    const chosen = project().settings.clips || {};
    const select = role => '<select id="rv-clip-' + role + '"><option value="">Sin ' + (role === 'intro' ? 'intro' : 'ending') + '</option>' +
      lib.filter(x => x.kind === role && (!x.disabled||chosen[role]?.id===x.id)).map(x => '<option value="' + x.id + '"' + (chosen[role]?.id === x.id ? ' selected' : '') + '>' + esc(x.name) + ' · ' + clock(x.duration) + '</option>').join('') + '</select>';
    return '<div class="rv-clipsbox"><strong>🎬 Intro y ending</strong><label>Intro del canal' + select('intro') + '</label><label>Ending del canal' + select('ending') + '</label>' +
      btn('rv-global-library', 'Biblioteca general', 'secondary') + '</div>';
  }
  function libraryHtml() {
    const lib = R.clips || [];
    const chosen = project().settings.clips || {};
    const shelf = (kind, title, hint) => {
      const items = lib.filter(x => x.kind === kind);
      return '<section class="rv-shelf"><div class="rv-shelf-head"><h3>' + title + '</h3>' + btn('rv-clip-add', '＋ Añadir', '', 'data-kind="' + kind + '"') + '</div><p class="dl-note">' + hint + '</p>' +
        (items.length ? '<div class="rv-clips">' + items.map(x => '<div class="rv-clip' + (chosen[kind]?.id === x.id ? ' on' : '') + '"><button class="rv-clip-thumb" data-dl="rv-clip-play" data-clip="' + x.id + '" title="Ver">' +
          (x.thumb ? '<img src="' + clipThumb(x) + '" alt="">' : '<span>🎞</span>') + '<em>' + (x.still ? 'imagen' : clock(x.duration)) + '</em></button>' +
          '<small>' + esc(x.name) + '</small><span>' + (kind !== 'meme' ? (chosen[kind]?.id === x.id ? btn('rv-clip-use', '✓ En este video', '', 'data-role="' + kind + '" data-clip=""') : btn('rv-clip-use', 'Usar', 'secondary', 'data-role="' + kind + '" data-clip="' + x.id + '"')) : '') +
          btn('rv-clip-del', '🗑', 'secondary', 'data-clip="' + x.id + '" title="Quitar de la biblioteca"') + '</span></div>').join('') + '</div>' : '<p class="dl-note">Todavía no hay ninguno.</p>') + '</section>';
    };
    const playing = R.libPreview ? lib.find(x => x.id === R.libPreview) : null;
    return '<div class="rv-library"><div class="rv-sec-head"><div><small>Se guardan una vez y sirven para todos tus videos</small><h2>📚 Biblioteca de clips</h2></div>' + btn('rv-library', '✕ Cerrar', 'secondary') + '</div>' +
      (playing ? '<div class="rv-clip-preview">' + (playing.still ? '<img src="' + clipFile(playing) + '" alt="">' : '<video src="' + clipFile(playing) + '" controls autoplay></video>') + '<small>' + esc(playing.name) + '</small></div>' : '') +
      shelf('intro', '🎬 Intros', 'Tu entrada del canal, antes de todo el video (máx. 60 s). Si no es 16:9 se pone con barras negras.') +
      shelf('ending', '🏁 Endings', 'Tu cierre, al final; ocupa el lugar de la pantalla final generada (máx. 60 s).') +
      shelf('meme', '😂 Memes de video', 'Videos cortos, GIF o imágenes (máx. 15 s). En «3 · ⭐ Extras» los pones en el segundo que quieras.') + '</div>';
  }

  /** Al abrir una parte grabada sin cortes, la app los detecta y aplica sola (una vez por toma). */
  function autoDetect(c) {
    if (!c.take || stepOk(c, 'limpiar') || c.cutProposal || (c.cuts || []).some(x => x.auto) || R.autoTried[c.take.id] || R.busy) return '';
    R.autoTried[c.take.id] = true;
    setTimeout(async () => {
      try {
        S.project = await api.call('cuts.auto', { id: project().id, sectionId: c.id });
        const now = S.project.sections.find(x => x.id === c.id);
        const on = (now?.cuts || []).filter(x => x.auto && x.enabled !== false).length, sug = (now?.cuts || []).filter(x => x.auto && x.suggested && x.enabled === false).length;
        if (on || sug) api.toast('🧠 Cortes aplicados: ' + on + (sug ? ' · ' + sug + ' sugerencias en amarillo' : '') + '. Corrige lo que esté mal.');
        // Sin redibujar todo: el video en vivo no vuelve al inicio mientras editas.
        if (cur()?.id === c.id) { refreshPanel(); window.DirectWave?.refresh(); }
      } catch (error) { api.toast(error.message, true); }
    }, 50);
    return '<p class="muted mini" role="status">🧠 Detectando cortes…</p>';
  }

  /** 🧠 Lo que aprendí: reglas en palabras sencillas, precisión y olvidar. */
  function brainModal(st) {
    document.getElementById('dc-modal')?.remove();
    const trend = (st.trend || []).filter(x => x !== null);
    document.body.insertAdjacentHTML('beforeend', '<div id="dc-modal" class="dc-modal" role="dialog" aria-modal="true"><div class="dc-card rv-brain">' +
      '<h3>🧠 Lo que aprendí</h3><p class="dc-help">Micrófono: <b>' + esc(st.name) + '</b> · aprendí de ' + st.parts + (st.parts === 1 ? ' parte' : ' partes') + ' (' + st.examples + ' ejemplos). Todo se queda en tu PC.</p>' +
      '<p class="rv-brain-acc">' + (st.accuracy === null ? 'Precisión: aún sin datos (aprueba una parte corregida).' : 'Precisión: <b>' + st.accuracy + ' %</b> de los cortes que propuse los dejaste.') +
      (trend.length > 1 ? ' <span class="muted">Últimas partes: ' + trend.join(' → ') + ' %</span>' : '') + '</p>' +
      '<ul class="rv-brain-rules">' + st.rules.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>' +
      (st.mics.length > 1 ? '<p class="muted mini">Otros micrófonos: ' + st.mics.filter(m => m.key !== st.mic).map(m => esc(m.name) + ' (' + m.parts + ')').join(', ') + '</p>' : '') +
      '<div class="row wrap dc-actions">' +
        '<label class="rv-brain-on"><input type="checkbox" id="rv-brain-on"' + (st.enabled ? ' checked' : '') + '> Corte inteligente activado</label>' +
        '<button type="button" class="secondary" data-b="forget">Olvidar este micrófono</button><button type="button" class="secondary" data-b="zero">Empezar de cero (olvidar todo)</button><button type="button" data-b="close">Cerrar</button></div></div></div>');
    const el = document.getElementById('dc-modal');
    const mic = cur()?.take?.mic || '', mode = project().settings.silence?.mode || 'normal';
    el.querySelector('#rv-brain-on').addEventListener('change', async e => brainModal(await api.call('learn.enable', { enabled: e.target.checked, mic, mode })));
    el.addEventListener('click', async e => {
      const b = e.target.closest('button[data-b]')?.dataset.b;
      if (b === 'close') el.remove();
      if (b === 'forget' && confirm('¿Olvidar lo aprendido con «' + st.name + '»?')) brainModal(await api.call('learn.forget', { mic, mode }));
      if (b === 'zero' && confirm('¿Olvidar todo lo aprendido y empezar de cero? (no volverá a aprender de tus proyectos anteriores)')) brainModal(await api.call('learn.forget', { mic: null, mode }));
    });
  }

  /** Panel del paso elegido para la subsección `c`. */
  const montageDrafts=()=>project().memeMontage?.drafts||[];
  const montageClip=id=>(R.clips||[]).find(c=>c.id===id);
  const montageAttrs=d=>'data-draft="'+esc(d.id)+'" data-section="'+esc(d.sectionId)+'"';
  const montageTime=()=>Number(document.getElementById('rv-live')?.currentTime||0);
  async function moveMeme(id,sectionId,start,direction=0,action='move'){
    if(R.busy||R.mmEditing)return;
    const pid=project().id;R.mmEditing=true;R.mmSelected=id;R.mmChoice=null;window.DirectWave?.pause();
    try{
      const updated=await api.call('memes.montage.edit',{id:pid,action,draftId:id,sectionId,start,manual:true,direction});
      if(project()?.id!==pid)return;
      S.project=updated;R.summary=null;
      const d=montageDrafts().find(x=>x.id===id);
      refreshPanel();window.DirectWave?.refresh();refreshClock(0);mount(S,api);
      if(d){if(R.mmSelected===id&&cur()?.id===d.sectionId&&R.tab==='extras')window.DirectWave?.seekMeme(id);api.toast('Meme ubicado en '+d.start.toFixed(2)+' s'+(action==='move'&&Math.abs(d.start-start)>.035?' · ajustado a pausa':'') );}
    }catch(e){api.toast(e.message,true);window.DirectWave?.refresh();}
    finally{R.mmEditing=false;}
  }
  let quickMenu=null,quickAnchor=null, memeBrowser=null;
  function closeQuick(){
    quickAnchor?.setAttribute('aria-expanded','false');quickMenu?.remove();quickMenu=null;quickAnchor=null;
  }
  document.addEventListener('pointerdown',e=>{if(quickMenu&&!quickMenu.contains(e.target)&&!e.target.closest?.('.rv-meme-arrow'))closeQuick();},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&quickMenu){e.preventDefault();e.stopPropagation();const a=quickAnchor;closeQuick();a?.focus();}},true);
  window.addEventListener('resize',closeQuick);
  document.addEventListener('scroll',e=>{if(quickMenu&&!quickMenu.contains(e.target))closeQuick();},true);
  function placeQuick(menu,anchor){
    const rect=anchor.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
    menu.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-w-8))+'px';
    menu.style.top=Math.max(8,Math.min(rect.bottom+5+h<=window.innerHeight?rect.bottom+5:rect.top-h-5,window.innerHeight-h-8))+'px';
  }
  async function openQuick(target){
    if(R.busy||R.mmEditing)return;
    if(quickMenu&&quickAnchor===target){closeQuick();return;}
    closeQuick();
    const id=target.dataset.draft,pid=project().id,sid=target.dataset.section,d=montageDrafts().find(x=>x.id===id);if(!d)return;
    const menu=document.createElement('div');menu.className='rv-mm-quick-menu';menu.setAttribute('role','dialog');menu.setAttribute('aria-label','Alternativas de videomeme');
    quickMenu=menu;quickAnchor=target;target.setAttribute('aria-expanded','true');menu.innerHTML='<strong>Alternativas de meme</strong><small>Preparando opciones…</small>';document.body.append(menu);placeQuick(menu,target);
    try{
      const result=await api.call('memes.montage.quick',{id:pid,draftId:id});
      if(quickMenu!==menu||project()?.id!==pid||!target.isConnected){if(quickMenu===menu)closeQuick();return;}
      const rows=result.options||[];
      menu.innerHTML='<strong>Alternativas de meme · '+rows.length+'/3</strong>'+rows.map((o,i)=>'<button class="rv-mm-quick-option'+(o.clipId===result.selectedId?' selected':'')+'" data-clip="'+esc(o.clipId)+'" aria-pressed="'+(o.clipId===result.selectedId)+'"><img loading="lazy" decoding="async" src="records://direct/clip/'+esc(o.clipId)+'.jpg" alt=""><span><b>'+esc(o.name)+'</b><small>Opción '+(i+1)+' · '+Number(o.length).toFixed(1)+' s</small></span><i>'+(o.clipId===result.selectedId?'✓':'')+'</i></button>').join('')+(rows.length<3?'<small>No hay más opciones compatibles disponibles.</small>':'')+'<button class="rv-mm-quick-more">Otras tres recomendaciones</button><button class="rv-mm-quick-search">Buscar otro meme…</button>';
      placeQuick(menu,target);
      menu.querySelectorAll('.rv-mm-quick-option').forEach(el=>el.addEventListener('click',async()=>{
        if(R.busy||R.mmEditing)return;
        const clipId=el.dataset.clip;if(clipId===result.selectedId){closeQuick();return;}
        R.mmEditing=true;closeQuick();window.DirectWave?.pause();
        try{
          const updated=await api.call('memes.montage.edit',{id:pid,action:'switch-option',draftId:id,clipId,signature:result.point.signature,expectedClipId:result.selectedId});
          if(project()?.id!==pid)return;
          S.project=updated;R.mmSelected=id;R.mmChoice=null;R.summary=null;
          refreshPanel();window.DirectWave?.refresh();refreshClock(0);mount(S,api);
          if(cur()?.id===sid&&R.tab==='extras')window.DirectWave?.seekMeme(id);
          api.toast('Meme cambiado · misma posición');
        }catch(e){api.toast(e.message,true);}finally{R.mmEditing=false;}
      }));
      menu.querySelector('.rv-mm-quick-more').addEventListener('click',()=>{closeQuick();openMemeBrowser(id,result.options.map(o=>o.clipId),target,true);});
      menu.querySelector('.rv-mm-quick-search').addEventListener('click',()=>{closeQuick();openMemeBrowser(id,result.options.map(o=>o.clipId),target);});
    }catch(e){if(quickMenu===menu){menu.innerHTML='<strong>Alternativas de meme</strong><small>'+esc(e.message)+'</small>';placeQuick(menu,target);}}
  }
  function closeBrowser(){
    const b=memeBrowser;if(!b)return;memeBrowser=null;clearTimeout(b.timer);
    b.dialog.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load();});
    if(b.dialog.open)b.dialog.close();b.dialog.remove();if(b.anchor?.isConnected)b.anchor.focus();
  }
  async function openMemeBrowser(id,initial=[],anchor=null,more=false){
    if(R.busy||R.mmEditing)return;
    const d=montageDrafts().find(x=>x.id===id);if(!d)return;
    closeBrowser();closeQuick();window.DirectWave?.pause();
    const dialog=document.createElement('dialog');dialog.className='rv-mm-browser';dialog.setAttribute('aria-label','Seleccionar videomeme');
    const b={dialog,anchor,pid:project().id,id,sid:d.sectionId,mode:'recommended',emotion:'',query:'',page:0,exclude:more?initial.slice():[],initial:initial.slice(),request:0,options:[],selectedId:d.clipId,cache:new Map()};
    memeBrowser=b;
    dialog.innerHTML='<header><div><h2>Seleccionar videomeme</h2><small>'+esc(d.quote||'')+' · '+Number(d.start).toFixed(2)+' s</small></div><button class="rv-mm-browser-close" aria-label="Cerrar buscador">×</button></header><div class="rv-mm-browser-search"><input type="search" placeholder="Buscar meme, personaje o emoción…" aria-label="Buscar memes"><button class="rv-mm-browser-find">Buscar</button></div><div class="rv-mm-browser-filters" aria-label="Filtrar por emoción">'+[['recommended','Recomendados'],['all','Todos'],['celebracion','Celebración'],['sorpresa','Sorpresa'],['risa','Risa'],['ironia','Ironía'],['fracaso','Fracaso'],['tension','Tensión'],['enfado','Enfado'],['duda','Duda']].map(([v,label])=>'<button data-filter="'+v+'">'+label+'</button>').join('')+'</div><div class="rv-mm-browser-content"><div class="rv-mm-browser-grid" aria-live="polite"></div><aside class="rv-mm-browser-preview"><div class="rv-mm-browser-empty">Selecciona ▶ para previsualizar un meme.</div></aside></div><footer><small class="rv-mm-browser-status" role="status"></small><div><button class="rv-mm-browser-prev">Anterior</button><button class="rv-mm-browser-next">Siguiente</button><button class="rv-mm-browser-more">Otras tres recomendaciones</button></div></footer>';
    document.body.append(dialog);dialog.showModal();
    const input=dialog.querySelector('input'),grid=dialog.querySelector('.rv-mm-browser-grid'),preview=dialog.querySelector('.rv-mm-browser-preview'),status=dialog.querySelector('.rv-mm-browser-status');
    const resetPreview=()=>{const v=preview.querySelector('video');if(v){v.pause();v.removeAttribute('src');v.load();}preview.innerHTML='<div class="rv-mm-browser-empty">Selecciona ▶ para previsualizar un meme.</div>';};
    const showPreview=o=>{
      resetPreview();const clip=montageClip(o.clipId),ext=String(o.ext||clip?.file?.split('.').pop()||'mp4');
      if(!/^(mp4|webm|mov|m4v|mkv|avi)$/i.test(ext)){status.textContent='Formato no disponible para previsualización';return;}
      const url='records://direct/clip/'+o.clipId+'.'+ext;
      preview.innerHTML='<video controls playsinline preload="metadata" src="'+esc(url)+'"></video><strong>'+esc(o.name)+'</strong><small>'+Number(o.length).toFixed(1)+' s · '+esc(o.reason||'')+'</small><button class="rv-mm-browser-use">Usar este meme</button>';
      const v=preview.querySelector('video');v.addEventListener('error',()=>{status.textContent='No se pudo previsualizar este archivo';},{once:true});v.play().catch(()=>{});
      preview.querySelector('button').addEventListener('click',()=>choose(o));
    };
    const choose=async o=>{
      if(memeBrowser!==b||R.busy||R.mmEditing||!b.point)return;R.mmEditing=true;
      try{
       const updated=await api.call('memes.montage.edit',{id:b.pid,action:'choose-option',draftId:id,clipId:o.clipId,signature:b.point.signature,expectedClipId:b.selectedId});
       if(project()?.id!==b.pid)return;closeBrowser();S.project=updated;R.mmSelected=id;R.mmChoice=null;R.summary=null;
       refreshPanel();window.DirectWave?.refresh();refreshClock(0);mount(S,api);if(cur()?.id===b.sid&&R.tab==='extras')window.DirectWave?.seekMeme(id);
       api.toast('Meme cambiado · misma posición');
      }catch(e){if(memeBrowser===b)status.textContent=e.message;else api.toast(e.message,true);}
      finally{R.mmEditing=false;}
    };
    const load=async()=>{
      if(memeBrowser!==b)return;const seq=++b.request;resetPreview();b.options=[];grid.innerHTML='<p>Buscando memes…</p>';status.textContent='Cargando…';
      dialog.querySelectorAll('[data-filter]').forEach(el=>{const on=el.dataset.filter===(b.emotion||b.mode);el.classList.toggle('active',on);el.setAttribute('aria-pressed',String(on));});
      const prev=dialog.querySelector('.rv-mm-browser-prev'),next=dialog.querySelector('.rv-mm-browser-next'),moreBtn=dialog.querySelector('.rv-mm-browser-more');prev.disabled=next.disabled=moreBtn.disabled=true;
      try{
       const args={id:b.pid,draftId:id,mode:b.mode,emotion:b.emotion,query:b.query,page:b.page,exclude:b.exclude};const key=JSON.stringify(args);let result=b.cache.get(key);
       if(!result){result=await api.call('memes.montage.browse',args);if(memeBrowser===b){b.cache.set(key,result);if(b.cache.size>20)b.cache.delete(b.cache.keys().next().value);}}
       if(memeBrowser!==b||seq!==b.request||project()?.id!==b.pid)return;
       b.options=result.options;b.point=result.point;b.page=result.page;b.selectedId=result.selectedId;b.total=result.total;b.pageSize=result.pageSize;
       grid.innerHTML=b.options.length?b.options.map(o=>'<article class="rv-mm-browser-card"><button class="rv-mm-browser-play" data-clip="'+esc(o.clipId)+'" aria-label="Previsualizar '+esc(o.name)+'">'+(o.thumb?'<img loading="lazy" decoding="async" src="records://direct/clip/'+esc(o.clipId)+'.jpg" alt="">':'')+'<span>▶</span></button><strong>'+esc(o.name)+'</strong><small>'+Number(o.length).toFixed(1)+' s · '+esc((o.emotions||[]).join(', '))+'</small><button class="rv-mm-browser-pick" data-clip="'+esc(o.clipId)+'">Seleccionar</button></article>').join(''):'<p>No hay resultados compatibles. Prueba Todos u otro filtro.</p>';
       grid.querySelectorAll('.rv-mm-browser-play,.rv-mm-browser-pick').forEach(el=>el.addEventListener('click',()=>{const o=b.options.find(x=>x.clipId===el.dataset.clip);if(o)(el.classList.contains('rv-mm-browser-play')?showPreview:choose)(o);}));
       status.textContent=result.total+' resultados · página '+(result.page+1)+' de '+Math.max(1,Math.ceil(result.total/result.pageSize));
       prev.disabled=result.page===0;next.disabled=(result.page+1)*result.pageSize>=result.total;moreBtn.disabled=b.mode==='recommended'&&result.total<=result.options.length&&!result.options.length;
      }catch(e){if(memeBrowser===b&&seq===b.request){grid.textContent='No se pudo cargar la biblioteca.';status.textContent=e.message;moreBtn.disabled=false;}}
    };
    const search=()=>{clearTimeout(b.timer);b.query=input.value.trim();b.mode='all';b.page=0;b.exclude=[];load();};
    input.addEventListener('input',()=>{clearTimeout(b.timer);b.timer=setTimeout(search,180);});input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search();}});
    dialog.querySelector('.rv-mm-browser-find').addEventListener('click',search);
    dialog.querySelectorAll('[data-filter]').forEach(el=>el.addEventListener('click',()=>{clearTimeout(b.timer);b.query=input.value.trim();const v=el.dataset.filter;b.mode=v==='recommended'?'recommended':'all';b.emotion=['recommended','all'].includes(v)?'':v;b.page=0;b.exclude=[];load();}));
    dialog.querySelector('.rv-mm-browser-prev').addEventListener('click',()=>{b.page=Math.max(0,b.page-1);load();});
    dialog.querySelector('.rv-mm-browser-next').addEventListener('click',()=>{b.page++;load();});
    dialog.querySelector('.rv-mm-browser-more').addEventListener('click',()=>{clearTimeout(b.timer);b.exclude=[...new Set([...b.initial,...b.exclude,...b.options.map(o=>o.clipId)])];b.mode='recommended';b.emotion='';b.query='';input.value='';b.page=0;load();});
    dialog.querySelector('.rv-mm-browser-close').addEventListener('click',closeBrowser);dialog.addEventListener('cancel',e=>{e.preventDefault();closeBrowser();});dialog.addEventListener('click',e=>{if(e.target===dialog)closeBrowser();});
    await load();
  }
  function montageOption(o){
    const clip=montageClip(o.clipId);
    return '<div class="rv-mm-option">'+(clip?'<video controls preload="none" playsinline src="'+esc(clipFile(clip))+'"'+(clip.thumb?' poster="records://direct/clip/'+esc(clip.id)+'.jpg"':'')+'></video>':'')+'<div><strong>'+esc(o.name)+'</strong><small>'+Number(o.length||0).toFixed(1)+' s · '+esc(o.reason||'')+'</small>'+btn('rv-mm-pick','Usar este meme','','data-clip="'+esc(o.clipId)+'"')+'</div></div>';
  }
  function montagePanel(c=null){
    if(!montageDrafts().length)return ''; // Ya no se usan video memes; el panel solo sale si el proyecto aún conserva alguno.
    const p=project(),m=p.memeMontage,all=montageDrafts(),coverage=m?.coverage||[],group=c?groupKey(c):null;
    const rows=all.filter(d=>!c||d.groupId===group).sort((a,b)=>p.sections.findIndex(s=>s.id===a.sectionId)-p.sections.findIndex(s=>s.id===b.sectionId)||a.start-b.start);
    const chosen=R.mmChoice?.projectId===p.id&&(!c||R.mmChoice.groupId===group)?R.mmChoice:null;
    const status=coverage.filter(x=>x.target>0),ready=status.filter(x=>x.count>=3).length,valid=status.filter(x=>x.count>=1).length,curCoverage=coverage.find(x=>x.groupId===group);
    const disabled=R.busy?'disabled':'';
    const playing=rows.find(d=>d.id===R.mmSelected),playClip=playing&&montageClip(playing.clipId),history=playing&&m?.positionHistory?.[playing.id];
    const list=rows.map(d=>{
      const s=p.sections.find(s=>s.id===d.sectionId),clip=montageClip(d.clipId),selected=d.id===R.mmSelected;
      return '<div class="rv-mm-row'+(selected?' selected':'')+'">'+btn('rv-mm-select',esc(clock(d.start)), 'secondary',montageAttrs(d)+' title="Ir al corte"')+'<div class="rv-mm-info"><strong>'+esc(clip?.name||'Meme')+'</strong><small>'+esc(s?labelOf(s):'')+' · '+Number(d.length).toFixed(1)+' s · '+(d.status==='reviewed'?'Revisado':'Borrador')+'</small></div><div class="rv-mm-actions">'+btn('rv-mm-replace','Cambiar','secondary',montageAttrs(d)+' '+disabled)+btn('rv-mm-move','Mover aquí','secondary',montageAttrs(d)+' '+(R.busy||!c||c.id!==d.sectionId||R.view!=='editar'?'disabled':'')+' title="Mover al indicador de la toma; protege las palabras"')+btn('rv-mm-remove','Quitar','secondary',montageAttrs(d)+' '+disabled)+'</div></div>';
    }).join('');
    const choices=chosen?'<div class="rv-mm-picker"><div class="row between"><strong>'+(chosen.draftId?'Cambiar meme':'Añadir meme')+' · '+clock(chosen.point.start)+'</strong>'+btn('rv-mm-close','Cerrar','secondary')+'</div><p class="dl-note">'+esc(chosen.point.quote)+'</p>'+ (chosen.searchMode?'<div class="row"><input id="rv-mm-query" placeholder="Buscar en la biblioteca" value="'+esc(chosen.query||'')+'">'+btn('rv-mm-search','Buscar','secondary')+'</div>':'')+(chosen.options.length?chosen.options.map(montageOption).join(''):'<p class="dl-note">No hay alternativas adecuadas disponibles. Busca otro meme en la biblioteca.</p>')+(chosen.searchMode?'<div class="row">'+btn('rv-mm-page','Anterior','secondary','data-page="'+(chosen.page-1)+'" '+(chosen.page<=0?'disabled':''))+'<small>'+chosen.total+' resultados</small>'+btn('rv-mm-page','Siguiente','secondary','data-page="'+(chosen.page+1)+'" '+((chosen.page+1)*10>=chosen.total?'disabled':''))+'</div>':btn('rv-mm-more','Otras tres opciones','secondary',chosen.options.length?'':'disabled'))+btn('rv-mm-search','Buscar otro meme en biblioteca','secondary')+'</div>':'';
    return '<section class="rv-mm"><h3>Video memes de este proyecto</h3>'+btn('rv-mm-clear','Quitar todos los memes','secondary',disabled)+(R.mmRunning?btn('rv-mm-cancel','Cancelar análisis','secondary')+'<p id="rv-mm-progress" role="status">'+esc(R.status)+'</p>':'')+
      '<p class="dl-note">Pulsa Reproducir: los memes ya forman parte del montaje en vivo.</p>'+
      (m?'<div class="rv-mm-count"><b>'+all.length+' memes</b> · +'+all.reduce((n,d)=>n+Number(d.length||0),0).toFixed(1)+' s'+(m.performance?' · '+(m.performance.totalMs/1000).toFixed(1)+' s de análisis':'')+'</div>':'')+
      (c&&!c.intro&&R.view==='editar'?btn('rv-mm-add','+ Agregar meme aquí','secondary',data(c,disabled)):'')+
      (rows.length?list:'<p class="dl-note">Todavía no hay cortes de memes en este montaje.</p>')+
      (playClip?'<div class="rv-mm-preview"><small>'+esc(playing.quote||'')+'</small><div class="rv-mm-actions rv-mm-position"><strong>'+playing.start.toFixed(2)+' s</strong>'+btn('rv-mm-nudge','−0,1 s','secondary',montageAttrs(playing)+' data-delta="-0.1" '+disabled)+btn('rv-mm-nudge','+0,1 s','secondary',montageAttrs(playing)+' data-delta="0.1" '+disabled)+btn('rv-mm-undo','↶ Deshacer','secondary',montageAttrs(playing)+' '+(!history?.undo?.length||R.busy?'disabled':''))+btn('rv-mm-redo','↷ Rehacer','secondary',montageAttrs(playing)+' '+(!history?.redo?.length||R.busy?'disabled':''))+'</div><div class="rv-mm-actions">'+btn('rv-mm-layout',playing.layout==='split'?'Pantalla dividida':'Pantalla completa','secondary',montageAttrs(playing)+' data-layout="'+(playing.layout==='split'?'full':'split')+'"')+btn('rv-mm-audio',playing.memeAudio===false?'Audio desactivado':'Audio original','secondary',montageAttrs(playing)+' data-enabled="'+(playing.memeAudio===false?'true':'false')+'"')+ '</div></div>':'')+choices+
      (m?.errors?.length?'<details><summary>'+m.errors.length+' avisos del análisis</summary>'+m.errors.map(x=>'<p class="dl-note">'+esc(x)+'</p>').join('')+'</details>':'')+'</section>';
  }
  async function montageChoices(request){
    const p=project(),result=await api.call('memes.montage.choices',{id:p.id,...request});
    const s=p.sections.find(x=>x.id===result.point.sectionId);
    R.mmChoice={projectId:p.id,groupId:groupKey(s),draftId:request.draftId||null,point:result.point,options:result.options,exclude:request.exclude||[],searchMode:false};
    refreshPanel();
  }
  /** Voz del video: va con el corte, donde se escucha y se limpia el audio. */
  function voiceBox() {
    const v = project().settings.voice;
    return '<details class="rv-voice"><summary>🎚 Voz de todo el video</summary><label class="dl-field">Volumen de la voz <output>' + Math.round(v.gain * 100) + '%</output><input type="range" id="dl-voice" min="0.5" max="2" step="0.05" value="' + v.gain + '"></label>' +
      '<label class="dl-check"><input type="checkbox" id="dl-voice-enhance" ' + (v.enhance !== false ? 'checked' : '') + '> Mejorar la voz al exportar (menos siseo, volumen parejo)</label></details>';
  }

  const planNow = () => R.imagePlanFor === project().id + '|' + project().updatedAt ? R.imagePlan || [] : null;
  const reportNow = () => R.visualReportFor === project().id + '|' + project().updatedAt ? R.visualReport : null;
  const holesOf = r => r.review + r.pending + r.unprocessed;
  const filledOf = r => r.real + r.provisional + r.local + r.existing + r.generated;

  /** Lo que falta en las partes grabadas y sin aprobar. */
  const allMissing = () => { const open = (planNow() || []).filter(x => { const s = project().sections.find(y => y.id === x.sectionId); return x.recorded && x.missing && !s?.approved && !s?.steps?.imagenes; }); return { n: open.reduce((n, x) => n + x.missing, 0), parts: open.length }; };
  /** Prompt e imágenes de una parte o de todo el video: ver, copiar y subir desde el mismo sitio. */
  function aiRow(name, n, attrs, all = null) {
    const off = ' ' + (R.busy || R.imageJob ? 'disabled' : '');
    return '<div class="rv-ai-row"><span><b>' + name + '</b><small>' + (n === 1 ? 'Falta 1 imagen' : 'Faltan ' + n + ' imágenes') + (all ? ' en ' + all.parts + (all.parts === 1 ? ' parte' : ' partes') : '') + (all && n > 15 ? ' · son muchas para una sola vez; por partes sale mejor' : '') + '</small></span>' +
      btn('rv-pack-view', 'Ver prompt', 'secondary', attrs + off) + btn('rv-pack-prompt', 'Copiar prompt', '', attrs + off) + btn('rv-pack-import', 'Subir imágenes', '', attrs + off) + '</div>';
  }
  /** Lo mismo en compacto, siempre a la vista en Edición. Si no falta nada queda apagado y dice por qué. */
  function aiPack(name, n, attrs, none, view = false) {
    const b = (action, text, tip) => btn(action, text, 'secondary', attrs + ' title="' + esc(n ? tip : none) + '"' + (!n || R.busy || R.imageJob ? ' disabled' : ''));
    return '<span class="rv-aipack"><small>' + name + (n ? (n === 1 ? ' · falta ' : ' · faltan ') + n : '') + '</small>' + (view ? b('rv-pack-view', '👁', 'Ver el prompt de ' + name.toLowerCase()) : '') + b('rv-pack-prompt', '📋 Prompt', 'Copiar el prompt para tu IA') + b('rv-pack-import', '⬆ Subir', 'Subir el ZIP o las imágenes que te dio tu IA') + '</span>';
  }
  function promptDialog(r, attrs) {
    document.getElementById('rv-prompt')?.remove();
    const el = document.createElement('dialog'); el.id = 'rv-prompt'; el.className = 'rv-prompt';
    el.innerHTML = '<h2>' + esc(r.scope) + ' · ' + r.missing + (r.missing === 1 ? ' imagen' : ' imágenes') + '</h2><textarea readonly aria-label="Prompt"></textarea><div class="dl-row wrap">' + btn('rv-pack-prompt', 'Copiar prompt', '', attrs) + btn('rv-pack-import', 'Subir imágenes', 'secondary', attrs) + btn('rv-prompt-close', 'Cerrar', 'secondary') + '</div>';
    el.querySelector('textarea').value = r.text; el.addEventListener('close', () => el.remove());
    // Dentro de la vista, para que sus botones usen las mismas acciones.
    (document.getElementById('direct-view') || document.body).append(el); el.showModal();
  }

  /** Edición → Imágenes: una sola línea bajo el video. Las fotos se revisan en la línea de tiempo. */
  function imagesBar(c) {
    const plan = planNow()?.find(x => x.sectionId === c.id), locked = Boolean(c.steps?.imagenes), off = R.busy || R.imageJob || locked ? 'disabled' : '';
    if (R.imagePlanError && !plan) return '<div class="rv-imgbar"><span class="dl-warn">' + esc(R.imagePlanError) + '</span>' + btn('rv-pack-retry', 'Reintentar', 'secondary') + '</div>';
    const pick = window.DirectWave?.state?.planSelection, slot = pick?.sectionId === c.id ? plan?.slots.find(s => s.order === pick.order && s.kind === 'image' && s.status !== 'placed') : null;
    const main = !plan ? '<span>Calculando imágenes…</span>' : '<span><b>' + plan.placed + ' de ' + plan.need + '</b> con imagen</span>';
    let actions = plan && plan.placed < plan.need && !locked ? btn('rv-visual-part', '🔍 Completar esta parte', '', off) : '';
    if (slot && !locked) {
      const idea = slot.candidateId && imageOf(slot.candidateId);
      actions = '<span class="rv-slot-text" title="' + esc(slot.query || slot.text || '') + '">Hueco: ' + esc(String(slot.query || slot.text || '').slice(0, 70)) + '</span>' +
        (idea && !idea.source?.visualRejected ? '<img src="' + esc(D().fileUrl(idea.file)) + '" alt="Foto sugerida">' + btn('rv-visual-accept', 'Usar esta', '', 'data-order="' + slot.order + '" ' + off) : '') +
        btn('rv-visual-slot', '🔍 Buscar', idea ? 'secondary' : '', 'data-order="' + slot.order + '" ' + off) + btn('rv-slot-file', 'Elegir foto', 'secondary', off) + btn('rv-slot-paste', 'Pegar', 'secondary', off);
    }
    const more = R.imgMore ? '<div class="rv-img-more">' + btn('rv-img-upload', 'Añadir fotos mías', 'secondary', off) +
      (plan?.have ? btn('rv-pack-place', 'Reorganizar', 'secondary', off) : '') + btn('rv-pack-clear', 'Quitar fotos de esta parte', 'danger', off || !c.imageIds.some(id => imageOf(id)?.kind !== 'video') ? 'disabled' : '') +
      (window.DirectWave ? window.DirectWave.trayHtml(c, S) : '') + '</div>' : '';
    const all = allMissing();
    const ai = aiPack('Esta parte', locked ? 0 : plan?.missing || 0, 'data-id="' + esc(c.id) + '"', locked ? 'Esta parte ya está aprobada' : 'A esta parte no le faltan imágenes') + aiPack('Todo el video', all.n, 'data-all="1"', 'No faltan imágenes en las partes sin aprobar', true);
    return '<div class="rv-imgbar">' + main + actions + '<span class="rv-imgbar-right">' + ai + btn('rv-img-more', R.imgMore ? 'Cerrar' : '⋯', 'secondary', 'title="Más opciones de imágenes" aria-label="Más opciones de imágenes" aria-expanded="' + Boolean(R.imgMore) + '"') + '</span></div>' + more;
  }

  /** Paso 4 · Imágenes: todo el video de una vez. */
  function imagesPage(state) {
    S = state; closeQuick(); closeBrowser();
    const p = project(), all = p.sections, noTake = all.filter(s => !s.take), noCut = all.filter(s => s.take && !s.steps?.limpiar);
    const gate = !all.length || noTake.length ? ['Primero graba todas las partes', all.length ? 'Faltan ' + noTake.length + ' por grabar.' : 'Importa el guion y graba.', btn('tab', 'Ir a Grabación', '', 'data-tab="grabacion"')] :
      noCut.length ? ['Primero termina el corte', 'Así las fotos quedan en su tiempo exacto. ' + (noCut.length === 1 ? 'Falta 1 parte.' : 'Faltan ' + noCut.length + ' partes.'), btn('tab', 'Ir a Corte', '', 'data-tab="corte"')] : null;
    if (gate) return '<div class="rv"><div class="dl-empty"><h2>' + gate[0] + '</h2><p>' + gate[1] + '</p>' + gate[2] + '</div></div>';
    return '<div class="rv rv-images" id="rv-images">' + imagesBody() + '</div>';
  }
  function imagesBody() {
    if (R.check?.id === project().id) return checkView();
    const p = project(), report = reportNow(), off = R.busy || R.imageJob ? 'disabled' : '';
    const parts = report?.parts || [], holes = parts.reduce((n, r) => n + holesOf(r), 0), filled = parts.reduce((n, r) => n + filledOf(r), 0), total = holes + filled, short = parts.filter(holesOf);
    const approved = short.filter(r => r.locked).length;
    const head = '<header><div><h2>' + (!report ? R.imagePlanError ? 'No se pudo calcular el plan' : 'Calculando las imágenes del video…' : total ? filled + ' de ' + total + ' momentos con imagen' : 'Este video no necesita imágenes') + '</h2><p>' +
      (!report ? esc(R.imagePlanError || '') : holes ? 'Faltan ' + holes + ' en ' + short.length + (short.length === 1 ? ' parte.' : ' partes.') : 'Todo listo. Revisa cada parte en Edición.') + (report && filled ? ' ' + [[parts.reduce((n, r) => n + r.real + r.provisional + r.existing, 0), 'fotos'], [parts.reduce((n, r) => n + r.generated, 0), 'ilustraciones'], [parts.reduce((n, r) => n + r.local, 0), 'gráficos']].filter(x => x[0]).map(x => x[0] + ' ' + x[1]).join(' · ') + '.' : '') + (report?.provisional ? ' ' + report.provisional + ' por confirmar.' : '') + '</p></div>' +
      (R.visualRunning ? btn('rv-visual-cancel', 'Detener', 'secondary') : R.imagePlanError && !report ? btn('rv-pack-retry', 'Reintentar') : holes ? btn('rv-visual-all', '✨ Completar todo el video', 'rv-auto', (off || 'title="Busca fotos reales y crea en estilo anime las que no existan"')) : btn('tab', 'Ir a Edición →', 'rv-auto', 'data-tab="edicion" ' + off)) + '</header>' +
      '<div class="rv-meter" role="img" aria-label="' + filled + ' de ' + total + '"><span style="width:' + (total ? Math.round(filled / total * 100) : 0) + '%"></span></div>' +
      '<div class="rv-status" id="rv-status">' + (R.busy ? statusHtml() : '') + '</div>' +
      (approved ? '<label class="dl-check"><input type="checkbox" id="rv-fill-approved" ' + (R.fillApproved === false ? '' : 'checked') + ' ' + off + '> Completar también las partes aprobadas (' + approved + '). No cambia sus fotos; solo llena huecos y te las deja para revisar.</label>' : '');
    const rows = p.sections.map(s => {
      const r = parts.find(x => x.sectionId === s.id), n = r ? holesOf(r) : 0;
      const state = !r ? '…' : n ? '<span class="rv-miss">' + (n === 1 ? 'Falta 1' : 'Faltan ' + n) + '</span>' : r.provisional ? '<span class="rv-miss">' + r.provisional + ' por confirmar</span>' : '<span class="rv-full">✓ Completa</span>';
      return '<li><span class="rv-part-name">' + esc(labelOf(s) + ' · ' + D().niceTitle(titleOf(s))) + (r?.locked ? '<small>Aprobada</small>' : '') + '</span>' + state + '<span class="rv-part-actions">' +
        (n && R.zipOpen ? r.locked ? btn('rv-img-reopen', 'Reabrir', 'secondary', 'data-id="' + esc(s.id) + '" ' + off) : btn('rv-pack-prompt', 'Copiar prompt', 'secondary', 'data-id="' + esc(s.id) + '" ' + off) + btn('rv-pack-import', 'Subir imágenes', 'secondary', 'data-id="' + esc(s.id) + '" ' + off) : '') +
        (canVisit(s.id) ? btn('rv-open', 'Ver', 'secondary', 'data-to="edicion" data-id="' + esc(s.id) + '" ' + off) : '') + '</span></li>';
    }).join('');
    const found = parts.reduce((n, r) => n + r.real + r.provisional, 0);
    return head + (found && !R.visualRunning ? '<section class="rv-guide"><div><b>🔎 Comprobar imágenes</b><small>Te muestra las fotos dudosas del buscador y te hace oír ese momento. Nada cambia hasta que tú quites la foto.</small></div>' + btn('rv-check-open', 'Comprobar', holes ? 'secondary' : '', off) + '</section>' : '') + (report && !R.visualRunning ? guideBox(holes, off) + animeBox(off) : '') + (R.zipOpen && allMissing().n ? '<div class="rv-ai">' + aiRow('Todo el video', allMissing().n, 'data-all="1"', allMissing()) + '</div>' : '') + '<ul class="rv-allparts">' + rows + '</ul>' + (report ? '<footer>' + (holes ? btn('rv-zip-open', R.zipOpen ? 'Ocultar prompt y ZIP' : 'Usar otra IA (prompt y ZIP)', 'secondary', off) + btn('tab', 'Ir a Edición →', 'secondary', 'data-tab="edicion" ' + off) : '') + '</footer>' : '');
  }
  /** Tu IA de siempre (Gemini, Grok, Claude, ChatGPT) entiende el guion y escribe las búsquedas. No crea imágenes. */
  function guideBox(holes, off) {
    const g = R.guideFor === project().id + '|' + project().updatedAt ? R.guide : null;
    if (!holes) return '';
    const done = g && g.guided >= g.open;
    return '<section class="rv-guide"><div><b>🧠 Mejora la búsqueda con tu IA</b><small>' + (!g ? 'Calculando…' : done ? '✓ Los ' + g.open + ' momentos ya tienen su búsqueda. Pulsa «Completar todo el video».' : g.guided ? 'Listos ' + g.guided + ' de ' + g.open + '. Copia el prompt otra vez: trae solo los que faltan.' : 'Copia el prompt, pégalo en Gemini, Grok, Claude o ChatGPT, copia su respuesta y vuelve aquí. Solo escribe qué buscar; no gasta cuota de imágenes.') + '</small></div>' +
      (done ? '' : btn('rv-guide-copy', '1 · Copiar prompt', 'secondary', off) + btn('rv-guide-paste', '2 · Pegar respuesta', 'secondary', off)) + '</section>';
  }
  /** ✨ Ilustraciones para lo que no tiene foto. Funciona siempre; la nube gratis solo añade variedad. */
  function animeBox(off) {
    const a = R.anime; if (!a) return '';
    const on = a.anime?.enabled !== false, cloud = a.cloudflare?.connected, q = a.animeStatus || {};
    return '<section class="rv-guide"><div><b>✨ Si no hay foto, crear ilustración anime</b><small>' + (!on ? 'Apagado: los momentos sin foto quedan vacíos.' : cloud ? (q.off ? esc(q.off) + '. Mientras tanto se usan las escenas de la app.' : 'Activo · te quedan unas ' + (q.left || 0) + ' creaciones con IA hoy. Después siguen las escenas de la app.') : 'Activo con las escenas de la app, sin internet ni límite. Conecta Cloudflare gratis para tener también escenas hechas con IA.') + '</small></div>' + btn('rv-anime-open', cloud ? 'Ajustes' : 'Conectar gratis', 'secondary', off) + '</section>';
  }
  const loadAnime = () => api.call('ai.status').then(a => { R.anime = a; refreshImages(); }).catch(() => {});
  function animeDialog(sample = '') {
    document.getElementById('rv-anime')?.remove(); const a = R.anime || {}, cloud = a.cloudflare?.connected, el = document.createElement('dialog'); el.id = 'rv-anime'; el.className = 'rv-prompt rv-anime';
    el.innerHTML = '<h2>Ilustraciones anime</h2><label class="dl-check"><input type="checkbox" id="rv-anime-on"' + (a.anime?.enabled !== false ? ' checked' : '') + '> Crear una ilustración cuando no haya foto</label>' +
      '<h3>IA en la nube (Cloudflare, gratis) ' + (cloud ? '<span class="rv-full">✓ conectada</span>' : '') + '</h3><ol><li>Abre Cloudflare y crea tu cuenta gratis. No hace falta tarjeta.</li><li>En <b>Workers AI</b> pulsa <b>Use REST API</b>.</li><li>Copia el <b>Account ID</b> y crea el <b>API Token</b>. Pégalos aquí.</li></ol>' +
      '<div class="dl-row wrap">' + btn('rv-anime-web', 'Abrir Cloudflare', 'secondary') + '</div>' +
      '<label class="dl-field">Account ID<input id="rv-anime-account" autocomplete="off" spellcheck="false" placeholder="' + (cloud ? esc(a.cloudflare.account) : '32 letras y números') + '"></label><label class="dl-field">API Token<input id="rv-anime-key" type="password" autocomplete="off" placeholder="' + (cloud ? 'Guardado' : 'Pega aquí tu clave') + '"></label>' +
      '<div class="dl-row wrap">' + btn('rv-anime-save', 'Guardar y probar') + (cloud ? btn('rv-anime-test', 'Probar otra vez', 'secondary') + btn('rv-anime-forget', 'Desconectar', 'secondary') : '') + '</div>' +
      '<details' + (a.anime?.local ? ' open' : '') + '><summary>IA en tu PC (opcional, con buena tarjeta gráfica)</summary><p class="dl-note">Solo si ya usas Stable Diffusion con Forge, SD.Next o AUTOMATIC1111. Ábrelo con su opción <b>--api</b> y márcalo aquí.</p><label class="dl-check"><input type="checkbox" id="rv-anime-local"' + (a.anime?.local ? ' checked' : '') + '> Usar la IA de mi PC cuando esté abierta</label><label class="dl-field">Dirección<input id="rv-anime-url" value="' + esc(a.anime?.localUrl || 'http://127.0.0.1:7860') + '"></label></details>' +
      '<div id="rv-anime-out" role="status">' + (sample ? '<img src="' + sample + '" alt="Muestra">' : '') + '</div><div class="dl-row wrap">' + btn('rv-anime-sample', 'Ver una escena de la app', 'secondary') + btn('rv-anime-close', 'Listo') + '</div>';
    el.addEventListener('close', () => { el.remove(); loadAnime(); });
    (document.getElementById('direct-view') || document.body).append(el); el.showModal();
  }
  async function animeAction(action, target) {
    if (action === 'rv-anime-open') { R.anime = await api.call('ai.status'); return animeDialog(); }
    const el = document.getElementById('rv-anime'); if (!el) return; const out = el.querySelector('#rv-anime-out'), val = id => el.querySelector(id).value.trim();
    const say = (text, bad) => { out.innerHTML = '<p class="' + (bad ? 'dl-warn' : 'rv-full') + '">' + esc(text) + '</p>'; };
    if (action === 'rv-anime-close') { await api.call('ai.options', { animeEnabled: el.querySelector('#rv-anime-on').checked, animeLocal: el.querySelector('#rv-anime-local').checked, animeLocalUrl: val('#rv-anime-url') }).catch(e => api.toast(e.message, true)); return el.close(); }
    if (action === 'rv-anime-web') return api.call('ai.open', { provider: 'cloudflare' });
    target.disabled = true;
    try {
      if (action === 'rv-anime-forget') { await api.call('anime.connect', {}); R.anime = await api.call('ai.status'); el.close(); return animeDialog(); }
      if (action === 'rv-anime-sample') { say('Dibujando…'); const r = await api.call('anime.sample'); out.innerHTML = '<img src="' + r.sample + '" alt="Escena de muestra">'; return; }
      if (action === 'rv-anime-save') { if (!val('#rv-anime-account') || !val('#rv-anime-key')) return say('Pega los dos datos: Account ID y API Token', true); await api.call('anime.connect', { account: val('#rv-anime-account'), key: val('#rv-anime-key') }); }
      say('Creando una imagen de prueba…'); const r = await api.call('anime.test'); R.anime = await api.call('ai.status');
      out.innerHTML = '<p class="rv-full">✓ Funciona. Te quedan unas ' + r.left + ' creaciones hoy.</p><img src="' + r.sample + '" alt="Imagen de prueba">';
    } catch (error) { say(error.message, true); } finally { target.disabled = false; }
  }
  function loadGuide() {
    const p = project(), key = p.id + '|' + p.updatedAt; if (R.guideFor === key || R.guideLoading === key) return; R.guideLoading = key;
    api.call('images.guide.status', { id: p.id }).then(g => { if (project()?.id + '|' + project()?.updatedAt === key) { R.guide = g; R.guideFor = key; refreshImages(); } }).catch(() => {}).finally(() => { if (R.guideLoading === key) R.guideLoading = null; });
  }
  function refreshImages() { const el = document.getElementById('rv-images'); if (!el) return; const next = imagesBody(); if (el._lastHtml !== next) { el.innerHTML = next; el._lastHtml = next; } }
  // ── Comprobador: una foto a la vez, con el audio de ese momento. Solo señala; decide la persona. ──
  const ADVICE = { cambiar: ['Conviene cambiarla', 'rv-miss'], grafico: ['Mejor un gráfico', 'rv-miss'], ia: ['Mejor crearla con IA', 'rv-miss'], bien: ['Sin avisos', 'rv-full'] };
  const checkNow = () => { const k = R.check; return k ? k.map.get(k.keys[k.i]) || null : null; };
  async function loadCheck(mode) {
    const p = project(), r = await api.call('images.check', { id: p.id }), map = new Map(r.items.map(x => [x.key, x]));
    if (mode) {
      const all = r.items.filter(x => x.imageId || x.advice !== 'bien');
      R.check = { id: p.id, mode, keys: all.filter(x => mode === 'todas' || x.advice !== 'bien').map(x => x.key), i: 0, flagged: all.filter(x => x.advice !== 'bien').length, total: all.length, done: {} };
    }
    if (R.check) R.check.map = map;
    return r;
  }
  function checkView() {
    const k = R.check, x = checkNow(), key = k.keys[k.i], did = k.done[key], off = R.busy || R.imageJob ? 'disabled' : '', locked = x?.locked, act = off || (locked ? 'disabled' : '');
    const top = '<header class="rv-check-top"><h2>Comprobar imágenes</h2><div class="rv-sil">' + [['dudosas', 'Por revisar (' + k.flagged + ')'], ['todas', 'Todas (' + k.total + ')']].map(([m, t]) => '<button data-dl="rv-check-mode" data-mode="' + m + '" class="' + (k.mode === m ? 'active' : '') + '" ' + off + '>' + t + '</button>').join('') + '</div>' + btn('rv-check-close', 'Cerrar', 'secondary', off) + '</header>';
    const status = '<div class="rv-status" id="rv-status">' + (R.busy ? statusHtml() + (R.visualRunning ? btn('rv-visual-cancel', 'Detener búsqueda', 'secondary') : '') : '') + '</div>';
    if (k.i >= k.keys.length) return top + '<div class="dl-empty"><h2>' + (k.keys.length ? '✓ Terminaste la revisión' : '✓ No encontré fotos dudosas') + '</h2><p>' + (k.keys.length ? 'Lo que no tocaste sigue igual.' : 'Puedes mirarlas todas si quieres.') + '</p>' + (k.keys.length ? btn('rv-check-prev', '‹ Volver', 'secondary') : k.total ? btn('rv-check-mode', 'Ver todas', 'secondary', 'data-mode="todas"') : '') + btn('rv-check-close', 'Listo') + '</div>';
    const file = did?.file || x?.file, gone = did?.type === 'ia' || !x && !did, advice = ADVICE[x?.advice || 'bien'], suggest = !did && x ? x.advice : '';
    const tone = (name) => suggest === name ? '' : 'secondary';
    const actions = did?.type === 'ia' ? '<p>Queda para el ZIP de imágenes con IA. Está en «Usar otra IA (prompt y ZIP)».</p>' + btn('rv-check-reject', '🔍 Mejor busca una foto', 'secondary', act) :
      did?.type === 'grafico' || did?.type === 'creada' ? btn('rv-check-next', '✓ Está bien', '', off) + btn('rv-check-reject', '✕ Quitar y buscar una foto', 'secondary', off) :
      !x ? '' : (x.imageId ? btn('rv-check-accept', '✓ Está bien', tone('bien'), act) : '') + btn('rv-check-reject', x.imageId ? '✕ Quitar y buscar otra' : '🔍 Buscar foto', tone('cambiar'), act) +
        (x.graphic ? btn('rv-check-graphic', '📊 Usar gráfico: ' + x.graphic, tone('grafico'), act) : '') + btn('rv-check-ai', '✨ Crear ilustración', tone('ia'), act);
    const why = did?.type === 'nueva' ? '<b class="rv-full">Foto nueva: mírala antes de seguir</b>' : did?.type === 'nada' ? '<b class="rv-miss">No encontré otra foto fiable</b>' : did?.type === 'creada' ? '<b class="rv-full">Ilustración colocada</b>' : did?.type === 'grafico' ? '<b class="rv-full">Gráfico colocado</b>' : did?.type === 'ia' ? '<b class="rv-full">Anotada para IA</b>' : x?.confirmed ? '<b class="rv-full">✓ Ya la aprobaste</b>' : '<b class="' + advice[1] + '">' + advice[0] + '</b>';
    return top + status + '<div class="rv-check"><figure>' + (file && !gone ? '<img src="' + esc(D().fileUrl(file)) + '" alt="' + esc(x?.title || 'Imagen colocada') + '">' : '<div class="rv-check-empty">Sin imagen: se te ve a ti</div>') + '</figure>' +
      '<div class="rv-check-side"><small>' + esc((x || did).code + ' · ' + (x || did).part) + '</small><blockquote>' + esc((x || did).text) + '</blockquote>' +
      btn('rv-check-play', '▶ Escuchar este momento', 'secondary', 'id="rv-check-play"') + '<div class="rv-check-why">' + why + (x && x.reasons.length && !['grafico', 'ia', 'creada'].includes(did?.type) ? '<ul>' + x.reasons.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '') + '</div>' +
      (locked ? '<p>Parte aprobada: sus imágenes no se tocan.</p>' + btn('rv-check-reopen', 'Reabrir esta parte', 'secondary', off) : '') +
      '<div class="rv-check-actions">' + actions + '</div></div></div>' +
      '<footer>' + btn('rv-check-prev', '‹ Anterior', 'secondary', k.i ? off : 'disabled') + '<span>' + (k.i + 1) + ' de ' + k.keys.length + '</span>' + btn('rv-check-next', 'Siguiente ›', 'secondary', off) + '</footer>';
  }
  const ear = { audio: null, spans: [], n: 0 };
  function hush() { ear.spans = []; ear.audio?.pause(); earLabel(false); }
  function earLabel(on) { const b = document.getElementById('rv-check-play'); if (b) b.textContent = on ? '⏸ Detener' : '▶ Escuchar este momento'; }
  /** Suena solo lo que queda en el video: se saltan los cortes. */
  function listen() {
    const x = checkNow() || R.check?.done[R.check.keys[R.check.i]]; hush(); if (!x?.audio || !x.spans?.length) return;
    const a = ear.audio ||= new Audio(), url = D().fileUrl(x.audio), spans = x.spans; ear.spans = spans; ear.n = 0;
    const go = () => { if (ear.spans !== spans) return; a.currentTime = spans[0].start; a.play().then(() => ear.spans === spans ? earLabel(true) : a.pause()).catch(() => {}); };
    a.ontimeupdate = () => { const now = ear.spans[ear.n]; if (!now || a.currentTime < now.end - .03) return; const next = ear.spans[++ear.n]; if (next) { if (next.start - a.currentTime > .05) a.currentTime = next.start; } else hush(); };
    a.onended = hush; a.onerror = () => { if (ear.spans === spans) { hush(); api.toast('No se pudo abrir el audio de esta toma', true); } };
    if (ear.url !== url) { ear.url = url; a.src = url; } if (a.readyState >= 1) go(); else a.onloadedmetadata = go;
  }
  async function checkAction(action, target) {
    const k = R.check, p = project();
    if (action === 'rv-check-open' || action === 'rv-check-mode') { await loadCheck(target.dataset.mode || 'dudosas'); refreshImages(); window.scrollTo(0, 0); return listen(); }
    if (!k) return;
    if (action === 'rv-check-close') { hush(); R.check = null; loadImagePlan(); return refreshImages(); }
    if (action === 'rv-check-play') return ear.spans.length ? hush() : listen();
    const move = n => { k.i = Math.max(0, Math.min(k.keys.length, k.i + n)); refreshImages(); if (k.i < k.keys.length) listen(); else hush(); };
    if (action === 'rv-check-next') return move(1);
    if (action === 'rv-check-prev') return move(-1);
    if (R.busy || R.imageJob) return;
    const key = k.keys[k.i], x = checkNow() || k.done[key], body = { id: p.id, sectionId: x.sectionId, order: x.order };
    const was = k.done[key]?.imageId || x.imageId, find = action === 'rv-check-reject';
    hush(); R.busy = true; R.imageJob = true; R.visualRunning = find; R.percent = 0; R.status = find ? 'Buscando otra foto…' : action === 'rv-check-graphic' ? 'Dibujando el gráfico…' : action === 'rv-check-ai' ? 'Creando la ilustración…' : 'Guardando…'; refreshImages();
    let advance = false;
    try {
      const r = action === 'rv-check-accept' ? await api.call('images.check.accept', body) : action === 'rv-check-graphic' ? await api.call('images.check.graphic', body) : action === 'rv-check-ai' ? await api.call('images.check.ai', body) :
        action === 'rv-check-reopen' ? { project: await api.call('section.approve', { id: p.id, sectionId: x.sectionId, approved: false, step: 'imagenes' }) } :
        was ? await api.call('images.check.reject', { ...body, imageId: was, reason: 'otra' }) : await api.call('images.global.search', body);
      if (project()?.id !== p.id || R.check !== k) return;
      S.project = r.project; R.imagePlanFor = null; R.summary = null; await loadCheck();
      const now = k.map.get(key), save = type => k.done[key] = { ...x, type, imageId: null, file: null };
      if (action === 'rv-check-accept') { delete k.done[key]; advance = true; }
      else if (action === 'rv-check-graphic') Object.assign(save('grafico'), { imageId: r.image.id, file: r.image.file });
      else if (action === 'rv-check-ai') { if (r.image) Object.assign(save('creada'), { imageId: r.image.id, file: r.image.file }); else save('ia'); }
      else if (find) save(now?.imageId ? 'nueva' : 'nada');
      if (find && now?.file) Object.assign(k.done[key], { imageId: now.imageId, file: now.file });
    } catch (error) { api.toast(error.message, true); }
    finally { R.busy = false; R.imageJob = false; R.visualRunning = false; refreshImages(); }
    if (advance) move(1); else if (find) listen();
  }
  let imagesTimer = null;
  function mountImages(state, a) {
    S = state; api = a; loadImagePlan(); loadGuide(); if (!R.anime) loadAnime();
    // Si el proyecto cambia mientras se calcula (p. ej. termina un guardado), se vuelve a pedir.
    clearInterval(imagesTimer);
    imagesTimer = setInterval(() => { if (!document.getElementById('rv-images')) { hush(); R.check = null; return clearInterval(imagesTimer); } if (R.busy) return; if (!reportNow()) loadImagePlan(); loadGuide(); }, 800);
  }

  function sectionPanel(c) {
    const p = project();
    if (!c?.take) return '';
    if (R.tab === 'limpiar') {
      const d = c.take.duration, kept = L.keptDuration(c.cuts, d);
      const cuts = (c.cuts || []).filter(x => x.end > x.start && !x.deleted).sort((x, y) => x.start - y.start);
      return '<p class="rv-big">Se quitan <strong>' + clock(d - kept) + '</strong> · queda ' + clock(kept) + '</p>' +
        '<div class="rv-sil"><span>Cuánto cortar</span>' + [['suave', 'Suave', 'Solo pausas largas, con mucho respiro'], ['normal', 'Normal', 'Pausas de más de 0,65 s'], ['fuerte', 'Fuerte', 'Ritmo ágil: pausas de más de 0,45 s']]
          .map(([m, t, tip]) => '<button data-dl="rv-sil-mode" data-mode="' + m + '" class="' + ((p.settings.silence?.mode || 'normal') === m ? 'active' : '') + '" title="' + tip + '">' + t + '</button>').join('') + '</div>' +
        '<div class="row wrap rv-brain-row">' + btn('rv-silences', c.cuts.some(x => x.auto) ? '🧠 Volver a detectar' : '🧠 Detectar cortes', '', R.busy ? 'disabled' : 'title="Pausas, respiraciones, «eeh», clics, frases repetidas e inicio/final de la toma. Usa lo que la app aprendió de ti"') +
          btn('rv-brain', '🧠 Lo que aprendí', 'secondary', 'title="Reglas que la app aprendió de tus correcciones, en tu PC"') + '</div>' +
        '<p class="dl-note" title="🗑 o «✗ Dejarlo» = estaba mal · «✓ Cortar» en una sugerencia = estaba bien · ✂ tus cortes = lo que faltó · mover los bordes = el margen que quieres">Rojo = se corta · amarillo = sugerencia. Corrige y la app aprende al ✅ Aprobar.</p>' +
        list(cuts.map(x => row({ at: x.start, text: (x.kind ? KIND[x.kind] + ' · ' : '') + (x.reason || 'Corte manual'), sub: (x.end - x.start).toFixed(1).replace('.', ',') + ' s' + (x.suggested && x.enabled === false ? ' · sugerencia' : '') + (x.moved ? ' · bordes ajustados' : ''), off: x.enabled === false,
          actions: btn('rv-cut-try', '▶', 'secondary', 'data-cut="' + esc(x.id) + '" title="Escuchar cómo queda"') + btn('rv-cut-del', '🗑', 'secondary', 'data-cut="' + esc(x.id) + '" title="Eliminar este corte (si está mal)"') + (x.enabled === false ? btn('rv-cut', x.suggested ? '✓ Cortar' : '✓ Quitar de nuevo', 'secondary', data(c, 'data-cut="' + esc(x.id) + '" data-on="1"')) : btn('rv-cut', '✗ Dejarlo', 'secondary', data(c, 'data-cut="' + esc(x.id) + '" data-on="0"'))) })), 'Sin cortes todavía.') + voiceBox() + autoDetect(c);
    }
    if (R.tab === 'imagenes') {
      return imagesBar(c);
    }
    const opened=R.mmLegacyOpen===legacyKey();
    return montagePanel(c)+'<details class="rv-mm-legacy"'+legacyAttrs()+'><summary>Llamados y reacciones</summary><div class="rv-mm-legacy-body"'+(opened?' data-loaded="1"':'')+'>'+(opened?legacyMemePanel(c):'')+'</div></details>';
  }
  function legacyMemePanel(c){
    const p=project();
    const fun = (c.reactions || []).filter(r => r.source !== 'descartado').slice().sort((x, y) => x.start - y.start);
    const pending = fun.filter(r => r.source === 'sugerido');
    const hasLib = (R.clips || []).some(x => x.kind === 'meme' && x.emotions?.length);
    // ✨ Sugerencias: la app propone, tú aceptas o descartas (no salen en el video hasta aceptarlas).
    const suggestBar = '<div class="rv-msug">' + btn('rv-msug-part', '✨ Sugerir memes aquí', hasLib ? '' : 'secondary', (hasLib && !R.busy ? '' : 'disabled ') + 'title="' + (hasLib ? 'Busca en tu biblioteca memes con la emoción de cada frase de esta parte' : 'Importa primero un pack de memes') + '"') +
      btn('rv-msug-all', 'En todo el video', 'secondary', hasLib && !R.busy ? '' : 'disabled')  + '</div>';
    const clipOf = id => (R.clips || []).find(x => x.id === id);
    return extrasTop(c) + '<h4 class="rv-sub-h">💥 Reacciones y memes</h4><p class="dl-note">«＋ Reacción aquí» la pone donde está el video.</p>' + suggestBar + list(fun.map(r => {
      if (r.source === 'sugerido') {
        const clip = clipOf(r.clipId);
        const ref = data(c, 'data-reaction="' + esc(r.id) + '"');
        const options=r.alternatives?.length?r.alternatives:[{sectionId:c.id,start:r.start,length:r.length,reason:r.trigger,layout:r.layout||'full'}];
        return '<li class="rv-item rv-sug" style="display:block"><strong>'+esc(clip?.name||'Meme sugerido')+'</strong>'+(clip?'<div>'+(clip.still?'<img style="max-width:220px" src="'+clipFile(clip)+'">':'<video controls preload="none" style="width:220px;max-width:100%" src="'+clipFile(clip)+'"></video>')+'</div>':'')+
          '<p class="dl-note">Elige una de las '+options.length+' ubicaciones válidas. Nada se inserta sin aceptar.</p>'+
          options.map((o,i)=>{const dest=p.sections.find(s=>s.id===o.sectionId);const src=dest?.take?.master||dest?.take?.original;return '<label style="display:block;margin:8px 0"><input type="radio" name="meme-'+esc(r.id)+'" value="'+i+'" '+(i===0?'checked':'')+'> '+clock(o.start)+' · '+esc(dest?.title||'Parte')+(dest?.part?' · '+esc(dest.part.label):'')+'<small style="display:block">'+esc(o.quote||'')+' · '+esc(o.reason||'')+'</small></label>'+(src?'<details><summary>Ver contexto de la toma</summary><video controls preload="none" style="width:240px;max-width:100%" src="'+esc(D().fileUrl(src))+'#t='+Math.max(0,o.start-3).toFixed(2)+','+(o.start+o.length+3).toFixed(2)+'"></video></details>':'');}).join('')+
          '<label>Formato <select id="meme-layout-'+esc(r.id)+'"><option value="full" '+(r.layout!=='split'?'selected':'')+'>Pantalla completa</option><option value="split" '+(r.layout==='split'?'selected':'')+'>Pantalla dividida</option></select></label><label><input id="meme-audio-'+esc(r.id)+'" type="checkbox" '+(r.memeAudio?'checked':'')+'> Audio original del meme</label>'+
          '<div class="rv-actions">'+btn('rv-msug-preview','Probar montaje','secondary',ref)+btn('rv-msug-ok','Aceptar ubicación','',ref)+btn('rv-msug-no','Descartar esta ubicación','secondary',ref)+btn('rv-msug-none','Ninguna encaja','secondary',ref)+'</div><div id="meme-preview-'+esc(r.id)+'"></div></li>';

      }
      const meme = r.kind === 'meme' ? (p.memes || []).find(m => m.id === r.memeId) : null;
      return '<li class="rv-item"><button class="rv-time" data-dl="rv-seek-live" data-t="' + r.start.toFixed(2) + '">' + clock(r.start) + '</button><span class="rv-thumb rv-emoji">' + (meme ? '🖼' : '💥') + '</span>' +
        '<span class="rv-text">' + (r.kind === 'texto' ? '<input class="rv-fun-text" data-section="' + esc(c.id) + '" data-reaction="' + esc(r.id) + '" value="' + esc(r.text) + '" maxlength="24">' : esc(meme?.name || 'Meme')) +
        '<small>' + (r.sound && r.sound !== 'ninguno' ? '🔊 ' + esc(SOUND_NAMES[r.sound] || r.sound) : 'Sin sonido') + '</small>'+(meme?'<select class="rv-meme-layout" data-section="'+esc(c.id)+'" data-reaction="'+esc(r.id)+'"><option value="full" '+(r.layout!=='split'?'selected':'')+'>Pantalla completa</option><option value="split" '+(r.layout==='split'?'selected':'')+'>Pantalla dividida</option></select><label><input type="checkbox" class="rv-meme-audio" data-section="'+esc(c.id)+'" data-reaction="'+esc(r.id)+'" '+(r.memeAudio!==false?'checked':'')+'> Audio original</label>':'')+'</span><span class="rv-actions">' + btn('rv-fun-sound', '🔊', 'secondary', data(c, 'data-reaction="' + esc(r.id) + '"')) + btn('rv-fun-del', '✗', 'secondary', data(c, 'data-reaction="' + esc(r.id) + '"')) + '</span></li>';
    }), 'Nada todavía.') + '<div class="rv-choice">' + btn('rv-fun-add', '＋ Reacción aquí', 'secondary') + '</div>' + memesHtml();
  }

  // ── Extras: música sugerida, llamados a la acción y sugerencias de memes ────
  const MOOD_NAMES = { epica: 'Épica', emotiva: 'Emotiva', tension: 'Tensión', ambiental: 'Ambiental', ninguna: 'Sin música' };
  const CTA_NAMES = { suscribir: '🔔 Suscríbete', like: '👍 Dale like', comentar: '💬 Comenta' };
  const SOURCE_NAMES = { voz: 'lo dices tú', guion: 'marca del guion', manual: 'puesto por ti', 'automático': 'recordatorio automático' };
  function extrasData(c) {
    const key = project().id+'|'+c.id + '|' + (c.reactions || []).length + '|' + (c.ctas || []).length + '|' + (c.ctaOff || []).length;
    if (R.sug?.key === key) return R.sug;
    R.sug = { key, loading: true };
    const id = project().id;
    Promise.all([api.call('music.suggest', { id }).catch(() => ({})), api.call('cta.plan', { id }).catch(() => ({})), api.call('fun.suggest', { id, sectionId: c.id }).catch(() => [])])
      .then(([music, ctas, fun]) => { if (R.sug?.key !== key||project()?.id!==id) return; R.sug = { key, music, ctas: ctas[c.id] || [], fun }; if(R.mmLegacyOpen===legacyKey())refreshPanel(); });
    return R.sug;
  }
  const headOf = c => c.part ? project().sections.find(x => x.part?.group === c.part.group && !(x.part.index > 0)) || c : c;
  function extrasTop(c) {
    const d = extrasData(c);
    const ctas = (d.ctas || []).slice().sort((x, y) => x.start - y.start);
    const off = (c.ctaOff || []).length;
    const ctaHtml = '<h4 class="rv-sub-h">📣 Llamados a la acción</h4>' + (d.loading ? '<p class="dl-note">Calculando…</p>' : list(ctas.map(x => '<li class="rv-item"><button class="rv-time" data-dl="rv-seek-live" data-t="' + x.start.toFixed(2) + '">' + clock(x.start) + '</button>' +
        '<span class="rv-text">' + (CTA_NAMES[x.type] || x.type) + (x.text ? ' · ' + esc(x.text) : '') + '<small>' + esc(SOURCE_NAMES[x.source] || x.source) + '</small></span><span class="rv-actions">' +
        btn('rv-cta-del', '✗', 'secondary', 'data-id="' + esc(x.id) + '" data-source="' + esc(x.source) + '" title="Quitar este llamado"') + '</span></li>'), 'Sin llamados en esta parte.')) +
      '<div class="rv-choice"><select id="rv-cta-type"><option value="suscribir">🔔 Suscríbete</option><option value="like">👍 Dale like</option><option value="comentar">💬 Comenta</option></select>' +
      '<input id="rv-cta-text" maxlength="120" placeholder="Pregunta para comentar (opcional)">' + btn('rv-cta-add', '＋ Llamado aquí', 'secondary', 'title="Lo pone donde está el video"') +
      (off ? btn('rv-cta-restore', '↺ Volver a poner ' + off + ' quitado' + (off > 1 ? 's' : ''), 'secondary') : '') + '</div>';
    const fun = d.fun || [];
    const funHtml = fun.length ? '<h4 class="rv-sub-h">✨ Sugerencias de memes y reacciones</h4>' + list(fun.map(x => '<li class="rv-item"><button class="rv-time" data-dl="rv-seek-live" data-t="' + x.start.toFixed(2) + '">' + clock(x.start) + '</button>' +
        '<span class="rv-text">' + (x.kind === 'meme' ? '😂 ' + esc(x.name) : '💥 ' + esc(x.text)) + '<small>' + esc(x.sentence) + '</small></span><span class="rv-actions">' + btn('rv-sug-add', '＋', 'secondary', 'data-id="' + esc(x.id) + '" title="Ponerla"') + '</span></li>')) +
      '<div class="rv-choice">' + btn('rv-sug-all', '＋ Poner todas (' + fun.length + ')', 'secondary') + '</div>' : '';
    return ctaHtml + funHtml;
  }
  async function addSuggestion(c, x) {
    let item = { kind: 'texto', text: x.text, sound: x.sound || 'ding', start: x.start, length: 2.2, source: 'manual' };
    if (x.kind === 'meme') {
      const r = await api.call('clips.meme', { id: project().id, clipId: x.clipId });
      S.project = r.project;
      const meme = S.project.memes.find(m => m.id === r.memeId);
      item = { kind: 'meme', memeId: r.memeId, start: x.start, length: Math.min(8, Math.max(1.2, meme?.duration || 2.5)), sound: 'ninguno', source: 'manual' };
    }
    return item;
  }

  /** Memes para poner donde está el video: los de tu biblioteca (y los que ya tiene el proyecto). */
  function memesHtml() {
    const all = (R.clips || []).filter(x => x.kind === 'meme'&&!x.disabled);
    // Filtro por emoción (las que dejó el análisis del pack).
    const counts = {};
    for (const x of all) for (const e of x.emotions || []) counts[e] = (counts[e] || 0) + 1;
    const lib = R.memeFilter ? all.filter(x => (x.emotions || []).includes(R.memeFilter)) : all;
    const shown=lib.slice(0,R.mmLegacyLimit||36);
    const chips = Object.keys(counts).length ? '<div class="rv-mchips">' + btn('rv-mfilter', 'Todos · ' + all.length, R.memeFilter ? 'secondary' : '', 'data-emo=""') +
      Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([e, c]) => btn('rv-mfilter', e + ' · ' + c, R.memeFilter === e ? '' : 'secondary', 'data-emo="' + esc(e) + '"')).join('') + '</div>' : '';
    const packBox='<div class="rv-choice">'+btn('rv-global-library','Administrar e importar en Biblioteca general','secondary')+'</div>';
    // Los memes del proyecto que no salieron de la biblioteca (por ejemplo, de «Carpeta de memes»).
    const own = (project().memes || []).filter(m => !lib.some(x => String(m.origin || '').includes(x.id)));
    const card = (thumb, name, attrs) => '<button class="rv-meme" ' + attrs + ' title="Ponerlo donde está el video">' + (thumb ? '<img loading="lazy" decoding="async" src="' + thumb + '" alt="">' : '<span>🎞</span>') + '<small>' + esc(name) + '</small><b>＋ Aquí</b></button>';
    return '<h4 class="rv-sub-h">😂 Memes</h4>' + packBox + chips +
      ((lib.length || own.length) ? '<div class="rv-memes">' + shown.map(x => card(x.thumb ? clipThumb(x) : '', (x.chroma ? '🟩 ' : '') + x.name, 'data-dl="rv-meme-lib" data-clip="' + x.id + '"' + (x.chroma ? ' data-chroma="1"' : ''))).join('') +
        own.slice(0,R.mmLegacyLimit||36).map(m => card(m.kind === 'image' ? D().fileUrl(m.file) : '', m.name || 'Meme', 'data-dl="rv-meme-own" data-meme="' + esc(m.id) + '"')).join('') + '</div>' : '<p class="dl-note">Añade memes a tu biblioteca y aparecen aquí en todos tus videos.</p>') +
      ((shown.length<lib.length||own.length>(R.mmLegacyLimit||36))?btn('rv-mm-legacy-more','Mostrar más memes','secondary'):'');
  }

  /** ✂ Revisión de un video cortado en memes: marcar, ver y ajustar cada tramo antes de guardar. */
  function splitHtml() {
    const j = R.split;
    if (!j) return '';
    const kept = j.segments.filter(x => x.keep).length;
    const dur = x => (x.end - x.start).toFixed(1).replace('.', ',') + ' s';
    const card = x => '<div class="rv-scard' + (x.keep ? ' on' : '') + '">' +
      '<button class="rv-sthumb" data-dl="rv-ssplit-play" data-i="' + x.i + '" title="Ver este tramo">' +
        (R.splitPlay?.i === x.i && R.splitPlay.url ? '<video src="' + R.splitPlay.url + '" autoplay controls></video>' : (x.thumb ? '<img src="' + x.thumb + '" alt="">' : '<span>🎞</span>') + '<b>▶</b>') + '</button>' +
      '<div class="rv-smeta"><label><input type="checkbox" data-dl="rv-ssplit-keep" data-i="' + x.i + '"' + (x.keep ? ' checked' : '') + '> Guardar</label><small>' + clock(x.start) + ' · ' + dur(x) + '</small></div>' +
      (x.note ? '<small class="rv-snote">' + esc(x.note) + '</small>' : '') +
      '<div class="rv-sadj"><span>Inicio</span>' + btn('rv-ssplit-adj', '−', 'secondary', 'data-i="' + x.i + '" data-edge="start" data-d="-0.25"') + btn('rv-ssplit-adj', '+', 'secondary', 'data-i="' + x.i + '" data-edge="start" data-d="0.25"') +
        '<span>Final</span>' + btn('rv-ssplit-adj', '−', 'secondary', 'data-i="' + x.i + '" data-edge="end" data-d="-0.25"') + btn('rv-ssplit-adj', '+', 'secondary', 'data-i="' + x.i + '" data-edge="end" data-d="0.25"') + '</div></div>';
    return '<div class="rv-split" role="dialog" aria-label="Revisar cortes"><div class="rv-split-box"><header><div><h2>✂ ' + esc(j.source) + '</h2>' +
      '<small>' + j.segments.length + ' tramos encontrados · ' + kept + ' marcados. Desmarca lo que no sea meme (portadas, números, presentador) y ajusta los bordes si hace falta.</small></div>' +
      '<div class="row">' + btn('rv-ssplit-all', kept === j.segments.length ? 'Desmarcar todos' : 'Marcar todos', 'secondary') + btn('rv-ssplit-cancel', 'Cancelar', 'secondary') +
      btn('rv-ssplit-save', '💾 Guardar ' + kept + ' meme' + (kept === 1 ? '' : 's'), '', kept && !R.packing ? '' : 'disabled') + '</div></header>' +
      (R.packing ? '<p class="rv-split-status" id="rv-mpack-status" role="status">' + esc(R.packing) + '</p>' : '') +
      '<div class="rv-sgrid">' + j.segments.map(card).join('') + '</div></div></div>';
  }

  /** Cambia la distribución de un momento; si necesita imagen y no tiene, usa una de la sección sin usar. */
  function changeLayout(s, layoutId, to) {
    const list = s.layouts.map(l => ({ ...l }));
    const l = list.find(x => x.id === layoutId);
    if (!l) return null;
    l.layout = to; l.source = 'manual';
    if (DirectLayout.usesImage(to) && !l.imageId) {
      const image = freshImage(s) || s.imageIds.map(imageOf).find(i=>L.visualSelectable(i,project()));
      if (!image) { api.toast('Esta sección no tiene imágenes: añade alguna en «Imágenes»', true); return null; }
      l.imageId = image.id; l.effect = l.effect || 'in';
    }
    if (to === 'A' || to === 'E') l.punch = 1;
    return list;
  }

  async function nextAfterApprove() {
    const all=project().sections,f=phase(),next=Seq.after(all,R.sec,f);R.search=null;R.view='editar';
    if(f==='corte'&&Seq.finished(all,'corte')){S.tab='imagenes';api.render();return api.toast('✂ Corte terminado en todo el video. Ahora busca las imágenes.');}
    if(next){R.sec=next.id;R.tab=next.step;}
    api.render();
    if(all.every(s=>Seq.done(s)))api.toast('Todas las subsecciones aprobadas. Ya puedes exportar.');
  }

  async function runSection(sectionId, force = false) {
    if (R.busy) return;
    R.busy = true; R.busySection = sectionId; R.status = 'Empezando…'; R.percent = 0;
    api.render();
    try {
      const result = await api.call('edit.section', { id: project().id, sectionId, force });
      S.project = result.project; R.summary = null;
    } catch (error) { api.toast(error.message, true); }
    finally { R.busy = false; R.busySection = null; api.render(); }
  }

  // ── Montaje y eventos ─────────────────────────────────────────────────────
  function mount(state, a) {
    S = state; api = a;
    if(R.tab==='imagenes')loadImagePlan();
    window.DirectWave?.setCatalog(R.clips||[]);window.DirectWave?.mount(S, api, () => { R.summary = null; refreshPanel(); refreshClock(); });
    if (R.clips === null || R.mmCatalogProject!==project().id) { R.mmCatalogProject=project().id; R.clips = []; const id=project().id; api.call('clips.list').then(list => { if(project().id!==id)return; R.clips = list;window.DirectWave?.setCatalog(list);window.DirectWave?.refresh(); refreshPanel(); }).catch(() => { if(project().id===id)R.mmCatalogProject=null; }); }
    if(R.mode==='secciones'&&R.timelineFor!==project().id+'|'+project().updatedAt)refreshClock(R.timeline?250:0);
    const v = document.getElementById('rv-video');
    if (v && !v.dataset.bound) v.dataset.bound = '1', v.addEventListener('timeupdate', () => { const w = document.getElementById('rv-where'); if (w) w.textContent = watching(v.currentTime); });
    if (R.summaryFor !== project().id+'|'+project().updatedAt) {
      R.summaryFor = project().id+'|'+project().updatedAt;
      const id=project().id,version=project().updatedAt;
      api.call('edit.summary', { id }).then(sum => { if(project().id!==id||project().updatedAt!==version)return;R.summary = sum; refreshPanel(); }).catch(() => {});
      if(project().memeMontage)api.call('memes.montage.status',{id}).then(plan=>{if(project().id===id&&project().updatedAt===version&&plan){S.project.memeMontage=plan;refreshPanel();window.DirectWave?.refresh();}}).catch(()=>{});
    }
  }

  // Un solo oyente para los controles del panel: el panel se redibuja a menudo.
  document.addEventListener('change', e => {
    const t = e.target;
    if (!S || !t?.closest?.('.rv')) return;
    if(t.classList.contains('rv-meme-layout')||t.classList.contains('rv-meme-audio')){const s=project().sections.find(x=>x.id===t.dataset.section);if(s)return updateSection(s.id,{reactions:s.reactions.map(r=>r.id===t.dataset.reaction?{...r,...(t.classList.contains('rv-meme-layout')?{layout:t.value}:{memeAudio:t.checked})}:r)}).catch(e=>api.toast(e.message,true));}
    if (t.id === 'rv-clip-intro' || t.id === 'rv-clip-ending') {
      const role = t.id === 'rv-clip-intro' ? 'intro' : 'ending';
      return api.call('clips.use', { id: project().id, role, clipId: t.value || null }).then(p => { S.project = p; R.summary = null; refreshClock(0); api.toast(t.value ? (role === 'intro' ? 'Intro' : 'Ending') + ': ' + t.selectedOptions[0].textContent : 'Sin ' + role); });
    }
    if (t.id === 'rv-rhythm') return saveSettings({ rhythm: { seconds: Number(t.value) } }, 'Ritmo guardado: pulsa «✨ Volver a editar automáticamente» para aplicarlo');
    if (t.id === 'rv-part-mood' && t.value !== 'propia') {
      const head = project().sections.find(x => x.id === t.dataset.section);
      return updateSection(head.id, { audio: { ...head.audio, mood: t.value, musicId: null } }).then(() => api.toast('🎵 Música: ' + (t.value === 'auto' ? 'automática' : MOOD_NAMES[t.value])));
    }
    if (t.id === 'rv-subs') return saveSettings({ subtitles: { enabled: t.checked || project().settings.subtitles.enabled, burn: t.checked } });
    if (t.classList.contains('rv-effect')) {
      const g = currentGroup();
      if (t.dataset.layout) {
        const part = project().sections.find(x => x.id === t.dataset.section);
        return updateSection(part.id, { layouts: part.layouts.map(l => l.id === t.dataset.layout ? { ...l, effect: t.value } : l) });
      }
      return (async () => { for (const x of partsOf(g)) if (x.layouts.some(l => l.imageId === t.dataset.image)) await updateSection(x.id, { layouts: x.layouts.map(l => l.imageId === t.dataset.image ? { ...l, effect: t.value } : l) }); })();
    }
    if (/^rv-intro-/.test(t.id)) {
      const g = currentGroup();
      const tr = { ...g.transition };
      if (t.id === 'rv-intro-on') tr.enabled = t.checked;
      if (t.id === 'rv-intro-title') tr.title = t.value.trim();
      if (t.id === 'rv-intro-narrator') tr.narrator = t.checked;
      if (t.id === 'rv-intro-music') tr.music = t.value;
      if (t.id === 'rv-intro-sound') tr.sound = t.value;
      return updateSection(g.id, { transition: tr }).then(() => { if (t.id === 'rv-intro-on') api.render(); });
    }
    if (t.classList.contains('rv-fun-text')) {
      const s = project().sections.find(x => x.id === t.dataset.section);
      return updateSection(s.id, { reactions: s.reactions.map(r => r.id === t.dataset.reaction ? { ...r, text: t.value.trim() || r.text, source: 'manual' } : r) });
    }
  });
  // Ctrl+V con una imagen copiada: va a la bandeja de la parte que editas.
  document.addEventListener('paste', e => {
    if (!S || R.mode !== 'secciones' || !document.getElementById('rv-wave') || e.target?.closest?.('input, textarea')) return;
    if (![...(e.clipboardData?.items || [])].some(i => i.type.startsWith('image/'))) return;
    e.preventDefault();
    click('rv-img-paste', { dataset: {} }).catch(error => api.toast(error.message, true));
  });
  document.addEventListener('input', e => {
  });

  function loadImagePlan(){
    if(!S?.project||!api)return;
    const id=project().id,version=project().updatedAt,key=id+'|'+version;
    if((R.imagePlanFor===key&&(R.visualReportFor===key||S.tab!=='imagenes'))||R.imagePlanLoading===key||R.imagePlanFailed===key)return;
    R.imagePlanLoading=key;R.imagePlanError=null;
    api.call('images.plan',{id}).then(plan=>{if(project()?.id!==id||project()?.updatedAt!==version)return;R.imagePlan=plan;R.imagePlanFor=key;api.call('images.global.report',{id}).then(r=>{if(project()?.id===id&&project()?.updatedAt===version){R.visualReport=r;R.visualReportFor=key;refreshPanel();refreshImages();}}).catch(error=>{if(project()?.id===id&&project()?.updatedAt===version){R.imagePlanFailed=key;R.imagePlanError=error.message;refreshImages();}});R.imagePlanFailed=null;window.DirectWave?.setImagePlan(plan);}).catch(error=>{if(project()?.id===id&&project()?.updatedAt===version){R.imagePlanFailed=key;R.imagePlanError=error.message;}}).finally(()=>{if(R.imagePlanLoading===key)R.imagePlanLoading=null;if(project()?.id===id&&project()?.updatedAt===version){refreshPanel();refreshImages();}});
  }
  function refreshPanel() {
    if(R.tab==='imagenes')loadImagePlan();
    const panel = document.getElementById('rv-panel');
    const details=panel?.querySelector('details.rv-mm-legacy');
    if(details&&details.dataset.key===legacyKey()){if(details.open)R.mmLegacyOpen=details.dataset.key;else if(R.mmLegacyOpen===details.dataset.key)R.mmLegacyOpen=null;}
    if(panel&&R.mode==='secciones'){
      const next=sectionPanel(cur());
      if(panel._lastHtml!==next){panel.innerHTML=next;panel._lastHtml=next;}
      const el = document.getElementById('rv-clock');
      if (el) el.outerHTML = clockHtml(cur());
    }else if(panel){const next=panelHtml();if(panel._lastHtml!==next){panel.innerHTML=next;panel._lastHtml=next;}}
    const player = document.querySelector('.rv-player .rv-stale');
    if (!stale()) player?.remove();
    if (stale() && !player && document.getElementById('rv-video')) document.querySelector('.rv-player').insertAdjacentHTML('afterbegin', '<div class="rv-stale">Hiciste cambios ' + btn('rv-refresh', '↻ Actualizar vista previa', 'secondary') + '</div>');
  }

  async function saveSettings(settings, message) {
    const p = await api.call('settings.save', { id: project().id, settings });
    S.project = p; R.summary = null;
    refreshPanel(); mount(S, api);
    if (message) api.toast(message);
  }

  async function updateSection(sectionId, patch) {
    const p = await api.call('section.update', { id: project().id, sectionId, patch });
    S.project = p; R.summary = null;
    refreshPanel(); mount(S, api);
  }

  /** Imagen distinta para reemplazar: una de la sección o del proyecto que no se use en ningún sitio. */
  function freshImage(s) {
    const used = new Set(project().sections.flatMap(x => x.layouts.map(l => l.imageId)).filter(Boolean));
    const candidates = s.imageIds.map(imageOf).filter(i => L.visualSelectable(i,project()) && !used.has(i.id) && !i.source?.stat);
    return candidates[0] || null;
  }

  function handles(action) { return /^(rv|wv)-/.test(action); }

  async function click(action, target) {
    const p = project();
    if(action==='rv-visual-cancel')return api.call('images.global.cancel',{});
    if(R.imageJob&&action!=='rv-check-play')return api.toast('Espera a que termine el procesamiento visual.',true);
    if(action.startsWith('rv-check-'))return checkAction(action,target);
    const s = target.dataset.section ? p.sections.find(x => x.id === target.dataset.section) : null;
    const layouts = () => s.layouts.map(l => ({ ...l }));
    if(action.startsWith('rv-mm-')){
      if(action==='rv-mm-cancel')return api.call('memes.montage.cancel',{});
      if((R.busy||R.mmEditing)&&action!=='rv-mm-select')return;
      if(action==='rv-mm-quick')return openQuick(target);
      if(action==='rv-mm-legacy-more'){R.mmLegacyLimit=(R.mmLegacyLimit||36)+36;return refreshPanel();}
      if(action==='rv-mm-generate'){
        R.busy=true;R.mmRunning=true;R.status='Preparando análisis…';R.percent=0;R.mmChoice=null;
        refreshPanel();window.DirectWave?.pause();
        try{
          R.clips=await api.call('clips.list');window.DirectWave?.setCatalog(R.clips);
          const result=await api.call('memes.montage.generate',{id:p.id});
          if(project().id!==p.id)return;
          S.project=result.project;R.summary=null;api.toast(result.count+' memes insertados · '+((result.performance?.totalMs||0)/1000).toFixed(1)+' s');
        }finally{R.busy=false;R.mmRunning=false;refreshPanel();window.DirectWave?.refresh();refreshClock(0);mount(S,api);}
        return;
      }
      if(['rv-mm-nudge','rv-mm-undo','rv-mm-redo','rv-mm-move'].includes(action)){
        const d=montageDrafts().find(x=>x.id===target.dataset.draft);if(!d)return;
        const delta=Number(target.dataset.delta)||0,start=action==='rv-mm-nudge'?d.start+delta:montageTime();
        return moveMeme(d.id,d.sectionId,start,action==='rv-mm-nudge'?Math.sign(delta):Math.sign(start-d.start),action==='rv-mm-undo'?'undo-position':action==='rv-mm-redo'?'redo-position':'move');
      }
      if(action==='rv-mm-close'){R.mmChoice=null;return refreshPanel();}
      if(action==='rv-mm-select'){
        R.mmSelected=target.dataset.draft;R.mmChoice=null;window.DirectWave?.state&&(window.DirectWave.state.playSel=false);
        if(R.mode==='video'||cur().id!==target.dataset.section){if(!canVisit(target.dataset.section))return api.toast('Subsección bloqueada hasta aprobar las anteriores.',true);const s=p.sections.find(x=>x.id===target.dataset.section);if(!Seq.stepAllowed(s,'extras'))return api.toast('Aprueba Limpiar e Imágenes primero.',true);R.mode='secciones';goPart(s.id);R.tab='extras';api.render();}
        const d=montageDrafts().find(x=>x.id===R.mmSelected),v=document.getElementById('rv-live');
        if(d&&v){window.DirectWave?.setCatalog(R.clips);const seek=()=>{if(!window.DirectWave?.seekMeme(d.id)){v.pause();v.currentTime=d.start;}};if(v.readyState)seek();else v.addEventListener('loadedmetadata',seek,{once:true});}
        return refreshPanel();
      }
      if(action==='rv-mm-replace')return openMemeBrowser(target.dataset.draft,[],target);
      if(action==='rv-mm-add'){
        const sid=target.dataset.section||cur()?.id;
        window.DirectWave?.pause();
        return montageChoices(action==='rv-mm-replace'?{draftId:target.dataset.draft}:{sectionId:sid,start:montageTime()});
      }
      if(action==='rv-mm-more'){
        const c=R.mmChoice;if(!c)return;
        return montageChoices({draftId:c.draftId,sectionId:c.point.sectionId,start:c.point.start,exclude:[...new Set([...c.exclude,...c.options.map(o=>o.clipId)])]});
      }
      if(action==='rv-mm-search'||action==='rv-mm-page'){
        const c=R.mmChoice;if(!c)return;
        const query=document.getElementById('rv-mm-query')?.value??c.query??'';
        const result=await api.call('memes.montage.search',{id:p.id,draftId:c.draftId,sectionId:c.point.sectionId,start:c.point.start,query,page:action==='rv-mm-page'?Number(target.dataset.page):0});
        R.mmChoice={...c,searchMode:true,query,...result};return refreshPanel();
      }
      let edit;
      if(action==='rv-mm-pick'){
        const c=R.mmChoice;if(!c)return;
        edit={action:c.draftId?'replace':'add',draftId:c.draftId,sectionId:c.point.sectionId,start:c.point.start,signature:c.point.signature,clipId:target.dataset.clip};
      }else if(action==='rv-mm-remove')edit={action:'remove',draftId:target.dataset.draft};
      else if(action==='rv-mm-clear'){if(!window.confirm('¿Quitar todos los video memes de este proyecto?'))return;edit={action:'clear'};}
      else if(action==='rv-mm-exempt')edit={action:target.dataset.exempt==='true'?'exempt':'require',groupId:target.dataset.group};
      else if(action==='rv-mm-approve')edit={action:'approve',groupId:target.dataset.group};
      else if(action==='rv-mm-layout')edit={action:'layout',draftId:target.dataset.draft,layout:target.dataset.layout};
      else if(action==='rv-mm-audio')edit={action:'audio',draftId:target.dataset.draft,enabled:target.dataset.enabled==='true'};
      else if(action==='rv-mm-move')edit={action:'move',draftId:target.dataset.draft,sectionId:target.dataset.section,start:montageTime()};
      if(edit){
        target.disabled=true;try{S.project=await api.call('memes.montage.edit',{id:p.id,...edit});R.mmChoice=null;R.summary=null;api.toast(edit.action==='remove'?'Meme retirado':edit.action==='move'?'Ubicación ajustada al final de frase':edit.action==='exempt'?'Sección seria: mínimo exento':edit.action==='require'?'Mínimo de un meme restablecido':edit.action==='approve'?'Montaje confirmado':'Meme guardado en el montaje');}
        finally{target.disabled=false;refreshPanel();window.DirectWave?.refresh();refreshClock(0);mount(S,api);}
      }
      return;
    }
    if (window.DirectWave?.handles(action)) return window.DirectWave.click(action, target);
    if (action === 'rv-step') { R.step = target.dataset.step; return api.render(); }
    if (action === 'rv-view') { R.view = target.dataset.view; return api.render(); }
    if (action === 'rv-part') { R.part = target.dataset.id; return api.render(); }
    // ── Por secciones ──
    if (action === 'rv-mode') { R.drawer=false;if(target.dataset.mode==='video'&&!p.sections.every(s=>Seq.done(s)))return api.toast('Completa las subsecciones en orden antes de revisar todo el video.',true);R.mode=target.dataset.mode;R.search=null;return api.render(); }
    if (action === 'rv-sec') {if(R.busy)return;if(goPart(target.dataset.id))return api.render();return;}
    if (action === 'rv-drawer') { R.drawer = !R.drawer; return api.render(); }
    if (action === 'rv-seek-live') { const v = document.getElementById('rv-live'); if (v) v.currentTime = Number(target.dataset.t); return; }
    if(action==='rv-tab'){
      closeQuick();closeBrowser();
      const next=target.dataset.tab;if(R.tab===next||R.busy)return;if(!Seq.stepAllowed(cur(),next))return api.toast('Aprueba primero el paso anterior de esta subsección.',true);
      const previous=R.tab;R.tab=next;
      // Same source, same player node: keep its decoder, buffer and current time.
      if(R.mode==='secciones'&&R.view==='editar'&&!R.library&&document.getElementById('rv-live')){
        S.rvStep=next;
        const work=document.querySelector('.rv-work');work?.classList.remove('rv-work-'+previous);work?.classList.add('rv-work-'+next);
        document.querySelectorAll('.rv-steps3 [data-tab]').forEach(el=>{el.classList.toggle('active',el.dataset.tab===next);el.classList.toggle('done',stepOk(cur(),el.dataset.tab));});
        const right=document.querySelector('.rv-topbar-right'),ok=stepOk(cur());
        if(right){right.querySelector('[data-dl="rv-approve"],[data-dl="rv-unapprove"],.rv-ok')?.remove();right.querySelector('[data-dl="rv-unapprove"]')?.remove();right.insertAdjacentHTML('beforeend',ok?'<span class="rv-ok">✅ '+STEP_NAME[next]+' aprobado</span>'+btn('rv-unapprove','✏️ Editar de nuevo','secondary'):btn('rv-approve','✅ Aprobar','rv-auto','aria-label="✅ Aprobar y seguir" '+(R.busy?'disabled':'')));}
        window.DirectWave?.changeStep(previous,next);refreshPanel();return;
      }
      return api.render();
    }
    const g = R.mode === 'secciones' ? currentGroup() : null;
    const c = R.mode === 'secciones' ? cur() : null;
    if (action === 'rv-edit-section') {
      const manual = c.layouts.some(l => l.source !== 'auto');
      const force = manual && confirm('Cambiaste la distribución a mano. ¿Rehacerla también? (Aceptar = rehacer todo; Cancelar = conservar tus cambios)');
      return runSection(c.id, false);
    }
    if (action === 'rv-approve') {
      if(R.busy||!canVisit(c.id)||!Seq.stepAllowed(c,R.tab))return;
      const row=R.visualReport?.parts?.find(x=>x.sectionId===c.id),planRow=(R.imagePlan||[]).find(x=>x.sectionId===c.id);
      const missing=R.tab==='imagenes'&&(row?row.review+row.pending+row.unprocessed+row.graphicPending:planRow?.missing||0);
      if(missing&&!confirm('Hay '+missing+' intervalos pendientes. Se conservará solo el presentador en esos momentos. ¿Aprobar de todos modos?'))return;
      const { learned, ...approved } = await api.call('section.approve', { id: p.id, sectionId: c.id, approved: true, step: R.tab, allowPending:Boolean(missing) });
      S.project = approved;
      api.toast('✅ ' + STEP_NAME[R.tab] + ' de «' + labelOf(c) + ' · ' + titleOf(c) + '» aprobado' + (learned ? ' · 🧠 aprendí de ' + (learned.good + learned.bad) + ' correcciones' : ''));
      return nextAfterApprove();
    }
    if (action === 'rv-unapprove') { S.project = await api.call('section.approve', { id: p.id, sectionId: c.id, approved: false, step: R.tab }); return api.render(); }
    if (action === 'rv-prev' || action === 'rv-next') {
      if(R.busy)return;const list=p.sections,i=list.findIndex(x=>x.id===c.id),to=list[i+(action==='rv-next'?1:-1)];
      if(action==='rv-next'&&!Seq.done(c,phase()))return api.toast('Aprueba esta parte antes de avanzar.',true);
      if(to&&goPart(to.id))return api.render();return;
    }
    if(action==='rv-global-library'){window.DirectLong.deactivate();return navigate('global-library');}
    if (action === 'rv-library') { R.drawer = false; R.library = !R.library; R.libPreview = null; R.clips = await api.call('clips.list').catch(() => R.clips); return api.render(); }
    if (action === 'rv-clip-play') { R.libPreview = target.dataset.clip; return api.render(); }
    if (action === 'rv-mpack') {
      R.packing = 'Elige el pack…';
      api.render();
      try {
        const r = await api.call('clips.pack', { id: p.id });
        if (r) {
          R.clips = r.items;
          const parts = [r.added + ' memes nuevos', r.duplicates ? r.duplicates + ' repetidos' : '', r.chroma ? r.chroma + ' con fondo verde' : '', r.trimmed ? r.trimmed + ' recortados a 15 s' : '',
            r.analyzedAI ? r.analyzedAI + ' analizados con IA' : 'clasificados por nombre' + (r.transcribed ? ' y voz' : '')].filter(Boolean);
          api.toast(parts.join(' · '), !r.added);
          if (r.errors?.length) setTimeout(() => api.toast(r.errors.length + ' sin importar: ' + r.errors.slice(0, 2).join(' · '), true), 2500);
        }
      } finally { R.packing = null; }
      return api.render();
    }
    if (action === 'rv-msplit') {
      R.packing = 'Elige el video…';
      api.render();
      try {
        const r = await api.call('memes.split.open', { id: p.id });
        if (r) { R.split = r; R.splitPlay = null; api.toast(r.segments.length + ' tramos encontrados: revísalos'); }
      } finally { R.packing = null; }
      return api.render();
    }
    if (action === 'rv-ssplit-keep') { const x = R.split?.segments[+target.dataset.i]; if (x) x.keep = target.checked; return api.render(); }
    if (action === 'rv-ssplit-all') { const all = R.split.segments.every(x => x.keep); R.split.segments.forEach(x => { x.keep = !all; }); return api.render(); }
    if (action === 'rv-ssplit-adj') {
      const x = R.split?.segments[+target.dataset.i];
      if (!x) return;
      const d = Number(target.dataset.d), j = R.split;
      if (target.dataset.edge === 'start') x.start = Math.max(0, Math.min(x.end - 0.6, Math.round((x.start + d) * 100) / 100));
      else x.end = Math.min(j.duration, Math.max(x.start + 0.6, Math.round((x.end + d) * 100) / 100));
      if (R.splitPlay?.i === x.i) R.splitPlay = null;
      return api.render();
    }
    if (action === 'rv-ssplit-play') {
      const x = R.split?.segments[+target.dataset.i];
      if (!x || R.splitPlay?.i === x.i) return;
      R.splitPlay = { i: x.i, url: null };
      target.classList.add('busy');
      R.splitPlay.url = await api.call('memes.split.preview', { jobId: R.split.jobId, start: x.start, end: x.end });
      return api.render();
    }
    if (action === 'rv-ssplit-cancel') { R.split = null; R.splitPlay = null; return api.render(); }
    if (action === 'rv-ssplit-save') {
      const chosen = R.split.segments.filter(x => x.keep).map(x => ({ start: x.start, end: x.end }));
      R.packing = 'Guardando…';
      api.render();
      try {
        const r = await api.call('memes.split.save', { id: p.id, jobId: R.split.jobId, segments: chosen });
        R.clips = r.items;
        R.split = null; R.splitPlay = null;
        api.toast(r.added + ' memes nuevos en tu biblioteca' + (r.duplicates ? ' · ' + r.duplicates + ' repetidos' : '') + (r.chroma ? ' · ' + r.chroma + ' con fondo verde' : ''), !r.added);
      } finally { R.packing = null; }
      return api.render();
    }
    if (action === 'rv-msug-part' || action === 'rv-msug-all') {
      target.disabled = true;
      try {
        if (!R.clips) R.clips = await api.call('clips.list', {}).catch(() => R.clips);
        const r = await api.call('memes.suggest', { id: p.id, sectionId: action === 'rv-msug-part' ? cur().id : null });
        S.project = r.project; R.summary = null;
        api.toast(r.count ? '✨ ' + r.count + ' meme' + (r.count > 1 ? 's' : '') + ' sugerido' + (r.count > 1 ? 's' : '') + ': acéptalos o descártalos' : 'No hay frases con una emoción clara para tus memes', !r.count);
      } finally { target.disabled = false; }
      return api.render();
    }
    if(action==='rv-msug-preview'){
      const rid=target.dataset.reaction,box=document.getElementById('meme-preview-'+rid);
      target.disabled=true;if(box)box.textContent='Preparando vista previa…';
      try{const url=await api.call('memes.preview',{id:p.id,sectionId:target.dataset.section||cur().id,reactionId:rid,option:Number(document.querySelector('input[name="meme-'+rid+'"]:checked')?.value||0),layout:document.getElementById('meme-layout-'+rid)?.value,memeAudio:document.getElementById('meme-audio-'+rid)?.checked===true});
      if(box){const v=document.createElement('video');v.controls=true;v.autoplay=true;v.style.width='100%';v.src=url;box.replaceChildren(v);}}catch(e){if(box)box.textContent=e.message;else api.toast(e.message,true);}finally{target.disabled=false;}return;
    }
    if (action === 'rv-msug-ok' || action === 'rv-msug-no' || action==='rv-msug-none') {
      const sid = target.dataset.section || cur().id;
      target.disabled = true;
      S.project = await api.call(action === 'rv-msug-ok' ? 'memes.accept' : 'memes.reject', { id: p.id, sectionId: sid, reactionId: target.dataset.reaction,all:action==='rv-msug-none',option:Number(document.querySelector('input[name="meme-'+target.dataset.reaction+'"]:checked')?.value||0),layout:document.getElementById('meme-layout-'+target.dataset.reaction)?.value,memeAudio:document.getElementById('meme-audio-'+target.dataset.reaction)?.checked===true });
      R.summary = null;
      api.toast(action === 'rv-msug-ok' ? 'Meme aceptado' : 'Contexto descartado; el meme sigue disponible');
      return api.render();
    }
    if (action === 'rv-msug-okall') {
      const part = cur();
      target.disabled = true;
      for (const r of (part.reactions || []).filter(x => x.source === 'sugerido')) S.project = await api.call('memes.accept', { id: p.id, sectionId: part.id, reactionId: r.id });
      R.summary = null;
      api.toast('😂 Memes aceptados');
      return api.render();
    }
    if (action === 'rv-mpack-stop') { await api.call('clips.pack.cancel', {}); R.packing = 'Deteniendo…'; const el = document.getElementById('rv-mpack-status'); if (el) el.textContent = R.packing; return; }
    if(action==='rv-mfilter'){R.memeFilter=target.dataset.emo||null;R.mmLegacyLimit=36;return refreshPanel();}
    if (action === 'rv-clip-add') {
      target.disabled = true;
      try {
        const r = await api.call('clips.add', { id: p.id, kind: target.dataset.kind });
        if (!r) return;
        R.clips = r.items;
        api.toast(r.added ? r.added + ' añadido' + (r.added > 1 ? 's' : '') + ' a la biblioteca' : 'No se añadió nada', !r.added);
        if (r.errors?.length) api.toast(r.errors.slice(0, 2).join(' · '), true);
      } finally { target.disabled = false; }
      return api.render();
    }
    if (action === 'rv-clip-del') {
      if (!confirm('¿Quitar este clip de la biblioteca? (Los videos ya exportados no cambian)')) return;
      R.clips = await api.call('clips.remove', { clipId: target.dataset.clip });
      for (const role of ['intro', 'ending']) if (p.settings.clips?.[role]?.id === target.dataset.clip) S.project = await api.call('clips.use', { id: p.id, role, clipId: null });
      if (R.libPreview === target.dataset.clip) R.libPreview = null;
      refreshClock(0); return api.render();
    }
    if (action === 'rv-clip-use') {
      S.project = await api.call('clips.use', { id: p.id, role: target.dataset.role, clipId: target.dataset.clip || null });
      refreshClock(0); return api.render();
    }
    if (action === 'rv-cta-add') {
      const v = document.getElementById('rv-live');
      if (!v) return api.toast('Pulsa «✂ Editar en vivo» y pon el video donde quieras el llamado', true);
      const part = cur();
      const type = document.getElementById('rv-cta-type')?.value || 'suscribir';
      const text = type === 'comentar' ? (document.getElementById('rv-cta-text')?.value || '').trim() : '';
      await updateSection(part.id, { ctas: [...(part.ctas || []), { type, start: v.currentTime, text }] });
      return api.toast((CTA_NAMES[type] || type) + ' en ' + clock(v.currentTime));
    }
    if (action === 'rv-cta-del') {
      const part = cur(), cid = target.dataset.id;
      await updateSection(part.id, target.dataset.source === 'manual' ? { ctas: (part.ctas || []).filter(x => x.id !== cid) } : { ctaOff: [...(part.ctaOff || []), cid] });
      return api.toast('Llamado quitado');
    }
    if (action === 'rv-cta-restore') return updateSection(cur().id, { ctaOff: [] });
    if (action === 'rv-sug-add' || action === 'rv-sug-all') {
      const part = cur();
      const chosen = (R.sug?.fun || []).filter(x => action === 'rv-sug-all' || x.id === target.dataset.id);
      if (!chosen.length) return;
      target.disabled = true;
      const items = [];
      for (const x of chosen) items.push(await addSuggestion(part, x));
      await updateSection(part.id, { reactions: [...(project().sections.find(x => x.id === part.id).reactions || []), ...items] });
      return api.toast('✨ ' + items.length + (items.length > 1 ? ' sugerencias puestas' : ' sugerencia puesta'));
    }
    if (action === 'rv-meme-lib' || action === 'rv-meme-own') {
      const v = document.getElementById('rv-live');
      if (!v) return api.toast('Pulsa «✂ Editar en vivo» y pon el video donde quieras el meme', true);
      const at = v.currentTime;
      let memeId = target.dataset.meme;
      if (action === 'rv-meme-lib') { target.disabled = true; const r = await api.call('clips.meme', { id: p.id, clipId: target.dataset.clip }); S.project = r.project; memeId = r.memeId; }
      const meme = S.project.memes.find(m => m.id === memeId);
      const length = Math.min(8, Math.max(1.2, meme?.duration || 2.5));
      const part = cur();
      await updateSection(part.id, { reactions: [...(part.reactions || []), { kind: 'meme', memeId, start: at, length, sound: 'ninguno', source: 'manual' }] });
      api.toast('😂 Meme puesto en ' + clock(at));
      return api.render();
    }
    if (action === 'rv-cut-del') { await window.DirectWave?.deleteCut(target.dataset.cut); return refreshPanel(); }
    if (action === 'rv-cut-try') { if (R.view !== 'editar') { R.view = 'editar'; api.render(); } return window.DirectWave?.tryCut(target.dataset.cut); }
    if (action === 'rv-sil-mode') {
      const mode = target.dataset.mode;
      S.project = await api.call('settings.save', { id: p.id, settings: { silence: { mode } } });
      // Si ya había silencios detectados, se vuelven a detectar con la nueva sensibilidad.
      if (cur().cuts.some(x => x.auto)) S.project = await api.call('cuts.auto', { id: p.id, sectionId: c.id, mode });
      return api.render();
    }
    if (action === 'rv-silences') {
      target.disabled = true;
      try { S.project = await api.call('cuts.auto', { id: p.id, sectionId: c.id }); }
      finally { target.disabled = false; }
      R.summary = null;
      const n = cur().cuts.filter(x => x.auto && x.enabled !== false).length, sug = cur().cuts.filter(x => x.auto && x.suggested && x.enabled === false).length;
      api.toast(n || sug ? '🧠 ' + n + ' cortes en rojo' + (sug ? ' y ' + sug + ' sugerencias en amarillo' : '') + '. Corrige lo que esté mal.' : 'No encontré nada que cortar.');
      refreshPanel(); window.DirectWave?.refresh();
      return;
    }
    if (action === 'rv-smart') {
      R.busy = true; R.status = 'Buscando fotos de la sección…'; R.percent = 3;
      api.render();
      try {
        const r = await api.call('images.smart', { id: p.id, sectionId: c.id });
        S.project = r.project;
        const tema = r.topic?.name ? ' · Tema: ' + [r.topic.name, r.topic.opponent && 'vs ' + r.topic.opponent, r.topic.year].filter(Boolean).join(' ') + (r.topic.source === 'wikipedia' ? ' (de Wikipedia)' : '') : '';
        const how = (r.timing === 'transcripción' ? ' · tiempos exactos por transcripción' : ' · tiempos aproximados (instala Whisper en 🧠 IA para exactos)') + (r.ai ? ' · plan de la IA (' + r.ai + ')' : '');
        api.toast('🔎 ' + r.placed.length + ' fotos puestas' + tema + how + (r.notes.length ? ' · ' + r.notes.slice(0, 2).join(' · ') : '') + (r.placed.length ? '. Revisa y cambia con 🔄 las que no te gusten.' : ''), !r.placed.length);
        if (r.captcha && confirm('El buscador ' + r.captcha.engine + ' pidió verificar que eres una persona. ¿Abrir la ventana para resolverlo (una sola vez) y volver a buscar después?')) await api.call('images.captcha', { url: r.captcha.url });
      } catch (error) { api.toast(error.message, true); }
      finally { R.busy = false; api.render(); }
      return;
    }
    if (action === 'rv-brain') {
      target.disabled = true;
      try { brainModal(await api.call('learn.status', { mic: c?.take?.mic || '', mode: p.settings.silence?.mode || 'normal' })); }
      catch (error) { api.toast(error.message, true); }
      finally { target.disabled = false; }
      return;
    }
    if (action === 'rv-sec-voice') {
      for (const x of partsOf(g)) S.project = await api.call('section.update', { id: p.id, sectionId: x.id, patch: { voice: target.dataset.voice } });
      R.summary = null; return api.render();
    }
    if (action === 'rv-voice-sample') {
      const first = partsOf(g).find(x => x.take);
      const profile = g.voice && g.voice !== 'auto' ? g.voice : p.settings.voice.profile;
      target.disabled = true;
      try {
        const sample = await api.call('voice.sample', { id: p.id, sectionId: first.id, profile });
        R.audio?.pause();
        R.audio = new Audio(target.dataset.which === 'original' ? sample.original : sample.processed);
        R.audio.play().catch(() => {});
      } finally { target.disabled = false; }
      return;
    }
    if (action === 'rv-intro-listen') {
      if (g.intro || g.transition.narrator === false) {
        if (g.transition.sound !== 'ninguno') new Audio(await api.call('audio.sample', { kind: 'sfx', name: g.transition.sound })).play().catch(() => {});
        return;
      }
      target.disabled = true;
      try {
        const r = await api.call('narrator.preview', { id: p.id, sectionId: g.id });
        S.project = r.project;
        if (g.transition.sound !== 'ninguno') new Audio(await api.call('audio.sample', { kind: 'sfx', name: g.transition.sound })).play().catch(() => {});
        if (r.sting) { const m = new Audio(r.sting); m.volume = 0.15; m.play().catch(() => {}); }
        setTimeout(() => new Audio(r.url).play().catch(() => {}), Math.round(r.start * 1000));
        api.toast('Cartela de ' + r.length.toFixed(1).replace('.', ',') + ' s: «' + r.text + '»');
      } finally { target.disabled = false; }
      return;
    }
    if (action === 'rv-open') { const to = target.dataset.to; if (R.busy) return; S.tab = to; R.mode = 'secciones'; if (!goPart(target.dataset.id)) return; return api.render(); }
    if (action === 'rv-img-more') { R.imgMore = !R.imgMore; return refreshPanel(); }
    if (action.startsWith('rv-anime-')) return animeAction(action, target);
    if (action === 'rv-guide-copy') { const g = await api.call('images.guide.prompt', { id: p.id }); return api.toast('Prompt copiado (' + g.count + ' momentos). Pégalo en tu IA y copia su respuesta completa.'); }
    if (action === 'rv-guide-paste') { const g = await api.call('images.guide.import', { id: p.id }); S.project = g.project; R.guideFor = null; api.render(); return api.toast('Recibí ' + g.added + ' búsquedas' + (g.missing.length ? ' · faltan ' + g.missing.length + ': copia el prompt otra vez y trae solo esas' : ' · ya puedes buscar en todo el video')); }
    if (action === 'rv-zip-open') { R.zipOpen = !R.zipOpen; return refreshImages(); }
    if (action === 'rv-img-reopen') { S.project = await api.call('section.approve', { id: p.id, sectionId: target.dataset.id, approved: false, step: 'imagenes' }); return api.render(); }
    if (['rv-visual-all','rv-visual-part','rv-visual-slot','rv-visual-accept'].includes(action)) {
      if(R.busy||R.imageJob)return;
      const fill=document.getElementById('rv-fill-approved'),body=action==='rv-visual-all'?{id:p.id,includeApproved:fill?fill.checked:false}:{id:p.id,sectionId:c.id,...(target.dataset.order?{order:Number(target.dataset.order)}:{})};
      R.fillApproved=fill?fill.checked:R.fillApproved;window.DirectWave?.pause();R.busy=true;R.imageJob=true;R.visualRunning=action!=='rv-visual-accept';R.status='Buscando fotos y preparando ilustraciones…';R.percent=0;api.render();
      try{
        const r=await api.call(action==='rv-visual-accept'?'images.global.accept':'images.global.search',body);
        if(project().id!==p.id)return;
        S.project=r.project;R.visualReport=r.report;R.visualReportFor=p.id+'|'+r.project.updatedAt;R.imagePlanFor=null;R.summary=null;
        if(window.DirectWave?.state)window.DirectWave.state.planSelection=null;
        if(action==='rv-visual-accept')api.toast('Foto colocada en la línea de tiempo');
        else{const rows=r.report.parts.filter(x=>action==='rv-visual-all'||x.sectionId===c.id),left=rows.reduce((n,x)=>n+holesOf(x),0);
          R.anime=null;loadAnime();const photos=rows.reduce((n,x)=>n+x.real+x.provisional+x.existing,0),drawn=rows.reduce((n,x)=>n+x.generated,0),charts=rows.reduce((n,x)=>n+x.local,0);
          api.toast((r.canceled?'Detenido':left?'Terminado':'Imágenes completas')+' · '+photos+' fotos'+(drawn?' · '+drawn+' ilustraciones':'')+(charts?' · '+charts+' gráficos':'')+(left?' · faltan '+left:'')+(r.reopened?.length?' · '+r.reopened.length+(r.reopened.length===1?' parte aprobada quedó':' partes aprobadas quedaron')+' por revisar':'')+(r.problems?.length?' · No respondieron: '+r.problems.map(x=>x.engine).join(', '):''));}
      }catch(error){api.toast(error.message,true);}
      finally{R.busy=false;R.imageJob=false;R.visualRunning=false;api.render();}
      return;
    }
    if (action === 'rv-prompt-close') return document.getElementById('rv-prompt')?.close();
    if (action === 'rv-pack-prompt' || action === 'rv-pack-view') {
      const view=action==='rv-pack-view',attrs=target.dataset.all?'data-all="1"':'data-id="'+esc(target.dataset.id||c.id)+'"';
      R.imageJob=true;let r;try{r=await api.call('images.prompt',{id:p.id,sectionId:target.dataset.all?null:target.dataset.id||c.id,copy:!view});}finally{R.imageJob=false;}
      if(project()?.id!==p.id)return;
      S.project=r.project;
      if(view){api.render();return promptDialog(r,attrs);}
      document.getElementById('rv-prompt')?.close();
      api.toast('Prompt copiado · '+r.scope+' · '+(r.missing===1?'1 imagen':r.missing+' imágenes')+'. Pégalo en tu IA y vuelve con «Subir imágenes».');
      return api.render();
    }
    if (action === 'rv-pack-clear') {
      if (R.busy) return;
      target.disabled=true;
      try {
        const r=await api.call('images.clear.part',{id:p.id,sectionId:c.id});
        if (r.canceled) return;
        S.project=r.project; R.summary=null; R.search=null;
        api.toast(r.removed+' imágenes eliminadas. Puedes importar de nuevo.'+(r.errors.length?' '+r.errors.length+' archivos no se pudieron borrar.':''),!!r.errors.length);
        return api.render();
      } finally { target.disabled=false; }
    }
    if(action==='rv-slot-file'||action==='rv-slot-paste'){const pick=window.DirectWave?.state?.planSelection;if(!pick||pick.sectionId!==c.id)return;target.disabled=true;R.imageJob=true;try{S.project=await api.call('images.slot.import',{id:p.id,sectionId:c.id,order:pick.order,paste:action==='rv-slot-paste'});R.imagePlanFor=null;R.summary=null;window.DirectWave.state.planSelection=null;}finally{R.imageJob=false;target.disabled=false;}return api.render();}
    if(action==='rv-pack-place'){target.disabled=true;try{S.project=await api.call('images.place',{id:p.id,sectionId:c.id});R.imagePlanFor=null;R.summary=null;api.toast('Ubicación actualizada sin modificar tus composiciones existentes.');}finally{target.disabled=false;}return api.render();}
    if(action==='rv-pack-retry'){R.imagePlanFailed=null;R.imagePlanFor=null;loadImagePlan();return refreshPanel();}
    if (action === 'rv-pack-import') {
      document.getElementById('rv-prompt')?.close();
      target.disabled = true;
      try {
        R.imageJob=true;
        const r = await api.call('images.bulk', { id: p.id, sectionId:target.dataset.all?null:target.dataset.id||c.id });
        S.project = r.project;
        if (r.canceled) return;
        const pending=(r.plan||[]).reduce((n,x)=>n+x.missing,0);
        const scope=target.dataset.all?'Todo el video':r.plan?.[0]?.code||'Esta parte';
        const suffix=' · '+scope+': '+(r.plan||[]).reduce((n,x)=>n+x.placed,0)+' colocadas · '+(r.plan||[]).reduce((n,x)=>n+x.unplaced,0)+' sin colocar · '+pending+' por conseguir';
        const extras=[r.skippedExisting?.length?r.skippedExisting.length+' ya disponibles, conservadas':'',r.outside?.length?r.outside.length+' de otras partes o sin código, omitidas':'',r.locked?.length?r.locked.length+' aprobadas, omitidas':'',...(r.notes||[])].filter(Boolean).join(' · ');
        if(r.imageFiles===0&&r.emptyZips?.length)api.toast('El ZIP no contiene imágenes compatibles (JPG, PNG o WEBP). No se modificó ninguna foto.'+suffix,true);
        else if(!r.added)api.toast('No se añadieron imágenes'+(extras?' · '+extras:'')+(r.errors?.length?' · '+r.errors[0]:'')+suffix,true);
        else api.toast(r.added+' imágenes añadidas'+(extras?' · '+extras:'')+suffix+(r.errors?.length?' · '+r.errors.length+' archivos omitidos':''),!!r.errors?.length);
        R.summary=null;R.imagePlanFor=null;R.imagePlanFailed=null;R.imagePlanError=null;window.DirectWave?.setImagePlan(r.plan||[]);
      } finally { R.imageJob=false;target.disabled = false; }
      return api.render();
    }
    if (action === 'rv-img-upload') {
      const r = await api.call('image.import', { id: p.id, sectionId: c.id });
      S.project = r.project;
      if (r.added?.length) api.toast(r.added.length + ' fotos en la bandeja: arrástralas a la pista.');
      return api.render();
    }
    if (action === 'rv-img-paste') {
      const r = await api.call('image.paste', { id: p.id });
      S.project = await api.call('section.update', { id: p.id, sectionId: c.id, patch: { imageIds: [...new Set([...c.imageIds, r.image.id])] } });
      api.toast('Imagen pegada en la bandeja: arrástrala a la pista.');
      return api.render();
    }
    if (action === 'rv-recompose') {
      if (!g) return;
      const touched = project().sections.filter(x => x.id === g.id || (g.part && x.part?.group === g.part.group)).some(x => (x.layouts || []).some(l => l.source === 'manual'));
      if (touched && !confirm('¿Volver a colocar automáticamente las fotos y composiciones de esta parte? Se pierden los cambios que hiciste a mano.')) return;
      target.disabled = true;
      const r = await api.call('section.recompose', { id: p.id, sectionId: g.id });
      S.project = r.project; R.summary = null;
      api.toast('Imágenes repartidas con el ritmo. Pulsa «↻ Actualizar vista previa» para verlo.');
      return api.render();
    }
    if (action === 'rv-search') {
      const query = document.getElementById('rv-search-q')?.value.trim();
      if (!query) return;
      target.disabled = true;
      try { R.search = { query, ...(await api.call('image.search', { query })) }; }
      finally { target.disabled = false; }
      return api.render();
    }
    if (action === 'rv-search-pick') {
      target.disabled = true;
      const r = await api.call('image.download', { id: p.id, title: target.dataset.title, query: R.search?.query, entity: R.search?.query, sectionId: c.id });
      S.project = r.project;
      api.toast('Imagen en la bandeja: arrástrala a la pista.');
      return api.render();
    }
    if (action === 'rv-img-drop') {
      const id = target.dataset.image,img=imageOf(id),slot=(R.imagePlan||[]).find(r=>r.sectionId===c.id)?.slots.find(t=>t.imageId===id);
      if(img&&img.kind!=='video'&&!img.source?.stat&&!img.source?.graphic&&(slot||img.source?.slotOrigin==='verified-search')){
        if(R.busy||R.imageJob)return;R.busy=true;R.imageJob=true;R.visualRunning=true;R.status='Buscando otra imagen…';api.render();
        try{const r=await api.call('images.global.reject',{id:p.id,sectionId:c.id,order:slot?.order??null,imageId:id,reason:'otra'});S.project=r.project;R.visualReport=r.report;R.visualReportFor=p.id+'|'+r.project.updatedAt;R.imagePlanFor=null;api.toast(r.cached?'Imagen reemplazada al instante':'Búsqueda contextual actualizada');}catch(e){api.toast(e.message,true);}finally{R.busy=false;R.imageJob=false;R.visualRunning=false;api.render();}return;
      }
      for (const x of [c]) {
        const layouts = x.layouts.filter(l => l.imageId !== id);
        S.project = await api.call('section.update', { id: p.id, sectionId: x.id, patch: { imageIds: x.imageIds.filter(i => i !== id), layouts } });
      }
      R.summary = null; return api.render();
    }
    if (action === 'rv-layout') {
      const part = p.sections.find(x => x.id === target.dataset.section);
      const list = changeLayout(part, target.dataset.layout, target.dataset.to);
      if (list) await updateSection(part.id, { layouts: list });
      return api.render();
    }
    if (action === 'rv-fine') { S.fine = true; return api.render(); }
    if (action === 'rv-seek') { const v = document.getElementById('rv-video'); if (v) { v.currentTime = Number(target.dataset.t); v.play().catch(() => {}); } return; }
    if (action === 'rv-auto') return runAuto();
    if (action === 'rv-refresh') return R.mode === 'secciones' ? runSectionPreview() : runPreview();
    if (action === 'rv-export') { S.tab = 'exportar'; return api.render(); }
    if (action === 'rv-voice') return saveSettings({ voice: { profile: target.dataset.voice } }, 'Voz: ' + target.textContent);
    if (action === 'rv-every') return saveSettings({ cta: { every: Number(target.dataset.every) } });
    if (action === 'rv-cut') { await updateSection(s.id, { cuts: s.cuts.map(c => c.id === target.dataset.cut ? { ...c, enabled: target.dataset.on === '1' } : c) }); return window.DirectWave?.refresh(); }
    if (action === 'rv-effect') {
      const list = layouts(), l = list.find(x => x.id === target.dataset.layout);
      l.effect = EFFECT_ORDER[(EFFECT_ORDER.indexOf(l.effect) + 1) % EFFECT_ORDER.length];
      api.toast('Efecto: ' + EFFECT_NAMES[l.effect]);
      return updateSection(s.id, { layouts: list });
    }
    if (action === 'rv-swap') {
      const list = layouts(), l = list.find(x => x.id === target.dataset.layout);
      const image = freshImage(s);
      if (!image) return api.toast('No quedan imágenes sin usar. Añade más en «Ajuste fino» o quita esta.', true);
      l.imageId = image.id;
      return updateSection(s.id, { layouts: list });
    }
    if (action === 'rv-unimage') {
      const list = layouts(), l = list.find(x => x.id === target.dataset.layout);
      // Sin la imagen sigue habiendo un cambio: tu cara con un zoom suave.
      Object.assign(l, { layout: 'A', imageId: null, punch: 1.15 });
      return updateSection(s.id, { layouts: list });
    }
    if (action === 'rv-fun-sound') {
      let next = 'ding';
      const list = s.reactions.map(r => { if (r.id !== target.dataset.reaction) return r; next = SOUND_ORDER[(SOUND_ORDER.indexOf(r.sound) + 1) % SOUND_ORDER.length]; return { ...r, sound: next }; });
      if (next !== 'ninguno') api.call('audio.sample', { kind: 'sfx', name: next }).then(url => new Audio(url).play().catch(() => {})).catch(() => {});
      api.toast('Sonido: ' + (SOUND_NAMES[next] || 'ninguno'));
      return updateSection(s.id, { reactions: list });
    }
    if (action === 'rv-fun-del') return updateSection(s.id, { reactions: s.reactions.filter(r => r.id !== target.dataset.reaction) });
    if (action === 'rv-fun-add' && R.mode === 'secciones') {
      const v = document.getElementById('rv-live');
      if (!v) return api.toast('Pulsa «✂ Editar en vivo» y pon el video donde quieras la reacción', true);
      return updateSection(c.id, { reactions: [...(c.reactions || []), { kind: 'texto', text: '¡WOW!', sound: 'ding', start: v.currentTime, length: 2.2, source: 'manual' }] }).then(() => api.render());
    }
    if (action === 'rv-fun-add') {
      const v = document.getElementById('rv-video');
      const t = v ? v.currentTime : 0;
      const part = sectionAtTime(t);
      if (!part) return api.toast('Ve a un momento de una sección (no una transición) y vuelve a pulsar', true);
      const at = takeAt(part, t - startOf(part));
      return updateSection(part.id, { reactions: [...(part.reactions || []), { kind: 'texto', text: '¡WOW!', sound: 'ding', start: at, length: 2.2, source: 'manual' }] });
    }
    if (action === 'rv-memes') {
      const result = await api.call('memes.folder', { id: project().id });
      if (!result) return;
      S.project = result.project; R.summary = null;
      api.toast(result.added + ' memes añadidos' + (result.skipped ? ' · ' + result.skipped + ' ya estaban o no se pudieron leer' : '') + '.');
      return api.render();
    }
    if (action === 'rv-meme-del') {
      S.project = await api.call('memes.delete', { id: project().id, memeId: target.dataset.meme }); R.summary = null;
      return api.render();
    }
    if (action === 'rv-unzoom') {
      const list = layouts(), l = list.find(x => x.id === target.dataset.layout);
      l.punch = 1;
      return updateSection(s.id, { layouts: list });
    }
    if (action === 'rv-transition') return updateSection(s.id, { transition: { ...s.transition, enabled: s.transition.enabled === false } });
    if (action === 'rv-narrator') return updateSection(s.id, { transition: { ...s.transition, narrator: s.transition.narrator === false } });
    if ((action === 'rv-rerecord' || action === 'rv-resume') && R.mode === 'secciones' && R.view === 'editar') {
      const part = cur();
      const v = document.getElementById('rv-live');
      v?.pause();
      S.sectionId = part.id;
      S.tab = 'grabacion';
      if (action === 'rv-resume') S.resumeAt = { sectionId: part.id, at: v ? v.currentTime : 1 };
      return api.render();
    }
    if (action === 'rv-rerecord' || action === 'rv-resume') {
      const v = document.getElementById('rv-video');
      const t = v ? v.currentTime : 0;
      const part = sectionAtTime(t);
      if (!part) return api.toast('Ve a un momento de una sección (no una transición) y vuelve a pulsar', true);
      v?.pause();
      S.sectionId = part.id;
      S.tab = 'grabacion';
      if (action === 'rv-resume') S.resumeAt = { sectionId: part.id, at: takeAt(part, t - startOf(part)) };
      return api.render();
    }
  }

  async function runAuto() {
    if (R.busy) return;
    R.busy = true; R.status = 'Empezando…'; R.percent = 0;
    api.render();
    try {
      const result = await api.call('edit.auto', { id: project().id, seconds: Number(document.getElementById('rv-rhythm')?.value) || undefined });
      S.project = result.project; R.summary = result.summary;
      api.toast('Edición automática lista. Revisa cada paso y cambia lo que quieras.');
    } catch (error) { api.toast(error.message, true); }
    finally { R.busy = false; api.render(); }
  }

  async function runSectionPreview() {
    if (R.busy) return;
    const g = currentGroup();
    R.busy = true; R.busySection = g.id; R.status = 'Actualizando la vista previa de la sección…'; R.percent = 0;
    api.render();
    try {
      await api.call('preview.section', { id: project().id, sectionId: g.id });
      S.project = await api.call('get', { id: project().id }); R.summary = null; R.view='resultado';
    } catch (error) { api.toast(error.message, true); }
    finally { R.busy = false; R.busySection = null; api.render(); }
  }

  async function runPreview() {
    if (R.busy) return;
    R.busy = true; R.status = 'Actualizando la vista previa…'; R.percent = 0;
    api.render();
    try {
      await api.call('preview.render', { id: project().id });
      S.project = await api.call('get', { id: project().id });
    } catch (error) { api.toast(error.message, true); }
    finally { R.busy = false; api.render(); }
  }

  /** Avance de «Editar automáticamente» y de la vista previa. */
  function progress(detail) {
    if (!R.busy||detail.id&&detail.id!==project().id) return false;
    if(detail.kind==='meme-montage'&&detail.project&&detail.project.id===project().id){S.project=detail.project;R.summary=null;refreshPanel();window.DirectWave?.refresh();refreshClock(0);}
    R.status = detail.message || R.status;
    if (detail.kind === 'edit' || detail.kind === 'images' || detail.kind==='meme-montage') R.percent = detail.percent ?? R.percent;
    const mm=document.getElementById('rv-mm-progress');if(mm&&detail.kind==='meme-montage')mm.textContent=R.status+' · '+R.percent+'%';
    else if (detail.kind === 'preview') R.percent = 75 + Math.round((detail.percent || 0) / 4);
    const el = document.getElementById('rv-status');
    if (el) el.innerHTML = statusHtml()+(R.visualRunning?btn('rv-visual-cancel','Detener búsqueda','secondary'):'');
    return true;
  }

  /** Avance del pack de memes sin redibujar la pantalla. */
  function packProgress(detail) {
    R.packing = (detail.message || 'Importando…') + (Number.isFinite(detail.percent) ? ' · ' + Math.round(detail.percent) + ' %' : '');
    const el = document.getElementById('rv-mpack-status');
    if (el) el.textContent = R.packing;
  }

  window.DirectReview = { visualUpdate:(p)=>{if(S?.project?.id!==p.id)return;S.project=p;R.imagePlanFor=null;R.summary=null;if(S.tab==='imagenes')return loadImagePlan();refreshPanel();window.DirectWave?.refresh();}, open:id=>{R.projectId=project()?.id||S?.project?.id;R.sec=id;R.mode='secciones';}, imagesPage, mountImages, resetSequence:()=>{R.projectId=null;R.sec=null;R.tab='limpiar';R.mode='secciones';}, html, mount, handles, click, progress, packProgress, busy: () => R.busy||R.imageJob||R.mmEditing, moveMeme };
})();
