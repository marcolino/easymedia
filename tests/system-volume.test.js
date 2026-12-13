const test = require('node:test');
const assert = require('node:assert/strict');
const { createSystemVolume, adapter, nextVolume, volumeLevels } = require('../src/system-volume');

test('no startup write; commands read current system level and serialize increments', async () => {
  let current = { volume: .22, muted: false };
  let reads = 0;
  const writes = [];
  const controller = createSystemVolume(() => ({
    read: async () => { reads++; return { ...current }; },
    setVolume: async value => { writes.push(value); current.volume = value; },
    setMute: async muted => { current.muted = muted; }
  }));
  assert.deepEqual(controller.state(), { mode: 'system', volume: 1, muted: false });
  assert.equal(reads, 0);
  assert.deepEqual(writes, []);
  const results = await Promise.all([controller.change('volume-up'), controller.change('volume-up')]);
  assert.deepEqual(results.map(r => r.volume), [.27, .32]);
  current.volume = .63; // An external mixer change is honored on the next key.
  assert.equal((await controller.change('volume-down')).volume, .58);
  assert.equal((await controller.change('mute')).muted, true);
  assert.equal((await controller.change('volume-up')).muted, false);
  assert.equal(current.volume, .64);
  await assert.rejects(controller.change('untrusted'), /Invalid audio action/);
});

test('unavailable master audio switches to shared internal volume and warns only once', async () => {
  let attempts = 0;
  const warnings = [];
  const controller = createSystemVolume(() => { attempts++; throw Error('unavailable'); }, message => warnings.push(message));
  const first = await controller.change('volume-down');
  assert.deepEqual(first, { mode: 'internal', volume: .94, muted: false, warning: true });
  assert.deepEqual(await controller.change('mute'), { mode: 'internal', volume: .94, muted: true, warning: false });
  assert.deepEqual(await controller.change('volume-up'), { mode: 'internal', volume: 1, muted: false, warning: false });
  assert.equal(attempts, 1);
  assert.equal(warnings.length, 1);
  assert.equal(controller.state().volume, 1);
});

test('failed write also activates internal fallback without forcing master volume', async () => {
  const controller = createSystemVolume(() => ({
    read: () => ({ volume: .45, muted: false }),
    setVolume: () => { throw Error('read only'); }
  }), () => {});
  assert.equal((await controller.change('volume-down')).mode, 'internal');
});

test('Linux pactl adjusts balanced or unequal channels proportionally, reads mute', async () => {
  const calls = [];
  const device = await adapter('linux', (file, args) => {
    calls.push(args);
    if (args[0] === 'get-default-sink') return 'sink';
    if (args[0] === 'get-sink-mute') return 'Mute: yes';
    return 'Volume: front-left: 32768 / 50% / 0 dB, front-right: 16384 / 25% / 0 dB';
  });
  assert.deepEqual(device.initial, { volume: .5, muted: true, values: [32768, 16384] });
  await device.setVolume(.75, device.initial);
  assert.deepEqual(calls.at(-1), ['set-sink-volume', 'sink', '49152', '24576']);
  await device.setMute(false);
  assert.deepEqual(calls.at(-1), ['set-sink-mute', 'sink', '0']);
});

test('PipeWire fallback uses current resolved node and actual mute/volume', async () => {
  const calls = [];
  let volume = .22, muted = true;
  const controller = createSystemVolume(() => adapter('linux', (file, args) => {
    calls.push([file, ...args]);
    if (file === 'pactl') throw Error('not installed');
    if (args[0] === 'inspect') return 'id 42, type PipeWire:Interface:Node';
    if (args[0] === 'get-volume') return `Volume: ${volume.toFixed(2)}${muted ? ' [MUTED]' : ''}`;
    if (args[0] === 'set-volume') volume = Number(args[2]);
    if (args[0] === 'set-mute') muted = args[2] === '1';
  }));
  assert.deepEqual(await controller.change('volume-up'), { mode: 'system', volume: .27, muted: false, warning: false });
  assert.ok(calls.some(c => c.join(' ') === 'wpctl set-volume 42 0.27'));
  assert.ok(calls.some(c => c.join(' ') === 'wpctl set-mute 42 0'));
  assert.equal((await controller.change('mute')).muted, true);
});

test('macOS adapter reads and sets volume and mute via AppleScript', async () => {
  const calls = [];
  const device = await adapter('darwin', (file, args) => { calls.push([file, ...args]); return '63:true'; });
  assert.deepEqual(await device.read(), { volume: .63, muted: true });
  await device.setVolume(.68);
  assert.deepEqual(calls.at(-1), ['osascript', '-e', 'set volume output volume 68']);
  await device.setMute(false);
  assert.deepEqual(calls.at(-1), ['osascript', '-e', 'set volume without output muted']);
});

test('Windows invokes a single allowlisted Core Audio operation and parses actual state', async () => {
  const calls = [];
  const controller = createSystemVolume(() => adapter('win32', (file, args) => {
    calls.push([file, ...args]); return '{"volume":0.55,"muted":false}';
  }));
  assert.deepEqual(await controller.change('volume-up'), { mode: 'system', volume: .55, muted: false, warning: false });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(-2), ['-Operation', 'volume-up']);
  assert.equal(calls[0][0], 'powershell.exe');
});

test('a fixed-volume output that silently ignores a change falls back', async () => {
  const controller = createSystemVolume(() => ({
    read: () => ({ volume: .5, muted: false }),
    setVolume: () => {}
  }), () => {});
  assert.equal((await controller.change('volume-up')).mode, 'internal');
});


test('mildly progressive volume has twenty steps and smaller low-level increments', () => {
  assert.equal(volumeLevels.length, 21);
  let value = 0;
  for (let i = 1; i < volumeLevels.length; i++) {
    value = nextVolume(value, 'volume-up');
    assert.equal(value, volumeLevels[i] / 100);
  }
  for (let i = volumeLevels.length - 2; i >= 0; i--) {
    value = nextVolume(value, 'volume-down');
    assert.equal(value, volumeLevels[i] / 100);
  }
  assert.equal(nextVolume(.80, 'volume-up'), .82);
  assert.equal(nextVolume(.82, 'volume-up'), .88);
  assert.equal(nextVolume(0, 'volume-up'), .02);
  assert.equal(nextVolume(.02, 'volume-up'), .05);
  assert.equal(nextVolume(.050003, 'volume-up'), .09);
  assert.equal(nextVolume(.99999, 'volume-up'), 1);
  assert.equal(nextVolume(0, 'volume-down'), 0);
});
