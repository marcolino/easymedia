(async () => {
  const api = window.easyTV;
  const [station, prefs, locale] = await Promise.all([api.currentRadio(), api.getPreferences(), api.getI18n()]);
  if (!station)
    return;
  const lang = prefs.language === 'auto' ? locale.systemLanguage : prefs.language;
  const t = key => locale.dictionaries[lang]?.[key] || locale.dictionaries.en[key] || key;
  document.documentElement.lang = lang;
  const $ = id => document.getElementById(id);
  $('name').textContent = station.name;
  $('metadata').textContent = [station.country, station.genre, station.codec, station.bitrate ? `${station.bitrate} kbps` : '', station.frequency].filter(Boolean).join(' · ');
  const logo = $('logo');
  let logoAttempted = false;

  async function recoverLogo() {
    if (logoAttempted)
      return;
    logoAttempted = true;
    try {
      const url = await api.findStationLogo({ name: station.name, country: station.country, logo: station.logo }, 'radio');
      if (url)
        logo.src = url;
    }
    catch {
    }
  }
  logo.onload = () => logo.hidden = false;
  logo.onerror = () => {
    logo.hidden = true;
    recoverLogo();
  };
  if (station.logo)
    logo.src = /^https?:\/\//i.test(station.logo) ? station.logo : `../../assets/icons/${station.logo}`;
  else
    recoverLogo();
  let audio, hls, context, analyser, retry, generation = 0, wanted = true, cors = true;
  let volume = prefs.initialPlayerVolume ?? 1, muted = false;
  const canvas = $('wave'), ctx = canvas.getContext('2d');

  function draw() {
    requestAnimationFrame(draw);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!analyser || !audio || audio.paused)
      return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    ctx.fillStyle = '#58d68d';
    for (let i = 0; i < 100; i++) {
      const h = data[i] / 255 * canvas.height;
      ctx.fillRect(i * 10, (canvas.height - h) / 2, 7, h);
    }
  }
  draw();

  function status(text) {
    $('status').textContent = text;
    $('status').classList.toggle('offline-error', text === t('No network connection'));
  }

  function stop() {
    generation++;
    clearTimeout(retry);
    if (hls) {
      hls.destroy();
      hls = null;
    }
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (context)
      context.close().catch(() => {
      });
    context = analyser = null;
  }

  function start() {
    stop();
    if (!wanted)
      return;
    const token = generation;
    audio = new Audio();
    audio.volume = volume;
    audio.muted = muted;
    if (cors)
      audio.crossOrigin = 'anonymous';

    status(t('Connecting to radio station...'));
    api.networkStatus().then(network => {
      if (token === generation && audio.paused && network === 'offline') {
        status(t('No network connection'));
      }
    }).catch(console.error);
    const fail = async () => {
      if (token !== generation || !wanted)
        return;
      const network = await api.networkStatus();
      if (token !== generation || !wanted) return;
      if (network === 'offline') {
        status(t('No network connection'));
        clearTimeout(retry);
        retry = setTimeout(start, 5000);
        return;
      }
      if (cors) {
        cors = false;
        start();
        return;
      }
      status(t('Reconnecting...'));
      clearTimeout(retry);
      retry = setTimeout(start, 5000);
    };
    audio.addEventListener('error', fail);
    audio.addEventListener('ended', fail);
    audio.addEventListener('playing', () => {
      if (token !== generation)
        return;
      status(cors ? t('Live radio') : t('Live radio — visualization unavailable'));
    });
    if (cors) {
      try {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaElementSource(audio).connect(analyser);
        analyser.connect(context.destination);
        context.resume().catch(() => {
        });
      }
      catch {
        cors = false;
        start();
        return;
      }
    }
    if (/\.m3u8(?:$|[?#])/i.test(station.url) && window.Hls?.isSupported()) {
      hls = new window.Hls();
      hls.on(window.Hls.Events.ERROR, (_, data) => { if (data.fatal) fail(); });
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => { if (token === generation) audio.play().catch(fail); });
      hls.attachMedia(audio);
      hls.loadSource(station.url);
    }
    else {
      audio.src = station.url;
      audio.play().catch(fail);
    }
  }

  function toggle() {
    wanted = !wanted;
    if (wanted) {
      $('play').textContent = '⏸';
      start();
    }
    else {
      stop();
      $('play').textContent = '▶';
      status(t('Paused'));
    }
  }
  for (const [id, label, action] of [['home', t('Back to TV'), () => api.radioHome()], ['previous', t('Previous station'), () => api.radioStep(-1)], ['next', t('Next station'), () => api.radioStep(1)], ['play', t('Play or pause'), toggle]]) {
    $(id).title = label;
    $(id).setAttribute('aria-label', label);
    $(id).onclick = action;
  }
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const action = remoteAction(prefs.remote, e.key, true);
    const audioAction = normalizeRemoteConfig(prefs.remote).active === 'keyboard' && e.key === 'ArrowUp' ? 'volume-up' : normalizeRemoteConfig(prefs.remote).active === 'keyboard' && e.key === 'ArrowDown' ? 'volume-down' : directAudioAction(prefs.remote, e.key);
    if (['volume-up', 'volume-down'].includes(audioAction)) {
      e.preventDefault();
      const increase = audioAction === 'volume-up';
      volume = Math.max(0, Math.min(1, volume + (increase ? .05 : -.05)));
      if (increase) muted = false;
      if (audio) { audio.volume = volume; audio.muted = muted; }
      status(`${Math.round(volume * 100)}%`);
      return;
    }
    if (e.repeat) return;
    if (audioAction === 'mute') {
      e.preventDefault(); muted = !muted; if (audio) audio.muted = muted;
      status(muted ? t('Mute') : `${Math.round(volume * 100)}%`);
    } else if (action === 'pause' && e.target.tagName !== 'BUTTON' || action === 'play' && !wanted) {
      e.preventDefault(); toggle();
    }
  });
  window.addEventListener('pagehide', () => {
    wanted = false;
    stop();
  });
  $('play').textContent = '⏸';
  start();
})().catch(console.error);
