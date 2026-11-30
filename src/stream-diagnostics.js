'use strict';
const { mediaTool } = require('./media-tools');


const { execFile } = require('node:child_process');

function streamURLs(channel) {
  return [...new Set([channel.directUrl, ...(channel.alternativeUrls || [])].filter(Boolean))];
}

function probeStream(url, run = execFile) {
  return new Promise(resolve => {
    run(mediaTool('ffprobe'), ['-v', 'error', '-rw_timeout', '10000000', '-show_entries',
      'stream=codec_type', '-of', 'json', '-i', url],
    { timeout: 15000, windowsHide: true, maxBuffer: 65536 }, (error, stdout, stderr) => {
      if (error) {
        const status = String(stderr).match(/\b(?:HTTP error|returned)\s+(\d{3})\b/i)?.[1];
        resolve({ status: status === '403' || status === '401' ? 'unauthorized' : status ? 'http' : error.code === 'ENOENT' ? 'missing' : error.killed ? 'timeout' : 'failed', http: status });
        return;
      }
      try {
        resolve({ status: JSON.parse(stdout).streams?.some(s => s.codec_type === 'video') ? 'available' : 'failed' });
      } catch {
        resolve({ status: 'failed' });
      }
    });
  });
}

function createProbeCache(probe = probeStream, now = Date.now) {
  const cache = new Map();
  const pending = new Map();
  const ttl = { available: 1800000, unauthorized: 300000, timeout: 60000 };

  async function check(url) {
    const previous = cache.get(url);
    if (previous && previous.until > now()) return previous.result;
    if (pending.has(url)) return pending.get(url);
    const job = Promise.resolve().then(() => probe(url)).catch(() => ({ status: 'failed' })).then(result => {
      cache.set(url, { result, until: now() + (ttl[result.status] || 120000) });
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      return result;
    }).finally(() => pending.delete(url));
    pending.set(url, job);
    return job;
  }

  return async channel => {
    const results = [];
    for (const url of streamURLs(channel)) {
      const result = await check(url);
      if (result.status === 'available') return result;
      results.push(result);
    }
    return results.find(r => r.status === 'unauthorized') || results[0] || { status: 'failed' };
  };
}

module.exports = { streamURLs, probeStream, createProbeCache };
