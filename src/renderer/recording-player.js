const video = document.querySelector('video');
const source = new URLSearchParams(location.search).get('file');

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

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
  const key = event.key.toLowerCase();
  if (key === 'arrowup' || key === 'arrowdown') {
    event.preventDefault(); video.volume = Math.max(0, Math.min(1, video.volume + (key === 'arrowup' ? .05 : -.05))); return;
  }
  if (['j', 'k', 'arrowleft', 'arrowright'].includes(key) && Number.isFinite(video.duration)) {
    event.preventDefault(); video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (['j', 'arrowleft'].includes(key) ? -10 : 10))); return;
  }
  if (event.repeat) return;
  if (key === 'm') { event.preventDefault(); video.muted = !video.muted; }
  if (key === 'p') { event.preventDefault(); void video.play().catch(console.error); }
  if (key === ' ') { event.preventDefault(); if (video.paused) void video.play().catch(console.error); else video.pause(); }
});
