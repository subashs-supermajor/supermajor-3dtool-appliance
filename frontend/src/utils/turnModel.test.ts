import test from 'node:test';
import assert from 'node:assert/strict';
import { turnGlb } from './gltfPbrConverter.ts';
import { turnVector } from './turnHotspot.ts';

const glb = (json: object) => {
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(20 + body.length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, body.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.set(body, 20);
  return out.buffer;
};
const read = async (blob: Blob) => {
  const buf = await blob.arrayBuffer();
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, new DataView(buf).getUint32(12, true))));
};

test('turning a model wraps its roots once, and turns add up', async () => {
  const source = glb({ scenes: [{ nodes: [0, 1] }], nodes: [{ name: 'seat' }, { name: 'back' }] });
  const once = await turnGlb(source, 180);
  const a = await read(once!);
  assert.deepEqual(a.scenes[0].nodes, [2]);
  assert.deepEqual(a.nodes[2].children, [0, 1]);
  assert.ok(Math.abs(a.nodes[2].rotation[1] - 1) < 1e-9);

  const b = await read((await turnGlb(once!, 180))!);
  assert.equal(b.nodes.length, 3);
  assert.ok(Math.abs(b.nodes[2].rotation[1]) < 1e-9);
});

test('a file that is not a .glb is left alone', async () => {
  assert.equal(await turnGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}}').buffer, 180), null);
});

test('hotspot points turn with the model', () => {
  assert.equal(turnVector('1m 2m 3m', 180), '-1m 2m -3m');
  assert.equal(turnVector('1m 2m 0m', 90), '0m 2m -1m');
  assert.equal(turnVector('auto', 90), 'auto');
});
