'use strict';

function officialPage(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'www.raiplay.it' ||
      url.username || url.password || url.port || !/^\/dirette\/\w+\/?$/.test(url.pathname)) {
    throw new Error('Expected an official RaiPlay live channel page');
  }
  return url;
}

async function get(url, fetcher) {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`RaiPlay metadata request failed: HTTP ${response.status}`);
  return response;
}

async function publishedContent(page, fetcher) {
  const url = officialPage(page);
  const html = await (await get(url, fetcher)).text();
  const match = html.match(/\bdata-video-json\s*=\s*(["'])(.*?)\1/i);
  if (!match) throw new Error('RaiPlay video metadata not found');
  const metadata = new URL(match[2].replace(/&amp;/g, '&'), url);
  if (metadata.origin !== url.origin || metadata.username || metadata.password) {
    throw new Error('Unexpected RaiPlay metadata origin');
  }
  const data = await (await get(metadata, fetcher)).json();
  const content = new URL(data?.video?.content_url);
  if (content.protocol !== 'https:' || content.username || content.password || content.port ||
      !(content.hostname === 'rai.it' || content.hostname.endsWith('.rai.it'))) {
    throw new Error('Unexpected RaiPlay content origin');
  }
  return { channel: url.pathname.split('/')[2], content };
}

async function discoverRaiPlay(page, { fetcher = globalThis.fetch } = {}) {
  const { channel, content } = await publishedContent(page, fetcher);
  return { channel, metadataFound: true, contentHost: content.hostname };
}

const diagnosticHosts = new Set([
  'raitre1-push.cdn.netrw.it',
  'raidue1-push.cdn.netrw.it',
  'raivisualradio1-push.cdn.netrw.it',
  'raiquattro1-push.cdn.netrw.it',
  'raicinque1-push.cdn.netrw.it',
  'raimovie1-push.cdn.netrw.it',
  'raipremium1-push.cdn.netrw.it',
  'raigulp1-push.cdn.netrw.it',
  'raiyoyo1-push.cdn.netrw.it',
  'raisport1-push.cdn.netrw.it',
  'raiscuola1-push.cdn.netrw.it',
]);

function mediaURL(value, base, diagnostic = false) {
  const url = new URL(value, base);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(['rai.it', 'akamaized.net', 'akamaihd.net'].some(domain =>
        url.hostname === domain || url.hostname.endsWith(`.${domain}`)) ||
        (diagnostic && diagnosticHosts.has(url.hostname)))) {
    throw new Error(`Unexpected media origin (${url.hostname})`);
  }
  return url;
}

async function mediaResponse(url, fetcher, diagnostic = false) {
  for (let i = 0; i < 6; i++) {
    const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Missing redirect location');
      url = mediaURL(location, url, diagnostic);
      continue;
    }
    if (!response.ok) throw new Error(`RaiPlay media request failed: HTTP ${response.status}`);
    if (/video\/mp4/i.test(response.headers.get('content-type') || '')) {
      throw new Error('Unexpected MP4 response; possible geographical restriction');
    }
    return { url, text: await response.text() };
  }
  throw new Error('Too many media redirects');
}

async function resolveRaiPlay(page, { fetcher = globalThis.fetch, inspectProtection = false } = {}) {
  let licensePresent = false;
  const { channel, content } = await publishedContent(page, fetcher);
  // Request the XML representation used by the Streamlink RaiPlay plugin.
  // Select the format before the first request; never retry an access denial.
  const request = new URL(content);
  if (request.hostname === 'mediapolis.rai.it' &&
      request.pathname === '/relinker/relinkerServlet.htm' &&
      !request.searchParams.has('output')) {
    request.searchParams.set('output', '64');
  }
  let result = await mediaResponse(request, fetcher, inspectProtection);
  if (!result.text.trimStart().startsWith('#EXTM3U')) {
    if (!/<Mediapolis(?:\s|>)/i.test(result.text)) throw new Error('Expected Mediapolis XML or HLS');
    const match = result.text.match(/<url\s+type=["']content["']\s*>([\s\S]*?)<\/url>/i);
    if (!match || !match[1].trim()) throw new Error('Mediapolis returned no published HLS URL');
    const raw = match[1].trim();
    const cdata = raw.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
    const value = cdata ? cdata[1].trim() : raw.replace(/&(?:amp|lt|gt|quot|apos);/g, entity => ({
      '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'"
    })[entity]);
    if (!value || /[<>]/.test(value)) throw new Error('Invalid published HLS URL');
    const license = result.text.match(/<license_url\s*>([\s\S]*?)<\/license_url>/i);
    if (license && license[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '').trim()) {
      licensePresent = true;
      if (!inspectProtection) throw new Error('License metadata present; protection status requires clarification');
    }
    result = await mediaResponse(mediaURL(value, result.url, inspectProtection), fetcher, inspectProtection);
  }
  if (!result.text.trimStart().startsWith('#EXTM3U')) throw new Error('Expected HLS playlist');
  if (inspectProtection) return inspectPlaylists(result, fetcher, channel, licensePresent);
  if (/#EXT-X-(?:SESSION-)?KEY:/i.test(result.text)) throw new Error('Encrypted playlist not supported in this experiment');
  const resolutions = [...new Set([...result.text.matchAll(/RESOLUTION=\d+x(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
  return { channel, playlistHost: result.url.hostname, resolutions,
    separateAudio: /#EXT-X-MEDIA:.*TYPE=AUDIO/i.test(result.text) };
}

// Diagnostic only: retrieve playlist documents, never keys or media segments.
async function inspectPlaylists(root, fetcher, channel, licensePresent) {
  const queue = [root];
  const seen = new Set([String(root.url)]);
  const methods = new Set();
  const keyFormats = new Set();
  const classifications = new Set();
  let count = 0;
  let mediaCount = 0;

  while (queue.length) {
    const item = queue.shift();
    const lines = item.text.trim().split(/\r?\n/).map(line => line.trim());
    if (lines[0] !== '#EXTM3U') throw new Error('Expected HLS playlist');
    count++;
    let variant = false;
    let children = 0;

    for (const line of lines) {
      if (/^#EXT-X-(?:SESSION-)?KEY:/i.test(line)) {
        const method = line.match(/(?:[:,])\s*METHOD=([A-Z0-9-]+)/i)?.[1]?.toUpperCase();
        if (method !== 'NONE' || /KEYFORMAT=/i.test(line)) {
          methods.add(['AES-128', 'SAMPLE-AES', 'SAMPLE-AES-CTR'].includes(method) ? method : 'OTHER');
          const format = line.match(/(?:[:,])\s*KEYFORMAT="([^"]+)"/i)?.[1];
          const identity = format === 'identity' || !/KEYFORMAT\s*=/i.test(line);
          keyFormats.add(identity ? 'identity' : 'non-identity or malformed');
          classifications.add(identity && method === 'AES-128' ? 'standard HLS AES-128' :
            'other or potentially DRM-specific encryption');
        }
      }
      let child;
      if (variant && line && !line.startsWith('#')) {
        child = line;
        variant = false;
      }
      if (line.startsWith('#EXT-X-STREAM-INF:')) variant = true;
      if (/^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF):/.test(line)) {
        child = line.match(/(?:[:,])\s*URI="([^"]+)"/)?.[1];
      }
      if (!child) continue;
      children++;
      const url = mediaURL(child, item.url, true);
      if (seen.has(String(url))) continue;
      if (seen.size >= 32) throw new Error('Playlist inspection limit reached');
      seen.add(String(url));
      queue.push(await mediaResponse(url, fetcher, true));
    }
    if (variant) throw new Error('Incomplete variant declaration');
    if (!children && lines.some(line => line.startsWith('#EXTINF:'))) mediaCount++;
  }
  return { channel, licensePresent, playlistCount: count, mediaCount,
    methods: [...methods], keyFormats: [...keyFormats], classifications: [...classifications], protection: methods.size ? 'encryption declared' :
      mediaCount ? 'no encryption declaration observed' : 'inconclusive' };
}

module.exports = { discoverRaiPlay, resolveRaiPlay };
