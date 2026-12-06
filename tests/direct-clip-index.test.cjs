'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),C=require('../backend/direct-clips.cjs');
test('el protocolo de miniaturas no recorre todos los archivos; actualización invalida el índice',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-index-')),dir=C.dir(root);fs.mkdirSync(dir,{recursive:true});
 const items=Array.from({length:247},(_,i)=>({id:i.toString(16).padStart(16,'0'),kind:'meme',file:'Recursos/Directos/Clips/'+i+'.mp4',thumb:'Recursos/Directos/Clips/'+i+'.jpg',name:'M'+i}));
 try{
  for(const c of items){fs.writeFileSync(path.join(root,c.file),'a');fs.writeFileSync(path.join(root,c.thumb),'b');}
  fs.writeFileSync(path.join(dir,'clips.json'),JSON.stringify(items));
  const exists=fs.existsSync,read=fs.readFileSync;let checks=0,reads=0;
  fs.existsSync=(...args)=>{checks++;return exists(...args);};fs.readFileSync=(...args)=>{if(String(args[0]).endsWith('clips.json'))reads++;return read(...args);};
  try{for(const c of items)assert.equal(C.fileFor(root,c.id+'.jpg'),path.join(root,c.thumb));assert.equal(checks,0);assert.equal(reads,1);}
  finally{fs.existsSync=exists;fs.readFileSync=read;}
  C.rename(root,items[0].id,'Nuevo');assert.equal(C.find(root,items[0].id).name,'Nuevo');
  C.remove(root,items[0].id);assert.equal(C.fileFor(root,items[0].id+'.jpg'),null);
  const list=C.list(root);list[0].name='Mutado';assert.notEqual(C.find(root,list[0].id).name,'Mutado');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
