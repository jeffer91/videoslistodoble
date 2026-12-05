'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { command } = require('../backend/media.cjs');

test('el proceso sin avance se termina y devuelve un error recuperable', async () => {
  await assert.rejects(command(process.execPath, ['-e', 'setInterval(()=>{},1000)'], undefined, null, undefined, { idleMs: 150, hardMs: 5000 }), error => error.code === 'MEDIA_STALLED');
});
test('el progreso real renueva el plazo y se comunica al renderizador', async () => {
  const frames = [];
  await command(process.execPath, ['-e', 'let n=0; const t=setInterval(()=>{console.error("frame="+(++n));if(n===4)clearInterval(t)},100)'], undefined, null, undefined, { idleMs: 1000, hardMs: 5000, onProgress: n => frames.push(n) });
  assert.deepEqual(frames, [1,2,3,4]);
});
test('la cancelación termina el proceso y no se confunde con un atasco', async () => {
  const controller = new AbortController();
  const pending = command(process.execPath, ['-e','setInterval(()=>{},1000)'],controller.signal,null,undefined,{idleMs:5000});
  setTimeout(()=>controller.abort(),100);
  await assert.rejects(pending, /Cancelado/);
});
