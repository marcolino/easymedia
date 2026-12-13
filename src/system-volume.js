// Master audio is changed only in response to explicit playback commands.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const exec = promisify(execFile);

async function command(file, args) {
  const { stdout } = await exec(file, args, {
    encoding: 'utf8', timeout: 5000, windowsHide: true,
    env: { ...process.env, LC_ALL: 'C' }
  });
  return stdout.trim();
}

const actions = new Set(['volume-up', 'volume-down', 'mute']);
const clamp = value => Math.max(0, Math.min(1, value));
const volumeLevels = [0, 2, 5, 9, 13, 17, 22, 27, 32, 37, 42, 47, 52, 58, 64, 70, 76, 82, 88, 94, 100];
function nextVolume(value, action) {
  // Allow for rounding in the native mixer (e.g. PulseAudio's 65536 scale).
  const percent = clamp(value) * 100;
  const epsilon = .02;
  const level = action === 'volume-up'
    ? volumeLevels.find(n => n > percent + epsilon) ?? 100
    : [...volumeLevels].reverse().find(n => n < percent - epsilon) ?? 0;
  return level / 100;
}
function validate(state) {
  if (!Number.isFinite(state.volume) || state.volume < 0 || typeof state.muted !== 'boolean') {
    throw Error('Invalid system audio state');
  }
  return state;
}

async function adapter(platform = process.platform, run = command) {
  if (platform === 'linux') {
    try {
      const sink = await run('pactl', ['get-default-sink']);
      if (!sink || sink.startsWith('-')) throw Error('No default audio sink');
      const device = {
        async read() {
          const values = [...(await run('pactl', ['get-sink-volume', sink])).matchAll(/:\s*(\d+)\s*\//g)].map(m => Number(m[1]));
          const mute = (await run('pactl', ['get-sink-mute', sink])).match(/^Mute:\s*(yes|no)$/m)?.[1];
          if (!values.length || !mute) throw Error('Cannot read PulseAudio state');
          return validate({ volume: Math.max(...values) / 65536, muted: mute === 'yes', values });
        },
        async setVolume(value, state) {
          const max = Math.max(...state.values);
          const values = state.values.map(v => Math.round(value * 65536 * (max ? v / max : 1)));
          await run('pactl', ['set-sink-volume', sink, ...values.map(String)]);
        },
        setMute: muted => run('pactl', ['set-sink-mute', sink, muted ? '1' : '0'])
      };
      // A present executable is not enough: verify the actual audio server.
      const initial = await device.read();
      return { ...device, initial };
    } catch (error) {
      const info = await run('wpctl', ['inspect', '@DEFAULT_AUDIO_SINK@']);
      const id = info.match(/^\s*id\s+(\d+),/m)?.[1];
      if (!id) throw Error('Cannot resolve PipeWire audio sink');
      const device = {
        async read() {
          const output = await run('wpctl', ['get-volume', id]);
          const value = output.match(/^Volume:\s*(\d+(?:\.\d+)?)/)?.[1];
          if (value === undefined) throw Error('Cannot read PipeWire volume');
          return validate({ volume: Number(value), muted: output.includes('[MUTED]') });
        },
        setVolume: value => run('wpctl', ['set-volume', id, String(value)]),
        setMute: muted => run('wpctl', ['set-mute', id, muted ? '1' : '0'])
      };
      return { ...device, initial: await device.read() };
    }
  }
  if (platform === 'darwin') {
    return {
      async read() {
        const output = await run('osascript', ['-e', 'set s to get volume settings', '-e', 'return (output volume of s as text) & ":" & (output muted of s as text)']);
        const m = output.match(/^(\d+):(true|false)$/);
        if (!m || Number(m[1]) > 100) throw Error('Unsupported output volume');
        return validate({ volume: Number(m[1]) / 100, muted: m[2] === 'true' });
      },
      setVolume: value => run('osascript', ['-e', `set volume output volume ${Math.round(value * 100)}`]),
      setMute: muted => run('osascript', ['-e', `set volume ${muted ? 'with' : 'without'} output muted`])
    };
  }
  if (platform === 'win32') {
    const script = path.join(__dirname, 'system-volume.ps1').replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
    return {
      async action(action) {
        const output = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script, '-Levels', volumeLevels.join(','), '-Operation', action]);
        return validate(JSON.parse(output));
      }
    };
  }
  throw Error('Unsupported audio platform');
}

function createSystemVolume(makeAdapter = adapter, warn = console.warn) {
  let internal = false;
  let fallback = { volume: 1, muted: false };
  let queue = Promise.resolve();
  const state = () => ({ mode: internal ? 'internal' : 'system', ...(internal ? fallback : { volume: 1, muted: false }) });

  async function apply(action) {
    let warning = false;
    if (!internal) {
      try {
        const device = await makeAdapter();
        let result;
        if (device.action) {
          result = validate(await device.action(action));
        } else {
          const before = validate(device.initial || await device.read());
          const target = action === 'mute' ? before.volume : nextVolume(before.volume, action);
          if (action === 'mute') await device.setMute(!before.muted);
          else {
            await device.setVolume(target, before);
            if (action === 'volume-up' && before.muted) await device.setMute(false);
          }
          result = validate(await device.read());
          if (action === 'mute' && result.muted === before.muted ||
              action === 'volume-up' && before.muted && result.muted ||
              action !== 'mute' && Math.abs(target - before.volume) >= .005 &&
              Math.abs(result.volume - before.volume) < .002) {
            throw Error('Audio output did not accept the requested change');
          }
        }
        return { mode: 'system', volume: result.volume, muted: result.muted, warning };
      } catch (error) {
        internal = true;
        warning = true;
        warn('System volume unavailable:', error.message);
      }
    }
    if (action === 'mute') fallback.muted = !fallback.muted;
    else {
      fallback.volume = nextVolume(fallback.volume, action);
      if (action === 'volume-up') fallback.muted = false;
    }
    return { ...state(), warning };
  }
  return {
    state,
    change(action) {
      if (!actions.has(action)) return Promise.reject(Error('Invalid audio action'));
      // Serialize changes to avoid lost increments when keys arrive rapidly.
      const result = queue.then(() => apply(action));
      queue = result.catch(() => {});
      return result;
    }
  };
}
module.exports = { adapter, createSystemVolume, nextVolume, volumeLevels };
