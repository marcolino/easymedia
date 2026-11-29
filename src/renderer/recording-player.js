const video = document.querySelector('video');
const source = new URLSearchParams(location.search).get('file');

if (source && new URL(source).protocol === 'file:') {
  video.src = source;
}
