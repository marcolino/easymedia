const test = require('node:test');
const assert = require('node:assert/strict');
const { recordingDurationModel } = require('../src/renderer/recording-duration');

test('RC10 duration formatting and actual capture progress', () => {
  const entry = { status: 'recording', start: 0, stop: 5100000, attempts: [{ mediaSeconds: 35 }] };
  assert.equal(recordingDurationModel(entry).text, '35" / 1:25');
  entry.attempts[0].mediaSeconds = 728;
  assert.equal(recordingDurationModel(entry).text, '12\' 08" / 1:25');
  entry.attempts[0].mediaSeconds = 4320;
  assert.equal(recordingDurationModel(entry).text, '1h 12\' / 1:25');
  assert.equal(recordingDurationModel({ ...entry, status: 'completed', mediaDuration: 5100 }).text, '1:25');
  assert.equal(recordingDurationModel({ ...entry, status: 'pending' }).text, '1:25');
  assert.equal(recordingDurationModel({ ...entry, status: 'partial', mediaDuration: 2550 }).percent, 50);
  assert.equal(recordingDurationModel({ ...entry, manualStop: true }).percent, null);
});
