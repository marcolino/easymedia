const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../src/tray-recordings');

test('tray counts, new status and HTTP errors', () => {
  const result = summarize([
    { id: 'a', status: 'recording' },
    { id: 'b', status: 'partial' },
    { id: 'c', status: 'failed', error: 'Server returned 403 Forbidden' },
    { id: 'd', status: 'completed' },
    { id: 'e', status: 'deleted' }
  ], new Set(['d']));
  assert.equal(result.active, 1);
  assert.equal(result.completed, 2);
  assert.equal(result.failed, 1);
  assert.equal(result.fresh, 2);
  assert.equal(result.entries.find(e => e.id === 'c').httpStatus, '403');
  assert.equal(result.entries.length, 4);
});

test('HTTP error formats are recognized', () => {
  for (const error of ['HTTP 403', 'HTTP error: 403', 'Server returned 403 Forbidden']) {
    const result = summarize([{ id: 'x', status: 'failed', error }], new Set());
    assert.equal(result.entries[0].httpStatus, '403');
  }
});
