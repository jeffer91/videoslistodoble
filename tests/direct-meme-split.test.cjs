'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const split = require('../backend/direct-meme-split.cjs');
const pack = require('../backend/direct-meme-pack.cjs');
const clips = require('../backend/direct-clips.cjs');
const media = require('../backend/media.cjs');

test('lee los negros, silencios y cambios de escena que escribe FFmpeg', () => {
  const log = '[blackdetect @ 0x1] black_start:2 black_end:2.52 black_duration:0.52\n[silencedetect @ 0x2] silence_start: 1.9\n[silencedetect @ 0x2] silence_end: 2.6 | silence_duration: 0.7\n';
  assert.deepEqual(split.parseLog(log), { blacks: [{ start: 2, end: 2.52 }], silences: [{ start: 1.9, end: 2.6 }] });
  assert.deepEqual(split.parseScenes('frame:0 pts:1 pts_time:2\nlavfi.scene_score=1.0\nframe:1 pts:2 pts_time:5.5\nlavfi.scene_score=0.4\n'), [{ t: 2, score: 1 }, { t: 5.5, score: 0.4 }]);
});

test('arma los tramos: salta los negros, parte los largos y marca los muy cortos', () => {
  const segs = split.segment({ duration: 40, blacks: [{ start: 4, end: 4.5 }, { start: 5.5, end: 6 }], scenes: [{ t: 20, score: 0.9 }, { t: 30, score: 0.2 }], silences: [] });
  assert.deepEqual(segs.map(s => [s.start, s.end]), [[0, 4], [4.5, 5.5], [6, 20], [20, 35], [35, 40]]);
  assert.equal(segs[1].keep, false, 'Un tramo de 1 s entre negros parece portada');
  assert.match(segs[1].note, /portada/);
  assert.ok(segs.every(s => s.end - s.start <= split.MAX_LEN + 0.01), 'Ninguno pasa de 15 s');
});

test('corta un video real de memes y guarda los marcados con su análisis', { timeout: 240000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meme-split-test-'));
  const root = path.join(dir, 'bib');
  fs.mkdirSync(root);
  try {
    const ff = (...a) => media.command(media.toolPath('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
    const video = path.join(dir, '20 memes para videos.mp4');
    // meme 1 (3 s) · negro · «#1» (0,8 s) · negro · meme 2 verde (3 s) · negro · meme 3 (4 s)
    const parts = [['testsrc=s=320x240:d=3', 3], ['color=black:s=320x240:d=0.6', 0.6], ['color=white:s=320x240:d=0.8', 0.8], ['color=black:s=320x240:d=0.6', 0.6],
      ['color=0x00c814:s=320x240:d=3', 3], ['color=black:s=320x240:d=0.6', 0.6], ['testsrc2=s=320x240:d=4', 4]];
    const inputs = parts.flatMap(([src]) => ['-f', 'lavfi', '-i', src]);
    await ff(...inputs, '-f', 'lavfi', '-i', 'sine=d=12.6', '-filter_complex', parts.map((_, i) => '[' + i + ':v]').join('') + 'concat=n=' + parts.length + ':v=1:a=0,format=yuv420p[v]',
      '-map', '[v]', '-map', parts.length + ':a', '-shortest', video);
    const steps = [];
    const r = await split.analyze(video, { media, progress: s => steps.push(s) });
    const long = r.segments.filter(s => s.end - s.start >= 2);
    assert.equal(long.length, 3, JSON.stringify(r.segments.map(s => [s.start, s.end])));
    assert.ok(Math.abs(long[0].end - 3) < 0.15 && Math.abs(long[1].start - 5) < 0.15 && Math.abs(long[2].start - 8.6) < 0.15, 'Cortes en los negros');
    assert.ok(r.segments.some(s => s.end - s.start < 1.2 && !s.keep), 'El «#1» queda desmarcado');
    assert.ok(r.segments.every(s => s.thumb?.startsWith('data:image/jpeg;base64,')));
    assert.match(await split.preview(r.jobId, long[0], { media }), /^data:video\/mp4;base64,/);

    const report = await split.save(r.jobId, long.map(s => ({ start: s.start, end: s.end })), { media,
      importPack: (files, progress) => pack.importPack(files, { root, media, clips, ai: null, whisper: null, progress }) });
    assert.equal(report.added, 3);
    assert.equal(report.chroma, 1, 'El tramo verde se detecta como croma');
    const lib = clips.list(root).filter(c => c.kind === 'meme');
    assert.ok(lib.every(c => c.duration > 2.5 && c.duration < 4.6), JSON.stringify(lib.map(c => c.duration)));
    await assert.rejects(split.preview('no-existe', { start: 0, end: 1 }, { media }), /caducó/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
