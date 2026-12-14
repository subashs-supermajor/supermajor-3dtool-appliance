import type { SelectionTarget } from '../types';

/** Names of every material currently selected (one, or several picked with Ctrl/Shift). */
export function selectedMaterialNames(target: SelectionTarget): string[] {
  if (target.t !== 'material' && target.t !== 'part') return [];
  if (target.ids && target.ids.length) return target.ids;
  return target.id ? [target.id] : [];
}

/**
 * The selection after a Ctrl/Cmd-click (toggle `name`) or Shift-click (add the
 * range from the last picked material to `name`, in `order`). Null when the
 * toggle leaves nothing selected.
 */
export function extendMaterialSelection(
  target: SelectionTarget,
  name: string,
  mode: 'toggle' | 'range',
  order: string[]
): SelectionTarget | null {
  const current = selectedMaterialNames(target);
  let next: string[];
  if (mode === 'range' && current.length) {
    const anchor = (target as { id?: string }).id || current[current.length - 1];
    const a = order.indexOf(anchor);
    const b = order.indexOf(name);
    const range = a >= 0 && b >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [name];
    next = Array.from(new Set([...current, ...range]));
  } else if (current.includes(name)) {
    next = current.filter((n) => n !== name);
  } else {
    next = [...current, name];
  }
  if (!next.length) return null;
  const id = next.includes(name) ? name : next[next.length - 1];
  return { t: 'material', id, ids: next, nonce: Date.now() };
}
