/**
 * ⚽ Partidos · lives de análisis post-partido (fase 1: datos del partido).
 *
 * Vive en #match-view, como «Videos largos directos» en #direct-view, y habla con
 * el backend por «match:call». Pestaña «1 · Partido»: tres bloques que se piden a
 * una IA con «📋 Copiar formato» y se cargan con «📥 Pegar» (alineaciones,
 * eventos, estadísticas); la revisión dibuja las formaciones (con un deslizador de
 * minuto que aplica cambios y expulsiones), el marcador, los momentos clave para
 * el live, los eventos y las estadísticas.
 */
(() => {
  const M = { active: false, page: 'home', tab: 'partido', list: [], id: null, data: null, minute: 1, open: {} };
  const view = () => document.getElementById('match-view');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function call(action, data) {
    const r = await window.studio.call('match:call', { action, data });
    if (!r.ok) throw Error(r.error || 'Error');
    return r.data;
  }
  function toast(message, bad = false) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = message; t.hidden = false; t.classList.toggle('bad', bad);
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  const btn = (action, text, cls = '', attrs = '') => '<button data-mt="' + action + '" class="' + cls + '" ' + attrs + '>' + text + '</button>';

  // ── Activar / salir ──────────────────────────────────────────────────────
  async function activate() {
    M.active = true;
    document.body.classList.add('match-active');
    document.getElementById('view').hidden = true;
    const dv = document.getElementById('direct-view'); if (dv) dv.hidden = true;
    view().hidden = false;
    document.querySelectorAll('#sidebar .nav').forEach(n => n.classList.toggle('active', n.dataset.action === 'partidos'));
    if (M.page === 'home') M.list = await call('list');
    render();
  }
  function deactivate(next = '') {
    if (!M.active) return;
    M.active = false;
    document.body.classList.remove('match-active');
    view().hidden = true;
    // «Videos largos directos» muestra su propia vista; las demás secciones usan la general.
    if (!['direct-long', 'semi-long'].includes(next)) document.getElementById('view').hidden = false;
  }

  // ── Pantallas ────────────────────────────────────────────────────────────
  function render() {
    if (!M.active) return;
    view().innerHTML = M.page === 'home' ? homeHtml() : matchHtml();
    if (M.page === 'match' && M.tab === 'live' && window.MatchLive) { window.MatchLive.attach(); window.MatchLive.mount(M.data, render).catch(e => toast(e.message, true)); }
    else window.MatchLive?.stop();
  }

  function homeHtml() {
    const card = m => '<button class="mt-card" data-mt="open" data-id="' + m.id + '"><span class="mt-card-teams">' +
      (m.teams.length === 2 ? m.teams.map((t, i) => (i ? '<b>' + (m.score ? m.score.home + ' - ' + m.score.away : 'vs') + '</b>' : '') + '<span>' + crest(t, 34) + '<em>' + esc(t.name) + '</em></span>').join('') : '<em>' + esc(m.title) + '</em>') +
      '</span><small>' + esc([m.league, m.date].filter(Boolean).join(' · ') || 'Sin datos todavía') + '</small></button>';
    return '<div class="mt-wrap"><header class="mt-head"><div><span class="mt-kicker">LIVES DE ANÁLISIS</span><h1>⚽ Partidos</h1><p>Pega los datos del partido y prepara tu live post-partido.</p></div>' + btn('new', '＋ Nuevo partido', 'primary') + '</header>' +
      (M.list.length ? '<div class="mt-cards">' + M.list.map(card).join('') + '</div>' : '<div class="mt-empty"><p>Todavía no hay partidos.</p>' + btn('new', '＋ Crear el primero', 'primary') + '</div>') + '</div>';
  }

  function crest(team, size = 40) {
    return team?.crest ? '<img class="mt-crest" src="' + esc(team.crest) + '" width="' + size + '" height="' + size + '" alt="">' : '<span class="mt-crest mt-crest-none" style="width:' + size + 'px;height:' + size + 'px;background:' + esc(team?.color || team?.colors?.[0] || '#334') + '"></span>';
  }

  const BLOCKS = [
    ['lineups', '👥 Alineaciones y datos del partido', 'Los dos equipos: color, formación, entrenador, titulares y suplentes. Más liga, fecha y estadio.'],
    ['events', '📋 Lo que pasó en el partido', 'Goles, tarjetas, cambios, VAR y jugadas clave, con su minuto.'],
    ['stats', '📊 Estadísticas', 'Posesión, tiros, xG, córners… (local - visitante).'],
  ];

  function matchHtml() {
    const { project, analysis: a } = M.data;
    const [home, away] = [a.teams.find(t => t.side === 'home'), a.teams.find(t => t.side === 'away')];
    const board = home && away
      ? '<div class="mt-score"><span>' + crest(home, 56) + '<b>' + esc(home.name) + '</b></span><strong>' + a.score.home + ' - ' + a.score.away + '</strong><span>' + crest(away, 56) + '<b>' + esc(away.name) + '</b></span></div>'
      : '<div class="mt-score mt-score-empty">Pega las alineaciones para empezar</div>';
    const info = [a.info.league, a.info.date, a.info.stadium, a.info.referee ? 'Árbitro: ' + a.info.referee : ''].filter(Boolean).join(' · ');
    return '<div class="mt-wrap"><header class="mt-top">' + btn('home', '← Partidos', 'secondary') + '<div class="mt-titles"><span class="mt-kicker">⚽ PARTIDOS</span>' + board + (info ? '<small>' + esc(info) + '</small>' : '') + '</div>' +
      btn('delete', '🗑', 'secondary', 'title="Borrar este partido"') + '</header>' +
      '<nav class="mt-tabs">' + btn('tab', '1 · Partido', M.tab === 'partido' ? 'active' : '', 'data-tab="partido"') + btn('tab', '2 · 🔴 Estudio en vivo', M.tab === 'live' ? 'active' : '', 'data-tab="live"') + '</nav>' +
      (M.tab === 'live' ? window.MatchLive.html(M.data) + '</div>' : '<div class="mt-grid"><div class="mt-inputs">' + BLOCKS.map(([field, title, hint]) => blockHtml(project, a, field, title, hint)).join('') +
      '<p class="mt-help">Cómo se usa: <b>📋 Copiar formato</b> → pégalo en ChatGPT diciendo qué partido es → copia su respuesta → <b>📥 Pegar</b>. Puedes corregir el texto a mano en «✏️ Ver y editar».</p></div>' +
      '<div class="mt-review">' + (home && away ? pitchHtml(a, home, away) + momentsHtml(a) + eventsHtml(a, home, away) + statsHtml(a, home, away) : '<div class="mt-empty"><p>Aquí verás las formaciones, el marcador y los momentos clave.</p></div>') + '</div></div></div>');
  }

  function blockHtml(project, a, field, title, hint) {
    const text = project.texts[field] || '';
    const warnings = a.warnings[field] || [];
    const count = field === 'lineups' ? a.teams.length + ' equipos · ' + a.teams.map(t => t.starters.length).join('+') + ' titulares' : field === 'events' ? a.events.length + ' eventos' : a.stats.length + ' datos';
    const state = !text.trim() ? '<span class="mt-chip">Vacío</span>' : warnings.length ? '<span class="mt-chip warn">⚠ ' + warnings.length + ' aviso' + (warnings.length > 1 ? 's' : '') + '</span>' : '<span class="mt-chip ok">✓ ' + esc(count) + '</span>';
    return '<section class="mt-block" data-field="' + field + '"><div class="mt-block-head"><div><h3>' + title + '</h3><small>' + hint + '</small></div>' + state + '</div>' +
      '<div class="mt-actions">' + btn('format', '📋 Copiar formato', 'secondary', 'data-field="' + field + '"') + btn('paste', '📥 Pegar', '', 'data-field="' + field + '"') +
      btn('toggle', M.open[field] ? '▴ Ocultar texto' : '✏️ Ver y editar', 'secondary', 'data-field="' + field + '"') + '</div>' +
      (warnings.length ? '<ul class="mt-warn">' + warnings.slice(0, 12).map(w => '<li>' + esc(w) + '</li>').join('') + '</ul>' : '') +
      (M.open[field] ? '<textarea class="mt-text" data-field="' + field + '" spellcheck="false" placeholder="Pega aquí el texto en el formato…">' + esc(text) + '</textarea>' : '') + '</section>';
  }

  // ── Cancha con las dos formaciones ─────────────────────────────────────────
  const W = 1050, H = 680;
  function contrast(hex) {
    const n = parseInt(String(hex || '#000').slice(1), 16);
    const l = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
    return l > 0.6 ? '#111' : '#fff';
  }
  function playersSvg(a, team, mirror) {
    const field = onField(a, team, M.minute);
    const spots = positions(team.formation, team.starters.length);
    return field.players.map(p => {
      const s = spots[p.slot] || { x: 0.3, y: 0.5 };
      const x = mirror ? W - s.x * W : s.x * W, y = (mirror ? 1 - s.y : s.y) * (H - 80) + 40;
      const fill = team.colors[0], ring = team.colors[1] || contrast(fill);
      return '<g class="mt-pl"><circle cx="' + x + '" cy="' + y + '" r="24" fill="' + fill + '" stroke="' + ring + '" stroke-width="3"/>' +
        '<text x="' + x + '" y="' + (y + 7) + '" text-anchor="middle" class="mt-num" fill="' + contrast(fill) + '">' + p.number + '</text>' +
        '<text x="' + x + '" y="' + (y + 46) + '" text-anchor="middle" class="mt-name">' + esc(p.short) + (p.captain ? ' (C)' : '') + '</text></g>';
    }).join('');
  }
  function pitchHtml(a, home, away) {
    const lines = '<rect x="2" y="2" width="' + (W - 4) + '" height="' + (H - 4) + '" class="mt-line"/><line x1="' + W / 2 + '" y1="2" x2="' + W / 2 + '" y2="' + (H - 2) + '" class="mt-line"/>' +
      '<circle cx="' + W / 2 + '" cy="' + H / 2 + '" r="91" class="mt-line"/><rect x="2" y="' + (H / 2 - 201) + '" width="165" height="402" class="mt-line"/><rect x="' + (W - 167) + '" y="' + (H / 2 - 201) + '" width="165" height="402" class="mt-line"/>' +
      '<rect x="2" y="' + (H / 2 - 92) + '" width="55" height="184" class="mt-line"/><rect x="' + (W - 57) + '" y="' + (H / 2 - 92) + '" width="55" height="184" class="mt-line"/>';
    const goneList = [home, away].flatMap(t => onField(a, t, M.minute).gone.map(g => esc(g.short) + ' (' + (g.reason === 'roja' ? '🟥 ' : '🔁 ') + g.minute + ')'));
    const lastMinute = Math.max(90, ...a.events.map(e => Math.ceil(e.value)));
    return '<section class="mt-panel"><div class="mt-panel-head"><h3>Formaciones</h3><span class="mt-teams-mini">' +
      [home, away].map(t => '<span>' + crest(t, 22) + esc(t.name) + ' · ' + esc(t.formation) + '<button class="mt-mini" data-mt="crest-paste" data-team="' + esc(t.name) + '" title="Pegar escudo">📋</button><button class="mt-mini" data-mt="crest-pick" data-team="' + esc(t.name) + '" title="Elegir escudo">📁</button></span>').join('') + '</span></div>' +
      '<svg class="mt-pitch" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Cancha con las dos formaciones"><rect width="' + W + '" height="' + H + '" class="mt-grass"/>' + lines + playersSvg(a, home, false) + playersSvg(a, away, true) + '</svg>' +
      '<label class="mt-minute">Minuto <input type="range" id="mt-minute" min="1" max="' + lastMinute + '" value="' + M.minute + '"><output>' + M.minute + "'</output></label>" +
      '<p class="mt-gone">' + (goneList.length ? 'Ya no están: ' + goneList.join(' · ') : 'Titulares (mueve el minuto para ver cambios y expulsiones)') + '</p></section>';
  }

  function momentsHtml(a) {
    return '<section class="mt-panel"><h3>Momentos clave del live</h3><p class="mt-note">Tu guía durante el live (solo la ves tú): Previa, un bloque por cada gol o expulsión y Conclusión.</p><ol class="mt-moments">' +
      a.moments.map(b => '<li class="mt-moment ' + b.kind + '"><strong>' + esc(b.title) + '</strong>' + (b.events.length ? '<ul>' + b.events.map(e => '<li>' + e.icon + ' ' + esc(e.minute + ' ' + e.text) + '</li>').join('') + '</ul>' : '') + '</li>').join('') + '</ol></section>';
  }

  function eventsHtml(a, home, away) {
    if (!a.events.length) return '';
    const name = side => side === 'home' ? home.name : side === 'away' ? away.name : '';
    return '<section class="mt-panel"><h3>Eventos</h3><ul class="mt-events">' + a.events.map(e => '<li class="' + (e.team || '') + '"><b>' + esc(e.minute) + '</b><span>' + e.icon + '</span><span><strong>' + esc(e.type === 'CLAVE' ? 'Jugada clave' : e.type.charAt(0) + e.type.slice(1).toLowerCase()) + '</strong> · ' + esc(name(e.team)) + '<br><small>' + esc(e.text) + '</small></span></li>').join('') + '</ul>' +
      (a.final ? '<p class="mt-note">Resultado indicado: ' + esc(a.final.homeName + ' ' + a.final.home + '-' + a.final.away + ' ' + a.final.awayName) + '</p>' : '') + '</section>';
  }

  function statsHtml(a, home, away) {
    if (!a.stats.length) return '';
    return '<section class="mt-panel"><h3>Estadísticas</h3><div class="mt-stats">' + a.stats.map(s => {
      const total = s.home + s.away || 1, pct = 100 * s.home / total;
      const fmt = v => (Number.isInteger(v) ? v : v.toFixed(2).replace('.', ',')) + (s.percent ? '%' : '');
      return '<div class="mt-stat"><b>' + fmt(s.home) + '</b><span>' + esc(s.label) + '</span><b>' + fmt(s.away) + '</b><div class="mt-bar"><i style="width:' + pct + '%;background:' + esc(home.colors[0]) + '"></i><i style="width:' + (100 - pct) + '%;background:' + esc(away.colors[0]) + '"></i></div></div>';
    }).join('') + '</div></section>';
  }

  // Mismo cálculo que backend/match-data.cjs (onField y positions), para mover el minuto sin pedir nada al backend.
  function onField(a, team, at) {
    const field = new Map(team.starters.map((p, i) => [p.number, { ...p, slot: i }]));
    const gone = [];
    for (const e of a.events) {
      if (e.value > at || e.team !== team.side) continue;
      if (e.type === 'CAMBIO' && e.out && e.in && field.has(e.out.number)) { const slot = field.get(e.out.number).slot; field.delete(e.out.number); field.set(e.in.number, { ...e.in, slot }); gone.push({ ...e.out, reason: 'cambio', minute: e.minute }); }
      if ((e.type === 'ROJA' || e.type === 'SEGUNDA AMARILLA') && e.player?.number && field.has(e.player.number)) { field.delete(e.player.number); gone.push({ ...e.player, reason: 'roja', minute: e.minute }); }
    }
    return { players: [...field.values()].sort((x, y) => x.slot - y.slot), gone };
  }
  function positions(formation, count = 11) {
    const lines = String(formation || '4-4-2').split('-').map(Number).filter(n => n > 0);
    const spots = [{ x: 0.06, y: 0.5 }];
    lines.forEach((n, li) => { const x = 0.18 + (li / Math.max(1, lines.length - 1)) * 0.24; for (let k = 0; k < n; k++) spots.push({ x, y: n === 1 ? 0.5 : 0.12 + (k / (n - 1)) * 0.76 }); });
    while (spots.length < count) spots.push({ x: 0.3, y: 0.5 });
    return spots;
  }

  // ── Acciones ─────────────────────────────────────────────────────────────
  async function open(id) { M.data = await call('get', { id }); M.id = id; M.page = 'match'; M.minute = 1; M.open = {}; render(); }
  async function onClick(t) {
    const a = t.dataset.mt;
    if (a === 'new') { M.data = await call('create'); M.id = M.data.project.id; M.page = 'match'; M.minute = 1; M.open = {}; return render(); }
    if (a === 'open') return open(t.dataset.id);
    if (a === 'home') {
      if (window.MatchLive?.busy()) return toast('Detén la grabación antes de salir del estudio', true);
      M.page = 'home'; M.tab = 'partido'; M.list = await call('list'); return render(); }
    if (a === 'delete') {
      if (!confirm('¿Borrar este partido? No se puede deshacer.')) return;
      M.list = await call('delete', { id: M.id }); M.page = 'home'; return render();
    }
    if (a === 'format') { await call('format', { field: t.dataset.field }); return toast('Formato copiado: pégalo en ChatGPT y dile qué partido es'); }
    if (a === 'paste') {
      M.data = await call('paste', { id: M.id, field: t.dataset.field });
      const w = M.data.analysis.warnings[t.dataset.field] || [];
      toast(w.length ? 'Cargado con ' + w.length + ' aviso' + (w.length > 1 ? 's' : '') + ': revísalos' : '✓ Cargado', w.length > 0);
      return render();
    }
    if (a === 'tab') {
      if (M.tab === 'live' && t.dataset.tab !== 'live' && window.MatchLive?.busy()) return toast('Detén la grabación antes de salir del estudio', true);
      M.tab = t.dataset.tab; return render();
    }
    if (a === 'toggle') { M.open[t.dataset.field] = !M.open[t.dataset.field]; return render(); }
    if (a === 'crest-paste' || a === 'crest-pick') {
      const r = await call(a === 'crest-paste' ? 'crest.paste' : 'crest.pick', { id: M.id, team: t.dataset.team });
      if (r) { M.data = r; toast('Escudo guardado: sirve para todos los partidos de ' + t.dataset.team); render(); }
    }
  }

  document.addEventListener('click', event => {
    const nav = event.target.closest('#sidebar [data-action]');
    if (nav) {
      if (nav.dataset.action === 'partidos') { event.preventDefault(); event.stopPropagation(); activate().catch(e => toast(e.message, true)); }
      else if (M.active && window.MatchLive?.busy()) { event.preventDefault(); event.stopImmediatePropagation(); toast('Detén la grabación antes de salir del estudio', true); }
      else { window.MatchLive?.stop(); deactivate(nav.dataset.action); }
      return;
    }
    if (!M.active) return;
    const live = event.target.closest('[data-ml]');
    if (live && view().contains(live)) { window.MatchLive.click(live).catch(e => toast(e.message, true)); return; }
    const t = event.target.closest('[data-mt]');
    if (!t || !view().contains(t)) return;
    onClick(t).catch(e => toast(e.message, true));
  }, true);

  document.addEventListener('change', event => {
    if (!M.active || !view().contains(event.target) || !window.MatchLive) return;
    const t = event.target;
    if (t.dataset.mlt || t.dataset.rate || /^(ml|mb|yt)-/.test(t.id)) window.MatchLive.change(t).catch(e => toast(e.message, true));
  });
  document.addEventListener('keydown', event => {
    if (!M.active || M.tab !== 'live' || !window.MatchLive) return;
    if (window.MatchLive.key(event)) event.preventDefault();
  });
  let typing = null;
  document.addEventListener('input', event => {
    if (!M.active || !view().contains(event.target)) return;
    const t = event.target;
    if (t.id === 'mt-minute') {
      M.minute = Number(t.value);
      const panel = t.closest('.mt-panel');
      const { analysis: a } = M.data;
      const fresh = document.createElement('div');
      fresh.innerHTML = pitchHtml(a, a.teams.find(x => x.side === 'home'), a.teams.find(x => x.side === 'away'));
      panel.querySelector('svg').replaceWith(fresh.querySelector('svg'));
      panel.querySelector('output').textContent = M.minute + "'";
      panel.querySelector('.mt-gone').replaceWith(fresh.querySelector('.mt-gone'));
      return;
    }
    if (t.classList.contains('mt-text')) {
      clearTimeout(typing);
      const field = t.dataset.field, text = t.value;
      typing = setTimeout(async () => {
        try {
          M.data = await call('save', { id: M.id, field, text });
          const pos = [t.selectionStart, t.selectionEnd];
          render();
          const again = view().querySelector('.mt-text[data-field="' + field + '"]');
          if (again) { again.focus(); again.setSelectionRange(...pos); }
        } catch (e) { toast(e.message, true); }
      }, 700);
    }
  });

  window.MatchStudio = { state: M, activate, deactivate, call, toast, util: { onField, positions } };
})();
