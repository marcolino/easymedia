'use strict';
const { mediaTool } = require('./media-tools');


const { execFile } = require('node:child_process');

function streamURLs(channel) {
  return [...new Set([channel.directUrl, ...(channel.alternativeUrls || [])].filter(Boolean))];
}

// Use exactly the same input policy as the recorder, including its narrowly
// scoped LA7 compatibility option. A custom URL never inherits that exception.
const inputArgs = (channel, url) => require('./recording').recordingInputArgs(channel, url);

function probeStream(url, run = execFile, channel) {
  return new Promise(resolve => {
    run(mediaTool('ffprobe'), ['-v', 'error', ...inputArgs(channel, url), '-show_entries',
      'stream=codec_type', '-of', 'json', '-i', url],
    { timeout: 20000, windowsHide: true, maxBuffer: 65536 }, (error, stdout, stderr) => {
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

  async function check(url, channel) {
    const key = JSON.stringify([url, inputArgs(channel, url)]);
    const previous = cache.get(key);
    if (previous && previous.until > now()) return previous.result;
    if (pending.has(key)) return pending.get(key);
    const job = Promise.resolve().then(() => probe(url, undefined, channel)).catch(() => ({ status: 'failed' })).then(result => {
      cache.set(key, { result, until: now() + (ttl[result.status] || 120000) });
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      return result;
    }).finally(() => pending.delete(key));
    pending.set(key, job);
    return job;
  }

  return async channel => {
    const results = [];
    for (const url of streamURLs(channel)) {
      const result = await check(url, channel);
      if (result.status === 'available') return result;
      results.push(result);
    }
    return results.find(r => r.status === 'unauthorized') || results[0] || { status: 'failed' };
  };
}

// Only future, still-pending recordings benefit from a preliminary probe.
// Once recording is due, its actual state is authoritative, not a second
// connection to the broadcaster. Re-read state after asynchronous probing.
async function recordingScheduleFeedback(readState, entry, check, now = Date.now) {
  const pending = state => state.entries.find(e => e.channelId === entry.channelId &&
    e.start === entry.start && e.status === 'pending' && (e.recordStart ?? e.start) > now());
  let state = readState();
  const scheduled = pending(state);
  if (!scheduled) return { ...state, streamWarning: null };
  const result = await check();
  state = readState();
  return { ...state, streamWarning: pending(state)?.id === scheduled.id && result.status !== 'available' ? result.status : null };
}

module.exports = { streamURLs, probeStream, createProbeCache, recordingScheduleFeedback };
