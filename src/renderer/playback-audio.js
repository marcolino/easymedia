// System audio is authoritative; internal gain is used only in fallback mode.
function createPlaybackAudio(api, applyGain, showVolume) {
  let pending = 0;
  let state = { mode: 'system', volume: 1, muted: false };
  function sync(next) {
    state = next;
    applyGain(next.mode === 'internal' ? Math.min(1, next.volume) : 1,
      next.mode === 'internal' && next.muted);
  }
  api.onPlaybackAudioSync(sync);
  const ready = api.playbackAudioState().then(sync).catch(console.error);
  async function change(action) {
    // Bound the queue on slow platforms (notably PowerShell autorepeat).
    if (pending >= 2) return;
    pending++;
    try {
      await ready;
      const result = await api.playbackAudioChange(action);
      sync(result);
      showVolume(result);
      if (result.warning && result.message) {
        const notice = document.createElement('div');
        notice.className = 'playback-audio-warning';
        notice.setAttribute('role', 'status');
        notice.textContent = result.message;
        document.body.append(notice);
        setTimeout(() => notice.remove(), 6500);
      }
    } catch (error) {
      console.error('Playback audio:', error);
    } finally {
      pending--;
    }
  }
  return { ready, change, state: () => state };
}

function renderPlaybackVolume(osd, state) {
  const muted = state.muted || state.volume === 0;
  osd.querySelector('.volume-waves').toggleAttribute('hidden', muted);
  osd.querySelector('.volume-muted').toggleAttribute('hidden', !muted);
  const percent = Math.max(0, Math.min(100, Math.round(state.volume * 100)));
  const meter = osd.querySelector('.volume-meter');
  meter.setAttribute('aria-valuenow', String(percent));
  meter.title = `${percent}%`;
  meter.querySelector('.volume-fill').style.width = `${percent}%`;
  meter.classList.toggle('muted', muted);
  osd.hidden = false;
  clearTimeout(osd.volumeTimer);
  osd.volumeTimer = setTimeout(() => { osd.hidden = true; }, 2000);
}
