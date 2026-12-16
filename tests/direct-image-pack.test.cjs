'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const pack = require('../backend/direct-image-pack.cjs');

const sections = [
  { id: 'a', intro: true, number: 0, title: 'Gancho', text: 'Nadie esperaba lo que pasó en 1999. [IMAGEN: Camp Nou]', part: null },
  { id: 'b', number: 1, title: 'Los inicios', text: 'Primer tema narrable.', part: { group: 'g1', label: '1.1', title: 'Primer tema', index: 0, count: 2 } },
  { id: 'c', number: 1, title: 'Los inicios', text: 'Segundo tema narrable.', part: { group: 'g1', label: '1.2', title: 'Segundo tema', index: 1, count: 2 } },
  { id: 'd', number: 2, title: 'La final', text: 'Texto de la final.', part: null }
];
const project = { title: 'Récord imposible', sections };

// ZIP mínimo sin compresión para las pruebas (sin dependencias externas).
function makeZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.from(content);
    const fileName = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(fileName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fileName, data);
    centrals.push(central, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

test('el prompt da un código por parte, nombres de archivo y narración sin marcas', () => {
  const text = pack.buildPrompt(project);
  for (const code of ['[P01] Introducción', '[P02] SECCIÓN 01 · 1.1 Primer tema', '[P03] SECCIÓN 01 · 1.2 Segundo tema', '[P04] SECCIÓN 02 · La final']) assert.ok(text.includes(code), code);
  assert.match(text, /PRIMERO IMÁGENES REALES/);
  assert.match(text, /Usa IA solo cuando/);
  assert.match(text, /minimalistas, sencillas, con muy poco texto y muy didácticas/);
  assert.match(text, /NO la generes/);
  assert.ok(!/Commons|licencia/i.test(text), 'Sin licencias ni Creative Commons: eso lo decide el usuario');
  assert.match(text, /CUADRADA 1:1/); assert.match(text, /VERTICAL 9:16/);
  assert.ok(!text.includes('[IMAGEN'), 'Las marcas del guion no se envían como narración');
});

test('cada nombre de archivo o carpeta encuentra su parte y su orden', () => {
  const m = name => { const r = pack.matchFile(name, sections); return r && { index: r.index, order: r.order }; };
  assert.deepEqual(m('P03_02.jpg'), { index: 2, order: 2 });
  assert.deepEqual(m('p4.png'), { index: 3, order: 0 });
  assert.deepEqual(m('1.2_01.webp'), { index: 2, order: 1 });
  assert.deepEqual(m('Seccion 1.1 - foto_3.jpg'), { index: 1, order: 3 });
  assert.deepEqual(m('intro_1.jpg'), { index: 0, order: 1 });
  assert.deepEqual(pack.matchFile('P03_01_uruguay-campeón-1977.jpg', sections), { index: 2, order: 1, keywords: ['uruguay', 'campeon', '1977'] });
  assert.deepEqual(pack.matchFile('1.1_02 Brasil final.png', sections), { index: 1, order: 2, keywords: ['brasil', 'final'] });
  assert.equal(m('fotos/P02/estadio.jpg').index, 1);
  assert.equal(m('P09_01.jpg'), null, 'Un código inexistente no se asigna a otra parte');
  assert.equal(m('estadio.jpg'), null);
});

test('subir fotos y ZIP reparte por partes en orden y no extrae rutas peligrosas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-test-'));
  try {
    const zip = path.join(dir, 'imagenes.zip');
    fs.writeFileSync(zip, makeZip([
      ['P02/P02_02.jpg', 'b2'], ['P02/P02_01.jpg', 'b1'], ['1.2_01.png', 'c1'],
      ['../fuera.jpg', 'x'], ['C:/Windows/mal.jpg', 'x'], ['virus.exe', 'x'], ['__MACOSX/._P02_01.jpg', 'x'], ['sin-codigo.jpg', 'u']
    ]));
    const loose = path.join(dir, 'P04_01.jpg');
    fs.writeFileSync(loose, 'd1');
    const saved = [], assigned = {};
    const result = await pack.importPack(project, [zip, loose, path.join(dir, 'notas.txt')], {
      saveImage: async (input, name) => { saved.push({ name, content: Buffer.from(input).toString('utf8') }); return { id: 'img-' + name }; },
      assign: async (sectionId, entries) => { assigned[sectionId] = entries.map(e => e.id); }
    });
    assert.deepEqual(assigned.b, ['img-P02_01.jpg', 'img-P02_02.jpg']);
    assert.deepEqual(assigned.c, ['img-1.2_01.png']);
    assert.deepEqual(assigned.d, ['img-P04_01.jpg']);
    assert.equal(result.added, 4);
    assert.deepEqual(result.unmatched, ['sin-codigo.jpg']);
    assert.ok(!saved.some(s => s.content === 'x'), 'No se importan rutas fuera del ZIP, ejecutables ni archivos ocultos');
    assert.ok(result.errors.some(e => e.includes('notas.txt')));
    assert.ok(result.errors.some(e => e.includes('ruta no permitida')));
    assert.ok(!fs.existsSync(path.join(dir, '..', 'fuera.jpg')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('un ZIP dañado se informa sin detener el resto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-test-'));
  try {
    const zip = path.join(dir, 'roto.zip');
    fs.writeFileSync(zip, 'no es un zip');
    const ok = path.join(dir, 'P01_01.jpg');
    fs.writeFileSync(ok, 'a');
    const result = await pack.importPack(project, [zip, ok], { saveImage: async (f, name) => ({ id: name }), assign: async () => {} });
    assert.equal(result.added, 1);
    assert.ok(result.errors.some(e => e.startsWith('roto.zip')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('una carpeta completa con subcarpetas y ZIP dentro se reparte por partes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-folder-'));
  try {
    const folder = path.join(dir, 'Imagenes video');
    fs.mkdirSync(path.join(folder, 'P02'), { recursive: true });
    fs.mkdirSync(path.join(folder, '1.2'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'P02', 'estadio.jpg'), 'b');
    fs.writeFileSync(path.join(folder, '1.2', 'copa_02.png'), 'c2');
    fs.writeFileSync(path.join(folder, '1.2', 'copa_01.png'), 'c1');
    fs.writeFileSync(path.join(folder, 'notas.txt'), 'x');
    fs.writeFileSync(path.join(folder, 'final.zip'), makeZip([['P04_01.jpg', 'd']]));
    const entries = pack.walkFolder(folder);
    assert.equal(entries.length, 4, 'Solo imágenes y ZIP');
    const assigned = {};
    const result = await pack.importPack(project, entries, { saveImage: async (f, name) => ({ id: name }), assign: async (s, entries) => { assigned[s] = entries.map(e => e.id); } });
    assert.deepEqual(assigned, { b: ['estadio.jpg'], c: ['copa_01.png', 'copa_02.png'], d: ['P04_01.jpg'] });
    assert.equal(result.added, 4);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('cada foto con palabras clave se coloca en la frase donde se dicen', () => {
  const intel = require('../backend/direct-intel.cjs');
  const text = 'Así empezó todo aquel torneo juvenil en Sudamérica hace décadas. Uruguay fue campeón de la primera edición del torneo con una generación brillante. ' +
    'Años después Brasil dominó la competición con figuras que llegarían a Europa. Y hoy la historia continúa con nuevas selecciones jóvenes.';
  const section = { id: 's', number: 1, title: 'Historia', text, imageIds: ['br', 'uy'], layouts: [], take: { id: 't', duration: 40 } };
  const project = { sections: [section], images: [
    { id: 'br', name: 'P02_01_brasil-domino.jpg', tags: ['brasil', 'domino'], width: 1600, height: 900 },
    { id: 'uy', name: 'P02_02_uruguay-campeon.jpg', tags: ['uruguay', 'campeon'], width: 1600, height: 900 }
  ] };
  const { layouts } = intel.propose(project, section);
  const at = id => layouts.find(l => l.imageId === id);
  assert.ok(at('uy') && at('br'), 'Las dos fotos se usan');
  assert.ok(at('uy').start < at('br').start, 'Uruguay aparece antes que Brasil, como en la narración');
  assert.match(at('uy').reason, /uruguay/);
});


test('prompt por parte: duración útil real, redondeo y códigos globales', () => {
  const q={...project,sections:sections.map((s,i)=>({...s,take:i===0?{duration:37}:i===1?{duration:10}:null,cuts:i===0?[{start:0,end:2}]:[],imageIds:[]})),images:[]};
  assert.deepEqual(pack.requirements(q).map(x=>x.count),[7,2,0,0]);
  const text=pack.buildPrompt(q,{sectionId:'b'});
  assert.match(text,/Imágenes EXACTAS: 2/); assert.match(text,/P02_02\.jpg/); assert.ok(!text.includes('[P01]'));
  assert.match(pack.buildPrompt(q),/Sin grabación/);
  // Formas alternadas en el orden del video: nunca dos iguales seguidas, y la parte 2 sigue donde quedó la 1.
  const shapes = [...pack.buildPrompt(q).matchAll(/→ (HORIZONTAL|CUADRADA|VERTICAL)/g)].map(m => m[1]);
  assert.equal(shapes.length, 9);
  for (let i = 1; i < shapes.length; i++) assert.notEqual(shapes[i], shapes[i - 1]);
  assert.ok(new Set(shapes).size === 3);
  const two = [...text.matchAll(/→ (HORIZONTAL|CUADRADA|VERTICAL)/g)].map(m => m[1]);
  assert.deepEqual(two, shapes.slice(7));
  for (let i = 1; i < pack.SHAPES.length; i++) assert.notEqual(pack.SHAPES[i], pack.SHAPES[i - 1]);
  assert.notEqual(pack.SHAPES[0], pack.SHAPES.at(-1), 'Tampoco al dar la vuelta');
});
test('paquete respeta orden, cortes y duración máxima de cinco segundos', () => {
  const Layout=require('../renderer/direct-layout.js');
  const section={...sections[0],take:{duration:13},cuts:[{start:4,end:6}],imageIds:['c','a','b']};
  const q={sections:[section],images:[{id:'a',name:'P01_01.jpg'},{id:'b',name:'P01_02.jpg'},{id:'c',name:'P01_03.jpg'}]};
  const list=pack.packLayouts(q,section), ranges=Layout.kept(section.cuts,13);
  assert.deepEqual(list.map(x=>x.imageId),['a','b','c']);
  assert.ok(list.every(x=>Layout.mapTime(ranges,x.end)-Layout.mapTime(ranges,x.start)<=5+1e-8));
  assert.equal(list.at(-1).end,13);
  section.imageIds=['a','c']; assert.deepEqual(pack.packLayouts(q,section).map(x=>x.imageId),['a',null,'c']);
});


test('eliminar fotos del proyecto conserva grabación, cortes, audio y clips', () => {
  const ds=require('../backend/direct-store.cjs');
  const store=require('../backend/store.cjs');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clear-pack-'));
  try {
    store.ensureRoot(root);
    let p=ds.createProject(root,{title:'Prueba limpieza'});
    p=ds.addSection(root,{id:p.id,title:'Historia',text:'Narración'});
    const s=p.sections[0];
    s.take={id:'take',duration:20,original:'Tomas/original.webm'};
    s.cuts=[{start:1,end:2,enabled:true}];
    p.images=[{id:'foto',file:'Imagenes/foto.jpg'},{id:'clip',kind:'video',file:'Imagenes/clip.jpg',clip:'Imagenes/clip.mp4'}];
    p.audio=[{id:'musica',file:'Audio/musica.mp3'}];
    s.imageIds=['foto','clip']; s.layouts=[{id:'l1',start:0,end:5,imageId:'foto',layout:'B'},{id:'l2',start:5,end:9,imageId:'clip',layout:'B'}];
    s.transition.image='foto'; p.settings.background.imageId='foto'; p.settings.cta.endscreenImage='foto';
    fs.writeFileSync(ds.resolveFile(root,p.id,'Imagenes/foto.jpg'),'foto');
    fs.writeFileSync(ds.resolveFile(root,p.id,'Imagenes/clip.jpg'),'clip');
    ds.write(root,p);
    const r=ds.clearImages(root,{id:p.id});
    assert.equal(r.removed,1); assert.deepEqual(r.project.images.map(x=>x.id),['clip']);
    assert.deepEqual(r.project.sections[0].take,s.take); assert.deepEqual(r.project.sections[0].cuts,s.cuts);
    assert.deepEqual(r.project.audio,p.audio); assert.deepEqual(r.project.sections[0].imageIds,['clip']);
    assert.equal(r.project.sections[0].layouts.length,1); assert.equal(r.project.settings.cta.endscreenImage,'auto');
    assert.ok(!fs.existsSync(ds.resolveFile(root,p.id,'Imagenes/foto.jpg'))); assert.ok(fs.existsSync(ds.resolveFile(root,p.id,'Imagenes/clip.jpg')));
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test('ZIP de referencias sin fotos no importa nada ni toca las imágenes existentes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pack-references-'));
 try{const zip=path.join(dir,'P01_referencias.zip');fs.writeFileSync(zip,makeZip([['P01_guia_de_descarga.txt','solo enlaces']]));
 const p={...project,sections:sections.map(s=>({...s,take:{duration:20},cuts:[],imageIds:[],layouts:[]})),images:[]};
 const r=await pack.importPack(p,[zip],{saveImage:async()=>{throw Error('No debe guardar');},assign:async()=>{throw Error('No debe asignar');}},{sectionId:'a'});
 assert.equal(r.added,0);assert.equal(r.imageFiles,0);assert.deepEqual(r.emptyZips,['P01_referencias.zip']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('importar una parte conserva fotos existentes e ignora las otras partes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pack-scope-'));
 try{const zip=path.join(dir,'imagenes.zip');fs.writeFileSync(zip,makeZip([['P01_01.jpg','old'],['P01_02.jpg','new'],['P02_01.jpg','other']]));
 const p={...project,sections:sections.map((s,i)=>({...s,take:{duration:20},cuts:[],imageIds:i===0?['old']:[],layouts:[]})),images:[{id:'old',name:'P01_01.jpg'}]};
 const saved=[],assigned=[];
 const r=await pack.importPack(p,[zip],{saveImage:async(_,name)=>{saved.push(name);return{id:name}},assign:async(id)=>assigned.push(id)},{sectionId:'a'});
 assert.deepEqual(saved,['P01_02.jpg']);assert.deepEqual(assigned,['a']);assert.deepEqual(r.skippedExisting,['P01_01.jpg']);assert.deepEqual(r.outside,['P02_01.jpg']);assert.equal(r.added,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('rellena solo huecos de la subsección y mantiene composiciones manuales exactas',()=>{
 const s={...sections[1],take:{id:'t',duration:20},cuts:[],imageIds:['old','b2','b3','b4'],layouts:[{id:'manual1',start:0,end:5,layout:'B',imageId:'old',source:'manual',effect:'brillo'}]};
 const p={sections:[sections[0],s],images:[{id:'old',name:'otro.jpg'},{id:'b2',name:'P02_02.jpg',width:100,height:100},{id:'b3',name:'P02_03.jpg'},{id:'b4',name:'P02_04.jpg'}]};
 assert.equal(pack.requirements(p)[1].placed,1);assert.equal(pack.requirements(p)[1].unplaced,3);
 const out=pack.mergeLayouts(p,s);assert.deepEqual(out[0],s.layouts[0]);assert.deepEqual(out.map(l=>l.imageId),['old','b2','b3','b4']);
 s.layouts=out;assert.equal(pack.requirements(p)[1].placed,4);assert.equal(pack.requirements(p)[1].unplaced,0);
});
test('plan guardado conserva códigos al cortar la toma',()=>{
 const s={...sections[1],take:{id:'t',duration:20},cuts:[],imageIds:[],layouts:[]};const p={sections:[s],images:[]};
 assert.equal(pack.freezePlan(p,s.id),true);s.cuts=[{start:0,end:5}];
 assert.deepEqual(pack.requirements(p)[0].slots.map(x=>x.order),[2,3,4]);assert.equal(pack.freezePlan(p,s.id),false);
});

test('importación completa no vuelve a guardar una foto ya asignada',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pack-global-existing-'));
 try{const zip=path.join(dir,'fotos.zip');fs.writeFileSync(zip,makeZip([['P01_01.jpg','existente'],['P01_02.jpg','nueva']]));
 const p={sections:[{...sections[0],take:{id:'t',duration:20},cuts:[],imageIds:['old'],layouts:[]}],images:[{id:'old',name:'P01_01.jpg'}]};
 const saved=[];const r=await pack.importPack(p,[zip],{saveImage:async(_,name)=>{saved.push(name);return{id:name}},assign:async()=>{}});
 assert.deepEqual(saved,['P01_02.jpg']);assert.deepEqual(r.skippedExisting,['P01_01.jpg']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('el ZIP exacto desplaza una foto automática larga, no la manual, y se recupera al reimportar',async()=>{
 const s={...sections[1],take:{id:'t',duration:20},cuts:[],imageIds:['auto','manual','b1','b2','b3'],layouts:[{id:'auto1',start:0,end:10,layout:'B',imageId:'auto',source:'auto'},{id:'manual1',start:15,end:20,layout:'B',imageId:'manual',source:'manual'}]};
 const p={sections:[sections[0],s],images:[{id:'auto',name:'foto buscador'},{id:'manual',name:'m'},{id:'b1',name:'P02_01.jpg'},{id:'b2',name:'P02_02.jpg'},{id:'b3',name:'P02_03.jpg'}]};
 const q=pack.requirements(p)[1];assert.equal(q.assigned.get(1),'b1');assert.equal(q.assigned.get(2),'b2');assert.equal(q.placed,1);
 const out=pack.mergeLayouts(p,s);assert.deepEqual(out.map(x=>[x.start,x.end,x.imageId]),[[0,5,'b1'],[5,10,'b2'],[10,15,'b3'],[15,20,'manual']]);assert.deepEqual(out.at(-1),s.layouts[1]);
 s.layouts=out;assert.equal(pack.requirements(p)[1].placed,4);
});

test('un prompt maestro solo de la subsección activa, con contexto, descarga real y anime minimalista',()=>{
 const s={...sections[1],text:'Sudamericano Sub-20 masculino 2027. Paraguay busca el título. [IMAGEN: Selección masculina de Paraguay Sub-20]',take:{id:'t',duration:12},cuts:[],imageIds:[],layouts:[]};
 const p={title:'Sudamericano Sub-20 masculino 2027',sections:[sections[0],s,sections[2]],images:[]};
 const prompt=pack.buildPrompt(p,{sectionId:s.id});
 assert.match(prompt,/\[P02\]/);assert.doesNotMatch(prompt,/\[P01\]|\[P03\]/);assert.match(prompt,/entrega juntas TODAS/);assert.match(prompt,/Descárgala tú/);assert.match(prompt,/Supercampeones/);assert.match(prompt,/minimalistas/);assert.match(prompt,/masculino con femenino/);assert.match(prompt,/P02_01\.jpg/);
});
test('fotos automáticas antiguas no ocupan slots ni se reutilizan',()=>{
 const s={...sections[1],take:{id:'t',duration:10},cuts:[],imageIds:['old','own'],layouts:[{start:0,end:5,layout:'B',source:'auto',imageId:'old'}]};
 const p={sections:[sections[0],s],images:[{id:'old',name:'P02_01.jpg',source:{provider:'bing',slotOrigin:'search'}},{id:'own',name:'P02_02.jpg',source:{provider:'propia',slotOrigin:'import'}}]};
 const q=pack.requirements(p)[1];assert.equal(q.missing,1);assert.equal(q.assigned.get(2),'own');assert.equal(q.assigned.has(1),false);assert.deepEqual(pack.mergeLayouts(p,s).map(l=>l.imageId),[null,'own']);
});
test('manifiesto opcional valida el tiempo sin cambiar el montaje',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pack-manifest-'));
 try{const zip=path.join(dir,'fotos.zip');fs.writeFileSync(zip,makeZip([['P02_01.jpg','x'],['P02_02.jpg','y'],['manifiesto.json',JSON.stringify({imagenes:[{archivo:'P02_01.jpg',parte:'P02',inicio:0,fin:5,tipo:'IA'},{archivo:'P02_02.jpg',parte:'P02',inicio:0,fin:5,tipo:'REAL'}]})]]));
 const s={...sections[1],take:{id:'t',duration:10},cuts:[],imageIds:[],layouts:[]},p={sections:[sections[0],s],images:[]};
 const saved=[];const r=await pack.importPack(p,[zip],{saveImage:async(_,name,tags,ctx)=>{saved.push([name,ctx.manifest.tipo]);return{id:name}},assign:async()=>{}},{sectionId:s.id});
 assert.deepEqual(saved,[['P02_01.jpg','IA']]);assert.equal(r.added,1);assert.ok(r.errors.some(x=>x.includes('manifiesto no coincide')));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
