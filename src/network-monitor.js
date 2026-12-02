// Explicit user-requested check using Electron's Chromium network stack.
async function probe(url, fetcher) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetcher(url, { method: 'GET', cache: 'no-store', redirect: 'error', signal: controller.signal });
    if (url.includes('google.com')) return response.status === 204;
    return response.status === 200 && /^ip=.+$/m.test(await response.text());
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function createNetworkMonitor({ isOnline, check = url => probe(url, globalThis.fetch) }) {
  let pending;
  const status = () => isOnline() ? 'online' : 'offline';

  function refresh() {
    if (pending) return pending;
    if (!isOnline()) return Promise.resolve('offline');
    const safeCheck = url => Promise.resolve().then(() => check(url)).catch(() => false);
    pending = (async () => {
      let reachable = await safeCheck('https://www.google.com/generate_204');
      if (!reachable && isOnline())
        reachable = await safeCheck('https://www.cloudflare.com/cdn-cgi/trace');
      return !isOnline() ? 'offline' : reachable ? 'verified' : 'unreachable';
    })().finally(() => { pending = null; });
    return pending;
  }

  return { status, refresh };
}

module.exports = { createNetworkMonitor, probe };
