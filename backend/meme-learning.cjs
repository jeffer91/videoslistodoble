'use strict';
// Contexto local: no entrena un modelo externo ni envía decisiones a Internet.
const fold=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const STOP=new Set('el la los las un una unos unas de del al a en y o que se su sus por para con es fue era ser lo le les este esta esto ese esa muy mas como pero ya no si cuando donde quien cual'.split(' '));
const TOPICS={
 derrota:/\b(derrot\w*|perdi\w*|elimin\w*|descens\w*|fracaso\w*|humill\w*)\b/,
 error:/\b(error\w*|fall\w*|equivoc\w*|autogol\w*|ridicul\w*)\b/,
 titulo:/\b(campeon\w*|trofeo\w*|copa\w*|titulo\w*|victoria\w*|triunf\w*)\b/,
 gol:/\b(gol\w*|remontad\w*|marcad\w*|golead\w*)\b/,
 arbitraje:/\b(arbitr\w*|var|penal\w*|expuls\w*|roja|polem\w*)\b/,
 formato:/\b(formato\w*|regla\w*|clasific\w*|cupo\w*|reglament\w*|fase\w*|torneo\w*)\b/,
 fichaje:/\b(fichaj\w*|traspas\w*|contrat\w*|mercado|transfer\w*)\b/,
 record:/\b(record\w*|estadistic\w*|cifra\w*|histor\w*|cantidad\w*)\b/,
 tension:/\b(ultimo minuto|prorrog\w*|tanda|decisiv\w*|nervio\w*)\b/,
 delicado:/\b(murio|murieron|fallec\w*|muerte|traged\w*|lesion grave|homenaj\w*|duelo|accidente mortal)\b/
};
function context({quote='',title='',emotion='',format='long'}={}){
 const phrase=fold(quote),heading=fold(title);
 const topics=Object.entries(TOPICS).filter(([,r])=>r.test(phrase)).map(([k])=>k);
 const titleTopics=Object.entries(TOPICS).filter(([,r])=>r.test(heading)).map(([k])=>k);
 const tokens=[...new Set(phrase.match(/[a-z0-9]+/g)?.filter(t=>t.length>3&&!STOP.has(t))||[])].slice(0,45);
 return {emotion,topics,titleTopics,tokens,quote:String(quote).slice(0,300),title:String(title).slice(0,140),format};
}
function similarity(a,b){
 if(!a||!b)return 0;
 const ta=a.tokens||[],tb=b.tokens||[],pa=a.topics||[],pb=b.topics||[];
 const common=ta.filter(t=>tb.includes(t)).length,lex=common/Math.max(1,Math.min(ta.length,tb.length));
 const topic=pa.some(t=>pb.includes(t));const sameEmotion=a.emotion===b.emotion&&!!a.emotion;
 // La emoción sola nunca implica contexto equivalente.
 if(pa.length&&pb.length&&!topic&&lex<.65)return 0;
 if(!topic&&lex<.45)return 0;
 return Math.min(1,(topic?.55:0)+lex*.65+(sameEmotion?.10:0));
}
function feedback(history,clipId,ctx){
 const matching=history.filter(e=>e.clipId===clipId&&['accepted','rejected'].includes(e.type)&&e.context).map(e=>({e,score:similarity(ctx,e.context)})).filter(x=>x.score>=.55);
 // La última decisión comparable prevalece; una aceptación puede corregir un rechazo anterior.
 const last=matching.sort((a,b)=>String(a.e.decisionAt||a.e.at||'').localeCompare(String(b.e.decisionAt||b.e.at||''))).at(-1);
 return {blocked:!!last&&last.e.type==='rejected'&&last.score>=.65,boost:last?.e.type==='accepted'? .4*last.score : last?-.25*last.score:0,matched:matching.length};
}
function searchScore(query,clip){
 const q=context({quote:query}),meta=context({quote:[clip.name,clip.description,clip.use,clip.transcript,...(clip.emotions||[])].join(' ')});
 const words=q.tokens;const overlap=words.filter(w=>meta.tokens.some(t=>t===w||t.startsWith(w)||w.startsWith(t))).length;
 const topical=q.topics.filter(t=>meta.topics.includes(t)).length;
 return overlap+2*topical+(fold(clip.name).includes(fold(query))?3:0);
}
// Placement is distinct from clip preference. A single removal is weak evidence,
// while an explicit move or addition is a stronger signal. No global ban on humor.
function placement(history,ctx){
 const matching=history.filter(e=>['placement-positive','placement-negative'].includes(e.type)&&e.context)
  .map(e=>({e,score:similarity(ctx,e.context)})).filter(x=>x.score>=.65);
 const latest=matching.sort((a,b)=>String(a.e.decisionAt||a.e.at||'').localeCompare(String(b.e.decisionAt||b.e.at||''))).at(-1);
 if(!latest)return 0;
 return latest.e.type==='placement-positive'?.8*latest.score:-(latest.e.action==='remove'?.45:.8)*latest.score;
}
// One stable event key per decision and consequence allows safe replay after a crash.
function decisionEvents(project){
 const out=[];
 for(const d of project.memeMontage?.decisions||[]){
  if(!d.id)continue;
  const push=(type,cut,suffix)=>{
   if(!cut?.clipId||!cut.context)return;
   out.push({type,action:d.type,clipId:cut.clipId,projectId:project.id,projectTitle:project.title,sectionId:cut.sectionId,start:cut.start,layout:cut.layout||'full',context:cut.context,decisionAt:d.at,key:'montage|'+project.id+'|'+d.id+'|'+suffix});
  };
  if(d.type==='remove'){push('rejected',d.before,'reject');push('placement-negative',d.before,'position-old');}
  if(d.type==='replace'){push('rejected',d.before,'reject');push('accepted',d.after,'accept');push('placement-positive',d.after,'position-new');}
  if(d.type==='add'){push('accepted',d.after,'accept');push('placement-positive',d.after,'position-new');}
  if(['move','undo-position','redo-position'].includes(d.type)){push('placement-negative',d.before,'position-old');push('placement-positive',d.after,'position-new');if(d.type==='move'&&!d.after?.pendingChoice)push('accepted',d.after,'accept');}
  if(d.type==='approve')push('accepted',d.after,'accept');
 }
 return out;
}
module.exports={context,similarity,feedback,searchScore,placement,decisionEvents,TOPICS};
