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
