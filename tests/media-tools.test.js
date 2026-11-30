'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mediaTool } = require('../src/media-tools');

test('media tools prefer packaged then development then PATH', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'media-tools-'));
  try {
    const resourcesPath = path.join(root, 'resources');
    const options = { root, resourcesPath, platform: 'linux', arch: 'x64' };
    assert.equal(mediaTool('ffmpeg', options), 'ffmpeg');
    const local = path.join(root, 'vendor/ffmpeg/linux-x64/ffmpeg');
    fs.mkdirSync(path.dirname(local), { recursive: true });
    fs.writeFileSync(local, '', { mode: 0o755 });
    assert.equal(mediaTool('ffmpeg', options), local);
    const packaged = path.join(resourcesPath, 'media-tools/ffmpeg');
    fs.mkdirSync(path.dirname(packaged), { recursive: true });
    fs.writeFileSync(packaged, '', { mode: 0o755 });
    assert.equal(mediaTool('ffmpeg', options), packaged);
    assert.equal(mediaTool('ffprobe', options), 'ffprobe');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
