'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),sharp=require('sharp');
const ds=require('../backend/direct-store.cjs'),V=require('../backend/direct-visual-search.cjs'),P=require('../backend/direct-image-pack.cjs'),C=require('../backend/story-cards.cjs'),S=require('../backend/image-scene.cjs');
const spec=(text,section=text)=>{const p={title:'La historia'},s={title:'Parte',text:section};return C.specFor({text,order:1},S.understand(p,s,{text,order:1}));};

test('el gráfico sale solo de lo que dice la frase',()=>{
 assert.deepEqual(spec('Ecuador perdió 2 a 1 ante Brasil.').data,{a:'Ecuador',b:'Brasil',sa:1,sb:2,comp:'',year:''});
 assert.deepEqual(spec('Kendry Páez ganó tres títulos con Independiente del Valle.').data,{n:3,label:'títulos',who:'Kendry Páez'});
 assert.equal(spec('Kendry Páez marcó 9 goles en 7 partidos.').data.items.length,2);
 assert.deepEqual(spec('Llegó al Chelsea Moisés Caicedo desde Independiente del Valle.').data,{who:'Moisés Caicedo',teams:['Independiente del Valle','Chelsea']});
 for(const t of ['Kendry Páez ganó títulos.','Messi ganó más de 40 títulos.','A Messi le faltan 3 goles para el récord.','Kendry Páez no marcó 5 goles.','Ecuador y Brasil jugaron 2 a 1.','El arquero recibió 4 goles esa noche.','Ganó 3 de 5 partidos.','Kendry Páez soñaba con jugar.'])
  assert.ok(!spec(t)?.strong,t);
 assert.deepEqual(spec('Kendry Páez dijo: «Vengo a ganar la copa con mi país».').data,{quote:'Vengo a ganar la copa con mi país',who:'Kendry Páez'});
 assert.equal(spec('Lionel Messi y Cristiano Ronaldo marcaron 900 goles.').data.who,'','una cifra de dos personas no se le pone a una');
});
test('ningún texto se sale del gráfico y todos se dibujan',async()=>{
 const long='Independiente del Valle de Sangolquí',name='Pierre-Emerick Aubameyang Rodríguez';
 for(const [k,d] of [['dato',{value:'1.283',label:'goles en competiciones internacionales',who:name}],['datos',{items:['goles','asistencias','partidos','títulos'].map(label=>({value:'1283',label})),who:name}],['trofeos',{n:8,label:'balones de oro',who:name}],['marcador',{a:long,b:'República Democrática del Congo',sa:10,sb:12,comp:'Sudamericano Sub-20',year:2027}],['versus',{a:name,b:long}],['trayectoria',{who:name,teams:Array(5).fill(long)}],['cita',{quote:'Vine a ganar '.repeat(10).trim(),who:name}],['fecha',{day:30,month:'septiembre',year:'2026'}]]){
  const svg=C.svg(k,d);for(const m of svg.matchAll(/<text x="([\d.-]+)"[^>]*font-size="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]*)</g)){const w=C.widthOf(m[4],Number(m[2]),/Segoe UI','Inter/.test(m[0])),x=Number(m[1]);if(m[4]==='11')continue;assert.ok((m[3]==='middle'?x-w/2:x)>=0&&(m[3]==='middle'?x+w/2:x+w)<=C.W,k+': '+m[4]);}
  const i=await sharp(await C.render(k,d)).metadata();assert.deepEqual([i.width,i.height],[1920,1080]);
 }
});

async function fixture(t,text,title=q=>q){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'comprobar-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'Proyectos'),{recursive:true});
 let p=ds.createProject(root,{title:'Harry Kane: la historia'});p=ds.importScript(root,{id:p.id,text:'SECCIÓN 01 · EL COMIENZO\n\n'+text});
 for(const s of p.sections)s.take={id:'toma-'+s.id,duration:20,original:'x.mp4'};ds.write(root,p);let n=0;const images=new Map();
 const engine=V.create({root,directStore:ds,ai:null,fetcher:async()=>{throw Error('sin red');},sourceEvidence:async()=>({linked:false,caption:'',title:''}),
  search:async(q,{order})=>({results:[0,1,2,3].map(i=>({url:'https://prensa.example/'+order[0]+'-'+encodeURIComponent(q)+i+'.jpg',page:'https://prensa.example/n'+i,title:title('Harry Kane Tottenham gol')+' '+i,engine:order[0]}))}),
  download:async c=>{if(!images.has(c.url)){const k=++n,raw=Buffer.from(Array.from({length:81},(_,i)=>(i*i*(k*37+11)+k*91*i)%256));const buffer=await sharp(raw,{raw:{width:9,height:9,channels:1}}).resize(1600,900,{kernel:'nearest',fit:'fill'}).jpeg().toBuffer();images.set(c.url,{buffer,hash:await require('../backend/image-smart.cjs').dhash(buffer)});}return {...c,...images.get(c.url),width:1600,height:900};}});
 return {root,id:p.id,engine,read:()=>ds.read(root,p.id)};
}
const TEXT='Harry Kane fue el gran goleador del Tottenham durante muchos años y la afición nunca dejó de cantar su nombre. Harry Kane salió después al Bayern y volvió a marcar desde el primer partido con una facilidad enorme para todos.';
test('comprobar no cambia nada; señala y solo actúa cuando la persona decide',async t=>{
 const f=await fixture(t,TEXT);await f.engine.run(f.id);let p=f.read(),before;
 const img=p.images.find(i=>p.sections.some(s=>s.layouts.some(l=>l.imageId===i.id)));img.source.title='Harry Kane tabla de posiciones';ds.write(f.root,p);before=JSON.stringify(f.read());
 const r=f.engine.inspect(f.id),x=r.items.find(i=>i.imageId===img.id);assert.equal(x.advice,'cambiar');assert.match(x.reasons[0],/logo, una tabla/);assert.ok(x.spans.length&&x.audio&&x.file);
 assert.equal(JSON.stringify(f.read()),before);
 await f.engine.accept({id:f.id,sectionId:x.sectionId,order:x.order});const ok=f.engine.inspect(f.id).items.find(i=>i.key===x.key);assert.equal(ok.advice,'bien');assert.ok(ok.confirmed);
 const ai=f.engine.toAI({id:f.id,sectionId:x.sectionId,order:x.order}).project;assert.ok(!ai.sections.some(s=>s.layouts.some(l=>l.imageId===x.imageId)));
 assert.match(P.buildPrompt(ai,{sectionId:x.sectionId}),/ILUSTRACIÓN CON IA/);assert.ok(!f.engine.inspect(f.id).items.some(i=>i.key===x.key));
 await f.engine.run(f.id);const again=P.summaryPlan(f.read()).find(z=>z.sectionId===x.sectionId).slots.find(z=>z.order===x.order);assert.ok(!again.imageId,'la búsqueda general respeta lo reservado para IA');
 await f.engine.run(f.id,{sectionId:x.sectionId,order:x.order});assert.ok(P.summaryPlan(f.read()).find(z=>z.sectionId===x.sectionId).slots.find(z=>z.order===x.order).imageId,'pedirlo a mano sí busca');
});
test('tus fotos y las de IA no se comprueban, y una parte aprobada no se toca',async t=>{
 const f=await fixture(t,TEXT);await f.engine.run(f.id);let p=f.read();const items=f.engine.inspect(f.id).items,[a,b,c]=items;
 p.images.find(i=>i.id===a.imageId).source.slotOrigin='import';p.images.find(i=>i.id===b.imageId).source.assetType='IA';ds.write(f.root,p);
 const keys=f.engine.inspect(f.id).items.map(x=>x.key);assert.ok(!keys.includes(a.key)&&!keys.includes(b.key)&&keys.includes(c.key));
 p=f.read();p.sections.find(s=>s.id===c.sectionId).steps={...p.sections.find(s=>s.id===c.sectionId).steps,limpiar:true,imagenes:true};ds.write(f.root,p);
 assert.ok(f.engine.inspect(f.id).items.every(x=>x.locked));assert.throws(()=>f.engine.toAI({id:f.id,sectionId:c.sectionId,order:c.order}));await assert.rejects(f.engine.toGraphic({id:f.id,sectionId:c.sectionId,order:c.order}));
});
test('una frase con cifra se puede cambiar por un gráfico en el mismo lugar, y quitarlo busca una foto',async t=>{
 const f=await fixture(t,'Harry Kane marcó 280 goles con el Tottenham. Harry Kane jugó muy bien durante muchos años y la afición nunca dejó de cantar su nombre en cada partido de liga.');
 await f.engine.run(f.id);let p=f.read();const g=p.images.find(i=>i.source?.graphicKind);assert.equal(g?.source.graphicKind,'dato');
 const at=P.summaryPlan(p).flatMap(r=>r.slots.map(x=>({...x,sectionId:r.sectionId}))).find(x=>x.imageId===g.id);
 await f.engine.reject({id:f.id,sectionId:at.sectionId,order:at.order,imageId:g.id});p=f.read();const x=f.engine.inspect(f.id).items.find(i=>i.sectionId===at.sectionId&&i.order===at.order);
 assert.ok(x.imageId);assert.notEqual(x.imageId,g.id);assert.equal(x.advice,'grafico');const old=p.sections.flatMap(s=>s.layouts).find(l=>l.imageId===x.imageId);
 const r=await f.engine.toGraphic({id:f.id,sectionId:x.sectionId,order:x.order}),now=r.project.sections.flatMap(s=>s.layouts).find(l=>l.imageId===r.image.id);assert.equal(now.start,old.start);assert.equal(now.end,old.end);
});
