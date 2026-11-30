'use strict';

const { discoverRaiPlay, resolveRaiPlay } = require('../src/stream-resolvers/raiplay');

async function main() {
  if (process.env.EASYMEDIA_EXPERIMENTAL_RAI !== '1') {
    throw new Error('Set EASYMEDIA_EXPERIMENTAL_RAI=1 to enable this experiment');
  }
  const inspectProtection = process.argv.includes('--protection');
  const resolve = inspectProtection || process.argv.includes('--hls');
  const catalogue = process.argv.includes('--catalogue');
  const channels = process.argv.slice(2).filter(arg => !['--hls', '--protection', '--catalogue'].includes(arg));
  if (catalogue && channels.length) throw new Error('Use --catalogue or explicit channels, not both');
  if (catalogue) {
    for (const station of require('../src/config/tvs.json')) {
      if (station.group === 'RAI') channels.push(new URL(station.url).pathname.split('/')[2]);
    }
  }
  for (const channel of channels.length ? channels : ['rai1', 'rai2', 'rai3', 'rainews24']) {
    try {
      if (!/^\w+$/.test(channel)) throw new Error('Invalid channel name');
      const result = await (resolve ? resolveRaiPlay : discoverRaiPlay)(`https://www.raiplay.it/dirette/${channel}`, { inspectProtection });
      if (inspectProtection) {
        console.log(`${channel}: ${result.protection}; license metadata: ${result.licensePresent}; playlists: ${result.playlistCount}; media playlists: ${result.mediaCount}; methods: ${result.methods.join(', ') || 'none observed'}; key formats: ${result.keyFormats.join(', ') || 'none observed'}; classification: ${result.classifications.join(', ') || 'none observed'}`);
        continue;
      }
      console.log(resolve ? `${channel}: HLS found (${result.playlistHost}), resolutions: ${result.resolutions.join(', ') || 'not advertised'}, separate audio: ${result.separateAudio}` : `${channel}: metadata found (${result.contentHost})`);
    } catch (error) {
      console.error(`${channel}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
