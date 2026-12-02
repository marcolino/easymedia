const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, formatCounts } = require('../src/tray-recordings');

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

test('scheduled count excludes cancelled and deleted recordings', () => {
  const result = summarize([
    { id: 'a', status: 'pending' },
    { id: 'b', status: 'pending' },
    { id: 'c', status: 'cancelled' },
    { id: 'd', status: 'deleted' }
  ], new Set());
  assert.equal(result.pending, 2);
  assert.equal(result.active, 0);
  assert.equal(result.completed, 0);
  assert.equal(result.failed, 0);
});

test('native tray labels place counts before category names without padding', () => {
  assert.deepEqual(formatCounts([
    { icon: '◷', label: 'Programmate', count: 123 },
    { icon: '●', label: 'In corso', count: 2 },
    { icon: '✓', label: 'Completate', count: 10 },
    { icon: '×', label: 'Non riuscite', count: 0 }
  ]), ['◷  123 Programmate', '●  2 In corso', '✓  10 Completate', '×  0 Non riuscite']);
});
