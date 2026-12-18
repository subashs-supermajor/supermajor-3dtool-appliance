import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify, editorPath, editorUrl, parseEditorSplat, resolveEditorSlugs, buildAliases } from './editorUrl.ts';

const projects = [
  { id: 'p2', name: 'Untitled Project', models: [{ id: 'm3', name: 'wooden_sofa' }] },
  { id: 'p1', name: 'Untitled Project', models: [{ id: 'm1', name: 'Chair.glb' }, { id: 'm2', name: 'Chair' }] },
  { id: 'p3', name: 'Shoes & Boots', models: [{ id: 'm9', name: '' }] },
];

test('slugify makes readable, address-safe names', () => {
  assert.equal(slugify('wooden_sofa'), 'wooden-sofa');
  assert.equal(slugify('Modern Chair.glb'), 'modern-chair');
  assert.equal(slugify('  Café  Table!! '), 'cafe-table');
  assert.equal(slugify('日本語'), '日本語');
  assert.equal(slugify('சோபா நாற்காலி'), 'சோபா-நாற்காலி');
  assert.equal(slugify('Ünïcode Straße'), 'unicode-straße');
  assert.equal(slugify('🙂 !!'), '');
});

test('addresses use names, and repeated names get a number in id order', () => {
  assert.equal(editorPath(projects, 'p1', 'm1'), '/projects/editor/untitled-project/chair');
  assert.equal(editorPath(projects, 'p1', 'm2'), '/projects/editor/untitled-project/chair-2');
  assert.equal(editorPath(projects, 'p2', 'm3'), '/projects/editor/untitled-project-2/wooden-sofa');
  assert.equal(editorPath(projects, 'p3', 'm9'), '/projects/editor/shoes-boots/m9');
});

test('an address resolves back to the same ids, and an id works in place of a name', () => {
  for (const [p, m] of [['p1', 'm1'], ['p1', 'm2'], ['p2', 'm3'], ['p3', 'm9']]) {
    const parsed = parseEditorSplat(editorPath(projects, p, m)!.replace('/projects/', ''))!;
    assert.deepEqual(resolveEditorSlugs(projects, parsed.projectSlug, parsed.modelSlug), { projectId: p, modelId: m });
  }
  assert.deepEqual(resolveEditorSlugs(projects, 'P2', 'M3'), { projectId: 'p2', modelId: 'm3' });
  assert.equal(resolveEditorSlugs(projects, 'nope', 'chair'), null);
  assert.equal(resolveEditorSlugs(projects, 'untitled-project', 'nope'), null);
});

test('unknown items fall back to the id address; bad paths do not parse', () => {
  assert.equal(editorUrl(projects, 'zz', 'm1'), '/projects?mode=editor&projectId=zz&modelId=m1');
  assert.equal(parseEditorSplat('editor/a'), null);
  assert.equal(parseEditorSplat('x/a/b'), null);
  assert.equal(parseEditorSplat(undefined), null);
});

test('non-Latin names make readable addresses that resolve back', () => {
  const list = [{ id: 'p5', name: 'ソファ', models: [{ id: 'm5', name: 'சோபா' }] }];
  const path = editorPath(list, 'p5', 'm5')!;
  assert.equal(path, '/projects/editor/ソファ/சோபா');
  const parsed = parseEditorSplat(path.replace('/projects/', ''))!;
  assert.deepEqual(resolveEditorSlugs(list, parsed.projectSlug, parsed.modelSlug), { projectId: 'p5', modelId: 'm5' });
});

test('an address from before a rename still opens the item', () => {
  const before = [{ id: 'p1', name: 'Sofa', models: [{ id: 'm1', name: 'Sofa' }] }];
  let aliases = buildAliases(before);
  const after = [{ id: 'p1', name: 'Wooden Sofa', models: [{ id: 'm1', name: 'Wooden Sofa' }] }];
  assert.equal(resolveEditorSlugs(after, 'sofa', 'sofa'), null); // without the list it is lost
  aliases = buildAliases(after, aliases);
  assert.deepEqual(resolveEditorSlugs(after, 'sofa', 'sofa', aliases), { projectId: 'p1', modelId: 'm1' });
  assert.deepEqual(resolveEditorSlugs(after, 'wooden-sofa', 'wooden-sofa', aliases), { projectId: 'p1', modelId: 'm1' });
});

test('numbers that shift after a delete keep working, and a current name wins over an old one', () => {
  const two = [
    { id: 'p1', name: 'Chair', models: [{ id: 'm1', name: 'a' }] },
    { id: 'p2', name: 'Chair', models: [{ id: 'm2', name: 'a' }] },
  ];
  let aliases = buildAliases(two);
  const one = [two[1]]; // the first one was deleted: p2 is now plain "chair"
  aliases = buildAliases(one, aliases);
  assert.deepEqual(resolveEditorSlugs(one, 'chair-2', 'a', aliases), { projectId: 'p2', modelId: 'm2' });
  // a new project takes the old name: it wins, the old item is only found by its other names
  const taken = [...one, { id: 'p9', name: 'Chair-2', models: [{ id: 'm9', name: 'a' }] }];
  aliases = buildAliases(taken, aliases);
  assert.equal(resolveEditorSlugs(taken, 'chair-2', 'a', aliases)?.projectId, 'p9');
  // deleted items are dropped from the list
  assert.equal(Object.values(buildAliases([], aliases).projects).length, 0);
});
