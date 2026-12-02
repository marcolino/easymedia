const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEPGService } = require('../src/epg-service');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
test('guide maps schedules, sorts channels and excludes services', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'guide-'));
  const now = Date.now();
  const p = {channel:'a',start:now,stop:now+1000,title:[{text:'News'}]};
  await fs.writeFile(path.join(dir,'epg-cache.json'),JSON.stringify({version:1,fetchedAt:now,channels:[{id:'a',names:[{text:'A'}]}],programmes:[p]}));
  const service = createEPGService(dir,{channelMap:{a:'a'}});
  try {
    await service.start();
    const result = service.schedule([{id:'b',name:'B',number:2},{id:'a',name:'A',number:1},{id:'s',name:'Service',service:true}]);
    assert.deepEqual(result.rows.map(r=>r.id),['a','b']);
    assert.deepEqual(result.rows[0].programmes,[p]);
    assert.deepEqual(result.rows[1].programmes,[]);
    assert.equal(result.end,p.stop);
  } finally { service.stop(); await fs.rm(dir,{recursive:true,force:true}); }
});

test('literal IPC handler names are unique', async () => {
  const source = await fs.readFile(path.join(__dirname,'../src/main.js'),'utf8');
  const names = [...source.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)].map(m=>m[1]);
  assert.equal(new Set(names).size,names.length);
});

test('guide groups equivalent custom and official channels without losing direct ID', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guide-duplicates-'));
  const service = createEPGService(dir, {});
  try {
    const stations = [
      { id: 'rai4', name: 'Rai 4', url: 'https://example.org/web' },
      { id: 'custom-1', name: 'Rai 4', number: 14, directUrl: 'https://example.org/live' },
      { id: 'other', name: 'Rai 4', number: 99 },
      { id: 'rai5', name: 'Rai 5' }
    ];
    const rows = service.schedule(stations).rows;
    assert.deepEqual(rows.map(r => r.id), ['custom-1', 'other', 'rai5']);
    assert.deepEqual(rows[0].aliases, ['rai4', 'custom-1']);
    assert.equal(rows[0].number, 14);
    assert.equal(stations.length, 4);
  } finally {
    service.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
