const test = require('node:test');
const assert = require('node:assert/strict');
const { streamURLs, probeStream } = require('../src/stream-diagnostics');

test('ordered stream URLs are deduplicated', () => {
  assert.deepEqual(streamURLs({ directUrl: 'https://a', alternativeUrls: ['https://a', 'https://b'] }), ['https://a', 'https://b']);
});

test('stream probe reports video and access denial without leaking URLs', async () => {
  const ok = await probeStream('https://a', (cmd, args, opts, cb) => cb(null, '{"streams":[{"codec_type":"video"}]}', ''));
  assert.equal(ok.status, 'available');
  const denied = await probeStream('https://a', (cmd, args, opts, cb) => cb(Error('failed'), '', 'Server returned 403 Forbidden https://a'));
  assert.deepEqual(denied, { status: 'unauthorized', http: '403' });
});


test('recording preflight caches results and checks alternative URLs', async () => {
  const { createProbeCache } = require('../src/stream-diagnostics');
  let time = 0;
  const calls = [];
  const check = createProbeCache(async url => {
    calls.push(url);
    return { status: url === 'https://a' ? 'unauthorized' : 'available' };
  }, () => time);
  const channel = { directUrl: 'https://a', alternativeUrls: ['https://b'] };
  assert.equal((await check(channel)).status, 'available');
  await check(channel);
  assert.deepEqual(calls, ['https://a', 'https://b']);
  time = 300001;
  await check(channel);
  assert.deepEqual(calls, ['https://a', 'https://b', 'https://a']);
  await check({ directUrl: 'https://c' });
  assert.equal(calls.at(-1), 'https://c');
});

test('LA7 preflight uses the recorder input policy only for the factory stream', async () => {
  const { recordingInputArgs } = require('../src/recording');
  const la7 = require('../src/config/tvs.json').find(channel => channel.id === 'la7');
  for (const [channel, url] of [
    [la7, la7.directUrl],
    [{ ...la7, id: 'custom' }, la7.directUrl],
    [{ ...la7, directUrl: 'https://example.org/live' }, la7.directUrl],
    [la7, 'https://example.org/live']
  ]) {
    await probeStream(url, (cmd, args, opts, cb) => {
      assert.deepEqual(args.slice(2, args.indexOf('-show_entries')), recordingInputArgs(channel, url));
      assert.equal(args.includes('-extension_picky'), channel === la7 && url === la7.directUrl);
      assert.ok(!args.includes('-allowed_extensions'));
      cb(null, '{"streams":[{"codec_type":"video"}]}', '');
    }, channel);
  }
});

test('probe cache does not share LA7 compatibility results with a custom channel', async () => {
  const { createProbeCache } = require('../src/stream-diagnostics');
  const la7 = require('../src/config/tvs.json').find(channel => channel.id === 'la7');
  const calls = [];
  const check = createProbeCache(async (url, run, channel) => {
    calls.push(channel.id);
    return { status: channel.id === 'la7' ? 'available' : 'failed' };
  });
  assert.equal((await check(la7)).status, 'available');
  assert.equal((await check({ ...la7, id: 'custom' })).status, 'failed');
  assert.equal((await check(la7)).status, 'available');
  assert.deepEqual(calls, ['la7', 'custom']);
});

test('schedule preflight is advisory, skips due recordings and ignores stale warnings', async () => {
  const { recordingScheduleFeedback } = require('../src/stream-diagnostics');
  const entry = { id: 'a', channelId: 'la7', start: 2000, recordStart: 1500, status: 'pending' };
  let state = { entries: [entry] };
  let time = 1000;
  let calls = 0;
  const read = () => state;
  const check = async () => { calls++; return { status: 'failed' }; };
  const feedback = () => recordingScheduleFeedback(read, entry, check, () => time);
  assert.equal((await feedback()).streamWarning, 'failed');
  assert.equal(state.entries[0].status, 'pending');
  time = 1500;
  assert.equal((await feedback()).streamWarning, null);
  state = { entries: [{ ...entry, status: 'recording' }] };
  assert.equal((await feedback()).streamWarning, null);
  state = { entries: [{ ...entry, status: 'failed' }] };
  assert.equal((await feedback()).streamWarning, null);
  assert.equal(calls, 1);
  time = 1000;
  state = { entries: [entry] };
  const changed = await recordingScheduleFeedback(read, entry, async () => {
    state = { entries: [{ ...entry, status: 'failed' }] };
    return { status: 'failed' };
  }, () => time);
  assert.equal(changed.streamWarning, null);
  assert.equal(changed.entries[0].status, 'failed');
});
