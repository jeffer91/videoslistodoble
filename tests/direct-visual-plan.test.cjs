'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../backend/direct-visual-plan.cjs'), L=require('../renderer/direct-layout.js'), P=require('../backend/direct-image-pack.cjs');
test('ritmo variable, cámara sin archivo, continuidad y nombres compatibles',()=>{
 const s={id:'a',intro:true,title:'Gancho',text:'[RITMO: rápido] Estos jugadores cambian el fútbol. [CÁMARA: primer plano] Para mí es sorprendente. [RITMO: lento] Ahora analizamos los datos con calma.',take:{id:'t',duration:24},cuts:[],imageIds:[],layouts:[]};
 const x=V.slots(s);assert.ok(x.some(z=>z.kind==='camera'));assert.ok(x.some(z=>z.kind==='image'&&z.to-z.from<3));assert.equal(x[0].from,0);assert.equal(x.at(-1).to,24);assert.ok(x.every((z,i)=>!i||z.from===x[i-1].to));assert.ok(!L.stripMarks(s.text).includes('CÁMARA'));
 const p={title:'Prueba',sections:[s],images:[]};assert.equal(P.requirements(p)[0].count,x.filter(z=>z.kind==='image').length);assert.match(P.buildPrompt(p),/PRESENTADOR: no buscar imagen/);assert.equal(P.packLayouts(p,s).length,x.length);
});

test('reconoce una imagen ya colocada por búsqueda inteligente sin nombre de ZIP',()=>{
 const s={id:'a',title:'Prueba',text:'Un gol en la final.',take:{id:'t',duration:10},cuts:[],imageIds:['existing'],layouts:[{start:0,end:5,layout:'B',imageId:'existing',source:'auto'}]};
 const p={title:'Prueba',sections:[s],images:[{id:'existing',name:'Foto de la final.jpg'}]};
 const plan=P.requirements(p)[0];assert.equal(plan.have,1);assert.equal(plan.missing,1);assert.match(P.buildPrompt(p),/YA DISPONIBLE/);assert.equal(P.packLayouts(p,s)[0].imageId,'existing');
});

test('el ritmo automático respeta un primer plano aunque la foto original lo cubra',()=>{
 const rhythm=require('../backend/direct-rhythm.cjs');
 const s={id:'a',text:'[RITMO: rápido] Estos jugadores cambian el fútbol. [CÁMARA: primer plano] Yo creo que son excelentes. [RITMO: lento] Aquí están sus cifras.',take:{id:'t',duration:24},cuts:[],imageIds:['x'],layouts:[{start:0,end:24,layout:'B',imageId:'x',source:'auto'}]};
 const p={sections:[s],images:[{id:'x',name:'foto'}],settings:{rhythm:{seconds:4}}};
 const camera=V.cameraRanges(s);assert.ok(camera.length);
 const result=rhythm.apply(p,s);assert.ok(result.layouts.some(l=>l.reason?.includes('primer plano')));
 for(const c of camera)assert.ok(result.layouts.filter(l=>l.start<c.end-0.05&&l.end>c.start+0.05).every(l=>!l.imageId));
});
