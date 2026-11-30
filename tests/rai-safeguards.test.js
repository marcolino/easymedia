'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createRecorder } = require('../src/recording');

function setup(t, kill) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-safeguards-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stderr = new PassThrough();
  const signals = [];
  child.kill = signal => {
    signals.push(signal);
    kill?.(signal, child);
  };
  const recorder = createRecorder(root, root, () => ({
    directUrl: 'https://example.org/live'
  }), {
    available: () => true,
    probe: () => 0,
    exitDelays: [10, 25, 100],
    spawn: () => child
  });
  const start = Date.now();
  const entry = recorder.add({ channelId: 'test', name: 'Test',
    title: 'Fixture', start, stop: start + 60000 }).entries[0];
  return { recorder, child, signals, entry };
}

test('H6d4 escalates once and waits for confirmed closure', async t => {
  const { recorder, signals, entry } = setup(t, (signal, child) => {
    if (signal === 'SIGINT') child.emit('error', Error('signal failed'));
    if (signal === 'SIGKILL') child.emit('close', null, signal);
  });
  await Promise.all([recorder.stopAndWait(entry.id), recorder.stopAndWait(entry.id)]);
  assert.deepEqual(signals, ['SIGINT', 'SIGKILL']);
  assert.equal(recorder.list().entries[0].status, 'failed');
});

test('H6d4 timeout retains ownership and prevents deletion', async t => {
  const { recorder, child, signals, entry } = setup(t);
  try {
    await assert.rejects(recorder.discardRecording(entry.id), /did not stop/);
    assert.deepEqual(signals, ['SIGINT', 'SIGKILL']);
    assert.equal(recorder.list().entries[0].status, 'recording');
    assert.throws(() => recorder.deleteRecording(entry.id), /unavailable/);
  } finally {
    child.emit('close', null, 'SIGKILL');
  }
});

test('H6d4 access denial diagnostics do not persist secrets', t => {
  const { recorder, child } = setup(t);
  child.stderr.write('Error opening input: HTTP 403 https://example.org/live?token=secret');
  child.emit('close', 1);
  const entry = recorder.list().entries[0];
  assert.equal(entry.status, 'failed');
  assert.equal(entry.error, 'Access denied');
  assert.ok(!JSON.stringify(entry).includes('secret'));
});
