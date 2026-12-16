'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../renderer/direct-profiles.js'),G=require('../backend/direct-graphics.cjs'),L=require('../renderer/direct-layout.js');
test('perfiles y gráficos explícitos sin datos inventados',()=>{assert.equal(P.detect('30 joyas sudamericanas'),'ranking');assert.equal(P.detect('Messi vs Ronaldo'),'comparacion');assert.equal(G.parseEditorial('barras | Goles | 2024=12 | 2025=14').rows.length,2);assert.equal(G.parseEditorial('linea | Datos | 2024=no sé | 2025=3'),null);assert.equal(L.stripMarks('[GRÁFICO: ficha | Nombre | Club=Equipo] Hola').trim(),'Hola');});
