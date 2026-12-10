'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverRaiPlay } = require('../src/stream-resolvers/raiplay');
const page = 'https://www.raiplay.it/dirette/rai1';

test('discovers published metadata without fetching media', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(String(url));
    return calls.length === 1 ? new Response('<div data-video-json="/rai1.json">') :
      Response.json({ video: { content_url: 'https://mediapolis.rai.it/relinker?cont=1' } });
  };
  assert.deepEqual(await discoverRaiPlay(page, { fetcher }), {
    channel: 'rai1', metadataFound: true, contentHost: 'mediapolis.rai.it'
  });
  assert.equal(calls.length, 2);
});

test('stops on access denial', async () => {
  await assert.rejects(discoverRaiPlay(page, { fetcher: async () => new Response('', { status: 403 }) }), /403/);
});

test('rejects external metadata origin', async () => {
  await assert.rejects(discoverRaiPlay(page, { fetcher: async () => new Response('<div data-video-json="https://example.com/a">') }), /origin/);
});

test('rejects nonofficial page', async () => {
  await assert.rejects(discoverRaiPlay('https://example.com/dirette/rai1'), /official/);
});

const { resolveRaiPlay } = require('../src/stream-resolvers/raiplay');

function fixture(media) {
  const responses = [new Response('<div data-video-json="/rai1.json">'),
    Response.json({ video: { content_url: 'https://mediapolis.rai.it/relinker?cont=1' } }), ...media];
  return async () => responses.shift();
}

test('validates published HLS after redirect', async () => {
  const fetcher = fixture([new Response(null, { status: 302, headers: { location: 'https://raiuno.akamaized.net/live.m3u8' } }),
    new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\nvideo.m3u8')]);
  assert.deepEqual(await resolveRaiPlay(page, { fetcher }), { channel: 'rai1', playlistHost: 'raiuno.akamaized.net', resolutions: [720], separateAudio: false });
});

test('does not retry denied media', async () => {
  await assert.rejects(resolveRaiPlay(page, { fetcher: fixture([new Response('', { status: 403 })]) }), /403/);
});

test('rejects unexpected redirect origin', async () => {
  await assert.rejects(resolveRaiPlay(page, { fetcher: fixture([new Response(null, { status: 302, headers: { location: 'https://example.com/live' } })]) }), /origin/);
});

test('rejects encrypted playlist', async () => {
  await assert.rejects(resolveRaiPlay(page, { fetcher: fixture([new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128')]) }), /Encrypted/);
});

test('validates published XML and audio metadata', async () => {
  const fetcher = fixture([new Response('<Mediapolis><url type="content">https://raiuno.akamaized.net/live.m3u8</url></Mediapolis>'),
    new Response('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio"\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\nvideo.m3u8')]);
  assert.equal((await resolveRaiPlay(page, { fetcher })).separateAudio, true);
});

function relinkerFixture(suffix, response, calls) {
  const responses = [new Response('<div data-video-json="/rai1.json">'),
    Response.json({ video: { content_url: `https://mediapolis.rai.it/relinker/relinkerServlet.htm?cont=1${suffix}` } }),
    response];
  return async url => {
    calls.push(String(url));
    return responses.shift();
  };
}

test('requests XML format before first media request and stops on empty XML', async () => {
  const calls = [];
  const fetcher = relinkerFixture('', new Response('<Mediapolis>\r\n</Mediapolis>'), calls);
  await assert.rejects(resolveRaiPlay(page, { fetcher }), /no published HLS/);
  assert.equal(new URL(calls[2]).searchParams.get('output'), '64');
  assert.equal(calls.length, 3);
});

test('preserves explicit output and never retries access denial', async () => {
  const calls = [];
  const fetcher = relinkerFixture('&output=7', new Response('', { status: 403 }), calls);
  await assert.rejects(resolveRaiPlay(page, { fetcher }), /403/);
  assert.equal(new URL(calls[2]).searchParams.get('output'), '7');
  assert.equal(calls.length, 3);
});

test('stops on geographical restriction response', async () => {
  const calls = [];
  const fetcher = relinkerFixture('', new Response('', { headers: { 'Content-Type': 'video/mp4' } }), calls);
  await assert.rejects(resolveRaiPlay(page, { fetcher }), /geographical restriction/);
  assert.equal(calls.length, 3);
});

test('extracts CDATA content without changing literal ampersands', async () => {
  const calls = [];
  const fetcher = fixture([
    new Response('<Mediapolis><url type="content"><![CDATA[https://raiuno.akamaized.net/live.m3u8?a=1&b=2]]></url><url type="bumper"></url><license_url></license_url></Mediapolis>'),
    new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\nvideo.m3u8')
  ]);
  await resolveRaiPlay(page, { fetcher: async url => {
    calls.push(String(url));
    return fetcher();
  } });
  assert.equal(calls[3], 'https://raiuno.akamaized.net/live.m3u8?a=1&b=2');
});

test('stops before playlist retrieval when license metadata is present', async () => {
  const fetcher = fixture([new Response('<Mediapolis><url type="content"><![CDATA[https://raiuno.akamaized.net/live.m3u8]]></url><license_url><![CDATA[https://example.com/license]]></license_url></Mediapolis>')]);
  await assert.rejects(resolveRaiPlay(page, { fetcher }), /License metadata present/);
});

test('protection diagnostic examines audio and video without requesting keys or segments', async () => {
  const calls = [];
  const fetcher = fixture([
    new Response('<Mediapolis><url type="content">https://raiuno.akamaized.net/master.m3u8</url><license_url>https://example.com/license</license_url></Mediapolis>'),
    new Response('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI="audio.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\nvideo.m3u8'),
    new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:5,\naudio.ts'),
    new Response('#EXTM3U\n#EXTINF:5,\nvideo.ts')
  ]);
  const result = await resolveRaiPlay(page, { inspectProtection: true, fetcher: async url => {
    calls.push(String(url));
    return fetcher();
  } });
  assert.equal(result.licensePresent, true);
  assert.equal(result.protection, 'encryption declared');
  assert.equal(result.mediaCount, 2);
  assert.equal(calls.length, 6);
});

test('diagnostic reports no observed encryption for a clear media playlist', async () => {
  const result = await resolveRaiPlay(page, { inspectProtection: true, fetcher: fixture([
    new Response('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:5,\nsegment.ts')
  ]) });
  assert.equal(result.protection, 'no encryption declaration observed');
});

test('reports rejected hostname without exposing query or fetching it', async () => {
  const fetcher = fixture([
    new Response('<Mediapolis><url type="content">https://unexpected.example/live.m3u8?secret=hidden</url></Mediapolis>')
  ]);
  await assert.rejects(resolveRaiPlay(page, { fetcher, inspectProtection: true }), error =>
    error.message === 'Unexpected media origin (unexpected.example)');
});

test('classifies identity AES-128 separately from nonidentity encryption', async () => {
  const result = await resolveRaiPlay(page, { inspectProtection: true, fetcher: fixture([
    new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.example.drm",URI="license"\n#EXTINF:5,\nsegment.ts')
  ]) });
  assert.deepEqual(result.keyFormats, ['identity', 'non-identity or malformed']);
  assert.deepEqual(result.classifications, ['standard HLS AES-128', 'other or potentially DRM-specific encryption']);
});


test('diagnostic accepts the eleven exact observed CDN hosts', async () => {
  for (const name of ['raidue', 'raivisualradio', 'raitre', 'raiquattro', 'raicinque', 'raimovie', 'raipremium', 'raigulp', 'raiyoyo', 'raisport', 'raiscuola']) {
    const url = `https://${name}1-push.cdn.netrw.it/live.m3u8`;
    const result = await resolveRaiPlay(page, { inspectProtection: true, fetcher: fixture([
      new Response(`<Mediapolis><url type="content">${url}</url></Mediapolis>`),
      new Response('#EXTM3U\n#EXTINF:5,\nsegment.ts')
    ]) });
    assert.equal(result.mediaCount, 1);
  }
});

test('rejects other CDN hosts and keeps new hosts diagnostic-only', async () => {
  for (const [host, inspectProtection] of [['unknown.cdn.netrw.it', true], ['raitre1-push.cdn.netrw.it.example.org', true], ['raitre1-push.cdn.netrw.it', false], ['raidue1-push.cdn.netrw.it', false], ['raivisualradio1-push.cdn.netrw.it', false]]) {
    await assert.rejects(resolveRaiPlay(page, { inspectProtection, fetcher: fixture([
      new Response(`<Mediapolis><url type="content">https://${host}/live.m3u8</url></Mediapolis>`)
    ]) }), /Unexpected media origin/);
  }
});
