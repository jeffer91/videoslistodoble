/**
 * ⚽ Partidos · 2 · Estudio en vivo (sin transmitir todavía).
 *
 * Compone el live en un lienzo 1920 × 1080 a 30 fps: escenas (Empezamos en…,
 * Previa, Solo yo, Descanso, Final), cámara y micrófono USB, y encima marcador,
 * tarjetas de evento, logo, @canal, «Suscríbete», patrocinador y el overlay PNG.
 * «Vista previa» prepara la escena siguiente y «⏎ Al aire» la pasa al programa,
 * que es lo que se graba (y en la fase 4 se enviará a YouTube).
 * Teclas: 1–5 escena en vista previa · Enter al aire · M silenciar · K ⭐ marcar · S suscríbete.
 */
(() => {
  const SCENES = [['inicio', 'Empezamos en…'], ['previa', 'Previa'], ['yo', 'Solo yo'], ['tactica', 'Pizarra'], ['jugador', 'Yo + jugador'], ['estadisticas', 'Estadísticas'], ['notas', 'Notas'], ['descanso', 'Descanso'], ['final', 'Final']];
  const L = {
    on: false, data: null, brand: null, img: {}, images: {}, preview: 'inicio', program: 'inicio', block: 0,
    toggles: { score: true, logo: true, handle: true, overlay: true, sponsor: false },
    card: null, subscribe: 0, countdownEnd: 0, camera: null, mic: null, devices: { video: [], audio: [] }, muted: false,
    analyser: null, level: 0, timer: null, frame: 0, rec: null, markers: [], recordings: [], since: 0, canvas: {},
    board: null, tool: 'mover', panel: 'pizarra', featured: null, photos: {}, hasPhoto: {}, labels: { defaults: [], custom: [] }, rateSide: 'home',
  };
  /** Los lienzos son siempre los mismos (la grabación sigue aunque la pantalla se redibuje). */
  function attach() {
    for (const [id, w, h] of [['ml-program', 1920, 1080], ['ml-preview', 960, 540]]) {
      L.canvas[id] ||= Object.assign(document.createElement('canvas'), { id, width: w, height: h });
      const slot = document.getElementById(id + '-slot');
      if (slot && L.canvas[id].parentElement !== slot) slot.replaceChildren(L.canvas[id]);
    }
  }
  const W = 1920, H = 1080;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const btn = (action, text, cls = '', attrs = '') => '<button data-ml="' + action + '" class="' + cls + '" ' + attrs + '>' + text + '</button>';
  const call = async (action, data) => { const r = await window.studio.call('match-live:call', { action, data }); if (!r.ok) throw Error(r.error || 'Error'); return r.data; };
  const toast = (m, bad) => window.MatchStudio?.toast(m, bad);
  const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const team = side => L.data.analysis.teams.find(t => t.side === side);
  const abbr = t => (t?.name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^(fc|cf|real|club|ca|cd|sl|ac|as|ss|sd)\s+/i, '').slice(0, 3).toUpperCase();

  // ── HTML del estudio ─────────────────────────────────────────────────────
  function html(data) {
    L.data = data;
    const a = data.analysis;
    if (a.teams.length !== 2) return '<div class="mt-empty"><p>Primero pega las alineaciones en «1 · Partido».</p></div>';
    const opt = (list, chosen) => list.map(d => '<option value="' + esc(d.deviceId) + '"' + (chosen && (chosen.id === d.deviceId || chosen.label === d.label) ? ' selected' : '') + '>' + esc(d.label || 'Dispositivo') + '</option>').join('');
    const b = L.brand || {};
    const toggle = (k, t) => '<label class="ml-toggle"><input type="checkbox" data-mlt="' + k + '"' + (L.toggles[k] ? ' checked' : '') + '>' + t + '</label>';
    const brandImg = (k, t) => '<div class="ml-brand-img"><span>' + t + (b[k] ? ' ✓' : '') + '</span>' + btn('brand-paste', '📋', 'ml-mini', 'data-kind="' + k + '" title="Pegar imagen"') + btn('brand-pick', '📁', 'ml-mini', 'data-kind="' + k + '" title="Elegir archivo"') + (b[k] ? btn('brand-remove', '✗', 'ml-mini', 'data-kind="' + k + '" title="Quitar"') : '') + '</div>';
    return '<div class="ml">' +
      '<div class="ml-bar"><label>📷 Cámara <select id="ml-cam">' + opt(L.devices.video, b.camera) + '</select></label><label>🎙 Micrófono <select id="ml-mic">' + opt(L.devices.audio, b.mic) + '</select></label>' +
      '<div class="ml-meter" title="Nivel del micrófono"><i id="ml-level"></i></div>' + btn('mute', L.muted ? '🔇 Silenciado (M)' : '🎙 Silenciar (M)', L.muted ? 'ml-muted' : 'secondary', 'id="ml-mute"') +
      '<span class="ml-sp"></span>' + btn('marker', '⭐ Marcar (K)', 'secondary', L.rec ? '' : 'disabled title="Disponible mientras grabas"') +
      (L.rec ? btn('rec-stop', '⏹ Detener grabación', 'ml-rec-on') + '<b class="ml-rec-time" id="ml-rec-time">● REC 0:00</b>' : btn('rec-start', '● Grabar en mi PC', 'ml-rec')) + '</div>' +
      (L.muted ? '<div class="ml-mute-warn">🔇 MICRÓFONO SILENCIADO · pulsa M para volver a hablar</div>' : '') +
      '<div class="ml-screens"><div class="ml-col"><h4>Vista previa</h4><div id="ml-preview-slot" class="ml-canvas"></div>' + btn('take', '⏎ Al aire', 'ml-take') + '</div>' +
      '<div class="ml-col ml-col-big"><h4><span class="ml-dot"></span> Al aire</h4><div id="ml-program-slot" class="ml-canvas"></div></div></div>' +
      '<div class="ml-scenes">' + SCENES.map(([id, t], i) => '<button data-ml="scene" data-scene="' + id + '" class="' + (L.preview === id ? 'pv ' : '') + (L.program === id ? 'pg' : '') + '"><kbd>' + (i + 1) + '</kbd>' + t + '</button>').join('') +
      btn('subscribe', '🔔 Suscríbete (S)', 'secondary') + '</div>' +
      '<div class="ml-toggles">' + toggle('score', 'Marcador') + toggle('logo', 'Logo') + toggle('handle', 'Rótulo @canal') + toggle('overlay', 'Overlay PNG') + toggle('sponsor', 'Patrocinador') + '</div>' +
      toolsHtml(a) +
      '<div class="ml-bottom"><section class="ml-sheet"><h3>📋 Chuleta (solo la ves tú)</h3><ol>' + a.moments.map((m, i) => '<li class="' + (i === L.block ? 'on' : '') + '"><button data-ml="block" data-i="' + i + '" class="ml-block">' + esc(m.title) + '</button>' +
        (m.events.length ? '<ul>' + m.events.map((e, k) => '<li>' + e.icon + ' ' + esc(e.minute + ' ' + e.text) + btn('card', '📣', 'ml-mini', 'data-i="' + i + '" data-k="' + k + '" title="Mostrar en pantalla"') + '</li>').join('') + '</ul>' : '') + '</li>').join('') + '</ol>' +
        '<p class="mt-note">Al elegir un bloque, el marcador en pantalla muestra el resultado de ese momento.</p></section>' +
      '<section class="ml-brand"><h3>🎨 Marca y overlay</h3><label>Rótulo<input id="ml-handle" value="' + esc(b.handle || '') + '" placeholder="@tucanal" maxlength="40"></label>' +
        '<label>Patrocinador (texto)<input id="ml-sponsor-text" value="' + esc(b.sponsorText || '') + '" placeholder="Con el apoyo de…" maxlength="60"></label>' +
        '<label>Cuenta atrás (minutos)<input id="ml-countdown" type="number" min="1" max="30" value="' + (b.countdown || 5) + '"></label>' +
        brandImg('logo', 'Logo') + brandImg('overlay', 'Overlay PNG 1920 × 1080') + brandImg('sponsor', 'Banner patrocinador') + '</section>' +
      '<section class="ml-marks"><h3>⭐ Momentos marcados</h3>' + (L.markers.length ? '<ol>' + L.markers.map(m => '<li>' + clock(m.at) + ' · ' + esc(SCENES.find(s => s[0] === m.scene)?.[1] || m.scene) + '</li>').join('') + '</ol>' : '<p class="mt-note">Mientras grabas, pulsa K para apuntar un momento y luego sacar Shorts.</p>') +
        '<h3>💾 Grabaciones</h3>' + (L.recordings.length ? '<ul>' + L.recordings.map(r => '<li>' + esc(r.file) + ' · ' + clock(r.duration) + ' · ' + r.markers.length + ' ⭐</li>').join('') + '</ul>' : '<p class="mt-note">Aún no hay grabaciones.</p>') + btn('rec-open', '📂 Abrir carpeta', 'secondary') + '</section></div></div>';
  }

  // ── Herramientas: pizarra, yo + jugador, notas ─────────────────────────────
  const keyOf = (side, number) => side + ':' + number;
  function allPlayers(a) { return a.teams.flatMap(t => [...t.starters.map(p => ({ ...p, side: t.side, team: t, sub: false })), ...t.bench.map(p => ({ ...p, side: t.side, team: t, sub: true }))]); }
  /** Los que jugaron (titulares y los que entraron). */
  function played(a, t) { const ins = new Set(a.events.filter(e => e.type === 'CAMBIO' && e.team === t.side && e.in).map(e => e.in.number)); return [...t.starters, ...t.bench.filter(p => ins.has(p.number))]; }
  function toolsHtml(a) {
    L.board ||= window.MatchBoard.blank(1);
    L.featured ||= { key: '', label: L.labels.defaults[0] || '' };
    const tab = (id, t) => btn('panel', t, L.panel === id ? 'on' : '', 'data-panel="' + id + '"');
    let body = '';
    if (L.panel === 'pizarra') body = window.MatchBoard.editorHtml(L.board, a, L.tool, L.data.project.plays || []) + '<p class="mt-note">Lo que mueves aquí se ve al momento en la escena «Pizarra» (tecla 4).</p>';
    if (L.panel === 'jugador') {
      const f = L.featured || {};
      const labels = [...L.labels.defaults, ...L.labels.custom];
      const groups = a.teams.map(t => '<optgroup label="' + esc(t.name) + '">' + [...t.starters, ...t.bench].map(p => '<option value="' + keyOf(t.side, p.number) + '"' + (f.key === keyOf(t.side, p.number) ? ' selected' : '') + '>' + p.number + ' · ' + esc(p.name) + (L.hasPhoto[keyOf(t.side, p.number)] ? ' 📷' : '') + '</option>').join('') + '</optgroup>').join('');
      body = '<div class="ml-feat"><label>Jugador<select id="ml-feat-player"><option value="">Elige…</option>' + groups + '</select></label>' +
        '<label>Etiqueta<select id="ml-feat-label">' + labels.map(l => '<option' + (f.label === l ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>' +
        '<label>Etiqueta nueva<span class="ml-row"><input id="ml-new-label" maxlength="40" placeholder="Ej. 🧱 El muro">' + btn('label-add', '＋', 'ml-mini', 'title="Guardar etiqueta"') + '</span></label>' +
        (f.key ? '<div class="ml-row">Foto: ' + (L.photos[f.key] ? '✓ guardada' : 'sin foto') + btn('photo-paste', '📋 Pegar', 'ml-mini') + btn('photo-pick', '📁 Elegir', 'ml-mini') + '</div>' : '') +
        '<p class="mt-note">La foto queda en tu biblioteca de jugadores y aparece sola la próxima vez. Escena «Yo + jugador»: tecla 5.</p></div>';
    }
    if (L.panel === 'notas') {
      const t = a.teams.find(x => x.side === L.rateSide);
      const r = L.data.project.ratings || {};
      body = '<div class="ml-row">' + a.teams.map(x => btn('rate-side', esc(x.name), L.rateSide === x.side ? 'on' : '', 'data-side="' + x.side + '"')).join('') + '</div><div class="ml-rates">' +
        played(a, t).map(p => '<label><b>' + p.number + '</b> ' + esc(p.short) + '<input type="number" min="1" max="10" step="0.5" data-rate="' + keyOf(t.side, p.number) + '" value="' + (r[keyOf(t.side, p.number)] ?? '') + '"></label>').join('') + '</div>' +
        '<p class="mt-note">Pon la nota mientras hablas; la escena «Notas» (tecla 7) se actualiza al momento. Estadísticas: tecla 6.</p>';
    }
    return '<section class="ml-tools"><div class="ml-row">' + tab('pizarra', '🧭 Pizarra táctica') + tab('jugador', '🌟 Yo + jugador') + tab('notas', '📝 Notas') + '</div>' + body + '</section>';
  }
  function redrawBoard() {
    const old = document.getElementById('mb-svg');
    if (!old) return;
    const box = document.createElement('div');
    box.innerHTML = window.MatchBoard.editorHtml(L.board, L.data.analysis, L.tool, L.data.project.plays || []);
    old.replaceWith(box.querySelector('#mb-svg'));
  }
  let boardBound = false;
  function bindBoard() {
    if (boardBound || !window.MatchBoard) return;
    boardBound = true;
    window.MatchBoard.bind({ board: () => L.board, tool: () => L.tool, change: () => redrawBoard() });
  }
  async function saveLive(patch) {
    const r = await window.MatchStudio.call('live.save', { id: L.data.project.id, ...patch });
    window.MatchStudio.state.data = r; L.data = r;
    return r;
  }
  async function loadPhoto(key) {
    if (!key || L.photos[key] !== undefined) return;
    const [side, number] = key.split(':'), t = team(side), p = [...t.starters, ...t.bench].find(x => x.number === Number(number));
    const url = p ? await call('player.photo', { team: t.name, name: p.name }) : null;
    L.photos[key] = url ? Object.assign(new Image(), { src: url }) : null;
  }

  // ── Dispositivos ─────────────────────────────────────────────────────────
  async function devices() {
    const list = await navigator.mediaDevices.enumerateDevices();
    L.devices.video = list.filter(d => d.kind === 'videoinput');
    L.devices.audio = list.filter(d => d.kind === 'audioinput');
  }
  const pickDevice = (list, saved) => saved ? (list.find(d => d.deviceId === saved.id) || list.find(d => d.label === saved.label)) : null;
  async function startCamera(deviceId) {
    L.camera?.srcObject?.getTracks().forEach(t => t.stop());
    const stream = await navigator.mediaDevices.getUserMedia({ video: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.srcObject = stream;
    await video.play().catch(() => {});
    L.camera = video;
  }
  async function startMic(deviceId) {
    L.mic?.getTracks().forEach(t => t.stop());
    L.mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: false, noiseSuppression: true, autoGainControl: false }, video: false });
    L.mic.getAudioTracks().forEach(t => { t.enabled = !L.muted; });
    L.audio ||= new AudioContext();
    L.analyser = L.audio.createAnalyser();
    L.analyser.fftSize = 1024;
    L.audio.createMediaStreamSource(L.mic).connect(L.analyser);
  }

  async function mount(data, rerender) {
    L.data = data; L.rerender = rerender;
    attach();
    if (!L.on) {
      L.on = true;
      call('live.active', { on: true }).catch(() => {});
      L.brand = await call('brand');
      L.recordings = await call('rec.list', { id: data.project.id }).catch(() => []);
      L.labels = await call('labels').catch(() => L.labels);
      L.hasPhoto = await call('player.photos', { id: data.project.id }).catch(() => ({}));
      L.board ||= window.MatchBoard.blank(1);
      L.featured ||= { key: '', label: L.labels.defaults[0] };
      bindBoard();
      await images();
      try {
        await navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(s => s.getTracks().forEach(t => t.stop()));
        await devices();
        await startCamera(pickDevice(L.devices.video, L.brand.camera)?.deviceId);
        await startMic(pickDevice(L.devices.audio, L.brand.mic)?.deviceId);
      } catch (error) { toast('No se pudo abrir la cámara o el micrófono: ' + error.message, true); }
      L.countdownEnd = Date.now() + (L.brand.countdown || 5) * 60000;
      clearInterval(L.timer);
      L.timer = setInterval(tick, 1000 / 30);
      rerender();
      return;
    }
  }

  async function images() {
    L.images = await call('images', { id: L.data.project.id });
    L.img = {};
    for (const [k, url] of Object.entries({ home: L.images.crests.home, away: L.images.crests.away, logo: L.images.logo, overlay: L.images.overlay, sponsor: L.images.sponsor })) {
      if (!url) continue;
      const im = new Image(); im.src = url; L.img[k] = im;
    }
  }

  function stop() {
    if (!L.on) return;
    L.on = false;
    call('live.active', { on: false }).catch(() => {});
    clearInterval(L.timer);
    L.camera?.srcObject?.getTracks().forEach(t => t.stop());
    L.mic?.getTracks().forEach(t => t.stop());
    L.camera = null; L.mic = null; L.analyser = null;
  }

  // ── Dibujo ───────────────────────────────────────────────────────────────
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function text(ctx, s, x, y, { size = 40, weight = 800, color = '#fff', align = 'left', font = 'Segoe UI, Arial, sans-serif', shadow = true, max } = {}) {
    ctx.font = weight + ' ' + size + 'px ' + font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (shadow) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = size / 6; ctx.shadowOffsetY = size / 18; }
    ctx.fillText(s, x, y, max); ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  }
  function imageIn(ctx, im, x, y, w, h) {
    if (!im?.complete || !im.naturalWidth) return false;
    const k = Math.min(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * k, ih = im.naturalHeight * k;
    ctx.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); return true;
  }
  function crestOr(ctx, side, x, y, size) {
    if (imageIn(ctx, L.img[side], x, y, size, size)) return;
    const t = team(side);
    ctx.fillStyle = t?.colors[0] || '#345'; ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = size / 18; ctx.strokeStyle = t?.colors[1] || '#fff'; ctx.stroke();
    text(ctx, abbr(t), x + size / 2, y + size / 2, { size: size / 3.2, color: contrast(t?.colors[0]), align: 'center', shadow: false });
  }
  function contrast(hex) { const n = parseInt(String(hex || '#000').slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255 > 0.6 ? '#111' : '#fff'; }
  function background(ctx) {
    const h = team('home')?.colors[0] || '#0b3', a = team('away')?.colors[0] || '#03b';
    ctx.fillStyle = '#07110c'; ctx.fillRect(0, 0, W, H);
    let g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1300); g.addColorStop(0, h + '88'); g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    g = ctx.createRadialGradient(W, H, 0, W, H, 1300); g.addColorStop(0, a + '77'); g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 3; ctx.strokeRect(60, 60, W - 120, H - 120);
    ctx.beginPath(); ctx.moveTo(W / 2, 60); ctx.lineTo(W / 2, H - 60); ctx.stroke(); ctx.beginPath(); ctx.arc(W / 2, H / 2, 160, 0, Math.PI * 2); ctx.stroke();
  }
  function camera(ctx, x, y, w, h, r = 0) {
    ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
    const v = L.camera;
    if (v && v.readyState >= 2 && v.videoWidth) {
      const k = Math.max(w / v.videoWidth, h / v.videoHeight), vw = v.videoWidth * k, vh = v.videoHeight * k;
      ctx.drawImage(v, x + (w - vw) / 2, y + (h - vh) / 2, vw, vh);
    } else { ctx.fillStyle = '#1b2420'; ctx.fillRect(x, y, w, h); text(ctx, '📷 Sin cámara', x + w / 2, y + h / 2, { size: Math.max(22, h / 12), align: 'center', color: '#9fb5a7' }); }
    ctx.restore();
    if (r) { ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,255,255,.85)'; rr(ctx, x, y, w, h, r); ctx.stroke(); }
  }
  function pitch(ctx, x, y, w, h) {
    ctx.fillStyle = '#1f6b3a'; rr(ctx, x, y, w, h, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 4;
    const sx = w / 1050, sy = h / 680, line = (a, b, c, d) => ctx.strokeRect(x + a * sx, y + b * sy, c * sx, d * sy);
    line(10, 10, 1030, 660); ctx.beginPath(); ctx.moveTo(x + w / 2, y + 10 * sy); ctx.lineTo(x + w / 2, y + h - 10 * sy); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 91 * sx, 0, Math.PI * 2); ctx.stroke();
    line(10, 139, 165, 402); line(875, 139, 165, 402); line(10, 248, 55, 184); line(985, 248, 55, 184);
    const U = window.MatchStudio.util, minute = Math.max(1, L.data.analysis.moments[L.block]?.to || 1);
    for (const t of L.data.analysis.teams) {
      const mirror = t.side === 'away', spots = U.positions(t.formation, t.starters.length);
      for (const p of U.onField(L.data.analysis, t, minute > 150 ? 1 : minute).players) {
        const s = spots[p.slot] || { x: 0.3, y: 0.5 };
        const px = x + (mirror ? 1 - s.x : s.x) * w, py = y + ((mirror ? 1 - s.y : s.y) * (680 - 80) + 40) * sy;
        ctx.fillStyle = t.colors[0]; ctx.beginPath(); ctx.arc(px, py, 26, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = t.colors[1] || contrast(t.colors[0]); ctx.stroke();
        text(ctx, String(p.number), px, py + 1, { size: 26, color: contrast(t.colors[0]), align: 'center', shadow: false });
        text(ctx, p.short, px, py + 46, { size: 22, align: 'center' });
      }
    }
  }
  /** Marcador del momento elegido en la chuleta (Previa y Conclusión: el final). */
  function scoreNow() {
    const m = L.data.analysis.moments[L.block];
    return m && m.kind === 'momento' ? m.score : L.data.analysis.score;
  }
  function scene(ctx, id, now) {
    const a = L.data.analysis, home = team('home'), away = team('away'), title = home.name + '  vs  ' + away.name;
    if (id === 'yo') { camera(ctx, 0, 0, W, H); return; }
    background(ctx);
    if (id === 'inicio') {
      const left = Math.max(0, (L.countdownEnd - now) / 1000);
      crestOr(ctx, 'home', 260, 300, 300); crestOr(ctx, 'away', W - 560, 300, 300);
      text(ctx, 'EMPEZAMOS EN', W / 2, 330, { size: 64, color: '#ffd76a', align: 'center' });
      text(ctx, left > 0 ? clock(left) : '¡YA!', W / 2, 500, { size: 230, align: 'center', weight: 900 });
      text(ctx, 'ANÁLISIS · ' + title.toUpperCase(), W / 2, 700, { size: 46, align: 'center', max: 1500 });
      if (a.info.league) text(ctx, a.info.league, W / 2, 770, { size: 34, align: 'center', color: '#c9d6cf' });
    } else if (id === 'previa') {
      text(ctx, 'ALINEACIONES', 640, 82, { size: 54 });
      text(ctx, [a.info.league, a.info.stadium].filter(Boolean).join(' · '), 640, 132, { size: 26, color: '#c9d6cf', max: 1000 });
      pitch(ctx, 60, 180, 1290, 860);
      let y = 230;
      for (const t of [home, away]) {
        crestOr(ctx, t.side, 1390, y, 90);
        text(ctx, t.name, 1495, y + 30, { size: 36, max: 380 });
        text(ctx, t.formation + (t.coach ? ' · ' + t.coach : ''), 1495, y + 72, { size: 24, color: '#c9d6cf', max: 380 });
        y += 150;
      }
      camera(ctx, 1390, 560, 470, 470, 28);
    } else if (id === 'tactica') {
      text(ctx, 'PIZARRA TÁCTICA', 640, 82, { size: 54 });
      text(ctx, "Minuto " + L.board.minute + "'", 640, 132, { size: 28, color: '#c9d6cf' });
      window.MatchBoard.draw(ctx, a, L.board, { x: 50, y: 170, w: 1390, h: 880 }, { text, now });
      camera(ctx, 1480, 640, 400, 400, 28);
    } else if (id === 'jugador') {
      const f = L.featured, key = f?.key, [side, number] = (key || ':').split(':');
      const t = team(side), p = t ? [...t.starters, ...t.bench].find(x => x.number === Number(number)) : null;
      camera(ctx, 70, 160, 780, 860, 30);
      ctx.fillStyle = 'rgba(6,14,10,.9)'; rr(ctx, 900, 160, 950, 860, 30); ctx.fill();
      if (!p) { text(ctx, 'Elige un jugador en «🌟 Yo + jugador»', 1375, 590, { size: 40, align: 'center', color: '#9fb5a7' }); return; }
      ctx.fillStyle = t.colors[0]; rr(ctx, 900, 160, 950, 18, 9); ctx.fill();
      const im = L.photos[key];
      ctx.save(); rr(ctx, 940, 220, 520, 760, 22); ctx.clip();
      if (im?.complete && im.naturalWidth) { const k = Math.max(520 / im.naturalWidth, 760 / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; ctx.drawImage(im, 940 + (520 - w) / 2, 220, w, h); }
      else { ctx.fillStyle = t.colors[0]; ctx.fillRect(940, 220, 520, 760); text(ctx, String(p.number), 1200, 600, { size: 260, align: 'center', color: contrast(t.colors[0]), weight: 900 }); }
      ctx.restore();
      ctx.fillStyle = '#ffd76a'; rr(ctx, 860, 110, Math.min(1000, 60 + (f.label || '').length * 30), 96, 48); ctx.fill();
      text(ctx, (f.label || '').toUpperCase(), 895, 158, { size: 46, color: '#111', shadow: false, max: 940 });
      text(ctx, String(p.number), 1500 + 160, 330, { size: 170, align: 'center', weight: 900, color: t.colors[0] === '#ffffff' ? '#fff' : t.colors[0] });
      text(ctx, p.short.toUpperCase(), 1660, 500, { size: 64, align: 'center', max: 360 });
      if (p.name !== p.short) text(ctx, p.name, 1660, 560, { size: 30, align: 'center', color: '#c9d6cf', max: 360 });
      crestOr(ctx, side, 1610, 620, 100);
      text(ctx, t.name, 1660, 760, { size: 32, align: 'center', max: 360 });
      const rating = L.data.project.ratings?.[key];
      if (rating) { ctx.fillStyle = rating >= 8 ? '#1f9d55' : rating >= 6 ? '#c99a17' : '#b3261e'; rr(ctx, 1560, 820, 200, 120, 24); ctx.fill(); text(ctx, String(rating).replace('.', ','), 1660, 882, { size: 80, align: 'center', weight: 900 }); }
    } else if (id === 'estadisticas') {
      text(ctx, 'ESTADÍSTICAS', W / 2, 90, { size: 60, align: 'center' });
      crestOr(ctx, 'home', 230, 150, 100); crestOr(ctx, 'away', W - 330, 150, 100);
      const rows = a.stats.slice(0, 10), top = 290, step = Math.min(78, 740 / Math.max(1, rows.length));
      if (!rows.length) text(ctx, 'Pega las estadísticas en «1 · Partido»', W / 2, 500, { size: 40, align: 'center', color: '#9fb5a7' });
      rows.forEach((r, i) => {
        const y = top + i * step, total = r.home + r.away || 1, wl = 560 * r.home / total, fmt = v => (Number.isInteger(v) ? v : v.toFixed(2).replace('.', ',')) + (r.percent ? '%' : '');
        text(ctx, r.label.toUpperCase(), W / 2, y + 18, { size: 30, align: 'center', color: '#c9d6cf' });
        text(ctx, fmt(r.home), 330, y + 18, { size: 44, align: 'right', weight: 900 }); text(ctx, fmt(r.away), W - 330, y + 18, { size: 44, weight: 900 });
        ctx.fillStyle = 'rgba(255,255,255,.12)'; rr(ctx, 380, y + 42, 1160, 16, 8); ctx.fill();
        ctx.fillStyle = home.colors[0]; rr(ctx, 960 - wl, y + 42, wl, 16, 8); ctx.fill();
        ctx.fillStyle = away.colors[0]; rr(ctx, 960, y + 42, 560 - wl, 16, 8); ctx.fill();
      });
    } else if (id === 'notas') {
      const t = team(L.rateSide), list = played(a, t), r = L.data.project.ratings || {};
      crestOr(ctx, t.side, 640, 40, 100); text(ctx, 'NOTAS · ' + t.name.toUpperCase(), 760, 92, { size: 56, max: 1000 });
      const cols = 4, cw = 420, ch = Math.min(150, 840 / Math.ceil(list.length / cols));
      list.forEach((p, i) => {
        const x = 90 + (i % cols) * (cw + 20), y = 180 + Math.floor(i / cols) * (ch + 14), v = r[keyOf(t.side, p.number)];
        ctx.fillStyle = 'rgba(6,14,10,.88)'; rr(ctx, x, y, cw, ch, 18); ctx.fill();
        ctx.fillStyle = t.colors[0]; ctx.beginPath(); ctx.arc(x + 54, y + ch / 2, 36, 0, Math.PI * 2); ctx.fill();
        text(ctx, String(p.number), x + 54, y + ch / 2 + 1, { size: 34, align: 'center', color: contrast(t.colors[0]), shadow: false });
        text(ctx, p.short, x + 104, y + ch / 2, { size: 34, max: 200 });
        if (v) { ctx.fillStyle = v >= 8 ? '#1f9d55' : v >= 6 ? '#c99a17' : '#b3261e'; rr(ctx, x + cw - 116, y + ch / 2 - 34, 96, 68, 16); ctx.fill(); text(ctx, String(v).replace('.', ','), x + cw - 68, y + ch / 2 + 1, { size: 42, align: 'center', weight: 900, shadow: false }); }
        else text(ctx, '–', x + cw - 68, y + ch / 2, { size: 42, align: 'center', color: '#6f8a7a' });
      });
    } else if (id === 'descanso' || id === 'final') {
      const s = a.score;
      text(ctx, id === 'descanso' ? 'VOLVEMOS EN UN MOMENTO' : 'GRACIAS POR ACOMPAÑARME', W / 2, 220, { size: 70, color: '#ffd76a', align: 'center' });
      crestOr(ctx, 'home', 380, 360, 260); crestOr(ctx, 'away', W - 640, 360, 260);
      text(ctx, s.home + ' - ' + s.away, W / 2, 490, { size: 200, align: 'center', weight: 900 });
      text(ctx, home.name, 510, 680, { size: 40, align: 'center', max: 520 }); text(ctx, away.name, W - 510, 680, { size: 40, align: 'center', max: 520 });
      if (id === 'final') text(ctx, '¡Suscríbete y activa la 🔔 para el próximo análisis!', W / 2, 860, { size: 46, align: 'center' });
    }
  }
  function overlays(ctx, id, now) {
    if (id === 'estadisticas' || id === 'notas') camera(ctx, W - 330, H - 330, 290, 290, 24);
    const home = team('home'), away = team('away');
    if (L.toggles.score && id !== 'inicio' && id !== 'final') {
      const s = scoreNow();
      ctx.fillStyle = 'rgba(6,14,10,.86)'; rr(ctx, 40, 36, 570, 92, 18); ctx.fill();
      ctx.fillStyle = home.colors[0]; ctx.fillRect(58, 118, 170, 6); ctx.fillStyle = away.colors[0]; ctx.fillRect(422, 118, 170, 6);
      crestOr(ctx, 'home', 54, 46, 70); text(ctx, abbr(home), 178, 82, { size: 40, align: 'center' });
      text(ctx, s.home + ' - ' + s.away, 325, 82, { size: 52, align: 'center', weight: 900 });
      text(ctx, abbr(away), 472, 82, { size: 40, align: 'center' }); crestOr(ctx, 'away', 526, 46, 70);
    }
    if (L.toggles.logo) imageIn(ctx, L.img.logo, W - 200, 30, 160, 160);
    if (L.toggles.handle && L.brand?.handle && (id === 'yo' || id === 'previa')) {
      ctx.font = '800 38px Segoe UI, Arial'; const w = ctx.measureText(L.brand.handle).width + 70;
      ctx.fillStyle = 'rgba(6,14,10,.86)'; rr(ctx, 40, H - 110, w, 70, 35); ctx.fill(); ctx.fillStyle = '#ffd76a'; rr(ctx, 40, H - 110, 12, 70, 6); ctx.fill();
      text(ctx, L.brand.handle, 75, H - 75, { size: 38, shadow: false });
    }
    if (L.card && now < L.card.until) {
      const e = L.card.event, t = team(e.team) || home, k = Math.min(1, (now - L.card.at) / 350), x = 40 - (1 - k) * 900;
      ctx.fillStyle = 'rgba(6,14,10,.92)'; rr(ctx, x, H - 280, 820, 130, 22); ctx.fill();
      ctx.fillStyle = t.colors[0]; rr(ctx, x, H - 280, 16, 130, 8); ctx.fill();
      text(ctx, e.icon + ' ' + e.minute, x + 40, H - 240, { size: 44 });
      text(ctx, (e.type === 'CLAVE' ? 'JUGADA CLAVE' : e.type) + ' · ' + t.name, x + 260, H - 240, { size: 32, color: '#ffd76a', max: 540 });
      text(ctx, e.text, x + 40, H - 180, { size: 36, max: 760 });
    }
    if (L.toggles.sponsor && (L.img.sponsor || L.brand?.sponsorText)) {
      const bw = 470, bh = L.img.sponsor ? 170 : 80, bx = W - bw - 40, by = H - bh - 40;
      ctx.fillStyle = 'rgba(255,255,255,.92)'; rr(ctx, bx, by, bw, bh, 16); ctx.fill();
      if (L.img.sponsor) imageIn(ctx, L.img.sponsor, bx + 15, by + 10, bw - 30, L.brand?.sponsorText ? bh - 60 : bh - 20);
      if (L.brand?.sponsorText) text(ctx, L.brand.sponsorText, bx + bw / 2, by + bh - 30, { size: 28, color: '#111', align: 'center', shadow: false, max: bw - 30 });
    }
    if (now < L.subscribe) {
      const k = Math.min(1, (L.subscribe - now) / 400, (now - (L.subscribe - 6000)) / 400), y = H - 220 + (1 - Math.max(0, k)) * 200;
      ctx.fillStyle = '#e5281f'; rr(ctx, W / 2 - 300, y, 600, 110, 55); ctx.fill();
      text(ctx, '🔔 SUSCRÍBETE', W / 2, y + 56, { size: 56, align: 'center', weight: 900 });
    }
    if (L.toggles.overlay) imageIn(ctx, L.img.overlay, 0, 0, W, H);
  }
  function draw(canvas, id, scale) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d'), now = Date.now();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    scene(ctx, id, now); overlays(ctx, id, now);
  }
  function tick() {
    if (!L.on || !L.data) return;
    L.frame++;
    draw(L.canvas['ml-program'], L.program, 1);
    if (L.frame % 2 === 0) draw(L.canvas['ml-preview'], L.preview, 0.5);
    if (L.analyser) {
      const buf = new Float32Array(L.analyser.fftSize); L.analyser.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((n, v) => n + v * v, 0) / buf.length), db = 20 * Math.log10(rms + 1e-9);
      L.level = L.muted ? 0 : Math.max(0, Math.min(1, (db + 60) / 60));
      const el = document.getElementById('ml-level');
      if (el) { el.style.width = (L.level * 100) + '%'; el.className = L.level > 0.92 ? 'hot' : L.level > 0.25 ? 'ok' : ''; }
    }
    if (L.rec && L.frame % 15 === 0) { const t = document.getElementById('ml-rec-time'); if (t) t.textContent = '● REC ' + clock((Date.now() - L.rec.started) / 1000); }
  }

  // ── Grabación local ──────────────────────────────────────────────────────
  async function recStart() {
    attach();
    const stream = L.canvas['ml-program'].captureStream(30);
    if (L.mic) L.mic.getAudioTracks().forEach(t => stream.addTrack(t));
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
    const { rec } = await call('rec.begin', { id: L.data.project.id });
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
    L.rec = { name: rec, recorder, started: Date.now(), sequence: 0, queue: Promise.resolve(), failed: null };
    L.markers = [];
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      const state = L.rec || recorder._state;
      state.queue = state.queue.then(async () => {
        const bytes = new Uint8Array(await event.data.arrayBuffer());
        let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        await call('rec.append', { id: L.data.project.id, rec: state.name, sequence: state.sequence++, data: btoa(bin) });
      }).catch(error => { state.failed = error; toast('Error al guardar la grabación: ' + error.message, true); });
    };
    recorder._state = L.rec;
    recorder.start(1000);
    L.rerender();
    toast('● Grabando el live en tu PC');
  }
  async function recStop() {
    const state = L.rec;
    if (!state) return;
    await new Promise(resolve => { state.recorder.onstop = resolve; state.recorder.stop(); });
    await state.queue;
    L.rec = null;
    const meta = await call('rec.end', { id: L.data.project.id, rec: state.name, duration: (Date.now() - state.started) / 1000, markers: L.markers });
    L.recordings = await call('rec.list', { id: L.data.project.id });
    L.rerender();
    toast('💾 Guardado: ' + meta.file + ' · ' + clock(meta.duration) + ' · ' + meta.markers.length + ' momentos ⭐');
  }

  // ── Acciones ─────────────────────────────────────────────────────────────
  function setMuted(v) { L.muted = v; L.mic?.getAudioTracks().forEach(t => { t.enabled = !v; }); L.rerender(); }
  function marker() {
    if (!L.rec) return toast('Empieza a grabar para marcar momentos', true);
    L.markers.push({ at: (Date.now() - L.rec.started) / 1000, scene: L.program });
    toast('⭐ Momento marcado en ' + clock(L.markers.at(-1).at));
    L.rerender();
  }
  function take() {
    if (L.program !== L.preview && L.preview === 'inicio') L.countdownEnd = Date.now() + (L.brand?.countdown || 5) * 60000;
    L.program = L.preview; L.rerender();
  }
  async function click(t) {
    const a = t.dataset.ml;
    if (a === 'scene') { L.preview = t.dataset.scene; return L.rerender(); }
    if (a === 'take') return take();
    if (a === 'mute') return setMuted(!L.muted);
    if (a === 'marker') return marker();
    if (a === 'subscribe') { L.subscribe = Date.now() + 6000; return; }
    if (a === 'block') {
      L.block = Number(t.dataset.i);
      const m = L.data.analysis.moments[L.block];
      if (m?.kind === 'momento' && L.board) L.board.minute = Math.max(1, Math.min(130, Math.floor(m.to > 150 ? m.from + 1 : m.to)));
      return L.rerender();
    }
    if (a === 'card') { const e = L.data.analysis.moments[Number(t.dataset.i)].events[Number(t.dataset.k)]; L.card = { event: e, at: Date.now(), until: Date.now() + 8000 }; return; }
    if (a === 'panel') { L.panel = t.dataset.panel; return L.rerender(); }
    if (a === 'board-tool') { L.tool = t.dataset.tool; return L.rerender(); }
    if (a === 'board-clear') { Object.assign(L.board, { lines: [], zones: [], ball: null, highlight: [] }); return redrawBoard(); }
    if (a === 'board-reset') { L.board.players = {}; return redrawBoard(); }
    if (a === 'play-save') {
      const name = document.getElementById('mb-play-name')?.value.trim() || 'Jugada ' + ((L.data.project.plays || []).length + 1);
      await saveLive({ plays: [...(L.data.project.plays || []), { name, board: L.board }] });
      toast('💾 Jugada guardada: ' + name); return L.rerender();
    }
    if (a === 'play-load') { const pl = (L.data.project.plays || []).find(x => x.id === t.dataset.id); if (pl) { L.board = JSON.parse(JSON.stringify(pl.board)); L.rerender(); } return; }
    if (a === 'play-del') { await saveLive({ plays: (L.data.project.plays || []).filter(x => x.id !== t.dataset.id) }); return L.rerender(); }
    if (a === 'rate-side') { L.rateSide = t.dataset.side; return L.rerender(); }
    if (a === 'label-add') {
      const v = document.getElementById('ml-new-label')?.value.trim();
      if (!v) return;
      L.brand = await call('brand.save', { labels: [...L.labels.custom, v] });
      L.labels.custom = L.brand.labels; L.featured.label = v; return L.rerender();
    }
    if (a === 'photo-paste' || a === 'photo-pick') {
      const [side, number] = L.featured.key.split(':'), tm = team(side), p = [...tm.starters, ...tm.bench].find(x => x.number === Number(number));
      const url = await call(a === 'photo-paste' ? 'player.paste' : 'player.pick', { team: tm.name, name: p.name });
      if (url) { L.photos[L.featured.key] = Object.assign(new Image(), { src: url }); L.hasPhoto[L.featured.key] = true; toast('📷 Foto guardada en tu biblioteca de jugadores'); L.rerender(); }
      return;
    }
    if (a === 'rec-start') return recStart();
    if (a === 'rec-stop') return recStop();
    if (a === 'rec-open') return call('rec.open', { id: L.data.project.id });
    if (a === 'brand-paste' || a === 'brand-pick' || a === 'brand-remove') {
      const r = await call(a === 'brand-paste' ? 'brand.paste' : a === 'brand-pick' ? 'brand.pick' : 'brand.remove', { kind: t.dataset.kind });
      if (r) { L.brand = r; await images(); L.rerender(); }
    }
  }
  async function change(t) {
    if (t.dataset.mlt) { L.toggles[t.dataset.mlt] = t.checked; return; }
    if (t.id === 'ml-cam') { const d = L.devices.video.find(x => x.deviceId === t.value); await startCamera(t.value); L.brand = await call('brand.save', { camera: { id: t.value, label: d?.label } }); return; }
    if (t.id === 'ml-mic') { const d = L.devices.audio.find(x => x.deviceId === t.value); await startMic(t.value); L.brand = await call('brand.save', { mic: { id: t.value, label: d?.label } }); return; }
    if (t.id === 'mb-view' || t.id === 'mb-teams') { L.board[t.id === 'mb-view' ? 'view' : 'teams'] = t.value; return L.rerender(); }
    if (t.id === 'mb-minute') { L.board.minute = Math.max(1, Math.min(130, Number(t.value) || 1)); return L.rerender(); }
    if (t.id === 'ml-feat-player') { L.featured.key = t.value; await loadPhoto(t.value); return L.rerender(); }
    if (t.id === 'ml-feat-label') { L.featured.label = t.value; return; }
    if (t.dataset.rate) {
      const ratings = { ...(L.data.project.ratings || {}), [t.dataset.rate]: t.value === '' ? null : Number(t.value) };
      await saveLive({ ratings });
      return;
    }
    if (t.id === 'ml-handle') L.brand = await call('brand.save', { handle: t.value });
    if (t.id === 'ml-sponsor-text') L.brand = await call('brand.save', { sponsorText: t.value });
    if (t.id === 'ml-countdown') { L.brand = await call('brand.save', { countdown: t.value }); L.countdownEnd = Date.now() + L.brand.countdown * 60000; }
  }
  function key(e) {
    if (!L.on || e.target?.closest?.('input, textarea, select') || e.ctrlKey || e.altKey || e.metaKey) return false;
    const k = e.key.toLowerCase();
    if (/^[1-9]$/.test(k)) { L.preview = SCENES[Number(k) - 1][0]; L.rerender(); return true; }
    if (k === 'enter') { take(); return true; }
    if (k === 'm') { setMuted(!L.muted); return true; }
    if (k === 'k') { marker(); return true; }
    if (k === 's') { L.subscribe = Date.now() + 6000; return true; }
    return false;
  }

  window.MatchLive = { state: L, attach, html, mount, stop, click, change, key, busy: () => Boolean(L.rec), recStop };
})();
