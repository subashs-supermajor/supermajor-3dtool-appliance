import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReadout, loadSeconds } from './inspectReadout.ts';

const geo = { vertices: 100, edges: 300, renderTriangles: 200, triangleFaces: 10, quadFaces: 5, ngonFaces: 2, largestNgon: 7, textures: 3, lines: 0 };

test('triangles over the budget warn and say the best count', () => {
  const r = buildReadout({ mb: 0.4, tris: 200042, materials: 2, drawCalls: 6, geometry: geo, budget: 120000, category: 'Furniture' });
  const t = r.geometry[0];
  assert.equal(t.status, 'warn');
  assert.match(t.tip, /120,000 or fewer/);
  assert.match(t.tip, /200,042/);
  assert.match(t.tip, /80,042 over/);
});

test('rows within limits pass', () => {
  const r = buildReadout({ mb: 0.4, tris: 1000, materials: 2, drawCalls: 6, geometry: geo, budget: 120000, category: 'x' });
  assert.ok(r.geometry.every((row) => row.status === 'pass' || row.key === 'lines'));
  assert.equal(r.geometry.find((x) => x.key === 'materials')!.status, 'pass');
});

test('too many materials, textures, big file, lines and n-gons warn', () => {
  const r = buildReadout({ mb: 12, tris: 10, materials: 14, drawCalls: 80, geometry: { ...geo, textures: 10, lines: 5 }, budget: 60000, category: 'x' });
  const by = (k: string) => [...r.geometry, ...r.shapes, ...r.delivery].find((x) => x.key === k)!;
  assert.equal(by('materials').status, 'warn');
  assert.equal(by('size').status, 'warn');
  assert.equal(by('textures').status, 'warn');
  assert.equal(by('lines').status, 'warn');
  assert.equal(by('ngons').status, 'warn');
  assert.match(by('ngons').tip, /7 sides/);
  assert.equal(by('calls').status, 'warn');
  assert.equal(by('load').status, 'fail'); // 12 MB is 8 s
});

test('a budget outside the best range warns', () => {
  const r = buildReadout({ mb: 1, tris: 1, materials: 1, geometry: geo, budget: 500000, category: 'x' });
  assert.equal(r.geometry.find((x) => x.key === 'budget')!.status, 'warn');
});

test('load time is size over 1.5 MB per second', () => {
  assert.equal(loadSeconds(3), 2);
  assert.equal(loadSeconds(0), 0);
});

test('before the geometry is counted rows show a placeholder', () => {
  const r = buildReadout({ mb: 1, tris: 1, materials: 1, budget: 1000, category: 'x' });
  assert.equal(r.shapes[1].value, '…');
});
