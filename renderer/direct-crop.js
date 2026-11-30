/**
 * Videos largos directos · recorte manual de fotos y clips, y selector de clips de video.
 *
 * Recorte: marco libre que se mueve y se estira por sus 4 esquinas, con atajos
 * 1:1, 16:9 y 9:16. La forma del recorte decide la familia (cuadrada,
 * horizontal o vertical) y, si cambia de familia, se pide elegir una de sus 3
 * composiciones. La imagen nunca se deforma ni se recorta sola.
 *
 * Clips: se elige un video, se marcan tramos de hasta 4 s (siempre sin sonido)
 * y se pueden sacar varios del mismo video.
 */
(() => {
  const L = window.DirectLayout;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const RATIOS = [['free', 'Libre', 0], ['1:1', '1:1', 1], ['16:9', '16:9', 16 / 9], ['9:16', '9:16 (TikTok)', 9 / 16]];
  const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');

  function modal(inner, cls) {
    document.getElementById('dc-modal')?.remove();
    document.body.insertAdjacentHTML('beforeend', '<div id="dc-modal" class="dc-modal ' + cls + '" role="dialog" aria-modal="true"><div class="dc-card">' + inner + '</div></div>');
    return document.getElementById('dc-modal');
  }

  /**
   * Abre el recorte. `width`/`height` son los píxeles reales de la foto o clip.
   * `layout`: composición actual del bloque (si se recorta desde un bloque).
   * Devuelve { crop, layout } o null si se cancela.
   */
  function open({ src, video = '', width, height, crop = null, layout = null, title = 'Recortar' }) {
    return new Promise(resolve => {
      let c = { ...L.cropOf(crop) }, ratio = 0, chosen = null;
      const iw = Math.max(1, width), ih = Math.max(1, height);
      const el = modal('<h3>✂ ' + esc(title) + '</h3><p class="dc-help">Mueve el marco y estíralo por las esquinas. La forma decide la composición.</p>' +
        '<div class="dc-ratios">' + RATIOS.map(([k, t]) => '<button type="button" class="secondary" data-r="' + k + '">' + t + '</button>').join('') + '<button type="button" class="secondary" data-r="full">Imagen completa</button></div>' +
        '<div class="dc-area" id="dc-area">' + (video ? '<video src="' + esc(video) + '" muted autoplay loop playsinline></video>' : '<img src="' + esc(src) + '" alt="" draggable="false">') +
        '<div class="dc-frame" id="dc-frame">' + ['nw', 'ne', 'sw', 'se'].map(k => '<span class="dc-h dc-' + k + '" data-h="' + k + '"></span>').join('') + '</div></div>' +
        '<p class="dc-info" id="dc-info"></p><div class="dc-comps" id="dc-comps"></div>' +
        '<div class="row dc-actions"><button type="button" class="secondary" data-x="cancel">Cancelar</button><button type="button" data-x="ok" id="dc-ok">Aplicar recorte</button></div>', 'dc-crop');
      const area = el.querySelector('#dc-area'), frame = el.querySelector('#dc-frame');
      const media = area.querySelector('img,video');
      // El área tiene la proporción de la foto, así las coordenadas 0–1 son directas.
      const maxW = Math.min(940, window.innerWidth * 0.9), maxH = window.innerHeight * 0.6;
      const k = Math.min(maxW / iw, maxH / ih);
      Object.assign(area.style, { width: Math.round(iw * k) + 'px', height: Math.round(ih * k) + 'px' });
      const fam = () => L.familyOf(L.cropRatio(iw, ih, c));
      const needsChoice = () => layout && L.familyOfLayout(layout) && L.familyOfLayout(layout) !== fam();
      function draw() {
        Object.assign(frame.style, { left: 100 * c.x + '%', top: 100 * c.y + '%', width: 100 * c.w + '%', height: 100 * c.h + '%' });
        const f = fam(), px = Math.round(iw * c.w) + ' × ' + Math.round(ih * c.h) + ' px';
        el.querySelector('#dc-info').innerHTML = 'Forma: <b>' + L.FAMILY_NAMES[f] + '</b> · ' + px + (Math.round(iw * c.w) < 500 ? ' · <span class="warn">⚠ poca resolución</span>' : '');
        for (const b of el.querySelectorAll('[data-r]')) b.classList.toggle('active', b.dataset.r === (RATIOS.find(r => r[2] === ratio)?.[0] || 'free'));
        // Si cambia de familia, se pide una de sus 3 composiciones (también al recortar desde la bandeja).
        const comps = el.querySelector('#dc-comps');
        const ask = needsChoice() || (layout === null ? false : !L.familyOfLayout(layout));
        if (ask) {
          if (chosen && L.familyOfLayout(chosen) !== f) chosen = null;
          comps.innerHTML = '<span>Nueva forma: elige composición</span>' + L.FAMILIES[f].map(k => '<button type="button" class="' + (chosen === k ? '' : 'secondary') + '" data-comp="' + k + '">' + esc(L.NAMES[k]) + '</button>').join('');
        } else { comps.innerHTML = ''; chosen = null; }
        el.querySelector('#dc-ok').disabled = ask && !chosen;
      }
      /** Ajusta el marco a una proporción (en píxeles reales) dentro de la foto. */
      function setRatio(r) {
        ratio = r;
        if (!r) return draw();
        const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        let w = c.w, h = (w * iw) / r / ih;
        if (h > 1) { h = 1; w = (h * ih * r) / iw; }
        if (w > 1) { w = 1; h = (w * iw) / r / ih; }
        c = { w, h, x: Math.min(1 - w, Math.max(0, cx - w / 2)), y: Math.min(1 - h, Math.max(0, cy - h / 2)) };
        draw();
      }
      let drag = null;
      area.addEventListener('pointerdown', e => {
        const rect = area.getBoundingClientRect();
        const h = e.target.dataset?.h;
        if (!h && !e.target.closest('#dc-frame')) return;
        e.preventDefault();
        area.setPointerCapture?.(e.pointerId);
        drag = { h, x: e.clientX, y: e.clientY, c: { ...c }, rw: rect.width, rh: rect.height };
      });
      area.addEventListener('pointermove', e => {
        if (!drag) return;
        const dx = (e.clientX - drag.x) / drag.rw, dy = (e.clientY - drag.y) / drag.rh, o = drag.c, MINS = 0.05;
        if (!drag.h) { c = { ...o, x: Math.min(1 - o.w, Math.max(0, o.x + dx)), y: Math.min(1 - o.h, Math.max(0, o.y + dy)) }; return draw(); }
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (drag.h.includes('w')) x0 = Math.min(x1 - MINS, Math.max(0, o.x + dx)); else x1 = Math.max(x0 + MINS, Math.min(1, x1 + dx));
        if (drag.h.includes('n')) y0 = Math.min(y1 - MINS, Math.max(0, o.y + dy)); else y1 = Math.max(y0 + MINS, Math.min(1, y1 + dy));
        if (ratio) {
          // Con proporción fija manda el ancho; el alto se ajusta (sin salirse).
          let h = ((x1 - x0) * iw) / ratio / ih;
          if (drag.h.includes('n')) { y0 = y1 - h; if (y0 < 0) { y0 = 0; h = y1; } } else { y1 = y0 + h; if (y1 > 1) { y1 = 1; h = 1 - y0; } }
          const w = (h * ih * ratio) / iw;
          if (drag.h.includes('w')) x0 = x1 - w; else x1 = x0 + w;
        }
        c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        draw();
      });
      area.addEventListener('pointerup', () => { drag = null; });
      el.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.r === 'full') { ratio = 0; c = { x: 0, y: 0, w: 1, h: 1 }; return draw(); }
        if (b.dataset.r) return setRatio(RATIOS.find(r => r[0] === b.dataset.r)[2]);
        if (b.dataset.comp) { chosen = b.dataset.comp; return draw(); }
        if (b.dataset.x === 'cancel') { el.remove(); return resolve(null); }
        if (b.dataset.x === 'ok') { el.remove(); return resolve({ crop: L.cropOf(c), layout: chosen || layout, family: fam() }); }
      });
      el.addEventListener('keydown', e => { if (e.key === 'Escape') { el.remove(); resolve(null); } });
      media.addEventListener?.('load', draw);
      draw();
    });
  }

  /**
   * Selector de clips de un video: tramos de hasta 4 s, sin sonido. `onAdd(start, end)`
   * se llama por cada clip (puede devolver una promesa). Se cierra con «Listo».
   */
  function clips({ url, duration, name = 'Video', onAdd }) {
    const MAX = 4;
    return new Promise(resolve => {
      let a = 0, b = Math.min(MAX, duration), count = 0;
      const el = modal('<h3>🎞 Clips de «' + esc(name) + '»</h3><p class="dc-help">Marca tramos de hasta 4 segundos. Van siempre <b>sin sonido</b>. Puedes sacar varios del mismo video.</p>' +
        '<video id="dc-v" src="' + esc(url) + '" muted playsinline controls></video>' +
        '<div class="row wrap dc-clip-row"><label>Inicio <input id="dc-a" type="number" step=".1" min="0"></label><button type="button" class="secondary" data-c="a">⤓ Inicio aquí</button>' +
        '<label>Fin <input id="dc-b" type="number" step=".1" min="0"></label><button type="button" class="secondary" data-c="b">⤓ Fin aquí</button>' +
        '<span id="dc-len"></span><button type="button" class="secondary" data-c="play">▶ Ver el clip</button></div>' +
        '<p class="dc-info" id="dc-clip-info"></p>' +
        '<div class="row dc-actions"><button type="button" class="secondary" data-c="done">Listo</button><button type="button" data-c="add" id="dc-add">＋ Añadir clip</button></div>', 'dc-clips');
      const v = el.querySelector('#dc-v'), ia = el.querySelector('#dc-a'), ib = el.querySelector('#dc-b');
      v.muted = true; v.volume = 0;
      let stopAt = null;
      v.addEventListener('timeupdate', () => { if (stopAt !== null && v.currentTime >= stopAt) { v.pause(); stopAt = null; } });
      function fix(which) {
        a = Math.max(0, Math.min(a, duration - 0.3));
        if (which === 'a') b = Math.min(duration, Math.max(a + 0.3, Math.min(b, a + MAX)));
        else { b = Math.min(duration, Math.max(0.3, b)); a = Math.max(0, Math.min(a, b - 0.3)); if (b - a > MAX) a = b - MAX; }
        ia.value = a.toFixed(1); ib.value = b.toFixed(1);
        el.querySelector('#dc-len').textContent = s1(b - a) + ' s' + (b - a >= MAX - 0.01 ? ' (máximo)' : '');
      }
      ia.addEventListener('change', () => { a = Number(ia.value) || 0; fix('a'); });
      ib.addEventListener('change', () => { b = Number(ib.value) || 0; fix('b'); });
      el.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-c]');
        if (!btn) return;
        const k = btn.dataset.c;
        if (k === 'a') { a = v.currentTime; fix('a'); }
        if (k === 'b') { b = v.currentTime; fix('b'); }
        if (k === 'play') { v.currentTime = a; stopAt = b; v.play().catch(() => {}); }
        if (k === 'done') { el.remove(); resolve(count); }
        if (k === 'add') {
          btn.disabled = true; btn.textContent = 'Sacando clip…';
          try {
            await onAdd(a, b);
            count++;
            el.querySelector('#dc-clip-info').textContent = '✓ ' + count + (count === 1 ? ' clip añadido' : ' clips añadidos') + ' a la bandeja (último: ' + s1(a) + '–' + s1(b) + ' s).';
            const len = b - a; a = Math.min(duration - 0.3, b); b = Math.min(duration, a + len); fix('a');
            v.currentTime = a;
          } catch (error) { el.querySelector('#dc-clip-info').textContent = '⚠ ' + error.message; }
          btn.disabled = false; btn.textContent = '＋ Añadir clip';
        }
      });
      fix('a');
    });
  }

  window.DirectCrop = { open, clips };
})();
