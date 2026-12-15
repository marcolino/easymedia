'use strict';
const { mediaTool } = require('./media-tools');


const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync, execFile } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');


const factoryLa7 = require('./config/tvs.json').find(channel => channel.id === 'la7').directUrl;

function recordingInputArgs(channel, url) {
  const args = ['-rw_timeout', '15000000'];
  if (channel?.id === 'la7' && channel.directUrl === factoryLa7 && url === factoryLa7) {
    args.push('-protocol_whitelist', 'https,tls,tcp', '-extension_picky', '0');
  }
  return args;
}

const minimumMediaDuration = 1;

function completionTolerance(expected) {
  return Math.min(60, Math.max(15, expected * 0.01));
}

function sanitizeDiagnostic(value) {
  return String(value || '').replace(/https?:\/\/[^\s]+/gi, '[URL]').slice(-4000);
}

function rejectedExtensions(value) {
  const results = [];
  for (const line of value.split('\n')) {
    if (!/not in allowed_(?:segment_)?extensions/i.test(line)) continue;
    const match = line.match(/https?:\/\/[^\s'"<>]+/i);
    if (!match) continue;
    try {
      const url = new URL(match[0]);
      const extension = path.extname(url.pathname).toLowerCase();
      const item = { hostname: url.hostname, extension: /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : '(none or nonstandard)' };
      if (!results.some(old => old.hostname === item.hostname && old.extension === item.extension)) results.push(item);
    } catch { /* Do not retain malformed URLs. */ }
  }
  return results;
}

function recordingStart(entry) {
  return entry.recordStart ?? entry.start;
}

function recordingStop(entry) {
  return entry.manualStop ? Infinity : (entry.recordStop ?? entry.stop);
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
  state.aacStreams ??= {};
  state.autoStopImmediate ??= true;
  state.margins = { pre: 5, post: 10 };
  let shuttingDown = false;
  const retries = new Map();
  const recoveryEnabled = options.recovery ?? !options.spawn;
  const retryDelays = options.retryDelays || [3000, 10000, 20000, 30000];
  const active = new Map();
  const stopping = new Map();
  const validating = new Map();
  const exitDelays = options.exitDelays || [5000, 12000, 15000];

  function requestExit(id, child) {
    if (stopping.has(id)) return;
    const signal = name => {
      if (active.get(id) !== child) return;
      try { child.kill?.(name); } catch { /* Await confirmed closure. */ }
    };
    const graceful = setTimeout(() => signal('SIGINT'), exitDelays[0]);
    const forced = setTimeout(() => signal('SIGKILL'), exitDelays[1]);
    stopping.set(id, [graceful, forced]);
    try {
      if (child.stdin && !child.stdin.writableEnded) child.stdin.end('q\n');
    } catch { /* Signal escalation remains armed. */ }
  }

  function clearExit(id) {
    for (const timer of stopping.get(id) || []) clearTimeout(timer);
    stopping.delete(id);
  }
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

  function validateMedia(filename, duration, diagnostics = []) {
    if (options.validate) return options.validate(filename, duration);
    if (options.probe) return true; // Synthetic test fixtures supply their own probe.
    const sample = Math.min(3, duration);
    const offsets = [...new Set([0, Math.max(0, (duration - sample) / 2), Math.max(0, duration - sample)])];
    return (async () => {
      for (const offset of offsets) {
        const valid = await new Promise(resolve => {
          execFile(mediaTool('ffmpeg'), ['-nostdin', '-hide_banner', '-v', 'error', '-xerror',
            '-ss', String(offset), '-i', filename, '-map', '0:v:0', '-map', '0:a:0?',
            '-t', String(sample), '-f', 'null', '-'],
          { timeout: 15000, windowsHide: true }, (error, stdout, stderr) => {
            if (error || stderr.trim()) diagnostics.push({ offset, exitCode: error?.code ?? null, stderr: sanitizeDiagnostic(stderr), reason: error?.killed ? 'timeout or killed' : undefined });
            resolve(!error && !stderr.trim());
          });
        });
        if (!valid) return false;
      }
      return true;
    })();
  }

  function classify(entry, duration = entry.file ? probe(entry.file) : 0) {
    const expected = (recordingStop(entry) - recordingStart(entry)) / 1000;
    if (duration <= 0) return 'failed';
    return duration >= Math.max(1, expected - completionTolerance(expected)) && (entry.startedAt ?? recordingStart(entry)) <= entry.start + 5000 && now() >= recordingStop(entry) - completionTolerance(expected) * 1000 ? 'completed' : 'partial';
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
    if (entry.mediaUsable === false || entry.videoRecoverable === true || entry.integrityFallback != null || (Number.isFinite(entry.mediaDuration) && entry.mediaDuration < minimumMediaDuration) || !['completed', 'partial', 'stopped', 'interrupted'].includes(entry.status) || !entry.file) {
      return false;
    }
    try {
      const info = fs.statSync(entry.file);
      return info.isFile() && info.size > 0 && (entry.status !== 'interrupted' || (entry.integrityChecked === true || entry.integrityWarning === true));
    } catch {
      return false;
    }
  }

  function list() {
    return {
      folder: state.folder,
      margins: { ...state.margins },
      autoStopImmediate: state.autoStopImmediate,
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
    state.entries.push({ ...entry, recordStart: entry.immediate ? now() : Math.max(now(), entry.start - state.margins.pre * 60000), recordStop: entry.stop + state.margins.post * 60000, id: randomUUID(), status: 'pending' });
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
            (rule.until && date > rule.until) || p.stop <= now() || p.stop <= p.start) continue;
        if (state.entries.some(e => e.channelId === rule.channelId && e.start === p.start)) continue;
        state.entries.push({ channelId: rule.channelId, name: row.name, title, start: p.start, stop: p.stop, epgProvider: p.epgProvider,
          recordStart: Math.max(now(), p.start - state.margins.pre * 60000), recordStop: p.stop + state.margins.post * 60000,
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
    clearExit(entry.id);
    active.delete(entry.id);
    entry.status = status;
    save();
  }

  function start(entry, urlIndex = 0) {
    const channel = resolveChannel(entry.channelId);
    const fixture = options.resolveRaiFixture;
    if (!fixture && (!channel?.directUrl || channel.service || !/^https?:\/\//i.test(channel.directUrl))) {
      finish(entry, 'failed');
      return;
    }
    let urls;
    try {
      // Test-only injection; production never supplies this option.
      const local = fixture ? require('./stream-resolvers/rai-ffmpeg')
        .prepareRaiRecordingFixture(fixture(entry.channelId), options) : null;
      urls = local ? [local.input] : require('./stream-diagnostics').streamURLs(channel);
      fs.mkdirSync(state.folder, { recursive: true });
      const name = `${entry.name} - ${entry.title}`.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100);
      const base = `${localStamp(entry.start)}_${name}`;
      entry.file = path.join(state.folder, `${base}.mp4`);
      let suffix = 2;
      while (fs.existsSync(entry.file) || state.entries.some(e => e !== entry && e.file === entry.file)) {
        entry.file = path.join(state.folder, `${base}_${suffix++}.mp4`);
      }
      entry.startedAt ??= now();
      const segmentFile = entry.file;
      const streamKey = createHash('sha256').update(urls[urlIndex]).digest('hex');
      const aacFilter = state.aacStreams[streamKey] === true || entry.attempts?.some(attempt => attempt.sourceIndex === urlIndex && /Malformed AAC bitstream detected/i.test(attempt.stderr || '')) || false;
      const attempt = { launchedAt: now(), sourceIndex: urlIndex, file: segmentFile, container: 'fragmented-mp4', aacFilter, streamKey };
      (entry.attempts ??= []).push(attempt);
      if (!options.spawn) {
        const version = spawnSync(local?.executable || mediaTool('ffmpeg'), ['-version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
        attempt.version = version.stdout?.split('\n')[0];
      }
      entry.status = 'recording';
      save();
      const child = launch(local?.executable || mediaTool('ffmpeg'), [
        '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-stats_period', '5', '-n',
        ...(local ? local.inputArgs : recordingInputArgs(channel, urls[urlIndex])),
        '-i', urls[urlIndex],
        ...(entry.manualStop ? [] : ['-t', String(Math.max(1, Math.ceil((recordingStop(entry) - now()) / 1000)))]),
        '-map', '0:v:0?', '-map', '0:a:0?',
        '-c', 'copy',
        ...(aacFilter ? ['-bsf:a', 'aac_adtstoasc'] : []),
        '-movflags', '+delay_moov+default_base_moof+frag_keyframe',
        '-frag_duration', '2000000', '-flush_packets', '1',
        '-f', 'mp4', entry.file
      ], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
      active.set(entry.id, child);
      delete entry.error;
      let diagnostic = '';
      let progress = '';
      let lastSave = now();
      attempt.mediaSeconds = 0;
      attempt.lastProgressAt = attempt.launchedAt;
      attempt.stalls = [];
      const supervise = () => {
        if (active.get(entry.id) !== child || stopping.has(entry.id) || validating.has(entry.id)) return;
        const idle = now() - attempt.lastProgressAt;
        if (idle >= 30000 && !attempt.stallSince) {
          attempt.stallSince = attempt.lastProgressAt;
          attempt.stalls.push({ since: attempt.stallSince, detectedAt: now() });
          save();
        }
        if (idle >= 60000 && attempt.stallSince && attempt.stalls.at(-1) && !attempt.stalls.at(-1).prolonged) {
          attempt.stalls.at(-1).prolonged = true;
          save();
          if (recoveryEnabled && !shuttingDown && now() < recordingStop(entry)) {
            attempt.recoveryReason = "Media stalled";
            requestExit(entry.id, child);
          }
        }
      };
      const watchdog = setInterval(supervise, options.watchdogInterval || 5000);
      watchdog.unref?.();
      child.stdout?.on('data', chunk => {
        progress += chunk.toString();
        const lines = progress.split('\n');
        progress = lines.pop();
        for (const line of lines) {
          const match = /^out_time_us=(\d+)\s*$/.exec(line);
          if (!match) continue;
          const seconds = Number(match[1]) / 1000000;
          if (seconds <= attempt.mediaSeconds) continue;
          attempt.mediaSeconds = seconds;
          attempt.lastProgressAt = now();
          if (!attempt.firstMediaAt) attempt.firstMediaAt = now();
          if (attempt.stallSince) {
            attempt.stalls.at(-1).resumedAt = now();
            delete attempt.stallSince;
            save();
          }
          if (now() - lastSave >= 30000 || attempt.firstMediaAt === attempt.lastProgressAt) {
            lastSave = now();
            save();
          }
        }
      });
      child.stderr?.on('data', chunk => {
        diagnostic = (diagnostic + chunk.toString()).slice(-4000);
      });
      child.stdin?.on('error', () => {});
      child.once('error', error => {
        entry.error = fixture ? 'Experimental recording failed' : 'Recording process error';
        save();
        // A signal error does not prove that the process has exited.
        // Keep ownership until the close event, including spawn failures.
      });
      child.once('close', (code, signal) => {
        clearInterval(watchdog);
        if (active.get(entry.id) !== child) return;
        const duration = entry.file ? probe(entry.file) : 0;
        attempt.finishedAt = now();
        attempt.exitCode = code;
        attempt.signal = signal;
        attempt.duration = duration;
        entry.mediaDuration = duration;
        entry.expectedDuration = entry.manualStop ? null : (recordingStop(entry) - recordingStart(entry)) / 1000;
        entry.missingDuration = entry.manualStop ? null : Math.max(0, entry.expectedDuration - duration);
        attempt.rejectedExtensions = rejectedExtensions(diagnostic);
        attempt.stderr = sanitizeDiagnostic(diagnostic);
        attempt.manualStop = !!entry.stopRequested && stopping.has(entry.id);
        attempt.scheduledStop = stopping.has(entry.id) && now() >= recordingStop(entry);
        save();
        const requested = entry.stopRequested || shuttingDown;
        clearExit(entry.id);
        if (duration >= minimumMediaDuration && !/Malformed AAC bitstream detected/i.test(diagnostic)) {
          (entry.segments ??= []).push({ file: segmentFile, duration });
        } else if (fs.existsSync(segmentFile)) {
          // Preserve even unprobeable output for manual recovery.
          (entry.unusableSegments ??= []).push(segmentFile);
        }
        const denied = /\b(?:401|403|451)\b|access denied|forbidden|geo.?restrict|unauthorized/i.test(diagnostic);
        if (!requested && !denied && duration < minimumMediaDuration && /Error opening input/i.test(diagnostic) &&
            urlIndex + 1 < urls.length && now() < recordingStop(entry)) {
          active.delete(entry.id);
          start(entry, urlIndex + 1);
          return;
        }
        if (!requested && !denied && !aacFilter && /Malformed AAC bitstream detected/i.test(diagnostic) && now() < recordingStop(entry)) {
          active.delete(entry.id);
          start(entry, urlIndex);
          return;
        }
        const remaining = recordingStop(entry) - now();
        if (recoveryEnabled && !requested && !denied && remaining > 5000 &&
            (attempt.recoveryReason || duration < (recordingStop(entry) - attempt.launchedAt) / 1000 - 5)) {
          active.delete(entry.id);
          const delay = Math.min(retryDelays[Math.min(entry.attempts.length - 1, retryDelays.length - 1)], remaining);
          attempt.retryDelay = delay;
          save();
          retries.set(entry.id, setTimeout(() => {
            retries.delete(entry.id);
            if (shuttingDown || entry.stopRequested || now() >= recordingStop(entry)) finalize(entry);
            else start(entry, urlIndex);
          }, delay));
          return;
        }
        finalize(entry, code, signal, diagnostic, local);

      });
    }
    catch (error) {
      entry.error = fixture ? 'Experimental recording failed' : 'Recording could not start';
      if (entry.segments?.length) finalize(entry, 1);
      else finish(entry, 'failed');
    }
  }

  function finalize(entry, code = 0, signal = null, diagnostic = '', local = null) {
    const segments = entry.segments || [];
    const expected = (recordingStop(entry) - recordingStart(entry)) / 1000;
    const complete = (valid, usable, duration) => {
      entry.mediaDuration = duration;
      entry.expectedDuration = entry.manualStop || entry.stopRequested ? null : expected;
      entry.missingDuration = entry.manualStop || entry.stopRequested ? null : Math.max(0, expected - duration);
      entry.integrityChecked = valid;
      const last = entry.attempts?.at(-1);
      const cleanStop = last?.manualStop && code === 255 && !signal && !diagnostic.trim();
      if (valid && usable && last?.aacFilter && last.streamKey) {
        state.aacStreams[last.streamKey] = true;
      }
      const acquisitionFailed = Boolean(entry.joinFailed || signal || (code !== 0 && !last?.scheduledStop && !cleanStop) ||
        entry.attempts?.some(attempt => attempt.duration < minimumMediaDuration && !attempt.scheduledStop));
      entry.integrityWarning = !valid || acquisitionFailed;
      entry.mediaUsable = usable;
      let status = usable ? classify(entry, duration) : 'failed';
      if (usable && (!valid || acquisitionFailed)) status = 'partial';
      if (entry.stopRequested && usable && valid && !acquisitionFailed) status = 'stopped';
      if (entry.interrupted && usable) status = 'interrupted';
      entry.finishedAt = now();
      entry.error = status === 'failed' ? (/\b(?:401|403|451)\b|access denied|forbidden|unauthorized/i.test(diagnostic) ? 'Access denied' : duration ? 'Media integrity check failed' : 'No usable video detected') :
        status === 'partial' ? (!valid ? 'Media integrity check failed' : entry.joinFailed ? 'Segment joining failed' : 'Insufficient media duration') : undefined;
      finish(entry, status);
    };
    const validate = () => {
      const duration = entry.file ? probe(entry.file) : 0;
      if (duration < minimumMediaDuration) return complete(false, false, duration);
      delete entry.videoRecoverable;
      delete entry.integrityFallback;
      const result = validateMedia(entry.file, duration, entry.integrityDiagnostics ??= []);
      const done = valid => {
        if (valid || options.validate) return complete(valid, valid, duration);
        // A damaged sample is not proof that the entire file is unusable.
        return new Promise(resolve => {
          execFile(mediaTool('ffmpeg'), ['-nostdin', '-v', 'error', '-i', entry.file,
            '-map', '0:v:0', '-frames:v', '1', '-progress', 'pipe:1', '-f', 'null', '-'],
          { timeout: 15000, windowsHide: true }, (error, stdout, stderr) => {
            entry.integrityFallback = { exitCode: error?.code ?? 0, stderr: sanitizeDiagnostic(stderr) };
            entry.videoRecoverable = !error && /^frame=\s*[1-9]\d*/m.test(stdout);
            complete(false, false, duration);
            resolve();
          });
        });
      };
      if (typeof result === 'boolean') return done(result);
      return Promise.resolve(result).then(done, () => done(false));
    };
    if (segments.length) entry.file = segments[0].file;
    if (segments.length <= 1) {
      // Synthetic probes deliberately bypass real media operations.
      if (segments.length === 1 && !options.probe && entry.attempts?.some(attempt =>
        attempt.file === entry.file && attempt.container === 'fragmented-mp4')) {
        const source = entry.file;
        const temporary = source + '.' + randomUUID() + '.finalizing.mp4';
        const finalizeSingle = async () => {
          entry.finalizingFile = temporary;
          save();
          try {
            await new Promise((resolve, reject) => execFile(mediaTool('ffmpeg'), [
              '-nostdin', '-v', 'error', '-xerror', '-i', source,
              '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy',
              '-movflags', '+faststart', '-n', temporary
            ], { windowsHide: true, timeout: 600000 }, error => error ? reject(error) : resolve()));
            const duration = probe(temporary);
            if (!duration || Math.abs(duration - segments[0].duration) > 1 ||
                !await validateMedia(temporary, duration, entry.finalizationDiagnostics ??= [])) {
              throw Error('Finalized media validation failed');
            }
            // Same-directory atomic replacement: the original remains until validation succeeds.
            fs.renameSync(temporary, source);
          } catch (error) {
            entry.finalizationWarning = sanitizeDiagnostic(error.message);
          } finally {
            try { fs.rmSync(temporary, { force: true }); } catch { /* Retain for inspection. */ }
            if (!fs.existsSync(temporary)) delete entry.finalizingFile;
            save();
          }
          await validate();
        };
        validating.set(entry.id, finalizeSingle().finally(() => validating.delete(entry.id)));
        return;
      }
      const pending = validate();
      if (pending) validating.set(entry.id, Promise.resolve(pending).finally(() => validating.delete(entry.id)));
      return;
    }
    const output = segments[0].file.replace(/\.mp4$/i, '_joined.mp4');
    const temporary = output + '.' + randomUUID() + '.mp4';
    const manifest = temporary + '.txt';
    const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
    const join = async () => {
      try {
        const signature = filename => {
          const result = spawnSync(mediaTool('ffprobe'), ['-v', 'error', '-show_entries',
            'stream=codec_type,codec_name,profile,width,height,pix_fmt,time_base,sample_rate,channels,channel_layout',
            '-of', 'json', filename], { encoding: 'utf8', timeout: 15000, windowsHide: true });
          if (result.status !== 0) throw Error('Segment probe failed');
          return JSON.stringify(JSON.parse(result.stdout).streams);
        };
        if (segments.some(segment => /[\r\n]/.test(segment.file))) throw Error('Unsupported segment filename');
        const first = signature(segments[0].file);
        if (segments.some(segment => signature(segment.file) !== first)) throw Error('Incompatible segment formats');
        fs.writeFileSync(manifest, segments.map(segment => 'file ' + quote(segment.file)).join('\n') + '\n');
        await new Promise((resolve, reject) => execFile(mediaTool('ffmpeg'), [
          '-nostdin', '-v', 'error', '-xerror', '-f', 'concat', '-safe', '0', '-i', manifest,
          '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', '-n', temporary
        ], { windowsHide: true, timeout: 600000 }, error => error ? reject(error) : resolve()));
        const duration = probe(temporary);
        const total = segments.reduce((sum, segment) => sum + segment.duration, 0);
        if (duration < total - 5 || !await validateMedia(temporary, duration, entry.joinIntegrityDiagnostics ??= [])) throw Error('Joined media validation failed');
        fs.linkSync(temporary, output);
        entry.file = output;
        save();
        // Keep the verified joined output durable before removing redundant files.
        for (const segment of segments) {
          try {
            fs.rmSync(segment.file, { force: true });
            segment.removedAfterJoin = true;
          } catch { /* Retain the original on cleanup failure. */ }
        }
        save();
      } catch (error) {
        entry.joinFailed = true;
        entry.joinError = String(error.message).replace(/https?:\/\/[^\s]+/gi, '[URL]').slice(0, 1000);
        entry.file = segments.reduce((best, segment) => segment.duration > best.duration ? segment : best).file;
      } finally {
        fs.rmSync(manifest, { force: true });
        fs.rmSync(temporary, { force: true });
      }
      await validate();
    };
    validating.set(entry.id, join().finally(() => validating.delete(entry.id)));
  }

  function tick() {
    if (shuttingDown) return;
    for (const entry of state.entries) {
      if (entry.status === 'pending' && recordingStop(entry) <= now()) finish(entry, 'missed');
      else if (entry.status === 'pending' && recordingStart(entry) <= now()) start(entry);
      else if (entry.status === 'recording' && recordingStop(entry) <= now()) {
        const child = active.get(entry.id);
        if (child && !validating.has(entry.id)) requestExit(entry.id, child);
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

    for (const filename of [...(entry.segments || []).filter(segment => !segment.removedAfterJoin).map(segment => segment.file), ...(entry.unusableSegments || [])]) {
      fs.rmSync(filename, { force: true });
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
    if (retries.has(id)) {
      clearTimeout(retries.get(id));
      retries.delete(id);
      entry.stopRequested = true;
      finalize(entry);
    }
    if (entry?.status === 'recording' && !validating.has(id)) {
      entry.stopRequested = true;
      save();
      const child = active.get(id);
      if (child) requestExit(id, child);
    }
    return list();
  }

  async function stopAndWait(id) {
    if (validating.has(id)) { await validating.get(id); return list(); }
    if (retries.has(id)) { stopRecording(id); await validating.get(id); return list(); }
    const child = active.get(id);
    if (!child) return list();
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        cleanup();
        reject(Error('Recording did not stop'));
      }, exitDelays[2]);
      function cleanup() {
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
    await validating.get(id);
    return list();
  }

  async function discardRecording(id) {
    const entry = state.entries.find(e => e.id === id);
    if (!entry || entry.status === 'deleted') return list();
    if (entry.status === 'pending') cancel(id);
    await stopAndWait(id);
    return deleteRecording(id);
  }

  async function stop(interrupt = false) {
    shuttingDown = true;
    for (const entry of state.entries.filter(e => e.status === 'recording')) {
      if (interrupt === true) entry.interrupted = true;
      if (retries.has(entry.id)) stopRecording(entry.id);
    }
    save();
    try {
      await Promise.all([...new Set([...active.keys(), ...validating.keys()])].map(id => stopAndWait(id)));
    } catch (error) {
      shuttingDown = false;
      throw error;
    }
  }

  recoverLegacyPaths();

  for (const entry of state.entries) {
    if (entry.status === 'recording') {
      // An interrupted process has not completed validation. Never promote it on duration alone.
      entry.status = 'failed';
      const usable = (entry.segments || []).filter(segment => fs.existsSync(segment.file) && segment.duration >= minimumMediaDuration);
      if (usable.length) {
        entry.file = usable.reduce((best, segment) => segment.duration > best.duration ? segment : best).file;
        entry.status = 'interrupted';
        entry.integrityWarning = true;
      }
      save();
    }
  }
  function setMargins(pre, post) {
    if (![pre, post].every(n => Number.isInteger(n) && n >= 0 && n <= 60)) throw Error('Invalid margins');
    state.margins = { pre, post };
    save();
    return list();
  }
  function setAutoStopImmediate(value) {
    state.autoStopImmediate = value === true;
    save();
    return list();
  }
  return { list, setFolder, setMargins, setAutoStopImmediate, add, addRule, syncRules, removeRule, tick, cancel, deleteRecording, discardRecording, stopRecording, stopAndWait, stop };
}

module.exports = { createRecorder, recordingInputArgs };
