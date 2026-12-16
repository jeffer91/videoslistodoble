'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),P=require('../renderer/direct-profiles.js');
test('presupuesto configurable y tres miniaturas',()=>{assert.equal(P.budget({minutes:8,wpm:150,overhead:50}).words,1075);assert.equal(P.budget({minutes:10,wpm:120,overhead:0}).words,1200);assert.equal(P.thumbnailPlans('30 joyas','ranking').length,3);assert.match(P.retentionGuide({minutes:8,wpm:150,overhead:50}),/1075/);});
