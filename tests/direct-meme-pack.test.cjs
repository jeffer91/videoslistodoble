'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const pack = require('../backend/direct-meme-pack.cjs');
const clips = require('../backend/direct-clips.cjs');
const media = require('../backend/media.cjs');

function makeZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const fileName = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(fileName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fileName, data); centrals.push(central, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const dir = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const ffmpeg = (...args) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

test('las emociones salen del nombre, de lo que se dice o de la descripción', () => {
  assert.deepEqual(pack.emotionsOf('Sad trombone FAIL'), ['fracaso', 'tristeza']);
  assert.equal(pack.emotionsOf('wow no puede ser')[0], 'sorpresa');
  assert.equal(pack.emotionsOf('Siuuu gol de Cristiano')[0], 'celebracion');
  assert.deepEqual(pack.emotionsOf('estadio de noche'), []);
  assert.equal(pack.emotionsOf('golpe de suerte').includes('celebracion'), false, '«gol» solo como palabra');
});

test('nombres limpios y legibles', () => {
  assert.equal(pack.cleanName('12 - Ah_shit_here_we_go_again (Green Screen) HD.mp4'), 'Ah shit here we go again');
  assert.equal(pack.cleanName('Meme-de-Sorpresa[3].gif'), 'de Sorpresa');
  assert.equal(pack.displayName({ emotion: 'sorpresa', phrase: 'no puede ser', duration: 2.4 }), 'sorpresa · no puede ser · 2 s');
  assert.equal(pack.displayName({ phrase: '', base: 'Cara seria', still: true }), 'Cara seria · imagen');
});

test('detecta el fondo verde por los bordes y su color', () => {
  const frame = (fill, inner) => {
    const width = 20, height = 12, channels = 3, data = Buffer.alloc(width * height * channels);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const c = x > 6 && x < 13 && y > 3 && y < 9 ? inner : fill;
      data.set(c, (y * width + x) * channels);
    }
    return { data, width, height, channels };
  };
  const green = pack.detectChroma([frame([0, 200, 20], [200, 150, 120])]);
  assert.equal(green.chroma, true);
  assert.equal(green.key, '0x00c814');
  assert.equal(pack.detectChroma([frame([60, 70, 80], [0, 200, 0])]).chroma, false, 'Verde solo en el centro no es croma');
});

test('importa un ZIP y una carpeta: recorta, convierte el GIF, salta repetidos y detecta el verde', { timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meme-pack-test-'));
  const root = path.join(dir, 'biblioteca');
  fs.mkdirSync(root);
  try {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src);
    const green = path.join(src, '01 - Wow no puede ser (green screen).mp4');
    const normal = path.join(src, 'Sad trombone fail.mp4');
    const long = path.join(src, 'Aplausos epicos.mp4');
    const gif = path.join(src, 'risa jaja.gif');
    await ffmpeg('-f', 'lavfi', '-i', 'color=c=0x00c814:s=320x240:d=2', '-f', 'lavfi', '-i', 'color=c=red:s=100x100:d=2', '-filter_complex', '[0][1]overlay=110:70', '-pix_fmt', 'yuv420p', green);
    await ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', '-pix_fmt', 'yuv420p', normal);
    await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x240:d=20', '-pix_fmt', 'yuv420p', long);
    await ffmpeg('-f', 'lavfi', '-i', 'testsrc=s=160x120:d=1', gif);
    const folder = path.join(dir, 'Pack Memes');
    fs.mkdirSync(path.join(folder, 'reacciones'), { recursive: true });
    fs.copyFileSync(long, path.join(folder, 'reacciones', 'Aplausos epicos.mp4'));
    fs.copyFileSync(normal, path.join(folder, 'Sad trombone fail (copia).mp4'));
    fs.writeFileSync(path.join(folder, 'leeme.txt'), 'hola');
    const zip = path.join(dir, 'Pack.zip');
    fs.writeFileSync(zip, makeZip([
      ['memes/' + path.basename(green), fs.readFileSync(green)], ['memes/' + path.basename(normal), fs.readFileSync(normal)],
      ['memes/' + path.basename(gif), fs.readFileSync(gif)], ['../fuera.mp4', fs.readFileSync(normal)], ['C:/Windows/mal.mp4', fs.readFileSync(normal)], ['virus.exe', 'x']
    ]));
    const ai = { available: () => true, ask: async (prompt) => /green screen|no puede ser/i.test(prompt) ? { data: { nombre: 'no puede ser', emociones: ['sorpresa'], descripcion: 'hombre sorprendido' } } : null };
    const steps = [];
    const report = await pack.importPack([zip, folder], { root, media, clips, ai, whisper: null, progress: s => steps.push(s) });

    assert.equal(report.added, 4, JSON.stringify(report));
    assert.equal(report.duplicates, 1, 'La copia del mismo video no se importa dos veces');
    assert.equal(report.trimmed, 1);
    assert.equal(report.chroma, 1);
    assert.ok(report.errors.some(e => /ruta no permitida/.test(e)));
    assert.ok(!fs.existsSync(path.join(dir, 'fuera.mp4')), 'Nada se extrae fuera de la carpeta temporal');
    const lib = clips.list(root).filter(c => c.kind === 'meme');
    assert.equal(lib.length, 4);
    const g = lib.find(c => c.chroma);
    assert.equal(g.name, 'sorpresa · no puede ser · 2 s');
    assert.match(g.chromaKey, /^0x[0-9a-f]{6}$/);
    assert.ok(lib.find(c => /^fracaso/.test(c.name)), 'Clasificado por nombre sin IA');
    assert.ok(lib.every(c => fs.existsSync(path.join(root, c.file)) && c.duration <= 15.1));
    assert.ok(lib.some(c => c.file.endsWith('.mp4') && /risa/.test(c.name)), 'El GIF se convierte a MP4');
    assert.equal(steps.at(-1).percent, 100);

    const again = await pack.importPack([zip], { root, media, clips, ai: null, whisper: null });
    assert.equal(again.added, 0);
    assert.equal(again.duplicates, 3, 'Volver a importar el mismo pack no duplica nada');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('el pool limita concurrencia y completa cada entrada una sola vez',async()=>{
 const P=require('../backend/meme-pool.cjs');let active=0,max=0;const seen=[];
 const r=await P.pool(Array.from({length:25},(_,i)=>i),10,async (v,i,finish)=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));seen.push(v);active--;finish();});
 assert.equal(max,10);assert.equal(new Set(seen).size,25);assert.equal(r.done,25);
});
test('el guardado serializado no solapa escrituras',async()=>{
 const run=require('../backend/meme-pool.cjs').gate(1);let active=0;
 await Promise.all([1,2,3].map(()=>run(async()=>{assert.equal(++active,1);await new Promise(r=>setTimeout(r,5));active--;})));
});

test('diez memes en vuelo con RAM suficiente y límites separados de FFmpeg, Whisper e IA',()=>{
 const P=require('../backend/meme-pool.cjs'),gb=1024**3;
 assert.deepEqual(P.limits(12,16*gb),{workers:10,local:4,whisper:2,ai:4});
 assert.equal(P.workers(3*gb),4);assert.equal(P.workers(gb),2);
});
test('el límite multimedia impide lanzar diez FFmpeg a la vez',async()=>{
 const P=require('../backend/meme-pool.cjs');let active=0,max=0;
 const fake={command:async()=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;}};
 const limited=P.limitedMedia(fake,P.gate(4));
 await Promise.all(Array.from({length:10},()=>limited.command('ffmpeg',[])));
 assert.equal(max,4);
});
