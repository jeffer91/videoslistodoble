'use strict';
const L = require('../renderer/direct-layout.js');
const auto = require('./direct-auto.cjs');
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const contextFold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]+/g,' ').trim();
const contextKey=(p,s,slot)=>require('node:crypto').createHash('sha256').update(JSON.stringify([contextFold(p.title),contextFold(s.title),contextFold(s.part?.title),contextFold(s.text),contextFold(slot.query),contextFold(slot.text)])).digest('hex');
function entryFor(p,s,slot){
 const e=s?.visualSearch?.entries?.[slot?.order];
 return s?.take&&s.visualSearch?.takeId===s.take.id&&e?.key===contextKey(p,s,slot)?e:null;
}
const hasDirectives = s => L.marks(s.text).marks.some(m => ['ritmo','camara','grafico'].includes(m.type));
const hasContext = s => hasDirectives(s) ||
  Boolean(s.take?.id && s.transcript?.takeId === s.take.id && s.transcript.words?.length);
const tag = s => 'visual:' + require('node:crypto').createHash('sha256').update(fold(s).replace(/\s+/g,' ').trim()).digest('hex');
const legacyTag=s=>'visual:'+fold(s).replace(/\s+/g,' ').trim().slice(0,72);
const matchesTag=(tags,s)=>Boolean(s&&tags?.some(t=>t===tag(s)||t===legacyTag(s)));
function toSource(kept,t){let at=0;for(const r of kept){const len=r.end-r.start;if(t<=at+len+1e-7)return r.start+Math.max(0,Math.min(len,t-at));at+=len;}return kept.at(-1)?.end||0;}
function slots(s) {
  if (!s.take?.duration) return [];
  const kept = L.kept(s.cuts || [], s.take.duration);
  const total = Math.round(L.keptDuration(s.cuts || [], s.take.duration)*30)/30;
  if (total < 0.5) return [];
  const tokens = L.tokens(s.text || ''), clean = L.stripMarks(s.text || '');
  const times = auto.wordTimes(s).map(t => L.mapTime(kept,t));
  const marks = auto.timedMarks(s).map(m=>({...m,at:L.mapTime(kept,m.time)}));
  const spoken=s.take?.id&&s.transcript?.takeId===s.take.id&&Array.isArray(s.transcript?.words)?s.transcript.words:[];
  const spokenTimes=spoken.map(w=>({at:L.mapTime(kept,w.start),text:w.text})).filter((_,i)=>kept.some(r=>spoken[i].start>=r.start&&spoken[i].start<r.end));
  const realAt=(a,b)=>spokenTimes.filter(w=>w.at>=a-1e-6&&w.at<b-1e-6).map(w=>w.text).join(' ');
  const textAt = (a,b) => tokens.filter((_,i)=>times[i]>=a-1e-6 && times[i]<b-1e-6).map(t=>clean.slice(t.index,t.index+t.length)).join(' ');
  if (!hasContext(s)) {
    const frames=Math.round(total*30), n=Math.ceil(frames/150), rem=frames%150;
    const bounds=Array.from({length:n+1},(_,i)=>(rem>0&&rem<15?Math.round(frames*i/n):Math.min(frames,i*150))/30);
    return bounds.slice(0,-1).map((a,i)=>({from:a,to:bounds[i+1],text:textAt(a,bounds[i+1]),kind:'image',order:i+1,pace:'normal',query:marks.find(m=>m.type==='imagen'&&m.at>=a-1e-6&&m.at<bounds[i+1]-1e-6)?.value||''}));
  }
  const cameras=marks.filter(m=>m.type==='camara').map(m=>({from:m.at,to:Math.min(total,m.at+5)}));
  if (!cameras.length && !s.intro) {
    const opinion=/(?:^|[.!?]\s+)(?:para mí|en mi opinión|yo creo|personalmente|¿qué opinas|¿tú qué)/iu.exec(clean);
    if(opinion){const i=tokens.findIndex(t=>t.index>=opinion.index);if(i>=0&&times[i]<total-2)cameras.push({from:times[i],to:Math.min(total,times[i]+5)});}
  }
  const directives=marks.filter(m=>m.type==='ritmo').sort((a,b)=>a.at-b.at);
  const imageMarks=marks.filter(m=>m.type==='imagen');
  const graphicMarks=marks.filter(m=>m.type==='grafico');
  const boundary=[...cameras.flatMap(c=>[c.from,c.to]),...directives.map(m=>m.at),...imageMarks.map(m=>m.at),...graphicMarks.map(m=>m.at)].map(x=>Math.round(x*30)/30).filter(x=>x>0.5&&x<total-0.5).sort((a,b)=>a-b);
  const out=[]; let a=0, order=0;
  while(a<total-1e-6){
    const camera=cameras.find(c=>a>=c.from-0.05&&a<c.to-0.05);
    const directive=directives.filter(m=>m.at<=a+0.05).at(-1);
    const endWindow=Math.min(total,a+5),nearby=fold(realAt(a,endWindow)||textAt(a,endWindow));
    const wpm=spokenTimes.length&&endWindow-a>=2?spokenTimes.filter(w=>w.at>=a&&w.at<endWindow).length*60/(endWindow-a):null;
    const inferred=s.intro&&a<18?'rapido':/\b(pero ojo|lo increible|nadie esperaba|sorpresa|record|de repente)\b/.test(nearby)?'rapido':/\b(porque|significa|comparacion|trayectoria|recuerdo|emocion)\b/.test(nearby)?'lento':'normal';
    const pace=fold(directive?.value || (inferred==='rapido'||wpm>=185?'rapido':inferred==='lento'||(wpm!==null&&wpm>0&&wpm<110)?'lento':'normal'));
    const graphic=graphicMarks.find(m=>m.at>=a-0.08&&m.at<a+0.1);
    const step=camera?camera.to-a:graphic?6:pace==='rapido'?2.4:pace==='lento'?6.5:4.6+(out.length%3)*0.5;
    const next=boundary.find(t=>t>a+0.5);
    let b=Math.min(total,a+step,next??total);
    if(!camera && b<total && (!next || b<next-0.1)){
      const near=times.filter(t=>t>a+1.25&&t<=Math.min(next??total,total)&&Math.abs(t-b)<=0.35).sort((x,y)=>Math.abs(x-b)-Math.abs(y-b))[0];
      if(Number.isFinite(near))b=near;
    }
    if(total-b<0.5)b=total;
    b=Math.min(total,Math.max(a+1/30,Math.round(b*30)/30));
    const explicit=imageMarks.find(m=>m.at>=a-0.07&&m.at<b-0.01);
    out.push({from:a,to:b,text:realAt(a,b)||textAt(a,b),kind:camera?'camera':graphic?'graphic':'image',order:camera||graphic?null:++order,pace,query:explicit?.value||'',graphic:graphic?.value||''});
    a=b;
  }
  return out;
}
function cameraRanges(s){const kept=L.kept(s.cuts||[],s.take?.duration||0);return slots(s).filter(x=>x.kind==='camera').map(x=>({start:toSource(kept,x.from),end:toSource(kept,x.to)}));}
module.exports={contextKey,entryFor,slots,hasDirectives,hasContext,cameraRanges,toSource,tag,matchesTag};
