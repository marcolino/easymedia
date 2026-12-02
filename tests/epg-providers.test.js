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

test('named preferred provider preserves legacy cache and throttles downloads', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'epg-open8-'));
  let calls = 0;
  const service = createEPGService(profile, {
    ...config, name: 'EPGShare01', preferredProvider: 'open8',
    providers: [{ id: 'open8', name: 'Open-EPG Italy 8', url: 'https://example.org/open8', refreshHours: 24 }]
  }, { fetchImpl: async url => {
    if (url.endsWith('open8')) {
      calls++;
      return new Response(xml('Rai 1', 'Preferred'));
    }
    return new Response(xml('Rai 2', 'Fallback'));
  } });
  try {
    await service.update();
    await service.update();
    assert.equal(calls, 1);
    assert.equal(service.programmes({ name: 'Rai 1' }).next.epgProvider, 'Open-EPG Italy 8');
    assert.equal(service.programmes({ name: 'Rai 2' }).next.epgProvider, 'EPGShare01');
    await fs.access(path.join(profile, 'epg-cache.json'));
    await fs.access(path.join(profile, 'epg-cache-open8.json'));
  } finally {
    service.stop();
    await fs.rm(profile, { recursive: true, force: true });
  }
});

test('Italian identifier-style names resolve conservatively', () => {
  const { resolveChannel } = require('../src/epg-service');
  const channel = id => ({ id, names: [{ text: id }] });
  const guide = { channels: [channel('Rai Sport.it'), channel('Rai 1.it')] };
  assert.equal(resolveChannel(guide, { name: 'Rai Sport' }), 'Rai Sport.it');
  assert.equal(resolveChannel(guide, { name: 'Rai 1' }), 'Rai 1.it');
  guide.channels.push(channel('Rai1.it'));
  assert.equal(resolveChannel(guide, { name: 'Rai 1' }), null);
});

test('Open-EPG configuration maps Italia 1 to Italia Uno.it', () => {
  const { resolveChannel } = require('../src/epg-service');
  const config = require('../src/config/epg.json');
  const provider = config.providers.find(p => p.id === 'open8');
  const guide = { channels: ['Italia Uno.it', 'Mediaset Italia Due.it'].map(id => ({ id, names: [{ text: id }] })) };
  assert.equal(resolveChannel(guide, { id: 'italia1', name: 'Italia 1' }, provider.channelMap), 'Italia Uno.it');
});
