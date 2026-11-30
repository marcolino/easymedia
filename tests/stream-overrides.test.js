const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTVCatalogue } = require('../src/tv-catalogue');

test('factory stream overrides persist and reset without changing identity', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-overrides-'));
  try {
    const app = { getPath: () => dir };
    const original = { id: 'rai1', name: 'Rai 1', number: 1, logo: 'rai.png', directUrl: 'https://example.com/a', url: 'https://example.com/web' };
    let catalogue = createTVCatalogue(app, [original]);
    catalogue.save({ ...original, name: 'changed', directUrl: 'https://example.com/b', alternativeUrls: ['https://example.com/c'] }, original.id);
    catalogue = createTVCatalogue(app, [original]);
    assert.equal(catalogue.channels[0].name, original.name);
    assert.equal(catalogue.channels[0].directUrl, 'https://example.com/b');
    assert.deepEqual(catalogue.channels[0].alternativeUrls, ['https://example.com/c']);
    assert.throws(() => catalogue.remove(original.id));
    catalogue.resetStream(original.id);
    assert.deepEqual(createTVCatalogue(app, [original]).channels[0], original);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
