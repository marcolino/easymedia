// Shared profile catalogue: usable by the renderer and preferences validator.
const remoteActions = [
  ["up", "ArrowUp", "↑", "Navigate up"],
  ["down", "ArrowDown", "↓", "Navigate down"],
  ["left", "ArrowLeft", "←", "Navigate left"],
  ["right", "ArrowRight", "→", "Navigate right"],
  ["ok", "Enter", "OK", "Activate selection"],
  ["exit", "Escape", "EXIT", "Close view or exit"],
  ["power", "F12", "POWER", "Close view or exit"],
  ["home", "F1", "RED", "Home"],
  ["guide", "F2", "GREEN", "TV Guide"],
  ["recordings", "F3", "YELLOW", "Recordings"],
  ["settings", "F4", "BLUE", "Settings"],
  ["next", "PageUp", "PG+", "Next channel"],
  ["previous", "PageDown", "PG−", "Previous channel"],
  ["volume-up", "AudioVolumeUp", "VOL+", "Volume up"],
  ["volume-down", "AudioVolumeDown", "VOL−", "Volume down"],
  ["recall", "L", "RECALL", "Recall previous channel"],
  ["mute", "M", "MUTE", "Mute"],
  ["info", "I", "INFO", "Programme information"],
  ["record", "R", "REC", "Record now"],
  ["stop", "S", "STOP", "Stop recording"],
  ["play", "P", "PLAY", "Play or pause"],
  ["pause", " ", "PAUSE", "Play or pause"],
  ["rewind", "J", "REW", "Seek backward or forward"],
  ["forward", "K", "FF", "Seek backward or forward"],
  ["digit-0", "0", "0", "Channel number"],
  ["digit-1", "1", "1", "Channel number"],
  ["digit-2", "2", "2", "Channel number"],
  ["digit-3", "3", "3", "Channel number"],
  ["digit-4", "4", "4", "Channel number"],
  ["digit-5", "5", "5", "Channel number"],
  ["digit-6", "6", "6", "Channel number"],
  ["digit-7", "7", "7", "Channel number"],
  ["digit-8", "8", "8", "Channel number"],
  ["digit-9", "9", "9", "Channel number"],
];

const playbackActions = new Set(["volume-up", "volume-down", "next", "previous"]);
const navigationActions = new Set(["up", "down", "left", "right"]);
function normalizeRemoteKey(key) {
  return key.length === 1 ? key.toLowerCase() : key;
}
function bindingConflict(a, b) {
  if (normalizeRemoteKey(a.key) !== normalizeRemoteKey(b.key)) return false;
  return !((playbackActions.has(a.action) && navigationActions.has(b.action)) || (playbackActions.has(b.action) && navigationActions.has(a.action)));
}

function remotePresets() {
  return ['keyboard', 'strong'].map(id => ({
    id,
    name: id === 'strong' ? 'STRONG (FLIRC)' : 'Keyboard',
    bindings: remoteActions.map(([action, key, button]) => ({
      action, key: id === "strong" ? ({ guide: "F4", settings: "F2", next: "ArrowUp", previous: "ArrowDown", "volume-up": "ArrowRight", "volume-down": "ArrowLeft" }[action] || key) : key,
      button: id === "strong" ? ({ guide: "BLUE", settings: "GREEN", next: "↑ / P+", previous: "↓ / P−", up: "↑ / P+", down: "↓ / P−", left: "← / V−", right: "→ / V+", "volume-up": "→ / V+", "volume-down": "← / V−" }[action] || button) : key === " " ? "Space" : key
    }))
  }));
}

function normalizeRemoteConfig(value) {
  const custom = [];
  const ids = new Set(remotePresets().map(p => p.id));
  const actions = new Set(remoteActions.map(a => a[0]));
  for (const profile of Array.isArray(value?.custom) ? value.custom.slice(0, 50) : []) {
    if (!profile || typeof profile.id !== 'string' || !/^custom-[a-z0-9-]{1,70}$/.test(profile.id) || ids.has(profile.id) ||
      typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 100 || !Array.isArray(profile.bindings)) continue;
    const usedActions = new Set(), bindings = [];
    for (const binding of profile.bindings) {
      if (!binding || !actions.has(binding.action) || usedActions.has(binding.action) ||
        typeof binding.key !== 'string' || !binding.key.length || binding.key.length > 40 || bindings.some(b => bindingConflict(b, binding)) ||
        typeof binding.button !== 'string' || !binding.button.trim() || binding.button.length > 80) continue;
      usedActions.add(binding.action);
      bindings.push({ action: binding.action, key: normalizeRemoteKey(binding.key), button: binding.button.trim() });
    }
    ids.add(profile.id);
    custom.push({ id: profile.id, name: profile.name.trim(), bindings });
  }
  return { active: ids.has(value?.active) ? value.active : 'keyboard', custom };
}

function activeRemoteProfile(value) {
  const config = normalizeRemoteConfig(value);
  return [...remotePresets(), ...config.custom].find(p => p.id === config.active);
}
function remoteAction(value, key, playback = false) {
  const bindings = activeRemoteProfile(value).bindings.filter(b => normalizeRemoteKey(b.key) === normalizeRemoteKey(key));
  return (bindings.find(b => playback ? playbackActions.has(b.action) : navigationActions.has(b.action)) || bindings.find(b => playback ? !navigationActions.has(b.action) : !playbackActions.has(b.action)))?.action;
}
function directAudioAction(value, key) {
  const action = remoteAction(value, key, true);
  if (['volume-up', 'volume-down', 'mute'].includes(action)) return action;
  if (normalizeRemoteConfig(value).active === 'keyboard') {
    return ({ ArrowLeft: 'volume-down', ArrowRight: 'volume-up' })[key];
  }
}
// Keep physical keyboard arrows usable when a profile has no playback binding.
function playbackKeyAction(value, key, recording = false) {
  const action = remoteAction(value, key, true);
  if (recording && normalizeRemoteConfig(value).active === 'keyboard') {
    const keyboard = { ArrowLeft: 'rewind', ArrowRight: 'forward', ArrowUp: 'volume-up', ArrowDown: 'volume-down' }[key];
    if (keyboard) return keyboard;
  }
  if (action) return action;
  return (recording
    ? { ArrowLeft: 'volume-down', ArrowRight: 'volume-up', ArrowUp: 'volume-up', ArrowDown: 'volume-down' }
    : { ArrowLeft: 'volume-down', ArrowRight: 'volume-up', ArrowUp: 'next', ArrowDown: 'previous' })[key];
}
// A portable profile is independent of the receiver's hardware configuration.
function exportRemoteProfile(value) {
  const { name, bindings } = activeRemoteProfile(value);
  return JSON.stringify({ format: 'easymedia-remote', version: 1, name, bindings }, null, 2);
}
function importRemoteProfile(value, source, id) {
  if (typeof source !== 'string' || source.length > 65536) throw Error('Invalid remote profile');
  const config = normalizeRemoteConfig(value);
  if (config.custom.length >= 50) throw Error('Invalid remote profile');
  const data = JSON.parse(source);
  if (data?.format !== 'easymedia-remote' || data.version !== 1 || !Array.isArray(data.bindings) || !data.bindings.length) throw Error('Invalid remote profile');
  const result = normalizeRemoteConfig({ active: id, custom: [...config.custom, { id, name: data.name, bindings: data.bindings }] });
  const profile = result.custom.find(p => p.id === id);
  if (config.custom.some(p => p.id === id) || !profile || profile.bindings.length !== data.bindings.length) throw Error('Invalid remote profile');
  return result;
}
if (typeof module !== 'undefined') module.exports = { remoteActions, remotePresets, normalizeRemoteConfig, bindingConflict, normalizeRemoteKey, activeRemoteProfile, remoteAction, directAudioAction, playbackKeyAction, exportRemoteProfile, importRemoteProfile };

// Keep shared navigation/playback actions adjacent in the setup grid.
function remoteSetupSteps(preset, preserve = true) {
  const labels = { exit: 'Exit', power: 'Power', play: 'Play', pause: 'Pause', rewind: 'Rewind', forward: 'Fast forward' };
  const paired = ['up', 'next', 'down', 'previous', 'left', 'volume-down', 'right', 'volume-up'];
  const ordered = [...paired.map(id => remoteActions.find(a => a[0] === id)),
    ...remoteActions.filter(a => !paired.includes(a[0]))];
  return ordered.map(([action, , button, label]) => {
    const binding = preset?.bindings.find(b => b.action === action);
    return {
      action, label: action.startsWith('digit-') ? 'Number' : labels[action] || label,
      digit: action.startsWith('digit-') ? action.slice(6) : '',
      button: binding?.button || button,
      key: preserve ? binding?.key || '' : ''
    };
  });
}
function assignRemoteSetupKey(steps, index, key) {
  const current = steps[index];
  if (!current || typeof key !== 'string' || !key || key.length > 40) return { invalid: true };
  const candidate = { ...current, key: normalizeRemoteKey(key) };
  const conflict = steps.find(s => s !== current && s.key && bindingConflict(s, candidate));
  if (conflict) return { conflict };
  current.key = candidate.key;
  return { assigned: true };
}
if (typeof module !== 'undefined') Object.assign(module.exports, { remoteSetupSteps, assignRemoteSetupKey });
