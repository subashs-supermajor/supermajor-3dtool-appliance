import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArPageUrl } from './sceneViewer.ts';

const FILE = 'https://files.example/a/default.glb';
const hashOf = (url: string) => new URLSearchParams(new URL(url).hash.slice(1));

test('the AR page gets every variant after the #, not in the request address', () => {
  const url = buildArPageUrl(FILE, {
    title: 'Fridge',
    activeVariantId: 'c2',
    variants: [
      { id: 'c1', label: 'White & "grey"', file: FILE, hex: '#ffffff' },
      { id: 'c2', label: 'Black', file: 'https://files.example/a/variants/c2.glb', image: 'https://files.example/c2.png', hidden: ['Handle #2'] },
    ],
  });
  assert.equal(new URL(url).searchParams.get('file'), FILE);
  assert.equal(new URL(url).searchParams.has('v'), false);
  assert.equal(hashOf(url).get('a'), 'c2');
  assert.deepEqual(JSON.parse(hashOf(url).get('v')!), [
    { i: 'c1', l: 'White & "grey"', f: FILE, c: '#ffffff' },
    { i: 'c2', l: 'Black', f: 'https://files.example/a/variants/c2.glb', p: 'https://files.example/c2.png', h: ['Handle #2'] },
  ]);
});

test('the AR page is told where the model goes', () => {
  const surface = (placement?: 'Floor' | 'Table' | 'Wall' | 'Ceiling') => new URL(buildArPageUrl(FILE, { placement })).searchParams.get('s');
  assert.deepEqual([surface(), surface('Floor'), surface('Table'), surface('Wall'), surface('Ceiling')], [null, null, 'table', 'wall', 'ceiling']);
  assert.equal(new URL(buildArPageUrl(FILE, { placement: 'Wall', high: true })).searchParams.get('up'), '1');
  assert.equal(new URL(buildArPageUrl(FILE, { placement: 'Wall' })).searchParams.has('up'), false);
});

test('variants a phone cannot download are left out', () => {
  const url = buildArPageUrl(FILE, {
    variants: [
      { id: 'c1', label: 'One', file: FILE, image: 'data:image/png;base64,AAAA' },
      { id: 'c2', label: 'Two', file: 'blob:https://site.example/1' },
      { id: 'c3', label: 'Three', file: '' },
    ],
  });
  assert.deepEqual(JSON.parse(hashOf(url).get('v')!), [{ i: 'c1', l: 'One', f: FILE }]);
  assert.equal(new URL(buildArPageUrl(FILE)).hash, '');
});
