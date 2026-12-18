import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGeometries, countLineSegments, countTextures } from './meshStats.ts';

// A flat square made of two triangles = one quad.
const quad = { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], index: [0, 1, 2, 0, 2, 3] };

test('two flat triangles are one quad', () => {
  const r = analyzeGeometries([quad]);
  assert.equal(r.renderTriangles, 2);
  assert.equal(r.quadFaces, 1);
  assert.equal(r.triangleFaces, 0);
  assert.equal(r.vertices, 4);
  assert.equal(r.edges, 4);
});

test('a lone triangle stays a triangle', () => {
  const r = analyzeGeometries([{ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] }]);
  assert.equal(r.triangleFaces, 1);
  assert.equal(r.edges, 3);
});

test('a flat fan of five triangles around a point is one N-gon with 5 sides', () => {
  const pts = [0, 0, 0];
  for (let i = 0; i < 5; i++) pts.push(Math.cos((i * 2 * Math.PI) / 5), Math.sin((i * 2 * Math.PI) / 5), 0);
  const index: number[] = [];
  for (let i = 0; i < 5; i++) index.push(0, 1 + i, 1 + ((i + 1) % 5));
  const r = analyzeGeometries([{ positions: pts, index }]);
  assert.equal(r.ngonFaces, 1);
  assert.equal(r.largestNgon, 5);
  assert.equal(r.edges, 5);
});

test('a cube built from 12 triangles is 6 quads with 12 edges and 8 vertices', () => {
  const p = [0,0,0, 1,0,0, 1,1,0, 0,1,0, 0,0,1, 1,0,1, 1,1,1, 0,1,1];
  const index = [0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7];
  const r = analyzeGeometries([{ positions: p, index }]);
  assert.equal(r.quadFaces, 6);
  assert.equal(r.edges, 12);
  assert.equal(r.vertices, 8);
});

test('instances multiply the counts', () => {
  const r = analyzeGeometries([{ ...quad, instances: 3 }]);
  assert.equal(r.quadFaces, 3);
  assert.equal(r.renderTriangles, 6);
});

test('texture and line counting', () => {
  const t = { isTexture: true, uuid: 'a' };
  assert.equal(countTextures([{ map: t, normalMap: t }, { roughnessMap: { isTexture: true, uuid: 'b' } }, null]), 2);
  const seg = { isLineSegments: true, geometry: { attributes: { position: { count: 8 } } } };
  const line = { isLine: true, geometry: { attributes: { position: { count: 5 } } } };
  assert.equal(countLineSegments([seg, line]), 4 + 4);
});
