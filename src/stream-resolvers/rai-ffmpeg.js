'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { mediaTool } = require('../media-tools');

// H6d2: a trusted, local fixture only; never supplied by renderer IPC.
function prepareRaiRecordingFixture(input, options = {}) {
  if (process.env.EASYMEDIA_EXPERIMENTAL_RAI !== '1') {
    throw new Error('Experimental RAI recording is disabled');
  }
  if (typeof input !== 'string' || !path.isAbsolute(input) ||
      path.extname(input) !== '.m3u8' || !fs.statSync(input).isFile()) {
    throw new Error('Expected a local HLS fixture');
  }
  const executable = mediaTool('ffmpeg', options.mediaTools);
  if (!path.isAbsolute(executable)) throw new Error('Bundled FFmpeg unavailable');
  return { executable, input, inputArgs: ['-protocol_whitelist', 'file'] };
}

// H6d: offline integration only. No broadcaster URLs or credentials.
function runRaiFFmpegFixture(input, output, options = {}) {
  if (process.env.EASYMEDIA_EXPERIMENTAL_RAI !== '1') {
    throw new Error('Set EASYMEDIA_EXPERIMENTAL_RAI=1 to enable this experiment');
  }
  if (!path.isAbsolute(input) || !path.isAbsolute(output) ||
      path.extname(input) !== '.m3u8' || path.extname(output) !== '.mp4') {
    throw new Error('Expected absolute local HLS and MP4 paths');
  }
  if (fs.existsSync(output)) throw new Error('Output already exists');
  const executable = mediaTool('ffmpeg', options.mediaTools);
  if (!path.isAbsolute(executable)) {
    throw new Error('Bundled FFmpeg unavailable');
  }
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
      '-protocol_whitelist', 'file', '-i', input,
      '-t', '15', '-map', '0:v:0', '-map', '0:a:0?',
      '-c', 'copy', '-movflags', '+frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4', output
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let diagnostic = '';
    child.stderr.on('data', chunk => {
      diagnostic = (diagnostic + chunk.toString()).slice(-2000);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new Error(`FFmpeg fixture failed (${code}): ${diagnostic.trim()}`));
    });
  });
}

module.exports = { runRaiFFmpegFixture, prepareRaiRecordingFixture };
