const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('native player gain stays at unity in system mode, fallback syncs without writes at startup', async () => {
  const context = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/playback-audio.js'), 'utf8'), context);
  const applied = [], shown = [], calls = [];
  let notify;
  const api = {
    playbackAudioState: async () => ({ mode: 'system', volume: 1, muted: false }),
    playbackAudioChange: async action => {
      calls.push(action);
      return { mode: 'system', volume: .22, muted: true, warning: false };
    },
    onPlaybackAudioSync: callback => { notify = callback; }
  };
  const player = context.createPlaybackAudio(api, (...gain) => applied.push(gain), state => shown.push(state));
  await player.ready;
  assert.deepEqual(calls, []);
  assert.deepEqual(applied.at(-1), [1, false]);
  await player.change('mute');
  assert.deepEqual(calls, ['mute']);
  assert.deepEqual(applied.at(-1), [1, false]);
  assert.equal(shown.at(-1).volume, .22);
  assert.equal(shown.at(-1).muted, true);
  notify({ mode: 'internal', volume: .55, muted: true });
  assert.deepEqual(applied.at(-1), [.55, true]);
});


test('volume OSD shows proportional bar and mute state without numeric label', () => {
  const context = vm.createContext({ console, clearTimeout() {}, setTimeout() { return 1; } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/playback-audio.js'), 'utf8'), context);
  const fill = { style: {} };
  const meter = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, querySelector() { return fill; }, classList: { toggle(k, v) { meter.muted = v; } } };
  const waves = { toggleAttribute(k, v) { this.hidden = v; } };
  const muted = { toggleAttribute(k, v) { this.hidden = v; } };
  const osd = { hidden: true, querySelector(k) { return ({ '.volume-meter': meter, '.volume-waves': waves, '.volume-muted': muted })[k]; } };
  context.renderPlaybackVolume(osd, { volume: .24, muted: false });
  assert.equal(fill.style.width, '24%');
  assert.equal(meter.attrs['aria-valuenow'], '24');
  assert.equal(osd.hidden, false);
  assert.equal(waves.hidden, false);
  context.renderPlaybackVolume(osd, { volume: .24, muted: true });
  assert.equal(meter.muted, true);
  assert.equal(muted.hidden, false);
  assert.equal(fill.style.width, '24%');
});
