'use strict';
/**
 * Cerebro del editor: aprende de tus correcciones y de la retención de tus videos (en tu PC).
 *
 *  - Fuentes: qué sitios eliges y cuáles cambias («🔄 Otra», «🖼 Elegir», borrar).
 *  - Efectos: cuáles dejas y cuáles cambias.
 *  - Duración de las fotos y ritmo (cada cuántos segundos algo nuevo).
 *  - Retención de YouTube: en qué tipo de momento se va la gente → ajusta el ritmo.
 *  - Banco de fotos verificadas por jugador y época: lo que apruebas sirve para tus próximos videos.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const domainOf = url => { try { return new URL(url).hostname.replace(/^www\./, '').split('.').slice(-2).join('.'); } catch { return ''; } };

function create(root) {
  const dir = path.join(root, 'Recursos', 'Directos');
  const file = path.join(dir, 'cerebro.json');
  const bankDir = path.join(dir, 'Banco');
  const blank = () => ({ version: 1, domains: {}, effects: {}, lengths: [], rhythm: 5, events: 0, retention: { checked: {}, drops: { foto: 0, camara: 0, opinion: 0, quieto: 0 } }, bank: [] });
  const read = () => { try { return { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return blank(); } };
  const write = b => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(b)); };

  /** Un evento de edición: {type: 'pick'|'reject'|'keep'|'effect'|'length', url?, effect?, from?, to?, length?} */
  function record(e) {
    const b = read();
    const d = e.url ? domainOf(e.url) : null;
    const dom = k => (b.domains[k] ||= { chosen: 0, rejected: 0 });
    if (d && (e.type === 'pick' || e.type === 'keep')) dom(d).chosen += e.type === 'pick' ? 2 : 1;
    if (d && e.type === 'reject') dom(d).rejected += 1;
    const fx = k => (b.effects[k] ||= { kept: 0, changed: 0 });
    if (e.type === 'effect' && e.from) { fx(e.from).changed += 1; if (e.to) fx(e.to).kept += 1; }
    if (e.type === 'keep' && e.effect) fx(e.effect).kept += 1;
    if (e.type === 'length' && e.length > 0.5 && e.length < 30) { b.lengths.push(+e.length.toFixed(2)); if (b.lengths.length > 300) b.lengths.splice(0, b.lengths.length - 300); }
    b.events += 1;
    write(b);
    return b;
  }

  /** Puntos extra de una foto según lo que has elegido antes de ese sitio (−3 … +3). */
  function sourceBonus(url) {
    const s = read().domains[domainOf(url)];
    if (!s) return 0;
    return Math.max(-3, Math.min(3, Math.round((s.chosen - 1.5 * s.rejected) / 2)));
  }
  /** Peso de un efecto (los que siempre cambias salen menos). */
  function effectWeight(effect) {
    const s = read().effects[effect];
    if (!s) return 1;
    return Math.max(0.15, Math.min(2, (1 + s.kept) / (1 + s.changed * 1.5)));
  }
  /** Duración que prefieres para cada foto (mediana de lo que dejas), entre 3,5 y 8 s. */
  function photoLength() {
    const l = [...read().lengths].sort((a, b) => a - b);
    return l.length >= 6 ? Math.max(3.5, Math.min(8, l[Math.floor(l.length / 2)])) : 6;
  }
  /** Cada cuántos segundos algo nuevo (aprende de la retención). */
  function categoryRhythm(profile){
    const reports=Object.values(read().retention.reports||{}).filter(r=>r.profile===profile&&r.views>=100);
    if(reports.length<3)return 5;
    const total=(key,field)=>reports.reduce((n,r)=>n+(r.buckets[key]?.[field]||0),0);
    if(total('camara','seconds')<30||total('foto','seconds')<30)return 5;
    return total('camara','drop')/total('camara','seconds')>1.35*total('foto','drop')/total('foto','seconds')?4.5:5;
  }
  const rhythm = profile => profile&&profile!=='auto'?categoryRhythm(profile):read().rhythm||5;

  /**
   * Retención de un video publicado: `curve` = [[ratio 0-1, audienceWatchRatio]], `timeline` = tramos
   * del video con su tipo ({start,end,type}). Donde la curva cae fuerte, suma al tipo que había.
   */
  function learnRetention(videoId,curve,timeline,duration,views=null,profile='auto'){
    const b=read();
    if(!curve?.length||!timeline?.length||!(duration>0))return b;
    b.retention.reports||={};
    b.retention.reports[videoId]={views,duration,profile,hook:curve.filter(x=>x[0]*duration<=30).at(-1)?.[1]??null,buckets:require('./direct-retention.cjs').measure(curve,timeline,duration),checkedAt:new Date().toISOString()};
    b.retention.checked[videoId]=new Date().toISOString();
    // Repetir la consulta reemplaza la medición. No adaptar ritmo con muestras pequeñas.
    const samples=Object.values(b.retention.reports).filter(x=>x.views>=100);
    if(samples.length>=3){
      const sum=k=>samples.reduce((a,r)=>a+(r.buckets[k]?.drop||0),0),secs=k=>samples.reduce((a,r)=>a+(r.buckets[k]?.seconds||0),0);
      const camera=sum('camara')/Math.max(1,secs('camara')),photo=sum('foto')/Math.max(1,secs('foto'));
      if(secs('camara')>=30&&secs('foto')>=30)b.rhythm=camera>photo*1.35?4.5:5;
    }
    write(b);return b;
  }

  // ── Banco de fotos verificadas ─────────────────────────────────────────
  /** Guarda una foto aprobada para esa persona/época (copia del archivo). */
  function bankAdd({ who, club, year, role, buffer, source = {} }) {
    if (!who || !buffer?.length) return null;
    const b = read();
    const hash = createHash('sha1').update(buffer).digest('hex').slice(0, 20);
    if (b.bank.some(x => x.hash === hash)) return null;
    fs.mkdirSync(bankDir, { recursive: true });
    const name = hash + '.jpg';
    fs.writeFileSync(path.join(bankDir, name), buffer);
    b.bank.push({ who: plain(who), whoName: who, club: club || null, year: year || null, role: role || null, file: name, hash, url: source.url || '', title: source.title || '', added: new Date().toISOString() });
    if (b.bank.length > 3000) b.bank.splice(0, b.bank.length - 3000);
    write(b);
    return name;
  }
  /** Fotos del banco para un momento (misma persona; mejor si coincide club, año ±2 y rol). */
  function bankFind({ who, club, year, role, from, to }) {
    const w = plain(who), sur = w.split(' ').at(-1);
    if (!sur) return [];
    return read().bank.filter(x => x.who === w || (sur.length > 3 && x.who.split(' ').at(-1) === sur && x.who.split(' ')[0] === w.split(' ')[0]))
      .map(x => {
        let s = 0;
        if (club && (!x.club || !plain(x.club).includes(plain(club).split(' ')[0]))) return {...x,score:-99};
        if (year && (!x.year || Math.abs(x.year-year)>1)) return {...x,score:-99};
        if (role && x.role && role!==x.role) return {...x,score:-99};
        if (club && x.club && plain(x.club).includes(plain(club).split(' ')[0])) s += 3;
        const y = year || (from && to ? (from + to) / 2 : from);
        if (y && x.year) s += Math.abs(x.year - y) <= 2 ? 3 : (from && to && x.year >= from - 1 && x.year <= to + 1) ? 3 : -4;
        if (role && x.role && role !== x.role) s -= 4;
        return { ...x, score: s, path: path.join(bankDir, x.file) };
      }).filter(x => x.score >= 0 && fs.existsSync(x.path)).sort((a, b) => b.score - a.score);
  }

  // ── Ejemplos de tu estilo: secciones aprobadas (qué pusiste en cada frase) para que el orquestador imite ──
  function addExample({ title, lines, items }) {
    const b = read();
    b.examples ||= [];
    const text = lines.map(l => '[' + l.start.toFixed(1) + '] ' + l.text).join(' ').slice(0, 900);
    b.examples = b.examples.filter(e => e.title !== title).concat([{ title, text, items: items.slice(0, 14), added: new Date().toISOString() }]).slice(-30);
    write(b);
  }
  function examplesFor(text, n = 2) {
    const w = new Set(plain(text).split(' ').filter(x => x.length > 4));
    return (read().examples || []).map(e => ({ e, s: plain(e.text).split(' ').filter(x => w.has(x)).length })).sort((a, b) => b.s - a.s).slice(0, n)
      .map(({ e }) => '«' + e.title + '»: ' + e.text.slice(0, 400) + ' → ' + e.items.map(i => '[' + i.start.toFixed(1) + '] ' + i.kind + (i.what ? ' ' + i.what : '')).join(', '));
  }
  /** Preferencias aprendidas en una línea (para el orquestador). */
  function prefs(profile) {
    const b = read();
    const fx = Object.entries(b.effects).filter(([, x]) => x.changed > x.kept + 1).map(([k]) => k);
    const fav = Object.entries(b.domains).filter(([, x]) => x.chosen >= 3).map(([k]) => k).slice(0, 5);
    return ['algo nuevo cada ' + rhythm(profile) + ' s', 'fotos de ~' + photoLength() + ' s', fx.length ? 'evita los efectos ' + fx.join(', ') : '', fav.length ? 'fuentes preferidas: ' + fav.join(', ') : ''].filter(Boolean).join('; ');
  }

  function channelCategories(rows=[]){
    const P=require('../renderer/direct-profiles.js'),b=read(),reports=b.retention.reports||{},out={};
    const seen=new Set();
    for(const r of rows){const id=r.externalId||r.id;if(!id||seen.has(id))continue;seen.add(id);const profile=reports[id]?.profile&&reports[id].profile!=='auto'?reports[id].profile:P.detect(r.title);
      const x=out[profile]||={profile,name:P.profiles[profile]?.name||profile,videos:0,measured:0,views:0,retentionSum:0,retentionN:0,ctrSum:0,ctrN:0,hookSum:0,hookN:0,visualVideos:0,rhythm:rhythm(profile)};
      x.videos++;const m=r.metrics||{};if(m.views!=null&&Number.isFinite(Number(m.views)))x.views+=Number(m.views);
      const retention=m.retention??m.averageViewPercentage;if(retention!=null&&Number.isFinite(Number(retention))){x.retentionSum+=Number(retention);x.retentionN++;}
      const ctr=m.impressionsClickThroughRate;if(ctr!=null&&Number.isFinite(Number(ctr))){x.ctrSum+=Number(ctr);x.ctrN++;}
      const v=reports[id];if(v){x.visualVideos++;if(v.hook!=null){x.hookSum+=v.hook;x.hookN++;}if(v.views>=100)x.measured++;}
    }
    return Object.values(out).map(x=>({...x,retention:x.retentionN?x.retentionSum/x.retentionN:null,ctr:x.ctrN?x.ctrSum/x.ctrN:null,hook:x.hookN?100*x.hookSum/x.hookN:null})); 
  }
  function summary() {
    const b = read();
    const fav = Object.entries(b.domains).sort((x, y) => (y[1].chosen - y[1].rejected) - (x[1].chosen - x[1].rejected)).slice(0, 5).map(([d, s]) => ({ domain: d, ...s }));
    const people = new Set(b.bank.map(x => x.whoName));
    return { examples: (b.examples || []).length, events: b.events, rhythm: b.rhythm, photoLength: photoLength(), favorites: fav, bank: b.bank.length, people: people.size, videosLearned: Object.keys(b.retention.reports||{}).length, retentionReports:Object.entries(b.retention.reports||{}).map(([videoId,x])=>({videoId,views:x.views,checkedAt:x.checkedAt,buckets:x.buckets})) };
  }
  function reset() { const b = read(); write({ ...blank(), bank: b.bank }); return summary(); }

  return { channelCategories, addExample, examplesFor, prefs, record, sourceBonus, effectWeight, photoLength, rhythm, learnRetention, bankAdd, bankFind, summary, reset, domainOf };
}

module.exports = { create, domainOf };
