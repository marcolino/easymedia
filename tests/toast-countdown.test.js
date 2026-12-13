const test = require('node:test');
const assert = require('node:assert/strict');
const { toastCountdownState } = require('../src/renderer/toast-countdown');

test('toast countdown begins full and empties at its existing deadline', () => {
  assert.deepEqual(toastCountdownState(7000), { remaining: 7000, offset: 0 });
  assert.deepEqual(toastCountdownState(7000, 3500), { remaining: 3500, offset: 50 });
  assert.deepEqual(toastCountdownState(7000, 0), { remaining: 0, offset: 100 });
});

test('toast countdown respects existing undo deadline on rerender and clamps invalid times', () => {
  assert.deepEqual(toastCountdownState(7000, 1750), { remaining: 1750, offset: 75 });
  assert.deepEqual(toastCountdownState(7000, 8000), { remaining: 7000, offset: 0 });
  assert.deepEqual(toastCountdownState(7000, -100), { remaining: 0, offset: 100 });
  assert.deepEqual(toastCountdownState(7000, NaN), { remaining: 0, offset: 100 });
  assert.deepEqual(toastCountdownState(0), { remaining: 0, offset: 100 });
});
