'use strict';
// Examen del buscador: 40 frases como las de un guion, con el protagonista que debe entender sin IA.
const test=require('node:test'),assert=require('node:assert/strict'),S=require('../backend/image-scene.cjs'),V=require('../backend/direct-visual-search.cjs');
const p={title:'Sudamericano Sub-20 2027: las promesas'};
const body='Kendry Páez debutó con Ecuador. Muy pronto él se convirtió en titular. Su primer gol llegó ante Bolivia. Neymar marcó nueve goles en 2011. El delantero brasileño fue la figura. Messi empezó aquí. La Tri levantó la copa en Chile. El goleador ecuatoriano celebró ante Brasil. El estadio estaba lleno. Cincuenta candidatos, treinta elegidos y veinte alternativas. Nadie esperaba ese resultado. La Vinotinto sorprendió a todos. Argentina derrotó a Uruguay en la final. La Albiceleste entrenó bajo la lluvia. Moisés Caicedo fichó por el Chelsea. Caicedo costó más de cien millones. El técnico colombiano dio la lista. Maradona lloró en el camerino. Entonces Claudio Echeverri tomó la pelota. Los hinchas peruanos llenaron las tribunas. Todo cambió en un minuto. Endrick juega sin miedo. Colombia perdió en los penales. Los charrúas salieron campeones. Haaland no estuvo en el torneo. Cada generación deja una huella. El arquero paraguayo atajó dos penales. Brasil busca otro título. Páez sueña con el Mundial. Aquel equipo hizo historia. Chile recibió a Venezuela. Piero Hincapié dejó Independiente del Valle. La selección boliviana viajó en bus. Ronaldinho sonreía siempre. Después llegó Willian Pacho. El camino es largo. Uruguay goleó a Perú. La verdeamarela no perdona. Estevão brilló con Palmeiras. Algunos llegarán al Mundial.';
const s={title:'El futuro del continente',text:body};
const P=x=>({people:[x]}),T=x=>({team:x}),G={general:true};
const EXAM=[['Kendry Páez debutó con Ecuador.',P('Kendry Páez')],['Muy pronto él se convirtió en titular.',P('Kendry Páez')],['Su primer gol llegó ante Bolivia.',P('Kendry Páez')],['Neymar marcó nueve goles en 2011.',P('Neymar')],['El delantero brasileño fue la figura.',P('Neymar')],['Messi empezó aquí.',P('Lionel Messi')],['La Tri levantó la copa en Chile.',T('Ecuador')],['El goleador ecuatoriano celebró ante Brasil.',T('Ecuador')],['El estadio estaba lleno.',G],['Cincuenta candidatos, treinta elegidos y veinte alternativas.',G],['Nadie esperaba ese resultado.',G],['La Vinotinto sorprendió a todos.',T('Venezuela')],['Argentina derrotó a Uruguay en la final.',T('Argentina')],['La Albiceleste entrenó bajo la lluvia.',T('Argentina')],['Moisés Caicedo fichó por el Chelsea.',P('Moisés Caicedo')],['Caicedo costó más de cien millones.',P('Moisés Caicedo')],['El técnico colombiano dio la lista.',T('Colombia')],['Maradona lloró en el camerino.',P('Diego Maradona')],['Entonces Claudio Echeverri tomó la pelota.',P('Claudio Echeverri')],['Los hinchas peruanos llenaron las tribunas.',T('Perú')],['Todo cambió en un minuto.',G],['Endrick juega sin miedo.',P('Endrick')],['Colombia perdió en los penales.',T('Colombia')],['Los charrúas salieron campeones.',T('Uruguay')],['Haaland no estuvo en el torneo.',P('Erling Haaland')],['Cada generación deja una huella.',G],['El arquero paraguayo atajó dos penales.',T('Paraguay')],['Brasil busca otro título.',T('Brasil')],['Páez sueña con el Mundial.',P('Kendry Páez')],['Aquel equipo hizo historia.',G],['Chile recibió a Venezuela.',T('Chile')],['Piero Hincapié dejó Independiente del Valle.',P('Piero Hincapié')],['La selección boliviana viajó en bus.',T('Bolivia')],['Ronaldinho sonreía siempre.',P('Ronaldinho')],['Después llegó Willian Pacho.',P('Willian Pacho')],['El camino es largo.',G],['Uruguay goleó a Perú.',T('Uruguay')],['La verdeamarela no perdona.',T('Brasil')],['Estevão brilló con Palmeiras.',P('Estevão')],['Algunos llegarán al Mundial.',G]];
const grade=(want,a)=>want.general?!['frase','contexto','guia'].includes(a.scope):want.team?a.teams[0]===want.team&&(a.scope==='frase'||a.scope==='contexto'):a.people[0]===want.people[0]&&['frase','contexto'].includes(a.scope);
module.exports={EXAM,p,s,grade};
test('examen: entiende al protagonista de al menos 38 de 40 frases sin IA',()=>{
 const bad=EXAM.map(([text,want],i)=>[text,want,S.understand(p,s,{text,order:i+1})]).filter(([,w,a])=>!grade(w,a));
 for(const [t,w,a] of bad)console.log('# falla:',t,JSON.stringify(w),a.scope,a.people,a.teams);
 assert.ok(bad.length<=2,bad.length+' fallos');
});
test('distingue protagonista, rival, torneo y época; varía las frases generales',()=>{
 const u=(text,order=1)=>S.understand(p,s,{text,order});
 assert.deepEqual(u('El goleador ecuatoriano celebró ante Brasil.').rivals,['Brasil']);assert.deepEqual(u('La Tri levantó la copa en Chile.').places,['Chile']);
 assert.equal(u('Neymar marcó nueve goles en 2011.').year,2011);assert.ok(!u('En el Mundial de Brasil todo salió mal.').teams.includes('Brasil')||u('En el Mundial de Brasil todo salió mal.').scope==='general');
 const q=[1,2,3,4].map(o=>{const x={text:'Todo cambió en un minuto.',order:o};return S.queries(p,s,x,S.understand(p,s,x))[0];});assert.ok(new Set(q).size>=3,'no pide siempre lo mismo: '+q);
 assert.match(S.queries(p,s,{text:'El estadio estaba lleno.',order:1},u('El estadio estaba lleno.'))[0],/estadio hinchas/);
});
test('logos, tablas, calendarios y miniaturas no son fotos',()=>{
 for(const x of ['Tabla de posiciones Sudamericano Sub-20','Logo Sudamericano Sub-20','Escudo de Ecuador PNG','Ecuador vs Brasil: dónde ver EN VIVO','FIFA 23 Kendry Páez'])assert.equal(V.support(p,s,{text:'Algunos llegarán al Mundial.',order:1},{title:x,url:'https://a.example/x.jpg'}),null,x);
 assert.ok(V.support(p,s,{text:'Algunos llegarán al Mundial.',order:1},{title:'Ecuador Sub-20 celebra en el Sudamericano',url:'https://a.example/x.jpg'}));
});
test('prefiere la acción narrada y el equipo correcto',()=>{
 const score=(text,title)=>V.support(p,s,{text,order:1},{title,url:'https://a.example/x.jpg'})?.score??-99;
 assert.ok(score('Kendry Páez debutó con Ecuador.','Kendry Páez debut con Ecuador')>score('Kendry Páez debutó con Ecuador.','Kendry Páez en el Chelsea'));
 assert.ok(score('La Tri levantó la copa en Chile.','Ecuador U20 champions trophy')>score('La Tri levantó la copa en Chile.','Ecuador Sub-20 entrenamiento'));
 assert.equal(score('El goleador ecuatoriano celebró ante Brasil.','Brasil Sub-20 entrenamiento'),-99);
});
test('guía de cualquier IA: se entiende con texto alrededor, comas de más o cortada a la mitad',()=>{
 const a=S.parseGuides('Claro, aquí tienes:\n```json\n{"P01_01":{"buscar":"Kendry Páez gol","tambien":"Kendry Paez goal","sujeto":["Kendry Páez"],"evitar":["Chelsea"],},}\n```\n¡Suerte!');
 assert.deepEqual(a.P01_01,{query:'Kendry Páez gol',alternatives:['Kendry Paez goal'],subjects:['Kendry Páez'],avoid:['Chelsea']});
 assert.deepEqual(Object.keys(S.parseGuides('{"P1_1":{"buscar":"uno"},"P01_02":{"buscar":"dos"},"P01_03":{"bus')),['P01_01','P01_02']);
 assert.equal(S.parseGuides('[{"codigo":"P02_04","buscar":"tres"}]').P02_04.query,'tres');assert.deepEqual(S.parseGuides('no sé'),{});
});
