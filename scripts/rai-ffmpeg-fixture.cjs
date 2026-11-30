'use strict';

const path = require('node:path');
const { runRaiFFmpegFixture } = require('../src/stream-resolvers/rai-ffmpeg');

async function main() {
  if (process.argv.length !== 4) {
    throw new Error('Usage: rai-ffmpeg-fixture.cjs LOCAL.m3u8 OUTPUT.mp4');
  }
  const [input, output] = process.argv.slice(2);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) {
    throw new Error('Remote inputs are not supported in H6d');
  }
  console.log(await runRaiFFmpegFixture(path.resolve(input), path.resolve(output)));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
