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
    probe: () => 910,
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
    recorder.add({ channelId: 'rai1', name: 'Rai 1', title: 'Test', start: 302000, stop: 312000 });
    recorder = create();
    assert.equal(recorder.list().entries[0].status, 'pending');
    time = 2000;
    recorder.tick();
    recorder.tick();
    assert.equal(launches, 1);
    time = 912000;
    child.emit('close', 0);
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
    child.emit('close', 255);
    assert.equal(recorder.list().entries[0].status, 'stopped');
    assert.equal(recorder.list().entries[0].integrityWarning, false);
    assert.equal(recorder.list().entries[0].missingDuration, null);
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
    assert.equal(recorder.list().entries[0].recordStart, start - 300000);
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

test('recording validation must finish before completion; corrupt media fails', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-integrity-'));
  let child, resolveValidation;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true, probe: () => 910,
      validate: () => new Promise(resolve => { resolveValidation = resolve; }),
      spawn: (_command, args) => {
        assert.ok(args.includes('+delay_moov+default_base_moof+frag_keyframe'));
        assert.ok(args.includes('2000000'));
        assert.ok(!args.includes('aac_adtstoasc'));
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'test video');
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'tv8', name: 'TV8', title: 'Test', start: 1000, stop: 131000 }).entries[0];
    child.emit('close', 0);
    assert.equal(recorder.list().entries[0].status, 'recording');
    const waiting = recorder.stopAndWait(entry.id);
    resolveValidation(false);
    await waiting;
    assert.equal(recorder.list().entries[0].status, 'failed');
    assert.equal(recorder.list().entries[0].playable, false);
    assert.equal(createRecorder(root, root, () => null).list().entries[0].status, 'failed');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unexpected nonzero exit cannot produce a completed recording', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-exit-'));
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true, probe: () => 910, validate: () => true,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'test video');
        return child;
      }
    });
    recorder.add({ channelId: 'tv8', name: 'TV8', title: 'Test', start: 1000, stop: 131000 });
    child.emit('close', 1);
    assert.equal(recorder.list().entries[0].status, 'partial');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('configured margins persist and graceful shutdown marks playable recording interrupted', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-rc5-'));
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true, probe: () => 12,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        fs.writeFileSync(args.at(-1), 'video');
        return child;
      }
    });
    recorder.setMargins(5, 10);
    const entry = recorder.add({ channelId: 'la7', name: 'LA7', title: 'Test', start: 1000, stop: 90000 }).entries[0];
    assert.equal(entry.recordStop, 690000);
    child.stdout.write('out_time_us=1000000\n');
    child.stderr.write('test https://example.org/private\n');
    const done = recorder.stop(true);
    assert.equal(child.stdin.writableEnded, true);
    child.emit('close', 0);
    await done;
    const result = recorder.list().entries[0];
    assert.equal(result.status, 'interrupted');
    assert.equal(result.playable, true);
    assert.equal(result.attempts[0].firstMediaAt, 1000);
    assert.equal(result.attempts[0].stderr.trim(), 'test [URL]');
    assert.deepEqual(recorder.list().margins, { pre: 5, post: 10 });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('watchdog records stalled and resumed media without stopping the process', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-watchdog-'));
  let time = 1000;
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => time, available: () => true, probe: () => 10, watchdogInterval: 5,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        fs.writeFileSync(args.at(-1), 'video');
        return child;
      }
    });
    recorder.add({ channelId: 'la7', name: 'LA7', title: 'Test', start: 1000, stop: 90000 });
    child.stdout.write('out_time_us=1000000\n');
    time += 61000;
    await new Promise(resolve => setTimeout(resolve, 25));
    const attempt = recorder.list().entries[0].attempts[0];
    assert.equal(attempt.stalls.length, 1);
    assert.equal(attempt.stalls[0].prolonged, true);
    assert.equal(child.stdin.writableEnded, false);
    child.stdout.write('out_time_us=2000000\n');
    assert.equal(attempt.stalls[0].resumedAt, time);
    child.emit('close', 0);
    const result = recorder.list().entries[0];
    assert.equal(result.mediaDuration, 10);
    assert.equal(result.error, 'Insufficient media duration');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('recovery preserves a usable segment and stops retrying on user request', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-recovery-'));
  let child;
  let launches = 0;
  let time = 1000;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => time, available: () => true, probe: filename => fs.existsSync(filename) ? 10 : 0,
      recovery: true, retryDelays: [5],
      spawn: (_command, args) => {
        launches++;
        child = new EventEmitter();
        child.stdin = new PassThrough();
        child.stderr = new PassThrough();
        if (launches === 1) fs.writeFileSync(args.at(-1), 'first segment');
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'la7', name: 'LA7', title: 'Recovery', start: 1000, stop: 90000 }).entries[0];
    time += 10000;
    child.emit('close', 0);
    assert.equal(recorder.list().entries[0].status, 'recording');
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(launches, 2);
    assert.ok(fs.existsSync(entry.file));
    recorder.stopRecording(entry.id);
    child.emit('close', 0);
    const result = recorder.list().entries[0];
    assert.equal(result.status, 'partial');
    assert.equal(result.integrityWarning, true);
    assert.equal(result.file, entry.file);
    assert.equal(result.playable, true);
    assert.equal(result.attempts.length, 2);
    recorder.deleteRecording(entry.id);
    assert.equal(fs.existsSync(entry.file), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('LA7 compatibility is limited to the exact factory input', () => {
  const { recordingInputArgs } = require('../src/recording');
  const la7 = require('../src/config/tvs.json').find(c => c.id === 'la7');
  assert.ok(recordingInputArgs(la7, la7.directUrl).includes('-extension_picky'));
  assert.ok(!recordingInputArgs(la7, la7.directUrl).includes('-allowed_extensions'));
  assert.ok(!recordingInputArgs(la7, 'https://example.org/live').includes('-extension_picky'));
  assert.ok(!recordingInputArgs({ ...la7, id: 'custom-la7' }, la7.directUrl).includes('-extension_picky'));
  assert.ok(!recordingInputArgs({ ...la7, directUrl: 'https://example.org/live' }, la7.directUrl).includes('-extension_picky'));
});

test('immediate manual recording omits time limit and persists preference', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-immediate-'));
  let child;
  let args;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true, probe: () => 12,
      spawn: (_command, input) => {
        args = input;
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'video');
        return child;
      }
    });
    assert.equal(recorder.list().autoStopImmediate, true);
    recorder.setAutoStopImmediate(false);
    const entry = recorder.add({ channelId: 'la7', name: 'LA7', title: 'Test', start: 0, stop: 90000, immediate: true, manualStop: true }).entries[0];
    assert.equal(entry.recordStart, 1000);
    assert.ok(!args.includes('-t'));
    recorder.stopRecording(entry.id);
    child.emit('close', 0);
    assert.equal(recorder.list().entries[0].status, 'stopped');
    assert.equal(recorder.list().autoStopImmediate, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('AAC muxer error triggers a targeted retry and excludes tiny segments', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-aac-'));
  const launches = [];
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true,
      probe: filename => fs.readFileSync(filename, 'utf8') === 'tiny' ? 0.04 : 12,
      spawn: (_command, args) => {
        const child = new EventEmitter();
        child.stdin = new PassThrough();
        child.stderr = new PassThrough();
        fs.writeFileSync(args.at(-1), launches.length ? 'good' : 'tiny');
        launches.push({ child, args });
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'canale5', name: 'Canale 5', title: 'Test', start: 1000, stop: 90000 }).entries[0];
    assert.ok(!launches[0].args.includes('aac_adtstoasc'));
    launches[0].child.stderr.write('Malformed AAC bitstream detected');
    launches[0].child.emit('close', 1);
    assert.equal(launches.length, 2);
    assert.ok(launches[1].args.includes('aac_adtstoasc'));
    recorder.stopRecording(entry.id);
    launches[1].child.emit('close', 0);
    const result = recorder.list().entries[0];
    assert.equal(result.status, 'partial');
    assert.equal(result.playable, true);
    assert.equal(result.integrityWarning, true);
    assert.equal(result.segments.length, 1);
    assert.equal(result.unusableSegments.length, 1);
    assert.ok(fs.existsSync(launches[0].args.at(-1)));
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'recordings.json'), 'utf8'));
    assert.equal(Object.values(saved.aacStreams).length, 1);
    assert.equal(Object.values(saved.aacStreams)[0], true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('manual stop cannot promote a 40ms recording to playable', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-tiny-'));
  let child;
  try {
    const recorder = createRecorder(root, root, () => ({ directUrl: 'https://example.org/live' }), {
      now: () => 1000, available: () => true, probe: () => 0.04,
      spawn: (_command, args) => {
        child = new EventEmitter();
        child.stdin = new PassThrough();
        fs.writeFileSync(args.at(-1), 'tiny');
        return child;
      }
    });
    const entry = recorder.add({ channelId: 'canale5', name: 'Canale 5', title: 'Test', start: 1000, stop: 90000 }).entries[0];
    recorder.stopRecording(entry.id);
    child.emit('close', 1);
    const result = recorder.list().entries[0];
    assert.equal(result.status, 'failed');
    assert.equal(result.playable, false);
    assert.equal(result.mediaDuration, 0.04);
    assert.equal(result.integrityWarning, true);
    assert.ok(fs.existsSync(entry.file));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('recurring rules include programmes already in progress', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-late-'));
  const start = +new Date(2026, 11, 15, 17, 30);
  const stop = start + 90 * 60000;
  const now = start + 20 * 60000;

  try {
    const recorder = createRecorder(
      root, root,
      () => ({ directUrl: 'https://example.org/live' }),
      {
        now: () => now,
        available: () => true
      }
    );

    recorder.addRule({
      channelId: 'nove',
      name: 'NOVE',
      title: 'Little Big Italy'
    }, '2026-12-14', null);

    const rows = [{
      id: 'nove',
      name: 'NOVE',
      programmes: [
        {
          start,
          stop,
          title: [{ text: 'Little Big Italy' }]
        },
        {
          start: start - 7200000,
          stop: start - 3600000,
          title: [{ text: 'Little Big Italy' }]
        }
      ]
    }];

    recorder.syncRules(rows);
    recorder.syncRules(rows);

    const entries = recorder.list().entries;

    assert.equal(entries.length, 1);
    assert.equal(entries[0].status, 'pending');
    assert.equal(entries[0].recordStart, now);
    assert.equal(entries[0].recordStop, stop + 600000);
    assert.equal(entries[0].start, start);

    recorder.cancel(entries[0].id);
    recorder.syncRules(rows);

    assert.equal(recorder.list().entries.length, 1);
    assert.equal(recorder.list().entries[0].status, 'cancelled');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
