import test from 'node:test';
import assert from 'node:assert/strict';
import { splitRecent, MAX_RECENT_MODELS } from './recentModels.ts';

test('keeps the newest recent models, newest first', () => {
  const { keep, drop } = splitRecent([1, 5, 2, 6, 3, 4].map((addedAt) => ({ addedAt })));
  assert.equal(MAX_RECENT_MODELS, 4);
  assert.deepEqual(keep.map((e) => e.addedAt), [6, 5, 4, 3]);
  assert.deepEqual(drop.map((e) => e.addedAt), [2, 1]);
});

test('keeps everything when there are few recent models', () => {
  assert.deepEqual(splitRecent([{ addedAt: 1 }]), { keep: [{ addedAt: 1 }], drop: [] });
  assert.deepEqual(splitRecent([]), { keep: [], drop: [] });
});
