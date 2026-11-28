/**
 * Videos largos directos · Edición sencilla.
 *
 * «✨ Editar automáticamente» lo hace todo (silencios, voz, ritmo con imágenes
 * en movimiento, transiciones con narrador, Suscríbete, música, subtítulos) y
 * prepara una vista previa del video completo. Después se revisa en 5 pasos,
 * cada uno con una lista de lo que hizo la app: ✓ dejar, ✗ quitar, ✎ cambiar.
 * El editor detallado queda en «Ajuste fino».
 */
(() => {
  const L = window.DirectLayout;
  const STEPS = [['limpiar', '① Limpiar'], ['imagenes', '② Imágenes'], ['diversion', '③ Diversión'], ['musica', '④ Música'], ['exportar', '⑤ Exportar']];
  const EFFECT_NAMES = { in: 'Acercar', out: 'Alejar', pan: 'Paneo →', 'pan-r': 'Paneo ←', lapiz: 'Lápiz', pintura: 'Pintura', profundidad: 'Profundidad 2.5D', destacado: 'Jugador destacado', impacto: 'Impacto' };
  const EFFECT_ORDER = ['in', 'out', 'pan', 'pan-r', 'pintura', 'lapiz', 'profundidad', 'destacado', 'impacto'];
  const SOUND_NAMES = { ding: 'Ding', boing: 'Boing', rasguno: 'Rasguño de disco', trombon: 'Trombón triste', pop: 'Pop', tambor: 'Ba-dum-tss', impacto: 'Impacto', whoosh: 'Whoosh' };
  const SOUND_ORDER = ['ding', 'boing', 'tambor', 'rasguno', 'trombon', 'pop', 'impacto', 'whoosh', 'ninguno'];
  const MOODS = [['epica', 'Épica'], ['emotiva', 'Emotiva'], ['tension', 'Tensión'], ['ambiental', 'Ambiental'], ['ninguna', 'Sin música']];
  const R = { step: 'limpiar', busy: false, status: '', percent: 0, summary: null };
  let api = null, S = null;

  const D = () => window.DirectLong;
  const esc = v => D().esc(v);
  const clock = v => D().clock(v);
  const btn = (...a) => D().btn(...a);
  const project = () => S.project;
  const recorded = () => project().sections.filter(s => s.take);
  const imageOf = id => project().images.find(i => i.id === id);

  // ── Tiempos: toma → video completo de la vista previa ─────────────────────
  function startOf(section) {
    const piece = project().preview?.pieces?.find(p => p.kind === 'section' && p.sectionId === section.id);
    return piece ? piece.start : null;
  }
  const rangesOf = s => L.kept(s.cuts, s.take.duration);
  const outAt = (s, t) => { const base = startOf(s); return base === null ? null : base + L.mapTime(rangesOf(s), t); };
  function takeAt(s, out) {
    let acc = 0;
    for (const r of rangesOf(s)) { const len = r.end - r.start; if (out <= acc + len) return r.start + Math.max(0, out - acc); acc += len; }
    return s.take.duration;
  }
  /** Parte (sección o subsección) que se ve en el segundo `t` de la vista previa. */
  function sectionAtTime(t) {
    const piece = (project().preview?.pieces || []).filter(p => p.kind === 'section').find(p => t >= p.start && t < p.start + p.duration + 0.01);
    return piece ? project().sections.find(s => s.id === piece.sectionId) : null;
  }
  // La app compara la huella del proyecto con la de la vista previa (edit.summary).
  const stale = () => Boolean(project().preview && R.summary?.stale);
  const nameOf = s => D().fullName(s);

  // ── Pantalla ──────────────────────────────────────────────────────────────
  function html(state) {
    S = state;
    const p = project();
    if (!p.sections.some(s => s.take)) return '<div class="dl-empty"><h2>Primero graba y aprueba alguna parte</h2>' + btn('tab', 'Ir a Grabación', '', 'data-tab="grabacion"') + '</div>';
    const preview = p.preview;
    const seconds = p.settings.rhythm?.seconds || 4;
    return '<div class="rv">' +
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
    if (!p.preview) return '<div class="rv-empty"><p>Aquí verás el video completo, ya editado.</p></div>';
    return (stale() ? '<div class="rv-stale">Hiciste cambios ' + btn('rv-refresh', '↻ Actualizar vista previa', 'secondary', R.busy ? 'disabled' : '') + '</div>' : '') +
      '<video id="rv-video" controls preload="metadata" src="' + D().fileUrl(p.preview.file) + '"></video>' +
      '<div class="rv-under"><small id="rv-where">' + esc(watching()) + '</small><span>' +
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
      const images = recorded().flatMap(s => s.layouts.filter(l => l.imageId && ['B', 'C', 'D'].includes(l.layout)).map(l => ({ s, l })));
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
      const fun = recorded().flatMap(s => (s.reactions || []).map(r => ({ s, r }))).sort((a, b) => (outAt(a.s, a.r.start) ?? 0) - (outAt(b.s, b.r.start) ?? 0));
      const memes = p.memes || [];
      const memeOf = id => memes.find(m => m.id === id);
      return '<h2>Diversión</h2><p class="rv-big"><strong>' + fun.length + '</strong> reacciones · ' + memes.length + ' memes en tu carpeta</p>' +
        '<div class="rv-choice">' + btn('rv-fun-add', '＋ Reacción aquí', '', 'title="Añade un texto con sonido en el segundo que estás viendo"') + btn('rv-memes', '📁 Carpeta de memes', 'secondary') + '</div>' +
        list(fun.map(({ s, r }) => {
          const meme = r.kind === 'meme' ? memeOf(r.memeId) : null;
          const body = r.kind === 'meme' ? (meme?.name || 'Meme') : r.text;
          return '<li class="rv-item"><button class="rv-time" data-dl="rv-seek" data-t="' + (outAt(s, r.start) ?? 0).toFixed(2) + '">' + clock(outAt(s, r.start) ?? 0) + '</button>' +
            (meme ? '<span class="rv-thumb rv-meme">' + (meme.kind === 'image' ? '<img src="' + D().fileUrl(meme.file) + '" alt="">' : '🎞') + '</span>' : '<span class="rv-thumb rv-emoji">💥</span>') +
            '<span class="rv-text">' + (r.kind === 'texto' ? '<input class="rv-fun-text" data-section="' + esc(s.id) + '" data-reaction="' + esc(r.id) + '" value="' + esc(r.text) + '" maxlength="24">' : esc(body)) +
            '<small>' + (r.sound && r.sound !== 'ninguno' ? '🔊 ' + esc(SOUND_NAMES[r.sound] || r.sound) : 'Sin sonido') + (meme ? ' · ⚠ revisa sus derechos' : '') + ' · ' + esc(nameOf(s)) + '</small></span>' +
            '<span class="rv-actions">' + btn('rv-fun-sound', '🔊', 'secondary', data(s, 'data-reaction="' + esc(r.id) + '" title="Cambiar el sonido"')) +
              btn('rv-fun-del', '✗', 'secondary', data(s, 'data-reaction="' + esc(r.id) + '" title="Quitar"')) + '</span></li>';
        }), 'Sin reacciones. Pulsa «✨ Editar automáticamente» o «＋ Reacción aquí».') +
        '<p class="dl-note">Los textos y sonidos los crea la app (sin derechos de terceros). Los memes de tu carpeta pueden tener derechos de autor: decide con calma cuáles usar.</p>' +
        (memes.length ? '<h3>Tus memes</h3><div class="rv-memes">' + memes.map(m => '<span class="rv-memebox" title="' + esc(m.name) + '">' + (m.kind === 'image' ? '<img src="' + D().fileUrl(m.file) + '" alt="">' : '<video src="' + D().fileUrl(m.file) + '" muted preload="metadata"></video>') +
          btn('rv-meme-del', '✗', 'secondary', 'data-meme="' + esc(m.id) + '" title="Quitar de este proyecto"') + '</span>').join('') + '</div>' : '') +
        '<h3>Zooms a tu cara</h3>' + list(zooms.map(({ s, l }) => row({ at: outAt(s, l.start), text: 'Zoom a la cara', sub: nameOf(s), actions: btn('rv-unzoom', '✗', 'secondary', data(s, 'data-layout="' + esc(l.id) + '" title="Quitar el zoom"')) })), 'Sin zooms.');
    }
    if (R.step === 'musica') {
      const firsts = p.sections.filter(s => !(s.part?.index > 0));
      const moods = new Set(firsts.map(s => s.audio.mood === 'auto' ? p.settings.music.defaultMood : s.audio.mood));
      const mood = moods.size === 1 ? [...moods][0] : '';
      return '<h2>Música</h2><div class="rv-choice"><span>Para todo el video</span><select id="rv-mood">' + (mood ? '' : '<option value="" selected>Mezcla por sección</option>') +
        MOODS.map(([v, t]) => '<option value="' + v + '"' + (v === mood ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>' +
        '<label class="dl-field">Volumen de la música <output>' + Math.round(p.settings.music.volume * 100) + '%</output><input type="range" id="rv-volume" min="0.05" max="0.5" step="0.01" value="' + p.settings.music.volume + '"></label>' +
        '<p class="dl-note">La música baja sola cuando hablas. Cada transición lleva su música de tráiler.</p>' +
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

  // ── Montaje y eventos ─────────────────────────────────────────────────────
  function mount(state, a) {
    S = state; api = a;
    const v = document.getElementById('rv-video');
    if (v && !v.dataset.bound) v.dataset.bound = '1', v.addEventListener('timeupdate', () => { const w = document.getElementById('rv-where'); if (w) w.textContent = watching(v.currentTime); });
    if (!R.summary || R.summaryFor !== project().updatedAt) {
      R.summaryFor = project().updatedAt;
      api.call('edit.summary', { id: project().id }).then(sum => { R.summary = sum; refreshPanel(); }).catch(() => {});
    }
  }

  // Un solo oyente para los controles del panel: el panel se redibuja a menudo.
  document.addEventListener('change', e => {
    const t = e.target;
    if (!S || !t?.closest?.('.rv')) return;
    if (t.id === 'rv-rhythm') return saveSettings({ rhythm: { seconds: Number(t.value) } }, 'Ritmo guardado: pulsa «✨ Volver a editar automáticamente» para aplicarlo');
    if (t.id === 'rv-mood') return setMood(t.value);
    if (t.id === 'rv-volume') return saveSettings({ music: { volume: Number(t.value) } });
    if (t.id === 'rv-subs') return saveSettings({ subtitles: { enabled: t.checked || project().settings.subtitles.enabled, burn: t.checked } });
    if (t.classList.contains('rv-fun-text')) {
      const s = project().sections.find(x => x.id === t.dataset.section);
      return updateSection(s.id, { reactions: s.reactions.map(r => r.id === t.dataset.reaction ? { ...r, text: t.value.trim() || r.text, source: 'manual' } : r) });
    }
  });
  document.addEventListener('input', e => {
    if (e.target?.id === 'rv-volume') { const o = e.target.previousElementSibling; if (o) o.textContent = Math.round(e.target.value * 100) + '%'; }
  });

  function refreshPanel() {
    const panel = document.getElementById('rv-panel');
    if (panel) panel.innerHTML = panelHtml();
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

  async function setMood(mood) {
    if (!mood) return;
    for (const s of project().sections.filter(x => !(x.part?.index > 0))) await api.call('section.update', { id: project().id, sectionId: s.id, patch: { audio: { mood } } });
    await saveSettings({ music: { enabled: mood !== 'ninguna', defaultMood: mood === 'ninguna' ? project().settings.music.defaultMood : mood } }, 'Música para todo el video: ' + mood);
  }

  /** Imagen distinta para reemplazar: una de la sección o del proyecto que no se use en ningún sitio. */
  function freshImage(s) {
    const used = new Set(project().sections.flatMap(x => x.layouts.map(l => l.imageId)).filter(Boolean));
    const candidates = [...s.imageIds.map(imageOf), ...project().images].filter(i => i && !used.has(i.id) && !i.source?.stat);
    return candidates[0] || null;
  }

  function handles(action) { return /^rv-/.test(action); }

  async function click(action, target) {
    const p = project();
    const s = target.dataset.section ? p.sections.find(x => x.id === target.dataset.section) : null;
    const layouts = () => s.layouts.map(l => ({ ...l }));
    if (action === 'rv-step') { R.step = target.dataset.step; return api.render(); }
    if (action === 'rv-fine') { S.fine = true; return api.render(); }
    if (action === 'rv-seek') { const v = document.getElementById('rv-video'); if (v) { v.currentTime = Number(target.dataset.t); v.play().catch(() => {}); } return; }
    if (action === 'rv-auto') return runAuto();
    if (action === 'rv-refresh') return runPreview();
    if (action === 'rv-export') { S.tab = 'exportar'; return api.render(); }
    if (action === 'rv-voice') return saveSettings({ voice: { profile: target.dataset.voice } }, 'Voz: ' + target.textContent);
    if (action === 'rv-every') return saveSettings({ cta: { every: Number(target.dataset.every) } });
    if (action === 'rv-cut') return updateSection(s.id, { cuts: s.cuts.map(c => c.id === target.dataset.cut ? { ...c, enabled: target.dataset.on === '1' } : c) });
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
      api.toast(result.added + ' memes añadidos' + (result.skipped ? ' · ' + result.skipped + ' ya estaban o no se pudieron leer' : '') + '. Se usarán al «✨ Volver a editar automáticamente».');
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
    if (!R.busy) return false;
    R.status = detail.message || R.status;
    if (detail.kind === 'edit') R.percent = detail.percent ?? R.percent;
    else if (detail.kind === 'preview') R.percent = 75 + Math.round((detail.percent || 0) / 4);
    const el = document.getElementById('rv-status');
    if (el) el.innerHTML = statusHtml();
    return true;
  }

  window.DirectReview = { html, mount, handles, click, progress, busy: () => R.busy };
})();
