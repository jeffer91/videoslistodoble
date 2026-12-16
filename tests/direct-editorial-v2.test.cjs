'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../renderer/direct-profiles.js'),G=require('../backend/direct-graphics.cjs'),L=require('../renderer/direct-layout.js');
test('perfiles y gráficos explícitos sin datos inventados',()=>{assert.equal(P.detect('30 joyas sudamericanas'),'ranking');assert.equal(P.detect('Messi vs Ronaldo'),'comparacion');assert.equal(G.parseEditorial('barras | Goles | 2024=12 | 2025=14').rows.length,2);assert.equal(G.parseEditorial('linea | Datos | 2024=no sé | 2025=3'),null);assert.equal(L.stripMarks('[GRÁFICO: ficha | Nombre | Club=Equipo] Hola').trim(),'Hola');});

test('gráficos se generan como PNG real y contienen dos fotos cuando corresponde',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),sharp=require('sharp'),root=fs.mkdtempSync(path.join(os.tmpdir(),'editorial-'));
 try{
  for(const text of ['ficha | Jugador | Club=Equipo | Edad=20','barras | Goles | 2024=12 | 2025=14','linea | Valor | 2024=8 | 2025=12','cronologia | Carrera | 2022=Debut | 2025=Club','comparacion | Goles | A=12 | B=15']){
   const file=await G.editorialCard(root,G.parseEditorial(text));const meta=await sharp(file).metadata();assert.equal(meta.width,1600);assert.equal(meta.height,900);
  }
  const photos=[];for(const [i,c] of ['#aa2222','#2244aa'].entries()){const file=path.join(root,i+'.jpg');await sharp({create:{width:300,height:400,channels:3,background:c}}).jpeg().toFile(file);photos.push({key:String(i),file});}
  const result=await G.editorialCard(root,G.parseEditorial('fotos | Comparación | A=uno | B=dos'),photos);
  const left=await sharp(result).extract({left:400,top:450,width:1,height:1}).removeAlpha().raw().toBuffer(),right=await sharp(result).extract({left:1130,top:450,width:1,height:1}).removeAlpha().raw().toBuffer();
  assert.ok(left[0]>left[2]&&right[2]>right[0]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('el perfil editorial permanece al volver a abrir el proyecto',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),D=require('../backend/direct-store.cjs'),store=require('../backend/store.cjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'perfil-'));
 try{store.ensureRoot(root);const p=D.createProject(root,{title:'Prueba'});D.saveSettings(root,{id:p.id,settings:{editorialProfile:'noticias'}});assert.equal(D.read(root,p.id).settings.editorialProfile,'noticias');}finally{fs.rmSync(root,{recursive:true,force:true});}
});
