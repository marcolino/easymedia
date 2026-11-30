'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { refresh } = require('./epg');

function normalize(name) {
  return String(name || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveChannel(guide, station, channelMap = {}) {
  if (!station || station.service || !guide) return null;
  const explicit = channelMap[station.id];
  if (explicit && guide.channels.some(c => c.id === explicit)) return explicit;
  const name = normalize(station.name);
  if (!name) return null;
  const matches = guide.channels.filter(c => c.names.some(n => normalize(n.text) === name));
  return matches.length === 1 ? matches[0].id : null;
}

function createEPGService(profile, config, options = {}) {
  const sources = [{ id: 'primary', url: config.url, channelMap: config.channelMap },
    ...(config.providers || [])];
  const ids = new Set();
  for (const source of sources) {
    if (!/^[a-zA-Z0-9_-]+$/.test(source.id || '') || ids.has(source.id)) {
      throw new Error('Invalid or duplicate EPG provider ID');
    }
    ids.add(source.id);
  }
  const states = sources.map(source => ({
    source,
    cachePath: path.join(profile, source.id === 'primary' ? 'epg-cache.json' : `epg-cache-${source.id}.json`),
    guide: null,
    error: null
  }));
  const interval = (config.refreshHours || 6) * 3600000;
  let pending = null;
  let timer = null;
  let stopped = false;

  function status() {
    const providers = states.map(({ source, guide, error }) => ({
      id: source.id,
      fetchedAt: guide?.fetchedAt || null,
      channels: guide?.channels.length || 0,
      programmes: guide?.programmes.length || 0,
      error
    }));
    return {
      fetchedAt: Math.max(0, ...providers.map(p => p.fetchedAt || 0)) || null,
      channels: providers.reduce((sum, p) => sum + p.channels, 0),
      programmes: providers.reduce((sum, p) => sum + p.programmes, 0),
      refreshing: !!pending,
      error: providers.find(p => p.error)?.error || null,
      providers
    };
  }

  async function update() {
    if (stopped || !states.some(s => s.source.url)) return status();
    if (pending) return pending;
    pending = Promise.all(states.map(async state => {
      if (!state.source.url) return;
      try {
        state.guide = await refresh({ url: state.source.url, cachePath: state.cachePath, fetchImpl: options.fetchImpl });
        state.error = null;
      } catch (e) {
        state.error = state.source.id === 'primary' && states.length === 1 ? e.message : 'EPG refresh failed';
      }
    })).then(() => {
      pending = null;
      return status();
    });
    return pending;
  }

  async function start() {
    await Promise.all(states.map(async state => {
      try {
        const cached = JSON.parse(await fs.readFile(state.cachePath, 'utf8'));
        if (!state.guide && cached.version === 1 && Number.isFinite(cached.fetchedAt) && Array.isArray(cached.channels) && Array.isArray(cached.programmes)) state.guide = cached;
      } catch { /* Missing or unreadable cache is non-fatal. */ }
    }));
    if (stopped || !states.some(s => s.source.url) || timer) return;
    if (states.some(s => s.source.url && (!s.guide || Date.now() - s.guide.fetchedAt >= interval))) void update();
    timer = setInterval(() => void update(), interval);
    timer.unref?.();
  }

  function stop() {
    stopped = true;
    clearInterval(timer);
  }

  // Prefer one provider's schedule per station; never mix overlapping broadcasts.
  function entries(station, now) {
    let historical = null;
    for (const { source, guide } of states) {
      const id = resolveChannel(guide, station, source.channelMap);
      if (!id) continue;
      const rows = guide.programmes.filter(p => p.channel === id).sort((a, b) => a.start - b.start);
      if (rows.some(p => p.stop > now)) return rows;
      if (rows.length && !historical) historical = rows;
    }
    return historical || [];
  }

  function programmes(station, now = Date.now()) {
    const rows = entries(station, now);
    return {
      current: rows.find(p => p.start <= now && now < p.stop) || null,
      next: rows.find(p => p.start > now) || null
    };
  }

  function schedule(stations) {
    const now = Date.now();
    const rows = stations.filter(s => !s.service).map(s => {
      return { id: s.id, name: s.name, number: s.number,
        programmes: entries(s, now) };
    }).sort((a,b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.name.localeCompare(b.name));
    const end = rows.reduce((max,r) => r.programmes.reduce((m,p) => Math.max(m,p.stop),max),Date.now());
    return { rows, end };
  }

  return { start, stop, update, status, programmes, schedule };
}

module.exports = { createEPGService, resolveChannel };
