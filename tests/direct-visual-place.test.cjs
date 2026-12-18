'use strict';
// Con el almacén real de la app: lo encontrado tiene que terminar EN la línea de tiempo, compuesto y con efecto.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),sharp=require('sharp');
const ds=require('../backend/direct-store.cjs'),V=require('../backend/direct-visual-search.cjs'),P=require('../backend/direct-image-pack.cjs'),smart=require('../backend/image-smart.cjs');
const TEXT='Harry Kane fue el gran goleador del Tottenham durante muchos años y la afición nunca dejó de cantar su nombre. Harry Kane salió después al Bayern y volvió a marcar desde el primer partido con una facilidad enorme para todos.';
async function fixture(t,{titles,ai=null,verifyPhoto,linked=false}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-place-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'Proyectos'),{recursive:true});
 let p=ds.createProject(root,{title:'Harry Kane: la historia'});
 p=ds.importScript(root,{id:p.id,text:'SECCIÓN 01 · EL COMIENZO\n\n'+TEXT});
 for(const s of p.sections)s.take={id:'toma-'+s.id,duration:20,original:'x.mp4'};
 ds.write(root,p);
 const images=new Map();let n=0;const queries=[];
 const engine=V.create({root,directStore:ds,ai,verifyPhoto,fetcher:async()=>{throw Error('sin red');},
  search:async(q,{order})=>{queries.push(q);return {results:titles.map((title,i)=>({url:'https://prensa.example/'+order[0]+'-'+i+'.jpg',page:'https://prensa.example/nota-'+order[0]+'-'+i,title,engine:order[0]}))};},
  sourceEvidence:async()=>({linked,caption:linked?'Foto':'',title:''}),
  download:async c=>{if(!images.has(c.url)){const k=++n,raw=Buffer.from(Array.from({length:81},(_,i)=>(i*i*(k*37+11)+k*91*i)%256));const buffer=await sharp(raw,{raw:{width:9,height:9,channels:1}}).resize(1600,k%2?900:1600,{kernel:'nearest',fit:'fill'}).jpeg().toBuffer();images.set(c.url,{buffer,hash:await smart.dhash(buffer)});}return images.get(c.url);}});
 return {root,id:p.id,engine,queries,read:()=>ds.read(root,p.id)};
}
const placed=s=>s.layouts.filter(l=>l.imageId);
test('sin IA de visión: todo el video queda montado con composición y efecto, no en «Por revisar»',async t=>{
 const f=await fixture(t,{titles:['Harry Kane celebra un gol con el Tottenham','Harry Kane Tottenham entrenamiento','Harry Kane Bayern']});
 const r=await f.engine.run(f.id),s=f.read().sections.find(x=>x.take&&/Kane/.test(x.text)),row=P.summaryPlan(f.read()).find(x=>x.sectionId===s.id);
 assert.ok(row.need>=3);assert.equal(row.placed,row.need);assert.equal(r.report.review,0);assert.equal(r.report.unplaced,0);assert.equal(r.report.provisional,row.need);
 for(const l of placed(s)){assert.ok(require('../renderer/direct-layout.js').usesImage(l.layout));assert.ok(l.composed);assert.ok(l.effect);assert.equal(l.source,'auto');}
 assert.ok(new Set(placed(s).map(l=>l.effect)).size>1,'los efectos se alternan');
 assert.equal(new Set(placed(s).map(l=>l.imageId)).size,row.need,'sin fotos repetidas');
 assert.match(P.buildPrompt(f.read(),{sectionId:s.id}),/TOTAL PENDIENTES: 0/);
});
test('la ✕ pone otra al instante en el mismo lugar y aprobar Imágenes confirma las demás',async t=>{
 const f=await fixture(t,{titles:['Harry Kane celebra un gol con el Tottenham','Harry Kane Tottenham entrenamiento','Harry Kane Bayern']});
 await f.engine.run(f.id);const s=f.read().sections.find(x=>/Kane/.test(x.text)),old=placed(s)[0],asked=f.queries.length;
 const r=await f.engine.reject({id:f.id,sectionId:s.id,order:null,imageId:old.imageId}),now=r.project.sections.find(x=>x.id===s.id).layouts.find(l=>Math.abs(l.start-old.start)<.02);
 assert.equal(r.cached,true);assert.equal(f.queries.length,asked);assert.ok(now.imageId);assert.notEqual(now.imageId,old.imageId);assert.equal(now.end,old.end);assert.equal(now.effect,old.effect);
 const order=P.summaryPlan(r.project).find(x=>x.sectionId===s.id).slots.find(x=>x.imageId===now.imageId).order;
 assert.equal((await f.engine.accept({id:f.id,sectionId:s.id,order})).report.real,1);
 const done=ds.approveSection(f.root,{id:f.id,sectionId:s.id,step:'imagenes'});
 assert.equal(f.engine.report(done).provisional,0);
});
test('una candidata que ya estaba «Por revisar» pasa a la línea de tiempo al volver a buscar',async t=>{
 const f=await fixture(t,{titles:[]});await f.engine.run(f.id);
 let p=f.read(),s=p.sections.find(x=>/Kane/.test(x.text));const slot=P.requirements(p).find(x=>x.sectionId===s.id).slots.find(x=>x.kind==='image'),key=V.keyFor(p,s,slot);
 const jpg=await sharp({create:{width:1200,height:800,channels:3,background:'#357'}}).jpeg().toBuffer();
 const {image}=await ds.saveImage(f.root,f.id,jpg,{name:'P01_01.jpg',source:{provider:'bing',slotOrigin:'review-search',title:'Harry Kane con el Tottenham',url:'https://prensa.example/kane.jpg',pageUrl:'https://prensa.example/kane',visualCheck:{status:'unverified',reason:'Sin IA'},evidence:{linked:true,caption:'Harry Kane'}}});
 p=f.read();s=p.sections.find(x=>x.id===s.id);s.visualSearch.entries[slot.order]={status:'review',key,candidateId:image.id};ds.write(f.root,p);
 const r=await f.engine.run(f.id);assert.equal(r.report.provisional,1);assert.ok(f.read().sections.find(x=>x.id===s.id).layouts.some(l=>l.imageId===image.id));
});
test('lo que no nombra al protagonista o la IA rechaza sigue sin entrar',async t=>{
 const a=await fixture(t,{titles:['Estadio del Tottenham vacío','Paisaje de montaña']});await a.engine.run(a.id);
 for(const x of P.summaryPlan(a.read()).flatMap(r=>r.slots).filter(x=>/Harry Kane/.test(x.text||'')))assert.ok(!x.imageId,'una frase que nombra a Kane no acepta otra foto');
 const none=await fixture(t,{titles:['Paisaje de montaña']});assert.equal((await none.engine.run(none.id)).report.provisional,0);
 const b=await fixture(t,{titles:['Harry Kane Tottenham'],linked:true,verifyPhoto:async()=>({status:'mismatch',reason:'otro jugador'})});assert.equal((await b.engine.run(b.id)).report.provisional,0);
 const c=await fixture(t,{titles:['Harry Kane Tottenham'],linked:true,verifyPhoto:async()=>({status:'unverified',reason:'dudoso'})});assert.ok((await c.engine.run(c.id)).report.provisional>0);
});
test('género y categoría contrarios al guion se descartan',()=>{
 const s={title:'Ecuador',text:'Ecuador juega el Sudamericano Sub-20 masculino.'},p={title:'Sudamericano Sub-20 masculino'},slot={text:'Ecuador juega el torneo'},c=title=>({title,url:'https://a.example/x.jpg',page:''});
 assert.equal(V.support(p,s,slot,c('Ecuador femenino Sub-20')),null);assert.equal(V.support(p,s,slot,c('Ecuador Sub-17 masculino')),null);assert.ok(V.support(p,s,slot,c('Ecuador Sub-20 Sudamericano')));
 assert.equal(V.support(p,s,slot,c('Colombia Sub-20 Sudamericano')),null);
});

test('una frase general acepta una foto del tema; una que nombra a alguien, no',()=>{
 const p={title:'Sudamericano Sub-20 2027'},s={title:'El futuro del continente',text:'Treinta elegidos y veinte alternativas. Chile, Brasil y Ecuador buscan el título.'},c=title=>({title,url:'https://a.example/x.jpg',page:''});
 const general={text:'candidatos, treinta elegidos y veinte alternativas. Algunos'};
 assert.ok(V.support(p,s,general,c('Chile Sub-20 celebra un gol')));assert.equal(V.support(p,s,general,c('Chile femenino Sub-20')),null);assert.equal(V.support(p,s,general,c('Receta de cocina')),null);
 assert.equal(V.support(p,s,{text:'y entonces Messi apareció otra vez'},c('Chile Sub-20 celebra un gol')),null);
 assert.equal(V.support(p,s,{text:'Ecuador llega como favorito'},c('Chile Sub-20 celebra un gol')),null);
});
test('búsqueda global en una parte aprobada: solo llena el hueco, respeta lo demás y la deja por revisar',async t=>{
 const titles=['Harry Kane celebra un gol con el Tottenham','Harry Kane Tottenham entrenamiento','Harry Kane Bayern'],f=await fixture(t,{titles});await f.engine.run(f.id);
 let p=f.read(),s=p.sections.find(x=>/Kane/.test(x.text));const hole=placed(s)[1],keep=placed(s).filter(l=>l!==hole);
 Object.assign(keep[0],{source:'manual',effect:'impacto'});s.layouts=s.layouts.filter(l=>l!==hole);s.imageIds=s.imageIds.filter(i=>i!==hole.imageId);p.images=p.images.filter(i=>i.id!==hole.imageId);
 s.visualSearch.entries={};s.steps={limpiar:{at:'x'},imagenes:{at:'x'},extras:{at:'x'}};s.approved={at:'x'};ds.write(f.root,p);
 const before=JSON.stringify(f.read().sections.find(x=>x.id===s.id).layouts);
 await f.engine.run(f.id);assert.equal(JSON.stringify(f.read().sections.find(x=>x.id===s.id).layouts),before,'sin la opción, lo aprobado no se toca');
 const r=await f.engine.run(f.id,{includeApproved:true}),now=f.read().sections.find(x=>x.id===s.id);
 assert.deepEqual(r.reopened,[s.id]);assert.equal(now.steps.imagenes,null);assert.ok(now.steps.limpiar&&now.steps.extras);assert.equal(now.approved,null);
 assert.equal(placed(now).length,keep.length+1);
 for(const k of keep){const same=now.layouts.find(l=>l.imageId===k.imageId);for(const x of ['start','end','layout','effect'])assert.equal(same[x],k[x],x);}
});
test('si no encuentra nada para una parte aprobada, sigue aprobada e igual',async t=>{
 const f=await fixture(t,{titles:[]});let p=f.read(),s=p.sections.find(x=>/Kane/.test(x.text));s.steps={limpiar:{at:'x'},imagenes:{at:'x'},extras:{at:'x'}};s.approved={at:'x'};ds.write(f.root,p);
 const before=f.read().sections.find(x=>x.id===s.id),r=await f.engine.run(f.id,{includeApproved:true}),now=f.read().sections.find(x=>x.id===s.id);
 assert.deepEqual(r.reopened,[]);assert.ok(now.approved&&now.steps.imagenes);assert.equal(JSON.stringify(now.layouts),JSON.stringify(before.layouts));
});
test('guía pegada: manda en la búsqueda, respeta «evitar» y sobrevive al guardado',async t=>{
 const f=await fixture(t,{titles:['Harry Kane celebra con Inglaterra','Harry Kane trofeo Bayern','Harry Kane Tottenham gol']});
 const ask=f.engine.guidePrompt(f.id);assert.match(ask.text,/NO generes imágenes/);assert.match(ask.text,/P01_01 \|/);
 const codes=P.summaryPlan(f.read()).flatMap(r=>r.slots.filter(x=>x.kind==='image').map(x=>x.name.replace('.jpg','')));
 const got=f.engine.importGuides(f.id,JSON.stringify(Object.fromEntries(codes.map((c,i)=>[c,{buscar:'Harry Kane guia '+i,sujeto:['Harry Kane'],evitar:['Inglaterra']}]))));
 assert.equal(got.added,codes.length);assert.deepEqual(got.missing,[]);assert.equal(f.engine.guideStatus(f.read()).guided,codes.length);
 await f.engine.run(f.id);assert.ok(f.queries.some(q=>/guia 0/.test(q)));
 const p=f.read(),used=p.sections.flatMap(placed).map(l=>p.images.find(i=>i.id===l.imageId).source.title);assert.ok(used.length);assert.ok(used.every(x=>!/Inglaterra/.test(x)));
 assert.throws(()=>f.engine.importGuides(f.id,'hola'),/No encontré/);
});
test('aprende: «época incorrecta» descarta ese año y lo aprobado se reutiliza de tu biblioteca',async t=>{
 const f=await fixture(t,{titles:['Harry Kane Tottenham 2012','Harry Kane Tottenham 2012 entreno','Harry Kane Tottenham 2018']});
 await f.engine.run(f.id);let p=f.read(),s=p.sections.find(x=>/Kane/.test(x.text));const l=placed(s).find(l=>/2012/.test(p.images.find(i=>i.id===l.imageId).source.title));
 const r=await f.engine.reject({id:f.id,sectionId:s.id,order:null,imageId:l.imageId,reason:'epoca'}),now=r.project.sections.find(x=>x.id===s.id).layouts.find(x=>Math.abs(x.start-l.start)<.02);
 if(now.imageId)assert.doesNotMatch(r.project.images.find(i=>i.id===now.imageId).source.title,/2012/);
 const library=require('../backend/direct-library.cjs'),g=await fixture(t,{titles:[]});
 const jpg=await sharp({create:{width:1600,height:900,channels:3,background:'#246'}}).jpeg().toBuffer();await library.add(g.root,jpg,{name:'kane',source:{url:'https://mia.example/k.jpg',title:'Harry Kane con el Tottenham',assetType:'REAL'},approved:true});
 assert.ok((await g.engine.run(g.id)).report.provisional>=1,'sin internet usa la foto propia');
});
test('una foto mía estirada cubre varios intervalos: no falta nada ni se busca de más',async t=>{
 const f=await fixture(t,{titles:['Harry Kane Tottenham a','Harry Kane Tottenham b','Harry Kane Tottenham c']});let p=f.read(),s=p.sections.find(x=>/Kane/.test(x.text));
 const jpg=await sharp({create:{width:1200,height:800,channels:3,background:'#357'}}).jpeg().toBuffer(),{image}=await ds.saveImage(f.root,f.id,jpg,{name:'mia.jpg',source:{provider:'propia'}});
 ds.updateSection(f.root,{id:f.id,sectionId:s.id,patch:{imageIds:[image.id],layouts:[{start:0,end:12,layout:'B',imageId:image.id,effect:'brillo',source:'manual'},{start:12,end:20,layout:'A',source:'auto'}]}});
 await f.engine.run(f.id);const row=P.summaryPlan(f.read()).find(x=>x.sectionId===s.id);assert.equal(row.placed,row.need);assert.equal(row.unplaced,0);
 p=f.read();const on=new Set(p.sections.flatMap(x=>x.layouts.map(l=>l.imageId)));assert.ok(row.slots.filter(x=>x.imageId).every(x=>on.has(x.imageId)),'lo contado se ve en la línea de tiempo');
});
