const fs = require('node:fs/promises');
const path = require('node:path');

// Count only known recording files on the destination filesystem. No directory
// recursion: unrelated files in the recording folder belong to other usage.
async function recordingDiskUsage(state, io = fs) {
  let folder = path.resolve(state.folder);
  let destination;
  for (;;) {
    try { destination = await io.stat(folder); break; }
    catch (error) {
      const parent = path.dirname(folder);
      if (error.code !== 'ENOENT' || parent === folder) throw error;
      folder = parent;
    }
  }
  const disk = await io.statfs(folder);
  const total = disk.blocks * disk.bsize;
  if (!Number.isFinite(total) || total <= 0) throw Error('Disk usage unavailable');
  const available = Math.max(0, Math.min(total, disk.bavail * disk.bsize));
  const files = new Set();
  for (const entry of state.entries) {
    if (entry.file) {
      files.add(entry.file);
      if (/\.ts$/i.test(entry.file)) files.add(entry.file + '.mp4');
    }
    for (const segment of entry.segments || []) if (!segment.removedAfterJoin) files.add(segment.file);
    for (const file of entry.unusableSegments || []) files.add(file);
  }
  const seen = new Set();
  let recordings = 0;
  for (const file of files) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) continue;
    if (process.platform === 'win32' && path.parse(file).root.toLowerCase() !== path.parse(folder).root.toLowerCase()) continue;
    try {
      const stat = await io.lstat(file);
      if (!stat.isFile() || stat.dev !== destination.dev) continue;
      const key = stat.ino ? `${stat.dev}:${stat.ino}` : path.resolve(file);
      if (seen.has(key)) continue;
      seen.add(key);
      recordings += process.platform !== 'win32' && Number.isFinite(stat.blocks) && stat.blocks >= 0 ? stat.blocks * 512 : stat.size;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  recordings = Math.max(0, Math.min(total - available, recordings));
  return { total, recordings, available, other: total - available - recordings };
}

module.exports = { recordingDiskUsage };
