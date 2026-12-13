const video = document.querySelector('video');
const params = new URLSearchParams(location.search);
const source = params.get('file');
video.volume = Math.max(0, Math.min(1, Number(params.get('volume') ?? 1) || 0));

if (source && new URL(source).protocol === 'file:') {
  video.src = source;
}

function reportProgress() {
  if (!Number.isFinite(video.duration)) return;
  const ranges = Array.from({ length: video.played.length }, (_, i) => [video.played.start(i), video.played.end(i)]);
  window.recordingProgress(ranges, video.duration);
}
let lastReport = 0;
video.addEventListener('timeupdate', () => {
  if (Date.now() - lastReport > 3000) { lastReport = Date.now(); reportProgress(); }
});
for (const event of ['pause', 'ended', 'seeked']) video.addEventListener(event, reportProgress);
window.addEventListener('pagehide', reportProgress);

window.onRecordingRemoteAction(action => {
  if (action === 'volume-up' || action === 'volume-down') {
    video.volume = Math.max(0, Math.min(1, video.volume + (action === 'volume-up' ? .05 : -.05)));
    if (action === 'volume-up') video.muted = false;
  } else if (action === 'mute') {
    video.muted = !video.muted;
  } else if (['rewind', 'forward'].includes(action) && Number.isFinite(video.duration)) {
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (action === 'rewind' ? -10 : 10)));
  } else if (action === 'play') {
    void video.play().catch(console.error);
  } else if (action === 'pause') {
    if (video.paused) void video.play().catch(console.error);
    else video.pause();
  }
});
