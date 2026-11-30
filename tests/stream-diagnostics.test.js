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
