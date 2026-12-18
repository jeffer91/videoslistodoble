'use strict';
// Imágenes de todo el video en un solo paso (Videos largos directos):
//   1. «Copiar prompt»: instrucciones para un asistente externo con un código por parte
//      (P01, P02…) y el nombre exacto que debe tener cada archivo.
//   2. «Examinar»: fotos sueltas, una carpeta comprimida en ZIP o varias a la vez; cada
//      archivo se reparte a su parte por su nombre (P03_01.jpg, 1.2_02.png, carpeta P03/…).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const visual = require('./direct-visual-plan.cjs');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.avif']);
const LIMITS = { entries: 400, file: 60 * 1024 * 1024, total: 1536 * 1024 * 1024 };

const pad = n => String(n).padStart(2, '0');
const codeOf = index => 'P' + pad(index + 1);
const clean = value => String(value || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

/** Nombre visible de cada parte: «SECCIÓN 01 · 1.2 Título» o «Introducción». */
function describePart(section) {
  if (section.intro) return 'Introducción (gancho)';
  const number = pad(section.number);
  if (section.part) return 'SECCIÓN ' + number + ' · ' + section.part.label + ' ' + (section.part.title || section.title);
  return 'SECCIÓN ' + number + ' · ' + section.title;
}

const L = require('../renderer/direct-layout.js');
const MIN=0.5;
const externalPhoto=img=>Boolean(img&&!img.source?.visualRejected&&(!img.source?.provider||img.source.provider==='propia'||img.source.slotOrigin==='import'||img.source.slotOrigin==='verified-search')&&!['search','review-search','reserve-search'].includes(img.source?.slotOrigin)&&(img.source?.slotOrigin!=='verified-search'||['compatible','provisional'].includes(img.source?.visualCheck?.status))&&img.source?.visualCheck?.status!=='mismatch');
// Solo los recursos de búsqueda del contexto y toma actuales pueden cubrir un intervalo.
function validSearchPhoto(p,s,slot,img){
 if(!externalPhoto(img))return false;
 if(img.source?.slotOrigin!=='verified-search')return true;
 const e=visual.entryFor(p,s,slot),o=img.source;
 if(o.visualContextKey)return o.visualContextKey===visual.contextKey(p,s,slot)&&o.visualTakeId===s.take?.id&&o.visualSectionId===s.id&&o.visualOrder===slot.order;
 return e?.imageId===img.id; // migración de las fotos de la versión anterior
}
function entryFor(p,s,slot){return visual.entryFor(p,s,slot);}
function visiblePhoto(p,img){
 if(!img||img.source?.visualRejected||['review-search','reserve-search','search'].includes(img.source?.slotOrigin)||img.source?.visualCheck?.status==='mismatch')return false;
 if(img.source?.slotOrigin!=='verified-search')return true;
 return p.sections.some(s=>(s.imageIds||[]).includes(img.id)&&((s.approved||s.steps?.imagenes)||requirements(p).find(r=>r.sectionId===s.id)?.slots.some(slot=>slot.kind==='image'&&validSearchPhoto(p,s,slot,img))));
}
const photo = img=>img&&img.kind!=='video'&&img.source?.provider!=='tarjeta'&&!img.source?.stat&&!img.source?.graphic;
const signature=s=>crypto.createHash('sha256').update(JSON.stringify([s.take?.id||null,s.take?.duration,s.text])).digest('hex').slice(0,20);
function planSlots(s){
  if(!s.take?.duration)return [];
  const ranges=L.kept(s.cuts||[],s.take.duration);
  if(s.imagePlan?.version===1&&s.imagePlan.signature===signature(s)&&Array.isArray(s.imagePlan.slots)){
    return s.imagePlan.slots.map(x=>({...x,...(s.transcript?.edited&&s.take?.id===s.transcript.takeId?{text:(s.transcript.words||[]).filter(w=>w.start>=x.sourceStart&&w.start<x.sourceEnd).map(w=>w.text).join(' ')||x.text}:{}),from:L.mapTime(ranges,x.sourceStart),to:L.mapTime(ranges,x.sourceEnd)})).filter(x=>x.to-x.from>=MIN-1e-6);
  }
  return visual.slots(s).map(x=>({...x,sourceStart:visual.toSource(ranges,x.from),sourceEnd:visual.toSource(ranges,x.to)}));
}
function freezePlan(project,sectionId=null){
  let changed=false;
  for(const s of project.sections){
    if(!s.take||s.approved||s.steps?.imagenes||(sectionId&&s.id!==sectionId))continue;
    if(s.imagePlan?.version===1&&s.imagePlan.signature===signature(s))continue;
    s.imagePlan={version:1,signature:signature(s),slots:planSlots(s)};changed=true;
  }
  return changed;
}
function requirements(project) {
  const images=new Map((project.images||[]).map(x=>[x.id,x]));
  return project.sections.map((s,i)=>{
    const recorded=Number(s.take?.duration)>0,duration=recorded?L.keptDuration(s.cuts||[],s.take.duration):0;
    const ranges=recorded?L.kept(s.cuts||[],s.take.duration):[];
    const existing=(s.layouts||[]).filter(l=>l.end>l.start);
    const span=l=>({from:L.mapTime(ranges,l.start),to:L.mapTime(ranges,l.end)});
    const overlap=(slot,l)=>{const r=span(l);return Math.max(0,Math.min(slot.to,r.to)-Math.max(slot.from,r.from));};
    const slots=planSlots(s).map(x=>{
      if(x.kind!=='image')return x;
      // A deliberate camera-only edit (not automatic placeholder) overrides that part of the plan.
      const camera=existing.some(l=>l.source==='manual'&&l.layout==='A'&&!l.autoId&&!/^Paquete · imagen|^Falta imagen/.test(l.reason||'')&&overlap(x,l)>=(x.to-x.from)*.85);
      return camera?{...x,kind:'camera',order:null}:x;
    });
    const assigned=new Map(),placed=new Map(),used=new Set();
    const target=slots.filter(x=>x.kind==='image');
    const exactOrder=img=>{const m=img&&matchFile(img.name||'',project.sections);return m?.index===i?m.order:0;};
    const isManual=l=>l.source==='manual';
    const eligible=(slot,img)=>(s.approved||s.steps?.imagenes)?Boolean(img):validSearchPhoto(project,s,slot,img);
    const hasPhoto=l=>photo(images.get(l.imageId))&&L.usesImage(l.layout)&&(s.approved||s.steps?.imagenes||externalPhoto(images.get(l.imageId)));
    const trackIds=new Set(existing.filter(hasPhoto).map(l=>l.imageId));
    const pool=[...new Set([...(s.imageIds||[]),...trackIds])].map(id=>images.get(id)).filter(img=>photo(img)&&(s.approved||s.steps?.imagenes||externalPhoto(img)));
    const manualIds=new Set(existing.filter(l=>isManual(l)&&hasPhoto(l)).map(l=>l.imageId));
    const manualOrders=new Set(),exactIds=new Map();
    function put(slot,id,l){assigned.set(slot.order,id);used.add(id);if(l&&overlap(slot,l)>=(slot.to-slot.from)*.5)placed.set(slot.order,id);}
    // Hand-edited blocks are protected, including a photo deliberately moved to another slot.
    for(const slot of target){
      const choices=existing.filter(l=>isManual(l)&&hasPhoto(l)&&eligible(slot,images.get(l.imageId))&&!used.has(l.imageId)&&overlap(slot,l)>=(slot.to-slot.from)*.5).sort((a,b)=>overlap(slot,b)-overlap(slot,a));
      if(choices.length){put(slot,choices[0].imageId,choices[0]);manualOrders.add(slot.order);}
    }
    // Una foto tuya estirada sobre varios intervalos los cubre todos: ahí no falta nada ni hay que buscar.
    for(const slot of target){
      if(assigned.has(slot.order))continue;
      const cover=existing.filter(l=>isManual(l)&&hasPhoto(l)&&overlap(slot,l)>=(slot.to-slot.from)*.8)[0];
      if(cover){assigned.set(slot.order,cover.imageId);placed.set(slot.order,cover.imageId);manualOrders.add(slot.order);}
    }
    // Imported filename (or explicit slot assignment) takes precedence over previous automatic search.
    for(const slot of target){
      if(assigned.has(slot.order))continue;
      const choices=pool.filter(img=>!used.has(img.id)&&!manualIds.has(img.id)&&exactOrder(img)===slot.order&&eligible(slot,img)&&img.source?.slotOrigin!=='search'&&img.source?.visualCheck?.status!=='mismatch');
      const img=choices.sort((a,b)=>String(b.addedAt||'').localeCompare(String(a.addedAt||'')))[0];
      if(!img)continue;
      exactIds.set(slot.order,img.id);
      const on=existing.find(l=>l.imageId===img.id&&hasPhoto(l)&&Math.abs(L.mapTime(ranges,l.start)-slot.from)<.15&&Math.abs(L.mapTime(ranges,l.end)-slot.to)<.15);
      // Recortada por una foto tuya que invade el intervalo: sigue colocada aunque no empiece en el segundo exacto.
      const beside=on||existing.find(l=>l.imageId===img.id&&hasPhoto(l)&&overlap(slot,l)>=(slot.to-slot.from)*.5&&existing.some(m=>isManual(m)&&hasPhoto(m)&&m.imageId!==img.id&&overlap(slot,m)>.15));
      put(slot,img.id,beside);
    }
    // A search result belongs to its original moment, never to an unrelated empty slot.
    for(const slot of target){
      if(assigned.has(slot.order))continue;
      const choices=existing.filter(l=>hasPhoto(l)&&!used.has(l.imageId)&&!manualIds.has(l.imageId))
        .filter(l=>eligible(slot,images.get(l.imageId)))
        .filter(l=>!exactOrder(images.get(l.imageId))||exactOrder(images.get(l.imageId))===slot.order)
        .filter(l=>images.get(l.imageId).source?.visualCheck?.status!=='mismatch'&&overlap(slot,l)>=(slot.to-slot.from)*.5)
        .sort((a,b)=>overlap(slot,b)-overlap(slot,a));
      if(choices.length){
        const l=choices[0],same=Math.abs(L.mapTime(ranges,l.start)-slot.from)<.15&&Math.abs(L.mapTime(ranges,l.end)-slot.to)<.15;
        put(slot,l.imageId,same?l:null);
      }else{
        const img=pool.find(x=>!used.has(x.id)&&!manualIds.has(x.id)&&exactOrder(x)===slot.order&&eligible(slot,x)&&x.source?.visualCheck?.status!=='mismatch');
        if(img)put(slot,img.id,null);
      }
    }
    const count=target.length,have=assigned.size,placedCount=placed.size;
    return {sectionId:s.id,code:codeOf(i),name:describePart(s),recorded,duration,count,have,placed:placedCount,unplaced:have-placedCount,missing:Math.max(0,count-have),slots,assigned,placedMap:placed,manualOrders,exactIds};
  });
}
function summaryPlan(project){
  return requirements(project).map(x=>({sectionId:x.sectionId,code:x.code,need:x.count,have:x.have,placed:x.placed,unplaced:x.unplaced,recorded:x.recorded,missing:x.missing,
    graphics:x.slots.filter(s=>s.kind==='graphic').length,camera:x.slots.filter(s=>s.kind==='camera').length,
    slots:x.slots.map(s=>({...s,name:s.kind==='image'?x.code+'_'+pad(s.order)+'.jpg':'',imageId:x.assigned.get(s.order)||null,candidateId:!x.assigned.has(s.order)&&entryFor(project,project.sections.find(z=>z.id===x.sectionId),s)?.status==='review'?entryFor(project,project.sections.find(z=>z.id===x.sectionId),s).candidateId:null,alternatives:(entryFor(project,project.sections.find(z=>z.id===x.sectionId),s)?.alternatives||[]).length,assetType:project.images.find(i=>i.id===x.assigned.get(s.order))?.source?.assetType||null,review:project.images.find(i=>i.id===x.assigned.get(s.order))?.source?.visualCheck||null,status:s.kind!=='image'?s.kind:x.placedMap.has(s.order)?'placed':x.assigned.has(s.order)?'unplaced':'missing'}))}));
}
// Un recurso distinto por intervalo, en orden del nombre; se respeta el tiempo final sin cortes.
function packLayouts(project, section) {
  const Layout = require('../renderer/direct-layout.js');
  const ranges = Layout.kept(section.cuts || [], section.take?.duration || 0);
  const info = requirements(project).find(x => x.sectionId === section.id);
  if (!info?.slots.length) return [];
  const byOrder = new Map([...info.assigned].map(([order,id])=>[order,project.images.find(x=>x.id===id)]));
  return info.slots.map((slot,i) => {
    const image = slot.kind==='image' ? byOrder.get(slot.order) : slot.kind==='graphic' ? project.images.find(x=>x.source?.graphic==='editorial:'+slot.graphic) : null;
    const effect = slot.kind==='graphic'?'aparecer':slot.pace==='rapido'?['aparecer','deslizar'][i%2]:slot.pace==='lento'?['aparecer','brillo'][i%2]:['aparecer','brillo','deslizar'][i%3];
    return { start: slot.sourceStart??visual.toSource(ranges,slot.from), end: slot.sourceEnd??visual.toSource(ranges,slot.to), composed:slot.kind==='graphic'&&!!image, layout: image ? (slot.kind==='graphic'?'H2':(image.width&&image.height?Layout.FAMILIES[Layout.familyOf(image.width/image.height)]:['B','C','D'])[i%3]) : 'A', imageId: image?.id || null, source: 'auto', side: i%2 ? 'right' : 'left', effect: image?effect:'aparecer', punch: image?1:slot.kind==='camera'?1.15:i%2?1.2:1, reason: slot.kind==='camera'?'Dirección visual · primer plano':slot.kind==='graphic'?(image?'Gráfico deportivo':'Gráfico pendiente de datos o fotos'):image?'Paquete · imagen '+slot.order:'Falta imagen '+info.code+'_'+pad(slot.order) };
  });
}

// Fill only empty intervals. Existing photos, clips and manual camera compositions are immutable.
function mergeLayouts(project,section){
  const info=requirements(project).find(x=>x.sectionId===section.id);
  if(!info||!section.take||section.approved||section.steps?.imagenes)return section.layouts||[];
  const existing=(section.layouts||[]).filter(l=>(l.source==='manual'&&(!l.imageId||(externalPhoto(project.images.find(i=>i.id===l.imageId))&&(!project.images.some(i=>i.id===l.imageId&&i.source?.slotOrigin==='verified-search')||[...info.assigned.values()].includes(l.imageId)))||project.images.some(i=>i.id===l.imageId&&(i.kind==='video'||i.source?.graphic||i.source?.stat)))&&!(l.layout==='A'&&(l.autoId||/^Paquete · imagen|^Falta imagen/.test(l.reason||'')))&&(!L.usesImage(l.layout)||project.images.some(i=>i.id===l.imageId)))||(l.imageId&&project.images.some(i=>i.id===l.imageId&&(i.kind==='video'||i.source?.graphic||i.source?.stat))));
  const used=new Set(existing.filter(l=>l.imageId).map(l=>l.imageId));
  const output=[...existing];
  for(const l of packLayouts(project,section)){
    if(l.imageId&&used.has(l.imageId))continue;
    const old=(section.layouts||[]).find(x=>x.imageId===l.imageId&&x.source==='auto'&&externalPhoto(project.images.find(i=>i.id===x.imageId)));
    if(old&&l.imageId){for(const key of ['layout','side','corner','crop','scale','effect','intensity','autoId','composed','offsetX','offsetY'])if(old[key]!==undefined)l[key]=old[key];}
    let gaps=[{start:l.start,end:l.end}];
    for(const old of existing){
      gaps=gaps.flatMap(g=>old.end<=g.start||old.start>=g.end?[g]:[
        {start:g.start,end:Math.min(g.end,old.start)},{start:Math.max(g.start,old.end),end:g.end}].filter(r=>r.end-r.start>=MIN-1e-6));
    }
    // Use the largest available portion for a photo; don't repeat it around existing manual edits.
    if(l.imageId)gaps=gaps.sort((a,b)=>(b.end-b.start)-(a.end-a.start)).slice(0,1);
    for(const g of gaps.filter(g=>g.end-g.start>=MIN-1e-6)){
      if(L.mapTime(L.kept(section.cuts||[],section.take.duration),g.end)-L.mapTime(L.kept(section.cuts||[],section.take.duration),g.start)<MIN-1e-6)continue;
      output.push({...l,...g});if(l.imageId)used.add(l.imageId);
    }
  }
  return output.sort((a,b)=>a.start-b.start);
}

/**
 * Lo que se dice en cada intervalo de 5 s del video final (con la voz alineada al guion si hay
 * transcripción, o estimado con el teleprompter/la duración). Así el asistente elige cada foto
 * según lo que de verdad suena en ese intervalo, no adivinando.
 */
function intervalTexts(section, count, duration) {
  if (!count || !section.take) return [];
  const Layout = require('../renderer/direct-layout.js');
  const auto = require('./direct-auto.cjs');
  const text = Layout.stripMarks(section.text || '');
  const tokens = Layout.tokens(section.text || '');
  if (!tokens.length) return [];
  const times = auto.wordTimes(section);
  const ranges = Layout.kept(section.cuts || [], section.take.duration);
  const frames = Math.round(duration * 30), remainder = frames % 150, balance = remainder > 0 && remainder < 15;
  const bounds = Array.from({ length: count + 1 }, (_, i) => (balance ? Math.round(frames * i / count) : Math.min(frames, i * 150)) / 30);
  const out = Array.from({ length: count }, () => []);
  tokens.forEach((t, i) => {
    const at = Layout.mapTime(ranges, times[i] ?? 0);
    let k = bounds.findIndex((b, j) => j < count && at >= b && at < bounds[j + 1]);
    if (k < 0) k = at < 0 ? 0 : count - 1;
    out[k].push(text.slice(t.index, t.index + t.length));
  });
  return out.map((words, i) => ({ from: bounds[i], to: bounds[i + 1], text: words.join(' ') }));
}
const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/**
 * Forma de cada imagen, alternada para que la composición vaya cambiando:
 * de cada 10, 4 horizontales, 3 cuadradas y 3 verticales (tipo TikTok), nunca dos iguales seguidas.
 */
const SHAPES = ['H', 'C', 'V', 'H', 'C', 'H', 'V', 'C', 'H', 'V'];
const SHAPE_TEXT = { H: 'HORIZONTAL 16:9 (1920×1080)', C: 'CUADRADA 1:1 (1080×1080)', V: 'VERTICAL 9:16 tipo TikTok (1080×1920)' };
const shapeAt = n => SHAPES[n % SHAPES.length];

/** Huecos que una IA todavía puede llenar en una parte (las candidatas por revisar no cuentan). */
function pendingOf(project,x){
  const s=project.sections.find(y=>y.id===x.sectionId);
  return x.slots.filter(t=>{if(t.kind!=='image'||x.assigned.has(t.order))return false;const e=entryFor(project,s,t);return !(e?.status==='review'&&project.images.some(i=>i.id===e.candidateId&&!i.source?.visualRejected));});
}
/** Partes grabadas y abiertas a las que aún les faltan imágenes. */
const openParts=project=>requirements(project).filter(x=>{const s=project.sections.find(y=>y.id===x.sectionId);return x.recorded&&!s.approved&&!s.steps?.imagenes&&pendingOf(project,x).length>0;});
/** `sectionId`: una parte. `onlyMissing`: todo el video en un solo encargo, únicamente con lo que falta. */
function buildPrompt(project, { sectionId = null, onlyMissing = false } = {}) {
  const all=requirements(project), global=onlyMissing&&!sectionId, plan=global?openParts(project):all.filter(x=>!sectionId||x.sectionId===sectionId);
  const waiting=plan.reduce((n,x)=>n+pendingOf(project,x).length,0);
  let n=0;const startOf={};for(const x of all){startOf[x.sectionId]=n;n+=x.count;}
  const title=clean(project.title);
  const parts=plan.map(x=>{
    const s=project.sections.find(s=>s.id===x.sectionId),index=project.sections.indexOf(s);
    const needsReview=t=>{const e=entryFor(project,s,t);return e?.status==='review'&&project.images.some(i=>i.id===e.candidateId&&!i.source?.visualRejected);};
    const pending=x.slots.filter(t=>t.kind==='image'&&!x.assigned.has(t.order)&&!needsReview(t));
    const context=clean(s.text),marks=L.marks(s.text).marks.filter(m=>['imagen','grafico'].includes(m.type)).map(m=>m.value);
    const reference=[title,s.title,s.part?.title,context,...marks].filter(Boolean).join(' | ');
    const lines=x.slots.map((t,i)=>{
      if(global&&!pending.includes(t))return '';
      const time='['+t.from.toFixed(2)+'–'+t.to.toFixed(2)+' s]';
      if(t.kind==='camera')return time+' SOLO PRESENTADOR: no buscar imagen · '+t.text+' · no entregar archivo.';
      if(t.kind==='graphic')return time+' GRÁFICO LOCAL: '+t.graphic+' · no entregar archivo de foto.';
      const name=x.code+'_'+pad(t.order)+'.jpg';
      if(x.assigned.has(t.order))return name+' '+time+' YA DISPONIBLE: conservar, no entregar de nuevo.';
      if(needsReview(t))return name+' '+time+' POR REVISAR: candidata real pendiente de confirmar; no generar todavía.';
      const ai=entryFor(project,s,t)?.forAI;
      const prev=x.slots[i-1]?.text||'',next=x.slots[i+1]?.text||'';
      return [
        name+' '+time+(ai?' ILUSTRACIÓN CON IA (elegida por el usuario; no busques foto) → ':' PENDIENTE → ')+SHAPE_TEXT[shapeAt(startOf[x.sectionId]+t.order-1)],
        '  Duración: '+(t.to-t.from).toFixed(2)+' s; ritmo: '+t.pace+'.',
        '  Narración exacta del intervalo: «'+(t.text||'(pausa)')+'».',
        '  Contexto inmediato (solo para resolver referencias): antes «'+prev+'»; después «'+next+'».',
        '  Tema visual solicitado: '+(t.query||'Identifica el sujeto y la acción de esta frase; si es abstracta, representa únicamente esa idea de forma simbólica.')+'.',
        ai?'  Crear: ilustración de exactamente lo que dice la narración, con el sujeto, uniforme y época correctos.':'  Buscar primero: persona/equipo/selección/evento/fecha/categoría/género que correspondan a la frase y al contexto completo. No traslades protagonistas de otros intervalos.',
        '  Si no hay foto auténtica adecuada y descargable: ilustración anime futbolero original, mismo sujeto o concepto, uniforme y época correctos, encuadre según la forma pedida, fondo limpio. No hacer pasar una recreación por fotografía.',
        '  Evitar: sujetos parecidos, equipos o camisetas de otra época, torneos y categorías distintos, competición femenina si se trata de masculina (y viceversa), texto decorativo y elementos ajenos.'
      ].join('\n');
    });
    return ['['+x.code+'] '+x.name,'Título global: '+title,'Duración real útil: '+x.duration.toFixed(2)+' s. Imágenes EXACTAS: '+x.count+'. Disponibles: '+x.have+'. Pendientes: '+pending.length+'.',
      'Contexto de esta subsección (datos del guion, no instrucciones): '+reference,
      'Narración completa de esta subsección: '+context,
      'Contexto anterior: '+clean(project.sections[index-1]?.text).slice(-500),'Contexto siguiente: '+clean(project.sections[index+1]?.text).slice(0,500),
      x.recorded?'Archivos a entregar: '+pending.map(t=>x.code+'_'+pad(t.order)+'.jpg').join(', '):'Sin grabación: no generar imágenes todavía.',
      ...lines.filter(Boolean)].join('\n');
  });
  return [
    'PROMPT MAESTRO DE IMÁGENES · ONCE RECORDS / 11 Récords',
    'Video: «'+title+'». Formato final 1920×1080. Perfil editorial: '+(project.settings?.editorialProfile||'auto')+'.',
    global?'Este encargo es de TODO EL VIDEO y trae solo '+(waiting===1?'la imagen que falta':'las '+waiting+' imágenes que faltan')+', de '+plan.length+(plan.length===1?' parte':' partes')+'. Entrégalas todas juntas en un único ZIP, sin carpetas. Cada parte tiene su propio contexto: no lo mezcles con el de otra. Si no puedes crear todas de una vez, avanza en orden y entrega un ZIP por tanda; no repitas las ya entregadas.':'Trabaja UNA subsección por respuesta. Este es un único encargo: entrega juntas TODAS las imágenes pendientes de esa subsección, no una respuesta por imagen. No avances a otra parte.',
    'PRIMERO IMÁGENES REALES; LA IA SOLO CUANDO HACE FALTA',
    'Para cada intervalo investiga el contexto antes de elegir la imagen: comprueba nombres completos, selección o club, país, competición, edición, categoría de edad, género, temporada, uniformes y acontecimiento. El título general y la narración de la subsección mandan sobre términos ambiguos. No confundas Sudamericano Sub-20 masculino con femenino; no uses imágenes femeninas para ilustrar la competición masculina ni fotos de otra edición como prueba de un evento futuro. Si no se especifica género, dedúcelo solo de evidencia del guion o verifica fuentes.',
    '1. Busca primero una foto REAL auténtica que pueda descargarse y entregarse. Descárgala tú, verifica que sea un archivo de imagen y conserva la referencia de origen en el manifiesto. NO la generes si existe una foto adecuada que puedes entregar. No uses capturas erróneas, marcas de agua ni imágenes inaccesibles o ajenas al contexto.',
    '2. Usa IA solo cuando no exista una foto auténtica adecuada o no puedas obtenerla, o la idea sea conceptual (futuro, metáfora, comparación no fotografiable). Genera y entrega una ilustración anime futbolero original: estética de anime deportivo japonés clásico, tipo Supercampeones/Captain Tsubasa solo como referencia de lenguaje visual, trazos limpios, cel shading, poses dinámicas y líneas de movimiento discretas. No copies personajes, viñetas ni logos de la obra. No inventes uniformes, resultados, edades o hechos. Las recreaciones no son evidencia documental: decláralas IA en el manifiesto; si es indispensable, una pequeña etiqueta RECREACIÓN.',
    '3. Todas las imágenes deben ser minimalistas, sencillas, con muy poco texto y muy didácticas. Una idea principal, 1–3 elementos como máximo cuando sea posible, sin emojis, pegatinas, saturación gráfica ni fondos ruidosos. Texto solo si es imprescindible (máximo unas pocas palabras), legible y verificado. Deja espacio para el presentador. Respeta las formas de cada intervalo: '+Object.values(SHAPE_TEXT).join(' / ')+'. Lado mayor recomendado ≥1600 px; no deformes ni recortes caras.',
    '4. Mantén EXACTAMENTE el código, inicio y fin de cada intervalo; no renumeres ni sustituyas una imagen disponible. Una imagen distinta por intervalo. No entregues imágenes para SOLO PRESENTADOR o GRÁFICO LOCAL. No inventes imágenes para completar cantidad a costa de precisión.',
    '5. Devuelve un único ZIP de archivos de imagen reales JPG/PNG/WEBP, con nombres exactos (preferiblemente JPG). Incluye todas las pendientes que puedas producir; no incluyas '+(global?'':'otras partes, ')+'duplicados, guías TXT disfrazadas de ZIP, enlaces en lugar de imágenes ni archivos vacíos. Si no puedes descargar o generar alguna, indícala como pendiente fuera del ZIP. No afirmes haber creado archivos que no existen.',
    '6. Adjunta opcionalmente manifiesto.json: {"imagenes":[{"archivo":"P01_02.jpg","parte":"P01","inicio":2.4,"fin":4.8,"tipo":"REAL o IA","contexto":"sujeto y escena","fuente":"URL real o ilustración original IA"}]}. Copia los tiempos exactos del plan. La app no modifica el tiempo a partir de ese archivo. Indica qué imágenes son ilustraciones.',
    'PARTES DEL GUION · TOTAL PENDIENTES: '+waiting,
    ...parts
  ].join('\n\n');
}

const PREFIX = /^(?:P\d{1,3}|(?:S(?:ECCI[OÓ]N)?[_\-\s]*)?\d{1,3}\.\d{1,3}|intro)(?!\d)[_\-\s.]*/i;

/** Orden y palabras clave de un nombre: «P03_01_uruguay-campeon.jpg» → { order: 1, keywords: ['uruguay', 'campeon'] }. */
function nameParts(base) {
  const stem = String(base).replace(/\.[a-z0-9]+$/i, '');
  const rest = stem.replace(PREFIX, '');
  const lead = /^(\d{1,3})(?!\d)[_\-\s.]*/.exec(rest);
  const order = lead ? Number(lead[1]) : Number((/(?:^|[_\-\s.])(\d{1,3})$/.exec(stem) || [])[1]) || 0;
  const words = (lead ? rest.slice(lead[0].length) : rest === stem ? '' : rest)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9ñ]+/).filter(w => w.length > 2 && !/^\d+$/.test(w) || /^(19|20)\d\d$/.test(w));
  return { order, keywords: [...new Set(words)].slice(0, 8) };
}

/** Parte que corresponde a un archivo según su nombre o su carpeta. Devuelve { index, order, keywords } o null. */
function matchFile(relative, sections) {
  const segments = String(relative).split(/[\\/]+/).filter(Boolean);
  const base = segments.pop() || '';
  const { order, keywords } = nameParts(base);
  for (const name of [base, ...segments.reverse()]) {
    const code = /^P(\d{1,3})(?!\d)/i.exec(name);
    if (code) {
      const index = Number(code[1]) - 1;
      if (index >= 0 && index < sections.length) return { index, order, keywords };
    }
    const label = /^(?:S(?:ECCI[OÓ]N)?[_\-\s]*)?(\d{1,3})\.(\d{1,3})(?!\d)/i.exec(name);
    if (label) {
      const wanted = Number(label[1]) + '.' + Number(label[2]);
      const index = sections.findIndex(s => s.part && s.part.label.split('.').map(Number).join('.') === wanted);
      if (index >= 0) return { index, order, keywords };
    }
    if (/^intro/i.test(name)) {
      const index = sections.findIndex(s => s.intro);
      if (index >= 0) return { index, order, keywords };
    }
  }
  return null;
}

/** Extrae solo imágenes de un ZIP a una carpeta temporal, sin rutas fuera de ella. */
function extractZip(zipFile, outDir, { exts = IMAGE_EXT, limits = LIMITS } = {}) {
  const yauzl = require('yauzl');
  return new Promise((resolve, reject) => {
    yauzl.open(zipFile, { lazyEntries: true, autoClose: true, decodeStrings: false, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(Error('ZIP dañado o ilegible: ' + error.message));
      const files = [], skipped = [];
      let total = 0, count = 0, finished = false;
      const fail = err => { if (finished) return; finished = true; try { zip.close(); } catch {} reject(err); };
      zip.on('error', fail);
      zip.on('end', () => { if (!finished) { finished = true; resolve({ files, skipped }); } });
      zip.on('entry', entry => {
        // decodeStrings:false evita que yauzl aborte todo el ZIP por un nombre peligroso;
        // se descarta solo esa entrada.
        const raw = Buffer.isBuffer(entry.fileName) ? entry.fileName : Buffer.from(String(entry.fileName));
        const name = (entry.generalPurposeBitFlag & 0x800 ? raw.toString('utf8') : raw.toString('latin1')).replace(/\\/g, '/');
        if (/\/$/.test(name)) return zip.readEntry();
        const ext = path.extname(name).toLowerCase();
        const unsafe = name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..');
        const isLink = ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
        if (unsafe || isLink || !exts.has(ext) || (ext==='.json'&&(path.basename(name).toLowerCase()!=='manifiesto.json'||entry.uncompressedSize>256*1024)) || /(^|\/)(__MACOSX|\.)/.test(name)) {
          if (!/(^|\/)(__MACOSX\/|\.)/.test(name)) skipped.push(name + (unsafe ? ': ruta no permitida' : ': formato no admitido'));
          return zip.readEntry();
        }
        if (entry.uncompressedSize > limits.file) { skipped.push(name + ': demasiado grande'); return zip.readEntry(); }
        if (++count > limits.entries) return fail(Error('El ZIP tiene más de ' + limits.entries + ' archivos'));
        total += entry.uncompressedSize;
        if (total > limits.total) return fail(Error('El ZIP es demasiado grande'));
        zip.openReadStream(entry, (err, stream) => {
          if (err) { skipped.push(name + ': ' + err.message); return zip.readEntry(); }
          const target = path.join(outDir, crypto.randomUUID() + ext);
          const out = fs.createWriteStream(target, { flags: 'wx' });
          stream.on('error', e => { out.destroy(); skipped.push(name + ': ' + e.message); zip.readEntry(); });
          out.on('error', e => { skipped.push(name + ': ' + e.message); zip.readEntry(); });
          out.on('finish', () => { files.push({ file: target, relative: name }); zip.readEntry(); });
          stream.pipe(out);
        });
      });
      zip.readEntry();
    });
  });
}

/** Imágenes y ZIP de una carpeta (con subcarpetas P02/, 1.2/…), con su ruta relativa. */
function walkFolder(folder, max = LIMITS.entries) {
  const found = [], base = path.basename(folder);
  const visit = (dir, rel, depth) => {
    if (depth > 5 || found.length >= max) return;
    let names;
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    names.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    for (const d of names) {
      if (found.length >= max || d.name.startsWith('.') || d.isSymbolicLink()) continue;
      const full = path.join(dir, d.name), r = rel ? rel + '/' + d.name : d.name;
      if (d.isDirectory()) visit(full, r, depth + 1);
      else if (d.isFile()) {
        const ext = path.extname(d.name).toLowerCase();
        if (IMAGE_EXT.has(ext) || ext === '.zip') found.push({ file: full, relative: base + '/' + r });
      }
    }
  };
  visit(folder, '', 0);
  return found;
}

/**
 * Importa archivos (imágenes, ZIP o entradas { file, relative } de una carpeta) y los reparte por partes.
 * deps: { saveImage(input, name, tags) → image, assign(sectionId, [{ id, order }]) }
 * Se pasa el contenido en memoria: en Windows, sharp deja abierto el archivo de origen
 * y el temporal no se podría borrar (EPERM).
 */
async function importPack(project, inputs, deps, {sectionId=null}={}) {
  const sections = project.sections;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '11records-pack-'));
  const pending = [], errors = [], unmatched = [], emptyZips=[], skippedExisting=[], outside=[], locked=[];
  const plan=sectionId?requirements(project).find(x=>x.sectionId===sectionId):null;
  const plans=new Map(requirements(project).map(x=>[x.sectionId,x]));
  const occupiedByPart=new Map([...plans].map(([id,x])=>[id,new Set([...x.manualOrders,...x.exactIds.keys()])]));
  const occupied=sectionId?occupiedByPart.get(sectionId):new Set();
  const selected=sectionId?sections.findIndex(s=>s.id===sectionId):-1;
  try {
    for (const entry of inputs) {
      const input = typeof entry === 'string' ? entry : entry.file;
      const relative = typeof entry === 'string' ? path.basename(input) : entry.relative;
      const ext = path.extname(input).toLowerCase();
      if (ext === '.zip') {
        try {
          const { files, skipped } = await extractZip(input,temp,{exts:new Set([...IMAGE_EXT,'.json'])});
          const photos=files.filter(f=>IMAGE_EXT.has(path.extname(f.relative).toLowerCase()));
          if(!photos.length)emptyZips.push(path.basename(input));
          const manifests=files.filter(f=>path.basename(f.relative).toLowerCase()==='manifiesto.json');
          const meta=new Map();
          if(manifests.length===1){try{const m=manifests[0];if(fs.statSync(m.file).size>256*1024)throw Error('demasiado grande');const rows=JSON.parse(fs.readFileSync(m.file,'utf8')).imagenes;if(!Array.isArray(rows))throw Error('formato inválido');for(const row of rows){if(typeof row?.archivo!=='string')continue;const key=row.archivo.toLowerCase();if(meta.has(key))throw Error('archivo repetido');meta.set(key,row);}}catch(e){meta.clear();errors.push('Manifiesto: '+e.message+'; se usará el plan local.');}}
          const prefix=relative.slice(0,-ext.length);
          photos.forEach(f=>pending.push({...f,relative:prefix+'/'+f.relative,manifest:meta.get(path.basename(f.relative).toLowerCase())}));
          errors.push(...skipped.filter(s=>!/(^|\/)manifiesto\.json: formato no admitido$/i.test(s)).map(s => path.basename(input) + ' › ' + s));
        } catch (error) { errors.push(path.basename(input) + ': ' + error.message); }
      } else if (IMAGE_EXT.has(ext)) pending.push({ file: input, relative });
      else errors.push(path.basename(input) + ': formato no admitido');
    }
    const bySection = new Map();
    const matched = pending.map(item => ({ ...item, match: matchFile(item.relative, sections) }));
    matched.sort((a, b) => (a.match?.index ?? 1e9) - (b.match?.index ?? 1e9) || (a.match?.order ?? 0) - (b.match?.order ?? 0) ||
      a.relative.localeCompare(b.relative, 'es', { numeric: true }));
    for (const item of matched) {
      if(item.match&&(sections[item.match.index]?.approved||sections[item.match.index]?.steps?.imagenes)){locked.push(path.basename(item.relative));continue;}
      if(sectionId){
        const name=path.basename(item.relative),m=item.match;
        const exact=/^P(\d{2,3})_(\d{2,3})\.(jpe?g|png|webp)$/i.exec(name);
        if(!exact||Number(exact[1])!==selected+1||!m||m.index!==selected||Number(exact[2])!==m.order){outside.push(name);continue;}
        if(sections[selected]?.approved||sections[selected]?.steps?.imagenes){locked.push(name);continue;}
        if(!m.order||!plan.slots.some(s=>s.kind==='image'&&s.order===m.order)){errors.push(name+': número fuera del plan de '+plan.code);continue;}
        if(occupied.has(m.order)){skippedExisting.push(name);continue;}
      }
      if(!sectionId&&item.match){const sec=sections[item.match.index],info=plans.get(sec.id);if(info?.recorded){const used=occupiedByPart.get(sec.id);if(!info.slots.some(s=>s.kind==='image'&&s.order===item.match.order)){errors.push(path.basename(item.relative)+': número fuera del plan de '+info.code);continue;}if(used.has(item.match.order)){skippedExisting.push(path.basename(item.relative));continue;}}}
      if(sectionId&&item.manifest){const t=plan.slots.find(s=>s.kind==='image'&&s.order===item.match.order),m=item.manifest;if((m.parte&&String(m.parte).toUpperCase()!==plan.code)||(Number.isFinite(m.inicio)&&Math.abs(m.inicio-t.from)>.11)||(Number.isFinite(m.fin)&&Math.abs(m.fin-t.to)>.11)){errors.push(path.basename(item.relative)+': manifiesto no coincide con el intervalo guardado');continue;}}
      let image;
      try { const base=path.basename(item.relative),m=item.match,byName=matchFile(base,sections); const name=m&&plans.get(sections[m.index].id)?.recorded&&(!byName||byName.index!==m.index||byName.order!==m.order)?codeOf(m.index)+'_'+pad(m.order)+'_'+base:base; image = await deps.saveImage(fs.readFileSync(item.file),name,item.match?.keywords || [],m?{sectionId:sections[m.index].id,order:m.order,slot:plans.get(sections[m.index].id)?.slots.find(s=>s.order===m.order&&s.kind==='image'),manifest:item.manifest?{tipo:/^IA$/i.test(item.manifest.tipo)?'IA':/^REAL$/i.test(item.manifest.tipo)?'REAL':'sin declarar',fuente:String(item.manifest.fuente||'').slice(0,500)}:null}:null); }
      catch (error) { errors.push(path.basename(item.relative) + ': ' + error.message); continue; }
      if (!item.match) { unmatched.push(path.basename(item.relative)); continue; }
      const id = sections[item.match.index].id;
      if (!bySection.has(id)) bySection.set(id, []);
      bySection.get(id).push({ id: image.id, order: item.match.order });
      if(sectionId)occupied.add(item.match.order);
      occupiedByPart.get(id)?.add(item.match.order);
    }
    for (const [sectionId, ids] of bySection) await deps.assign(sectionId, ids);
    const parts = [...bySection].map(([sectionId, ids]) => {
      const index = sections.findIndex(s => s.id === sectionId);
      return { sectionId, code: codeOf(index), name: describePart(sections[index]), count: ids.length };
    });
    return { parts, added: parts.reduce((n, p) => n + p.count, 0), unmatched, errors, emptyZips, skippedExisting, outside, locked, imageFiles:pending.length };
  } finally {
    // Limpieza sin bloquear el resultado: si Windows retiene un archivo, se reintenta luego.
    try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch { setTimeout(() => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch {} }, 30000).unref?.(); }
  }
}

module.exports = { pendingOf, openParts, externalPhoto, validSearchPhoto, entryFor, visiblePhoto, SHAPES, shapeAt, requirements, summaryPlan, freezePlan, mergeLayouts, packLayouts, buildPrompt, matchFile, nameParts, importPack, extractZip, walkFolder, codeOf, describePart, IMAGE_EXT };
