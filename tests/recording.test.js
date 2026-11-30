const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createRecorder } = require('../src/recording');

test('recording persists, starts once, writes a file and reports completion', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-pvr-'));
  let time = 1000;
  let child;
  let launches = 0;
  const options = {
    now: () => time,
    available: () => true,
    probe: () => 430,
    spawn: (_command, args) => {
      launches++;
      child = new EventEmitter();
      child.stdin = new PassThrough();
      fs.writeFileSync(args.at(-1), 'test video');
      return child;
    }
  };
  const create = () => createRecorder(root, path.join(root, 'videos'), () => ({ directUrl: 'https://example.org/live' }), options);
  try {
    let recorder = create();
    recorder.add({ channelId: 'rai1', name: 'Rai 1', title: 'Test', start: 122000, stop: 132000 });
    recorder = create();
    assert.equal(recorder.list().entries[0].status, 'pending');
    time = 2000;
    recorder.tick();
    recorder.tick();
    assert.equal(launches, 1);
    time = 432000;
    child.emit('close', 255);
    const entry = recorder.list().entries[0];
    assert.equal(entry.status, 'completed');
    assert.ok(fs.existsSync(entry.file));
    assert.equal(create().list().entries[0].status, 'completed');
  }
  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stopping an active recording preserves the playable file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-stop-'));
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000,
      available: () => true,
      probe: () => 12,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'video');
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'la7', name: 'LA7', title: 'Test', start: 1000, stop: 90000 }).entries[0];
    recorder.cancel(entry.id);
    assert.equal(child.stdin.writableEnded, false);
    recorder.stopRecording(entry.id);
    assert.equal(child.stdin.writableEnded, true);
    child.emit('close', 0);
    assert.equal(recorder.list().entries[0].status, 'stopped');
    assert.ok(fs.existsSync(entry.file));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('recurring rules persist, match dates and titles, and avoid duplicates', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-repeat-'));
  const start = +new Date(2026, 11, 1, 20);
  const create = () => createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
    now: () => start - 86400000,
    available: () => true
  });
  try {
    let recorder = create();
    recorder.addRule({ channelId: 'la7', name: 'LA7', title: 'Test' }, '2026-12-01', '2026-12-01');
    recorder = create();
    const rows = [{ id: 'la7', name: 'LA7', programmes: [
      { start, stop: start + 3600000, title: [{ text: ' TEST ' }] },
      { start: start + 86400000, stop: start + 90000000, title: [{ text: 'Test' }] }
    ] }];
    recorder.syncRules(rows);
    recorder.syncRules(rows);
    assert.equal(recorder.list().entries.length, 1);
    assert.equal(recorder.list().entries[0].recordStart, start - 120000);
    recorder.removeRule(recorder.list().rules[0].id);
    assert.equal(recorder.list().entries[0].status, 'cancelled');
    assert.equal(create().list().rules.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('deletion removes the video and keeps recurring duplicate protection', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-delete-'));
  try {
    const video = path.join(root, 'test.mp4');
    fs.writeFileSync(video, 'video');
    const start = +new Date(2026, 11, 1, 20);
    fs.writeFileSync(path.join(root, 'recordings.json'), JSON.stringify({
      folder: root,
      entries: [{ id: 'done', channelId: 'la7', start, status: 'completed', file: video },
        { id: 'pending', status: 'pending' }],
      rules: [{ id: 'rule', channelId: 'la7', title: 'Test', from: '2026-12-01', until: null }]
    }));
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => start - 86400000
    });
    assert.throws(() => recorder.deleteRecording('pending'));
    recorder.deleteRecording('done');
    assert.equal(fs.existsSync(video), false);
    recorder.syncRules([{ id: 'la7', programmes: [{ start, stop: start + 3600000, title: [{ text: 'Test' }] }] }]);
    assert.equal(recorder.list().entries.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('partial recordings with existing nonempty files are playable', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-partial-'));
  try {
    const file = path.join(root, 'partial.mp4');
    fs.writeFileSync(file, 'video');
    fs.writeFileSync(path.join(root, 'recordings.json'), JSON.stringify({
      folder: root,
      entries: [{ id: 'partial', status: 'partial', file }],
      rules: []
    }));
    const recorder = createRecorder(root, root, () => null);
    assert.equal(recorder.list().entries[0].playable, true);
    fs.truncateSync(file, 0);
    assert.equal(recorder.list().entries[0].playable, false);
    fs.unlinkSync(file);
    assert.equal(recorder.list().entries[0].playable, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('legacy recording paths recover only when matching files exist', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-migration-'));
  try {
    const old = path.join(root, 'EasyTV');
    const folder = path.join(root, 'EasyMedia');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'partial.mp4'), 'video');
    fs.writeFileSync(path.join(folder, 'legacy.ts.mp4'), 'video');
    const file = path.join(root, 'recordings.json');
    fs.writeFileSync(file, JSON.stringify({ folder: old, entries: [
      { id: 'a', status: 'partial', file: path.join(old, 'partial.mp4') },
      { id: 'b', status: 'partial', file: path.join(old, 'missing.mp4') },
      { id: 'c', status: 'completed', file: path.join(old, 'legacy.ts') }
    ] }));
    const create = () => createRecorder(root, folder, () => null);
    const result = create().list();
    assert.equal(result.folder, folder);
    assert.equal(result.entries[0].file, path.join(folder, 'partial.mp4'));
    assert.equal(result.entries[0].playable, true);
    assert.equal(result.entries[1].file, path.join(old, 'missing.mp4'));
    assert.equal(result.entries[1].playable, false);
    assert.equal(result.entries[2].file, path.join(folder, 'legacy.ts.mp4'));
    assert.equal(result.entries[2].playable, true);
    assert.ok(!fs.existsSync(file + '.pre-path-migration.bak'));
    assert.deepEqual(create().list(), result);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('discard waits for active recording to close before deleting its file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-discard-'));
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000,
      available: () => true,
      probe: () => 12,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'video');
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'la7', name: 'LA7', title: 'Test', start: 1000, stop: 90000 }).entries[0];
    const pending = recorder.discardRecording(entry.id);
    assert.ok(fs.existsSync(entry.file));
    assert.equal(child.stdin.writableEnded, true);
    child.emit('close', 0);
    await pending;
    assert.equal(fs.existsSync(entry.file), false);
    assert.equal(recorder.list().entries.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
