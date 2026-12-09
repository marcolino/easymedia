const test = require('node:test');
const assert = require('node:assert/strict');
const { remoteDirectionTarget, restoreGuideProgramme } = require('../src/renderer/remote-navigation');

test('directional focus uses spatial position, not a fixed number of columns', () => {
  const origin = { x: 100, y: 100 };
  const candidates = [{x: 150,y: 200}, {x: 100,y: 240}, {x: 30,y: 100}, {x: 230,y: 100}, {x: 100,y: 20}];
  assert.equal(remoteDirectionTarget(origin, candidates, 'ArrowDown'), 1);
  assert.equal(remoteDirectionTarget(origin, candidates, 'ArrowLeft'), 2);
  assert.equal(remoteDirectionTarget(origin, candidates, 'ArrowRight'), 3);
  assert.equal(remoteDirectionTarget(origin, candidates, 'ArrowUp'), 4);
});

test('directional focus does not wrap to a control in the opposite direction', () => {
  assert.equal(remoteDirectionTarget({ x: 0, y: 0 }, [{x: 20, y: 20}], 'ArrowLeft'), -1);
  assert.equal(remoteDirectionTarget({ x: 0, y: 0 }, [], 'ArrowDown'), -1);
});

test('guide restores selection rather than jumping to the current programme', () => {
  const cells = [{ key: 'la7:0:100', p: { start: 0, stop: 100 } }, { key: 'la7:100:200', p: { start: 100, stop: 200 } }];
  assert.equal(restoreGuideProgramme(cells, 'la7:0:100', 150), cells[0]);
  assert.equal(restoreGuideProgramme(cells, 'la7:0:90', 150), cells[0]);
  assert.equal(restoreGuideProgramme(cells, 'missing:0:100', 150), cells[1]);
  assert.equal(restoreGuideProgramme([], null, 150), undefined);
});
