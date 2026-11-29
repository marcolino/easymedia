'use strict';

const { app, net } = require('electron');
const channels = require('../src/config/tvs.json');

async function check(channel) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await net.fetch(channel.directUrl, {
      signal: controller.signal,
      redirect: 'follow'
    });
    const reader = response.body?.getReader();
    let prefix = '';
    if (reader) {
      try {
        const { value } = await reader.read();
        prefix = Buffer.from(value || []).subarray(0, 4096).toString('utf8');
      } finally {
        await reader.cancel();
      }
    }
    return {
      channel: channel.id,
      status: response.status,
      redirected: response.redirected,
      contentType: response.headers.get('content-type'),
      hlsPlaylist: prefix.trimStart().startsWith('#EXTM3U')
    };
  } catch (error) {
    return { channel: channel.id, error: error.name };
  } finally {
    clearTimeout(timer);
  }
}

app.whenReady().then(async () => {
  const ids = process.argv.slice(2);
  for (const id of ids.length ? ids : ['rai1', 'la7', 'tv8']) {
    const channel = channels.find(item => item.id === id);
    if (!channel?.directUrl || channel.service) {
      console.log(JSON.stringify({ channel: id, error: 'No direct URL' }));
      continue;
    }
    console.log(JSON.stringify(await check(channel)));
  }
  app.exit(0);
}).catch(() => app.exit(1));
