'use strict';
const { mediaTool } = require('./media-tools');


const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const PRE_MARGIN = 2 * 60_000;
const POST_MARGIN = 5 * 60_000;

function recordingStart(entry) {
  return entry.recordStart ?? entry.start;
}

function recordingStop(entry) {
  return entry.recordStop ?? entry.stop;
}

function localStamp(value) {
  const date = new Date(value);
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
}

function createRecorder(profile, defaultFolder, resolveChannel, options = {}) {
  const now = options.now || Date.now;
  const launch = options.spawn || spawn;
  const available = options.available || (() => spawnSync(mediaTool('ffmpeg'), ['-version'], { timeout: 5000, windowsHide: true }).status === 0);
  const file = path.join(profile, 'recordings.json');
  let state = { folder: defaultFolder, entries: [], rules: [] };
  if (fs.existsSync(file)) {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  state.rules ??= [];
  const active = new Map();
  const probe = options.probe || (filename => {
    const result = spawnSync(mediaTool('ffprobe'), [
      '-v', 'error', '-show_entries', 'format=duration:stream=codec_type',
      '-of', 'json', filename
    ], { timeout: 15000, windowsHide: true, encoding: 'utf8' });
    if (result.status !== 0) return 0;
    try {
      const data = JSON.parse(result.stdout);
      return data.streams?.some(stream => stream.codec_type === 'video')
        ? Number(data.format?.duration) || 0 : 0;
    } catch {
      return 0;
    }
  });

  function classify(entry) {
    const duration = entry.file ? probe(entry.file) : 0;
    const expected = (recordingStop(entry) - (entry.startedAt ?? recordingStart(entry))) / 1000;
    if (duration <= 0) return 'failed';
    return duration >= Math.max(1, expected - 5) ? 'completed' : 'partial';
  }

  function save() {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }

  function recoverLegacyPaths() {
    if (path.basename(defaultFolder) !== 'EasyMedia') return;
    const legacyFolder = path.join(path.dirname(defaultFolder), 'EasyTV');
    let changed = false;

    for (const entry of state.entries) {
      if (!entry.file || fs.existsSync(entry.file)) continue;
      const candidates = [entry.file];
      if (path.dirname(entry.file) === legacyFolder) {
        candidates.push(path.join(defaultFolder, path.basename(entry.file)));
      }
      if (path.extname(entry.file).toLowerCase() === '.ts') {
        candidates.push(...candidates.map(filename => filename + '.mp4'));
      }
      const candidate = candidates.find(filename => {
        try {
          const stat = fs.statSync(filename);
          return stat.isFile() && stat.size > 0;
        } catch {
          return false;
        }
      });
      if (!candidate) continue;
      entry.file = candidate;
      changed = true;
    }

    if (state.folder === legacyFolder && !fs.existsSync(legacyFolder)) {
      try {
        if (fs.statSync(defaultFolder).isDirectory()) {
          state.folder = defaultFolder;
          changed = true;
        }
      } catch {}
    }

    if (changed) save();
  }

  function isPlayable(entry) {
    if (!['completed', 'partial', 'stopped'].includes(entry.status) || !entry.file) {
      return false;
    }
    try {
      const info = fs.statSync(entry.file);
      return info.isFile() && info.size > 0;
    } catch {
      return false;
    }
  }

  function list() {
    return {
      folder: state.folder,
      entries: state.entries.filter(e => e.status !== 'deleted').map(e => ({
        ...e,
        playable: isPlayable(e)
      })),
      rules: state.rules.map(r => ({ ...r }))
    };
  }

  function setFolder(folder) {
    if (!path.isAbsolute(folder)) throw Error('Invalid folder');
    fs.mkdirSync(folder, { recursive: true });
    state.folder = folder;
    save();
    return list();
  }

  function add(entry) {
    if (!Number.isFinite(entry.start) || !Number.isFinite(entry.stop) || entry.stop <= Math.max(now(), entry.start)) {
      throw Error('Invalid programme');
    }
    if (!available()) throw Error('FFmpeg unavailable');
    const existing = state.entries.find(e => e.channelId === entry.channelId && e.start === entry.start && ['pending', 'recording'].includes(e.status));
    if (existing) return list();
    state.entries.push({ ...entry, recordStart: Math.max(now(), entry.start - PRE_MARGIN), recordStop: entry.stop + POST_MARGIN, id: randomUUID(), status: 'pending' });
    save();
    tick();
    return list();
  }

  function dateKey(ms) {
    return localStamp(ms).slice(0, 10);
  }

  function titleKey(title) {
    return String(title).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function addRule(entry, from, until) {
    const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    if (!validDate(from) || (until !== null && (!validDate(until) || until < from))) {
      throw Error('Invalid date range');
    }
    if (!available()) throw Error('FFmpeg unavailable');
    if (!state.rules.some(r => r.channelId === entry.channelId && titleKey(r.title) === titleKey(entry.title) && r.from === from && r.until === until)) {
      state.rules.push({ id: randomUUID(), channelId: entry.channelId, name: entry.name, title: entry.title, from, until });
      save();
    }
    return list();
  }

  function syncRules(rows) {
    let changed = false;
    for (const rule of state.rules) {
      const channel = resolveChannel(rule.channelId);
      if (!channel?.directUrl || channel.service) continue;
      const row = rows.find(r => r.id === rule.channelId);
      for (const p of row?.programmes || []) {
        const date = dateKey(p.start);
        const title = p.title?.[0]?.text;
        if (!title || titleKey(title) !== titleKey(rule.title) || date < rule.from ||
            (rule.until && date > rule.until) || p.start <= now() || p.stop <= p.start) continue;
        if (state.entries.some(e => e.channelId === rule.channelId && e.start === p.start)) continue;
        state.entries.push({ channelId: rule.channelId, name: row.name, title, start: p.start, stop: p.stop,
          recordStart: Math.max(now(), p.start - PRE_MARGIN), recordStop: p.stop + POST_MARGIN,
          id: randomUUID(), ruleId: rule.id, status: 'pending' });
        changed = true;
      }
    }
    if (changed) save();
    return list();
  }

  function removeRule(id) {
    state.rules = state.rules.filter(r => r.id !== id);
    for (const entry of state.entries) {
      if (entry.ruleId === id && entry.status === 'pending') entry.status = 'cancelled';
    }
    save();
    return list();
  }

  function finish(entry, status) {
    active.delete(entry.id);
    entry.status = status;
    save();
  }

  function start(entry, urlIndex = 0) {
    const channel = resolveChannel(entry.channelId);
    if (!channel?.directUrl || channel.service || !/^https?:\/\//i.test(channel.directUrl)) {
      finish(entry, 'failed');
      return;
    }
    const urls = require('./stream-diagnostics').streamURLs(channel);
    try {
      fs.mkdirSync(state.folder, { recursive: true });
      const name = `${entry.name} - ${entry.title}`.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100);
      const base = `${localStamp(entry.start)}_${name}`;
      entry.file = path.join(state.folder, `${base}.mp4`);
      let suffix = 2;
      while (fs.existsSync(entry.file) || state.entries.some(e => e !== entry && e.file === entry.file)) {
        entry.file = path.join(state.folder, `${base}_${suffix++}.mp4`);
      }
      entry.startedAt = now();
      entry.status = 'recording';
      save();
      const child = launch(mediaTool('ffmpeg'), [
        '-hide_banner', '-loglevel', 'error', '-n',
        '-rw_timeout', '15000000', '-i', urls[urlIndex],
        '-t', String(Math.max(1, Math.ceil((recordingStop(entry) - now()) / 1000))),
        '-map', '0:v:0?', '-map', '0:a:0?',
        '-c', 'copy', '-bsf:a', 'aac_adtstoasc',
        '-movflags', '+frag_keyframe+empty_moov+default_base_moof',
        '-f', 'mp4', entry.file
      ], {
        stdio: ['pipe', 'ignore', 'pipe'],
        windowsHide: true
      });
      active.set(entry.id, child);
      delete entry.error;
      let diagnostic = '';
      child.stderr?.on('data', chunk => {
        diagnostic = (diagnostic + chunk.toString()).slice(-4000);
      });
      child.stdin?.on('error', () => {});
      child.once('error', error => {
        entry.error = error.message;
        finish(entry, 'failed');
      });
      child.once('close', () => {
        if (!active.has(entry.id)) return;
        const result = classify(entry);
        if (result === 'failed' && !entry.stopRequested && !fs.existsSync(entry.file) &&
            /Error opening input/i.test(diagnostic) &&
            urlIndex + 1 < urls.length && now() < recordingStop(entry)) {
          active.delete(entry.id);
          start(entry, urlIndex + 1);
          return;
        }
        const status = entry.stopRequested && result !== 'failed' ? 'stopped' : result;
        entry.finishedAt = now();
        if (status === 'failed' || status === 'partial') {
          entry.error = diagnostic.trim().replace(/https?:\/\/[^\s]+/g, '[URL]') || 'No complete video detected';
        }
        finish(entry, status);
      });
    }
    catch (error) {
      entry.error = error.message;
      finish(entry, 'failed');
    }
  }

  function tick() {
    for (const entry of state.entries) {
      if (entry.status === 'pending' && recordingStop(entry) <= now()) finish(entry, 'missed');
      else if (entry.status === 'pending' && recordingStart(entry) <= now()) start(entry);
      else if (entry.status === 'recording' && recordingStop(entry) <= now()) {
        const child = active.get(entry.id);
        if (child && !child.stdin.writableEnded) child.stdin.end('q\n');
      }
    }
  }

  function cancel(id) {
    const entry = state.entries.find(e => e.id === id);
    if (entry?.status === 'pending') finish(entry, 'cancelled');
    return list();
  }

  function deleteRecording(id) {
    const entry = state.entries.find(e => e.id === id);
    if (!entry || ['pending', 'recording'].includes(entry.status) || active.has(id)) {
      throw Error('Recording unavailable');
    }

    if (entry.file) {
      fs.rmSync(entry.file, { force: true });
      if (path.extname(entry.file).toLowerCase() === '.ts') {
        fs.rmSync(entry.file + '.mp4', { force: true });
      }
    }

    // Keep a tombstone so recurring rules cannot recreate a deleted broadcast.
    entry.status = 'deleted';
    delete entry.file;
    save();
    return list();
  }

  function stopRecording(id) {
    const entry = state.entries.find(e => e.id === id);
    if (entry?.status === 'recording') {
      entry.stopRequested = true;
      save();
      const child = active.get(id);
      if (child && !child.stdin.writableEnded) child.stdin.end('q\n');
    }
    return list();
  }

  async function stopAndWait(id) {
    const child = active.get(id);
    if (!child) return list();
    await new Promise((resolve, reject) => {
      const graceful = setTimeout(() => child.kill('SIGINT'), 5000);
      const forced = setTimeout(() => child.kill('SIGKILL'), 12000);
      const deadline = setTimeout(() => {
        cleanup();
        reject(Error('Recording did not stop'));
      }, 15000);
      function cleanup() {
        clearTimeout(graceful);
        clearTimeout(forced);
        clearTimeout(deadline);
        child.removeListener('close', done);
      }
      function done() {
        cleanup();
        resolve();
      }
      child.once('close', done);
      stopRecording(id);
    });
    return list();
  }

  async function discardRecording(id) {
    const entry = state.entries.find(e => e.id === id);
    if (!entry || entry.status === 'deleted') return list();
    if (entry.status === 'pending') cancel(id);
    const child = active.get(id);
    if (child) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => child.kill(), 5000);
        const deadline = setTimeout(() => {
          child.removeListener('close', done);
          reject(Error('Recording did not stop'));
        }, 15000);
        function done() {
          clearTimeout(timer);
          clearTimeout(deadline);
          resolve();
        }
        child.once('close', done);
        stopRecording(id);
      });
    }
    return deleteRecording(id);
  }

  async function stop() {
    const jobs = [...active].map(([id, child]) => new Promise(resolve => {
      let timer;
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      child.once('close', done);
      timer = setTimeout(() => {
        child.kill();
        done();
      }, 5000);
      stopRecording(id);
    }));
    await Promise.all(jobs);
  }

  recoverLegacyPaths();

  for (const entry of state.entries) {
    if (entry.status === 'recording' || (entry.status === 'failed' && entry.file && fs.existsSync(entry.file))) {
      const result = classify(entry);
      entry.status = entry.stopRequested && result !== 'failed' ? 'stopped' : result;
      save();
    }
  }
  return { list, setFolder, add, addRule, syncRules, removeRule, tick, cancel, deleteRecording, discardRecording, stopRecording, stopAndWait, stop };
}

module.exports = { createRecorder };
