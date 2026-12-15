(async () => {
  const api = window.easyTV, $ = id => document.getElementById(id);
  const [info, prefs, locale] = await Promise.all([api.currentDirectTV(), api.getPreferences(), api.getI18n()]);
  if (!info)
    return;
  const lang = prefs.language === 'auto' ? locale.systemLanguage : prefs.language;
  const t = key => locale.dictionaries[lang]?.[key] || key;
  const video = $('video');
  video.volume = 1;
  const frame = $('last-frame'), spinner = $('loading-spinner');
  const frameContext = frame.getContext('2d');
  let hasFrame = false;
  let connecting = true;
  let buffering = false;
  let bufferingTimer;

  function rememberFrame() {
    if (connecting || failed || video.paused || video.readyState < 2 || !video.videoWidth || !frameContext)
      return;
    try {
      const scale = Math.min(1, 1280 / video.videoWidth);
      const width = Math.round(video.videoWidth * scale);
      const height = Math.round(video.videoHeight * scale);
      if (frame.width !== width || frame.height !== height) {
        frame.width = width;
        frame.height = height;
      }
      frameContext.drawImage(video, 0, 0, width, height);
      hasFrame = true;
    }
    catch {
      // A frame may not be accessible on every platform.
    }
  }

  function showLoading() {
    frame.hidden = !hasFrame;
    spinner.hidden = false;
  }

  function clearBuffering() {
    clearTimeout(bufferingTimer);
    bufferingTimer = undefined;
    buffering = false;
  }

  function showBuffering() {
    if (connecting || failed || video.paused || buffering)
      return;
    buffering = true;
    // Keep the native frozen video visible until an actual reconnect.
    spinner.hidden = false;
  }

  function scheduleBuffering() {
    if (connecting || failed || buffering || bufferingTimer !== undefined)
      return;
    bufferingTimer = setTimeout(() => {
      bufferingTimer = undefined;
      showBuffering();
    }, 1000);
  }

  video.addEventListener('waiting', scheduleBuffering);

  const frameTimer = setInterval(rememberFrame, 500);
  let hls, timer, lastProgress = Date.now(), lastTime = -1, attempts = 0, failed = false, retryTimer, generation = 0;
  const urls = [...new Set([info.channel.directUrl, ...(info.channel.alternativeUrls || [])].filter(Boolean))];
  let urlIndex = 0;
  const recordButton = $('record-now');
  let recordingEntry = null;
  let recordingBusy = false;
  let refreshingRecording = false;
  let requestedId = null;
  let requestTime = 0;
  let lastActiveId = null;
  let recordingError = '';
  let recordingErrorTimer;
  const recordingStatus = $('recording-status');
  const recordIndicator = $('record-indicator');
  recordButton.hidden = false;
  recordButton.textContent = `● ${t('Record')}`;
  recordIndicator.title = t('Recording in progress');
  function clearRecordingError() {
    clearTimeout(recordingErrorTimer);
    recordingError = '';
    recordingStatus.textContent = '';
  }
  function showRecordingError(key, pending = false) {
    clearRecordingError();
    const detail = t(key || 'Recording failed');
    recordingError = pending ? detail : `${t('Recording impossible')}: ${detail}`;
    recordingStatus.textContent = recordingError;
    reveal();
    recordingErrorTimer = setTimeout(() => {
      clearRecordingError();
      reveal();
    }, 5000);
  }
  function updateRecordButton() {
    const starting = !!requestedId && !recordingEntry?.mediaStarted && !recordingError;
    recordButton.classList.toggle('record-busy', recordingBusy || starting);
    recordButton.setAttribute('aria-busy', String(recordingBusy || starting));
    recordButton.textContent = recordingEntry && !starting ? `■ ${t('Stop')}` : `● ${t('Record')}`;
    recordButton.disabled = recordingBusy || starting || !!recordingEntry?.stopRequested;
    recordIndicator.hidden = !(recordingEntry?.status === 'recording' && recordingEntry.mediaStarted);
  }
  async function refreshRecording() {
    if (refreshingRecording || recordingBusy) return;
    refreshingRecording = true;
    try {
      const state = await api.listRecordings();
      if (recordingBusy) return;
      const wasStarting = !!requestedId;
      const watchedId = requestedId || lastActiveId;
      const watched = state.entries.find(e => e.id === watchedId);
      recordingEntry = state.entries.find(e => e.channelId === info.channel.id && e.status === 'recording');
      if (recordingEntry) lastActiveId = recordingEntry.id;
      if (watched && ['failed', 'missed', 'partial', 'interrupted'].includes(watched.status)) {
        requestedId = lastActiveId = null;
        showRecordingError(watched.error || 'Recording failed');
      } else if (requestedId && (watched?.mediaStarted || !watched || !['pending', 'recording'].includes(watched.status))) {
        requestedId = null;
      } else if (requestedId && Date.now() - requestTime > 30000) {
        // Do not invite duplicate recordings while the recorder is still retrying.
        requestedId = null;
        showRecordingError('Recording has not received media yet', true);
      }
      if (!recordingEntry && !requestedId) lastActiveId = null;
      updateRecordButton();
      if (wasStarting && !requestedId) reveal();
    } catch (error) { console.error('Recording status:', error); }
    finally { refreshingRecording = false; }
  }
  recordButton.addEventListener('click', async () => {
    if (recordingBusy || requestedId) return;
    recordingBusy = true;
    clearRecordingError();
    updateRecordButton();
    reveal();
    try {
      if (recordingEntry) {
        await api.stopRecording(recordingEntry.id);
        lastActiveId = null;
      } else {
        const result = await api.recordNow(info.channel.id);
        if (!result || !['recording', 'pending'].includes(result.status)) {
          showRecordingError(result?.error || 'Recording failed');
        } else {
          requestedId = result.id;
          requestTime = Date.now();
          recordingEntry = result;
        }
      }
    } catch (error) {
      console.error('Recording action:', error);
      // IPC errors contain framework details; present a translated, actionable message.
      const key = ['Recording unavailable', 'FFmpeg unavailable', 'Invalid programme'].find(k => error.message.includes(k));
      showRecordingError(key || 'Recording failed: check FFmpeg and destination folder');
    } finally {
      recordingBusy = false;
      updateRecordButton();
      await refreshRecording();
      reveal();
    }
  });
  const recordingTimer = setInterval(refreshRecording, 1000);
  $('name').textContent = info.channel.name;
  $('web').textContent = t('Official player');
  $('retry').textContent = t('Retry');
  for (const id of ['web', 'retry']) {
    $(id).title = $(id).textContent;
    $(id).setAttribute('aria-label', $(id).title);
  }
  $('web').hidden = $('retry').hidden = true;
  $('web').onclick = () => api.directTVWeb();
  $('retry').onclick = () => {
    attempts = 0;
    urlIndex = 0;
    start();
  };

  function reveal() {
    document.body.classList.remove('idle');
    $('overlay').classList.remove('hidden');
    clearTimeout(timer);
    if (!failed && !connecting && !recordingBusy && !requestedId && !recordingError)
      timer = setTimeout(() => {
        if (!failed && !connecting && !recordingBusy && !requestedId && !recordingError) {
          document.body.classList.add('idle');
          $('overlay').classList.add('hidden');
        }
      }, 2500);
  }
  const acceptPointer = createPointerFilter();
  for (const event of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin']) {
    document.addEventListener(event, input => {
      if (acceptPointer(input, document.body.classList.contains('idle') || $('overlay').classList.contains('hidden'))) reveal();
    });
  }

  function stop() {
    clearBuffering();
    generation++;
    clearTimeout(retryTimer);
    if (hls) {
      hls.destroy();
      hls = null;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  async function fail(reason) {
    if (failed)
      return;
    rememberFrame();
    failed = true;
    $('web').hidden = !info.channel.url;
    $('retry').hidden = false;
    $('web').disabled = $('retry').disabled = false;
    showLoading();
    console.warn('Direct TV:', reason);
    stop();
    const token = generation;
    const network = await api.networkStatus();
    if (token !== generation) return;
    if (network === 'offline') {
      spinner.hidden = true;
      $('status').classList.add('offline-error');
      $('status').textContent = t('No network connection');
      $('web').disabled = $('retry').disabled = false;
      reveal();
      return;
    }
    $('status').textContent = t('Reconnecting...');
    reveal();
    if (attempts++ < 2) {
      retryTimer = setTimeout(start, 3000);
      return;
    }
    if (urlIndex + 1 < urls.length) {
      urlIndex++;
      attempts = 0;
      retryTimer = setTimeout(start, 3000);
      return;
    }
    spinner.hidden = true;
    if (info.mode === 'auto') {
      api.directTVWeb();
      return;
    }
    $('status').textContent = t('Direct streaming failed');
    $('web').disabled = $('retry').disabled = false;
  }

  async function start() {
    stop();
    failed = false;
    connecting = true;
    $('web').hidden = $('retry').hidden = true;
    showLoading();
    $('web').disabled = $('retry').disabled = false;
    lastProgress = Date.now();
    lastTime = -1;
    $('status').classList.remove('offline-error');
    $('status').textContent = t('Connecting to TV channel...');
    reveal();
    const token = generation;
    const network = await api.networkStatus().catch(() => navigator.onLine ? 'online' : 'offline');
    if (token !== generation) return;
    if (network === 'offline' || !navigator.onLine) {
      failed = true;
      connecting = false;
      spinner.hidden = true;
      $('status').textContent = t('No network connection');
      $('status').classList.add('offline-error');
      $('web').hidden = !info.channel.url;
      $('retry').hidden = false;
      $('web').disabled = $('retry').disabled = false;
      return;
    }
    $('status').classList.remove('offline-error');
    if (!window.Hls?.isSupported()) {
      fail('HLS/MSE unavailable');
      return;
    }
    hls = new Hls({ enableWorker: true });
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data.fatal && token === generation)
        fail(data.details);
    });
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (token === generation)
        video.play().catch(e => fail(e.message));
    });
    hls.loadSource(urls[urlIndex]);
    hls.attachMedia(video);
  }
  video.addEventListener('playing', () => {
    connecting = false;
    clearBuffering();
    frame.hidden = true;
    spinner.hidden = true;
    rememberFrame();
    $('status').textContent = t('Live TV');
    $('web').hidden = $('retry').hidden = true;
    $('web').disabled = $('retry').disabled = false;
    reveal();
  });
  video.addEventListener('resize', () => {
    $('quality').textContent = video.videoHeight ? `${video.videoWidth} × ${video.videoHeight}` : '';
  });
  const programmeInfo = $('programme-info');
  const programmeBanner = $('programme-banner');
  let programmeData = null;
  let programmeTimer;
  let bannerTimer;
  let programmeBannerTimer;
  let epgPending = false;
  programmeInfo.setAttribute('aria-label', t('Programme information'));
  $('programme-channel').textContent = info.channel.name;

  function renderProgramme() {
    const current = programmeData?.current;
    const next = programmeData?.next;
    $('programme-current').textContent = current ? `${t('Now')}: ${window.epgUI.line(current, lang)}` : '';
    $('programme-next').textContent = next ? `${t('Next')}: ${window.epgUI.line(next, lang)}` : '';
    $('programme-progress').hidden = !current;
    $('programme-progress').value = window.epgUI.progress(current);
    if (!current && !next) $('programme-current').textContent = t('No programme information');
    programmeBanner.textContent = window.epgUI.title(current, lang);
  }

  async function refreshProgramme() {
    if (epgPending) return;
    epgPending = true;
    try { programmeData = await api.getEPGNowNext(info.channel.id); }
    catch { programmeData = null; }
    finally { epgPending = false; }
    renderProgramme();
  }

  void refreshProgramme();
  const epgTimer = setInterval(refreshProgramme, 15000);
  const progressTimer = setInterval(renderProgramme, 1000);
  const playbackAudio = createPlaybackAudio(api, (volume, muted) => {
    video.volume = volume;
    video.muted = muted;
  }, state => renderPlaybackVolume($('volume-osd'), state));
  await playbackAudio.ready;
  const applyAudioAction = action => void playbackAudio.change(action);
  api.onDirectAudioAction(applyAudioAction);
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const audio = directAudioAction(prefs.remote, event.key);
    if (audio) {
      event.preventDefault();
      if (audio !== 'mute' || !event.repeat) applyAudioAction(audio);
      return;
    }
    const action = remoteAction(prefs.remote, event.key, true);
    const key = ({ record: 'r', stop: 's', play: 'p', pause: ' ', info: 'i' }[action] || '');
    if (event.repeat) return;
    if (key === 'r' || key === 's') {
      event.preventDefault();
      if (!recordButton.hidden && !recordButton.disabled && (key === 'r' ? !recordingEntry : !!recordingEntry)) recordButton.click();
      return;
    }
    if (key === 'p') { event.preventDefault(); void video.play().catch(console.error); return; }
    if (key === ' ' && event.target.tagName !== 'BUTTON') {
      event.preventDefault(); if (video.paused) void video.play().catch(console.error); else video.pause(); return;
    }
    if (key !== 'i') return;
    event.preventDefault();
    clearTimeout(programmeTimer);
    programmeInfo.hidden = !programmeInfo.hidden;
    if (!programmeInfo.hidden) {
      void refreshProgramme();
      programmeTimer = setTimeout(() => { programmeInfo.hidden = true; }, 5000);
    }
  });
  const banner = $('channel-banner');
  banner.textContent = info.channel.name;

  function fitBanner() {
    banner.style.fontSize = '46vh';
    const textWidth = document.createRange();
    textWidth.selectNodeContents(banner);
    const measured = textWidth.getBoundingClientRect().width;
    if (measured > innerWidth * .92)
      banner.style.fontSize = (innerHeight * .46 * innerWidth * .92 / measured) + 'px';
  }
  video.addEventListener('playing', () => {
    fitBanner();
    banner.classList.add('visible');
    programmeBanner.classList.add('visible');
    bannerTimer = setTimeout(() => {
      banner.classList.remove('visible');
    }, 1100);
    programmeBannerTimer = setTimeout(() => {
      programmeBanner.classList.remove('visible');
    }, 1500);
  }, { once: true });
  const watchdog = setInterval(() => {
    if (failed || video.paused) { lastProgress = Date.now(); return; }
    if (video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      lastProgress = Date.now();
      if (!connecting) {
        clearBuffering();
        spinner.hidden = true;
      }
    }
    else if (Date.now() - lastProgress > 20000)
      fail('No playback progress');
    else if (Date.now() - lastProgress >= 1000)
      showBuffering();
  }, 250);
  window.addEventListener('pagehide', () => {
    clearInterval(epgTimer);
    clearInterval(progressTimer);
    clearTimeout(programmeTimer);
    clearTimeout(bannerTimer);
    clearTimeout(programmeBannerTimer);
    clearInterval(watchdog);
    clearInterval(frameTimer);
    clearInterval(recordingTimer);
    clearTimeout(recordingErrorTimer);
    clearTimeout(timer);
    stop();
  });
  void refreshRecording();
  start();
})().catch(console.error);
