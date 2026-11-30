'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { runRaiFFmpegFixture } = require('../src/stream-resolvers/rai-ffmpeg');
const { mediaTool } = require('../src/media-tools');

test('H6d fixture is gated, local only, and requires bundled FFmpeg', async () => {
  const previous = process.env.EASYMEDIA_EXPERIMENTAL_RAI;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-ffmpeg-'));
  try {
    delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    assert.throws(() => runRaiFFmpegFixture('/a.m3u8', '/b.mp4'), /enable/);
    process.env.EASYMEDIA_EXPERIMENTAL_RAI = '1';
    assert.throws(() => runRaiFFmpegFixture('https://example.com/a.m3u8', '/b.mp4'), /local/);
    assert.throws(() => runRaiFFmpegFixture('/a.m3u8', '/b.mp4', {
      mediaTools: { root, resourcesPath: '' }
    }), /Bundled/);
  } finally {
    if (previous === undefined) delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    else process.env.EASYMEDIA_EXPERIMENTAL_RAI = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('H6d remuxes generated HLS with bundled FFmpeg', async t => {
  const executable = mediaTool('ffmpeg');
  if (!path.isAbsolute(executable)) return t.skip('Bundled FFmpeg not present');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-fixture-'));
  const previous = process.env.EASYMEDIA_EXPERIMENTAL_RAI;
  try {
    const input = path.join(root, 'test.m3u8');
    const output = path.join(root, 'test.mp4');
    const generated = spawnSync(executable, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x120:rate=25',
      '-t', '2', '-c:v', 'mpeg2video', '-f', 'hls', input
    ], { encoding: 'utf8', timeout: 30000 });
    assert.equal(generated.status, 0, generated.stderr);
    process.env.EASYMEDIA_EXPERIMENTAL_RAI = '1';
    assert.equal(await runRaiFFmpegFixture(input, output), output);
    assert.ok(fs.statSync(output).size > 0);
    assert.throws(() => runRaiFFmpegFixture(input, output), /already exists/);
  } finally {
    if (previous === undefined) delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    else process.env.EASYMEDIA_EXPERIMENTAL_RAI = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
