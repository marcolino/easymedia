
const { remoteAction, directAudioAction, playbackKeyAction } = require('./renderer/remote-profiles');
const { mediaTool } = require('./media-tools');
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, components, session, globalShortcut, dialog, powerSaveBlocker } = require('electron');
const { net } = require('electron');
const { createNetworkMonitor, probe } = require('./network-monitor');
const networkMonitor = createNetworkMonitor({ isOnline: () => net.isOnline(), check: url => probe(url, net.fetch.bind(net)) });
ipcMain.handle('network-status', () => networkMonitor.status());
ipcMain.handle('network-refresh', () => networkMonitor.refresh());
const path = require('node:path');
const fs = require('node:fs');

if (process.platform === 'linux') {
  app.setDesktopName('easymedia.desktop');
  app.commandLine.appendSwitch('class', 'easymedia');
}

// Migrate only when the destination does not exist. Never merge profiles.
const suffix = app.isPackaged ? '' : '-dev';
const profile = path.join(app.getPath('appData'), `easymedia${suffix}`);
const legacyProfile = path.join(app.getPath('appData'), `easytv${suffix}`);
if (!fs.existsSync(profile) && fs.existsSync(legacyProfile)) {
  fs.renameSync(legacyProfile, profile);
}
fs.mkdirSync(profile, { recursive: true });
// Preserve an existing session partition; prefer the new one if both exist.
const partitions = path.join(profile, 'Partitions');
const sessionPartition = !fs.existsSync(path.join(partitions, 'easymedia')) &&
  fs.existsSync(path.join(partitions, 'easytv')) ? 'persist:easytv' : 'persist:easymedia';
app.setPath('userData', profile);
app.setPath('sessionData', profile);

// Acquire the profile-specific lock before opening catalogues or recording state.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
  return;
}

let reopenRequested = false;
app.on('second-instance', () => {
  if (!app.isReady() || !mainWindow) {
    reopenRequested = true;
    if (app.isReady() && startupComplete) showMainFromTray();
    return;
  }
  if (!quitting) showMainFromTray();
});
let startupComplete = false;

const tvCatalogue = require('./tv-catalogue').createTVCatalogue(app, [...require('./config/tvs.json'), ...require('./config/services.json')]);
const channels = tvCatalogue.channels;
const { createRadioCatalogue } = require('./radio-browser');
const radioCatalogue = createRadioCatalogue(app, require('./config/radios.json'));
const radios = radioCatalogue.radios;
const { dictionaries, languages, resolveLanguage, translate } = require('./i18n');
const { createPreferences } = require('./preferences');
const buildInfo = require('./config/build-info.json');
const appVersion = require('../package.json').version;
const appTitle = `EasyMedia ${appVersion} · build ${buildInfo.build}`;
const appIcon = path.join(__dirname, '../assets/logos/easymedia.png');
// Background mode is enabled unless explicitly disabled.
const trayEnabled = (process.env.EASYMEDIA_TRAY ?? process.env.EASYTV_TRAY) !== '0';
let quitting = false;
let shutdownComplete = false;
let traySignature = '';
const seenFile = path.join(app.getPath('userData'), 'recordings-seen.json');
let seenRecordings = new Set();
try {
  seenRecordings = new Set(JSON.parse(fs.readFileSync(seenFile, 'utf8')));
} catch {}
const preferences = createPreferences(app, channels, radios);
const systemVolume = require('./system-volume').createSystemVolume();
if (process.env.EASYMEDIA_DIAGNOSTICS === '1') console.log('[EasyMedia 1.3-RC1] Direct system volume; no startup or shutdown volume writes.');
const epg = require('./epg-service').createEPGService(app.getPath('userData'), require('./config/epg.json'));
const scheduler = require('./scheduled-viewing').createScheduler(app.getPath('userData'));
const recorder = require('./recording').createRecorder(
  app.getPath('userData'),
  path.join(app.getPath('videos'), 'EasyMedia'),
  id => channels.find(c => c.id === id)
);
let scheduleTimer;
let sleepBlocker = null;
let sleepBlockerType = null;
function updateSleepProtection() {
  const playing = Boolean(streamWindow && !streamWindow.isDestroyed()) || playbackOwners.size > 0;
  const recording = recorder.list().entries.some(e => e.status === 'recording');
  const type = playing ? 'prevent-display-sleep' : recording ? 'prevent-app-suspension' : null;
  if (type === sleepBlockerType) return;
  const next = type ? powerSaveBlocker.start(type) : null;
  if (sleepBlocker !== null && powerSaveBlocker.isStarted(sleepBlocker)) powerSaveBlocker.stop(sleepBlocker);
  sleepBlocker = next;
  sleepBlockerType = type;
}
let warningId;
let warningController;
let settingsScreenOpen = false;
let remoteTestActive = false;
let previewLanguage = null;

function systemLanguages() {
  return app.getPreferredSystemLanguages();
}

function t(key, values) {
  return translate(resolveLanguage(previewLanguage || preferences.get().language, systemLanguages()), key, values);
}
let mainWindow = null;
let streamWindow = null;
let tray = null;
let recordingsPopup = null;
let popupBusy = false;
let currentChannelId = null;
let currentRadioId = null;
let lastSelection = null;
let previousSelection = null;

function rememberSelection(type, id) {
  if (lastSelection?.type === type && lastSelection.id === id)
    return;
  previousSelection = lastSelection;
  lastSelection = { type, id };
}

function showChannelDigits() {
  const win = BrowserWindow.getFocusedWindow() || streamWindow || mainWindow;
  if (!win || win.isDestroyed())
    return;
  win.webContents.executeJavaScript(`(() => {
    const host = document.fullscreenElement || document.body;
    if (!host || /^(VIDEO|IFRAME)$/.test(host.tagName)) return;
    let osd = document.getElementById('easymedia-number-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.id = 'easymedia-number-osd';
      Object.assign(osd.style, { position: 'fixed', left: '4vw', bottom: '4vh', zIndex: '2147483647', background: 'rgba(255,255,255,.75)', color: '#111', padding: '.15em .4em', borderRadius: '8px', font: 'bold 8vh system-ui', pointerEvents: 'none', transition: 'opacity 100ms' });
    }
    host.appendChild(osd);
    const digits = ${JSON.stringify(channelDigits)};
    if (digits) osd.textContent = digits;
    osd.style.opacity = digits ? '1' : '0';
  })()`).catch(() => {});
}

// Conventional TV-style numeric channel selection.
let channelDigits = '';
let channelTimer = null;
// The Escape shortcut belongs only to the focused streaming window.
let escapeShortcutOwner = null;
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// ------------------------------------------------------------
// Channel selection
// ------------------------------------------------------------
function cancelChannelNumber() {
  if (channelTimer) {
    clearTimeout(channelTimer);
    channelTimer = null;
  }
  channelDigits = '';
  showChannelDigits();
}

function handleChannelDigit(digit) {
  channelDigits += digit;
  showChannelDigits();
  if (channelTimer) {
    clearTimeout(channelTimer);
    channelTimer = null;
  }
  if (channelDigits.length >= 4) {
    selectNumberedChannel();
    return;
  }
  channelTimer = setTimeout(selectNumberedChannel, 1500);
}

function selectNumberedChannel() {
  if (channelTimer) {
    clearTimeout(channelTimer);
    channelTimer = null;
  }
  if (!channelDigits)
    return;
  const number = Number(channelDigits);
  channelDigits = '';
  showChannelDigits();
  const channel = channels.find(item => item.number != null && String(item.number).trim() !== "" && Number(item.number) === number);
  if (channel)
    openChannel(channel.id);
  else {
    const radio = radios.find(item => item.number != null && String(item.number).trim() !== "" && Number(item.number) === number);
    if (radio)
      openRadio(radio.id);
  }
}

function changeChannel(direction) {
  const orderedChannels = channels
    .filter(channel => Number.isInteger(channel.number))
    .sort((a, b) => a.number - b.number);
  if (orderedChannels.length === 0)
    return;
  const currentIndex = orderedChannels.findIndex(channel => channel.id === currentChannelId);
  const nextIndex = currentIndex === -1
    ? (direction > 0 ? 0 : orderedChannels.length - 1)
    : (currentIndex + direction + orderedChannels.length)
      % orderedChannels.length;
  openChannel(orderedChannels[nextIndex].id);
}
// ------------------------------------------------------------
// Keyboard and IR remote commands
// ------------------------------------------------------------
function handleRemoteInput(event, input) {
  if (input.type !== 'keyDown')
    return false;
  if (settingsScreenOpen && BrowserWindow.getFocusedWindow() === mainWindow)
    return false;
  if (input.control || input.alt || input.meta || input.isAutoRepeat) {
    return false;
  }
  const action = remoteAction(preferences.get().remote, input.key, !!streamWindow && BrowserWindow.getFocusedWindow() === streamWindow);
  const key = action?.startsWith('digit-') ? action.slice(-1) : ({ next: 'PageUp', previous: 'PageDown', recall: 'l', ok: 'Enter', exit: 'Escape' }[action] || (preferences.get().remote?.active?.startsWith('custom-') ? '' : input.key));
  // Numeric channel selection.
  if (/^[0-9]$/.test(key)) {
    event.preventDefault();
    handleChannelDigit(key);
    return true;
  }
  // Confirm numeric entry immediately.
  if ((key === 'Enter' || key === 'NumpadEnter') && channelDigits) {
    event.preventDefault();
    selectNumberedChannel();
    return true;
  }
  // Correct numeric entry.
  if (key === 'Backspace' && channelDigits) {
    event.preventDefault();
    channelDigits = channelDigits.slice(0, -1);
    showChannelDigits();
    if (channelTimer) {
      clearTimeout(channelTimer);
      channelTimer = null;
    }
    if (channelDigits) {
      channelTimer = setTimeout(selectNumberedChannel, 1500);
    }
    return true;
  }
  if ((key === 'Backspace' || key.toLowerCase() === 'l') && previousSelection) {
    event.preventDefault();
    const target = previousSelection;
    if (target.type === 'radio') openRadio(target.id);
    else openChannel(target.id);
    return true;
  }
  // Escape cancels pending numeric entry.
  if (key === 'Escape' && channelDigits) {
    event.preventDefault();
    cancelChannelNumber();
    return true;
  }
  // Channel up.
  if (key === 'PageUp') {
    event.preventDefault();
    cancelChannelNumber();
    currentRadioId ? changeRadio(+1) : changeChannel(+1);
    return true;
  }
  // Channel down.
  if (key === 'PageDown') {
    event.preventDefault();
    cancelChannelNumber();
    currentRadioId ? changeRadio(-1) : changeChannel(-1);
    return true;
  }
  return false;
}
// ------------------------------------------------------------
// Main channel-selection window
// ------------------------------------------------------------
let guideOpen = false;
let guideReturnWindow = null;

function toggleGuide(streaming) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  if (streaming && streamWindow && !streamWindow.isDestroyed()) {
    guideReturnWindow = streamWindow;
    mainWindow.show();
    mainWindow.moveTop();
    mainWindow.focus();
  }

  mainWindow.webContents.send('guide-shortcut');
}

function restoreGuidePlayback() {
  const target = guideReturnWindow;
  guideReturnWindow = null;

  if (target && target === streamWindow && !target.isDestroyed()) {
    target.show();
    target.moveTop();
    target.focus();
  }
}

function handleAppShortcut(event, input, streaming = false, interactiveWeb = false) {
  if (input.control || input.alt || input.meta || input.shift) return false;
  if (interactiveWeb && input.key !== 'F12') return false;
  if (remoteTestActive && BrowserWindow.getFocusedWindow() === mainWindow) return false;
  const strong = preferences.get().remote?.active === 'strong';
  const views = { F1: 'home', F2: strong ? 'settings' : 'guide', F3: 'recordings', F4: strong ? 'guide' : 'settings' };
  const key = streaming && !interactiveWeb ? ({ g: strong ? undefined : 'F2', h: 'F1' }[input.key.toLowerCase()] || input.key) : input.key;
  const action = remoteAction(preferences.get().remote, input.key, streaming);
  const view = ['home', 'guide', 'recordings', 'settings'].includes(action) ? action : (!action && !preferences.get().remote?.active?.startsWith('custom-') ? views[key] : undefined);
  const powerKey = action === 'power' || (input.key === 'F12' && !action);
  const exitKey = action === 'exit' && (streaming || guideOpen || settingsScreenOpen);
  if (!view && !powerKey && !exitKey) return false;
  event.preventDefault();
  if (input.type !== 'keyDown' || input.isAutoRepeat) return true;
  cancelChannelNumber();
  if (powerKey && !streaming && !guideOpen && !settingsScreenOpen) {
    requestPowerOff();
    return true;
  }
  guideReturnWindow = null;
  if (streaming && streamWindow && !streamWindow.isDestroyed()) streamWindow.close();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('view-shortcut', view || 'home');
  }
  return true;
}

function createMainWindow(resume = true) {
  settingsScreenOpen = false;
  remoteTestActive = false;
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 666,
    minWidth: 700,
    minHeight: 500,
    title: appTitle,
    fullscreen: true,
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      partition: sessionPartition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (remoteTestActive) return;
    if (handleAppShortcut(event, input))
      return;
    if (guideOpen) return;
    if (input.type !== 'keyDown')
      return;
    if (handleRemoteInput(event, input))
      return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
    else if (input.key === 'Escape' && !settingsScreenOpen && mainWindow.isFullScreen()) {
      event.preventDefault();
      mainWindow.setFullScreen(false);
    }
  });
  const notifyFullscreen = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('main-fullscreen-changed', mainWindow.isFullScreen());
    }
  };
  mainWindow.on('enter-full-screen', notifyFullscreen);
  mainWindow.on('leave-full-screen', notifyFullscreen);
  const startupWindow = mainWindow;
  startupWindow.loadFile(path.join(__dirname, 'renderer/index.html'), {
    query: process.env.EASYMEDIA_DIAGNOSTICS === '1' ? { diagnostics: '1' } : {}
  });
  const saved = preferences.get().lastStation;
  if (resume && preferences.get().startupView === 'last' && saved && (saved.type === 'tv' ? channels : radios).some(c => c.id === saved.id)) {
    startupWindow.webContents.once('did-finish-load', () => {
      if (!startupWindow.isDestroyed() && !streamWindow)
        (saved.type === 'radio' ? openRadio(saved.id) : openChannel(saved.id));
    });
  }
  mainWindow.on('close', event => {
    if (!quitting && (!trayEnabled || !tray)) {
      event.preventDefault();
      void requestQuit();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (streamWindow && !streamWindow.isDestroyed()) {
      streamWindow.close();
    }
    for (const player of recordingWindows) {
      if (!player.isDestroyed()) player.close();
    }
    guideOpen = false;
    guideReturnWindow = null;
  });
}
// ------------------------------------------------------------
// Cursor auto-hide
// ------------------------------------------------------------
function hideCursor(window) {
  const script = `
    (() => {
      if (window.__easyTVCursorInstalled) return;
      window.__easyTVCursorInstalled = true;

      const style = document.createElement('style');
      style.id = 'easymedia-cursor-style';

      document.documentElement.appendChild(style);

      // Initially hidden; mouse activity shows the cursor
      // for approximately 2.5 seconds.
      let lastActivity = Date.now() - 3000;

      function updateCursor() {
        const hidden = Date.now() - lastActivity >= 2500;

        const css = hidden
          ? 'html, body, *, *::before, *::after { cursor: none !important; }'
          : 'html, body, *, *::before, *::after { cursor: auto !important; }';

        if (!style.isConnected) {
          document.documentElement.appendChild(style);
        }

        if (style.textContent !== css) {
          style.textContent = css;
        }
      }

      const acceptPointer = (${require('./renderer/pointer-filter').createPointerFilter.toString()})(12);
      function onActivity(event) {
        if (!event.isTrusted || !acceptPointer(event, Date.now() - lastActivity >= 2500)) return;

        lastActivity = Date.now();
        updateCursor();
      }

      document.addEventListener('mousemove', onActivity, true);
      document.addEventListener('keydown', onActivity, true);
      document.addEventListener('pointerdown', onActivity, true);
      document.addEventListener('wheel', onActivity, true);

      updateCursor();

      setInterval(updateCursor, 250);
    })();
  `;
  window.webContents.executeJavaScript(script).catch(console.error);
}
// ------------------------------------------------------------
// Mediaset audio recovery
// ------------------------------------------------------------
function recoverMediasetAudio(window) {
  const script = `
    (() => {
      if (window.__easyTVAudioRecoveryInstalled) return;
      window.__easyTVAudioRecoveryInstalled = true;

      const recoveryTimers = new WeakMap();

      function recover(video) {
        if (video.paused || video.ended) return;

        if (video.muted || video.volume === 0) {
          video.muted = false;
          video.volume = 1;


        }
      }

      function scheduleRecovery(video) {
        if (recoveryTimers.has(video)) return;

        const timer = setTimeout(() => {
          recoveryTimers.delete(video);
          recover(video);
        }, 1500);

        recoveryTimers.set(video, timer);
      }

      setInterval(() => {
        for (const video of document.querySelectorAll('video')) {
          if (!video.paused && !video.ended) {
            scheduleRecovery(video);
          }
        }
      }, 500);
    })();
  `;
  window.webContents.executeJavaScript(script).catch(console.error);
}
// ------------------------------------------------------------
// Mediaset fullscreen layout (CSS, no player-button clicking)
// ------------------------------------------------------------
function installMediasetFullscreen(window) {
  const script = `
    (() => {
      if (window.__easyTVMediasetFullscreen) return;
      window.__easyTVMediasetFullscreen = true;

      const style = document.createElement('style');
      style.id = 'easymedia-mediaset-fullscreen';

      style.textContent = \`
        html, body {
          margin: 0 !important;
          width: 100% !important;
          height: 100% !important;
          overflow: hidden !important;
          background: black !important;
        }

        .persistent-video-player {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          z-index: 2147483647 !important;
          background: black !important;
        }

        .persistent-video-player video {
          width: 100% !important;
          height: 100% !important;
          object-fit: contain !important;
        }
      \`;

      document.documentElement.appendChild(style);
    })();
  `;
  window.webContents.executeJavaScript(script).catch(console.error);
}
// ------------------------------------------------------------
// Escape shortcut for streaming windows
// ------------------------------------------------------------
function disableStreamEscapeShortcut(window) {
  if (escapeShortcutOwner !== window)
    return;
  globalShortcut.unregister('Escape');
  escapeShortcutOwner = null;
}

function enableStreamEscapeShortcut(window) {
  if (window.isDestroyed())
    return;
  if (escapeShortcutOwner === window)
    return;
  if (escapeShortcutOwner) {
    disableStreamEscapeShortcut(escapeShortcutOwner);
  }
  const registered = globalShortcut.register('Escape', () => {
    if (window.isDestroyed())
      return;
    if (BrowserWindow.getFocusedWindow() !== window)
      return;
    if (channelDigits) {
      cancelChannelNumber();
      return;
    }
    window.close();
  });
  if (registered) {
    escapeShortcutOwner = window;
  }
  else {
    console.warn('EasyTV: could not register Escape shortcut');
  }
}
// ------------------------------------------------------------
// Streaming window
// ------------------------------------------------------------
function changeRadio(direction) {
  const ids = preferences.get().favorites.radio.filter(id => radios.some(r => r.id === id));
  if (!ids.length)
    return;
  const index = ids.indexOf(currentRadioId);
  openRadio(ids[index < 0 ? (direction > 0 ? 0 : ids.length - 1) : (index + direction + ids.length) % ids.length]);
}

function openRadio(id, preview = false) {
  const station = radios.find(r => r.id === id);
  if (!station)
    return;
  if (!preview)
    try {
      preferences.remember('radio', id);
      rememberSelection('radio', id);
    }
    catch (e) {
      console.error(e);
    }
  const previous = streamWindow;
  const win = new BrowserWindow({ fullscreen: true, icon: appIcon, autoHideMenuBar: true, title: station.name, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  streamWindow = win;
  currentRadioId = id;
  currentChannelId = null;
  if (previous && !previous.isDestroyed())
    previous.close();
  win.webContents.on('before-input-event', (event, input) => {
    if (!input.control && !input.alt && !input.meta && !input.shift) {
      const config = preferences.get().remote;
      const audio = config.active === 'keyboard' && input.key === 'ArrowUp' ? 'volume-up'
        : config.active === 'keyboard' && input.key === 'ArrowDown' ? 'volume-down'
        : directAudioAction(config, input.key);
      if (['volume-up', 'volume-down', 'mute'].includes(audio)) {
        event.preventDefault();
        if (input.type === 'keyDown' && (audio !== 'mute' || !input.isAutoRepeat)) {
          win.webContents.send('direct-audio-action', audio);
        }
        return;
      }
    }
    if (handleAppShortcut(event, input, true))
      return;
    if (input.type !== 'keyDown')
      return;
    if (handleRemoteInput(event, input))
      return;
    if (input.key === 'Escape') {
      event.preventDefault();
      win.close();
    }
  });
  win.on('closed', () => {
    if (streamWindow !== win)
      return;
    streamWindow = null;
    currentRadioId = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  win.loadFile(path.join(__dirname, 'renderer/radio.html'));
}

function openChannel(channelId, forceWeb = false, preview = false) {
  const channel = channels.find(item => item.id === channelId);
  if (!channel)
    return;
  if (!preview)
    try {
      preferences.remember('tv', channel.id);
      rememberSelection('tv', channel.id);
    }
    catch (error) {
      console.error('EasyTV: unable to remember channel:', error);
    }
  const mode = preferences.get().tvPlayback?.[channel.id] || (channel.directUrl ? 'direct' : 'web');
  if (channel.directUrl && (preview || !channel.url || (!forceWeb && mode !== 'web')))
    return openDirectTV(channel, preview || !channel.url ? 'direct' : mode);
  if (!channel.url)
    return;
  const previousWindow = streamWindow && !streamWindow.isDestroyed()
    ? streamWindow
    : null;
  currentRadioId = null;
  currentChannelId = channel.id;
  // Register the replacement before closing the previous stream.
  streamWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: `EasyMedia - ${channel.name}`,
    icon: appIcon,
    autoHideMenuBar: true,
    fullscreen: true,
    webPreferences: {
      partition: sessionPartition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const currentWindow = streamWindow;
  // Non-broadcast web pages must retain normal browser keyboard input.
  const host = new URL(channel.url).hostname;
  const interactiveWeb = Boolean(channel.service || channel.source) && !/(^|\.)raiplay\.it$/i.test(host) && !channel.directUrl;
  cancelChannelNumber();
  currentWindow.on('focus', () => {
    if (!interactiveWeb) enableStreamEscapeShortcut(currentWindow);
  });
  currentWindow.on('blur', () => {
    disableStreamEscapeShortcut(currentWindow);
  });
  if (previousWindow) {
    previousWindow.close();
    currentWindow.focus();
  }
  currentWindow.webContents.setAudioMuted(false);
  currentWindow.webContents.on('before-input-event', (event, input) => {
    if (handleAppShortcut(event, input, true, interactiveWeb))
      return;
    if (input.type !== 'keyDown')
      return;
    if (interactiveWeb) return;
    if (handleRemoteInput(event, input))
      return;
    // Close streaming even when the broadcaster uses DOM fullscreen.
    if (input.key === 'Escape') {
      event.preventDefault();
      if (!currentWindow.isDestroyed()) {
        currentWindow.close();
      }
      return;
    }
    // Developer tools.
    if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      currentWindow.webContents.toggleDevTools();
    }
  });
  currentWindow.webContents.on('dom-ready', async () => {
    if (currentWindow.isDestroyed() || currentWindow.webContents.getURL().startsWith('file:'))
      return;
    currentWindow.webContents.setAudioMuted(false);
    if (!interactiveWeb) hideCursor(currentWindow);
    if (channel.group === 'MEDIASET') {
      installMediasetFullscreen(currentWindow);
      recoverMediasetAudio(currentWindow);
    }
    try {
      // RaiPlay: start playback.
      if (new URL(channel.url).pathname.replace(/\/$/, '') === '/dirette/raistoria' && /(^|\.)raiplay\.it$/.test(host)) {
        // Use the actual visible play control, as with a manual mouse click.
        const wc = currentWindow.webContents;
        for (let attempt = 0; attempt < 12; attempt++) {
          await new Promise(resolve => setTimeout(resolve, attempt ? 3000 : 1800));
          if (currentWindow.isDestroyed() || streamWindow !== currentWindow) break;
          const point = await wc.executeJavaScript(`(() => {
            if ([...document.querySelectorAll('video')].some(v => !v.paused && !v.ended)) return { playing: true };
            const a = document.querySelector('a[data-play-button][data-video-json="/dirette/raistoria.json"]');
            const el = a?.querySelector('.play-over-video') || a;
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
            if (!r.width || !r.height || !a.contains(document.elementFromPoint(x, y))) return null;
            return { x, y };
          })()`);
          if (point?.playing) break;
          if (!point) continue;
          wc.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
          wc.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 });
          wc.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 });
          break;
        }
      }
      else if (channel.group === 'RAI' || new URL(channel.url).hostname === 'www.raiplay.it') {
        await currentWindow.webContents.executeJavaScript(`
          (() => {
            // RaiPlay may render its play overlay after DOM ready.
            if (window.__easyRaiPlayStart) return;
            window.__easyRaiPlayStart = true;
            const deadline = Date.now() + 45000;
            let lastClick = 0;
            let attempts = 0;
            function tryStart() {
              const videos = [...document.querySelectorAll('video')];
              if (videos.some(v => !v.paused && !v.ended)) return true;
              if (Date.now() >= deadline || attempts >= 6) return true;
              const liveButton = document.querySelector('a[data-play-button][data-video-json="' + location.pathname.replace(new RegExp('/$'), '') + '.json"]');
              const button = (liveButton?.getClientRects().length ? liveButton : null) || [...document.querySelectorAll('.play-over-video, button[aria-label], button[title], [role=button][aria-label]')].find(el => {
                if (!el.getClientRects().length || el.disabled) return false;
                return el.matches('.play-over-video') || /^(play|riproduci|avvia riproduzione)$/i.test((el.getAttribute('aria-label') || el.title || '').trim());
              });
              if (button && button.getClientRects().length && Date.now() - lastClick >= 4000) {
                lastClick = Date.now();
                attempts++;
                button.click();
              }
              return false;
            }
            if (!tryStart()) {
              const timer = setInterval(() => {
                if (tryStart()) clearInterval(timer);
              }, 250);
              window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
            }
          })();
        `);
      }
      // LA7: click the fake overlay to start playback.
      if (channel.id === 'la7') {
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (currentWindow.isDestroyed())
          return;
        await currentWindow.webContents.executeJavaScript(`
          document.querySelector(
            '#player_tgla7_fake .fake.container-icon'
          )?.click();
        `);
      }
      // TV8: maintain fullscreen, including after advertisements.
      if (channel.id === 'tv8') {
        await currentWindow.webContents.executeJavaScript(`
          (() => {
            if (window.__easyTV8Supervisor) {
              return 'fullscreen supervisor already installed';
            }

            let lastPlayer = null;
            let lastAttempt = 0;
            let restoring = false;

            function getPlayer() {
              const id = window.SkyPlayer?.getAllSessions?.()[0];
              return id ? window.SkyPlayer[id] : null;
            }

            function restoreFullscreen(player) {
              if (!player || restoring) return;

              const now = Date.now();

              if (now - lastAttempt < 2000) return;

              try {
                if (player.getState?.() !== 'playing') return;

                if (player.getFullscreen?.()) return;

                lastAttempt = now;
                restoring = true;


                const result = player.setFullscreen(true);

                Promise.resolve(result)
                  .catch(error => {
                    console.warn('TV8 fullscreen error:', error);
                  })
                  .finally(() => {
                    restoring = false;
                  });

              } catch (error) {
                restoring = false;
                console.warn('TV8 fullscreen exception:', error);
              }
            }

            function checkPlayer() {
              const player = getPlayer();
              if (!player) return;

              if (player !== lastPlayer) {


                lastPlayer = player;

                if (player.on && player.Events?.AD_BREAK_END) {
                  player.on(player.Events.AD_BREAK_END, () => {


                    setTimeout(() => {
                      restoreFullscreen(getPlayer());
                    }, 1000);
                  });
                }
              }

              restoreFullscreen(player);
            }

            const timer = setInterval(checkPlayer, 1000);

            window.__easyTV8Supervisor = {
              timer,
              checkPlayer
            };

            checkPlayer();

            return 'TV8 fullscreen supervisor installed';
          })();
        `);
      }
      // NOVE: enable audio and maintain fullscreen.
      if (channel.id === 'nove') {
        await currentWindow.webContents.executeJavaScript(`
          (() => {
            if (window.__easyNoveSupervisor) {
              return 'NOVE supervisor already installed';
            }

            let lastAttempt = 0;
            let busy = false;

            async function checkPlayer() {
              const video = document.querySelector('video');

              const player = video &&
                window.videojs?.getPlayer?.(video.id);

              if (!video || !player) return;

              if (video.muted) video.muted = false;
              if (video.volume !== 1) video.volume = 1;

              if (video.paused || video.readyState < 2) return;

              if (player.isFullscreen?.()) return;

              if (busy || Date.now() - lastAttempt < 3000) return;

              lastAttempt = Date.now();
              busy = true;

              try {


                await player.requestFullscreen();

                await new Promise(resolve => setTimeout(resolve, 500));
              } catch (error) {
                console.warn(
                  'NOVE fullscreen failed:',
                  error.message
                );
              } finally {
                busy = false;
              }
            }

            const timer = setInterval(checkPlayer, 1000);

            window.__easyNoveSupervisor = {
              timer,
              checkPlayer
            };

            checkPlayer();

            return 'NOVE supervisor installed';
          })();
        `);
      }
    }
    catch (error) {
      console.error('EasyTV autoplay/fullscreen error:', error);
    }
  });
  // Ordinary broadcaster pages have no EasyMedia toolbar. Show the recording
  // indicator where the page's fullscreen container can accommodate an overlay.
  let webRecordingVisible = false;
  const webRecordingTimer = interactiveWeb ? null : setInterval(() => {
    if (currentWindow.isDestroyed() || streamWindow !== currentWindow || currentWindow.webContents.getURL().startsWith('file:')) return;
    const active = recorder.list().entries.some(entry => entry.channelId === channel.id && entry.status === 'recording' && playerRecordingStatus(entry).mediaStarted);
    if (!active && !webRecordingVisible) return;
    webRecordingVisible = active;
    currentWindow.webContents.executeJavaScript(`(() => {
      let dot = document.getElementById('easymedia-recording-indicator');
      const host = document.fullscreenElement || document.body;
      if (!${active} || !host || /^(VIDEO|IFRAME)$/.test(host.tagName)) { dot?.remove(); return; }
      if (!dot) {
        dot = document.createElement('span');
        dot.id = 'easymedia-recording-indicator';
        dot.setAttribute('aria-hidden', 'true');
        Object.assign(dot.style, { position: 'fixed', top: '16px', right: '16px', width: '20px', height: '20px', borderRadius: '50%', background: '#ff2020', opacity: '.4', pointerEvents: 'none', zIndex: '2147483647' });
      }
      if (dot.parentElement !== host) host.appendChild(dot);
    })()`).catch(() => {});
  }, 1000);
  currentWindow.on('closed', () => {
    clearInterval(webRecordingTimer);
    disableStreamEscapeShortcut(currentWindow);
    // Ignore closure of a stream replaced by another channel.
    if (streamWindow !== currentWindow)
      return;
    streamWindow = null;
    currentChannelId = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  if (currentWindow.isFocused()) {
    if (!interactiveWeb) enableStreamEscapeShortcut(currentWindow);
  }
  // One banner per channel selection; do not repeat it on automatic fallback.
  if (!forceWeb && !interactiveWeb)
    currentWindow.webContents.once('did-finish-load', () => {
      if (currentWindow.isDestroyed() || streamWindow !== currentWindow)
        return;
      currentWindow.webContents.executeJavaScript(`(() => {
      const name = ${JSON.stringify(channel.name)};
      const started = Date.now();
      const timer = setInterval(() => {
        const videos = [...document.querySelectorAll('video')];
        if (!videos.some(v => !v.paused && v.readyState >= 2) && Date.now() - started < 10000) return;
        clearInterval(timer);
        const host = document.fullscreenElement || document.body;
        if (!host || /^(VIDEO|IFRAME)$/.test(host.tagName)) return;
        const banner = document.createElement('div');
        banner.textContent = name;
        Object.assign(banner.style, {position:'fixed', inset:'0', display:'flex', alignItems:'center', justifyContent:'center', pointerEvents:'none', zIndex:'2147483647', color:'#f8ffba', fontFamily:'Arial Rounded MT Bold, Trebuchet MS, system-ui, sans-serif', fontWeight:'800', fontSize:'46vh', lineHeight:'1', whiteSpace:'nowrap', opacity:'0.7', textShadow:'0 2px 12px #0005', transition:'opacity .7s'});
        host.appendChild(banner);
        const range = document.createRange(); range.selectNodeContents(banner);
        const width = range.getBoundingClientRect().width;
        if (width > innerWidth * .92) banner.style.fontSize = (innerHeight * .46 * innerWidth * .92 / width) + 'px';
        setTimeout(() => { banner.style.opacity = '0'; setTimeout(() => banner.remove(), 700); }, 1100);
      }, 250);
    })()`).catch(() => {
      });
    });
  const showOffline = () => currentWindow.loadFile(path.join(__dirname, 'renderer/network-error.html'), {
    query: { message: t('No network connection'), retry: t('Retry'), url: channel.url }
  }).catch(console.error);
  if (networkMonitor.status() === 'offline') {
    showOffline();
    return;
  }
  currentWindow.loadURL(channel.url).catch(async error => {
    if (currentWindow.isDestroyed() || streamWindow !== currentWindow || error.code === 'ERR_ABORTED') return;
    const status = networkMonitor.status();
    if (currentWindow.isDestroyed() || streamWindow !== currentWindow) return;
    if (status === 'offline' || /ERR_INTERNET_DISCONNECTED/.test(String(error))) {
      showOffline();
    }
  });
}
// ------------------------------------------------------------
// Optional system tray
// ------------------------------------------------------------
function createTray() {
  if (tray && !tray.isDestroyed()) return;
  const trayIcon = nativeImage.createFromPath(path.join(__dirname, '../assets/logos/easymedia-tray.png'));
  tray = new Tray(trayIcon.isEmpty() ? nativeImage.createFromPath(appIcon) : trayIcon);
  tray.setToolTip('EasyMedia');
  updateTrayMenu();
  tray.on('click', showMainFromTray);
}

function markRecordingSeen(id) {
  seenRecordings.add(id);
  fs.writeFileSync(seenFile, JSON.stringify([...seenRecordings]));
}

function trayAction(action) {
  return async () => {
    try {
      await action();
    } catch (error) {
      await dialog.showMessageBox({ type: 'error', message: t('Recording unavailable'), detail: error.message });
    } finally {
      updateTrayMenu();
    }
  };
}

const pendingDeletes = new Map();
const DELETE_DELAY = 7000;

const viewingFile = path.join(app.getPath('userData'), 'recording-viewing.json');
let viewing = {};
try { viewing = JSON.parse(fs.readFileSync(viewingFile, 'utf8')); } catch {}
const playbackOwners = new Map();
const recordingWindows = new Set();
ipcMain.on('recording-progress', (event, ranges, duration) => {
  const id = playbackOwners.get(event.sender.id);
  if (!id || !Number.isFinite(duration) || duration <= 0 || !Array.isArray(ranges)) return;
  const all = [...(viewing[id]?.ranges || []), ...ranges.slice(0, 10000)].filter(r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[0] >= 0 && r[1] > r[0] && r[1] <= duration + 0.1).sort((a,b) => a[0]-b[0]);
  const merged = [];
  for (const range of all) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  viewing[id] = { ranges: merged, percent: Math.min(100, Math.floor(100 * merged.reduce((n,r) => n+r[1]-r[0],0)/duration)) };
  fs.writeFileSync(viewingFile + '.tmp', JSON.stringify(viewing));
  fs.renameSync(viewingFile + '.tmp', viewingFile);
});
ipcMain.handle('recording-margins', (event, pre, post) => {
  scheduleAuthorized(event);
  return recorder.setMargins(pre, post);
});

function recordingView() {
  const state = recorder.list();
  return {
    ...state,
    entries: state.entries.filter(entry => !pendingDeletes.has(entry.id) && ![...pendingDeletes.values()].some(job => job.ids?.includes(entry.id))).map(entry => ({ ...entry, viewed: viewing[entry.id]?.percent || 0 })),
    pendingDeletes: [...pendingDeletes.values()].map(({ id, title, deadline }) => ({ id, title, deadline }))
  };
}

ipcMain.handle('recording-bulk-delete', (event, ids) => {
  scheduleAuthorized(event);
  if (!Array.isArray(ids)) throw Error('Invalid selection');
  const eligible = recordingView().entries.filter(e => ids.includes(e.id) && !['pending','recording'].includes(e.status));
  if (!eligible.length) return recordingView();
  const id = require('node:crypto').randomUUID();
  const job = { id, ids: eligible.map(e => e.id), title: String(eligible.length), deadline: Date.now() + DELETE_DELAY };
  job.timer = setTimeout(() => void commitRecordingDelete(id), DELETE_DELAY);
  pendingDeletes.set(id, job);
  updateTrayMenu();
  return recordingView();
});

function queueRecordingDelete(id) {
  const entry = recorder.list().entries.find(e => e.id === id);
  if (!entry || pendingDeletes.has(id)) return recordingView();
  const job = { id, title: entry.title, deadline: Date.now() + DELETE_DELAY };
  job.timer = setTimeout(() => { void commitRecordingDelete(id); }, DELETE_DELAY);
  pendingDeletes.set(id, job);
  updateTrayMenu();
  return recordingView();
}

async function commitRecordingDelete(id) {
  const job = pendingDeletes.get(id);
  if (!job || job.committing) return recordingView();
  job.committing = true;
  clearTimeout(job.timer);
  try {
    for (const target of job.ids || [id]) await recorder.discardRecording(target);
  } catch (error) {
    await dialog.showMessageBox({ type: 'error', message: t('Unable to delete recording'), detail: error.message });
  } finally {
    pendingDeletes.delete(id);
    updateTrayMenu();
  }
  return recordingView();
}

function undoRecordingDelete(id) {
  const job = pendingDeletes.get(id);
  if (job && !job.committing && Date.now() < job.deadline) {
    clearTimeout(job.timer);
    pendingDeletes.delete(id);
  }
  updateTrayMenu();
  return recordingView();
}

function updateTrayMenu() {
  if (!tray) return;
  const { entries, folder } = recordingView();
  const { summarize, formatCounts } = require('./tray-recordings');
  const model = summarize(entries, seenRecordings);
  const label = t('Recordings ({active} ongoing, {completed} completed, {failed} failed)', model);
  const counts = formatCounts([
    { icon: '◷', label: t('Scheduled recordings'), count: model.pending },
    { icon: '●', label: t('Ongoing recordings'), count: model.active },
    { icon: '✓', label: t('Completed recordings'), count: model.completed },
    { icon: '×', label: t('Failed recordings'), count: model.failed }
  ]);
  const signature = JSON.stringify([entries, [...seenRecordings], folder, label, counts, t('Exit')]);
  if (signature === traySignature) return;
  tray.setToolTip(`EasyMedia · ${label}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `▣  ${t('Open EasyTV')}`, click: showMainFromTray },
    { type: 'separator' },
    { label: `▤  ${t('Recordings')}`, click: trayAction(showRecordingsPopup) },
    ...counts.map(label => ({ label: `\u2003${label}`, click: trayAction(showRecordingsPopup) })),
    { label: `📁  ${t('Open recording folder')}`, click: trayAction(async () => {
      fs.mkdirSync(folder, { recursive: true });
      const error = await require('electron').shell.openPath(folder);
      if (error) throw Error(error);
    }) },
    { type: 'separator' },
    { label: `⏻  ${t('Exit')}`, click: requestQuit }
  ]));
  traySignature = signature;
}

function showRecordingsPopup() {
  if (recordingsPopup && !recordingsPopup.isDestroyed()) {
    recordingsPopup.show();
    recordingsPopup.focus();
    return;
  }
  const { screen } = require('electron');
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(850, area.width);
  const height = Math.min(480, area.height, Math.max(130, 100 + recordingView().entries.length * 44));
  const win = new BrowserWindow({
    width, height, x: area.x + area.width - width, y: area.y,
    title: 'EasyMedia', icon: appIcon, show: false, frame: false,
    alwaysOnTop: true, skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'recordings-popup-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  recordingsPopup = win;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('blur', () => {
    if (!pendingDeletes.size && !popupBusy && !win.isDestroyed()) win.close();
  });
  win.on('closed', () => {
    if (recordingsPopup === win) recordingsPopup = null;
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      win.close();
    }
  });
  return win.loadFile(path.join(__dirname, 'renderer', 'recordings-popup.html'));
}

function popupAuthorized(event) {
  const win = recordingsPopup;
  if (!win || win.isDestroyed() || event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame) throw Error('Unauthorized');
}

ipcMain.handle('tray-popup-list', event => {
  popupAuthorized(event);
  const view = recordingView();
  const model = require('./tray-recordings').summarize(view.entries, seenRecordings);
  const locale = resolveLanguage(previewLanguage || preferences.get().language, systemLanguages());
  const dateFormat = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return {
    theme: preferences.get().theme,
    pendingDeletes: view.pendingDeletes, undo: t('Undo deletion'), deleted: t('Recording queued for deletion'), deleteNow: t('Delete now'),
    title: t('Recordings ({active} ongoing, {completed} completed, {failed} failed)', model),
    fresh: t('New recordings: {count}', { count: model.fresh }),
    empty: t('No recordings'), close: t('Close'),
    entries: model.entries.map(entry => ({
      id: entry.id, status: entry.status, name: entry.name, title: entry.title,
      date: dateFormat.format(entry.start), httpStatus: entry.httpStatus,
      errorLabel: entry.httpStatus === '403' || entry.httpStatus === '401' ? t('Error: unauthorized') : entry.httpStatus ? `HTTP ${entry.httpStatus}` : '',
      detail: t(entry.statusKey) + (entry.httpStatus ? ' · HTTP ' + entry.httpStatus : ''),
      fresh: entry.fresh, newLabel: t('New'),
      actions: [
        ...(entry.status === 'recording' ? [{ key: 'stop', label: t('Stop recording'), enabled: !entry.stopRequested }] :
          ['completed', 'partial', 'stopped', 'interrupted'].includes(entry.status) ? [{ key: 'play', label: t('Play recording'), enabled: entry.playable }] : []),
        ...(entry.fresh ? [{ key: 'seen', label: t('Mark as seen'), enabled: true }] : []),
        { key: 'delete', label: entry.status === 'pending' ? t('Cancel recording') : t('Delete'), enabled: true }
      ]
    }))
  };
});

ipcMain.handle('tray-popup-action', async (event, id, action) => {
  popupAuthorized(event);
  if (action === 'close') { recordingsPopup.close(); return; }
  if (action === 'undo') return undoRecordingDelete(id);
  if (action === 'commit-delete') return commitRecordingDelete(id);
  if (popupBusy) return;
  const entry = recorder.list().entries.find(e => e.id === id);
  if (!entry) return;
  popupBusy = true;
  try {
    if (action === 'play' && entry.playable) {
      await playRecording(id);
      if (recordingsPopup && !recordingsPopup.isDestroyed()) recordingsPopup.close();
    } else if (action === 'stop' && entry.status === 'recording') {
      await recorder.stopAndWait(id);
    } else if (action === 'delete') {
      queueRecordingDelete(id);
    } else if (action === 'seen') {
      markRecordingSeen(id);
    }
  } finally {
    popupBusy = false;
    updateTrayMenu();
  }
});

function showMainFromTray() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  } else {
    createMainWindow(false);
  }
}

function requestPowerOff() {
  if (trayEnabled && tray && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  } else {
    void requestQuit();
  }
}

let quitConfirmationOpen = false;

async function requestQuit() {
  if (quitting || quitConfirmationOpen) return;
  quitConfirmationOpen = true;
  try {
    const { entries, rules } = recorder.list();
    const hasRecordings = entries.some(entry => ['pending', 'recording'].includes(entry.status)) ||
      rules.some(rule => rule.until == null || rule.until >= Date.now());
    if (hasRecordings) {
      const result = await dialog.showMessageBox({
        type: 'warning',
        message: t('Exit with recordings'),
        buttons: [t('Cancel'), t('Exit')],
        defaultId: 0,
        cancelId: 0
      });
      if (result.response !== 1) return;
    }
    quitting = true;
    app.quit();
  } finally {
    quitConfirmationOpen = false;
  }
}
// ------------------------------------------------------------
// IPC
// ------------------------------------------------------------
let directTV = null;

function openDirectTV(channel, mode) {
  const previous = streamWindow;
  const win = new BrowserWindow({ fullscreen: true, icon: appIcon, autoHideMenuBar: true, title: channel.name,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  streamWindow = win;
  currentRadioId = null;
  currentChannelId = channel.id;
  directTV = { win, channel, mode };
  if (previous && !previous.isDestroyed())
    previous.close();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (!input.control && !input.alt && !input.meta && !input.shift) {
      const audio = playbackKeyAction(preferences.get().remote, input.key);
      if (['volume-up', 'volume-down', 'mute'].includes(audio)) {
        event.preventDefault();
        if (input.type === 'keyDown' && (audio !== 'mute' || !input.isAutoRepeat)) {
          if (process.env.EASYMEDIA_DIAGNOSTICS === '1') console.log('[Direct TV audio]', input.key, audio);
          win.webContents.send('direct-audio-action', audio);
        }
        return;
      }
    }
    if (handleAppShortcut(event, input, true))
      return;
    if (input.type === 'keyDown' && !input.control && !input.alt && !input.meta && !input.shift && ['next', 'previous'].includes(playbackKeyAction(preferences.get().remote, input.key))) {
      event.preventDefault();
      if (!input.isAutoRepeat) changeChannel(playbackKeyAction(preferences.get().remote, input.key) === 'next' ? 1 : -1);
      return;
    }
    if (input.type !== 'keyDown' || handleRemoteInput(event, input))
      return;
    if (input.key === 'Escape') {
      event.preventDefault();
      win.close();
    }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });
  win.on('closed', () => {
    if (directTV?.win === win)
      directTV = null;
    if (streamWindow !== win)
      return;
    streamWindow = null;
    currentChannelId = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  win.loadFile(path.join(__dirname, 'renderer/tv.html')).catch(error => {
    console.error('Direct TV:', error);
    if (streamWindow === win && mode === 'auto')
      openChannel(channel.id, true);
  });
}
ipcMain.handle('current-direct-tv', event => directTV && event.sender === directTV.win.webContents ? { channel: directTV.channel, mode: directTV.mode } : null);
ipcMain.handle('direct-tv-web', event => {
  if (directTV && event.sender === directTV.win.webContents && streamWindow === directTV.win && directTV.channel.url)
    openChannel(directTV.channel.id, true);
});
ipcMain.handle('get-radios', () => radios.map(s => ({ ...s, editable: true, original: radioCatalogue.originalIds.has(s.id) })));
ipcMain.handle('search-radios', (event, query) => {
  if (event.sender !== mainWindow?.webContents)
    throw Error('Unauthorized');
  return radioCatalogue.search(query);
});
ipcMain.handle('add-radio', (event, id) => {
  if (event.sender !== mainWindow?.webContents)
    throw Error('Unauthorized');
  return { ...radioCatalogue.add(id), editable: !radioCatalogue.originalIds.has(id) };
});
ipcMain.handle('open-radio', (event, id, preview) => {
  if (event.sender !== mainWindow?.webContents)
    throw Error('Unauthorized');
  openRadio(id, preview === true);
});
ipcMain.handle('current-radio', (event) => {
  if (event.sender !== streamWindow?.webContents || !currentRadioId)
    return null;
  return radios.find(r => r.id === currentRadioId);
});
ipcMain.handle('radio-home', (event) => {
  if (event.sender === streamWindow?.webContents && currentRadioId)
    streamWindow.close();
});
ipcMain.handle('radio-step', (event, direction) => {
  if (event.sender === streamWindow?.webContents && currentRadioId)
    changeRadio(direction === -1 ? -1 : 1);
});
ipcMain.handle('get-channels', () => channels);
ipcMain.handle('get-app-info', () => ({
  version: appVersion,
  build: buildInfo.build,
  date: buildInfo.date || null,
  fullscreen: mainWindow?.isFullScreen() ?? false
}));
ipcMain.handle('get-i18n', () => ({ dictionaries, languages, systemLanguage: resolveLanguage('auto', systemLanguages()) }));
ipcMain.on('preview-language', (event, language) => {
  if (mainWindow && event.sender === mainWindow.webContents) {
    previewLanguage = ['auto', ...Object.keys(languages)].includes(language) ? language : null;
    updateTrayMenu();
  }
});
ipcMain.on('guide-state', (event, open, returnToPlayback = true) => {
  if (event.sender !== mainWindow?.webContents) {
    return;
  }

  guideOpen = open === true;
  if (!guideOpen) {
    if (returnToPlayback) restoreGuidePlayback();
    else guideReturnWindow = null;
  }
});
ipcMain.handle('epg-guide', event => {
  tvAuthorized(event);
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url.split(/[?#]/)[0] !== require('url').pathToFileURL(path.join(__dirname, 'renderer/index.html')).href)
    throw Error('Unauthorized');
  return epg.schedule(channels);
});
function scheduleAuthorized(event) {
  tvAuthorized(event);
  epgAuthorized(event);
}

function playerRecordingStatus(entry) {
  return {
    id: entry.id, status: entry.status, channelId: entry.channelId,
    stopRequested: !!entry.stopRequested, startedAt: entry.startedAt,
    mediaStarted: (entry.attempts || []).some(a => a.firstMediaAt || a.mediaSeconds > 0) || (entry.segments || []).some(s => s.duration > 0),
    error: entry.error || null
  };
}

ipcMain.handle('recording-list', event => {
  epgAuthorized(event);
  if (event.sender !== mainWindow?.webContents) {
    return { entries: recorder.list().entries.filter(e => e.channelId === currentChannelId)
      .map(playerRecordingStatus) };
  }
  return recordingView();
});

const { recordingDiskUsage } = require('./recording-disk-usage');
ipcMain.handle('recording-disk-usage', async event => {
  scheduleAuthorized(event);
  try { return await recordingDiskUsage(recorder.list()); }
  catch (error) {
    if (process.env.EASYMEDIA_DIAGNOSTICS === '1') console.warn('Recording disk usage:', error.message);
    return null;
  }
});

ipcMain.handle('recording-folder', async event => {
  scheduleAuthorized(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: recorder.list().folder,
    properties: ['openDirectory', 'createDirectory']
  });
  return result.canceled ? recorder.list() : recorder.setFolder(result.filePaths[0]);
});

ipcMain.handle('recording-open-folder', async event => {
  scheduleAuthorized(event);
  const folder = recorder.list().folder;
  fs.mkdirSync(folder, { recursive: true });
  return require('electron').shell.openPath(folder);
});

const { createProbeCache, recordingScheduleFeedback } = require('./stream-diagnostics');
const checkRecordingStream = createProbeCache();

ipcMain.handle('recording-auto-stop', (event, value) => {
  scheduleAuthorized(event);
  return recorder.setAutoStopImmediate(value);
});

ipcMain.handle('recording-now', (event, channelId, selectedStart) => {
  epgAuthorized(event);
  const fromPlayer = event.sender !== mainWindow?.webContents;
  if (fromPlayer && channelId !== currentChannelId) throw Error('Unauthorized');
  const channel = channels.find(c => c.id === channelId);
  if (!channel?.directUrl || channel.service) throw Error('Recording unavailable');
  const now = Date.now();
  const row = epg.schedule(channels).rows.find(r => r.id === channelId);
  const programme = row?.programmes.find(p => p.start <= now && p.stop > now);
  if (!fromPlayer && (!programme || programme.start !== selectedStart)) throw Error('Programme is not live');
  const activeEntry = recorder.list().entries.find(e => e.channelId === channelId && e.status === 'recording');
  if (activeEntry) return fromPlayer ? playerRecordingStatus(activeEntry) : recordingView();
  const pending = recorder.list().entries.find(e => e.channelId === channelId && e.start === programme?.start && e.status === 'pending');
  if (pending) recorder.cancel(pending.id);
  const added = recorder.add({ channelId, name: channel.name, title: programme?.title?.[0]?.text || channel.name,
    start: programme?.start ?? now, stop: programme?.stop ?? now + 60000,
    epgProvider: programme?.epgProvider, immediate: true,
    manualStop: !programme || !recorder.list().autoStopImmediate });
  updateSleepProtection();
  return fromPlayer ? playerRecordingStatus(added.entries.at(-1)) : recordingView();
});

ipcMain.handle('recording-add', async (event, channelId, start, recurrence) => {
  scheduleAuthorized(event);
  const channel = channels.find(c => c.id === channelId);
  const row = epg.schedule(channels).rows.find(r => r.id === channelId);
  const programme = row?.programmes.find(p => p.start === start);
  if (!programme || !channel?.directUrl || channel.service) throw Error('Invalid programme');
  const entry = {
    channelId,
    name: row.name,
    title: programme.title?.[0]?.text || row.name,
    start,
    stop: programme.stop,
    epgProvider: programme.epgProvider
  };
  // Never block a recording on a preliminary network result.
  if (recurrence) {
    recorder.addRule(entry, recurrence.from, recurrence.until);
    recorder.syncRules(epg.schedule(channels).rows);
  } else {
    recorder.add(entry);
  }
  return recordingScheduleFeedback(recordingView, entry, () => checkRecordingStream(channel));
});

ipcMain.handle('recording-rule-remove', (event, id) => {
  scheduleAuthorized(event);
  return recorder.removeRule(id);
});

ipcMain.handle('recording-cancel', (event, id) => {
  scheduleAuthorized(event);
  return recorder.cancel(id);
});

ipcMain.handle('recording-stop', async (event, id) => {
  epgAuthorized(event);
  const fromPlayer = event.sender !== mainWindow?.webContents;
  if (fromPlayer && !recorder.list().entries.some(e => e.id === id && e.channelId === currentChannelId && e.status === 'recording')) throw Error('Unauthorized');
  const result = await recorder.stopAndWait(id);
  updateSleepProtection();
  return fromPlayer ? null : result;
});

ipcMain.handle('recording-delete', (event, id) => {
  scheduleAuthorized(event);
  return queueRecordingDelete(id);
});

ipcMain.handle('recording-commit-delete', (event, id) => {
  scheduleAuthorized(event);
  return commitRecordingDelete(id);
});

ipcMain.handle('recording-undo-delete', (event, id) => {
  scheduleAuthorized(event);
  return undoRecordingDelete(id);
});

async function playRecording(id) {
  const entry = recorder.list().entries.find(e => e.id === id && e.playable);
  if (!entry?.file || !fs.existsSync(entry.file)) throw Error('Recording unavailable');
  let filename = entry.file;
  if (path.extname(filename).toLowerCase() === '.ts') {
    const output = filename + '.mp4';
    if (!fs.existsSync(output)) {
      const temporary = output + '.partial';
      try {
        await require('node:util').promisify(require('node:child_process').execFile)(
          mediaTool('ffmpeg'), ['-nostdin', '-y', '-i', filename, '-map', '0:v:0',
            '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart',
            '-f', 'mp4', temporary], { windowsHide: true }
        );
        fs.renameSync(temporary, output);
      } catch (error) {
        fs.rmSync(temporary, { force: true });
        throw error;
      }
    }
    filename = output;
  }
  const player = new BrowserWindow({
    width: 1100,
    height: 700,
    title: entry.title,
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'recording-player-preload.js') }
  });
  const owner = player.webContents.id;
  playbackOwners.set(owner, id);
  recordingWindows.add(player);
  player.on('closed', () => {
    playbackOwners.delete(owner);
    recordingWindows.delete(player);
  });
  player.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  player.webContents.on('will-navigate', event => event.preventDefault());
  player.webContents.on('before-input-event', (event, input) => {
    if (input.control || input.alt || input.meta || input.shift) return;
    const action = playbackKeyAction(preferences.get().remote, input.key, true);
    if (!['exit', 'power', 'volume-up', 'volume-down', 'mute', 'play', 'pause', 'rewind', 'forward'].includes(action) && input.key !== 'Escape') return;
    event.preventDefault();
    if (input.type !== 'keyDown') return;
    if (input.isAutoRepeat && !['volume-up', 'volume-down', 'rewind', 'forward'].includes(action)) return;
    if (['exit', 'power'].includes(action) || input.key === 'Escape') player.close();
    else player.webContents.send('recording-remote-action', action);
  });
  await player.loadFile(path.join(__dirname, 'renderer', 'recording-player.html'), {
    query: { file: require('node:url').pathToFileURL(filename).href }
  });
  markRecordingSeen(id);
  updateTrayMenu();
  return '';
}

// Only our own top-level native player pages can change system audio.
function audioPlayerAuthorized(event) {
  const sender = event.sender;
  if (!event.senderFrame || event.senderFrame !== sender.mainFrame) throw Error('Unauthorized');
  const localURL = file => require('node:url').pathToFileURL(path.join(__dirname, 'renderer', file)).href;
  const url = event.senderFrame.url.split(/[?#]/)[0];
  if (sender === directTV?.win?.webContents && url === localURL('tv.html')) return;
  if (currentRadioId && sender === streamWindow?.webContents && url === localURL('radio.html')) return;
  if (playbackOwners.has(sender.id) && url === localURL('recording-player.html')) return;
  throw Error('Unauthorized');
}

ipcMain.handle('playback-audio-state', event => {
  audioPlayerAuthorized(event);
  return systemVolume.state();
});
ipcMain.handle('playback-audio-change', async (event, action) => {
  audioPlayerAuthorized(event);
  const result = await systemVolume.change(action);
  // Keep other native players synchronized if we have switched to internal audio.
  const windows = new Set([directTV?.win, currentRadioId ? streamWindow : null, ...recordingWindows]);
  for (const win of windows) {
    if (win && !win.isDestroyed() && win.webContents !== event.sender) {
      win.webContents.send('playback-audio-sync', { ...result, warning: false });
    }
  }
  return { ...result, message: result.warning ? t('System volume control unavailable. Using EasyMedia volume.') : '' };
});

ipcMain.handle('recording-remote-profile', event => {
  if (!playbackOwners.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) throw Error('Unauthorized');
  return preferences.get().remote;
});

ipcMain.handle('recording-play', async (event, id) => {
  scheduleAuthorized(event);
  return playRecording(id);
});

ipcMain.handle('schedule-list', event => {
  scheduleAuthorized(event);
  return scheduler.list();
});

ipcMain.handle('schedule-add', (event, channelId, start) => {
  scheduleAuthorized(event);
  const row = epg.schedule(channels).rows.find(r => r.id === channelId);
  const programme = row?.programmes.find(p => p.start === start);
  if (!programme || programme.start <= Date.now()) throw Error('Invalid programme');
  return scheduler.add({
    id: `${channelId}:${start}`,
    channelId,
    name: row.name,
    title: programme.title?.[0]?.text || row.name,
    start,
    stop: programme.stop
  });
});

ipcMain.handle('schedule-remove', (event, id) => {
  scheduleAuthorized(event);
  return scheduler.remove(id);
});

function checkScheduledViewing() {
  if (!mainWindow || settingsScreenOpen) {
    warningController?.abort();
    scheduler.due();
    return;
  }
  const upcoming = scheduler.list()[0];
  if (upcoming && upcoming.start - Date.now() <= 60000 && warningId !== upcoming.id) {
    warningId = upcoming.id;
    const parent = streamWindow || mainWindow;
    if (parent && !parent.isDestroyed()) {
      warningController = new AbortController();
      const signal = warningController.signal;
      void dialog.showMessageBox(parent, {
        signal,
        type: 'info',
        title: t('Scheduled viewing'),
        message: upcoming.title,
        detail: t('Automatic channel change within one minute'),
        buttons: [t('OK'), t('Cancel scheduled viewing')],
        cancelId: 1
      }).then(result => {
        if (!signal.aborted && result.response === 1) scheduler.remove(upcoming.id);
      }).catch(console.error);
    }
  }
  for (const entry of scheduler.due()) {
    warningController?.abort();
    if (channels.some(c => c.id === entry.channelId && !c.service)) {
      if (guideOpen) mainWindow?.webContents.send('view-shortcut', 'home');
      openChannel(entry.channelId);
    }
  }
}

ipcMain.handle('epg-refresh', event => {
  scheduleAuthorized(event);
  if (!settingsScreenOpen) throw Error('Settings must be open');
  return epg.update();
});

ipcMain.handle('epg-status', event => {
  epgAuthorized(event);
  return epg.status();
});

ipcMain.handle('epg-now-next', (event, id) => {
  epgAuthorized(event);
  return epg.programmes(channels.find(c => c.id === id));
});
ipcMain.handle('get-preferences', () => preferences.get());
ipcMain.handle('save-preferences', (_event, data) => {
  const result = preferences.update(data);
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && /^file:.*\/renderer\/(radio|tv)\.html(?:[?#].*)?$/.test(win.webContents.getURL())) {
      win.webContents.send('appearance-changed', result.theme);
    }
  }
  return result;
});
const configTransfer = require('./config-transfer');

ipcMain.handle('export-configuration', event => {
  tvAuthorized(event);
  if (!settingsScreenOpen) throw Error('Settings must be open');
  const file = dialog.showSaveDialogSync(mainWindow, {
    title: t('Export configuration'),
    defaultPath: path.join(app.getPath('documents'), `EasyMedia-config-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (!file) return false;
  const data = configTransfer.exportConfig(app.getPath('userData'), preferences.get());
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  return true;
});

ipcMain.handle('import-configuration', event => {
  tvAuthorized(event);
  if (!settingsScreenOpen) throw Error('Settings must be open');
  const files = dialog.showOpenDialogSync(mainWindow, {
    title: t('Import configuration'), properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (!files?.length) return false;
  const data = configTransfer.validateConfig(configTransfer.readConfig(files[0]),
    [...require('./config/tvs.json'), ...require('./config/services.json')], require('./config/radios.json'));
  const answer = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning', title: t('Import configuration'),
    message: t('Replace the current configuration?'),
    detail: t('TV favorites: {tv}. Radio favorites: {radio}. Groups: {groups}. A backup will be kept. EasyTV will restart.', {
      tv: data.preferences.favorites.tv.length, radio: data.preferences.favorites.radio.length, groups: data.preferences.groups.length
    }),
    buttons: [t('Cancel'), t('Import configuration')], defaultId: 0, cancelId: 0, noLink: true
  });
  if (answer !== 1) return false;
  configTransfer.importConfig(app.getPath('userData'), data);
  app.relaunch();
  app.exit(0);
  return true;
});

ipcMain.handle('reset-profile', async event => {
  tvAuthorized(event);
  if (!settingsScreenOpen)
    throw new Error('Settings must be open');
  const answer = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning',
    title: t('Restore default settings'),
    message: t('Restore the default configuration?'),
    detail: t('Custom stations, favorites, groups and preferences in this profile will be reset. A backup will be kept. EasyTV will restart.'),
    buttons: [t('Cancel'), t('Restore default settings')],
    defaultId: 0, cancelId: 0, noLink: true
  });
  if (answer !== 1)
    return false;
  require('./reset-profile').resetProfile(app.getPath('userData'));
  app.relaunch();
  app.exit(0);
  return true;
});
ipcMain.handle('request-power-off', event => {
  tvAuthorized(event);
  requestPowerOff();
});
ipcMain.handle('remote-test-state', (event, enabled) => {
  if (event.sender !== mainWindow?.webContents || !settingsScreenOpen) return false;
  remoteTestActive = enabled === true;
  return remoteTestActive;
});
ipcMain.on('settings-screen-state', (event, isOpen) => {
  if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) {
    settingsScreenOpen = isOpen === true;
    if (!settingsScreenOpen) {
      remoteTestActive = false;
      previewLanguage = null;
      updateTrayMenu();
    }
  }
});
ipcMain.handle('open-channel', (event, channelId) => {
  openChannel(channelId);
});
// ------------------------------------------------------------
// Application lifecycle
// ------------------------------------------------------------
app.whenReady().then(async () => {
  try {
    await components.whenReady();
  }
  catch (error) {
    console.error('Widevine components error:', error, '- status:', components.status());
  }
  // Block unwanted screen-sharing requests.
  const ses = session.fromPartition(sessionPartition);
  ses.setDisplayMediaRequestHandler((request, callback) => {
    console.warn('EasyTV: screen-sharing request blocked:', request.securityOrigin);
    callback({});
  });
  createMainWindow();
  startupComplete = true;
  if (reopenRequested) showMainFromTray();
  void epg.start();
  scheduler.due();
  let lastRuleRefresh = null;
  scheduleTimer = setInterval(() => {
    try {
      const fetchedAt = epg.status().fetchedAt;
      if (fetchedAt && fetchedAt !== lastRuleRefresh) {
        recorder.syncRules(epg.schedule(channels).rows);
        lastRuleRefresh = fetchedAt;
      }
      recorder.tick();
      updateSleepProtection();
      updateTrayMenu();
      checkScheduledViewing();
    }
    catch (error) {
      console.error('Scheduled viewing:', error);
    }
  }, 1000);
  if (trayEnabled) {
    try {
      createTray();
    } catch (error) {
      console.error('EasyTV tray:', error.message);
    }
  }
  app.on('activate', () => {
    if (!mainWindow)
      createMainWindow();
  });
});
app.on('window-all-closed', () => {
  if (!trayEnabled || !tray) {
    void requestQuit();
  }
});
app.on('before-quit', event => {
  if (shutdownComplete) return;
  event.preventDefault();
  if (quitting === 'stopping') return;
  quitting = 'stopping';
  for (const [id, job] of pendingDeletes) {
    if (!job.committing && Date.now() < job.deadline) {
      clearTimeout(job.timer);
      pendingDeletes.delete(id);
    }
  }
  void recorder.stop(true).then(() => {
    clearInterval(scheduleTimer);
    epg.stop();
    shutdownComplete = true;
    app.quit();
  }).catch(async error => {
    quitting = false;
    await dialog.showMessageBox({ type: 'error', message: error.message });
  });
});

function tvAuthorized(event) {
  if (event.sender !== mainWindow?.webContents)
    throw Error('Unauthorized');
}
function epgAuthorized(event) {
  const sender = event.sender;
  const frame = event.senderFrame;

  if (!frame || frame !== sender.mainFrame)
    throw Error('Unauthorized');

  const localURL = file => require('url').pathToFileURL(
    path.join(__dirname, 'renderer', file)
  ).href;

  const url = frame.url.split(/[?#]/)[0];

  if (sender === mainWindow?.webContents &&
      url === localURL('index.html'))
    return;

  if (directTV &&
      directTV.win === streamWindow &&
      !directTV.win.isDestroyed() &&
      sender === directTV.win.webContents &&
      url === localURL('tv.html'))
    return;

  throw Error('Unauthorized');
}
ipcMain.handle('search-tvs', (e, q) => {
  tvAuthorized(e);
  return tvCatalogue.search(q);
});
ipcMain.handle('import-tv', (e, key) => {
  tvAuthorized(e);
  return tvCatalogue.importChannel(key);
});
let diagnosticBusy = false;
ipcMain.handle('diagnose-stream', async (e, id, input) => {
  tvAuthorized(e);
  epgAuthorized(e);
  let channel = channels.find(c => c.id === id && !c.service);
  if (input) {
    const urls = [input.directUrl, ...(Array.isArray(input.alternativeUrls) ? input.alternativeUrls : [])].filter(Boolean);
    if (!urls.length || urls.length > 6) throw Error('Invalid alternative URLs');
    for (const value of urls) {
      if (typeof value !== 'string' || value.length > 8192) throw Error('Invalid URL');
      const u = new URL(value);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw Error('Invalid URL');
    }
    channel = { directUrl: urls[0], alternativeUrls: urls.slice(1) };
  }
  if (!channel || diagnosticBusy) throw Error('Stream check failed');
  const { streamURLs, probeStream } = require('./stream-diagnostics');
  diagnosticBusy = true;
  try {
    const results = [];
    for (const url of streamURLs(channel)) results.push(await probeStream(url, undefined, channel));
    return results;
  } finally {
    diagnosticBusy = false;
  }
});
ipcMain.handle('reset-tv-stream', (e, id) => {
  tvAuthorized(e);
  return tvCatalogue.resetStream(id);
});
ipcMain.handle('save-tv', (e, input, id) => {
  tvAuthorized(e);
  const conflict = input.number != null && String(input.number).trim() !== '' ? radios.find(s => s.number === Number(input.number)) : null;
  if (conflict)
    throw Error(`Channel number ${input.number} is already assigned to ${conflict.name}`);
  return tvCatalogue.save(input, id);
});
ipcMain.handle('preview-tv', (e, id) => {
  tvAuthorized(e);
  openChannel(id, false, true);
});
const deletedTVs = new Map();
ipcMain.handle('delete-tv', (e, id) => {
  tvAuthorized(e);
  if (tvCatalogue.originalIds.has(id))
    throw Error('Cannot delete original channel');
  const index = tvCatalogue.channels.findIndex(c => c.id === id);
  if (index < 0)
    throw Error('Channel not found');
  const channel = structuredClone(tvCatalogue.channels[index]);
  const before = preferences.get();
  preferences.forgetTV(id);
  tvCatalogue.remove(id);
  const token = require('node:crypto').randomUUID();
  deletedTVs.set(token, { channel, index, before });
  setTimeout(() => deletedTVs.delete(token), 9000);
  return { token, preferences: preferences.get() };
});
ipcMain.handle('restore-tv', (e, token) => {
  tvAuthorized(e);
  const entry = deletedTVs.get(token);
  if (!entry)
    throw Error('Undo expired');
  const conflict = entry.channel.number == null ? null : radios.find(s => s.number === entry.channel.number);
  if (conflict)
    throw Error(`Channel number ${entry.channel.number} is already assigned to ${conflict.name}`);
  const channel = tvCatalogue.restore(entry.channel, entry.index);
  const prefs = preferences.restoreTV(channel.id, entry.before);
  deletedTVs.delete(token);
  return { channel, preferences: prefs };
});
const deletedRadios = new Map();
ipcMain.handle('save-radio', (e, input, id) => {
  tvAuthorized(e);
  const conflict = input.number != null && String(input.number).trim() !== '' ? channels.find(s => s.number === Number(input.number)) : null;
  if (conflict)
    throw Error(`Channel number ${input.number} is already assigned to ${conflict.name}`);
  const station = radioCatalogue.save(input, id);
  return { ...station, editable: true, original: radioCatalogue.originalIds.has(station.id) };
});
ipcMain.handle('delete-radio', (e, id) => {
  tvAuthorized(e);
  if (radioCatalogue.originalIds.has(id) || !radios.some(s => s.id === id))
    throw Error('Station cannot be deleted');
  const before = preferences.get();
  preferences.forgetRadio(id);
  let entry;
  try {
    entry = radioCatalogue.remove(id);
  }
  catch (err) {
    preferences.restoreRadio(id, before);
    throw err;
  }
  const token = require('node:crypto').randomUUID();
  deletedRadios.set(token, { ...entry, before });
  setTimeout(() => deletedRadios.delete(token), 9000);
  return { token, preferences: preferences.get() };
});
ipcMain.handle('restore-radio', (e, token) => {
  tvAuthorized(e);
  const entry = deletedRadios.get(token);
  if (!entry)
    throw Error('Undo expired');
  const conflict = entry.station.number == null ? null : channels.find(s => s.number === entry.station.number);
  if (conflict)
    throw Error(`Channel number ${entry.station.number} is already assigned to ${conflict.name}`);
  const station = radioCatalogue.restore(entry.station, entry.index);
  const prefs = preferences.restoreRadio(station.id, entry.before);
  deletedRadios.delete(token);
  return { station: { ...station, editable: true }, preferences: prefs };
});
const logoFinder = require('./logo-finder').createLogoFinder(app);
ipcMain.handle('find-station-logo', (e, station, kind, force) => {
  if (e.sender !== mainWindow?.webContents && !(currentRadioId && e.sender === streamWindow?.webContents))
    return '';
  return logoFinder.find(station, kind, force === true);
});
