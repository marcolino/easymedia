'use strict';

const fs = require('node:fs');
const path = require('node:path');

function createScheduler(profile, now = Date.now) {
  const file = path.join(profile, 'scheduled-viewing.json');
  let entries = [];
  try {
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(entries)) entries = [];
  }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  function save(next) {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    entries = next;
  }

  function list() {
    return entries.filter(e => e.start > now()).sort((a, b) => a.start - b.start);
  }

  function add(entry) {
    if (!Number.isFinite(entry.start) || entry.start <= now() || entry.stop <= entry.start)
      throw Error('Invalid programme');
    if (entries.some(e => e.id === entry.id)) return list();
    if (list().some(e => e.start < entry.stop && entry.start < e.stop))
      throw Error('Overlapping scheduled viewing');
    save([...list(), entry]);
    return list();
  }

  function remove(id) {
    save(entries.filter(e => e.id !== id));
    return list();
  }

  function due() {
    const time = now();
    const expired = entries.filter(e => e.start <= time);
    if (expired.length) save(entries.filter(e => e.start > time));
    return expired.filter(e => time - e.start <= 60000).sort((a, b) => a.start - b.start);
  }

  return { list, add, remove, due };
}

module.exports = { createScheduler };
