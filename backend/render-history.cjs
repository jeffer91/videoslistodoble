'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const store = require('./store.cjs');
const direct = require('./direct-store.cjs');

const file = (root, id) => path.join(direct.projectDir(root, id), 'Historial de renderizados.json');
function read(root, id) {
  const name = file(root, id);
  if (!fs.existsSync(name)) return [];
  const rows = store.readJSON(name);
  if (!Array.isArray(rows)) throw Error('Historial de renderizados inválido');
  return rows;
}
function save(root, id, row) {
  const rows = read(root, id).filter(r => r.id !== row.id);
  const next = [row, ...rows].slice(0, 50);
  store.atomic(file(root, id), next);
  return next;
}
function list(root, id, activeId = null) {
  let rows = read(root, id), changed = false;
  rows = rows.map(r => {
    if (r.status !== 'running' || r.id === activeId) return r;
    changed = true;
    return { ...r, status: 'interrupted', endedAt: r.updatedAt || r.startedAt, error: 'La aplicación se cerró o perdió la ejecución antes de confirmar el MP4.' };
  });
  if (changed) store.atomic(file(root, id), rows);
  return rows;
}
function dismiss(root, id, jobId, activeId) {
  const row = list(root, id, activeId).find(r => r.id === jobId);
  if (!row || row.status === 'running') return list(root, id, activeId);
  const rows = read(root, id).map(r => r.id === jobId ? { ...r, dismissed: true } : r);
  store.atomic(file(root, id), rows);
  return rows;
}
// Un porcentaje de trabajo ponderado (no una promesa de tiempo exacto).
// Se suaviza con el ritmo reciente; no se calcula mientras faltan muestras.
function createMetrics(now = Date.now) {
  const start = now();
  let last = start, pct = 0, key = '', stage = '', samples = [{ at: start, pct: 0 }], frames = [], speed = null, eta = null, sectionStart=null, sectionPct=0, sectionKeys=new Set(), modeled=false, phaseStart=null, phaseFraction=0, etaScope='total';
  return {
    update(detail) {
      const t = now();
      const identity = String(detail.progressKey || detail.message || '');
      const nextStage=detail.stage||'';
      const phase=['join','audio-prepare','audio','mux'].includes(nextStage);
      if(nextStage!==stage){
        eta=null;speed=null;frames=[];samples=[{at:t,pct}];
        phaseStart=t;phaseFraction=0;etaScope=phase&&nextStage!=='mux'?'phase':'total';
      }
      // Tras un fallo de GPU comienza otro montaje; no extrapolar el ritmo anterior.
      if (detail.stage==='prepare' && detail.retrying) { pct=0; samples=[{at:t,pct:0}]; frames=[]; speed=null; eta=null;sectionStart=null;sectionPct=0;sectionKeys.clear(); }
      const next = Math.max(pct, Math.min(99.9, Number(detail.workPercent ?? detail.percent) || 0));
      if (Number.isFinite(detail.totalFrames) && detail.stage==='video') modeled=true;
      if (detail.sampleKind==='section' && !detail.cacheHit) {
        if(sectionStart===null){sectionStart=t;sectionPct=pct;samples=[{at:t,pct}];eta=null;}
        sectionKeys.add(identity);
      }
      if (next > pct + 0.00001 || identity !== key || detail.stage !== stage) last = t;
      if (phase) {
        const value=Number(detail.phaseFraction);
        if(Number.isFinite(value)&&value>phaseFraction){
          phaseFraction=Math.min(1,value);last=t;
          const elapsed=(t-phaseStart)/1000;
          if(elapsed>=8&&phaseFraction>=0.08){
            const estimate=elapsed*(1-phaseFraction)/phaseFraction;
            eta=eta===null?estimate:eta*.7+estimate*.3;
          }
        }
        pct=next;
        if(nextStage==='audio-prepare')eta=null;
      } else if (next > pct + 0.00001) {
        pct = next;
        samples.push({ at: t, pct });
        while (samples.length > 2 && samples[1].at < t - 90000) samples.shift();
        const first = samples[0], span = (t - first.at) / 1000, delta = pct - first.pct;
        const stable = modeled ? sectionStart!==null && t-sectionStart>=60000 && sectionKeys.size>=3 && pct-sectionPct>=3 : t-start>=15000 && pct>=2;
        if (stable && span>=5 && delta>=0.2) {
          const overall=modeled?(t-sectionStart)/1000/Math.max(.1,pct-sectionPct):(t-start)/1000/pct;
          const estimate = (100 - pct) * (0.65 * span / delta + 0.35 * overall);
          eta = eta === null ? estimate : 0.8 * eta + 0.2 * estimate;
        }
        if(modeled&&detail.stage==='video'&&!stable)eta=null;
      }
      if (detail.cacheHit) { frames = []; speed = null; }
      else if (Number.isFinite(detail.renderedFrames)) {
        const n = detail.renderedFrames;
        if (frames.length && n < frames.at(-1).n) frames = [];
        if (!frames.length || n > frames.at(-1).n) frames.push({ at: t, n });
        while (frames.length > 2 && frames[1].at < t - 20000) frames.shift();
        const first = frames[0], end = frames.at(-1);
        if (end && first && end.at - first.at >= 1000 && end.n > first.n) speed = (end.n - first.n) / ((end.at - first.at) / 1000) / 30;
      } else if (detail.stage !== stage) {
        speed = null; frames = [];
      }
      key = identity; stage = detail.stage || '';
      return this.snapshot();
    },
    snapshot() {
      const t = now();
      return { elapsedSeconds: Math.max(0, Math.floor((t - start) / 1000)), lastAdvanceSeconds: Math.max(0, Math.floor((t - last) / 1000)),
        etaSeconds: eta === null ? null : Math.max(1, Math.round(eta)), etaScope, speed: speed === null ? null : Math.round(speed * 100) / 100, percent: Math.floor(pct) };
    }
  };
}

function begin(root, id, { title, format, emit = () => {}, now = Date.now }) {
  const metrics = createMetrics(now);
  const date = () => new Date(now()).toISOString();
  list(root, id);
  let row = { id: randomUUID(), projectId: id, title, format, status: 'running', startedAt: date(), updatedAt: date(), message: 'Preparando exportación', percent: 0, elapsedSeconds: 0, dismissed: false, files: [] };
  save(root, id, row);
  let lastSaved = now(), closed = false;
  function checkpoint(force = false) {
    if (closed || (!force && now() - lastSaved < 10000)) return;
    row = { ...row, ...metrics.snapshot(), updatedAt: date() };
    try { save(root, id, row); lastSaved = now(); } catch (e) { console.error('Historial de renderizado:', e.message); }
  }
  const timer = setInterval(() => checkpoint(), 1000);
  timer.unref?.();
  return {
    id: row.id,
    update(detail) {
      if (closed) return;
      const data = metrics.update(detail);
      row = { ...row, ...data, stage: detail.stage || row.stage, message: detail.message || row.message, engine: detail.engine || row.engine, diagnostics:detail.diagnostics || row.diagnostics };
      checkpoint();
      emit({ ...detail, ...data, jobId: row.id });
    },
    finish(status, { files = [], error = '' } = {}) {
      if (closed) return row;
      clearInterval(timer); closed = true;
      row = { ...row, ...metrics.snapshot(), status, files, error: String(error).slice(0, 2000), endedAt: date(), updatedAt: date(), percent: status === 'completed' ? 100 : metrics.snapshot().percent };
      save(root, id, row);
      return row;
    }
  };
}
module.exports = { list, dismiss, begin, createMetrics };
