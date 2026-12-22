'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),sharp=require('sharp');
const E=require('../backend/anime-engines.cjs'),S=require('../backend/anime-scene.cjs'),A=require('../backend/anime-art.cjs'),V=require('../backend/direct-visual-search.cjs'),P=require('../backend/direct-image-pack.cjs'),AI=require('../backend/editor-ai.cjs');
const tmp=t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'anime-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;};
const drawing=n=>A.render(S.sanitize({place:A.PLACES[n%A.PLACES.length],action:'corre',colors:['#c8102e','#ffffff']}),'nube'+n);
const json=(status,body)=>({ok:status<400,status,headers:{get:()=>'application/json'},text:async()=>JSON.stringify(body),json:async()=>body});
const keys={cloud:()=>({key:'clave',account:'a'.repeat(32),enabled:true,local:false}),available:()=>false};
const scene=()=>S.fromText({text:'marcó un golazo',teams:['Boca Juniors']});

test('las frases se convierten en escenas del catálogo y las de niños son siempre cotidianas',()=>{
 assert.equal(S.fromText({text:'Levantó la copa con Boca Juniors'}).action,'trofeo');
 assert.deepEqual(S.fromText({text:'x',teams:['Boca Juniors']}).colors,['#103f99','#f3b229']);
 assert.notDeepEqual(S.fromText({text:'Marcó ante el Real Madrid',rivals:['Real Madrid']}).colors,S.kitOf('Real Madrid'));
 for(const x of ['Tevez de niño lloró por la muerte de su amigo','A los 13 años firmó un contrato','cuando tenía 9 años'])for(let v=0;v<12;v++){
  const s=S.fromText({text:x},v);assert.equal(s.child,true);assert.ok(S.CHILD.some(c=>c.place===s.place&&c.action===s.action),x+' '+v);}
 const forced=S.sanitize({place:'vestuario',action:'triste',child:true});assert.ok(S.CHILD.some(c=>c.place===forced.place&&c.action===forced.action));
 assert.equal(S.isChild('jugó 10 años en Europa'),false);
 assert.equal(S.fromText({text:'La muerte de su compañero'}).action,'vacio');
});
test('el protagonista conserva colores y aspecto en todo el video',()=>{
 const all=['marcó un golazo','lloró en el vestuario','de niño soñaba'].map(text=>S.fromText({text,title:'Historia de un crack'}));
 assert.equal(new Set(all.map(s=>s.look+s.colors.join())).size,1);assert.equal(S.fromText({text:'de niño jugaba en un potrero'}).place,'potrero');assert.equal(S.fromText({text:'de niño su familia era humilde'}).place,'barrio');
});
test('lo que se envía a la nube nunca lleva nombres propios ni texto del guion',()=>{
 const p=S.prompt(S.fromText({text:'Carlos Tevez marcó con Boca Juniors ante River Plate',title:'La historia de Carlos Tevez',teams:['Boca Juniors']}));
 assert.doesNotMatch(p,/tevez|carlos|boca|river/i);assert.match(p,/anonymous/);
 assert.match(S.prompt(S.sanitize({child:true,place:'potrero',action:'conduce'})),/fully clothed/);
});
test('la IA de texto solo puede elegir valores del catálogo',async()=>{
 const ai={available:()=>true,ask:async()=>({data:{escenas:[{order:1,place:'potrero',action:'conduce',child:true},{order:2,place:'cárcel',action:'pelea'},{order:9,place:'estadio',action:'corre'}]}})};
 assert.deepEqual(Object.keys(await S.direct(ai,{slots:[{order:1,text:'a'},{order:2,text:'b'}]})),['1']);
});
test('el armador dibuja todo el catálogo a 1920×1080',async()=>{
 for(const place of A.PLACES)assert.equal(await E.sane(await A.render(S.sanitize({place,action:'espaldas'}),place)),null,place);
 for(const action of A.POSES)assert.equal(await E.sane(await A.render({place:'estadio',action,time:'dia'},action)),null,action);
 for(const object of A.OBJECTS)assert.equal(await E.sane(await A.render({place:'oficina',object,mood:'luz'},object)),null,object);
 const m=await sharp(await A.render({place:'estadio',action:'grupo',mood:'confeti'},'z')).metadata();assert.deepEqual([m.width,m.height],[1920,1080]);
});
test('nube: pide a Cloudflare con su formato, amplía el resultado y cuenta el cupo',async t=>{
 const root=tmp(t);let seen;const img=await drawing(1);
 const e=E.create({root,ai:keys,fetcher:async(url,o)=>{seen={url,o};return json(200,{success:true,result:{image:img.toString('base64')}});}});
 const before=e.left(),r=await e.produce({scene:scene()});
 assert.equal(r.engine,'nube');assert.match(seen.url,/accounts\/a{32}\/ai\/run\/@cf\/black-forest-labs\/flux-2-klein-4b$/);assert.equal(seen.o.headers.Authorization,'Bearer clave');
 assert.equal(seen.o.body.get('width'),'1024');assert.equal(seen.o.headers['Content-Type'],undefined);
 const m=await sharp(r.buffer).metadata();assert.deepEqual([m.width,m.height],[1920,1080]);assert.equal(e.left(),before-1);assert.ok(before>=90&&before<=96);
});
test('cupo agotado: no insiste y el armador entrega; al día siguiente la nube vuelve',async t=>{
 const root=tmp(t);let calls=0,day=Date.UTC(2026,11,21,12);const img=await drawing(2);
 const e=E.create({root,ai:keys,now:()=>day,fetcher:async()=>{calls++;return calls===1?json(429,{errors:[{code:3036,message:'You have used up your daily free allocation'}]}):json(200,{result:{image:img.toString('base64')}});}});
 assert.equal((await e.produce({scene:scene()})).engine,'armador');assert.equal((await e.produce({scene:scene()})).engine,'armador');assert.equal(calls,1);assert.equal(e.left(),0);
 day+=864e5;e.begin();assert.equal((await e.produce({scene:scene()})).engine,'nube');
});
test('con varias a la vez nunca pasa del cupo gratis, y un fallo lo devuelve',async t=>{
 const root=tmp(t),file=path.join(root,'Recursos','Directos','anime-cupo.json');fs.mkdirSync(path.dirname(file),{recursive:true});
 const today=new Date().toISOString().slice(0,10);fs.writeFileSync(file,JSON.stringify({day:today,used:E.DAILY-60-E.MODELS[0].cost*2,images:0}));
 let calls=0;const img=await drawing(3),e=E.create({root,ai:keys,fetcher:async()=>{calls++;await new Promise(r=>setTimeout(r,20));return json(200,{result:{image:img.toString('base64')}});}});
 const all=await Promise.all([1,2,3,4,5].map(seed=>e.produce({scene:scene(),seed})));
 assert.equal(calls,2);assert.equal(all.filter(x=>x.engine==='nube').length,2);assert.equal(all.filter(x=>x.engine==='armador').length,3);
 assert.ok(JSON.parse(fs.readFileSync(file)).used<=E.DAILY-60);
 const root2=tmp(t),f=E.create({root:root2,ai:keys,fetcher:async()=>json(400,{errors:[{code:3003,message:'x'}]})}),n=f.left();await f.produce({scene:scene()});assert.equal(f.left(),n);
});
test('clave incorrecta, sin internet o modelo de pago: siempre hay imagen',async t=>{
 let calls=0;const bad=E.create({root:tmp(t),ai:keys,fetcher:async()=>{calls++;return json(401,{errors:[{code:10000,message:'Authentication error'}]});}});
 assert.equal((await bad.produce({scene:scene()})).engine,'armador');assert.equal(calls,1);await assert.rejects(bad.test(),/clave o el Account ID/);
 const off=E.create({root:tmp(t),ai:keys,fetcher:async()=>{throw Error('fetch failed');}});assert.equal((await off.produce({scene:scene()})).engine,'armador');
 const urls=[],img=await drawing(4),paid=E.create({root:tmp(t),ai:keys,fetcher:async url=>{urls.push(url);return /klein/.test(url)?json(403,{errors:[{code:5035,message:'requires paid'}]}):json(200,{result:{image:img.toString('base64')}});}});
 assert.equal((await paid.produce({scene:scene()})).engine,'nube');assert.equal(urls.length,2);assert.match(urls[1],/flux-1-schnell/);
});
test('control de calidad: máximo dos intentos y pasa al siguiente motor',async t=>{
 let made=0,checked=0;const img=await drawing(5),ai={...keys,available:()=>true,ask:async(q,o)=>{checked++;assert.equal(o.images.length,1);return {data:{ok:false,motivo:'tres piernas'}};}};
 const e=E.create({root:tmp(t),ai,fetcher:async()=>{made++;return json(200,{result:{image:img.toString('base64')}});}});e.begin();
 assert.equal((await e.produce({scene:scene()})).engine,'armador');assert.equal(made,2);assert.equal(checked,2);
 const black=await sharp({create:{width:1024,height:576,channels:3,background:'#000'}}).png().toBuffer();assert.match(await E.sane(black),/vacía|negra/);assert.match(await E.sane(Buffer.from('no')),/dañado/);
});
test('IA del PC: solo en este equipo y solo si se activa',async t=>{
 const img=await drawing(6),urls=[],make=(over)=>E.create({root:tmp(t),ai:{cloud:()=>({key:'',account:'',...over}),available:()=>false},fetcher:async url=>{urls.push(url);return json(200,/samplers/.test(url)?[]:{images:[img.toString('base64')]});}});
 assert.equal((await make({local:false}).produce({scene:scene()})).engine,'armador');assert.equal(urls.length,0);
 assert.equal((await make({local:true,localUrl:'http://malo.example:7860'}).produce({scene:scene()})).engine,'local');assert.ok(urls.every(u=>u.startsWith('http://127.0.0.1:7860/')));
});
test('foto real con estilo anime: funciona con OpenCV y nunca en escenas de niños',{timeout:60000},async t=>{
 const root=tmp(t),file=path.join(root,'jugador ñandú.png');fs.writeFileSync(file,await drawing(7));
 const e=E.create({root,ai:{cloud:()=>({}),available:()=>false},runtime:async()=>({exe:process.env.RECORDS_PYTHON||(process.platform==='win32'?'python':'python3'),args:[path.join(__dirname,'..','animation','worker.py')]})});
 const r=await e.produce({scene:scene(),photo:async()=>({file})});assert.equal(r.engine,'foto',e.notes().join());assert.equal((await sharp(r.buffer).metadata()).width,1920);
 let asked=false;assert.equal((await e.produce({scene:S.fromText({text:'de niño'}),photo:async()=>{asked=true;return {file};}})).engine,'armador');assert.equal(asked,false);
});
test('claves de Cloudflare: se validan, se guardan cifradas y no salen a la interfaz',t=>{
 const vault={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from([...x].reverse().join('')),decryptString:b=>[...b.toString()].reverse().join('')},root=tmp(t),ai=AI.create(root,vault),token='Tk'+'x'.repeat(38);
 assert.throws(()=>ai.setCloudflare({key:token,account:'corto'}),/Account ID/);assert.throws(()=>ai.setCloudflare({key:'x',account:'b'.repeat(32)}),/API Token/);
 const s=ai.setCloudflare({key:token,account:'B'.repeat(32)});assert.equal(s.cloudflare.connected,true);assert.doesNotMatch(JSON.stringify(s),new RegExp(token));
 assert.doesNotMatch(fs.readFileSync(path.join(root,'Recursos','Directos','ia.json'),'utf8'),new RegExp(token));assert.equal(ai.cloud().key,token);
 assert.throws(()=>ai.setOptions({animeLocalUrl:'http://otro.com'}),/este PC/);assert.equal(ai.setOptions({animeEnabled:false}).anime.enabled,false);assert.equal(ai.setCloudflare({}).cloudflare.connected,false);
});

// ── Recorrido completo: buscar → crear → colocar en la línea de tiempo ──
function project(t,{ai=keys,fetcher=async()=>{throw Error('sin red');},enabled=true,search=async()=>({results:[]})}={}){
 const root=tmp(t),text='Carlos Tevez de niño jugaba en el barrio. Marcó un golazo increíble. Levantó la copa con sus compañeros. La hinchada gritaba su nombre. Lloró en el vestuario por la derrota. Firmó un contrato de millones.';
 const section=(id,n)=>({id,number:n,title:'Parte '+n,text,take:{id:'t'+id,duration:26},imageIds:[],layouts:[],cuts:[],steps:{}}),clone=x=>JSON.parse(JSON.stringify(x));
 let p={id:'v',title:'La historia de Carlos Tevez',images:[],settings:{},sections:[section('a',1),section('b',2)]},seq=0;
 const ds={read:()=>clone(p),write:(_,n)=>(p=clone(n),clone(p)),updateSection:(_,d)=>(Object.assign(p.sections.find(s=>s.id===d.sectionId),clone(d.patch)),clone(p)),
  saveImage:async(_,id,b,{name,source,tags})=>{const m=await sharp(b).metadata();const image={id:'i'+(++seq),name,source,tags,width:m.width,height:m.height,file:name};p.images.push(clone(image));return {image,project:clone(p)};}};
 const sent=[],engines=E.create({root,ai,fetcher,library:require('../backend/direct-library.cjs')});
 return {root,read:()=>clone(p),edit:f=>f(p),sent,engine:V.create({root,directStore:ds,ai:null,fetcher:async()=>{throw Error('sin red');},search,send:x=>sent.push(x),creator:enabled?{...engines,enabled:()=>true}:null})};
}
test('un solo botón deja el video completo, sin huecos ni imágenes repetidas, aunque no haya internet',{timeout:180000},async t=>{
 const f=project(t),r=await f.engine.run('v'),p=f.read(),holes=r.report.parts.reduce((n,x)=>n+x.pending+x.review+x.unprocessed,0);
 assert.equal(holes,0);assert.ok(r.createdTotal>=8);assert.equal(r.report.generated,r.createdTotal);
 for(const s of p.sections){const l=s.layouts.filter(x=>x.imageId);assert.ok(l.length>=4);for(const x of l){const img=p.images.find(i=>i.id===x.imageId);assert.equal(img.source.assetType,'IA');assert.equal(img.source.recreation,true);assert.ok(P.externalPhoto(img));assert.ok(P.visiblePhoto(p,img));}}
 const placed=p.sections.flatMap(s=>s.layouts.map(l=>l.imageId)).filter(Boolean);assert.equal(new Set(placed).size,placed.length);
 const h=p.images.map(i=>i.source.hash);assert.equal(new Set(h).size,h.length);
 assert.ok(f.sent.some(x=>/Completando imágenes… \d+ de \d+/.test(x.message||'')));
 // Repetir no crea nada más.
 assert.equal((await f.engine.run('v')).createdTotal,0);
});
test('cambiar una ilustración crea otra distinta al momento, sin volver a buscar fotos',{timeout:180000},async t=>{
 let searches=0;const f=project(t,{search:async()=>{searches++;return {results:[]};}});await f.engine.run('v');
 const s=f.read().sections[0],l=s.layouts.find(x=>x.imageId),old=f.read().images.find(i=>i.id===l.imageId),n=searches;
 const r=await f.engine.reject({id:'v',sectionId:'a',imageId:l.imageId}),now=r.project.sections[0].layouts.find(x=>Math.abs(x.start-l.start)<.03),img=r.project.images.find(i=>i.id===now.imageId);
 assert.equal(searches,n);assert.equal(r.createdTotal,1);assert.notEqual(img.id,old.id);assert.notEqual(img.source.sceneKey,old.source.sceneKey);assert.equal(now.end,l.end);
});
test('respeta lo aprobado, se puede apagar y el comprobador crea al instante',{timeout:180000},async t=>{
 const off=project(t,{enabled:false}),r=await off.engine.run('v');assert.equal(r.createdTotal,0);assert.ok(r.report.pending>0);
 const f=project(t);f.edit(p=>{p.sections[1].approved=true;});const before=f.read().sections[1];await f.engine.run('v');assert.deepEqual(f.read().sections[1],before);
 const g=project(t),made=await g.engine.toAI({id:'v',sectionId:'a',order:1});assert.ok(made.image.id);assert.equal(g.read().images.length,1);
});
test('detener corta la creación sin dejar nada a medias',{timeout:60000},async t=>{
 const f=project(t),job=f.engine.run('v');setTimeout(()=>f.engine.cancel(),900);const r=await job;assert.equal(r.canceled,true);
 const p=f.read();for(const s of p.sections)for(const l of s.layouts)if(l.imageId)assert.ok(p.images.some(i=>i.id===l.imageId));assert.equal(f.engine.busy(),false);
});
