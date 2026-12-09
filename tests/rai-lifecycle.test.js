'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createRecorder } = require('../src/recording');
const { mediaTool } = require('../src/media-tools');

for (const action of ['stopAndWait', 'discardRecording', 'stop', 'interrupt']) {
  test(`H6d3 real FFmpeg ${action}`, { timeout: 25000 }, async t => {
    const executable = mediaTool('ffmpeg');
    if (!path.isAbsolute(executable) || !path.isAbsolute(mediaTool('ffprobe'))) {
      return t.skip('Bundled media tools unavailable');
    }
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-lifecycle-'));
    const previous = process.env.EASYMEDIA_EXPERIMENTAL_RAI;
    let child;
    let closed;
    try {
      const input = path.join(root, 'fixture.m3u8');
      const generated = spawnSync(executable, [
        '-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x120:rate=25',
        '-t', '30', '-c:v', 'mpeg2video', '-g', '25', '-hls_time', '2',
        '-hls_list_size', '0', '-f', 'hls', input
      ], { encoding: 'utf8', timeout: 10000 });
      assert.equal(generated.status, 0, generated.stderr);
      process.env.EASYMEDIA_EXPERIMENTAL_RAI = '1';
      const recorder = createRecorder(root, root, () => null, {
        available: () => true,
        resolveRaiFixture: () => input,
        spawn: (command, args, options) => {
          // Pace the local fixture so cancellation occurs during recording.
          child = spawn(command, ['-re', ...args.slice(0, -1), '-flush_packets', '1', args.at(-1)], options);
          closed = new Promise(resolve => child.once('close', resolve));
          return child;
        }
      });
      const start = Date.now();
      const entry = recorder.add({ channelId: 'rai1', name: 'Rai 1',
        title: 'Fixture', start, stop: start + 60000 }).entries[0];
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        if (fs.existsSync(entry.file) && fs.statSync(entry.file).size > 1000) break;
        await delay(100);
      }
      assert.equal(child.exitCode, null);
      assert.ok(fs.statSync(entry.file).size > 1000);
      if (action === 'stop') await recorder.stop();
      else if (action === 'interrupt') await recorder.stop(true);
      else await recorder[action](entry.id);
      await closed;
      assert.ok(child.exitCode !== null || child.signalCode !== null);
      const entries = createRecorder(root, root, () => null).list().entries;
      if (action === 'discardRecording') {
        assert.equal(entries.length, 0);
        assert.equal(fs.existsSync(entry.file), false);
      } else {
        assert.equal(entries[0].status, action === 'interrupt' ? 'interrupted' : 'stopped');
        assert.equal(entries[0].playable, true);
      }
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await closed;
      }
      if (previous === undefined) delete process.env.EASYMEDIA_EXPERIMENTAL_RAI;
      else process.env.EASYMEDIA_EXPERIMENTAL_RAI = previous;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
