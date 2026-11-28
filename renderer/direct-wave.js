/**
 * Videos largos directos · editor de onda de una parte (como en Mis récords).
 *
 * Onda de voz con regla y zoom, selección A–B con asas (o arrastrando sobre la
 * onda), ▶ escuchar la selección, ✂ cortar audio y video, restaurar un corte,
 * deshacer/rehacer y video en vivo que se salta lo cortado. Los cortes son los
 * mismos de siempre (`section.cuts`, no destructivos).
 */
(() => {
  const W = { zoom: 1, sel: {}, picked: {}, undo: {}, redo: {}, peaks: {}, loading: {}, error: {}, drag: null, playSel: false };
  let api = null, S = null, onChange = () => {};
  const D = () => window.DirectLong;
  const L = window.DirectLayout;
  const esc = v => D().esc(v);
  const btn = (...a) => D().btn(...a);
  const part = () => S?.project.sections.find(s => s.id === W.partId);
  const live = () => document.getElementById('rv-live');
  const fmt = t => { const n = Math.max(0, t); return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0'); };
  const dec = t => fmt(t) + ',' + Math.floor((Math.max(0, t) % 1) * 10);

  function ticks(duration, width) {
    const pps = width / Math.max(0.01, duration);
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60].find(s => s * pps >= 66) || 60;
    const out = [];
    for (let i = 0; i <= Math.ceil(duration / step); i++) {
      const t = i * step;
      if (t > duration + 1e-4) break;
      out.push('<span class="wave-tick" style="left:' + (100 * t / duration).toFixed(5) + '%">' + (step < 1 ? dec(t) : fmt(t)) + '</span>');
    }
    return out.join('');
  }

  function bars(peaks, duration, width) {
    if (!peaks?.length) return '';
    const count = Math.max(1, Math.min(peaks.length, Math.ceil(width / 2.6)));
    const bw = width / count, out = [];
    for (let i = 0; i < count; i++) {
      const a = Math.floor(i * peaks.length / count), b = Math.max(a + 1, Math.floor((i + 1) * peaks.length / count));
      const peak = Math.min(1, Math.max(0, ...peaks.slice(a, b)));
      const h = Math.max(2, peak * 56);
      out.push('<rect x="' + (i * bw).toFixed(2) + '" y="' + ((66 - h) / 2).toFixed(2) + '" width="' + Math.max(1, bw - 0.8).toFixed(2) + '" height="' + h.toFixed(2) + '" fill="#76bce8" rx=".6"/>');
    }
    return out.join('');
  }

  function selection(p) {
    const d = p.take.duration;
    const s = W.sel[p.id] ||= { start: Math.min(1, d / 4), end: Math.min(d, Math.min(1, d / 4) + 1.5) };
    s.start = Math.max(0, Math.min(d, s.start)); s.end = Math.max(s.start, Math.min(d, s.end));
    return s;
  }

  async function load(p) {
    const key = p.take.id;
    if (W.peaks[key] || W.loading[key]) return;
    W.loading[key] = true;
    try { W.peaks[key] = (await api.call('take.waveform', { id: S.project.id, sectionId: p.id })).peaks; delete W.error[key]; }
    catch (error) { W.error[key] = error.message; }
    finally { delete W.loading[key]; if (part()?.take.id === key) refresh(); }
  }

  /** Editor completo de la parte `p` (video en vivo + onda). */
  function html(p, state) {
    S = state;
    if (!p?.take) return '<p class="dl-note">Esta parte aún no está grabada.</p>';
    W.partId = p.id;
    const src = D().fileUrl(p.take.master || p.take.original);
    return '<video id="rv-live" controls preload="metadata" src="' + src + '"></video><div id="rv-wave">' + waveHtml(p) + '</div>';
  }

  function waveHtml(p) {
    const d = p.take.duration;
    const peaks = W.peaks[p.take.id];
    if (!peaks && !W.error[p.take.id]) setTimeout(() => load(p));
    const zoom = WaveZoom.clampZoom(W.zoom);
    const width = WaveZoom.widthFor(d, 600, zoom);
    const sel = selection(p);
    const cuts = (p.cuts || []).filter(c => c.end > c.start);
    const overlays = cuts.map(c => '<div class="wave-edit-range ' + (c.enabled === false ? 'rv-cut-off' : 'rv-cut-on') + (W.picked[p.id] === c.id ? ' rv-cut-picked' : '') + '" data-cut="' + esc(c.id) + '" title="' + esc((c.reason || 'Corte') + (c.enabled === false ? ' · restaurado' : '')) + '" style="left:' + (100 * c.start / d) + '%;width:' + (100 * (c.end - c.start) / d) + '%"></div>').join('');
    const removed = d - L.keptDuration(p.cuts, d);
    const picked = cuts.find(c => c.id === W.picked[p.id]);
    const u = W.undo[p.id] || [], r = W.redo[p.id] || [];
    return '<div class="wave-editor"><div class="row between wave-controls"><strong>🎙 Onda de voz' + (p.part ? ' · ' + esc(p.part.label) : '') + '</strong><div class="row mini wave-zoom-tools">' +
      btn('wv-zoom', '−', 'secondary', 'data-step="-1" title="Alejar"') + '<output>' + zoom + '×</output>' + btn('wv-zoom', '+', 'secondary', 'data-step="1" title="Acercar"') + btn('wv-zoom', 'Ajustar', 'secondary', 'data-step="0"') + '</div></div>' +
      (W.error[p.take.id] ? '<p class="wave-error">' + esc(W.error[p.take.id]) + '</p>' : !peaks ? '<p class="muted mini" role="status">Calculando la onda de voz…</p>' : '') +
      '<div class="wave-scroll" id="rv-wave-scroll"><div class="wave-content" id="rv-wave-content" style="width:' + width + 'px;min-width:100%">' +
        '<div class="wave-ruler">' + ticks(d, width) + '</div><div class="wave-bars"><svg viewBox="0 0 ' + width + ' 66" preserveAspectRatio="none">' + bars(peaks, d, width) + '</svg></div>' +
        overlays + '<div id="rv-wave-playhead" class="wave-playhead" style="left:0%"></div>' +
        '<div id="rv-wave-sel" class="wave-current-selection" style="left:' + (100 * sel.start / d) + '%;width:' + (100 * (sel.end - sel.start) / d) + '%"></div>' +
        '<button type="button" class="wave-handle" data-wave-handle="a" style="left:' + (100 * sel.start / d) + '%" title="Arrastra el inicio">A</button>' +
        '<button type="button" class="wave-handle" data-wave-handle="b" style="left:' + (100 * sel.end / d) + '%" title="Arrastra el final">B</button>' +
      '</div></div>' +
      '<div class="row between wave-legend"><span>Rojo: se corta (audio y video) · Gris: corte restaurado · Arrastra sobre la onda para seleccionar</span><span>Se quitan ' + fmt(removed) + ' · quedan ' + fmt(d - removed) + '</span></div>' +
      '<div class="rv-wave-row"><label>A <input id="rv-wave-a" type="number" step=".01" min="0" max="' + d + '" value="' + sel.start.toFixed(2) + '"></label>' + btn('wv-here', '⤓ A aquí', 'secondary', 'data-which="start" title="Pon A donde está el video"') +
        '<label>B <input id="rv-wave-b" type="number" step=".01" min="0" max="' + d + '" value="' + sel.end.toFixed(2) + '"></label>' + btn('wv-here', '⤓ B aquí', 'secondary', 'data-which="end"') +
        '<small>' + (sel.end - sel.start).toFixed(2).replace('.', ',') + ' s</small></div>' +
      '<div class="row wrap cut-actions">' + btn('wv-play', '▶ Escuchar selección', 'secondary') + btn('wv-cut', '✂ Cortar (audio y video)', '') +
        (picked ? (picked.enabled === false ? btn('wv-toggle', '✂ Volver a cortar', 'secondary', 'data-cut="' + esc(picked.id) + '"') : btn('wv-toggle', '↶ Restaurar este corte', 'secondary', 'data-cut="' + esc(picked.id) + '"')) : '') +
        btn('wv-undo', '↶ Deshacer', 'secondary', u.length ? '' : 'disabled') + btn('wv-redo', '↷ Rehacer', 'secondary', r.length ? '' : 'disabled') +
        btn('wv-silences', '🔇 Detectar silencios', 'secondary') + (cuts.length ? btn('wv-clear', 'Restaurar todos', 'secondary') : '') + '</div></div>';
  }

  function refresh() {
    const host = document.getElementById('rv-wave');
    const p = part();
    if (!host || !p) return;
    const scroll = document.getElementById('rv-wave-scroll')?.scrollLeft || 0;
    host.innerHTML = waveHtml(p);
    const sc = document.getElementById('rv-wave-scroll');
    if (sc) sc.scrollLeft = scroll;
    tick();
  }

  function mount(state, a, changed) {
    S = state; api = a; onChange = changed || (() => {});
    const v = live();
    if (v && !v.dataset.bound) {
      v.dataset.bound = '1';
      v.addEventListener('play', () => requestAnimationFrame(loop));
      v.addEventListener('seeked', tick);
    }
  }

  // Reproducción en vivo: se salta lo cortado y para al final de la selección al escucharla.
  function loop() {
    const v = live(), p = part();
    if (!v || !p || v.paused) { W.playSel = false; return; }
    const t = v.currentTime;
    if (W.playSel && t >= selection(p).end) { v.pause(); W.playSel = false; tick(); return; }
    if (!W.playSel) {
      const cut = (p.cuts || []).find(c => c.enabled !== false && t >= c.start && t < c.end - 0.03);
      if (cut) v.currentTime = Math.min(p.take.duration, cut.end);
    }
    tick();
    requestAnimationFrame(loop);
  }

  function tick() {
    const v = live(), p = part(), head = document.getElementById('rv-wave-playhead');
    if (v && p && head) head.style.left = Math.min(100, 100 * v.currentTime / p.take.duration) + '%';
  }

  function placeSelection() {
    const p = part();
    const sel = selection(p), d = p.take.duration;
    const box = document.getElementById('rv-wave-sel');
    if (box) { box.style.left = (100 * sel.start / d) + '%'; box.style.width = (100 * (sel.end - sel.start) / d) + '%'; }
    for (const h of document.querySelectorAll('[data-wave-handle]')) h.style.left = (100 * (h.dataset.waveHandle === 'a' ? sel.start : sel.end) / d) + '%';
    const a = document.getElementById('rv-wave-a'), b = document.getElementById('rv-wave-b');
    if (a) a.value = sel.start.toFixed(2);
    if (b) b.value = sel.end.toFixed(2);
  }

  const timeAt = e => {
    const content = document.getElementById('rv-wave-content');
    const rect = content.getBoundingClientRect();
    return WaveZoom.timeAtPointer(e.clientX, rect.left, rect.width, part().take.duration);
  };

  document.addEventListener('pointerdown', e => {
    if (!part() || !e.target.closest?.('#rv-wave-content')) return;
    const handle = e.target.closest('[data-wave-handle]');
    const cut = e.target.closest('[data-cut]');
    if (cut && !handle) { W.drag = { kind: 'cut', id: cut.dataset.cut, x: e.clientX }; return; }
    W.drag = handle ? { kind: handle.dataset.waveHandle, x: e.clientX } : { kind: 'new', from: timeAt(e), x: e.clientX, moved: false };
    e.preventDefault();
  });
  document.addEventListener('pointermove', e => {
    if (!W.drag || !part()) return;
    const sel = selection(part()), t = timeAt(e);
    if (W.drag.kind === 'a') sel.start = Math.min(t, sel.end - 0.05);
    else if (W.drag.kind === 'b') sel.end = Math.max(t, sel.start + 0.05);
    else if (W.drag.kind === 'new' && Math.abs(e.clientX - W.drag.x) > 4) { W.drag.moved = true; sel.start = Math.min(W.drag.from, t); sel.end = Math.max(W.drag.from, t); }
    else return;
    placeSelection();
  });
  document.addEventListener('pointerup', e => {
    const drag = W.drag;
    W.drag = null;
    if (!drag || !part()) return;
    const p = part();
    if (drag.kind === 'cut' && Math.abs(e.clientX - drag.x) < 5) {
      // Tocar un corte lo selecciona (para restaurarlo o volver a cortarlo).
      const c = p.cuts.find(x => x.id === drag.id);
      if (c) { W.picked[p.id] = c.id; Object.assign(selection(p), { start: c.start, end: c.end }); const v = live(); if (v) v.currentTime = Math.max(0, c.start - 0.5); refresh(); }
      return;
    }
    if (drag.kind === 'new' && !drag.moved) { const v = live(); if (v) { v.currentTime = drag.from; tick(); } }
    else delete W.picked[p.id];
    if (drag.kind !== 'new' || drag.moved) refresh();
  });
  document.addEventListener('change', e => {
    if (!part() || !['rv-wave-a', 'rv-wave-b'].includes(e.target?.id)) return;
    const sel = selection(part()), v = Number(e.target.value);
    if (!Number.isFinite(v)) return;
    if (e.target.id === 'rv-wave-a') sel.start = Math.min(v, sel.end - 0.05); else sel.end = Math.max(v, sel.start + 0.05);
    refresh();
  });

  async function save(p, cuts, label) {
    (W.undo[p.id] ||= []).push(JSON.stringify(p.cuts || []));
    if (W.undo[p.id].length > 40) W.undo[p.id].shift();
    W.redo[p.id] = [];
    await commit(p, cuts);
    if (label) api.toast(label);
  }
  async function commit(p, cuts) {
    S.project = await api.call('section.update', { id: S.project.id, sectionId: p.id, patch: { cuts } });
    onChange();
    refresh();
  }

  const handles = action => /^wv-/.test(action);
  async function click(action, target) {
    const p = part();
    if (!p) return;
    const sel = selection(p), v = live();
    if (action === 'wv-zoom') {
      const step = Number(target.dataset.step);
      W.zoom = step ? WaveZoom.clampZoom(W.zoom + step) : 1;
      refresh();
      const sc = document.getElementById('rv-wave-scroll'), content = document.getElementById('rv-wave-content');
      if (sc && content) sc.scrollLeft = WaveZoom.scrollForTime((sel.start + sel.end) / 2, p.take.duration, content.scrollWidth, sc.clientWidth);
      return;
    }
    if (action === 'wv-here') { if (v) { sel[target.dataset.which] = v.currentTime; if (sel.end < sel.start) [sel.start, sel.end] = [sel.end, sel.start]; refresh(); } return; }
    if (action === 'wv-play') { if (v) { W.playSel = true; v.currentTime = sel.start; v.play().catch(() => {}); } return; }
    if (action === 'wv-cut') {
      if (sel.end - sel.start < 0.08) return api.toast('Selecciona al menos 0,08 s con A y B', true);
      const cuts = [...(p.cuts || []), { start: sel.start, end: sel.end, reason: 'Corte manual', auto: false, enabled: true }];
      delete W.picked[p.id];
      return save(p, cuts, '✂ Cortado ' + (sel.end - sel.start).toFixed(2).replace('.', ',') + ' s (audio y video)');
    }
    if (action === 'wv-toggle') {
      const id = target.dataset.cut;
      const c = p.cuts.find(x => x.id === id);
      // Un corte manual restaurado se borra; uno automático se conserva desactivado.
      const cuts = c && !c.auto && c.enabled !== false ? p.cuts.filter(x => x.id !== id) : p.cuts.map(x => x.id === id ? { ...x, enabled: x.enabled === false } : x);
      delete W.picked[p.id];
      return save(p, cuts, c?.enabled === false ? 'Cortado de nuevo' : 'Trozo recuperado');
    }
    if (action === 'wv-clear') { if (!confirm('¿Recuperar todo lo cortado en esta parte?')) return; return save(p, [], 'Se recuperó toda la toma'); }
    if (action === 'wv-undo' || action === 'wv-redo') {
      const from = action === 'wv-undo' ? W.undo[p.id] : W.redo[p.id], to = action === 'wv-undo' ? (W.redo[p.id] ||= []) : (W.undo[p.id] ||= []);
      if (!from?.length) return;
      to.push(JSON.stringify(p.cuts || []));
      return commit(p, JSON.parse(from.pop()));
    }
    if (action === 'wv-silences') {
      (W.undo[p.id] ||= []).push(JSON.stringify(p.cuts || []));
      S.project = await api.call('cuts.auto', { id: S.project.id, sectionId: p.id });
      onChange(); refresh();
      return api.toast('Silencios detectados y marcados en rojo');
    }
  }

  window.DirectWave = { html, mount, refresh, handles, click, state: W };
})();
