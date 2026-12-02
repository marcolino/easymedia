const query = new URLSearchParams(location.search);
document.getElementById('message').textContent = query.get('message');
const retry = document.getElementById('retry');
retry.textContent = query.get('retry');
try {
  const url = new URL(query.get('url'));
  if (['http:', 'https:'].includes(url.protocol)) retry.href = url.href;
} catch {}
