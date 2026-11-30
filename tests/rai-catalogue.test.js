'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTVCatalogue } = require('../src/tv-catalogue');
const { createPreferences } = require('../src/preferences');
const { resolveChannel } = require('../src/epg-service');
const transfer = require('../src/config-transfer');
const tv = require('../src/config/tvs.json');
const services = require('../src/config/services.json');
const radio = require('../src/config/radios.json');
const epg = require('../src/config/epg.json');
const originals = [...tv, ...services];
const rai = tv.filter(c => c.group === 'RAI');
const existing = ['rai1', 'rai2', 'rai3', 'rainews24'];
const added = ['raisport', 'rairadio2', 'rai4', 'rai5', 'raimovie', 'raipremium',
  'raistoria', 'italiana', 'raiyoyo', 'raigulp'];

function profile(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easymedia-h7-'));
  try { run(dir, { getPath: () => dir }); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('H7 includes all regular official RaiPlay channels with safe web defaults', () => {
  assert.deepEqual(rai.map(c => c.id).sort(), [...existing, ...added].sort());
  for (const station of rai) {
    assert.equal(station.url, `https://www.raiplay.it/dirette/${station.id}`);
    if (added.includes(station.id)) {
      assert.equal(station.directUrl, '');
      assert.equal(station.number, null);
      assert.equal(station.favorite, false);
    }
  }
});

test('H7 upgrade preserves preferences, custom numbers and stream overrides', () => profile((dir, app) => {
  const old = originals.filter(c => !added.includes(c.id));
  const before = createTVCatalogue(app, old);
  const custom = before.save({ name: 'Custom TV', number: 57, url: 'https://example.org/tv' });
  before.save({ url: 'https://www.raiplay.it/dirette/rai1', directUrl: 'https://example.org/override.m3u8' }, 'rai1');
  const prefs = createPreferences(app, before.channels, radio);
  const settings = prefs.get();
  settings.theme = 'dark';
  settings.tvPlayback.rai1 = 'web';
  prefs.update(settings);
  const after = createTVCatalogue(app, originals);
  const loaded = createPreferences(app, after.channels, radio).get();
  assert.equal(loaded.theme, 'dark');
  assert.equal(loaded.tvPlayback.rai1, 'web');
  assert.deepEqual(loaded.favorites, settings.favorites);
  assert.equal(after.channels.find(c => c.id === custom.id).number, 57);
  assert.equal(after.channels.find(c => c.id === 'rai1').directUrl, 'https://example.org/override.m3u8');
  assert.ok(added.every(id => loaded.groups.find(g => g.id === 'rai').stationIds.includes(id)));
  assert.doesNotThrow(() => transfer.validateConfig(transfer.exportConfig(dir, loaded), originals, radio));
}));

test('H7 EPG name matching is conservative and does not invent programme data', () => {
  for (const station of rai.filter(c => added.includes(c.id))) {
    const channel = { id: 'provider-' + station.id, names: [{ text: station.name }] };
    assert.equal(resolveChannel({ channels: [channel] }, station, epg.channelMap), channel.id);
    assert.equal(resolveChannel({ channels: [] }, station, epg.channelMap), null);
    assert.equal(resolveChannel({ channels: [channel, { ...channel, id: 'duplicate' }] }, station, epg.channelMap), null);
  }
});
