'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Q=require('../renderer/direct-sequence.js');
const make=n=>Array.from({length:n},(_,i)=>({id:'p'+i,take:{id:'t'+i},steps:{}}));
test('Corte: todas las partes en orden, sin exigir imágenes ni extras',()=>{
 const list=make(3);assert.equal(Q.current(list,'p2','corte').id,'p0');assert.equal(Q.stepAllowed(list[0],'imagenes'),false);
 list[0].steps.limpiar=true;assert.deepEqual(Q.after(list,'p0','corte'),{id:'p1',step:'limpiar'});assert.equal(Q.allowed(list,'p1','corte'),true);assert.equal(Q.allowed(list,'p2','corte'),false);
 list[1].steps.limpiar=list[2].steps.limpiar=true;assert.equal(Q.finished(list,'corte'),true);assert.equal(Q.done(list[2]),false);
});
test('Edición: imágenes y extras de cada parte antes de la siguiente; un corte reabierto la detiene',()=>{
 const list=make(3);for(const s of list)s.steps.limpiar=true;
 assert.equal(Q.current(list,'p2','edicion').id,'p0');list[0].steps.imagenes=true;assert.deepEqual(Q.after(list,'p0','edicion'),{id:'p0',step:'extras'});
 list[0].steps.extras=true;assert.deepEqual(Q.after(list,'p0','edicion'),{id:'p1',step:'imagenes'});
 list[0].steps.limpiar=null;assert.equal(Q.current(list,'p1','edicion').id,'p0');assert.equal(Q.stepAllowed(list[0],'imagenes'),false);
});
test('un proyecto anterior conserva sus aprobaciones: 12 listas y la 13 en Imágenes',()=>{
 const list=make(13);for(const s of list.slice(0,12))s.steps={limpiar:true,imagenes:true,extras:true};list[12].steps={limpiar:true};
 assert.equal(Q.finished(list,'corte'),true);assert.equal(Q.current(list,null,'edicion').id,'p12');assert.equal(Q.allowed(list,'p3','edicion'),true);
});
