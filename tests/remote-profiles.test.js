const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { remotePresets, normalizeRemoteConfig, bindingConflict } = require('../src/renderer/remote-profiles');
const { createPreferences } = require('../src/preferences');

test('remote presets preserve existing keyboard assignments', () => {
  const [keyboard, strong] = remotePresets();
  assert.equal(keyboard.bindings.find(b => b.action === 'guide').key, 'F2');
  assert.equal(strong.bindings.find(b => b.action === 'guide').key, 'F4');
  assert.equal(strong.bindings.filter(b => b.action.startsWith('guide')).length, 1);
  assert.equal(strong.bindings.find(b => b.action === 'volume-up').key, 'ArrowRight');
  assert.equal(strong.bindings.find(b => b.action === 'power').button, 'POWER');
  assert.equal(normalizeRemoteConfig().active, 'keyboard');
});

test('remote profile selection survives preference reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-profile-'));
  try {
    const app = { getPath: () => dir };
    const prefs = createPreferences(app, [], []);
    prefs.update({ ...prefs.get(), remote: { active: 'strong', custom: [] } });
    assert.equal(createPreferences(app, [], []).get().remote.active, 'strong');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid remote bindings and unknown selections are normalized', () => {
  const config = normalizeRemoteConfig({ active: 'unknown', custom: [{ id: 'custom-test', name: 'Test', bindings: [
    { action: 'mute', key: 'm', button: 'Mute' },
    { action: 'power', key: 'm', button: 'Power' },
    { action: 'unknown', key: 'x', button: 'X' }
  ] }] });
  assert.equal(config.active, 'keyboard');
  assert.equal(config.custom[0].bindings.length, 1);
});


test('navigation and playback may share a key but same-context actions may not', () => {
  const left = { action: 'left', key: 'ArrowLeft', button: 'V-' };
  const volume = { action: 'volume-down', key: 'ArrowLeft', button: 'V-' };
  assert.equal(bindingConflict(left, volume), false);
  assert.equal(bindingConflict(volume, { action: 'volume-up', key: 'ArrowLeft' }), true);
  const config = normalizeRemoteConfig({ active: 'custom-test', custom: [{ id: 'custom-test', name: 'Test', bindings: [left, volume] }] });
  assert.equal(config.custom[0].bindings.length, 2);
});

test('H3 resolves shared arrows according to playback context', () => {
  const { remoteAction } = require('../src/renderer/remote-profiles');
  const config = { active: 'strong' };
  assert.equal(remoteAction(config, 'ArrowLeft'), 'left');
  assert.equal(remoteAction(config, 'ArrowLeft', true), 'volume-down');
  assert.equal(remoteAction(config, 'ArrowUp', true), 'next');
  assert.equal(remoteAction(config, 'F4'), 'guide');
});

test('H3b Direct TV audio resolves keyboard, STRONG and custom mappings', () => {
  const { directAudioAction } = require('../src/renderer/remote-profiles');
  for (const active of ['keyboard', 'strong']) {
    assert.equal(directAudioAction({ active }, 'ArrowLeft'), 'volume-down');
    assert.equal(directAudioAction({ active }, 'ArrowRight'), 'volume-up');
    assert.equal(directAudioAction({ active }, 'm'), 'mute');
  }
  const custom = { active: 'custom-test', custom: [{ id: 'custom-test', name: 'Test', bindings: [{ action: 'volume-up', key: 'x', button: 'V+' }] }] };
  assert.equal(directAudioAction(custom, 'x'), 'volume-up');
  assert.equal(directAudioAction(custom, 'ArrowRight'), undefined);
});

test('H4 portable profiles round trip without overwriting existing profiles', () => {
  const { exportRemoteProfile, importRemoteProfile, activeRemoteProfile } = require('../src/renderer/remote-profiles');
  const source = { active: 'strong' };
  const result = importRemoteProfile(source, exportRemoteProfile(source), 'custom-import');
  assert.equal(result.active, 'custom-import');
  assert.deepEqual(activeRemoteProfile(result).bindings, activeRemoteProfile(source).bindings.map(b => ({ ...b, key: b.key.length === 1 ? b.key.toLowerCase() : b.key })));
  assert.throws(() => importRemoteProfile(result, exportRemoteProfile(source), 'custom-import'));
  assert.throws(() => importRemoteProfile(source, '{', 'custom-invalid'));
  const invalid = JSON.parse(exportRemoteProfile(source));
  invalid.bindings.push({ action: 'mute', key: 'x', button: 'X' });
  assert.throws(() => importRemoteProfile(source, JSON.stringify(invalid), 'custom-invalid'));
});

test('H4b playback keyboard fallback survives imported keyboard profiles', () => {
  const { playbackKeyAction, importRemoteProfile, exportRemoteProfile } = require('../src/renderer/remote-profiles');
  const imported = importRemoteProfile({}, exportRemoteProfile({ active: 'keyboard' }), 'custom-keyboard');
  assert.equal(playbackKeyAction(imported, 'ArrowLeft'), 'volume-down');
  assert.equal(playbackKeyAction(imported, 'ArrowUp'), 'next');
  assert.equal(playbackKeyAction({ active: 'strong' }, 'ArrowRight', true), 'volume-up');
  assert.equal(playbackKeyAction({}, 'ArrowUp', true), 'volume-up');
});

test('RC1 setup prefills presets, keeps shared actions adjacent and starts new profiles empty', () => {
  const { remoteSetupSteps, remoteActions } = require('../src/renderer/remote-profiles');
  for (const preset of remotePresets()) {
    const steps = remoteSetupSteps(preset);
    assert.equal(steps.length, remoteActions.length);
    assert.ok(steps.every(s => s.key));
    assert.deepEqual(steps.map(s => s.action).slice(0, 8), [
      'up', 'next', 'down', 'previous', 'left', 'volume-down', 'right', 'volume-up'
    ]);
    assert.equal(steps.find(s => s.action === 'digit-0').label, 'Number');
    assert.equal(steps.find(s => s.action === 'digit-0').digit, '0');
    assert.ok(remoteSetupSteps(preset, false).every(s => s.key === ''));
  }
  const strong = remotePresets()[1];
  const steps = remoteSetupSteps(strong);
  assert.deepEqual(['home', 'guide', 'recordings', 'settings'].map(action => steps.find(s => s.action === action).key), ['F1', 'F4', 'F3', 'F2']);
  steps[0].key = 'x';
  assert.equal(strong.bindings.find(b => b.action === 'up').key, 'ArrowUp');
  const custom = { bindings: [{ action: 'mute', key: 'm', button: 'Mute' }] };
  assert.equal(remoteSetupSteps(custom).filter(s => s.key).length, 1);
});

test('H5f capture permits shared navigation/playback arrows but preserves bindings on conflict', () => {
  const { remoteSetupSteps, assignRemoteSetupKey } = require('../src/renderer/remote-profiles');
  const steps = remoteSetupSteps(remotePresets()[1], false);
  const index = action => steps.findIndex(s => s.action === action);
  const assign = (action, key) => assignRemoteSetupKey(steps, index(action), key);
  assert.equal(assign('left', 'ArrowLeft').assigned, true);
  assert.equal(assign('volume-down', 'ArrowLeft').assigned, true);
  assert.equal(assign('volume-up', 'ArrowRight').assigned, true);
  assert.equal(assign('volume-up', 'ArrowLeft').conflict.action, 'volume-down');
  assert.equal(steps[index('volume-up')].key, 'ArrowRight');
  assert.equal(assign('home', 'F1').assigned, true);
  assert.equal(assign('guide', 'F1').conflict.action, 'home');
  assert.equal(steps[index('guide')].key, '');
  assert.equal(assign('guide', 'x'.repeat(41)).invalid, true);
});
