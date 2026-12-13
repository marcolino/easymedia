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

test('guide recording marker follows outstanding requests and terminal failures', () => {
  const { recordingProgrammeState } = require('../src/renderer/recording-duration');
  const entry = { channelId: 'la7', start: 1000, id: 'a' };
  for (const status of ['pending', 'recording']) {
    const active = { ...entry, status };
    assert.deepEqual(recordingProgrammeState([active], 'la7', 1000), { active, failure: null });
  }
  const failure = { ...entry, status: 'failed', error: 'Access denied' };
  assert.deepEqual(recordingProgrammeState([failure], 'la7', 1000), { active: undefined, failure });
  const retry = { ...entry, id: 'b', status: 'pending' };
  assert.deepEqual(recordingProgrammeState([failure, retry], 'la7', 1000), { active: retry, failure: null });
  for (const status of ['cancelled', 'completed', 'missed', 'partial', 'stopped']) {
    assert.deepEqual(recordingProgrammeState([{ ...entry, status }], 'la7', 1000), { active: undefined, failure: null });
  }
});
