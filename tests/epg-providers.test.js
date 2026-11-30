'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createEPGService } = require('../src/epg-service');

function xml(name, title, year = 2099) {
  return `<tv><channel id="shared"><display-name>${name}</display-name></channel><programme channel="shared" start="${year}0101000000 +0000" stop="${year}0101010000 +0000"><title>${title}</title></programme></tv>`;
}

const config = {
  url: 'https://example.org/primary',
  providers: [{ id: 'backup', url: 'https://example.org/backup' }]
};

test('H8a provider fallback, isolated IDs, offline cache and refresh failure', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'epg-providers-'));
  let offline = false;
  let calls = 0;
  const service = createEPGService(profile, config, { fetchImpl: async url => {
    calls++;
    if (offline) throw Error('offline');
    return new Response(url.endsWith('primary') ? xml('Rai 1', 'Primary') : xml('Rai 2', 'Backup'));
  } });
  const cached = createEPGService(profile, config, { fetchImpl: async () => { throw Error('offline'); } });
  try {
    await Promise.all([service.update(), service.update()]);
    assert.equal(calls, 2);
    const stations = [{ id: 'rai1', name: 'Rai 1' }, { id: 'rai2', name: 'Rai 2' }];
    const titles = s => s.schedule(stations).rows.map(r => r.programmes[0].title[0].text);
    assert.deepEqual(titles(service), ['Primary', 'Backup']);
    offline = true;
    await service.update();
    assert.deepEqual(titles(service), ['Primary', 'Backup']);
    await cached.start();
    assert.deepEqual(titles(cached), ['Primary', 'Backup']);
    assert.equal(cached.status().providers.length, 2);
  } finally {
    service.stop();
    cached.stop();
    await fs.rm(profile, { recursive: true, force: true });
  }
});

test('H8a prefers primary coverage and falls back when primary expires', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'epg-priority-'));
  let year = 2099;
  const service = createEPGService(profile, config, { fetchImpl: async url => new Response(url.endsWith('primary') ? xml('Rai 1', 'Primary', year) : xml('Rai 1', 'Backup')) });
  try {
    const station = { name: 'Rai 1' };
    await service.update();
    assert.equal(service.programmes(station).next.title[0].text, 'Primary');
    year = 2000;
    await service.update();
    assert.equal(service.programmes(station).next.title[0].text, 'Backup');
    assert.throws(() => createEPGService(profile, { ...config, providers: [{ id: '../bad', url: 'https://example.org' }] }), /provider ID/);
  } finally {
    service.stop();
    await fs.rm(profile, { recursive: true, force: true });
  }
});
