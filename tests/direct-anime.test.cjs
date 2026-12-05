'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../backend/direct-anime.cjs');
test('rotación estable solo entre secciones principales',()=>{
 const sections=[{id:'intro',intro:true},{id:'1',part:{group:'g',index:0}},{id:'1b',part:{group:'g',index:1}},{id:'2'},{id:'3'},{id:'4'},{id:'5'}];
 const project={sections,settings:{transitions:{}}};
 assert.deepEqual(sections.slice(1).map(s=>A.resolve(project,s).style),['electric','electric','manga','epic','neon','electric']);
 project.settings.transitions={cardStyle:'neon',cardIntensity:0,cardPhoto:false};
 assert.deepEqual(A.resolve(project,sections[1]),{style:'neon',intensity:0,photo:false});
});
test('cartelas deterministas, título completo, escape XML y variantes distintas',()=>{
 const title='¿QUÉ CAMBIÓ EN EL FORMATO DEL MUNDIAL SUB-20 Y CÓMO SE CLASIFICAN LAS SELECCIONES?';
 assert.equal(A.layoutTitle(title).lines.join(' '),title);
 const svgs=A.STYLES.map(style=>A.svg({label:'Sección 03',title,style,intensity:75}));
 assert.equal(new Set(svgs).size,4);
 assert.ok(svgs.every(s=>s.includes('width="1920"')&&s.endsWith('</svg>')));
 assert.ok(A.svg({label:'Sección 01',title:'A & B',style:'epic'}).includes('A &amp; B'));
 assert.equal(svgs[0],A.svg({label:'Sección 03',title,style:'electric',intensity:75}));
});
test('rasteriza las cuatro cartelas originales en Full HD',async()=>{
 const sharp=require('sharp');
 for(const style of A.STYLES){
  const png=await sharp(Buffer.from(A.svg({label:'Sección 04',title:'El camino al Mundial',style}))).png().toBuffer();
  const m=await sharp(png).metadata();assert.equal(m.width,1920);assert.equal(m.height,1080);assert.equal(m.hasAlpha,true);
 }
});
