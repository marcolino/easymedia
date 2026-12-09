'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createRecorder } = require('../src/recording');
const { mediaTool } = require('../src/media-tools');

test('H6d2 recording manager fails closed for disabled or remote fixtures', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-manager-'));
  const previous = process.env.EASYMEDIA_EXPERIMENTAL_RAI;
  try {
    let launches = 0;
    const recorder = createRecorder(root, root, () => null, {
      now: () => 1000,
      available: () => true,
      resolveRaiFixture: () => 'https://example.org/live.m3u8',
      spawn: () => { launches++; }
    });
    delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    recorder.add({ channelId: 'rai1', name: 'Rai 1', title: 'Disabled', start: 1000, stop: 2000 });
    process.env.EASYMEDIA_EXPERIMENTAL_RAI = '1';
    recorder.add({ channelId: 'rai1', name: 'Rai 1', title: 'Remote', start: 1001, stop: 2000 });
    assert.equal(launches, 0);
    assert.deepEqual(recorder.list().entries.map(e => e.status), ['failed', 'failed']);
  } finally {
    if (previous === undefined) delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    else process.env.EASYMEDIA_EXPERIMENTAL_RAI = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('H6d2 local HLS traverses the real recording manager and persists playable output', async t => {
  const executable = mediaTool('ffmpeg');
  if (!path.isAbsolute(executable)) return t.skip('Bundled FFmpeg not present');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-manager-'));
  const previous = process.env.EASYMEDIA_EXPERIMENTAL_RAI;
  try {
    const input = path.join(root, 'test.m3u8');
    const generated = spawnSync(executable, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x120:rate=25',
      '-t', '2', '-c:v', 'mpeg2video', '-f', 'hls', input
    ], { encoding: 'utf8', timeout: 30000 });
    assert.equal(generated.status, 0, generated.stderr);
    process.env.EASYMEDIA_EXPERIMENTAL_RAI = '1';
    let closed;
    const recorder = createRecorder(root, root, () => null, {
      now: () => 1000,
      available: () => true,
      resolveRaiFixture: () => input,
      spawn: (command, args, options) => {
        const child = spawn(command, args, options);
        closed = new Promise(resolve => child.once('close', resolve));
        return child;
      }
    });
    recorder.add({ channelId: 'rai1', name: 'Rai 1', title: 'Fixture', start: 1000, stop: 3000 });
    assert.equal(await closed, 0);
    await recorder.stopAndWait(recorder.list().entries[0].id);
    const entry = recorder.list().entries[0];
    assert.equal(entry.status, 'partial'); // The normal five-minute post-margin applies.
    assert.equal(entry.playable, true);
    assert.equal(createRecorder(root, root, () => null).list().entries[0].playable, true);
    recorder.deleteRecording(entry.id);
    assert.equal(fs.existsSync(entry.file), false);
  } finally {
    if (previous === undefined) delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    else process.env.EASYMEDIA_EXPERIMENTAL_RAI = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
