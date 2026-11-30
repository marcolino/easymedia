'use strict';

const fs = require('node:fs');
const path = require('node:path');

function mediaTool(name, options = {}) {
  if (!['ffmpeg', 'ffprobe'].includes(name)) throw new Error('Unknown media tool');
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const filename = name + (platform === 'win32' ? '.exe' : '');
  const resources = options.resourcesPath ?? process.resourcesPath;
  const root = options.root || path.join(__dirname, '..');
  const candidates = [
    ...(resources ? [path.join(resources, 'media-tools', filename)] : []),
    path.join(root, 'vendor', 'ffmpeg', `${platform}-${arch}`, filename)
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* Try the next location. */ }
  }
  return name;
}

module.exports = { mediaTool };
