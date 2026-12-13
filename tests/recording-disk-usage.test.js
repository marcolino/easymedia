const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { recordingDiskUsage } = require('../src/recording-disk-usage');

test('disk usage counts unique tracked files on the destination filesystem, including segments', async () => {
  const folder = path.resolve('recordings');
  const file = name => path.join(folder, name);
  const entries = [{ file: file('a.mp4'), segments: [{ file: file('a.mp4') }, { file: file('old.mp4'), removedAfterJoin: true }, { file: file('b.mp4') }], unusableSegments: [file('c.mp4'), file('missing.mp4')] }, { file: file('link.mp4') }, { file: file('other-device.mp4') }];
  const stats = {
    'a.mp4': [1, 1, 20], 'b.mp4': [1, 2, 10], 'c.mp4': [1, 3, 5], 'link.mp4': [1, 1, 20], 'other-device.mp4': [2, 4, 20]
  };
  const io = {
    stat: async () => ({ dev: 1 }),
    statfs: async () => ({ blocks: 100, bsize: 512, bavail: 30 }),
    lstat: async name => {
      const info = stats[path.basename(name)];
      if (!info) throw Object.assign(Error('Missing'), { code: 'ENOENT' });
      const [dev, ino, blocks] = info;
      return { dev, ino, blocks, size: blocks * 512, isFile: () => true };
    }
  };
  assert.deepEqual(await recordingDiskUsage({ folder, entries }, io), { total: 51200, available: 15360, recordings: 17920, other: 17920 });
});

test('disk usage does not create missing folders and clamps accounting to the total', async () => {
  const folder = path.resolve('recordings', 'missing');
  const io = {
    stat: async name => {
      if (name === folder) throw Object.assign(Error('Missing'), { code: 'ENOENT' });
      return { dev: 1 };
    },
    statfs: async name => {
      assert.equal(name, path.dirname(folder));
      return { blocks: 10, bsize: 100, bavail: 9 };
    },
    lstat: async () => ({ dev: 1, ino: 1, size: 200, isFile: () => true })
  };
  assert.deepEqual(await recordingDiskUsage({ folder, entries: [{ file: path.join(folder, 'a.mp4') }] }, io), { total: 1000, available: 900, recordings: 100, other: 0 });
});
