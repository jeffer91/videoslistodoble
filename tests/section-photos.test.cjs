const test=require('node:test'),assert=require('node:assert/strict');
const photos=require('../backend/section-photos.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function chapter(){
 return photos.describe({scene:'body',projectId:'p',assetId:'v',reserved:[],playbackSpeed:2,
 ranges:[{start:0,end:4,duration:2},{start:8,end:20,duration:6}]},
 {title:'Final',transcripts:{body:{assetId:'v',words:['gol','cortado','Messi','gol'].map((text,i)=>({text,start:i*5,end:i*5+.2}))}}});
}
test('Frase única, cortes, velocidad, reordenamiento y toma nueva',()=>{
 const c=chapter(),db={items:['gol','Messi','cortado'].map(frase=>({id:frase,frase,section:c.key,fuente:'https://example.org'}))};
 assert.doesNotMatch(photos.prompt([c],''),/cortado/);
 photos.arrange(db,[c]);
 const blocks=photos.blocks(db,{...c,start:100});
 assert.equal(blocks.length,1);assert.equal(blocks[0].start,3);assert.equal(blocks[0].at,10);
 assert.equal(photos.blocks(db,{...c,assetId:'new'}).length,0);
 assert.throws(()=>photos.place(db,c,db.items[0],4,2));
 photos.place(db,c,db.items[0],1,2);
 assert.equal(db.items[0].end,10);
});
test('ZIP con índice, imágenes duplicadas y foto ilegible',async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'photos-'));
 try{
  const zip=path.join(folder,'test.zip'),db={items:[]},c=chapter();
  fs.writeFileSync(zip,Buffer.from('UEsDBBQAAAAIANNwg10KLtUHSwAAAFAAAAAXAAAAMDFfNWZjZDJkYjA4Y2NlL2dvbC5wbmfrDPBz5+WS4mJgYOD19HAJAtICIMzBBCQnTMwwA1Lini6OIRVzkv+cd5BKUAr8u6ItkNfZg5nBQY9RPu2xWzFQCYOnq5/LOqeEJgBQSwMEFAAAAAgA03CDXQou1QdLAAAAUAAAAA0AAABkdXBsaWNhdGUucG5n6wzwc+flkuJiYGDg9fRwCQLSAiDMwQQkJ0zMMANS4p4ujiEVc5L/nHeQSlAK/LuiLZDX2YOZwUGPUT7tsVsxUAmDp6ufyzqnhCYAUEsDBBQAAAAIANNwg137OSuCBQAAAAMAAAAHAAAAYmFkLmpwZ0tKTAEAUEsDBBQAAAAIANNwg1171E+EVAAAAFsAAAALAAAAaW5kaWNlLmpzb26LrlZKLErOyCzLV7JSUDIwjDdNS04xSkkysEhOTtVPz8/RK8hLV9JRUEorSixOBanxTS0uzgSLlKbmlYCFMkpKCoqt9PVTKxJzC3JS9fKL0pVqYwFQSwECFAMUAAAACADTcINdCi7VB0sAAABQAAAAFwAAAAAAAAAAAAAAgAEAAAAAMDFfNWZjZDJkYjA4Y2NlL2dvbC5wbmdQSwECFAMUAAAACADTcINdCi7VB0sAAABQAAAADQAAAAAAAAAAAAAAgAGAAAAAZHVwbGljYXRlLnBuZ1BLAQIUAxQAAAAIANNwg137OSuCBQAAAAMAAAAHAAAAAAAAAAAAAACAAfYAAABiYWQuanBnUEsBAhQDFAAAAAgA03CDXXvUT4RUAAAAWwAAAAsAAAAAAAAAAAAAAIABIAEAAGluZGljZS5qc29uUEsFBgAAAAAEAAQA7gAAAJ0BAAAAAA==','base64'));
  const report=await photos.ingest(zip,true,db,folder,[c]);
  assert.match(report,/1 duplicadas · 1 ilegibles/);
  assert.equal(db.items.length,1);assert.equal(db.items[0].at,10);
 }finally{fs.rmSync(folder,{recursive:true,force:true})}
});
