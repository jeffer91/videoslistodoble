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
