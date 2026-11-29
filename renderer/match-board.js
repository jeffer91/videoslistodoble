/**
 * ⚽ Partidos · pizarra táctica.
 *
 * Una sola pizarra en coordenadas de la cancha completa (u a lo largo 0–1, v a
 * lo ancho 0–1). La edita el usuario en un SVG de su panel y la misma pizarra
 * se dibuja en el lienzo del live: lo que mueve es lo que ve la gente.
 * Herramientas: mover jugadores y balón, pase (flecha), desmarque (flecha
 * punteada), línea defensiva, zona (rectángulo u óvalo), resaltar, balón y
 * borrar. Vistas: cancha completa o media cancha; uno o los dos equipos; minuto
 * (cambios y expulsiones aplicados).
 */
(() => {
  const FW = 1050, FH = 680; // la cancha del SVG en «metros × 10»
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TOOLS = [['mover', '✋ Mover'], ['pase', '➡ Pase'], ['desmarque', '⤳ Desmarque'], ['defensa', '━ Línea defensiva'], ['rect', '▭ Zona'], ['oval', '⬭ Zona óvalo'], ['resaltar', '✨ Resaltar'], ['balon', '⚽ Balón'], ['borrar', '🧽 Borrar']];
  const LINE = { pase: { color: '#ffffff', dash: [], arrow: true }, desmarque: { color: '#ffd76a', dash: [22, 14], arrow: true }, defensa: { color: '#61d4ff', dash: [], arrow: false } };
  const ZONE = { yellow: ['rgba(255,215,106,.25)', '#ffd76a'], red: ['rgba(255,77,61,.25)', '#ff6b5e'] };
  const contrast = hex => { const n = parseInt(String(hex || '#000').slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255 > 0.6 ? '#111' : '#fff'; };

  const blank = minute => ({ view: 'full', teams: 'both', minute: Math.max(1, Math.round(minute || 1)), players: {}, ball: null, lines: [], zones: [], highlight: [] });
  const range = view => view === 'left' ? [0, 0.5] : view === 'right' ? [0.5, 1] : [0, 1];

  /** Jugadores visibles con su posición (la formación o donde los dejó el usuario). */
  function players(a, board) {
    const U = window.MatchStudio.util, out = [];
    for (const t of a.teams) {
      if (board.teams !== 'both' && board.teams !== t.side) continue;
      const spots = U.positions(t.formation, t.starters.length);
      for (const p of U.onField(a, t, board.minute).players) {
        const key = t.side + ':' + p.number, s = spots[p.slot] || { x: 0.3, y: 0.5 };
        const def = t.side === 'home' ? { x: s.x, y: (s.y * 600 + 40) / 680 } : { x: 1 - s.x, y: ((1 - s.y) * 600 + 40) / 680 };
        const at = board.players[key] || def;
        out.push({ key, side: t.side, number: p.number, short: p.short, u: at.x, v: at.y, color: t.colors[0], ring: t.colors[1] || contrast(t.colors[0]), on: board.highlight.includes(key) });
      }
    }
    return out;
  }

  // ── Editor (SVG) ─────────────────────────────────────────────────────────
  function lineSvg(l, i) {
    const s = LINE[l.type], x1 = l.x1 * FW, y1 = l.y1 * FH, x2 = l.x2 * FW, y2 = l.y2 * FH;
    const ang = Math.atan2(y2 - y1, x2 - x1), head = 18;
    const arrow = s.arrow ? '<polygon points="' + [[x2, y2], [x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45)], [x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45)]].map(p => p.join(',')).join(' ') + '" fill="' + s.color + '"/>' : '';
    return '<g data-el="line" data-i="' + i + '"><line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + s.color + '" stroke-width="' + (l.type === 'defensa' ? 7 : 5) + '" stroke-dasharray="' + s.dash.map(d => d / 2).join(' ') + '" stroke-linecap="round"/>' + arrow +
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="transparent" stroke-width="22"/></g>';
  }
  function zoneSvg(z, i) {
    const [fill, stroke] = ZONE[z.color] || ZONE.yellow, x = z.x * FW, y = z.y * FH, w = z.w * FW, h = z.h * FH;
    return '<g data-el="zone" data-i="' + i + '">' + (z.shape === 'oval' ? '<ellipse cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" rx="' + w / 2 + '" ry="' + h / 2 + '"' : '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10"') +
      ' fill="' + fill + '" stroke="' + stroke + '" stroke-width="4" stroke-dasharray="10 6"/></g>';
  }
  function pitchSvg() {
    const l = 'fill="none" stroke="rgba(255,255,255,.8)" stroke-width="3"';
    return '<rect width="' + FW + '" height="' + FH + '" fill="#1f6b3a"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => k % 2 ? '<rect x="' + k * 105 + '" width="105" height="' + FH + '" fill="rgba(255,255,255,.035)"/>' : '').join('') +
      '<rect x="6" y="6" width="' + (FW - 12) + '" height="' + (FH - 12) + '" ' + l + '/><line x1="525" y1="6" x2="525" y2="' + (FH - 6) + '" ' + l + '/><circle cx="525" cy="340" r="91.5" ' + l + '/>' +
      '<rect x="6" y="138.5" width="165" height="403" ' + l + '/><rect x="' + (FW - 171) + '" y="138.5" width="165" height="403" ' + l + '/><rect x="6" y="248.5" width="55" height="183" ' + l + '/><rect x="' + (FW - 61) + '" y="248.5" width="55" height="183" ' + l + '/>' +
      '<circle cx="110" cy="340" r="4" fill="#fff"/><circle cx="940" cy="340" r="4" fill="#fff"/><circle cx="525" cy="340" r="4" fill="#fff"/>';
  }
  function editorHtml(board, a, tool, plays = []) {
    const [u0, u1] = range(board.view);
    const vb = (u0 * FW) + ' 0 ' + ((u1 - u0) * FW) + ' ' + FH;
    const pl = players(a, board).map(p => '<g data-pl="' + p.key + '" class="mb-pl' + (p.on ? ' on' : '') + '">' + (p.on ? '<circle cx="' + p.u * FW + '" cy="' + p.v * FH + '" r="34" fill="none" stroke="#ffd76a" stroke-width="5"/>' : '') +
      '<circle cx="' + p.u * FW + '" cy="' + p.v * FH + '" r="22" fill="' + p.color + '" stroke="' + p.ring + '" stroke-width="4"/><text x="' + p.u * FW + '" y="' + (p.v * FH + 7) + '" text-anchor="middle" class="mb-num" fill="' + contrast(p.color) + '">' + p.number + '</text>' +
      '<text x="' + p.u * FW + '" y="' + (p.v * FH + 42) + '" text-anchor="middle" class="mb-name">' + esc(p.short) + '</text></g>').join('');
    const ball = board.ball ? '<g data-el="ball"><circle cx="' + board.ball.x * FW + '" cy="' + board.ball.y * FH + '" r="12" fill="#fff" stroke="#111" stroke-width="3"/><text x="' + board.ball.x * FW + '" y="' + (board.ball.y * FH + 6) + '" text-anchor="middle" font-size="16">⚽</text></g>' : '';
    const opt = (id, list, cur) => '<select id="' + id + '">' + list.map(([v, t]) => '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>';
    const home = a.teams.find(t => t.side === 'home'), away = a.teams.find(t => t.side === 'away');
    return '<div class="mb"><div class="mb-tools">' + TOOLS.map(([id, t]) => '<button data-ml="board-tool" data-tool="' + id + '" class="' + (tool === id ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
      '<div class="mb-opts"><label>Vista ' + opt('mb-view', [['full', 'Cancha completa'], ['left', 'Media cancha izquierda'], ['right', 'Media cancha derecha']], board.view) + '</label>' +
      '<label>Equipos ' + opt('mb-teams', [['both', 'Los dos'], ['home', home.name], ['away', away.name]], board.teams) + '</label>' +
      '<label>Minuto <input id="mb-minute" type="number" min="1" max="130" value="' + board.minute + '"></label>' +
      '<button data-ml="board-clear" class="ml-mini">🧹 Borrar dibujos</button><button data-ml="board-reset" class="ml-mini">↺ Posiciones de la formación</button></div>' +
      '<svg id="mb-svg" class="mb-svg mb-tool-' + tool + '" viewBox="' + vb + '" style="aspect-ratio:' + ((u1 - u0) * FW) + '/' + FH + ';max-width:calc(62vh * ' + ((u1 - u0) * FW / FH).toFixed(3) + ')">' + pitchSvg() + board.zones.map(zoneSvg).join('') + board.lines.map(lineSvg).join('') + pl + ball + '<g id="mb-temp"></g></svg>' +
      '<div class="mb-plays"><input id="mb-play-name" placeholder="Nombre de la jugada (ej. «Así llegó el 1-0»)" maxlength="60">' + '<button data-ml="play-save" class="ml-mini">💾 Guardar jugada</button>' +
      (plays.length ? plays.map(p => '<span class="mb-play"><button data-ml="play-load" data-id="' + p.id + '" class="ml-mini">▶ ' + esc(p.name) + '</button><button data-ml="play-del" data-id="' + p.id + '" class="ml-mini" title="Borrar">✗</button></span>').join('') : '') + '</div></div>';
  }

  /** Arrastrar, dibujar y tocar en el SVG. `api`: { board, tool, analysis, change() }. */
  function bind(api) {
    let drag = null;
    const svg = () => document.getElementById('mb-svg');
    const at = e => { const s = svg(), pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const p = pt.matrixTransform(s.getScreenCTM().inverse()); return { x: Math.min(1, Math.max(0, p.x / FW)), y: Math.min(1, Math.max(0, p.y / FH)) }; };
    document.addEventListener('pointerdown', e => {
      const s = svg();
      if (!s || !s.contains(e.target)) return;
      const b = api.board(), tool = api.tool(), p = at(e);
      const pl = e.target.closest('[data-pl]'), el = e.target.closest('[data-el]');
      e.preventDefault();
      if (tool === 'borrar') {
        if (el?.dataset.el === 'line') b.lines.splice(Number(el.dataset.i), 1);
        else if (el?.dataset.el === 'zone') b.zones.splice(Number(el.dataset.i), 1);
        else if (el?.dataset.el === 'ball') b.ball = null;
        else if (pl) b.highlight = b.highlight.filter(k => k !== pl.dataset.pl);
        return api.change(true);
      }
      if (tool === 'resaltar' && pl) { const k = pl.dataset.pl; b.highlight = b.highlight.includes(k) ? b.highlight.filter(x => x !== k) : [...b.highlight, k]; return api.change(true); }
      if (tool === 'balon') { b.ball = p; return api.change(true); }
      if (pl) { drag = { kind: 'player', key: pl.dataset.pl }; return; }
      if (el?.dataset.el === 'ball') { drag = { kind: 'ball' }; return; }
      if (LINE[tool]) drag = { kind: 'line', type: tool, from: p, to: p };
      else if (tool === 'rect' || tool === 'oval') drag = { kind: 'zone', shape: tool, from: p, to: p };
    });
    document.addEventListener('pointermove', e => {
      if (!drag || !svg()) return;
      const b = api.board(), p = at(e);
      if (drag.kind === 'player') { b.players[drag.key] = p; api.change(false); return; }
      if (drag.kind === 'ball') { b.ball = p; api.change(false); return; }
      drag.to = p;
      const temp = document.getElementById('mb-temp');
      if (temp) temp.innerHTML = drag.kind === 'line' ? lineSvg({ type: drag.type, x1: drag.from.x, y1: drag.from.y, x2: p.x, y2: p.y }, -1) : zoneSvg(zoneOf(drag), -1);
    });
    document.addEventListener('pointerup', () => {
      if (!drag) return;
      const b = api.board(), d = drag;
      drag = null;
      if (d.kind === 'line' && Math.hypot(d.to.x - d.from.x, (d.to.y - d.from.y) * FH / FW) > 0.015) b.lines.push({ type: d.type, x1: d.from.x, y1: d.from.y, x2: d.to.x, y2: d.to.y });
      if (d.kind === 'zone') { const z = zoneOf(d); if (z.w > 0.01 && z.h > 0.01) b.zones.push(z); }
      api.change(true);
    });
  }
  const zoneOf = d => ({ shape: d.shape, x: Math.min(d.from.x, d.to.x), y: Math.min(d.from.y, d.to.y), w: Math.abs(d.to.x - d.from.x), h: Math.abs(d.to.y - d.from.y), color: 'yellow' });

  // ── Dibujo en el lienzo del live ─────────────────────────────────────────
  /** Rectángulo del lienzo donde cabe la vista (respeta la proporción de la cancha). */
  function fit(board, box) {
    const [u0, u1] = range(board.view), ratio = (u1 - u0) * FW / FH;
    let w = box.w, h = w / ratio;
    if (h > box.h) { h = box.h; w = h * ratio; }
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, u0, u1 };
  }
  function draw(ctx, a, board, box, { text, now = Date.now() } = {}) {
    const r = fit(board, box), P = (u, v) => [r.x + (u - r.u0) / (r.u1 - r.u0) * r.w, r.y + v * r.h], k = r.h / FH;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 16); ctx.clip();
    ctx.fillStyle = '#1f6b3a'; ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 1; i < 10; i += 2) { const [x1] = P(i / 10, 0), [x2] = P((i + 1) / 10, 0); ctx.fillStyle = 'rgba(255,255,255,.035)'; ctx.fillRect(x1, r.y, x2 - x1, r.h); }
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = Math.max(2, 3 * k);
    const rect = (u, v, du, dv) => { const [x, y] = P(u / FW, v / FH), [x2, y2] = P((u + du) / FW, (v + dv) / FH); ctx.strokeRect(x, y, x2 - x, y2 - y); };
    rect(6, 6, FW - 12, FH - 12); rect(6, 138.5, 165, 403); rect(FW - 171, 138.5, 165, 403); rect(6, 248.5, 55, 183); rect(FW - 61, 248.5, 55, 183);
    let [cx, cy] = P(0.5, 0); ctx.beginPath(); ctx.moveTo(cx, r.y); ctx.lineTo(cx, r.y + r.h); ctx.stroke();
    [cx, cy] = P(0.5, 0.5); ctx.beginPath(); ctx.arc(cx, cy, 91.5 * k, 0, Math.PI * 2); ctx.stroke();
    for (const z of board.zones) {
      const [fill, stroke] = ZONE[z.color] || ZONE.yellow, [x, y] = P(z.x, z.y), [x2, y2] = P(z.x + z.w, z.y + z.h);
      ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 4 * k + 1; ctx.setLineDash([10, 6]); ctx.beginPath();
      if (z.shape === 'oval') ctx.ellipse((x + x2) / 2, (y + y2) / 2, (x2 - x) / 2, (y2 - y) / 2, 0, 0, Math.PI * 2); else ctx.roundRect(x, y, x2 - x, y2 - y, 10 * k);
      ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const l of board.lines) {
      const s = LINE[l.type], [x1, y1] = P(l.x1, l.y1), [x2, y2] = P(l.x2, l.y2), ang = Math.atan2(y2 - y1, x2 - x1), head = 26 * k + 8;
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = (l.type === 'defensa' ? 8 : 6) * k + 1; ctx.lineCap = 'round'; ctx.setLineDash(s.dash.map(d => d * k));
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(s.arrow ? x2 - Math.cos(ang) * head * 0.6 : x2, s.arrow ? y2 - Math.sin(ang) * head * 0.6 : y2); ctx.stroke(); ctx.setLineDash([]);
      if (s.arrow) { ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45)); ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill(); }
    }
    const rad = Math.max(16, 26 * k * (r.u1 - r.u0 < 1 ? 1.25 : 1));
    for (const p of players(a, board)) {
      const [x, y] = P(p.u, p.v);
      if (p.on) { ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 6; ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(now / 300)); ctx.beginPath(); ctx.arc(x, y, rad * 1.55, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = Math.max(3, rad / 6); ctx.strokeStyle = p.ring; ctx.stroke();
      text(ctx, String(p.number), x, y + 1, { size: rad, color: contrast(p.color), align: 'center', shadow: false });
      text(ctx, p.short, x, y + rad * 1.75, { size: Math.max(18, rad * 0.85), align: 'center' });
    }
    if (board.ball) { const [x, y] = P(board.ball.x, board.ball.y); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rad * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#111'; ctx.stroke(); text(ctx, '⚽', x, y + 1, { size: rad * 0.9, align: 'center', shadow: false }); }
    ctx.restore();
    return r;
  }

  window.MatchBoard = { TOOLS, blank, players, editorHtml, bind, draw, fit };
})();
