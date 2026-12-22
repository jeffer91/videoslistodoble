/**
 * Videos largos directos · editor de onda de una parte (como en Mis récords).
 *
 * Onda de voz con regla y zoom, selección A–B con asas (o arrastrando sobre la
 * onda), ▶ escuchar la selección, ✂ cortar audio y video, restaurar un corte,
 * deshacer/rehacer y video en vivo que se salta lo cortado. Los cortes son los
 * mismos de siempre (`section.cuts`, no destructivos).
 *
 * Debajo de la onda, en el mismo eje de tiempo: pista «Pantalla» (qué se ve:
 * solo yo, los dos, yo pequeño, solo imagen, yo + fondo) y pista «Imágenes».
 * Los bloques se tocan para editarlos, se estiran por los bordes y se mueven
 * arrastrándolos. Las fotos de la bandeja se arrastran a la pista (o se tocan
 * con un bloque elegido). Deshacer y rehacer cubren cortes y pantalla.
 *
 * Composición en vivo: el video se coloca como en el render (`Layout.boxes`,
 * 1920 × 1080) sobre el fondo real, con la foto del momento y su movimiento,
 * el zoom a la cara y las reacciones. Los efectos animados (lápiz, pintura…)
 * se aproximan aquí; el resultado exacto está en «🎬 Resultado final».
 */
(() => {
  const W = { zoom: 1, sel: {}, picked: {}, undo: {}, redo: {}, peaks: {}, loading: {}, error: {}, drag: null, playSel: false, blk: {}, comp: true, bg: {}, seg: null };
  let api = null, S = null, onChange = () => {};
  const D = () => window.DirectLong;
  const L = window.DirectLayout;
  const esc = v => D().esc(v);
  const btn = (...a) => D().btn(...a);
  const part = () => S?.project?.sections.find(s => s.id === W.partId);
  const live = () => document.getElementById('rv-live');
  const memeVideo=()=>document.getElementById('rv-live-meme');
  const clips=new Map();
  function setCatalog(list){if(W.catalog===list)return;W.catalog=list;clips.clear();for(const c of list||[])clips.set(c.id,c);W.timelineCache=null;}
  function liveMontage(p){
    if(!p?.take||S?.rvStep!=='extras'||p.intro||S.project.sections.some(s=>s.intro&&(s.part?.group||s.id)===(p.part?.group||p.id)))return null;
    const key=[S.project.id,p.id,p.take.id,S.project.updatedAt,S.project.memeMontage,p.cuts,p.transcript];
    const old=W.timelineCache;if(old&&key.every((x,i)=>x===old.key[i]))return old.value;
    const ranges=L.kept(p.cuts,p.take.duration),words=p.transcript?.takeId===p.take.id?p.transcript.words||[]:[];
    const valid=S.project.memeMontage?.validDraftIds;
    const drafts=(S.project.memeMontage?.drafts||[]).filter(d=>d.sectionId===p.id&&d.takeId===p.take.id&&words.length&&clips.has(d.clipId)&&!clips.get(d.clipId).disabled&&(!Array.isArray(valid)||valid.includes(d.id))&&!words.some(w=>w.start<d.start&&w.end>d.start)).map(d=>({...d,length:Math.min(4,d.length,clips.get(d.clipId).duration)}));
    const value=drafts.length?window.DirectLiveMontage.build(ranges,drafts):null;
    W.timelineCache={key,value};return value;
  }
  function hideMeme(keepSource=false){
    W.insert=null;W.seg=null;
    const m=memeVideo();if(m){m.pause();m.hidden=true;if(!keepSource&&m.hasAttribute('src')){m.removeAttribute('src');m.load();}}
    document.getElementById('rv-stage')?.classList.remove('rv-insert-active','rv-insert-split');
  }
  function clockOut(p,v){
    const m=liveMontage(p),i=W.insert;
    return m?(i?i.piece.start+Math.min(i.piece.end-i.piece.start,i.ready?(memeVideo()?.currentTime||0):i.offset):m.toOutput(v.currentTime)):null;
  }
  function renderInsert(p,v,piece,offset=0,playing=false){
    const clip=clips.get(piece.draft.clipId),m=memeVideo();if(!clip||!m)return false;
    const url='records://direct/clip/'+clip.id+'.'+clip.file.split('.').pop();
    if(W.insert&&W.insert.piece.draft.id!==piece.draft.id)hideMeme();
    const session={piece,playing,owner:v,offset,ready:false};W.insert=session;
    v.pause();if(Math.abs(v.currentTime-piece.source)>.005)v.currentTime=piece.source;W.sfxPlaying?.pause();
    const stage=document.getElementById('rv-stage');stage.classList.add('rv-insert-active');stage.classList.toggle('rv-insert-split',piece.draft.layout==='split');
    const pres=document.getElementById('rv-st-pres');if(piece.draft.layout==='split'){Object.assign(pres.style,{left:'0',top:'0',width:'50%',height:'100%',borderRadius:'0',display:'block'});v.style.transform='';}
    document.querySelectorAll('#rv-st-img video,#rv-st-fun video').forEach(x=>x.pause());
    m.hidden=false;m.muted=piece.draft.memeAudio===false;
    if(m.getAttribute('src')!==url)m.src=url;
    const seek=()=>{if(W.insert!==session)return;m.currentTime=Math.min(offset,Math.max(0,(m.duration||piece.end-piece.start)-.01));session.ready=true;if(session.playing)m.play().catch(()=>{if(W.insert===session){session.playing=false;tick();api.toast('No se pudo reproducir el meme',true);}});};
    if(m.readyState>=1)seek();else m.addEventListener('loadedmetadata',seek,{once:true});
    document.getElementById('rv-st-badge').textContent=clip.name||'Video meme';
    tick();schedule();return true;
  }
  function finishInsert(resume){
    const i=W.insert,v=live();if(!i||!v)return;
    const source=i.piece.source;hideMeme(true);W.lastSource=source;W.passed.add(i.piece.draft.id);if(Math.abs(v.currentTime-source)>.005)v.currentTime=source;tick();
    if(resume)v.play().catch(()=>{});
  }
  function seekOutput(t,play=false){
    const p=part(),v=live();if(!p||!v)return;
    const m=liveMontage(p),piece=m?.at(t);v.pause();hideMeme(true);W.passed=new Set();W.lastSource=piece?.sourceTime??t;
    if(piece){for(const x of m.memes)if(x.end<=piece.time+1e-6)W.passed.add(x.draft.id);if(piece.kind==='meme'){renderInsert(p,v,piece,piece.offset,play);return;}v.currentTime=piece.sourceTime;}
    else v.currentTime=tl(p).T(t/Math.max(.05,tl(p).out));
    tick();if(play)v.play().catch(()=>{});
  }
  function seekMeme(id){const p=part(),piece=p&&liveMontage(p)?.memes.find(x=>x.draft.id===id);if(!piece)return false;seekOutput(piece.start,false);return true;}
  function togglePlay(play){
    const v=live();if(!v)return;
    W.playSel=false;W.stopAt=null;
    if(W.insert){const i=W.insert;i.playing=play;if(play&&i.ready)memeVideo()?.play().catch(()=>{if(W.insert===i)i.playing=false;tick();});else if(!play)memeVideo()?.pause();tick();if(play)schedule();return;}
    if(play){if(v.ended){v.currentTime=0;W.passed=new Set();}W.lastSource=v.currentTime;v.play().catch(()=>{});}else v.pause();tick();
  }
  function schedule(){if(!W.raf)W.raf=requestAnimationFrame(()=>{W.raf=0;loop();});}
  const fmt = t => { const n = Math.max(0, t); return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0'); };
  const dec = t => fmt(t) + ',' + Math.floor((Math.max(0, t) % 1) * 10);
  const LAYS = [['A', 'Solo yo'], ['B', 'Los dos'], ['C', 'Yo pequeño'], ['D', 'Solo imagen'], ['E', 'Yo + fondo']];
  const LAY_NAME = { ...Object.fromEntries(LAYS), ...Object.fromEntries(Object.values(L.FAMILIES).flat().map(k => [k, L.NAMES[k]])) };
  const INTENSITY = [['suave', 'Suave'], ['normal', 'Normal'], ['fuerte', 'Fuerte']];
  const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');
  /** Proporción de lo que se ve de la foto o clip de un bloque (su recorte manual). */
  const ratioOf = (seg, image) => image ? L.cropRatio(image.width, image.height, seg.crop || image.crop) : null;
  const familyFor = (seg, image) => image ? L.familyOf(ratioOf(seg, image)) : null;
  const isClip = image => image?.kind === 'video' && image.clip;
  const EFFECT_GROUPS = [
    // Suaves: la foto se ve siempre entera (los antiguos acercar/alejar/paneo la agrandaban y cortaban lo importante).
    ['Suaves (foto entera)', [['aparecer', '🌅 Aparecer'], ['deslizar', '➡️ Deslizar'], ['brillo', '💡 Brillo']]],
    ['Dibujo', [['lapiz', '✏️ Lápiz dibujando'], ['pintura', '🖍️ Lápices de colores']]],
    ['Llamativos', [['pegatina', '✂️ Pegatina recortada'], ['foco', '🔦 Foco de estadio'], ['marcador', '⭕ Marcador de análisis'], ['periodico', '📰 Recorte de periódico'],
      ['polaroid', '📸 Polaroid que se revela'], ['cromo', '🃏 Cromo de álbum'], ['var', '📺 Repetición VAR'], ['sale', '🧍 Sale del marco (3D)'],
      ['duotono', '🎨 Duotono del club'], ['pelicula', '🎞️ Película antigua'], ['tinta', '🖋️ Tinta que se expande'], ['mosaico', '🧩 Mosaico que se arma'],
      ['destacado', 'Jugador destacado'], ['impacto', '💥 Impacto']]],
    ['Divertidos', [['cabezon', '🎈 Cabezón'], ['habla', '🗣️ Cabeza que habla'], ['anime', '✨ Anime (emoción)'], ['misterio', '❓ Silueta misteriosa']]],
    ['Estilos', [['comic', '💬 Cómic'], ['popart', '🟨 Pop art'], ['acuarela', '🎨 Acuarela'], ['boceto', '✏️ Boceto']]],
    ['Animados', [['confeti', '🎉 Confeti'], ['fuego', '🔥 Fuego'], ['rayos', '⚡ Rayos']]]];
  // Alternativas cuando no hay la foto exacta (lo que devuelve «🔄 Otra»).
  const KIND_LABELS = { datos: '📊 Dato', versus: '⚔️ Versus', fecha: '📅 Fecha y lugar', mapa: '🗺️ Mapa', pizarra: '📋 Pizarra táctica', cita: '💬 Cita', marcador: '📺 Marcador',
    trayectoria: '🛤️ Trayectoria', comparativa: '📈 Comparativa', vitrina: '🏆 Vitrina', carta: '🃏 Carta del jugador', camiseta: '👕 Camiseta', misterio: '❓ Silueta misteriosa',
    'foto:cabezon': '🎈 Cabezón', 'foto:anime': '✨ Anime', 'foto:habla': '🗣️ Cabeza que habla' };
  const EMOTIONS = [['sorpresa', '😮 Sorpresa'], ['feliz', '😄 Feliz'], ['triste', '😢 Triste'], ['enojado', '😠 Enojado'], ['duda', '🤔 Duda'], ['amor', '😍 Amor']];
  const EFFECTS = EFFECT_GROUPS.flatMap(([, list]) => list);
  const SOFT = ['aparecer', 'deslizar', 'brillo'], DRAWN = ['lapiz', 'pintura'];
  const FANCY = EFFECTS.map(([k]) => k).filter(k => !SOFT.includes(k));
  /**
   * Efecto al soltar una foto: va variando solo. No repite los dos anteriores de la parte,
   * mete uno llamativo más o menos cada tres fotos y nunca pone dos dibujos seguidos.
   */
  function nextEffect(p, at) {
    const before = (p.layouts || []).filter(l => l.imageId && L.usesImage(l.layout) && l.start < at - 0.01).sort((a, b) => a.start - b.start).map(l => l.effect);
    const recent = before.slice(-2), last = before.at(-1);
    const fancyGap = before.length - before.map(e => FANCY.includes(e)).lastIndexOf(true) - 1;
    const wantFancy = before.length ? fancyGap >= 2 : Math.random() < 0.34;
    let pool = (wantFancy ? FANCY : SOFT).filter(e => !recent.includes(e) && !(DRAWN.includes(last) && DRAWN.includes(e)));
    if (!pool.length) pool = SOFT.filter(e => e !== last);
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const MIN = 0.5; // un tramo nunca dura menos de 15 fotogramas
  const withImage = l => DirectLayout.usesImage(l.layout) && l.imageId;
  const imageOf = id => S.project.images.find(i => i.id === id);
  const segments=p=>{const old=W.segmentCache;if(old&&old.id===p.id&&old.layouts===p.layouts&&old.duration===p.take.duration)return old.value;const value=L.fill(p.layouts||[],p.take.duration);W.segmentCache={id:p.id,layouts:p.layouts,duration:p.take.duration,value};return value;};
  const clean = list => list.filter(l => !l.filler).map(({ filler, startFrame, frames, ...rest }) => rest);
  const pickedBlock = p => { const at = W.blk[p.id]; return at === undefined ? null : segments(p).find(x => Math.abs(x.start - at) < 0.02) || null; };
  /** Bloque que se edita: el que tocaste o, si no tocaste ninguno, la primera foto de la parte (así las composiciones siempre están a la vista). */
  function selectedBlock(p) {
    const picked = pickedBlock(p);
    if (picked) return picked;
    const first = segments(p).find(x => !x.filler && withImage(x) && imageOf(x.imageId));
    if (first) W.blk[p.id] = first.start;
    return first || null;
  }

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

  /**
   * Eje de tiempo de la onda. En «Limpiar» es la toma entera; en «Imágenes» y «Extras»
   * los cortes ya no se ven: la onda y las pistas muestran solo lo que queda en el video.
   */
  function tl(p) {
    const d = p.take.duration;
    if ((S?.rvStep || 'limpiar') === 'limpiar') return { d, out: d, collapsed: false, X: t => t / d, T: f => f * d };
    const montage=liveMontage(p);
    const key=[p.id,p.take.id,d,p.cuts,S?.rvStep,montage],old=W.axisCache;if(old&&key.every((x,i)=>x===old.key[i]))return old.value;
    const ranges = L.kept(p.cuts, d);
    if(montage){const out=Math.max(.05,montage.duration),value={d,out,ranges,collapsed:true,montage,X:t=>montage.toOutput(t)/out,T:f=>montage.at(Math.max(0,Math.min(1,f))*out)?.sourceTime??d};W.axisCache={key,value};return value;}
    const out = Math.max(0.05, ranges.reduce((n, r) => n + r.end - r.start, 0));
    const value={ d, out, ranges, collapsed: true, X: t => L.mapTime(ranges, t) / out,
      T: f => { let o = Math.max(0, Math.min(1, f)) * out; for (const r of ranges) { const len = r.end - r.start; if (o <= len) return r.start + o; o -= len; } return d; } };W.axisCache={key,value};return value;
  }
  /** Picos de la onda solo de los tramos conservados (en orden, sin huecos). */
  function keptPeaks(peaks, v) {
    if (!peaks?.length || !v.collapsed) return peaks;
    const n = peaks.length, out = [];
    if(v.montage){const rate=n/v.d;for(const p of v.montage.pieces){const count=Math.max(1,Math.round((p.end-p.start)*rate));for(let i=0;i<count;i++)out.push(p.kind==='meme'?0:peaks[Math.min(n-1,Math.floor(p.source*rate+i))]||0);}return out;}
    for (const r of v.ranges) out.push(...peaks.slice(Math.floor(r.start / v.d * n), Math.max(Math.floor(r.start / v.d * n) + 1, Math.ceil(r.end / v.d * n))));
    return out;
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

  /** Video en vivo de la parte `p` con su barra de reproducción. */
  function html(p, state) {
    S = state;
    if (!p?.take) return '<p class="dl-note">Esta parte aún no está grabada.</p>';
    W.partId = p.id;hideMeme();W.passed=new Set();W.lastSource=0;W.timelineCache=null;
    const src = D().fileUrl(p.take.master || p.take.original);
    W.seg = null;
    return '<div class="rv-stage' + (W.comp ? ' comp' : '') + '" id="rv-stage"><div class="rv-st-bg" id="rv-st-bg"></div><div class="rv-st-blur" id="rv-st-blur"></div><div class="rv-st-img" id="rv-st-img"><div class="rv-st-crop"><img alt="" draggable="false"><video muted playsinline loop preload="auto" style="display:none"></video></div><video class="rv-st-anim" muted playsinline preload="auto" style="display:none"></video></div>' +
      '<div class="rv-st-pres" id="rv-st-pres"><video id="rv-live" preload="auto" playsinline src="' + src + '"></video></div><div class="rv-st-fun" id="rv-st-fun"></div><video id="rv-live-meme" class="rv-live-meme" preload="auto" playsinline hidden></video><div class="rv-st-badge" id="rv-st-badge"></div></div>' +
      '<div class="rv-st-bar">' + btn('wv-play-v', '▶ Reproducir', '', 'id="rv-st-play" title="Reproducir (barra espaciadora)"') + btn('wv-pause', '⏸ Pausa', 'secondary', 'id="rv-st-pause" disabled title="Pausar (barra espaciadora)"') +
        btn('wv-stop', '⏹ Detener', 'secondary', 'id="rv-st-stop" title="Detener y volver al inicio de la parte"') + '<span id="rv-st-time">0:00</span>' +
      '<span class="rv-st-modes">' + btn('wv-comp', '🎬 Composición', W.comp ? '' : 'secondary', 'data-on="1"') + btn('wv-comp', '🎥 Solo cámara', W.comp ? 'secondary' : '', 'data-on="0"') + '</span></div>';
  }
  /** Onda y pista de imágenes (va debajo, a todo el ancho). */
  function bottom(p, state) {
    S = state;
    if (!p?.take) return '';
    W.partId = p.id;
    return '<div id="rv-wave" class="rv-step-' + esc(state?.rvStep || 'limpiar') + '">' + waveHtml(p) + '</div>';
  }

  function waveHtml(p) {
    const d = p.take.duration, v = tl(p);
    const peaks = W.peaks[p.take.id];
    if (!peaks && !W.error[p.take.id]) setTimeout(() => load(p));
    const zoom = WaveZoom.clampZoom(W.zoom);
    const width = WaveZoom.widthFor(v.out, 600, zoom);
    const sel = selection(p);
    const cuts = (p.cuts || []).filter(c => c.end > c.start && !c.deleted);
    const overlays = v.collapsed ? '' : cuts.map(c => '<div class="wave-edit-range ' + (c.enabled === false ? (c.suggested ? 'rv-cut-sug' : 'rv-cut-off') : 'rv-cut-on') + (W.picked[p.id] === c.id ? ' rv-cut-picked' : '') + '" data-cut="' + esc(c.id) + '" title="' + esc((c.reason || 'Corte') + (c.enabled === false ? (c.suggested ? ' · sugerencia: tócala para cortarla' : ' · restaurado') : '')) + '" style="left:' + (100 * c.start / d) + '%;width:' + (100 * (c.end - c.start) / d) + '%"></div>').join('');
    const removed = d - L.keptDuration(p.cuts, d);
    const picked = cuts.find(c => c.id === W.picked[p.id]);
    const u = W.undo[p.id] || [], r = W.redo[p.id] || [];
    return '<div class="wave-editor"><div class="row between wave-controls"><strong>🎙 Onda de voz' + (p.part ? ' · ' + esc(p.part.label) : '') + '</strong><div class="row mini wave-zoom-tools">' +
      btn('wv-undo', '↶ Deshacer', 'secondary', u.length ? '' : 'disabled') + btn('wv-redo', '↷ Rehacer', 'secondary', r.length ? '' : 'disabled') +
      btn('wv-zoom', '−', 'secondary', 'data-step="-1" title="Alejar"') + '<output>' + zoom + '×</output>' + btn('wv-zoom', '+', 'secondary', 'data-step="1" title="Acercar"') + btn('wv-zoom', 'Ajustar', 'secondary', 'data-step="0"') + '</div></div>' +
      (W.error[p.take.id] ? '<p class="wave-error">' + esc(W.error[p.take.id]) + '</p>' : !peaks ? '<p class="muted mini" role="status">Calculando la onda de voz…</p>' : '') +
      blockBar(p) +
      '<div class="wave-scroll" id="rv-wave-scroll"><div class="wave-content" id="rv-wave-content" style="width:' + width + 'px;min-width:100%">' +
        '<div class="wave-ruler">' + ticks(v.out, width) + '</div><div class="wave-bars"><svg viewBox="0 0 ' + width + ' 66" preserveAspectRatio="none">' + bars(keptPeaks(peaks, v), v.out, width) + '</svg></div>' +
        tracksHtml(p) + overlays + '<div id="rv-wave-playhead" class="wave-playhead" style="left:0%"></div>' +
        '<div id="rv-wave-sel" class="wave-current-selection" style="left:' + (100 * sel.start / d) + '%;width:' + (100 * (sel.end - sel.start) / d) + '%"></div>' +
        '<button type="button" class="wave-handle" data-wave-handle="a" style="left:' + (100 * sel.start / d) + '%" title="Arrastra el inicio">A</button>' +
        '<button type="button" class="wave-handle" data-wave-handle="b" style="left:' + (100 * sel.end / d) + '%" title="Arrastra el final">B</button>' +
      '</div></div>' +
      '<div class="row between wave-legend"><span>Rojo: se corta (audio y video) · Gris: corte restaurado · Arrastra sobre la onda para seleccionar</span><span>Se quitan ' + fmt(removed) + ' · quedan ' + fmt(d - removed) + '</span></div>' +
      '<div class="rv-wave-row"><label>A <input id="rv-wave-a" type="number" step=".01" min="0" max="' + d + '" value="' + sel.start.toFixed(2) + '"></label>' + btn('wv-here', '⤓ A aquí', 'secondary', 'data-which="start" title="Pon A donde está el video"') +
        '<label>B <input id="rv-wave-b" type="number" step=".01" min="0" max="' + d + '" value="' + sel.end.toFixed(2) + '"></label>' + btn('wv-here', '⤓ B aquí', 'secondary', 'data-which="end"') +
        '<small>' + (sel.end - sel.start).toFixed(2).replace('.', ',') + ' s</small></div>' +
      '<div class="row wrap cut-actions">' + btn('wv-play', '▶ Escuchar selección', 'secondary') + btn('wv-cut', '✂ Cortar (audio y video)', '') +
        (picked ? btn('wv-del-cut', '🗑 Eliminar corte', 'secondary', 'data-cut="' + esc(picked.id) + '" title="Quita este corte por completo (si está mal)"') : '') +
        (picked ? btn('wv-try', '▶ Probar', 'secondary', 'data-cut="' + esc(picked.id) + '" title="Escucha 1,5 s antes y después, sin el trozo cortado"') : '') +
        (picked ? (picked.enabled === false ? btn('wv-toggle', picked.suggested ? '✂ Cortar esta sugerencia' : '✂ Volver a cortar', 'secondary', 'data-cut="' + esc(picked.id) + '"') : btn('wv-toggle', '↶ Restaurar este corte', 'secondary', 'data-cut="' + esc(picked.id) + '"')) : '') +
        (picked && (Math.abs(picked.start - sel.start) > 0.01 || Math.abs(picked.end - sel.end) > 0.01) ? btn('wv-adjust', '↔ Ajustar el corte a A–B', '', 'data-cut="' + esc(picked.id) + '" title="Mueve los bordes del corte a la selección (la app aprende el margen)"') : '') +
        (cuts.length ? btn('wv-clear', 'Restaurar todos', 'secondary') : '') + '</div></div>';
  }

  const unconfirmed=i=>i?.source?.visualCheck?.status==='provisional';
  const confirmTag=i=>unconfirmed(i)?'<i class="rv-blk-check" title="'+esc(i.source.visualCheck.reason||'')+'">Por confirmar</i>':i?.source?.recreation?'<i class="rv-blk-check rv-blk-ai" title="'+esc(i.source.visualCheck?.reason||'Ilustración')+'">Ilustración</i>':'';
  // La ✕ está en todas las fotos del paso Imágenes: no hace falta elegir antes la foto.
  const canReject=(p,i)=>S.rvStep==='imagenes'&&!p.approved&&!p.steps?.imagenes&&i?.source?.slotOrigin==='verified-search';

  function pendingBlocks(p){
    if(!document.getElementById('rv-wave')?.classList.contains('rv-step-imagenes'))return '';
    const v=tl(p),plan=W.imagePlans?.find(x=>x.sectionId===p.id);
    if(!plan)return '';
    return plan.slots.filter(s=>s.kind==='image'&&s.status!=='placed').map(s=>{const left=v.X(s.sourceStart),right=v.X(s.sourceEnd);if(right-left<.001)return '';const title=s.name+' · '+(s.query||s.text||'Imagen pendiente');return '<button type="button" data-dl="wv-plan-slot" data-start="'+s.sourceStart+'" data-order="'+s.order+'" data-query="'+esc(s.query||s.text||'')+'" class="rv-blk rv-plan-pending" style="left:'+(left*100)+'%;width:'+((right-left)*100)+'%;border:1px dashed #d4aa48;background:rgba(212,170,72,.12);color:inherit;z-index:0" title="'+esc(title)+'"><small>＋ Foto</small></button>';}).join('');
  }
  /** Donde pusiste «Solo cámara» se puede volver a pedir una foto con un toque. */
  const cameraByChoice=l=>l.layout==='A'&&l.source==='manual'&&/^Solo cámara (elegido|sugerid)/.test(l.reason||'');
  function cameraBlocks(p){
    if(!document.getElementById('rv-wave')?.classList.contains('rv-step-imagenes')||p.steps?.imagenes)return '';
    const v=tl(p);
    return (p.layouts||[]).filter(cameraByChoice).map(l=>{const left=v.X(l.start),right=v.X(l.end);return right-left<.001?'':'<button type="button" data-dl="wv-cam-free" data-start="'+l.start+'" class="rv-blk rv-cam-choice" style="left:'+(left*100)+'%;width:'+((right-left)*100)+'%" title="Solo cámara. Toca para volver a poner una foto aquí"><small>🎥 Solo tú · ＋ Foto</small></button>';}).join('');
  }
  function legacyTracksHtml(p) {
    const v = tl(p), at = selectedBlock(p)?.start;
    const blocks = segments(p).map((x, i) => {
      if (x.filler || x.layout === 'A') return '';
      const left = v.X(x.start), wid = v.X(x.end) - left;
      if (wid <= 0.0005) return ''; // quedó entera dentro de un corte
      const image = withImage(x) ? imageOf(x.imageId) : null;
      const on = at !== undefined && Math.abs(x.start - at) < 0.02;
      const lay = '<i class="rv-blk-lay" title="' + (x.source === 'manual' ? 'Composición elegida por ti' : 'Composición automática') + '">' + (x.source === 'manual' ? '✋ ' : '') + esc(LAY_NAME[x.layout] || x.layout) + '</i>';
      const inner = image ? lay + confirmTag(image) + '<img src="' + D().fileUrl(image.file) + '" alt="" draggable="false"><small>' + (isClip(image) ? '🎞 ' : '') + '<b>' + s1(wid * v.out) + ' s</b></small>'
        : '<small>' + esc(LAY_NAME[x.layout] || x.layout) + '</small>';
      return '<div class="rv-blk ' + (image ? 'rv-blk-img' : 'rv-blk-plain') + (on ? ' rv-blk-on' : '') + (image && x.end - x.start > 5 ? ' rv-blk-long' : '') + '" data-blk="' + i + '" style="left:' + (100 * left) + '%;width:' + (100 * wid) + '%" title="' + esc((image?.name || LAY_NAME[x.layout] || '') + ' · ' + dec(x.start) + '–' + dec(x.end)) + '">' + inner +
        '<span class="rv-blk-edge" data-edge="start"></span><span class="rv-blk-edge" data-edge="end"></span>' + (on||canReject(p,image) ? '<button class="rv-blk-x" data-dl="wv-del" data-blk-start="' + x.start + '" title="Rechazar y buscar otra (Supr)" aria-label="Rechazar imagen">✕</button>' : '') + '</div>';
    }).join('');
    // Mapa de aburrimiento: tramos de más de 6 s (en el video final) sin ningún cambio en pantalla.
    const marks = [0, 1, ...segments(p).flatMap(x => [x.start, x.end]).map(t => v.X(t)), ...(p.reactions || []).filter(r => r.enabled !== false).map(r => v.X(r.start))].filter(x => x >= 0 && x <= 1).sort((a, b) => a - b);
    let bored = '';
    for (let i = 1; i < marks.length; i++) if ((marks[i] - marks[i - 1]) * v.out > 6) bored += '<span class="wv-bored" style="left:' + (100 * marks[i - 1]) + '%;width:' + (100 * (marks[i] - marks[i - 1])) + '%" title="' + s1((marks[i] - marks[i - 1]) * v.out) + ' s sin cambios: pon algo aquí o usa «🔎 Búsqueda inteligente»"></span>';
    return '<div class="rv-track rv-track-img" data-track="img">' + (blocks || (pendingBlocks(p)+cameraBlocks(p)?'':'<span class="rv-track-empty">Donde no hay fotos sales tú</span>')) + pendingBlocks(p)+cameraBlocks(p) + bored + '</div>';
  }

  /** Meme clips occupy their real duration on the same visual track. */
  function tracksHtml(p) {
    const v=tl(p),at=selectedBlock(p)?.start;if(!v.montage)return legacyTracksHtml(p);
    const blocks=segments(p).map((x,i)=>{
      if(x.filler||x.layout==='A')return '';
      const spans=v.montage?v.montage.intervals(x.start,x.end):[{start:v.X(x.start)*v.out,end:v.X(x.end)*v.out,sourceStart:x.start,sourceEnd:x.end}];
      const image=withImage(x)?imageOf(x.imageId):null,on=at!==undefined&&Math.abs(x.start-at)<.02;
      const lay='<i class="rv-blk-lay">'+esc(LAY_NAME[x.layout]||x.layout)+'</i>';
      return spans.map((s,j)=>{
        const wid=(s.end-s.start)/v.out;if(wid<=.0005)return '';
        const inner=image?lay+confirmTag(image)+'<img src="'+D().fileUrl(image.file)+'" alt="" draggable="false"><small>'+s1(s.end-s.start)+' s</small>':lay+'<small>'+s1(s.end-s.start)+' s</small>';
        return '<div class="rv-blk '+(image?'rv-blk-img':'rv-blk-plain')+(on?' rv-blk-on':'')+'" data-blk="'+i+'" style="left:'+(100*s.start/v.out)+'%;width:'+(100*wid)+'%">'+inner+
         (j===0?'<span class="rv-blk-edge" data-edge="start"></span>':'')+(j===spans.length-1?'<span class="rv-blk-edge" data-edge="end"></span>':'')+((on||canReject(p,image))&&j===0?'<button class="rv-blk-x" data-dl="wv-del" data-blk-start="'+x.start+'" title="Rechazar y buscar otra">✕</button>':'')+'</div>';
      }).join('');
    }).join('');
    const memes=(v.montage?.memes||[]).map(m=>{const c=clips.get(m.draft.clipId);return '<div class="rv-meme-block" data-draft="'+esc(m.draft.id)+'" data-section="'+esc(p.id)+'" style="left:'+(100*m.start/v.out)+'%;width:'+(100*(m.end-m.start)/v.out)+'%" title="'+esc((c?.name||'Meme')+' · Arrastra a izquierda o derecha')+'"><img src="records://direct/clip/'+esc(c.id)+'.jpg" alt="" draggable="false"><button class="rv-meme-face" data-dl="rv-mm-select" data-draft="'+esc(m.draft.id)+'" data-section="'+esc(p.id)+'"><span>'+esc(c.name||'Meme')+'</span><small>'+s1(m.end-m.start)+' s</small></button><button class="rv-meme-arrow" data-dl="rv-mm-quick" data-draft="'+esc(m.draft.id)+'" data-section="'+esc(p.id)+'" aria-label="Elegir alternativa de meme" aria-haspopup="dialog" aria-expanded="false" title="Elegir entre tres memes">⌄</button></div>';}).join('');
    const marks=[0,1,...segments(p).flatMap(x=>[v.X(x.start),v.X(x.end)]),...(v.montage?.memes||[]).flatMap(m=>[m.start/v.out,m.end/v.out])].filter(x=>x>=0&&x<=1).sort((a,b)=>a-b);
    let bored='';for(let i=1;i<marks.length;i++)if((marks[i]-marks[i-1])*v.out>6)bored+='<span class="wv-bored" style="left:'+(100*marks[i-1])+'%;width:'+(100*(marks[i]-marks[i-1]))+'%"></span>';
    return '<div class="rv-track rv-track-img" data-track="img">'+(blocks||(!memes&&!pendingBlocks(p)+cameraBlocks(p)?'<span class="rv-track-empty">Donde no hay fotos sales tú</span>':''))+pendingBlocks(p)+cameraBlocks(p)+bored+memes+'</div>';
  }

  /** Dibujo pequeño de una composición (con la forma real de la foto). */
  function pictogram(opt, ratio) {
    const b = L.boxes({ layout: opt.layout, side: opt.side }, true, ratio), k = 44 / L.W;
    const r = (x, cls) => x ? '<rect class="' + cls + '" x="' + (x.x * k).toFixed(1) + '" y="' + (x.y * k).toFixed(1) + '" width="' + ((x.w || x.size) * k).toFixed(1) + '" height="' + ((x.h || x.size) * k).toFixed(1) + '" rx="1.2"/>' : '';
    return '<svg viewBox="0 0 44 24.75" width="44" height="25" aria-hidden="true"><rect class="pg-bg" width="44" height="24.75"/>' + r(b.image, 'pg-img') + r(b.presenter, 'pg-me') + '</svg>';
  }

  /** Herramientas de la foto elegida, justo encima de la pista: composición, efecto, recortar, quitar. */
  function blockBar(p) {
    const b = selectedBlock(p);
    const image = b && withImage(b) ? imageOf(b.imageId) : null;
    if (!b || b.filler || !image) return '<div class="rv-blkbar rv-blk-hint">' + (b && !b.filler && b.layout !== 'A' ? esc(LAY_NAME[b.layout] || '') + ' · ' + btn('wv-del', '🗑 Quitar', 'secondary') :
      'Toca una foto para cambiar su composición o efecto · toca un hueco para poner una') + '</div>';
    const len = b.end - b.start, fam = familyFor(b, image), ratio = ratioOf(b, image);
    const opts = L.choices(fam);
    const isOn = o => b.layout === o.layout && ((b.side || 'left') === 'right') === (o.side === 'right' && L.MIRRORABLE.includes(o.layout));
    const thumbs = opts.map((o, i) => (i && opts[i - 1].family !== o.family ? '<span class="rv-pg-sep"></span>' : '') +
      '<button class="rv-pg' + (isOn(o) ? ' active' : '') + (o.family === fam ? ' rec' : '') + '" data-dl="wv-lay" data-to="' + o.layout + '" data-side="' + o.side + '" title="' + esc(o.name) + '" aria-label="' + esc(o.name) + '">' + pictogram(o, ratio) + '</button>').join('');
    const more = W.more ? '<div class="rv-blk-more">' +
      '<label>Intensidad <select id="wv-intensity">' + INTENSITY.map(([k, t]) => '<option value="' + k + '"' + ((b.intensity || 'normal') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
      '<label>Empieza <input id="wv-b-start" type="number" step=".1" min="0" value="' + b.start.toFixed(1) + '"></label>' + btn('wv-nudge', '−0,5', 'secondary', 'data-edge="start" data-d="-0.5"') + btn('wv-nudge', '+0,5', 'secondary', 'data-edge="start" data-d="0.5"') + btn('wv-b-here', '⤓ aquí', 'secondary', 'data-edge="start" title="Empieza donde está el video"') +
      '<label>Termina <input id="wv-b-end" type="number" step=".1" min="0" value="' + b.end.toFixed(1) + '"></label>' + btn('wv-nudge', '−0,5', 'secondary', 'data-edge="end" data-d="-0.5"') + btn('wv-nudge', '+0,5', 'secondary', 'data-edge="end" data-d="0.5"') + btn('wv-b-here', '⤓ aquí', 'secondary', 'data-edge="end" title="Termina donde está el video"') +
      '<label>Dura <input id="wv-b-len" type="number" step=".1" min="0.5" value="' + len.toFixed(1) + '"> s</label>' + btn('wv-split', '✂ Partir en el cursor', 'secondary') +
      btn('wv-mute', b.mute ? '🔇 Sin sonido' : '🔊 Con sonido', 'secondary', 'title="Sonido del efecto (lápiz rayando, tijera, cámara…)"') + '</div>' : '';
    const manual = (p.layouts || []).some(l => l.source === 'manual');
    return '<div class="rv-blkbar">' + (unconfirmed(image) ? btn('wv-keep', '✓ Está bien', '', 'title="Confirmar esta foto"') : '') + btn('wv-lays', '▦ ' + esc(LAY_NAME[b.layout] || 'Composición') + (W.lays ? ' ▴' : ' ▾'), 'secondary', 'title="Cambiar composición" aria-expanded="' + Boolean(W.lays) + '"') +
      (manual && W.more ? btn('rv-recompose', '↺ Automático', 'secondary', 'title="Vuelve a colocar fotos y composiciones de esta parte automáticamente (se pierden tus cambios a mano)"') : '') +
      '<select id="wv-effect" title="Efecto">' + EFFECT_GROUPS.map(([g, list]) => '<optgroup label="' + g + '">' + list.map(([k, t]) => '<option value="' + k + '"' + (b.effect === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</optgroup>').join('') + '</select>' +
      (b.effect === 'anime' ? '<select id="wv-emotion" title="Emoción">' + EMOTIONS.map(([k, t]) => '<option value="' + k + '"' + ((b.emotion || 'sorpresa') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' : '') +
      (b.effect === 'duotono' ? '<label class="rv-duo" title="Colores del club">🎨 <input type="color" id="wv-duo1" value="' + esc(b.duo1 || '#0a1c5a') + '"><input type="color" id="wv-duo2" value="' + esc(b.duo2 || '#f5c83c') + '"></label>' : '') +
      ((DRAWN.includes(b.effect) && len < 4) ? '<span class="warn" title="El dibujo se ve mejor con 4 s o más">✏️ alárgala a 4 s</span>' : '') +
      btn('wv-crop', '✂ Recortar', 'secondary', 'title="Recorta a mano"') +
      '' + btn('wv-more', W.more ? '⋯ Menos' : '⋯', 'secondary', 'title="Intensidad, tiempos exactos y partir"') +
      (image.source?.slotOrigin==='verified-search'&&W.more?'<select id="wv-reject-reason" aria-label="Motivo de reemplazo"><option value="otra">Otra imagen</option><option value="persona">Persona incorrecta</option><option value="equipo">Equipo incorrecto</option><option value="epoca">Época incorrecta</option><option value="contexto">Contexto incorrecto</option><option value="calidad">Mala calidad</option></select>':'')+(image.source?.slotOrigin==='verified-search'?btn('wv-other',image.source.recreation?'✨ Cambiar':'Buscar otra','secondary','title="'+(image.source.recreation?'Crea otra ilustración para este momento':'Rechaza esta imagen y busca una diferente')+'"')+btn('wv-noimg','Solo cámara','secondary','title="Quitar sin buscar reemplazo"'):'')+
      btn('wv-del', '🗑', 'secondary', 'title="Quitar esta foto (Supr)" aria-label="Quitar esta foto"') +
      (len > 5 ? '<span class="warn" id="wv-long" title="Más de 5 s con la misma imagen puede cansar">⚠ ' + s1(len) + ' s</span>' : '') +
      (isClip(image) && len > image.duration + 0.05 ? '<span class="warn">El clip dura ' + s1(image.duration) + ' s: se repetirá</span>' : '') + (W.lays ? '<span class="rv-pgs">' + thumbs + '</span>' : '') + more + '</div>';
  }

  /** Tira de candidatas del momento (lo que encontró la búsqueda): un clic y se pone en ese tiempo. */
  function pickHtml(b) {
    if (!b.autoId || W.pick !== b.autoId) return '';
    const p = part(), it = (p?.autoImages || []).find(x => x.id === b.autoId);
    const list = (it?.candidates || []).slice(0, 12);
    if (!list.length) return '<div class="rv-pick"><small>No quedan más fotos de este momento: usa 🌐 Google o «🔎 Búsqueda inteligente» otra vez.</small></div>';
    return '<div class="rv-pick">' + list.map((c, i) => '<button class="rv-pick-item' + (c.confidence === 'media' ? ' warn' : '') + '" data-dl="wv-pick" data-i="' + i + '" title="' + esc((c.title || '') + (c.why ? ' · ' + c.why : '')) + '">' +
      '<img loading="lazy" src="records://direct/cand/' + [S.project.id, p.id, b.autoId, i].map(encodeURIComponent).join('/') + '" alt="">' + (c.confidence === 'media' ? '<small>⚠</small>' : '') + '</button>').join('') +
      '<small class="rv-pick-note">Búsqueda: «' + esc(it.query || '') + '»</small></div>';
  }

  /** Bandeja de fotos: primero las de la parte, luego otras del proyecto sin usar. */
  function trayHtml(p) {
    const used = new Set(S.project.sections.flatMap(x => (x.layouts || []).map(l => l.imageId)).filter(Boolean));
    const own = (p.imageIds || []).map(imageOf).filter(i=>i&&L.visualSelectable(i,S.project)&&(p.approved||p.steps?.imagenes||!i.source?.provider||i.source.provider==='propia'||i.source.slotOrigin==='import'||i.source.slotOrigin==='verified-search'||i.kind==='video'||i.source?.graphic||i.source?.stat)&&i.source?.slotOrigin!=='search');
    const list=own;
    return '<div class="rv-tray" id="rv-tray">' + (list.length ? list.map(i => '<span class="rv-tray-item' + (isClip(i) ? ' clip' : '') + '"><img class="rv-tray-img' + (used.has(i.id) ? ' used' : '') + '" data-image="' + esc(i.id) + '" src="' + D().fileUrl(i.file) + '" alt="' + esc(i.name || 'Imagen') + '" title="' + esc((i.name || 'Imagen') + ' · arrástrala a la pista') + '" draggable="false">' +
      (isClip(i) ? '<small class="rv-tray-dur">🎞 ' + s1(i.duration) + ' s</small>' : '') + (i.crop ? '<small class="rv-tray-shape">' + L.FAMILY_NAMES[familyFor({}, i)] + '</small>' : '') +
      '<button class="rv-tray-crop" data-dl="wv-crop-img" data-image="' + esc(i.id) + '" title="Recortar">✂</button>' +
      ((p.imageIds || []).includes(i.id) ? '<button class="rv-tray-drop" data-dl="rv-img-drop" data-image="' + esc(i.id) + '" title="Quitar de la bandeja">✕</button>' : '') + '</span>').join('') :
      '<small class="rv-tray-empty">Importa el ZIP de esta subsección. Las imágenes se colocan por su código.</small>') + '</div>';
  }

  /** Pone una foto en el momento `t`: si allí solo se ve al presentador, crea un bloque «Los dos» de ~4 s. */
  function dropImage(p, imageId, t) {
    const segs = segments(p);
    const image = imageOf(imageId);
    if (!L.visualSelectable(image,S.project)) return;
    const fam = familyFor({}, image), first = L.FAMILIES[fam][0];
    const at = segs.find(x => t >= x.start && t < x.end) || segs.at(-1);
    if (!at) return;
    const list = segs.map(x => ({ ...x }));
    const target = list[segs.indexOf(at)];
    if (target.filler) {
      const want = isClip(image) ? Math.min(4, image.duration || 4) : 4;
      const start = Math.max(target.start, Math.min(t - want / 2, target.end - want)), end = Math.min(target.end, start + want);
      if (end - start < MIN) return api.toast('No cabe aquí: elige otro momento', true);
      list.splice(segs.indexOf(at), 1, ...[target.start < start - 0.01 ? { ...target, end: start } : null, { layout: first, start, end, imageId, effect: nextEffect(p, start), intensity: 'normal', source: 'manual', side: 'left', corner: 'br', scale: 1 }, end < target.end - 0.01 ? { ...target, start: end } : null].filter(Boolean));
      W.blk[p.id] = start;
    } else {
      const same = L.familyOfLayout(target.layout) === fam;
      Object.assign(target, { imageId, source: 'manual', effect: target.effect || nextEffect(p, target.start), crop: null });
      // La forma de la foto manda: si es de otra familia se pone la primera composición de la suya.
      if (!same) target.layout = first;
      W.blk[p.id] = target.start;
    }
    return saveLayouts(p, list, '🖼 Imagen puesta en ' + dec(t));
  }

  /** Voz del tramo (0-9, 12 por segundo) para que la «cabeza que habla» mueva la boca con lo que dices. */
  function voiceOf(p, start, end) {
    const peaks = W.peaks[p.take?.id], d = p.take?.duration;
    if (!peaks?.length || !d) return '';
    let out = '';
    for (let t = start; t < end && out.length < 1500; t += 1 / 12) {
      const a = Math.floor(t / d * peaks.length), b = Math.max(a + 1, Math.floor((t + 1 / 12) / d * peaks.length));
      out += Math.min(9, Math.round(Math.max(0, ...peaks.slice(a, b)) * 12));
    }
    return out;
  }
  function saveLayouts(p, list, label) {
    return save(p, { layouts: clean(list.map(l => l.effect === 'habla' ? { ...l, voice: voiceOf(p, l.start, l.end) || l.voice } : l)) }, label);
  }

  function refresh() {
    const host = document.getElementById('rv-wave');
    const p = part();
    if (!host || !p) return;
    if(W.drag?.kind==='meme'&&W.drag.moved){W.refreshAfterDrag=true;return;}
    if (W.rendering) return; // al quitar un campo con foco salta su «change»: no se redibuja dentro de otro redibujo
    const scroll = document.getElementById('rv-wave-scroll')?.scrollLeft || 0;
    W.rendering = true;
    try {
      host.innerHTML = waveHtml(p);
      const tray = document.getElementById('rv-tray');
      if (tray) tray.outerHTML = trayHtml(p);
    } finally { W.rendering = false; }
    const sc = document.getElementById('rv-wave-scroll');
    if (sc) sc.scrollLeft = scroll;
    tick();primeNext();
  }

  function primeNext(){const p=part(),v=live(),pre=memeVideo();if(!p||!v||!pre||W.insert||v.readyState<2)return;const next=liveMontage(p)?.memes.find(m=>!W.passed?.has(m.draft.id)&&m.source>=v.currentTime-.04);if(!next)return;const c=clips.get(next.draft.clipId),url=c&&'records://direct/clip/'+c.id+'.'+c.file.split('.').pop();if(url&&pre.getAttribute('src')!==url){pre.hidden=true;pre.src=url;}}
  function changeStep(previous,next){const v=live();if(!v)return;if(W.insert)hideMeme();W.timelineCache=null;W.axisCache=null;W.passed=new Set((liveMontage(part())?.memes||[]).filter(m=>m.source<v.currentTime-.04).map(m=>m.draft.id));W.lastSource=v.currentTime;const host=document.getElementById('rv-wave');if(host)host.className='rv-step-'+next;refresh();if(!v.paused)schedule();}

  function mount(state, a, changed) {
    S = state; api = a; onChange = changed || (() => {});
    const v = live();
    if (v && !v.dataset.bound) {
      v.dataset.bound = '1';
      v.addEventListener('play', schedule);
      v.addEventListener('seeked', ()=>{if(!W.insert){if(v.currentTime<W.lastSource-.1)W.passed=new Set();W.lastSource=v.currentTime;}tick();});
      v.addEventListener('pause', tick);
      v.addEventListener('play', tick);
      v.addEventListener('ended', tick);
      v.addEventListener('loadedmetadata', tick);
      v.addEventListener('loadeddata',primeNext);
      v.addEventListener('click', () => click('wv-pp'));
    }
    const m=memeVideo();if(m&&!m.dataset.bound){m.dataset.bound='1';m.addEventListener('ended',()=>{if(W.insert?.ready&&W.insert.owner===v&&m.hasAttribute('src'))finishInsert(W.insert.playing);});m.addEventListener('error',()=>{if(W.insert&&W.insert.owner===v&&m.hasAttribute('src')){finishInsert(false);api.toast('Meme no disponible; revisa la biblioteca',true);}});m.addEventListener('timeupdate',tick);m.addEventListener('click',()=>togglePlay(!W.insert?.playing));}
    if(W.insert&&W.insert.owner!==v)hideMeme();
    W.passed||=new Set();W.seg = null;
    if(v){tick();primeNext();}
  }
  window.addEventListener('resize', () => { W.seg = null; if (live() && part()) tick(); });

  // Reproducción en vivo: se salta lo cortado y para al final de la selección al escucharla.
  function loop() {
    const v = live(), p = part();
    if(!v||!p){hideMeme();return;}
    if(!document.getElementById('rv-stage')?.isConnected||document.getElementById('direct-view')?.hidden){v.pause();hideMeme();return;}
    if(W.insert){const m=memeVideo(),i=W.insert;if(!m||i.owner!==v){hideMeme();return;}if(i.ready&&m.currentTime>=i.piece.end-i.piece.start-.025){finishInsert(i.playing);return;}tick();if(i.playing)schedule();return;}
    if(v.paused){W.playSel=false;return;}
    const t = v.currentTime;
    const timeline=liveMontage(p),previous=W.lastSource??t;
    const next=!W.playSel&&timeline?.memes.find(m=>!W.passed.has(m.draft.id)&&m.source>=previous-.04&&m.source<=t+.015);
    if(next){renderInsert(p,v,next,0,true);return;}
    W.lastSource=t;
    primeNext();
    if (W.playSel && t >= selection(p).end) { v.pause(); W.playSel = false; tick(); return; }
    if (W.stopAt && t >= W.stopAt) { v.pause(); W.stopAt = null; tick(); return; }
    if (!W.playSel) {
      const cut = (p.cuts || []).find(c => c.enabled !== false && t >= c.start && t < c.end - 0.03);
      if (cut) v.currentTime = Math.min(p.take.duration, cut.end);
    }
    tick();
    schedule();
  }

  function tick() {
    const v = live(), p = part(), head = document.getElementById('rv-wave-playhead');
    if(v&&p){if(W.insert){const updated=liveMontage(p)?.memes.find(x=>x.draft.id===W.insert.piece.draft.id);if(!updated||updated.draft.clipId!==W.insert.piece.draft.clipId||updated.source!==W.insert.piece.source||updated.draft.layout!==W.insert.piece.draft.layout||updated.draft.memeAudio!==W.insert.piece.draft.memeAudio){hideMeme();}else W.insert.piece=updated;}const tv=tl(p),out=clockOut(p,v);if(head)head.style.left=Math.min(100,100*(out===null?tv.X(v.currentTime):out/tv.out))+'%';if(W.insert){const time=document.getElementById('rv-st-time'),play=document.getElementById('rv-st-play'),pause=document.getElementById('rv-st-pause');if(time)time.textContent=dec(out)+' / '+fmt(tv.out);if(play){play.disabled=W.insert.playing;pause.disabled=!W.insert.playing;}return;}compose(p,v);}
  }

  // Mientras se prepara el efecto real, una versión rápida (el dibujo empieza en papel en blanco).
  const EFFECT_CLASS = { in: 'fx-in', out: 'fx-out', pan: 'fx-pan', 'pan-r': 'fx-panr', lapiz: 'fx-lapiz', pintura: 'fx-pintura', destacado: 'fx-destacado', impacto: 'fx-impacto',
    tinta: 'fx-pintura', pelicula: 'fx-lapiz', foco: 'fx-destacado', var: 'fx-impacto' };
  const FX_SOUND = { lapiz: 'fx-lapiz', pintura: 'fx-colores', pegatina: 'fx-tijera', foco: 'fx-foco', marcador: 'fx-plumon', periodico: 'fx-papel', polaroid: 'fx-camara',
    cromo: 'fx-carta', var: 'fx-tv', sale: 'fx-salida', duotono: 'whoosh', pelicula: 'fx-proyector', tinta: 'fx-gotas', mosaico: 'fx-fichas', impacto: 'impacto',
    cabezon: 'fx-cabezon', anime: 'fx-anime', misterio: 'fx-misterio', comic: 'fx-comic', popart: 'fx-fichas', acuarela: 'fx-gotas', boceto: 'fx-lapiz', confeti: 'fx-confeti', fuego: 'fx-fuego', rayos: 'fx-rayo' };
  W.sfx = W.sfx || {};
  function playEffectSound(p, seg, t, v) {
    const name = FX_SOUND[seg.effect];
    const key = p.id + '|' + seg.start;
    if (v.paused || !name || seg.mute || !seg.imageId || t - seg.start > 0.3) { if (v.paused) W.sfxPlaying?.pause(); return; }
    if (W.sfxLast === key) return;
    W.sfxLast = key;
    const go = url => {
      W.sfxPlaying?.pause();
      const a = new Audio(url);
      a.volume = ['fx-lapiz', 'fx-colores', 'fx-proyector'].includes(name) ? 0.12 : 0.18;
      const stop = Math.max(0.5, (seg.end - seg.start) * 0.85);
      a.addEventListener('timeupdate', () => { if (a.currentTime > stop) a.pause(); });
      a.play().catch(() => {});
      W.sfxPlaying = a;
    };
    if (W.sfx[name]) return go(W.sfx[name]);
    api.call('audio.sample', { kind: 'sfx', name }).then(url => { W.sfx[name] = url; if (W.sfxLast === key) go(url); }).catch(() => {});
  }
  /** Efecto real (clip del motor) para la vista en vivo: se pide una vez por foto/efecto/duración. */
  W.anim = W.anim || {};
  const animKey = (p, seg, image) => [p.id, seg.start.toFixed(2), seg.end.toFixed(2), seg.effect, seg.imageId, JSON.stringify(seg.crop || image.crop || null), seg.duo1 || '', seg.duo2 || '', seg.emotion || '', seg.effect === 'habla' ? (seg.voice || '').length : ''].join('|');
  function wantAnim(p, seg, image) {
    if (!FANCY.includes(seg.effect) || isClip(image)) return null;
    const key = animKey(p, seg, image);
    if (!(key in W.anim)) {
      W.anim[key] = 'loading';
      api.call('motion.preview', { id: S.project.id, sectionId: p.id, start: seg.start })
        .then(r => { W.anim[key] = r?.url || null; W.seg = null; if (live() && part()) tick(); })
        .catch(() => { W.anim[key] = null; });
    }
    return W.anim[key];
  }
  const pct = (v, of) => (100 * v / of) + '%';
  function background(style) {
    const key = style || '';
    if (W.bg[key] === undefined) {
      W.bg[key] = null;
      api.call('stage.background', { id: S.project.id, style: key }).then(r => { W.bg[key] = r.url; W.seg = null; tick(); }).catch(() => { W.bg[key] = ''; });
    }
    return W.bg[key];
  }

  /** Coloca video, foto, fondo y reacciones del momento `v.currentTime`. */
  function compose(p, v) {
    const stage = document.getElementById('rv-stage');
    if (!stage) return;
    const t = v.currentTime;
    const time = document.getElementById('rv-st-time');
    if (time) { const tv = tl(p); time.textContent = tv.collapsed ? dec(tv.X(t) * tv.out) + ' / ' + fmt(tv.out) : dec(t) + ' / ' + fmt(p.take.duration); }
    const play = document.getElementById('rv-st-play'), pause = document.getElementById('rv-st-pause');
    if (play) { play.disabled = !v.paused; pause.disabled = v.paused; }
    const pres = document.getElementById('rv-st-pres'), imgBox = document.getElementById('rv-st-img'), bg = document.getElementById('rv-st-bg');
    const k = stage.clientWidth / L.W;
    if (!W.comp) {
      Object.assign(pres.style, { left: '0', top: '0', width: '100%', height: '100%', borderRadius: '0', display: '' });
      v.style.transform = '';
      imgBox.style.display = 'none'; bg.style.backgroundImage = '';
      document.getElementById('rv-st-fun').innerHTML = ''; document.getElementById('rv-st-badge').textContent = '';
      W.seg = null;
      return;
    }
    const seg = segments(p).find(x => t >= x.start && t < x.end) || segments(p).at(-1);
    if (!seg) return;
    const image = seg.imageId && L.usesImage(seg.layout) ? imageOf(seg.imageId) : null;
    const box = L.boxes(seg, Boolean(image), ratioOf(seg, image));
    const crop = image ? L.cropOf(seg.crop || image.crop) : null;
    const key = [seg.start, seg.layout, seg.imageId, seg.effect, seg.intensity, JSON.stringify(crop), seg.punch, seg.side, seg.corner, seg.scale, seg.background, Math.round(k * 1000)].join('|');
    if (key !== W.seg) {
      W.seg = key;
      const url = background(seg.background || '');
      bg.style.backgroundImage = url ? 'url("' + url + '")' : '';
      if (box.presenter) {
        const b = box.presenter;
        Object.assign(pres.style, { display: '', left: pct(b.x, L.W), top: pct(b.y, L.H), width: pct(b.w || b.size, L.W), height: pct(b.h || b.size, L.H), borderRadius: (box.radius * k) + 'px' });
        v.style.transform = seg.punch > 1.001 ? 'scale(' + seg.punch + ')' : '';
      } else Object.assign(pres.style, { display: 'block', left: '0', top: '0', width: '1px', height: '1px' }); // sigue sonando
      const blur = document.getElementById('rv-st-blur');
      if (blur) blur.style.backgroundImage = box.blurBack && image ? 'url("' + D().fileUrl(image.file) + '")' : '';
      const clipEl = imgBox.querySelector('video');
      if (box.image && image) {
        const b = box.image, img = imgBox.querySelector('img');
        Object.assign(imgBox.style, { display: '', left: pct(b.x, L.W), top: pct(b.y, L.H), width: pct(b.w, L.W), height: pct(b.h, L.H), borderRadius: (b.radius * k) + 'px' });
        // El recorte: la foto entera, escalada para que la zona recortada llene la caja (sin deformar).
        const inner = imgBox.querySelector('.rv-st-crop');
        Object.assign(inner.style, { width: (100 / crop.w) + '%', height: (100 / crop.h) + '%', left: (-100 * crop.x / crop.w) + '%', top: (-100 * crop.y / crop.h) + '%' });
        const src = D().fileUrl(image.file);
        if (img.getAttribute('src') !== src) img.setAttribute('src', src);
        // Con el efecto real listo, se ve ese clip (p. ej. el lápiz dibujando de verdad).
        const animEl = imgBox.querySelector('.rv-st-anim');
        const anim = wantAnim(p, seg, image);
        imgBox.classList.toggle('rv-st-loading', anim === 'loading');
        imgBox.classList.toggle('rv-st-paper', DRAWN.includes(seg.effect));
        if (anim && anim !== 'loading') {
          if (animEl.getAttribute('src') !== anim) animEl.setAttribute('src', anim);
          animEl.style.display = ''; animEl.dataset.start = seg.start;
        } else { animEl.removeAttribute('src'); animEl.style.display = 'none'; }
        const fxEl = isClip(image) ? clipEl : img;
        if (isClip(image)) {
          const vsrc = D().fileUrl(image.clip);
          if (clipEl.getAttribute('src') !== vsrc) clipEl.setAttribute('src', vsrc);
          clipEl.style.display = ''; img.style.visibility = 'hidden';
        } else { clipEl.removeAttribute('src'); clipEl.style.display = 'none'; img.style.visibility = ''; }
        for (const el of [img, clipEl]) el.className = el === fxEl ? (EFFECT_CLASS[seg.effect] || '') : '';
        // Efectos suaves: se mueve el cuadro entero de la foto (como en el MP4), nunca se agranda la foto.
        imgBox.classList.remove('fxb-aparecer', 'fxb-deslizar', 'fxb-brillo', 'fxb-left');
        if (SOFT.includes(seg.effect)) {
          imgBox.classList.add('fxb-' + seg.effect);
          if (box.presenter && box.presenter.x > box.image.x) imgBox.classList.add('fxb-left');
        }
        fxEl.style.animationDuration = Math.max(0.5, seg.end - seg.start) + 's';
        fxEl.style.transformOrigin = (100 * (crop.x + crop.w / 2)) + '% ' + (100 * (crop.y + crop.h / 2)) + '%';
        imgBox.style.setProperty('--z', { suave: 0.08, normal: 0.16, fuerte: 0.3 }[seg.intensity || 'normal']);
      } else { imgBox.style.display = 'none'; clipEl.pause?.(); }
      const names = Object.fromEntries(EFFECTS);
      document.getElementById('rv-st-badge').textContent = LAY_NAME[box.layout] + (box.image && image ? ' · ' + (names[seg.effect] || 'Movimiento') : '') + (seg.punch > 1.01 ? ' · zoom a la cara' : '');
    }
    // Sonido del efecto al entrar en la foto mientras se reproduce (lápiz rayando, tijera…).
    playEffectSound(p, seg, t, v);
    // El efecto real sigue al video (también en pausa y al saltar).
    const animEl = imgBox.querySelector('.rv-st-anim');
    if (animEl?.getAttribute('src') && imgBox.style.display !== 'none') {
      animEl.muted = true;
      const want = Math.max(0, t - seg.start);
      if (animEl.readyState > 0 && Math.abs(animEl.currentTime - want) > 0.25) animEl.currentTime = Math.min(want, (animEl.duration || 99) - 0.05);
      if (v.paused && !animEl.paused) animEl.pause(); else if (!v.paused && animEl.paused) animEl.play().catch(() => {});
    }
    // El movimiento de la foto sigue al video (también en pausa y al saltar).
    const img = imageOf(seg.imageId) && isClip(imageOf(seg.imageId)) ? imgBox.querySelector('video') : imgBox.querySelector('img');
    imgBox.classList.toggle('rv-st-inspecting',v.paused);
    if (img && imgBox.style.display !== 'none') {
      img.style.animationDelay = (-(t - seg.start)) + 's';
      img.style.animationPlayState = v.paused ? 'paused' : 'running';
      imgBox.style.setProperty('--fxd', (-(t - seg.start)) + 's');
      imgBox.style.setProperty('--fxps', v.paused ? 'paused' : 'running');
      if (img.tagName === 'VIDEO') {
        // El clip sigue al video principal (siempre en silencio).
        img.muted = true;
        const want = (t - seg.start) % Math.max(0.3, imageOf(seg.imageId).duration || 4);
        if (Math.abs(img.currentTime - want) > 0.25 && img.readyState > 0) img.currentTime = want;
        if (v.paused && !img.paused) img.pause(); else if (!v.paused && img.paused) img.play().catch(() => {});
      }
    }
    // Reacciones (texto de cómic o meme) del momento.
    const fun = (p.reactions || []).find(r => r.enabled !== false && t >= r.start && t < r.start + (r.length || 2.5));
    const funBox = document.getElementById('rv-st-fun');
    const funKey = fun ? fun.id || fun.start : '';
    if (funBox.dataset.key !== String(funKey)) {
      funBox.dataset.key = String(funKey);
      const meme = fun?.kind === 'meme' ? (S.project.memes || []).find(m => m.id === fun.memeId) : null;
      funBox.className = 'rv-st-fun' + (box.side === 'right' ? ' left' : '');
      funBox.innerHTML = !fun ? '' : meme ? (meme.kind === 'video' ? '<video class="rv-st-meme" src="' + D().fileUrl(meme.file) + '" autoplay muted loop playsinline></video>' : '<img class="rv-st-meme" src="' + D().fileUrl(meme.file) + '" alt="">') :
        '<span class="rv-st-card">' + esc(fun.text || '¡Wow!') + '</span>';
    }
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

  const outputAt=e=>{const rect=document.getElementById('rv-wave-content').getBoundingClientRect(),v=tl(part());return WaveZoom.timeAtPointer(e.clientX,rect.left,rect.width,v.out);};
  const timeAt = e => {
    const v=tl(part());return v.T(outputAt(e)/v.out);
  };

  const ghost = () => document.getElementById('rv-tray-ghost');
  document.addEventListener('pointerdown', e => {
    if (!part()) return;
    const tray = e.target.closest?.('.rv-tray-img');
    if (tray && tray.closest('.rv-tray')) {
      W.drag = { kind: 'tray', imageId: tray.dataset.image, x: e.clientX, y: e.clientY, moved: false, src: tray.src };
      e.preventDefault(); return;
    }
    if (!e.target.closest?.('#rv-wave-content')) return;
    const blk = e.target.closest('.rv-blk');
    if (blk && e.target.closest('button')) return; // ✕ de la foto elegida
    if (blk) {
      const seg = segments(part())[Number(blk.dataset.blk)];
      if (!seg) return;
      const edge = e.target.closest('.rv-blk-edge')?.dataset.edge;
      W.drag = { kind: edge ? 'edge' : 'block', edge, seg: { ...seg }, from: timeAt(e), x: e.clientX, moved: false, el: blk };
      e.preventDefault(); return;
    }
    const meme=e.target.closest('.rv-meme-block');
    if(meme){
      if(e.target.closest('.rv-meme-arrow'))return;
      if(e.button!==0||window.DirectReview?.busy())return;
      const axis=tl(part()),item=axis.montage?.memes.find(m=>m.draft.id===meme.dataset.draft);if(!item)return;
      W.drag={kind:'meme',id:item.draft.id,sectionId:part().id,projectId:S.project.id,x:e.clientX,from:item.start,duration:item.end-item.start,axis,width:document.getElementById('rv-wave-content').getBoundingClientRect().width,el:meme,moved:false};
      e.preventDefault();return;
    }
    if(e.target.closest('.rv-track')&&liveMontage(part())){seekOutput(outputAt(e));return;}
    if (e.target.closest('.rv-track')) return;
    const handle = e.target.closest('[data-wave-handle]');
    const cut = e.target.closest('[data-cut]');
    if (cut && !handle) { W.drag = { kind: 'cut', id: cut.dataset.cut, x: e.clientX }; return; }
    W.drag = handle ? { kind: handle.dataset.waveHandle, x: e.clientX } : { kind: 'new', from: timeAt(e), x: e.clientX, moved: false };
    e.preventDefault();
  });

  /** Límites para mover o estirar un bloque: no pisa a sus vecinos reales. */
  function bounds(p, seg) {
    const real = (p.layouts || []).filter(l => l.end > l.start).sort((a, b) => a.start - b.start);
    const prev = real.filter(l => l.end <= seg.start + 0.01 && Math.abs(l.start - seg.start) > 0.01).at(-1);
    const next = real.find(l => l.start >= seg.end - 0.01 && Math.abs(l.start - seg.start) > 0.01);
    return { lo: prev ? prev.end : 0, hi: next ? next.start : p.take.duration };
  }
  function dragged(p, drag, t) {
    const { lo, hi } = bounds(p, drag.seg), len = drag.seg.end - drag.seg.start;
    if (drag.kind === 'block') { const start = Math.min(hi - len, Math.max(lo, drag.seg.start + t - drag.from)); return { start, end: start + len }; }
    if (drag.edge === 'start') return { start: Math.min(drag.seg.end - MIN, Math.max(lo, t)), end: drag.seg.end };
    return { start: drag.seg.start, end: Math.max(drag.seg.start + MIN, Math.min(hi, t)) };
  }

  document.addEventListener('pointermove', e => {
    if (!W.drag || !part()) return;
    const p = part();
    if(W.drag.kind==='meme'){
      const d=W.drag,delta=(e.clientX-d.x)*d.axis.out/Math.max(1,d.width);if(!d.moved&&Math.abs(e.clientX-d.x)<4)return;
      if(!d.moved){d.moved=true;togglePlay(false);d.el.classList.add('rv-meme-dragging');}
      d.delta=delta;const start=Math.max(0,Math.min(d.axis.out-d.duration,d.from+delta));d.el.style.left=(100*start/d.axis.out)+'%';d.el.title='Mover a '+dec(start);return;
    }
    if (W.drag.kind === 'tray') {
      if (!W.drag.moved && Math.hypot(e.clientX - W.drag.x, e.clientY - W.drag.y) > 5) {
        W.drag.moved = true;
        document.body.insertAdjacentHTML('beforeend', '<img id="rv-tray-ghost" src="' + W.drag.src + '" alt="">');
      }
      const g = ghost();
      if (g) { g.style.left = e.clientX + 'px'; g.style.top = e.clientY + 'px'; }
      return;
    }
    if (W.drag.kind === 'block' || W.drag.kind === 'edge') {
      if (W.drag.seg.filler || (!W.drag.moved && Math.abs(e.clientX - W.drag.x) < 4)) return;
      W.drag.moved = true;
      const r = dragged(p, W.drag, timeAt(e)), v = tl(p);
      for (const el of document.querySelectorAll('.rv-blk[data-blk="' + W.drag.el.dataset.blk + '"]')) { el.style.left = (100 * v.X(r.start)) + '%'; el.style.width = (100 * (v.X(r.end) - v.X(r.start))) + '%'; }
      return;
    }
    const sel = selection(p), t = timeAt(e);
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
    if(drag.kind==='meme'){
      if(!drag.moved)return;
      W.suppressMemeClick=Date.now()+500;W.refreshAfterDrag=false;drag.el.classList.remove('rv-meme-dragging');
      if(S.project.id!==drag.projectId||p.id!==drag.sectionId){refresh();return;}
      const start=window.DirectLiveMontage.dragTarget(drag.axis.ranges,drag.axis.montage.memes.map(m=>m.draft),drag.id,drag.delta||0);
      if(start===null){refresh();return;}
      if(!window.DirectReview||window.DirectReview.busy()){refresh();return;}
      window.DirectReview.moveMeme(drag.id,p.id,start,Math.sign(drag.delta||0));return;
    }
    if (drag.kind === 'tray') {
      ghost()?.remove();
      if (!drag.moved) {
        // Tocar una foto la pone en el bloque elegido.
        const b = pickedBlock(p);
        if (!b) return api.toast('Elige un bloque de «Pantalla» o arrastra la foto a la pista');
        return dropImage(p, drag.imageId, b.start + 0.01);
      }
      const over = document.elementFromPoint(e.clientX, e.clientY);
      if (!over?.closest('#rv-wave-content')) return;
      return dropImage(p, drag.imageId, timeAt(e));
    }
    if (drag.kind === 'block' || drag.kind === 'edge') {
      if (!drag.moved) {
        W.blk[p.id] = drag.seg.start;
        const v=live();if(v){if(W.insert)hideMeme();v.currentTime=drag.seg.start;W.passed=new Set();W.lastSource=v.currentTime;tick();}
        return refresh();
      }
      const r = dragged(p, drag, timeAt(e));
      const list = (p.layouts || []).map(l => Math.abs(l.start - drag.seg.start) < 0.01 ? { ...l, ...r, source: 'manual' } : l);
      W.blk[p.id] = r.start;
      return saveLayouts(p, list, drag.kind === 'block' ? 'Bloque movido a ' + dec(r.start) : 'Bloque de ' + dec(r.start) + ' a ' + dec(r.end));
    }
    if (drag.kind === 'cut' && Math.abs(e.clientX - drag.x) < 5) {
      // Tocar un corte lo selecciona (para restaurarlo o volver a cortarlo).
      const c = p.cuts.find(x => x.id === drag.id);
      if (c) { W.picked[p.id] = c.id; Object.assign(selection(p), { start: c.start, end: c.end }); const v = live(); if (v) v.currentTime = Math.max(0, c.start - 0.5); refresh(); }
      return;
    }
    if (drag.kind === 'new' && !drag.moved) { const v=live();if(v){if(liveMontage(p))seekOutput(outputAt(e));else{v.currentTime=drag.from;tick();}} }
    else delete W.picked[p.id];
    if (drag.kind !== 'new' || drag.moved) refresh();
  });
  document.addEventListener('click',e=>{if(e.target.closest?.('.rv-meme-block')&&!e.target.closest('.rv-meme-arrow')&&W.suppressMemeClick>Date.now()){e.preventDefault();e.stopImmediatePropagation();}},true);
  document.addEventListener('pointercancel',()=>{if(W.drag?.kind==='meme'){W.drag=null;refresh();}});
  document.addEventListener('change', e => {
    if (!['wv-effect', 'wv-intensity', 'wv-duo1', 'wv-duo2', 'wv-emotion'].includes(e.target?.id) || !part()) return;
    const p = part(), b = pickedBlock(p);
    if (!b) return;
    const key = { 'wv-effect': 'effect', 'wv-intensity': 'intensity', 'wv-duo1': 'duo1', 'wv-duo2': 'duo2', 'wv-emotion': 'emotion' }[e.target.id];
    if (key === 'effect') { const cur = (part()?.layouts || []).find(l => Math.abs(l.start - (W.blk[part()?.id] ?? -1)) < 0.02); if (cur?.source === 'auto') api.call('brain.record', { type: 'effect', from: cur.effect, to: e.target.value }).catch(() => {}); }
    saveLayouts(p, (p.layouts || []).map(l => Math.abs(l.start - b.start) < 0.01 ? { ...l, [key]: e.target.value, source: 'manual' } : l), key === 'effect' ? 'Efecto: ' + (EFFECTS.find(([k]) => k === e.target.value)?.[1] || e.target.value) : key === 'intensity' ? 'Intensidad: ' + e.target.value : 'Colores del duotono');
  });
  document.addEventListener('change', e => {
    if (!['wv-b-start', 'wv-b-end', 'wv-b-len'].includes(e.target?.id) || !part() || W.rendering) return;
    const p = part(), b = pickedBlock(p), v = Number(e.target.value);
    if (!b || !Number.isFinite(v)) return;
    if (e.target.id === 'wv-b-start') return setBlockTime(p, b, { start: v });
    if (e.target.id === 'wv-b-end') return setBlockTime(p, b, { end: v });
    return setBlockTime(p, b, { end: b.start + Math.max(MIN, v) });
  });
  /** Cambia inicio y/o fin del bloque elegido sin pisar a sus vecinos (mín. 0,5 s). */
  function setBlockTime(p, b, { start = b.start, end = b.end }) {
    const { lo, hi } = bounds(p, b);
    start = Math.max(lo, Math.min(start, b.end - MIN));
    end = Math.min(hi, Math.max(end, start + MIN));
    if (start !== b.start) end = Math.max(end, start + MIN);
    if (Math.abs(start - b.start) < 0.005 && Math.abs(end - b.end) < 0.005) { refresh(); return api.toast('No hay espacio: el bloque vecino está ahí', true); }
    const list = (p.layouts || []).map(l => Math.abs(l.start - b.start) < 0.01 ? { ...l, start, end, source: 'manual' } : l);
    W.blk[p.id] = start;
    return saveLayouts(p, list, 'Imagen de ' + dec(start) + ' a ' + dec(end) + ' (' + s1(end - start) + ' s)');
  }
  document.addEventListener('change', e => {
    if (!part() || !['rv-wave-a', 'rv-wave-b'].includes(e.target?.id)) return;
    const sel = selection(part()), v = Number(e.target.value);
    if (!Number.isFinite(v)) return;
    if (e.target.id === 'rv-wave-a') sel.start = Math.min(v, sel.end - 0.05); else sel.end = Math.max(v, sel.start + 0.05);
    refresh();
  });

  const snapshot = p => JSON.stringify({ cuts: p.cuts || [], layouts: p.layouts || [],imageIds:p.imageIds||[] });
  /** Guarda un cambio (cortes y/o pantalla) dejando un paso para deshacer. */
  async function save(p, patch, label) {
    if (Array.isArray(patch)) patch = { cuts: patch };
    (W.undo[p.id] ||= []).push(snapshot(p));
    if (W.undo[p.id].length > 40) W.undo[p.id].shift();
    W.redo[p.id] = [];
    await commit(p, patch);
    if (label) api.toast(label);
  }
  async function commit(p, patch) {
    try { S.project = await api.call('section.update', { id: S.project.id, sectionId: p.id, patch }); }
    catch (error) { W.undo[p.id]?.pop(); api.toast(error.message, true); }
    onChange();
    refresh();
  }

  const handles = action => /^wv-/.test(action);
  async function click(action, target) {
    const p = part();
    if (!p) return;
    const sel = selection(p), v = live();
    if(action==='wv-plan-slot'){if(v){v.pause();v.currentTime=L.skip(L.kept(p.cuts,p.take.duration),Number(target.dataset.start)||0);tick();}const q=document.getElementById('rv-search-q');if(q)q.value=target.dataset.query||'';W.planSelection={sectionId:p.id,order:Number(target.dataset.order),query:target.dataset.query||''};onChange();return;}
    if (action === 'wv-zoom') {
      const step = Number(target.dataset.step);
      W.zoom = step ? WaveZoom.clampZoom(W.zoom + step) : 1;
      refresh();
      const sc = document.getElementById('rv-wave-scroll'), content = document.getElementById('rv-wave-content');
      if (sc && content) sc.scrollLeft = WaveZoom.scrollForTime((sel.start + sel.end) / 2, p.take.duration, content.scrollWidth, sc.clientWidth);
      return;
    }
    if (action === 'wv-cam-free') { const at=Number(target.dataset.start); W.blk[p.id]=null; return saveLayouts(p,(p.layouts||[]).map(l=>cameraByChoice(l)&&Math.abs(l.start-at)<.02?{...l,source:'auto',reason:'Falta imagen · espacio liberado'}:l),'Espacio libre: tócalo para buscar, elegir o pegar una foto'); }
    if (action === 'wv-lays') { W.lays = !W.lays; return refresh(); }
    if (action === 'wv-more') { W.more = !W.more; return refresh(); }
    if (action==='wv-del'&&target?.dataset.blkStart) { W.blk[p.id]=Number(target.dataset.blkStart); W.seg=null; }
    if (['wv-keep', 'wv-lay', 'wv-noimg', 'wv-split', 'wv-del', 'wv-blk-close', 'wv-crop', 'wv-nudge', 'wv-b-here', 'wv-mute', 'wv-other', 'wv-choose', 'wv-pick', 'wv-google'].includes(action)) return blockAction(p, action, target);
    if (action === 'wv-crop-img') return cropImage(target.dataset.image);
    if (action === 'wv-video') return videoClips(p);
    if(action==='wv-play-v')return togglePlay(true);
    if(action==='wv-pause')return togglePlay(false);
    if(action==='wv-stop'){if(v){v.pause();hideMeme();W.passed=new Set();W.lastSource=0;W.playSel=false;W.stopAt=null;v.currentTime=0;}return tick();}
    if (action === 'wv-del-cut') return deleteCut(target.dataset.cut);
    if(action==='wv-pp')return togglePlay(W.insert?!W.insert.playing:!!v?.paused);
    if (action === 'wv-comp') {
      W.comp = target.dataset.on === '1';
      document.getElementById('rv-stage')?.classList.toggle('comp', W.comp);
      for (const b of document.querySelectorAll('[data-dl="wv-comp"]')) b.classList.toggle('secondary', (b.dataset.on === '1') !== W.comp);
      W.seg = null; return tick();
    }
    if (action === 'wv-here') { if (v) { sel[target.dataset.which] = v.currentTime; if (sel.end < sel.start) [sel.start, sel.end] = [sel.end, sel.start]; refresh(); } return; }
    if (action === 'wv-try') return tryCut(target.dataset.cut);
    if (action === 'wv-play') { if (v) { W.playSel = true; v.currentTime = sel.start; v.play().catch(() => {}); } return; }
    if (action === 'wv-cut') {
      if (sel.end - sel.start < 0.08) return api.toast('Selecciona al menos 0,08 s con A y B', true);
      const cuts = [...(p.cuts || []), { start: sel.start, end: sel.end, reason: 'Corte manual', auto: false, enabled: true }];
      delete W.picked[p.id];
      return save(p, cuts, '✂ Cortado ' + (sel.end - sel.start).toFixed(2).replace('.', ',') + ' s (audio y video)');
    }
    if (action === 'wv-adjust') {
      if (sel.end - sel.start < 0.08) return api.toast('Selecciona al menos 0,08 s con A y B', true);
      const id = target.dataset.cut;
      const cuts = p.cuts.map(x => x.id === id ? { ...x, start: sel.start, end: sel.end, moved: true, enabled: true } : x);
      return save(p, cuts, '↔ Corte ajustado: ' + sel.start.toFixed(2).replace('.', ',') + '–' + sel.end.toFixed(2).replace('.', ',') + ' s');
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
      to.push(snapshot(p));
      const back = JSON.parse(from.pop());
      return commit(p, Array.isArray(back) ? { cuts: back } : back);
    }
    if (action === 'wv-silences') {
      (W.undo[p.id] ||= []).push(snapshot(p));
      S.project = await api.call('cuts.auto', { id: S.project.id, sectionId: p.id });
      onChange(); refresh();
      return api.toast('Silencios detectados y marcados en rojo');
    }
  }

  async function blockAction(p, action, target) {
    const b = pickedBlock(p);
    if (action === 'wv-blk-close' || !b) { delete W.blk[p.id]; return refresh(); }
    const list = segments(p).map(x => ({ ...x }));
    const i = list.findIndex(x => Math.abs(x.start - b.start) < 0.02), seg = list[i];
    if (action === 'wv-lay') {
      const to = target.dataset.to;
      Object.assign(seg, { layout: to, source: 'manual', filler: false, ...(target.dataset.side ? { side: target.dataset.side } : {}) });
      if (DirectLayout.usesImage(to) && !seg.imageId) {
        const near = new Set([list[i - 1]?.imageId, list[i + 1]?.imageId]);
        const image = (p.imageIds || []).map(imageOf).find(x => L.visualSelectable(x,S.project) && !near.has(x.id)) || (p.imageIds||[]).map(imageOf).find(x=>L.visualSelectable(x,S.project));
        if (!image) return api.toast('Esta parte no tiene fotos: añádelas en «Imágenes» o arrastra una a la pista', true);
        Object.assign(seg, { imageId: image.id, effect: seg.effect || 'in' });
      }
      if (to === 'A' || to === 'E') seg.punch = 1;
      return saveLayouts(p, list, 'Composición: ' + (target.getAttribute('aria-label') || LAY_NAME[to]));
    }
    if (action === 'wv-nudge') { const d = Number(target.dataset.d) || 0; return setBlockTime(p, b, target.dataset.edge === 'start' ? { start: b.start + d } : { end: b.end + d }); }
    if (action === 'wv-b-here') { const t = live()?.currentTime ?? 0; return setBlockTime(p, b, target.dataset.edge === 'start' ? { start: t } : { end: t }); }
    if (action === 'wv-crop') return cropBlock(p, b);
    const selectedImage=imageOf(seg?.imageId),planned=(W.imagePlans||[]).find(r=>r.sectionId===p.id)?.slots?.find(t=>t.imageId===selectedImage?.id);
    if (action === 'wv-keep') {
      if(!planned)return api.toast('Esta foto ya no corresponde a un intervalo',true);
      try{const r=await api.call('images.global.accept',{id:S.project.id,sectionId:p.id,order:planned.order});S.project=r.project;W.seg=null;onChange();refresh();api.toast('Foto confirmada');}catch(error){api.toast(error.message,true);}
      return;
    }
    if (action === 'wv-other'||(action==='wv-del'&&selectedImage&&selectedImage.kind!=='video'&&!selectedImage.source?.stat&&!selectedImage.source?.graphic&&(selectedImage.source?.slotOrigin==='verified-search'||planned))) {
      const img=selectedImage;
      if(W.visualReplacing)return;
      W.visualReplacing=true;togglePlay(false);if(target){target.disabled=true;target.textContent=img.source?.recreation?'Creando…':'Buscando…';}
      try {
        const r=await api.call('images.global.reject',{id:S.project.id,sectionId:p.id,order:planned?.order??null,imageId:img.id,reason:document.getElementById('wv-reject-reason')?.value||'otra'});
        S.project=r.project;W.seg=null;onChange();refresh();api.toast(r.cached?'Imagen reemplazada al instante · '+r.report.alternatives+' alternativas listas':r.createdTotal?'Ilustración nueva colocada':'Búsqueda actualizada: '+r.report.review+' por revisar · '+r.report.pending+' pendientes');
      }catch(error){api.toast(error.message,true);}
      finally{W.visualReplacing=false;if(target)target.disabled=false;}
      return;
    }
    if (action === 'wv-choose') { W.pick = W.pick === b.autoId ? null : b.autoId; return refresh(); }
    if (action === 'wv-pick') {
      target.disabled = true; target.classList.add('busy');
      try {
        const r = await api.call('images.pick', { id: S.project.id, sectionId: p.id, autoId: b.autoId, index: Number(target.dataset.i) });
        S.project = r.project; W.seg = null; onChange(); refresh();
        return api.toast(r.small ? '⚠ Foto puesta, pero es pequeña' : '🖼 Foto elegida');
      } catch (error) { target.disabled = false; target.classList.remove('busy'); return api.toast(error.message, true); }
    }
    if (action === 'wv-google') {
      try { const r = await api.call('images.google', { id: S.project.id, sectionId: p.id, autoId: b.autoId }); return api.toast('🌐 Google: «' + r.query + '». Abre la foto en grande, clic derecho → «Usar esta foto en este momento»'); }
      catch (error) { return api.toast(error.message, true); }
    }
    if (action === 'wv-mute') return saveLayouts(p, (p.layouts || []).map(l => Math.abs(l.start - b.start) < 0.01 ? { ...l, mute: !b.mute } : l), b.mute ? '🔊 Efecto con sonido' : '🔇 Efecto sin sonido');
    if (action === 'wv-noimg') { Object.assign(seg, { imageId: null, layout: 'A', source: 'manual', autoId:null,reason:'Solo cámara elegido por el usuario' }); return saveLayouts(p, list, 'Imagen quitada: se ve solo al presentador'); }
    if (action === 'wv-split') {
      const t = live()?.currentTime ?? (seg.start + seg.end) / 2;
      if (t - seg.start < MIN || seg.end - t < MIN) return api.toast('Pon el cursor dentro del bloque, a más de 0,5 s de sus bordes', true);
      list.splice(i, 1, { ...seg, end: t, filler: false, source: 'manual' }, { ...seg, start: t, id: undefined, filler: false, source: 'manual' });
      W.blk[p.id] = t;
      return saveLayouts(p, list, 'Bloque partido en ' + dec(t));
    }
    if (action === 'wv-del') {const removed=seg.imageId;list.splice(i,1);delete W.blk[p.id];const keep=clean(list);return save(p,{layouts:keep,imageIds:removed&&!keep.some(l=>l.imageId===removed)?p.imageIds.filter(id=>id!==removed):p.imageIds},'Foto quitada. Intervalo liberado para una nueva imagen');}
  }

  /** Recorta la foto o clip de un bloque. Si su forma cambia de familia, se elige composición nueva. */
  async function cropBlock(p, b) {
    const image = imageOf(b.imageId);
    if (!image) return;
    const r = await window.DirectCrop.open({ src: D().fileUrl(image.file), video: isClip(image) ? D().fileUrl(image.clip) : '', width: image.width, height: image.height, crop: b.crop || image.crop, layout: b.layout, title: 'Recortar ' + (isClip(image) ? 'el clip' : 'la foto') + ' de este momento' });
    if (!r) return;
    const list = (p.layouts || []).map(l => Math.abs(l.start - b.start) < 0.01 ? { ...l, crop: r.crop, layout: r.layout || l.layout, source: 'manual' } : l);
    // El primer recorte de una foto queda también como el suyo por defecto.
    if (!image.crop) S.project = await api.call('image.crop', { id: S.project.id, imageId: image.id, crop: r.crop }).catch(() => S.project);
    return saveLayouts(p, list, '✂ Recorte ' + L.FAMILY_NAMES[r.family].toLowerCase() + ' · ' + L.NAMES[r.layout || b.layout]);
  }
  /** Recorte por defecto de una foto de la bandeja (lo usan los bloques que no tienen uno propio). */
  async function cropImage(imageId) {
    const image = imageOf(imageId);
    if (!image) return;
    const r = await window.DirectCrop.open({ src: D().fileUrl(image.file), video: isClip(image) ? D().fileUrl(image.clip) : '', width: image.width, height: image.height, crop: image.crop, title: 'Recortar «' + (image.name || 'Imagen') + '»' });
    if (!r) return;
    try {
      S.project = await api.call('image.crop', { id: S.project.id, imageId, crop: r.crop });
      // Los bloques que usan esta foto sin recorte propio y quedaron en otra familia pasan a la primera composición de la nueva.
      const p = part(), first = L.FAMILIES[r.family][0];
      const stale = (p.layouts || []).filter(l => l.imageId === imageId && !l.crop && L.familyOfLayout(l.layout) && L.familyOfLayout(l.layout) !== r.family);
      if (stale.length) {
        await saveLayouts(p, p.layouts.map(l => stale.includes(l) ? { ...l, layout: first } : l), '✂ Nueva forma ' + L.FAMILY_NAMES[r.family].toLowerCase() + ': elige composición en el bloque');
        W.blk[p.id] = stale[0].start;
        return refresh();
      }
      onChange(); refresh();
      api.toast('✂ Recorte guardado · forma ' + L.FAMILY_NAMES[r.family].toLowerCase());
    } catch (error) { api.toast(error.message, true); }
  }
  /** Clips de un video: tramos de hasta 4 s, sin sonido, a la bandeja de esta parte. */
  async function videoClips(p) {
    let source;
    try { source = await api.call('video.import', { id: S.project.id }); } catch (error) { return api.toast(error.message, true); }
    if (!source) return;
    const n = await window.DirectCrop.clips({ url: source.url, duration: source.duration, name: source.name, onAdd: async (start, end) => {
      const r = await api.call('video.clip', { id: S.project.id, sectionId: p.id, source: source.source, start, end, name: source.name });
      S.project = r.project; onChange(); refresh();
    } });
    if (n) api.toast('🎞 ' + n + (n === 1 ? ' clip en la bandeja' : ' clips en la bandeja') + ': arrástralos a la pista');
  }

  /** Escuchar cómo queda un corte: 1,5 s antes y después (si está activo, se salta). */
  function tryCut(id) {
    const p = part(), v = live(), c = p?.cuts.find(x => x.id === id);
    if (!c || !v) return;
    W.playSel = false; W.picked[p.id] = c.id;
    v.currentTime = Math.max(0, c.start - 1.5);
    W.stopAt = Math.min(p.take.duration, c.end + 1.5);
    v.play().catch(() => {});
    refresh();
  }

  /** Eliminar un corte que está mal. Uno automático queda marcado como borrado para que no vuelva al detectar otra vez. */
  function deleteCut(id) {
    const p = part(), c = p?.cuts.find(x => x.id === id);
    if (!c) return;
    delete W.picked[p.id];
    const cuts = c.auto ? p.cuts.map(x => x.id === id ? { ...x, enabled: false, deleted: true } : x) : p.cuts.filter(x => x.id !== id);
    return save(p, cuts, '🗑 Corte eliminado (puedes deshacerlo)');
  }
  // Supr / Retroceso: quitar la foto elegida de la pista.
  document.addEventListener('keydown', e => {
    if (!['Delete', 'Backspace'].includes(e.key) || !part() || e.target?.closest?.('input, textarea, select') || !document.getElementById('rv-wave')) return;
    const p = part(), b = pickedBlock(p);
    if (!b || b.filler || b.layout === 'A' || S.rvStep !== 'imagenes') return;
    e.preventDefault();
    blockAction(p, 'wv-del');
  });
  // Barra espaciadora: reproducir o pausar el video en vivo (fuera de los campos de texto).
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || !live() || !part() || e.target?.closest?.('input, textarea, select, button')) return;
    e.preventDefault();
    const v = live();
    togglePlay(W.insert?!W.insert.playing:v.paused);
  });

  window.DirectWave = { setImagePlan:plan=>{W.imagePlans=plan;W.seg=null;refresh();}, bottom, trayHtml: (p, state) => { if (state) S = state; return trayHtml(p); }, deleteCut, tryCut, html, mount, refresh, handles, click, setBlockTime, saveLayouts, state: W, setCatalog, changeStep, seekMeme, pause:()=>togglePlay(false), seekOutput };
})();
