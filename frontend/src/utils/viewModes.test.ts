import test from 'node:test';
import assert from 'node:assert/strict';
import { linkViewModes } from './viewModes.ts';

const cfg = (wireframe: boolean, xray: boolean) => ({ scene: { wireframe, xray, ground: true } }) as any;
const flags = (c: any) => [!!c.scene.wireframe, !!c.scene.xray];

test('wireframe on turns X-ray off', () => {
  assert.deepEqual(flags(linkViewModes(cfg(false, true), cfg(true, true))), [true, false]);
});
test('wireframe off leaves X-ray off', () => {
  assert.deepEqual(flags(linkViewModes(cfg(true, false), cfg(false, false))), [false, false]);
});
test('X-ray on turns wireframe off', () => {
  assert.deepEqual(flags(linkViewModes(cfg(true, false), cfg(true, true))), [false, true]);
});
test('X-ray off alone leaves wireframe alone', () => {
  assert.deepEqual(flags(linkViewModes(cfg(false, true), cfg(false, false))), [false, false]);
});
test('other settings do not change either', () => {
  const next = { scene: { wireframe: false, xray: false, ground: false } } as any;
  assert.equal(linkViewModes(cfg(false, false), next), next);
});
test('both changed together is kept as given', () => {
  const next = cfg(true, true);
  assert.equal(linkViewModes(cfg(false, false), next), next);
});
