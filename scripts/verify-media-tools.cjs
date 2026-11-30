'use strict';

const fs = require('node:fs');
const path = require('node:path');

module.exports = async function verifyMediaTools(context) {
  const platform = context.electronPlatformName;
  const arch = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' }[context.arch];
  const folder = path.join(context.packager.projectDir, 'vendor', 'ffmpeg', `${platform}-${arch}`);
  const suffix = platform === 'win32' ? '.exe' : '';
  for (const name of [`ffmpeg${suffix}`, `ffprobe${suffix}`, 'COPYING.LGPLv2.1', 'ffmpeg-7.1.1.tar.xz', 'build-media-tools.sh']) {
    if (!fs.existsSync(path.join(folder, name))) {
      throw new Error(`Missing bundled media tool resource: ${name} in ${folder}. Build media tools for the target first.`);
    }
  }
};
