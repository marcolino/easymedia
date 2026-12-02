'use strict';

// Read existing caches only: no downloads or profile changes.
const fs = require('node:fs');
const path = require('node:path');
const { createEPGService, resolveChannel } = require('../src/epg-service');
const config = require('../src/config/epg.json');
const originals = require('../src/config/tvs.json');
const profile = process.argv[2];
if (!profile) {
  console.error('Usage: node scripts/epg-audit.js PROFILE_DIRECTORY');
  process.exit(1);
}

async function main() {
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'tv-catalogue.json'), 'utf8'));
  const stations = originals.map(s => ({ ...s, ...saved.find(c => c.id === s.id) }));
  stations.push(...saved.filter(s => s.id.startsWith('custom-')));
  const offline = { ...config, url: null, providers: config.providers.map(p => ({ ...p, url: null })) };
  const service = createEPGService(profile, offline);
  try {
    await service.start();
    const preferred = config.providers.find(p => p.id === config.preferredProvider);
    const guide = JSON.parse(fs.readFileSync(path.join(profile, `epg-cache-${preferred.id}.json`), 'utf8'));
    console.table(service.schedule(stations).rows.map(row => ({
      channel: row.name,
      id: row.id,
      aliases: row.aliases?.length || 1,
      preferredId: resolveChannel(guide, row, preferred.channelMap) || '-',
      provider: row.programmes[0]?.epgProvider || '-',
      programmes: row.programmes.length
    })));
  } finally {
    service.stop();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
