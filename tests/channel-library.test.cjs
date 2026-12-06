'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../backend/channel-library.cjs');
test('hash de contenido ignora el nombre del archivo',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'channel-'));
 try{const a=path.join(root,'a.mp4'),b=path.join(root,'b.mp4');fs.writeFileSync(a,'meme');fs.copyFileSync(a,b);assert.equal(C.hash(a),C.hash(b));fs.writeFileSync(b,'otro');assert.notEqual(C.hash(a),C.hash(b));}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('detecta el mismo meme en dos secciones incluso con diferentes IDs locales; sugerido no cuenta',()=>{
 const m=[{id:'m1',libraryId:'clip',name:'Reacción'},{id:'m2',libraryId:'clip',name:'Copia'}],r=(id,memeId,extra={})=>({id,kind:'meme',memeId,enabled:true,...extra});
 const p={memes:m,sections:[{id:'s1',reactions:[r('a','m1')]},{id:'s2',reactions:[r('b','m2',{source:'sugerido',enabled:false})]}]};
 assert.equal(C.duplicates(p).length,0);p.sections[1].reactions[0]={...p.sections[1].reactions[0],enabled:true,source:'manual'};assert.equal(C.duplicates(p).length,1);
});
test('historial distingue aceptación, borrador y exportación final, sin contabilizar dos veces',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'channel-'));
 try{const p={id:'p',title:'Video'},items=[{clipId:'m'}];C.event(root,{type:'accepted',clipId:'m',projectId:'p',key:'accept'});C.recordExport(root,p,{file:'draft',quality:'draft'},items);assert.equal(C.catalog(root,[{id:'m',kind:'meme'}])[0].usage.rendered,0);C.recordExport(root,p,{file:'final',quality:'final'},items);C.recordExport(root,p,{file:'final',quality:'final'},items);const u=C.catalog(root,[{id:'m',kind:'meme'}])[0].usage;assert.equal(u.rendered,1);assert.equal(u.accepted,1);assert.equal(C.history(root).length,2);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('similitud visual requiere varias huellas compatibles',()=>{const a='01'.repeat(32),b='10'.repeat(32);assert.equal(C.visuallySimilar([a,a],[a,a]),true);assert.equal(C.visuallySimilar([a,a],[a,b]),false);assert.equal(C.visuallySimilar([a],[a]),false);});

test('sincronizar decisiones de montaje es persistente e idempotente',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'montage-ledger-'));
 try{const p={id:'p',memeMontage:{decisions:[{id:'d',type:'add',after:{clipId:'c',sectionId:'s',context:{tokens:['gol'],topics:['gol']}}}]}};
 assert.equal(C.syncMontage(root,p),2);assert.equal(C.syncMontage(root,p),0);
 assert.deepEqual(C.history(root).map(e=>e.type),['accepted','placement-positive']);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
