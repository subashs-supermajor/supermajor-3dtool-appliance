import { getThreeScene } from './explodeModel';
import { isNonModelMesh } from './sceneMeshFilter';

/** One object of the model (e.g. "Gate Latch 01") and the materials its parts use. */
export interface MaterialGroup {
  id: string;
  name: string;
  materials: string[];
}

/**
 * A raw name from the 3D file made easier to read: "gate_latch_01" becomes
 * "Gate latch 01", "doorPanel" becomes "Door panel". The original name is
 * still what the editor stores and matches on.
 */
export function readableName(raw: string): string {
  let text = (raw || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return raw || '';
  // ALL-CAPS names read better in sentence case.
  if (/[A-Z]{2}/.test(text) && text === text.toUpperCase()) text = text.toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Wrapper names exporters add, which say nothing about the object.
const GENERIC_NAME = /^(root ?node|node|object|empty|group|scene|sketchfab ?(model|scene)?|gltf ?scene|mesh|transform|null)\s*\d*$/i;
const isGeneric = (name: string) => !name || GENERIC_NAME.test(name.replace(/[_\-.]+/g, ' ').trim());

/** A readable name for an object: its own, or the first meaningful name inside a chain of wrappers. */
function objectName(node: any, hasParts: (n: any) => boolean): string {
  let n = node;
  for (let guard = 0; n && guard < 20; guard++) {
    if (!n.isMesh && !isGeneric(n.name)) break;
    const kids = (n.children || []).filter(hasParts);
    if (n.isMesh || kids.length !== 1) break;
    n = kids[0];
  }
  const name = n && !isGeneric(n.name) ? n.name : !isGeneric(node.name) ? node.name : '';
  // "..._MESH" is how some exporters mark geometry; it adds nothing to read.
  return name ? readableName(name.replace(/[_\s]*mesh$/i, '')) : '';
}

const meshMaterialNames = (mesh: any): string[] =>
  (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
    .map((m: any) => m?.name)
    .filter((n: any): n is string => typeof n === 'string' && n !== '');

/**
 * Groups the model's materials under its top-level objects, the way the file
 * is organised: the objects are the children of the node that holds all of
 * the model's parts. Returns [] when grouping would not help (a single
 * object, or about one object per material), so the list stays flat.
 */
export function buildMaterialGroups(mv: any, materialNames: string[]): MaterialGroup[] {
  const scene = getThreeScene(mv);
  if (!scene || !materialNames.length) return [];

  const meshes: any[] = [];
  scene.traverse?.((o: any) => {
    if (o.isMesh && !isNonModelMesh(o)) meshes.push(o);
  });
  if (meshes.length < 2) return [];

  // The lowest node that holds every part of the model.
  const chain = (o: any) => {
    const out: any[] = [];
    for (let p = o; p; p = p.parent) out.unshift(p);
    return out;
  };
  let common = chain(meshes[0]);
  for (const m of meshes.slice(1)) {
    const c = chain(m);
    let i = 0;
    while (i < common.length && i < c.length && common[i] === c[i]) i++;
    common = common.slice(0, i);
  }
  const root = common[common.length - 1];
  if (!root) return [];

  const partSet = new Set(meshes);
  const hasParts = (n: any) => {
    let found = false;
    n.traverse?.((o: any) => {
      if (!found && partSet.has(o)) found = true;
    });
    return found;
  };

  const known = new Set(materialNames);
  const order = new Map(materialNames.map((n, i) => [n, i]));
  // How many parts of each object use each material.
  const objects: { id: string; name: string; uses: Map<string, number> }[] = [];
  (root.children || []).forEach((child: any, idx: number) => {
    const uses = new Map<string, number>();
    child.traverse?.((o: any) => {
      if (o.isMesh && !isNonModelMesh(o)) {
        meshMaterialNames(o).forEach((n) => known.has(n) && uses.set(n, (uses.get(n) || 0) + 1));
      }
    });
    if (!uses.size) return;
    objects.push({
      id: `${idx}:${child.name || ''}`,
      name: objectName(child, hasParts) || `Object ${objects.length + 1}`,
      uses,
    });
  });

  // A material used by several objects is listed once, under the object with
  // the most parts using it (the first such object on a tie).
  const home = new Map<string, number>();
  objects.forEach((obj, i) => {
    obj.uses.forEach((count, n) => {
      const cur = home.get(n);
      if (cur === undefined || count > (objects[cur].uses.get(n) || 0)) home.set(n, i);
    });
  });

  const groups: MaterialGroup[] = [];
  const placed = new Set<string>();
  objects.forEach((obj, i) => {
    const materials = Array.from(obj.uses.keys())
      .filter((n) => home.get(n) === i)
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    if (!materials.length) return;
    materials.forEach((n) => placed.add(n));
    groups.push({ id: obj.id, name: obj.name, materials });
  });

  // Materials no part uses (for example ones only a look of the file uses).
  const rest = materialNames.filter((n) => !placed.has(n));
  if (rest.length) groups.push({ id: 'other', name: 'Other materials', materials: rest });

  // Grouping only helps when objects hold several materials between them.
  if (groups.length < 2 || groups.length >= materialNames.length) return [];

  // Drop a leading word most objects share (often the product name, e.g.
  // "Alto kten ..."), so each name starts with what tells it apart.
  for (let pass = 0; pass < 2; pass++) {
    const firsts = new Map<string, number>();
    groups.forEach((g) => {
      const w = g.name.split(' ');
      if (w.length > 1) firsts.set(w[0].toLowerCase(), (firsts.get(w[0].toLowerCase()) || 0) + 1);
    });
    const [word, count] = Array.from(firsts.entries()).sort((a, b) => b[1] - a[1])[0] || ['', 0];
    if (!word || count < groups.length * 0.6) break;
    groups.forEach((g) => {
      const w = g.name.split(' ');
      if (w.length > 1 && w[0].toLowerCase() === word) {
        const rest = w.slice(1).join(' ');
        g.name = rest.charAt(0).toUpperCase() + rest.slice(1);
      }
    });
  }
  return groups;
}
