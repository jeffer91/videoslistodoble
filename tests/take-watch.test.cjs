'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const W=require('../renderer/take-watch.js'),M=require('../backend/media.cjs');
test('el vigilante lee los fragmentos reales y ve cualquier traba, en WebM y en H.264',{timeout:60000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vigilante-'));
 try{for(const codec of ['libvpx','libx264'])for(const cut of [null,[2,2.1],[2,2.6]]){
  const f=path.join(dir,codec+(cut?cut[1]:'')+'.mkv');
  await M.command(M.toolPath('ffmpeg'),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=s=320x240:r=30:d=5','-f','lavfi','-i','sine=d=5',...(cut?['-vf',"select='not(between(t,"+cut+"))'",'-vsync','vfr']:[]),'-c:v',codec,'-bf','0','-c:a','libopus',f]);
  const w=W.create(),b=fs.readFileSync(f);for(let i=0;i<b.length;i+=7001)w.push(b.subarray(i,i+7001)); // trozos que parten los bloques por cualquier sitio
  const r=w.report();assert.ok(r.readable&&r.frames>=130,codec);
  if(cut){const g=r.issues.find(x=>x.kind==='hueco');assert.ok(g&&Math.abs(g.at-2)<.1,codec+cut);}else assert.equal(r.issues.length,0,JSON.stringify(r.issues));
 }}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
