'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { mediaTool } = require('../src/media-tools');

test('H1 completed MP4 fragments survive abrupt FFmpeg termination and remux', { timeout: 30000 }, async t => {
  const ffmpeg = mediaTool('ffmpeg');
  const ffprobe = mediaTool('ffprobe');
  if (spawnSync(ffmpeg, ['-version']).status !== 0 || spawnSync(ffprobe, ['-version']).status !== 0) return t.skip('Media tools unavailable');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-crash-'));
  const source = path.join(root, 'capture.mp4');
  const output = path.join(root, 'final.mp4');
  let child;
  try {
    child = spawn(ffmpeg, ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-c:v', 'mpeg4', '-g', '25', '-c:a', 'aac',
      '-movflags', '+delay_moov+default_base_moof+frag_keyframe', '-frag_duration', '2000000', '-flush_packets', '1', '-f', 'mp4', source], { stdio: 'ignore' });
    const closed = new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject); });
    await new Promise(resolve => setTimeout(resolve, 4500));
    assert.equal(child.kill('SIGKILL'), true);
    await closed;
    const duration = filename => Number(spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filename], { encoding: 'utf8' }).stdout);
    assert.ok(duration(source) >= 2);
    const remux = spawnSync(ffmpeg, ['-v', 'error', '-xerror', '-i', source, '-c', 'copy', '-movflags', '+faststart', output], { encoding: 'utf8' });
    assert.equal(remux.status, 0, remux.stderr);
    assert.ok(Math.abs(duration(output) - duration(source)) < 1);
    const decoded = spawnSync(ffmpeg, ['-v', 'error', '-xerror', '-i', output, '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(decoded.status, 0, decoded.stderr);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('H1b explicit AAC filter remuxes ADTS audio from MPEG-TS into fragmented MP4', t => {
  const ffmpeg = mediaTool('ffmpeg');
  if (spawnSync(ffmpeg, ['-version']).status !== 0) return t.skip('Media tools unavailable');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-adts-'));
  try {
    const source = path.join(root, 'input.ts');
    const output = path.join(root, 'capture.mp4');
    const run = args => {
      const result = spawnSync(ffmpeg, ['-v', 'error', '-xerror', ...args], { encoding: 'utf8', timeout: 20000 });
      assert.equal(result.status, 0, result.stderr);
    };
    run(['-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-f', 'lavfi', '-i', 'sine=sample_rate=48000', '-t', '3', '-c:v', 'mpeg2video', '-c:a', 'aac', '-f', 'mpegts', source]);
    run(['-i', source, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+delay_moov+default_base_moof+frag_keyframe', '-frag_duration', '2000000', '-flush_packets', '1', '-f', 'mp4', output]);
    run(['-i', output, '-f', 'null', '-']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('H1c compares delayed MP4 initialization and MPEG-TS for H264/AAC stream copy', t => {
  const ffmpeg = mediaTool('ffmpeg');
  if (spawnSync(ffmpeg, ['-version']).status !== 0) return t.skip('Media tools unavailable');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-h1c-'));
  try {
    const source = path.join(root, 'input.ts');
    const run = args => {
      const result = spawnSync(ffmpeg, ['-v', 'error', '-xerror', ...args], { encoding: 'utf8', timeout: 20000 });
      assert.equal(result.status, 0, result.stderr);
    };
    run(['-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-f', 'lavfi', '-i', 'sine=sample_rate=48000', '-t', '4', '-c:v', 'libx264', '-g', '25', '-c:a', 'aac', '-f', 'mpegts', source]);
    for (const mode of ['delayed', 'transport']) {
      const capture = path.join(root, mode + (mode === 'delayed' ? '.mp4' : '.ts'));
      const final = path.join(root, mode + '-final.mp4');
      run(['-i', source, '-c', 'copy', ...(mode === 'delayed' ? ['-bsf:a', 'aac_adtstoasc', '-movflags', '+delay_moov+default_base_moof+frag_keyframe', '-frag_duration', '2000000', '-flush_packets', '1'] : ['-f', 'mpegts']), capture]);
      run(['-i', capture, '-c', 'copy', '-movflags', '+faststart', final]);
      for (const stream of ['0:v:0', '0:a:0']) run(['-i', final, '-map', stream, '-f', 'null', '-']);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
