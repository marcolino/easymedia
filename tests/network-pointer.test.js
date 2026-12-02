const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createNetworkMonitor, probe } = require('../src/network-monitor');
const { createPointerFilter } = require('../src/renderer/pointer-filter');

test('network status reads never probe; manual checks coalesce and fall back only on failure', async () => {
  let online = false, reachable = false;
  const calls = [];
  const monitor = createNetworkMonitor({ isOnline: () => online, check: async url => { calls.push(url); return reachable; } });
  assert.equal(monitor.status(), 'offline');
  assert.equal(await monitor.refresh(), 'offline');
  online = true;
  assert.equal(monitor.status(), 'online');
  assert.equal(calls.length, 0);
  const first = monitor.refresh();
  assert.equal(first, monitor.refresh());
  assert.equal(await first, 'unreachable');
  assert.equal(calls.length, 2);
  reachable = true;
  assert.equal(await monitor.refresh(), 'verified');
  assert.equal(calls.length, 3);
});

test('manual verification handles endpoint failure and disconnection during a probe', async () => {
  let online = true;
  const monitor = createNetworkMonitor({ isOnline: () => online, check: async url => {
    if (url.includes('google')) throw Error('unreachable');
    return true;
  } });
  assert.equal(await monitor.refresh(), 'verified');
  const disconnected = createNetworkMonitor({ isOnline: () => online, check: async () => { online = false; return true; } });
  assert.equal(await disconnected.refresh(), 'offline');
});

test('pointer filter ignores jitter, accepts cumulative displacement and clicks', () => {
  const accept = createPointerFilter();
  const move = (x, y) => ({ type: 'pointermove', screenX: x, screenY: y });
  assert.equal(accept(move(100, 100), false), true);
  assert.equal(accept(move(104, 100), true), false);
  assert.equal(accept(move(111, 100), true), false);
  assert.equal(accept(move(112, 100), true), true);
  assert.equal(accept({ type: 'pointerdown' }, true), true);
  assert.equal(accept({ type: 'wheel' }, true), true);
});


test('manual probe uses GET and rejects unexpected portal responses', async () => {
  const google = 'https://www.google.com/generate_204';
  const cloudflare = 'https://www.cloudflare.com/cdn-cgi/trace';
  assert.equal(await probe(google, async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    return { status: 204 };
  }), true);
  assert.equal(await probe(google, async () => ({ status: 200 })), false);
  assert.equal(await probe(cloudflare, async () => ({ status: 200, text: async () => 'ip=192.0.2.1\n' })), true);
  assert.equal(await probe(cloudflare, async () => ({ status: 200, text: async () => '<html>Login</html>' })), false);
  assert.equal(await probe(google, async () => { throw Error('offline'); }), false);
});
