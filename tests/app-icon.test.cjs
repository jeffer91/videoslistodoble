'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const root=path.join(__dirname,'..'),pack=require('../package.json');
test('icono nativo: PNG transparente, ICO con tamaños Windows e instalador configurado',async()=>{
 const png=path.join(root,'assets','app-icon.png'),meta=await sharp(png).metadata();assert.equal(meta.width,256);assert.equal(meta.height,256);assert.equal(meta.hasAlpha,true);
 const file=fs.readFileSync(path.join(root,pack.build.win.icon));assert.equal(file.readUInt16LE(2),1);const count=file.readUInt16LE(4),sizes=[];for(let i=0;i<count;i++){const pos=6+i*16,size=file[pos]||256,start=file.readUInt32LE(pos+12),length=file.readUInt32LE(pos+8);sizes.push(size);assert.ok(start+length<=file.length);const m=await sharp(file.subarray(start,start+length)).metadata();assert.equal(m.width,size);assert.equal(m.height,size);}
 for(const size of [16,32,48,256])assert.ok(sizes.includes(size));for(const k of ['installerIcon','uninstallerIcon','installerHeaderIcon'])assert.equal(pack.build.nsis[k],pack.build.win.icon);assert.match(fs.readFileSync(path.join(root,'main.cjs'),'utf8'),/icon:APP_ICON,backgroundColor/);
});
