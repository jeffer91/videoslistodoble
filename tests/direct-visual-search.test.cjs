'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const V=require('../backend/direct-visual-search.cjs'),P=require('../backend/direct-image-pack.cjs');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-search-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const section=(id,text)=>({id,number:1,title:id,text,take:{id:'take-'+id,duration:5},imageIds:[],layouts:[],cuts:[],steps:{}});
 let p={id:'test',title:'Sudamericano Sub-20 masculino',images:[],sections:[section('a','El seleccionado ecuatoriano juega el torneo.'),section('b','El equipo colombiano disputa el torneo.'),{...section('c','Parte aprobada.'),approved:true}]};
 const clone=x=>JSON.parse(JSON.stringify(x)), read=()=>clone(p),write=(_,next)=>{p=clone(next);return read();};
 let seq=0,queries=[];
 const ds={read,write,updateSection:(_,data)=>{Object.assign(p.sections.find(s=>s.id===data.sectionId),clone(data.patch));return read();},
 saveImage:async(_,id,buffer,{name,source,tags})=>{const image={id:'i'+(++seq),name,source,tags,width:1920,height:1080,file:'dummy.jpg'};p.images.push(clone(image));return {image,project:read()};}};
 const urls=(label)=>({url:'https://example.org/'+label+'.jpg',page:'https://example.org/'+label,engine:'bing',title:label});
 const hashes={wrong:'0000000000000000',good:'ffffffffffffffff',other:'aaaaaaaaaaaaaaaa',doubt:'5555555555555555'};
 const engine=V.create({root,directStore:ds,ai:null,brain:null,fetcher:async()=>{throw Error('No red');},
 search:async(q)=>{queries.push(q);return {results:q.includes('colombiano')?[urls('doubt')]:[urls('wrong'),urls('good'),urls('other')]};},
 sourceEvidence:async()=>({linked:true,caption:'Fuente exacta'}),
 download:async(c)=>({buffer:Buffer.from(c.title),hash:hashes[c.title]}),
 verifyPhoto:async(ai,b,p,s,slot,c)=>({status:c.title==='wrong'?'mismatch':c.title==='doubt'?'unverified':'compatible',reason:c.title})});
 return {root,read,write,engine,queries};
}
test('búsqueda de video completo: descarta incompatibles, no coloca incertidumbre, preserva aprobaciones',async t=>{
 const f=fixture(t),locked=f.read().sections[2];
 const result=await f.engine.run('test');
 assert.equal(result.report.real,1);assert.equal(result.report.review,1);assert.equal(result.report.parts[2].locked,true);
 assert.deepEqual(f.read().sections[2],locked);
 assert.equal(f.read().images.some(i=>i.source.title==='wrong'),false);
 const a=f.read().sections[0],b=f.read().sections[1];
 assert.equal(a.imageIds.length,1);assert.equal(b.imageIds.length,0);
 assert.equal(P.externalPhoto(f.read().images.find(i=>i.source.title==='doubt')),false);
 assert.match(P.buildPrompt(f.read(),{sectionId:'b'}),/REVISIÓN|REVISAR|CONFIRMAR/);
 const first=a.imageIds[0],replaced=await f.engine.reject({id:'test',sectionId:'a',order:1,imageId:first,reason:'contexto'});
 assert.equal(replaced.project.images.find(i=>i.id===first).source.visualRejected,true);
 assert.notEqual(replaced.project.sections[0].imageIds[0],first);
 assert.equal(replaced.project.images.find(i=>i.id===replaced.project.sections[0].imageIds[0]).source.title,'other');
 const accepted=await f.engine.accept({id:'test',sectionId:'b',order:1});assert.equal(accepted.report.review,0);assert.equal(accepted.report.real,2);
 assert.ok(V.feedback(f.root,Object.values(f.read().sections[0].visualSearch.entries)[0].key).some(e=>e.reason==='contexto'));
});
test('informe seguro sin haber grabado; búsqueda global exige todas las tomas',async t=>{
 const f=fixture(t),p=f.read();delete p.sections[0].take;f.write(null,p);
 assert.equal(f.engine.report(f.read()).recorded,2);
 await assert.rejects(f.engine.run('test'),/Graba todas/);
});
test('la evidencia debe vincular la imagen concreta y no solo el título',()=>{
 const c={url:'https://example.org/sudamericano.jpg'};
 assert.equal(V.linkedEvidence('<title>Sudamericano</title><img src="otra.jpg">',c).linked,false);
 assert.equal(V.linkedEvidence('<img src="sudamericano.jpg" alt="Selección masculina Sub-20">',c).linked,true);
});

test('X usa una reserva validada sin red y conserva posición, duración y efecto',async t=>{
 const f=fixture(t),r=await f.engine.run('test'),p=f.read(),s=p.sections[0];
 assert.equal(r.report.alternatives,1);
 const reserve=p.images.find(i=>i.source.slotOrigin==='reserve-search');
 assert.ok(reserve);assert.equal(P.externalPhoto(reserve),false);
 s.layouts[0]={...s.layouts[0],start:.2,end:4.8,source:'manual',effect:'brillo',layout:'H2'};
 f.write(null,p);
 const before=f.queries.length,old=s.layouts[0];
 const next=await f.engine.reject({id:'test',sectionId:'a',imageId:s.imageIds[0]});
 assert.equal(next.cached,true);assert.equal(f.queries.length,before);
 const l=next.project.sections[0].layouts.find(x=>x.imageId===reserve.id);
 assert.deepEqual([l.start,l.end,l.effect,l.layout,l.source],[old.start,old.end,old.effect,old.layout,old.source]);
 assert.equal(next.report.alternatives,0);
 assert.equal(next.project.images.find(i=>i.id===s.imageIds[0]).source.visualRejected,true);
});
test('cambiar guion invalida candidata y reserva: no se confirma ni se oculta del ZIP',async t=>{
 const f=fixture(t);await f.engine.run('test');const p=f.read();
 p.sections[1].text='Una jugadora estadounidense de la selección mayor.';
 p.sections[0].text='Un club francés profesional.';
 f.write(null,p);
 assert.equal(f.engine.report(f.read()).review,0);
 assert.equal(P.requirements(f.read())[0].have,0);
 assert.match(P.buildPrompt(f.read(),{sectionId:'b'}),/P02_01.jpg.*PENDIENTE/);
 await assert.rejects(f.engine.accept({id:'test',sectionId:'b',order:1}),/contexto actual/);
 assert.equal(P.visiblePhoto(f.read(),p.images.find(i=>i.source.slotOrigin==='verified-search')),false);
});
test('vínculo exacto del atributo src o srcset y solo de la foto correcta',()=>{
 const c={url:'https://example.org/media/player.jpg',page:'https://example.org/news'};
 assert.equal(V.linkedEvidence('<img src="https://other.example/player.jpg" alt="Otra foto">',c).linked,false);
 assert.equal(V.linkedEvidence('<img src="https://example.org/other.jpg" alt="player.jpg">',c).linked,false);
 assert.equal(V.linkedEvidence('<img srcset="/media/player.jpg 1200w, /media/small.jpg 400w" alt="Jugador exacto">',c).caption,'Jugador exacto');
 assert.equal(V.localSpec({text:'Marcó 20 goles o más'}),null);
});
test('el escudo rechazado no se selecciona otra vez aunque siga en la caché local',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-crest-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const C=require('../backend/image-context.cjs'),origResolve=C.resolve,origImage=C.entityImage;
 t.after(()=>{C.resolve=origResolve;C.entityImage=origImage;});
 C.resolve=async()=>({id:'Q123',name:'Ecuador'});C.entityImage=async()=>'/tmp/crest.png';
 const clone=x=>JSON.parse(JSON.stringify(x));let n=0,p={id:'x',title:'Escudos',images:[],sections:[{id:'s',number:1,title:'Ecuador',text:'[IMAGEN: escudo de Ecuador] Escudo de Ecuador.',take:{id:'t',duration:5},steps:{},imageIds:[],layouts:[],cuts:[]}]};
 const ds={read:()=>clone(p),write:(_,x)=>(p=clone(x),clone(p)),updateSection:(_,x)=>(Object.assign(p.sections[0],clone(x.patch)),clone(p)),saveImage:async(_,id,input,{name,source,tags})=>{const image={id:'i'+(++n),name,source,tags,width:500,height:500,file:'dummy.jpg'};p.images.push(image);return {image,project:clone(p)};}};
 const engine=V.create({root,directStore:ds,fetcher:async()=>{throw Error('no red')},search:async()=>({results:[]})});
 const first=await engine.run('x');assert.equal(first.report.real,1);
 const result=await engine.reject({id:'x',sectionId:'s',order:1,reason:'otra'});
 assert.equal(result.report.real,0);assert.equal(result.report.pending,1);assert.equal(p.images.length,1);
});
