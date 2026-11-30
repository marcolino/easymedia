const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createScheduler } = require('../src/scheduled-viewing');

test('scheduled viewing persists, rejects conflicts and fires once', () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-schedule-'));
  let now = 1000;
  try {
    const scheduler = createScheduler(profile, () => now);
    scheduler.add({ id: 'a', start: 2000, stop: 3000 });
    assert.throws(() => scheduler.add({ id: 'b', start: 2500, stop: 4000 }), /Overlapping/);
    const restored = createScheduler(profile, () => now);
    assert.equal(restored.list().length, 1);
    now = 2000;
    assert.equal(restored.due()[0].id, 'a');
    assert.deepEqual(restored.due(), []);
    restored.add({ id: 'c', start: 3000, stop: 4000 });
    restored.remove('c');
    assert.deepEqual(restored.list(), []);
  }
  finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
