import * as THREE from 'three';
import { isNonModelMesh as isNonModelMeshShared } from './sceneMeshFilter';

/**
 * Standard exploded view displacement multiplier.
 * maxDisplacement = maxModelDimension * EXPLODE_DISTANCE_FACTOR.
 */
export const EXPLODE_DISTANCE_FACTOR = 0.75;

/**
 * State captured once per mesh when the model is loaded.
 * All subsequent slider updates and animation frames operate
 * strictly relative to originalPosition with zero cumulative drift.
 */
export interface PartExplodeState {
  originalPosition: THREE.Vector3;
  localDirection: THREE.Vector3;
  worldDirection: THREE.Vector3;
  bounds: THREE.Box3;
  center: THREE.Vector3;
  size: THREE.Vector3;
  scaleFactor: number;
  groupName?: string;
  /** Rotation at 0% and at 100% (lying on its flattest side), parent space. */
  originalQuaternion?: THREE.Quaternion;
  targetQuaternion?: THREE.Quaternion;
  /** Meshes with the same key move (and are lifted) as one piece. */
  pieceKey?: unknown;
}

/**
 * A mesh that holds several separate pieces (a whole scooter body exported as
 * one mesh) is shown as those pieces while exploded, so they can come apart.
 */
interface SplitRecord {
  original: any;
  pieces: any[];
  /** Pieces shown in place of the original. */
  active: boolean;
  /** Whether the part should be visible at all (part hiding). */
  wanted: boolean;
}

export interface ModelViewerExplodeCache {
  scene: any;
  sceneUuid: string;
  meshCount: number;
  maxModelDimension: number;
  modelCenter: THREE.Vector3;
  parts: Map<any, PartExplodeState>;
  splits: SplitRecord[];
  /** Floor (grid) height, in the model group's space. */
  floorLocal?: number;
  /** Middle of the parts at 100%, in the model group's (camera target) space. */
  layoutCenterLocal?: THREE.Vector3;
  /** Radius of a ball holding all the parts at 100%. */
  layoutRadius?: number;
  /** The assembled model and the laid-out parts at 100%, in the model group's space. */
  modelBoxLocal?: THREE.Box3;
  layoutBoxLocal?: THREE.Box3;
}

const splitRecords = new WeakMap<any, SplitRecord>();

/** Hide or show a model part, keeping its explode pieces in step with it. */
export function setPartVisible(mesh: any, visible: boolean) {
  const rec = splitRecords.get(mesh);
  if (!rec) {
    mesh.visible = visible;
    return;
  }
  rec.wanted = visible;
  showSplit(rec);
}

function showSplit(rec: SplitRecord) {
  rec.original.visible = rec.wanted && !rec.active;
  for (const p of rec.pieces) {
    p.visible = rec.wanted && rec.active;
    if (rec.active) p.material = rec.original.material; // follow material edits and variants
  }
}

/**
 * The material under a screen point, like model-viewer's materialFromPoint,
 * but also when the point is on an explode piece: model-viewer only knows the
 * meshes it loaded, so a piece answers for its original mesh.
 */
export function materialAtPoint(modelViewer: any, clientX: number, clientY: number): any | null {
  try {
    // model-viewer 4.0.0 throws (instead of returning null) for a mesh it didn't load.
    const found = modelViewer?.materialFromPoint?.(clientX, clientY);
    if (found) return found;
  } catch {}
  const hit = partAtPoint(modelViewer, clientX, clientY);
  const name = (hit?.__explodePieceOf || hit)?.material?.name;
  if (!name) return null;
  return modelViewer.model?.materials?.find((m: any) => m.name === name) || null;
}

/**
 * The model mesh (or explode piece) under a screen point: the one drawn there,
 * skipping helpers. A highlight overlay answers for the part it covers.
 */
export function partAtPoint(modelViewer: any, clientX: number, clientY: number): any | null {
  try {
    const sym = Object.getOwnPropertySymbols(modelViewer).find((s) => s.description === 'scene');
    const ms = sym ? modelViewer[sym] : null;
    if (!ms?.hitFromPoint || !ms.getNDC) return null;
    let obj = ms.hitFromPoint(ms.getNDC(clientX, clientY))?.object;
    while (obj && (obj.__isMaterialHighlight || obj.name === '__material_highlight__')) obj = obj.parent;
    if (!obj?.isMesh || obj.name === '__supermajor_3d_grid__') return null;
    return obj;
  } catch {
    return null;
  }
}

const MAX_PIECES_PER_MESH = 32;

/**
 * Splits a mesh into its separate pieces (triangles that share no vertex),
 * welding vertices that sit on the same spot so UV seams don't cut a piece in
 * two. Small bits are merged into the piece they sit on, leaving at most
 * MAX_PIECES_PER_MESH pieces. Returns null when the mesh is one solid piece.
 */
function splitMesh(mesh: any, modelMaxDim: number): SplitRecord | null {
  const known = splitRecords.get(mesh);
  if (known) return known.pieces.length ? known : null;
  const none = () => {
    splitRecords.set(mesh, { original: mesh, pieces: [], active: false, wanted: mesh.visible !== false });
    return null;
  };

  const geo = mesh.geometry;
  if (!geo || !mesh.parent || mesh.isSkinnedMesh || mesh.isInstancedMesh || Array.isArray(mesh.material)) return none();
  if (geo.morphAttributes && Object.keys(geo.morphAttributes).some((k) => geo.morphAttributes[k]?.length)) return none();
  if (geo.groups && geo.groups.length > 1) return none();
  const pos = geo.attributes?.position;
  if (!pos || pos.count < 64) return none();
  const idx: ArrayLike<number> | null = geo.index ? geo.index.array : null;
  const triCount = Math.floor((idx ? idx.length : pos.count) / 3);
  if (triCount < 32) return none();
  const vert = (k: number) => (idx ? idx[k] : k);

  // Weld by position (quantised to 1/100000 of the mesh size).
  const n = pos.count;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxE = 0;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, pos.getX(i));
    minY = Math.min(minY, pos.getY(i));
    minZ = Math.min(minZ, pos.getZ(i));
  }
  for (let i = 0; i < n; i++) {
    maxE = Math.max(maxE, pos.getX(i) - minX, pos.getY(i) - minY, pos.getZ(i) - minZ);
  }
  const q = (maxE || 1) / 100000;
  const rep = new Uint32Array(n);
  const seen = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const key =
      Math.round((pos.getX(i) - minX) / q) * 17179869184 + // 2^34
      Math.round((pos.getY(i) - minY) / q) * 131072 + // 2^17
      Math.round((pos.getZ(i) - minZ) / q);
    const r = seen.get(key);
    if (r === undefined) {
      seen.set(key, i);
      rep[i] = i;
    } else rep[i] = r;
  }

  // Union-find over triangles.
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (let t = 0; t < triCount; t++) {
    const a = find(rep[vert(t * 3)]);
    const b = find(rep[vert(t * 3 + 1)]);
    const c = find(rep[vert(t * 3 + 2)]);
    parent[b] = a;
    parent[find(c)] = a;
  }

  // Number the pieces and measure them.
  const compOf = new Int32Array(triCount);
  const ids = new Map<number, number>();
  const boxes: number[] = []; // minX minY minZ maxX maxY maxZ per piece
  for (let t = 0; t < triCount; t++) {
    const root = find(rep[vert(t * 3)]);
    let id = ids.get(root);
    if (id === undefined) {
      id = ids.size;
      ids.set(root, id);
      boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity);
    }
    compOf[t] = id;
    const o = id * 6;
    for (let k = 0; k < 3; k++) {
      const v = vert(t * 3 + k);
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      if (x < boxes[o]) boxes[o] = x;
      if (y < boxes[o + 1]) boxes[o + 1] = y;
      if (z < boxes[o + 2]) boxes[o + 2] = z;
      if (x > boxes[o + 3]) boxes[o + 3] = x;
      if (y > boxes[o + 4]) boxes[o + 4] = y;
      if (z > boxes[o + 5]) boxes[o + 5] = z;
    }
  }
  const compCount = ids.size;
  if (compCount < 2) return none();

  const worldScale = new THREE.Matrix4().copy(mesh.matrixWorld).getMaxScaleOnAxis() || 1;
  const sizeOf = (c: number) =>
    Math.max(boxes[c * 6 + 3] - boxes[c * 6], boxes[c * 6 + 4] - boxes[c * 6 + 1], boxes[c * 6 + 5] - boxes[c * 6 + 2]);
  const order = [...Array(compCount).keys()].sort((a, b) => sizeOf(b) - sizeOf(a));
  const minSize = (modelMaxDim * 0.08) / worldScale;
  const keep = order.filter((c) => sizeOf(c) >= minSize).slice(0, MAX_PIECES_PER_MESH);
  if (keep.length < 2) return none();

  // Every other bit joins the kept piece it sits inside (the snuggest one),
  // else the nearest.
  const clusterOf = new Int32Array(compCount).fill(-1);
  keep.forEach((c, i) => (clusterOf[c] = i));
  for (let c = 0; c < compCount; c++) {
    if (clusterOf[c] >= 0) continue;
    const cx = (boxes[c * 6] + boxes[c * 6 + 3]) / 2;
    const cy = (boxes[c * 6 + 1] + boxes[c * 6 + 4]) / 2;
    const cz = (boxes[c * 6 + 2] + boxes[c * 6 + 5]) / 2;
    let best = 0;
    let bestScore = Infinity;
    keep.forEach((k, i) => {
      const o = k * 6;
      const pad = sizeOf(k) * 0.05;
      const dx = Math.max(boxes[o] - pad - cx, 0, cx - boxes[o + 3] - pad);
      const dy = Math.max(boxes[o + 1] - pad - cy, 0, cy - boxes[o + 4] - pad);
      const dz = Math.max(boxes[o + 2] - pad - cz, 0, cz - boxes[o + 5] - pad);
      const dist = Math.hypot(dx, dy, dz);
      // Inside: prefer the smallest box. Outside: the closest one.
      const score = dist > 0 ? 1e6 + dist : sizeOf(k);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    clusterOf[c] = best;
  }

  // Triangles per piece.
  const triCounts = new Int32Array(keep.length);
  for (let t = 0; t < triCount; t++) triCounts[clusterOf[compOf[t]]]++;
  const starts = new Int32Array(keep.length + 1);
  for (let i = 0; i < keep.length; i++) starts[i + 1] = starts[i] + triCounts[i];
  const fill = starts.slice(0, keep.length);
  const trisSorted = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) trisSorted[fill[clusterOf[compOf[t]]]++] = t;

  // One compact geometry per piece (only its own vertices, so model-viewer's
  // framing measures each piece and not the whole body again).
  const attrNames = Object.keys(geo.attributes);
  const remap = new Int32Array(n).fill(-1);
  const stamp = new Int32Array(n).fill(-1);
  const pieces: any[] = [];
  for (let i = 0; i < keep.length; i++) {
    const used: number[] = [];
    const tris = trisSorted.subarray(starts[i], starts[i + 1]);
    const index = new Uint32Array(tris.length * 3);
    for (let j = 0; j < tris.length; j++) {
      for (let k = 0; k < 3; k++) {
        const v = vert(tris[j] * 3 + k);
        if (stamp[v] !== i) {
          stamp[v] = i;
          remap[v] = used.length;
          used.push(v);
        }
        index[j * 3 + k] = remap[v];
      }
    }
    const g = new THREE.BufferGeometry();
    for (const name of attrNames) {
      const src = geo.attributes[name];
      const size = src.itemSize;
      const out = new Float32Array(used.length * size);
      for (let u = 0; u < used.length; u++) {
        const v = used[u];
        out[u * size] = src.getX(v);
        if (size > 1) out[u * size + 1] = src.getY(v);
        if (size > 2) out[u * size + 2] = src.getZ(v);
        if (size > 3) out[u * size + 3] = src.getW(v);
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, size, false));
    }
    g.setIndex(new THREE.BufferAttribute(used.length > 65535 ? index : new Uint16Array(index), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();

    const piece = new (mesh.constructor as any)(g, mesh.material);
    piece.name = `__explode_piece_${i}`;
    piece.__explodePieceOf = mesh;
    piece.position.copy(mesh.position);
    piece.quaternion.copy(mesh.quaternion);
    piece.scale.copy(mesh.scale);
    piece.castShadow = mesh.castShadow;
    piece.receiveShadow = mesh.receiveShadow;
    piece.renderOrder = mesh.renderOrder;
    piece.visible = false;
    mesh.parent.add(piece);
    piece.updateMatrixWorld(true);
    pieces.push(piece);
  }

  const rec: SplitRecord = { original: mesh, pieces, active: false, wanted: mesh.visible !== false };
  splitRecords.set(mesh, rec);
  return rec;
}

// Per-viewer and per-scene caches to guarantee isolation across remounts,
// model replacements, and variant switches.
const viewerExplodeCache = new WeakMap<any, ModelViewerExplodeCache>();
const sceneExplodeCache = new WeakMap<any, ModelViewerExplodeCache>();

/**
 * Robustly inspects a <model-viewer> DOM element or Three.js container
 * to extract its active Three.js Scene or Model root.
 */
export function getThreeScene(modelViewer: any): any | null {
  if (!modelViewer) return null;

  if (modelViewer.scene?.isScene || modelViewer.scene?.children) {
    return modelViewer.scene;
  }

  const symbols = Object.getOwnPropertySymbols(modelViewer);
  for (const sym of symbols) {
    try {
      const val = modelViewer[sym];
      if (val && typeof val === 'object') {
        if (val.isScene || val.isObject3D) {
          return val;
        }
        if (val.scene && (val.scene.isScene || val.scene.children)) {
          return val.scene;
        }
        if (val.model && (val.model.scene || val.model.children)) {
          return val.model.scene || val.model;
        }
        if (val.currentGLTF && val.currentGLTF.scene) {
          return val.currentGLTF.scene;
        }
        if (val.target && val.target.scene) {
          return val.target.scene;
        }
      }
    } catch {}
  }

  return null;
}

/**
 * Filter out technical helper objects, shadow planes, ground planes,
 * highlight overlays, and debug geometry so they do not participate in explosion.
 */
const EXCLUDE_NAME_PATTERNS = [
  'shadow',
  'ground',
  'grid',
  'floor',
  'helper',
  'highlight',
  'debug',
  'gizmo',
  'collision',
  'hitbox',
  'boundingbox',
];

function isHelperOrEnvironmentMesh(mesh: any): boolean {
  if (!mesh || !mesh.isMesh || !mesh.geometry) return true;

  // Catches model-viewer's unnamed contact-shadow floor/blur plane via
  // userData.noHit and camera-parentage — the name/material checks below
  // alone miss it (see sceneMeshFilter.ts for why).
  if (isNonModelMeshShared(mesh)) return true;

  const objName = (mesh.name || '').toLowerCase();

  // Highlight overlays & internal tool helpers
  if (
    mesh.__isMaterialHighlight ||
    objName === '__material_highlight__' ||
    objName === '__supermajor_3d_grid__' ||
    objName.startsWith('__')
  ) {
    return true;
  }

  // Shadow materials & depth materials
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (mats.some((m: any) => m && (m.isShadowMaterial || m.type === 'ShadowMaterial' || m.isMeshDepthMaterial))) {
    return true;
  }

  // Specific helper name patterns
  for (const pattern of EXCLUDE_NAME_PATTERNS) {
    if (objName.includes(pattern)) {
      return true;
    }
  }

  // Ground / floor plane geometry
  const geoType = (mesh.geometry.type || '').toLowerCase();
  if (
    geoType.includes('plane') &&
    (objName.includes('floor') || objName.includes('ground') || objName.includes('shadow') || objName.includes('base_plane'))
  ) {
    return true;
  }

  // Check if mesh has valid geometry with vertices
  const positionAttr = mesh.geometry.attributes?.position;
  if (!positionAttr || positionAttr.count === 0) {
    return true;
  }

  return false;
}

/**
 * Collect all renderable model meshes while excluding technical helpers.
 */
function collectModelMeshes(scene: any): any[] {
  const meshes: any[] = [];
  scene.traverse?.((obj: any) => {
    if (obj.isMesh && !isHelperOrEnvironmentMesh(obj)) {
      meshes.push(obj);
    }
  });
  return meshes;
}

/**
 * Conservatively identifies logical part groups/sub-assemblies in the hierarchy.
 * Returns a map of mesh -> group ancestor node (if part of a valid sub-assembly).
 */
function identifyPartGroups(
  meshes: any[],
  scene: any,
  boxes: Map<any, THREE.Box3>,
  maxModelDimension: number
): Map<any, any> {
  const meshToGroup = new Map<any, any>();
  if (meshes.length <= 2) return meshToGroup;

  // Count how many meshes descend from each ancestor node
  const ancestorMeshCounts = new Map<any, number>();
  const ancestorMembers = new Map<any, any[]>();
  for (const mesh of meshes) {
    let curr = mesh.parent;
    while (curr && curr !== scene) {
      ancestorMeshCounts.set(curr, (ancestorMeshCounts.get(curr) || 0) + 1);
      let list = ancestorMembers.get(curr);
      if (!list) ancestorMembers.set(curr, (list = []));
      list.push(mesh);
      curr = curr.parent;
    }
  }

  // A node whose meshes sit apart (a "wheels" node holding all four wheels, a
  // "doors" node) is not one part: its middle is the model's middle, so as one
  // piece it would go off in no particular direction. Only nodes whose meshes
  // touch each other count.
  const touchGap = maxModelDimension * 0.02;
  const compact = new Map<any, boolean>();
  const isCompact = (node: any) => {
    let known = compact.get(node);
    if (known !== undefined) return known;
    const list = (ancestorMembers.get(node) || []).filter((m) => boxes.has(m));
    const n = list.length;
    known = true;
    if (n > 1 && n <= 400) {
      const root = list.map((_, i) => i);
      const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
      const grown = list.map((m) => boxes.get(m)!.clone().expandByScalar(touchGap));
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (find(i) !== find(j) && grown[i].intersectsBox(grown[j])) root[find(i)] = find(j);
        }
      }
      const first = find(0);
      for (let i = 1; i < n; i++) {
        if (find(i) !== first) {
          known = false;
          break;
        }
      }
    }
    compact.set(node, known);
    return known;
  };

  // An ancestor is a meaningful logical group if:
  // 1. It contains >= 2 meshes (forms a sub-assembly)
  // 2. It contains <= 75% of the total meshes (not the entire model root)
  // 3. Its meshes sit together (see above)
  const maxGroupMeshCount = Math.floor(meshes.length * 0.75);

  for (const mesh of meshes) {
    let candidateGroup: any = null;
    let curr = mesh.parent;
    while (curr && curr !== scene) {
      const count = ancestorMeshCounts.get(curr) || 0;
      if (count >= 2 && count <= maxGroupMeshCount && isCompact(curr)) {
        // Pick the highest valid component ancestor below scene root
        candidateGroup = curr;
      }
      curr = curr.parent;
    }

    if (candidateGroup) {
      meshToGroup.set(mesh, candidateGroup);
    }
  }

  return meshToGroup;
}

/**
 * Deterministic fallback direction generator using a Fibonacci sphere (golden spiral).
 * Produces uniform, stable, repeatable outward 3D directions without using Math.random().
 */
function getDeterministicFallbackDirection(index: number, total: number): THREE.Vector3 {
  if (total <= 1) return new THREE.Vector3(0, 1, 0);

  const phi = (1 + Math.sqrt(5)) / 2; // Golden ratio ~1.6180339887
  const y = 1 - (index / (total - 1)) * 2; // From +1 down to -1
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = 2 * Math.PI * (index / phi);
  const x = Math.cos(theta) * radius;
  const z = Math.sin(theta) * radius;

  return new THREE.Vector3(x, y, z).normalize();
}

/**
 * Where each part goes at 100%: a world-space move per mesh. The biggest
 * piece stays where it is. Every other part (or sub-assembly) is set down on
 * the floor on its own side of the model: front parts in front, back parts
 * behind, left parts to the left, right parts to the right. Each goes straight
 * out along its own direction to the first free spot, so parts keep their
 * order from the middle outwards, and all of them stay on the grid.
 */
function layOutFlat(
  meshes: any[],
  meshToGroup: Map<any, any>,
  meshBoxes: Map<any, THREE.Box3>,
  groupBoxes: Map<any, THREE.Box3>,
  modelBox: THREE.Box3,
  gridBox: THREE.Box3
): { moves: Map<any, THREE.Matrix4>; center: THREE.Vector3; radius: number; box: THREE.Box3 } {
  const center = modelBox.getCenter(new THREE.Vector3());
  const modelSize = modelBox.getSize(new THREE.Vector3());
  const floorY = modelBox.min.y;
  const maxDim = Math.max(modelSize.x, modelSize.y, modelSize.z);
  const gap = maxDim * 0.03;

  // The grid drawn under the model (Stage's updateSceneGrid): centred under
  // everything in the file, eight steps of a quarter of its larger floor size
  // each way. Parts stay a little inside its edge.
  const gridCenter = gridBox.getCenter(new THREE.Vector3());
  const gridSize = gridBox.getSize(new THREE.Vector3());
  const floorDim = Math.max(gridSize.x, gridSize.z);
  const gridStep = floorDim > 0 ? Math.max(0.05, Math.round((floorDim / 4) * 20) / 20) : 0.2;
  const gridHalf = 8 * gridStep - gridStep * 0.25;

  // One piece per sub-assembly, one per loose mesh.
  type Piece = {
    box: THREE.Box3;
    /** Where it ends up (floor position of its middle). */
    x: number;
    z: number;
    /** Floor size once laid down (x and z), and height. */
    w: number;
    d: number;
    h: number;
    /** Direction it goes out in, on the floor (radians, from +x toward +z). */
    angle: number;
    /** How far from the model's middle it starts. */
    start: number;
    size: number;
    meshes: any[];
    /** Turn onto the flattest side: about z (thin in x) or x (thin in z). */
    turn: 'none' | 'x' | 'z';
  };
  // Sides measured against the model's own size, so a door of a long car
  // counts as "left" even though it is closer to the middle along the car.
  const halfX = Math.max(modelSize.x / 2, maxDim * 0.05);
  const halfY = Math.max(modelSize.y / 2, maxDim * 0.05);
  const halfZ = Math.max(modelSize.z / 2, maxDim * 0.05);

  const pieces = new Map<any, Piece>();
  for (const mesh of meshes) {
    const key = meshToGroup.get(mesh) || mesh;
    const box = (meshToGroup.has(mesh) ? groupBoxes.get(key) : meshBoxes.get(mesh)) || meshBoxes.get(mesh);
    if (!box) continue;
    let piece = pieces.get(key);
    if (!piece) {
      const c = box.getCenter(new THREE.Vector3());
      const s = box.getSize(new THREE.Vector3());
      // Lay it on its flattest side: a piece standing up (a wheel, a panel)
      // is turned a quarter so its thin side points up.
      let turn: Piece['turn'] = 'none';
      let w = s.x, d = s.z, h = s.y;
      if (s.y > Math.min(s.x, s.z) * 1.3) {
        if (s.x <= s.z) {
          turn = 'z';
          w = s.y;
          h = s.x;
        } else {
          turn = 'x';
          d = s.y;
          h = s.z;
        }
      }
      const nx = (c.x - center.x) / halfX;
      const ny = (c.y - center.y) / halfY;
      const nz = (c.z - center.z) / halfZ;
      const side = Math.hypot(nx, nz);
      // A part right above (or below) the middle, like a lid or a roof, has no
      // side of its own: top parts go behind the model, bottom parts in front.
      const angle =
        side < 0.15 && Math.abs(ny) >= side
          ? ny >= 0
            ? -Math.PI / 2
            : Math.PI / 2
          : side > 1e-6
          ? Math.atan2(nz, nx)
          : -Math.PI / 2;
      piece = {
        box,
        x: c.x,
        z: c.z,
        w,
        d,
        h,
        angle,
        start: Math.hypot(c.x - center.x, c.z - center.z),
        size: Math.hypot(s.x, s.z) + 0.3 * s.y,
        meshes: [],
        turn,
      };
      pieces.set(key, piece);
    }
    piece.meshes.push(mesh);
  }

  const list = [...pieces.values()];
  // The biggest piece stays where it is, upright.
  const anchor = list.reduce((a, b) => (b.size > a.size ? b : a), list[0]);
  {
    const s = anchor.box.getSize(new THREE.Vector3());
    const c = anchor.box.getCenter(new THREE.Vector3());
    anchor.turn = 'none';
    anchor.w = s.x;
    anchor.d = s.z;
    anchor.h = s.y;
    anchor.x = c.x;
    anchor.z = c.z;
  }

  const placed: Piece[] = [anchor];
  const free = (p: Piece, x: number, z: number) => {
    if (Math.abs(x - gridCenter.x) + p.w / 2 > gridHalf || Math.abs(z - gridCenter.z) + p.d / 2 > gridHalf) return false;
    for (const q of placed) {
      if (Math.abs(x - q.x) < (p.w + q.w) / 2 + gap && Math.abs(z - q.z) < (p.d + q.d) / 2 + gap) return false;
    }
    return true;
  };
  const step = Math.max(gap * 0.5, maxDim * 0.02);
  const reach = gridHalf * Math.SQRT2 + maxDim;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  // First within about a third of a quarter turn of its own direction, so it
  // stays on its side; only if that side is full, further round.
  const near = [0, 8, -8, 16, -16, 24, -24, 32, -32].map(rad);
  const wide: number[] = [];
  for (let deg = 40; deg <= 180; deg += 10) wide.push(rad(deg), rad(-deg));
  const search = (p: Piece, turns: number[]): [number, number] | null => {
    for (let t = p.start; t <= reach; t += step) {
      for (const o of turns) {
        const a = p.angle + o;
        const x = center.x + Math.cos(a) * t;
        const z = center.z + Math.sin(a) * t;
        if (free(p, x, z)) return [x, z];
      }
    }
    return null;
  };

  // Nearest parts first, so the order from the middle outwards is kept.
  const others = list.filter((p) => p !== anchor).sort((a, b) => a.start - b.start || b.size - a.size);
  for (const p of others) {
    const spot = search(p, near) || search(p, wide);
    if (spot) {
      [p.x, p.z] = spot;
    } else {
      // No room left anywhere: at the grid's edge on its own side.
      const limX = Math.max(0, gridHalf - p.w / 2);
      const limZ = Math.max(0, gridHalf - p.d / 2);
      p.x = gridCenter.x + Math.max(-limX, Math.min(limX, center.x - gridCenter.x + Math.cos(p.angle) * reach));
      p.z = gridCenter.z + Math.max(-limZ, Math.min(limZ, center.z - gridCenter.z + Math.sin(p.angle) * reach));
    }
    placed.push(p);
  }

  // Each piece: turn about its own centre, then set it down at its spot.
  // Turned outward side up (the side that faced out of the model).
  const moves = new Map<any, THREE.Matrix4>();
  const spread = new THREE.Box3();
  for (const p of list) {
    const c = p.box.getCenter(new THREE.Vector3());
    const outX = p.x - center.x;
    const outZ = p.z - center.z;
    const rot = new THREE.Matrix4();
    if (p.turn === 'z') rot.makeRotationZ((outX >= 0 ? 1 : -1) * Math.PI / 2);
    else if (p.turn === 'x') rot.makeRotationX((outZ >= 0 ? -1 : 1) * Math.PI / 2);
    const to = p === anchor ? c.clone() : new THREE.Vector3(p.x, floorY + p.h / 2, p.z);
    const move = new THREE.Matrix4()
      .makeTranslation(to.x, to.y, to.z)
      .multiply(rot)
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    for (const mesh of p.meshes) moves.set(mesh, move);
    if (p === anchor) {
      spread.union(p.box);
    } else {
      spread.expandByPoint(new THREE.Vector3(p.x - p.w / 2, floorY, p.z - p.d / 2));
      spread.expandByPoint(new THREE.Vector3(p.x + p.w / 2, floorY + p.h, p.z + p.d / 2));
    }
  }
  // The middle of the laid-out parts: the camera turns around this point.
  return {
    moves,
    center: spread.getCenter(new THREE.Vector3()),
    radius: spread.getSize(new THREE.Vector3()).length() / 2,
    box: spread,
  };
}

/**
 * Builds the complete explode cache for a loaded model scene.
 * Computed ONCE when a model is loaded or variant changes.
 */
function buildExplodeCache(scene: any): ModelViewerExplodeCache | null {
  let sourceMeshes = collectModelMeshes(scene);
  if (sourceMeshes.length === 0) return null;

  // Ensure world transformation matrices are fully synchronized
  scene.updateMatrixWorld?.(true);

  // 1. Calculate world-space bounding boxes and centers for all product meshes
  const meshWorldBoxes = new Map<any, THREE.Box3>();
  const meshWorldCenters = new Map<any, THREE.Vector3>();
  /** Everything in the file, as the grid and dimensions measure it. */
  const fullBox = new THREE.Box3();

  for (const mesh of sourceMeshes) {
    mesh.geometry?.computeBoundingBox?.();
    const box = new THREE.Box3().setFromObject(mesh);
    if (!box.isEmpty() && Number.isFinite(box.min.x)) {
      meshWorldBoxes.set(mesh, box);
      const center = box.getCenter(new THREE.Vector3());
      meshWorldCenters.set(mesh, center);
      fullBox.union(box);
    }
  }

  if (fullBox.isEmpty() || !Number.isFinite(fullBox.min.x)) {
    return null;
  }

  // A flat sheet under the model (a baked shadow or ground plane) is not a
  // part: it stays where it is and the parts are laid out on it.
  {
    const full = fullBox.getSize(new THREE.Vector3());
    const fullDim = Math.max(full.x, full.y, full.z);
    const isFloorSheet = (mesh: any) => {
      const box = meshWorldBoxes.get(mesh);
      if (!box) return false;
      const s = box.getSize(new THREE.Vector3());
      return (
        s.y <= fullDim * 0.005 &&
        box.min.y <= fullBox.min.y + fullDim * 0.02 &&
        s.x * s.z >= full.x * full.z * 0.3
      );
    };
    const parts = sourceMeshes.filter((m) => !isFloorSheet(m));
    if (parts.length > 0) sourceMeshes = parts;
  }
  const modelBox = new THREE.Box3();
  for (const mesh of sourceMeshes) {
    const box = meshWorldBoxes.get(mesh);
    if (box) modelBox.union(box);
  }
  if (modelBox.isEmpty()) return null;

  const modelCenter = modelBox.getCenter(new THREE.Vector3());
  const modelSize = modelBox.getSize(new THREE.Vector3());
  const maxModelDimension = Math.max(modelSize.x, modelSize.y, modelSize.z);

  if (!Number.isFinite(maxModelDimension) || maxModelDimension < 1e-4) {
    return null;
  }

  // 2. Logical sub-assemblies (groups), from the model as authored.
  const meshToGroup = identifyPartGroups(sourceMeshes, scene, meshWorldBoxes, maxModelDimension);

  // A big mesh made of separate pieces (a whole body exported as one mesh)
  // comes apart into those pieces; each piece moves on its own.
  const splits: SplitRecord[] = [];
  const meshes: any[] = [];
  /** Groups that had a member split, with the pieces made from it. */
  const splitGroups = new Map<any, any[]>();
  for (const mesh of sourceMeshes) {
    const box = meshWorldBoxes.get(mesh);
    const size = box ? box.getSize(new THREE.Vector3()) : null;
    const rec =
      size && Math.max(size.x, size.y, size.z) >= maxModelDimension * 0.25 ? splitMesh(mesh, maxModelDimension) : null;
    if (!rec) {
      meshes.push(mesh);
      continue;
    }
    splits.push(rec);
    const group = meshToGroup.get(mesh);
    meshToGroup.delete(mesh);
    for (const piece of rec.pieces) {
      piece.updateMatrixWorld(true);
      const pBox = new THREE.Box3().setFromObject(piece);
      if (pBox.isEmpty() || !Number.isFinite(pBox.min.x)) continue;
      meshWorldBoxes.set(piece, pBox);
      meshWorldCenters.set(piece, pBox.getCenter(new THREE.Vector3()));
      meshes.push(piece);
      if (group) {
        let list = splitGroups.get(group);
        if (!list) splitGroups.set(group, (list = []));
        list.push(piece);
      }
    }
  }

  // A group with a member that came apart (say all four doors and the boot,
  // exported as one mesh per material) is not one part any more. Each piece
  // becomes its own part, and the group's other meshes (glass, trim, panels)
  // go with the piece they sit in, so a door's window moves with its door.
  // Smaller pieces inside a bigger one also stay with it.
  if (splitGroups.size) {
    const volume = (b: THREE.Box3) => {
      const s = b.getSize(new THREE.Vector3());
      return Math.max(s.x, 1e-9) * Math.max(s.y, 1e-9) * Math.max(s.z, 1e-9);
    };
    for (const [group, pieces] of splitGroups) {
      const members = meshes.filter((m) => m !== undefined && meshToGroup.get(m) === group);
      const items = [...pieces, ...members].filter((m) => meshWorldBoxes.has(m));
      items.sort((a, b) => volume(meshWorldBoxes.get(b)!) - volume(meshWorldBoxes.get(a)!));
      const hosts: { key: object; box: THREE.Box3 }[] = [];
      for (const item of items) {
        const box = meshWorldBoxes.get(item)!;
        const c = box.getCenter(new THREE.Vector3());
        let host: { key: object; box: THREE.Box3 } | null = null;
        for (const h of hosts) {
          const pad = h.box.getSize(new THREE.Vector3()).multiplyScalar(0.05);
          const grown = h.box.clone().expandByVector(pad);
          if (grown.containsPoint(c) && grown.containsBox(box)) {
            if (!host || volume(h.box) < volume(host.box)) host = h;
          }
        }
        if (host) {
          meshToGroup.set(item, host.key);
        } else {
          const key = { name: '' };
          hosts.push({ key, box });
          meshToGroup.set(item, key);
        }
      }
    }
  }

  const parts = new Map<any, PartExplodeState>();

  // Edge case: single-mesh model. Leave scaleFactor = 0 so slider doesn't displace the entire model.
  if (meshes.length <= 1) {
    const mesh = meshes[0];
    const box = meshWorldBoxes.get(mesh) || modelBox;
    const center = meshWorldCenters.get(mesh) || modelCenter;
    const size = box.getSize(new THREE.Vector3());

    parts.set(mesh, {
      originalPosition: mesh.position.clone(),
      localDirection: new THREE.Vector3(0, 0, 0),
      worldDirection: new THREE.Vector3(0, 0, 0),
      bounds: box,
      center,
      size,
      scaleFactor: 0,
      groupName: undefined,
    });

    return {
      scene,
      sceneUuid: scene.uuid || '',
      meshCount: meshes.length,
      maxModelDimension,
      modelCenter,
      parts,
      splits,
    };
  }

  const groupBounds = new Map<any, THREE.Box3>();
  const groupCenters = new Map<any, THREE.Vector3>();
  const groupDirections = new Map<any, THREE.Vector3>();

  for (const [mesh, groupNode] of meshToGroup.entries()) {
    const box = meshWorldBoxes.get(mesh);
    if (!box) continue;
    if (!groupBounds.has(groupNode)) {
      groupBounds.set(groupNode, new THREE.Box3());
    }
    groupBounds.get(groupNode)!.union(box);
  }

  for (const [groupNode, gBox] of groupBounds.entries()) {
    const gCenter = gBox.getCenter(new THREE.Vector3());
    groupCenters.set(groupNode, gCenter);
    const gDir = new THREE.Vector3().subVectors(gCenter, modelCenter);
    if (gDir.lengthSq() >= 1e-4) {
      groupDirections.set(groupNode, gDir.normalize());
    }
  }

  // 3. Stable sort for deterministic fallback indexing (by name + uuid or id)
  const fallbackMeshes: any[] = [];

  // 4. Calculate world and local explosion directions per mesh
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    const origLocalPos = mesh.position.clone();
    const origWorldPos = new THREE.Vector3();
    mesh.getWorldPosition(origWorldPos);

    const box = meshWorldBoxes.get(mesh) || new THREE.Box3().setFromObject(mesh);
    const center = meshWorldCenters.get(mesh) || box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    // Hierarchy of direction determination:
    // Priority 1: World-space geometry bounding box center relative to model center
    let worldDir = new THREE.Vector3().subVectors(center, modelCenter);

    // If part of a logical group with a valid outward direction, use group direction
    const groupNode = meshToGroup.get(mesh);
    if (groupNode && groupDirections.has(groupNode)) {
      worldDir = groupDirections.get(groupNode)!.clone();
    }

    // Priority 2: Check dominant axis / bounding box extents if center coincides with model centroid
    if (worldDir.lengthSq() < 1e-4) {
      const xDiff = (box.max.x - modelCenter.x) + (box.min.x - modelCenter.x);
      const yDiff = (box.max.y - modelCenter.y) + (box.min.y - modelCenter.y);
      const zDiff = (box.max.z - modelCenter.z) + (box.min.z - modelCenter.z);

      if (Math.abs(xDiff) > 1e-4 || Math.abs(yDiff) > 1e-4 || Math.abs(zDiff) > 1e-4) {
        worldDir.set(xDiff, yDiff, zDiff);
      }
    }

    // If still near zero, queue for deterministic Fibonacci sphere fallback
    if (worldDir.lengthSq() < 1e-4) {
      fallbackMeshes.push(mesh);
      worldDir = new THREE.Vector3(0, 0, 0); // Will be assigned in fallback pass
    } else {
      worldDir.normalize();
    }

    // Part-aware displacement scaling: prevent tiny parts (screws, pins) from separating excessively far.
    // If part of a logical group, use the group's overall dimensions so all parts in the assembly move together!
    const effectiveBox = (groupNode && groupBounds.has(groupNode)) ? groupBounds.get(groupNode)! : box;
    const effectiveSize = effectiveBox.getSize(new THREE.Vector3());
    const partDim = Math.max(effectiveSize.x, effectiveSize.y, effectiveSize.z);
    const ratio = partDim / maxModelDimension;
    const scaleFactor = ratio < 0.15 ? 0.5 + 0.5 * Math.max(0, ratio / 0.15) : 1.0;

    parts.set(mesh, {
      originalPosition: origLocalPos,
      localDirection: new THREE.Vector3(),
      worldDirection: worldDir,
      bounds: box,
      center,
      size,
      scaleFactor,
      groupName: groupNode?.name,
    });
  }

  // Resolve deterministic fallbacks if any meshes coincided with model center
  if (fallbackMeshes.length > 0) {
    // Sort stable by name or uuid
    fallbackMeshes.sort((a, b) => {
      const keyA = (a.name || '') + '_' + (a.uuid || a.id || '');
      const keyB = (b.name || '') + '_' + (b.uuid || b.id || '');
      return keyA.localeCompare(keyB);
    });

    for (let fIdx = 0; fIdx < fallbackMeshes.length; fIdx++) {
      const mesh = fallbackMeshes[fIdx];
      const part = parts.get(mesh);
      if (part) {
        part.worldDirection = getDeterministicFallbackDirection(fIdx, fallbackMeshes.length);
      }
    }
  }

  // 5. Flat lay: at 100% every part rests on the floor, spread around the
  // model without overlapping (like parts laid out on a table). Parts of one
  // sub-assembly move as one piece.
  const layout = layOutFlat(meshes, meshToGroup, meshWorldBoxes, groupBounds, modelBox, fullBox);
  const worldMoves = layout.moves;
  // Floor height and the layout's middle in the model's own space: model-viewer
  // moves the model's group (scene.target) when the camera target changes, so
  // world positions don't stay put.
  const holder = scene.target && typeof scene.target.worldToLocal === 'function' ? scene.target : scene;
  holder.updateMatrixWorld?.(true);
  const floorLocal = holder.worldToLocal(new THREE.Vector3(modelCenter.x, modelBox.min.y, modelCenter.z)).y;
  const layoutCenterLocal = holder.worldToLocal(layout.center.clone());
  const toHolder = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const modelBoxLocal = fullBox.clone().applyMatrix4(toHolder);
  const layoutBoxLocal = layout.box.clone().applyMatrix4(toHolder);

  // 6. The same moves in each mesh's parent space, so parent rotation and
  // scale don't change how far a part travels.
  for (const mesh of meshes) {
    const part = parts.get(mesh);
    const move = worldMoves.get(mesh);
    if (!part || !move) continue;

    const world = move.clone().multiply(new THREE.Matrix4().copy(mesh.matrixWorld));
    if (mesh.parent) {
      mesh.parent.updateMatrixWorld?.(true);
      world.premultiply(new THREE.Matrix4().copy(mesh.parent.matrixWorld).invert());
    }
    const targetPos = new THREE.Vector3();
    const targetQuat = new THREE.Quaternion();
    world.decompose(targetPos, targetQuat, new THREE.Vector3());
    // localDirection is now the whole move at 100%, in parent space.
    part.localDirection = targetPos.sub(part.originalPosition);
    part.originalQuaternion = new THREE.Quaternion(mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w);
    part.targetQuaternion = part.originalQuaternion.angleTo(targetQuat) > 1e-4 ? targetQuat : undefined;
    part.scaleFactor = 1;
    part.pieceKey = move; // shared by the meshes that move as one piece
  }

  return {
    scene,
    sceneUuid: scene.uuid || '',
    meshCount: meshes.length,
    maxModelDimension,
    modelCenter,
    parts,
    splits,
    floorLocal,
    layoutCenterLocal,
    layoutRadius: layout.radius,
    modelBoxLocal,
    layoutBoxLocal,
  };
}

/**
 * Whether a cache still describes the model in the scene. model-viewer keeps
 * one scene and swaps the model inside it (another file, a variant), so a
 * mesh of the old model still has a parent: walk up to the scene.
 */
/**
 * While the model is exploded: its box as assembled, in world space and in the
 * model group's space. Things sized from the model (the grid, dimensions)
 * should use this, not the spread-out parts. Null when not exploded.
 */
export function assembledModelBox(modelViewer: any): { world: THREE.Box3; local: THREE.Box3 } | null {
  if (!modelViewer?.hasAttribute?.('data-exploded')) return null;
  const scene = getThreeScene(modelViewer);
  if (!scene) return null;
  const cache = viewerExplodeCache.get(modelViewer) || sceneExplodeCache.get(scene);
  if (!cache?.modelBoxLocal || cache.modelBoxLocal.isEmpty() || !isCacheCurrent(cache, scene)) return null;
  const holder = scene.target && scene.target.matrixWorld ? scene.target : scene;
  holder.updateMatrixWorld?.(true);
  return {
    local: cache.modelBoxLocal.clone(),
    world: cache.modelBoxLocal.clone().applyMatrix4(holder.matrixWorld),
  };
}

function isCacheCurrent(cache: ModelViewerExplodeCache, scene: any): boolean {
  if (cache.scene !== scene || cache.sceneUuid !== (scene.uuid || '')) return false;
  for (const [mesh] of cache.parts) {
    let o = mesh;
    while (o && o !== scene) o = o.parent;
    if (!o) return false;
  }
  return true;
}

/**
 * Retrieves the explode cache for the current model, or rebuilds it if
 * the model or scene has changed/reloaded.
 */
function getOrInitExplodeCache(modelViewer: any, scene: any): ModelViewerExplodeCache | null {
  let cache = viewerExplodeCache.get(modelViewer) || sceneExplodeCache.get(scene);

  if (cache && isCacheCurrent(cache, scene)) return cache;

  // Model reloaded, remounted, or variant changed: compute fresh explode state
  cache = buildExplodeCache(scene);
  if (cache) {
    viewerExplodeCache.set(modelViewer, cache);
    sceneExplodeCache.set(scene, cache);
  }

  return cache;
}

/**
 * Restores all model parts to their exact pre-exploded state (0%).
 */
export function resetModelExplode(modelViewer: any) {
  if (!modelViewer) return;
  const scene = getThreeScene(modelViewer);
  if (!scene) return;

  const glide = glides.get(modelViewer);
  if (glide?.raf != null) cancelAnimationFrame(glide.raf);
  glides.delete(modelViewer);

  const cache = viewerExplodeCache.get(modelViewer) || sceneExplodeCache.get(scene);
  if (!cache) return;

  for (const [mesh, state] of cache.parts) {
    mesh.position.copy(state.originalPosition);
    if (state.originalQuaternion) mesh.quaternion.copy(state.originalQuaternion);
    if (mesh.matrixWorldNeedsUpdate !== undefined) {
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
  for (const rec of cache.splits) {
    rec.active = false;
    showSplit(rec);
  }
  tiltCamera(modelViewer, 0);
  markExploded(modelViewer, false);

  if (typeof modelViewer.jumpCameraToGoal === 'function') {
    modelViewer.jumpCameraToGoal();
  }
}

/**
 * Clears cached explode data for a model-viewer element.
 */
export function clearExplodeCache(modelViewer?: any) {
  if (!modelViewer) return;
  const scene = getThreeScene(modelViewer);
  const cache = viewerExplodeCache.get(modelViewer) || (scene && sceneExplodeCache.get(scene));
  // Show the original meshes again; their pieces are kept for next time.
  for (const rec of cache?.splits || []) {
    rec.active = false;
    showSplit(rec);
  }
  viewerExplodeCache.delete(modelViewer);
  if (scene) {
    sceneExplodeCache.delete(scene);
  }
}

// The camera view from before exploding (to return to at 0%), and the last
// eased explode amount, per viewer.
type CameraRest = {
  theta: number;
  phi: number;
  /** Distance in metres. */
  radius: number;
  target: { x: number; y: number; z: number } | null;
};
const tiltFrom = new WeakMap<any, CameraRest>();
const lastEased = new WeakMap<any, number>();

/**
 * Call after code puts the camera back to a default view (e.g. on model
 * load): that view becomes the one to return to, and the explode camera is
 * applied on top of it again.
 */
export function reapplyExplodeTilt(modelViewer: any) {
  if (!modelViewer) return;
  tiltFrom.delete(modelViewer);
  const eased = lastEased.get(modelViewer);
  lastEased.delete(modelViewer);
  if (eased) tiltCamera(modelViewer, eased, viewerExplodeCache.get(modelViewer));
}
/** Height angle at 100%: looking almost straight down at the parts. */
const TOP_DOWN_PHI = (10 * Math.PI) / 180;

/**
 * The camera orbit with the explode view taken out: what a saved camera should
 * be, so a save made while exploded doesn't keep the top-down view.
 */
export function restingCameraOrbit(modelViewer: any): { theta: number; phi: number } | null {
  const from = tiltFrom.get(modelViewer);
  if (from) return { theta: from.theta, phi: from.phi };
  const o = modelViewer?.getCameraOrbit?.();
  return o ? { theta: o.theta, phi: o.phi } : null;
}

/** The camera target with the explode centring taken out (see restingCameraOrbit). */
export function restingCameraTarget(modelViewer: any): { x: number; y: number; z: number } | null {
  return tiltFrom.get(modelViewer)?.target ?? modelViewer?.getCameraTarget?.() ?? null;
}

/** The nearest angle to `near` that points the same way as `angle`. */
function sameTurnNear(angle: number, near: number) {
  return angle + Math.round((near - angle) / (2 * Math.PI)) * 2 * Math.PI;
}

/** model-viewer's camera controls (not public: found by shape). */
function cameraControls(modelViewer: any): any | null {
  for (const key of Object.getOwnPropertySymbols(modelViewer)) {
    const value = modelViewer[key];
    if (value && typeof value.applyOptions === 'function' && value.goalSpherical && value._options) return value;
  }
  return null;
}

/** The zoom-out limit and far plane from before exploding, to put back at 0%. */
const savedLimits = new WeakMap<any, { maxRadius: number; far: number }>();

/**
 * model-viewer won't take the camera further out than the distance that frames
 * the assembled model, and draws nothing beyond a far plane set from that
 * model. Laid-out parts need more room: raise both (on the controls directly;
 * changing max-camera-orbit would make the camera jump) while exploded.
 */
function allowCameraOut(modelViewer: any, radius: number, reach: number) {
  const controls = cameraControls(modelViewer);
  if (!controls) return;
  const max = Number(controls._options.maximumRadius);
  const want = radius * 1.3;
  if (max >= want) return;
  if (!savedLimits.has(modelViewer)) {
    savedLimits.set(modelViewer, { maxRadius: max, far: Number(controls.camera?.far) || 0 });
  }
  controls.applyOptions({ maximumRadius: want });
  const far = 2 * (want + reach);
  if (controls.camera && !(controls.camera.far >= far)) controls.updateNearFar?.(0, far);
}

function restoreCameraLimits(modelViewer: any) {
  const saved = savedLimits.get(modelViewer);
  if (!saved) return;
  savedLimits.delete(modelViewer);
  const controls = cameraControls(modelViewer);
  if (!controls) return;
  if (!Number.isNaN(saved.maxRadius)) controls.applyOptions({ maximumRadius: saved.maxRadius });
  if (saved.far > 0) controls.updateNearFar?.(0, saved.far);
}

/**
 * How far back the camera must be, looking at `target` from (theta, phi), to
 * have every part on screen with a small margin. The parts' box at this point
 * of the slide lies between the assembled box and the laid-out one. Uses the
 * view's real field of view and shape, so it suits any model and window.
 */
function fitDistance(
  modelViewer: any,
  cache: ModelViewerExplodeCache | undefined,
  eased: number,
  theta: number,
  phi: number,
  target: { x: number; y: number; z: number }
): number | null {
  const a = cache?.modelBoxLocal;
  const b = cache?.layoutBoxLocal;
  if (!a || !b || a.isEmpty() || b.isEmpty()) return null;
  const min = a.min.clone().lerp(b.min, eased);
  const max = a.max.clone().lerp(b.max, eased);

  const ms = getThreeScene(modelViewer);
  const cam = ms?.camera ?? ms?.getCamera?.();
  const fovDeg = Number(cam?.fov) || Number(modelViewer.getFieldOfView?.()) || 30;
  const aspect =
    Number(cam?.aspect) ||
    (modelViewer.clientWidth && modelViewer.clientHeight ? modelViewer.clientWidth / modelViewer.clientHeight : 1);
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  if (!(tanV > 0) || !(tanH > 0)) return null;

  // Camera axes: back (from the target toward the camera), right and up.
  const back = new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
  const right = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta));
  const up = new THREE.Vector3().crossVectors(back, right);
  const margin = 1.12;
  const rel = new THREE.Vector3();
  let need = 0;
  for (let i = 0; i < 8; i++) {
    rel.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
    rel.x -= target.x;
    rel.y -= target.y;
    rel.z -= target.z;
    const depth = rel.dot(back);
    need = Math.max(
      need,
      depth + (Math.abs(rel.dot(right)) / tanH) * margin,
      depth + (Math.abs(rel.dot(up)) / tanV) * margin
    );
  }
  return need > 0 && Number.isFinite(need) ? need : null;
}

/**
 * Moves the camera with the slider, in step with the parts: from the view the
 * user had toward looking down on the laid-out parts, turning around their
 * middle and pulled back just enough to keep all of them on screen. Coming
 * back, any turn the user added while exploded unwinds with the slider, and at
 * 0% the camera is exactly where it was before exploding.
 *
 * The distance is worked out here from the layout's size, so model-viewer
 * never has to re-measure the model (updateFraming walks every vertex: on a
 * big model that stalls the frame and the view jumps).
 *
 * Only acts when the explode amount changes, so the user's own orbiting and
 * zoom between slider moves are left alone.
 */
function tiltCamera(modelViewer: any, eased: number, cache?: ModelViewerExplodeCache) {
  const prev = lastEased.get(modelViewer) ?? 0;
  lastEased.set(modelViewer, eased);
  if (prev === eased && (eased <= 0 || tiltFrom.has(modelViewer))) return;
  if (typeof modelViewer.getCameraOrbit !== 'function') return;
  let orbit: any;
  try {
    orbit = modelViewer.getCameraOrbit();
  } catch {
    return;
  }
  if (!orbit || !Number.isFinite(orbit.theta) || !Number.isFinite(orbit.phi) || !Number.isFinite(orbit.radius)) return;

  let from = tiltFrom.get(modelViewer);
  const setTarget = (t: { x: number; y: number; z: number }) => {
    modelViewer.cameraTarget = `${t.x}m ${t.y}m ${t.z}m`;
  };

  if (eased <= 0) {
    if (from === undefined) return;
    tiltFrom.delete(modelViewer);
    // Back to the view from before exploding (by the short way round).
    modelViewer.cameraOrbit = `${sameTurnNear(from.theta, orbit.theta)}rad ${from.phi}rad ${from.radius}m`;
    if (from.target) setTarget(from.target);
    restoreCameraLimits(modelViewer);
    return;
  }

  if (from === undefined) {
    const t = modelViewer.getCameraTarget?.();
    from = {
      theta: orbit.theta,
      phi: orbit.phi,
      radius: orbit.radius,
      target: t && Number.isFinite(t.x) ? { x: t.x, y: t.y, z: t.z } : null,
    };
    tiltFrom.set(modelViewer, from);
  }

  // Turn: the user's own, but on the way back it unwinds in step with the
  // slider so it is gone at 0%.
  const home = sameTurnNear(from.theta, orbit.theta);
  let theta = orbit.theta;
  if (eased < prev && prev > 0) theta = home + (orbit.theta - home) * (eased / prev);

  const phi = from.phi + (TOP_DOWN_PHI - from.phi) * eased;

  const center = cache?.layoutCenterLocal;
  const target =
    from.target && center
      ? {
          x: from.target.x + (center.x - from.target.x) * eased,
          y: from.target.y + (center.y - from.target.y) * eased,
          z: from.target.z + (center.z - from.target.z) * eased,
        }
      : null;

  // Distance that keeps every part on screen, worked out for this model's
  // spread, this camera direction and this view's field of view.
  let radius = from.radius;
  const fit = target ? fitDistance(modelViewer, cache, eased, theta, phi, target) : null;
  if (fit) radius = from.radius + (fit - from.radius) * eased;
  allowCameraOut(modelViewer, radius, (cache?.layoutRadius || 0) * 2);
  modelViewer.cameraOrbit = `${theta}rad ${phi}rad ${radius}m`;
  if (target) setTarget(target);
}

const preparing = new WeakSet<any>();
/**
 * Measures (and splits) a freshly loaded model in idle time, so the first
 * slider move doesn't stall on it. Nothing visible changes: pieces stay hidden
 * until the model explodes.
 */
function prepareWhenIdle(modelViewer: any, scene: any) {
  if (preparing.has(scene)) return;
  preparing.add(scene);
  const run = () => {
    preparing.delete(scene);
    if (getThreeScene(modelViewer) !== scene || !modelViewer.loaded) return;
    try {
      getOrInitExplodeCache(modelViewer, scene);
    } catch {}
  };
  const idle = (window as any).requestIdleCallback;
  if (typeof idle === 'function') idle(run, { timeout: 3000 });
  else window.setTimeout(run, 500);
}

/**
 * Flags the viewer while exploded (`data-exploded`), so its hotspots hide:
 * they mark spots on the assembled model, not on the spread-out parts.
 */
function markExploded(modelViewer: any, exploded: boolean) {
  if (typeof modelViewer?.toggleAttribute !== 'function') return;
  if (modelViewer.hasAttribute('data-exploded') !== exploded) modelViewer.toggleAttribute('data-exploded', exploded);
}

/**
 * No piece goes below the floor (the grid). Turning a piece onto its side
 * swings its corners down partway through the move; lift any such piece
 * (all its meshes together) back up to the floor.
 */
function keepAboveFloor(scene: any, cache: ModelViewerExplodeCache) {
  if (cache.floorLocal === undefined) return;
  const holder = scene.target && typeof scene.target.worldToLocal === 'function' ? scene.target : scene;
  const toHolder = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const box = new THREE.Box3();

  const lowest = new Map<unknown, number>();
  for (const [mesh, state] of cache.parts) {
    if (!state.pieceKey || !mesh.geometry) continue;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox?.();
    if (!mesh.geometry.boundingBox) continue;
    rel.multiplyMatrices(toHolder, new THREE.Matrix4().copy(mesh.matrixWorld));
    box.copy(mesh.geometry.boundingBox).applyMatrix4(rel);
    if (!Number.isFinite(box.min.y)) continue;
    lowest.set(state.pieceKey, Math.min(lowest.get(state.pieceKey) ?? Infinity, box.min.y));
  }

  let lifted = false;
  for (const [mesh, state] of cache.parts) {
    const low = lowest.get(state.pieceKey);
    if (low === undefined) continue;
    const lift = cache.floorLocal - low;
    if (lift <= 1e-6 || !mesh.parent) continue;
    // Up by `lift` in the model group's space, expressed in the mesh's parent space.
    const p = holder.worldToLocal(mesh.getWorldPosition(new THREE.Vector3()));
    p.y += lift;
    mesh.parent.worldToLocal(holder.localToWorld(p));
    mesh.position.set(p.x, p.y, p.z);
    lifted = true;
  }
  if (lifted) scene.updateMatrixWorld?.(true);
}

// The explode amount on screen, gliding toward the one asked for, per viewer.
type Glide = { scene: any; src: string; shown: number; goal: number; tilt: boolean; raf: number | null; last: number };
const glides = new WeakMap<any, Glide>();
/** How quickly the parts catch up with the slider (ms to cover ~63% of the gap). */
const GLIDE_MS = 110;

/**
 * Applies percentage-based exploded view displacement to the 3D model.
 *
 * The parts glide to the new amount over a few frames instead of jumping, so
 * dragging the slider (or clicking along it, or typing a value) moves them
 * smoothly; the camera follows along with them.
 *
 * @param modelViewer - <model-viewer> DOM element or container
 * @param explodePercent - Explosion percentage from 0 (original model) to 100 (maximum separation)
 * @param options.tilt - Move the camera with the parts (default true). Off when
 *   an animation drives the camera itself.
 * @param options.smooth - Glide (default true). Off for timeline playback,
 *   which already gives a value for every frame.
 */
export function applyModelExplode(
  modelViewer: any,
  explodePercent: number,
  options: { tilt?: boolean; smooth?: boolean } = {}
) {
  if (!modelViewer) return;
  const scene = getThreeScene(modelViewer);
  if (!scene) return;
  const goal = Math.max(0, Math.min(100, explodePercent || 0)) / 100;
  const tilt = options.tilt !== false;

  let g = glides.get(modelViewer);
  // Another model in the viewer starts from assembled.
  const src = String(modelViewer.src || '');
  if (!g || g.scene !== scene || g.src !== src) {
    if (g?.raf != null) cancelAnimationFrame(g.raf);
    g = { scene, src, shown: 0, goal: 0, tilt, raf: null, last: 0 };
    glides.set(modelViewer, g);
  }
  g.goal = goal;
  g.tilt = tilt;

  if (options.smooth === false || typeof requestAnimationFrame !== 'function') {
    if (g.raf != null) cancelAnimationFrame(g.raf);
    g.raf = null;
    g.shown = goal;
    applyExplodeNow(modelViewer, goal * 100, { tilt });
    return;
  }
  if (g.shown === goal) {
    // Already there: still apply (a reload, or a fresh load at 0%).
    if (g.raf == null) applyExplodeNow(modelViewer, goal * 100, { tilt });
    return;
  }
  if (g.raf != null) return; // the running glide picks up the new goal

  const glide = g;
  glide.last = performance.now();
  const step = (now: number) => {
    const dt = Math.min(now - glide.last, 100);
    glide.last = now;
    const gap = glide.goal - glide.shown;
    glide.shown = Math.abs(gap) < 0.002 ? glide.goal : glide.shown + gap * (1 - Math.exp(-dt / GLIDE_MS));
    if (glides.get(modelViewer) !== glide || getThreeScene(modelViewer) !== glide.scene || String(modelViewer.src || '') !== glide.src) {
      glide.raf = null;
      return;
    }
    applyExplodeNow(modelViewer, glide.shown * 100, { tilt: glide.tilt });
    glide.raf = glide.shown === glide.goal ? null : requestAnimationFrame(step);
  };
  glide.raf = requestAnimationFrame(step);
}

function applyExplodeNow(modelViewer: any, explodePercent: number, options: { tilt?: boolean } = {}) {
  if (!modelViewer) return;

  const scene = getThreeScene(modelViewer);
  if (!scene) return;

  const factor = Math.max(0, Math.min(100, explodePercent || 0)) / 100;

  // Nothing has moved yet: don't measure (or split) the model until it explodes.
  const existing = viewerExplodeCache.get(modelViewer) || sceneExplodeCache.get(scene);
  if (factor === 0 && (!existing || !isCacheCurrent(existing, scene))) {
    // A fresh model at 0%: no tilt to keep or restore.
    tiltFrom.delete(modelViewer);
    lastEased.delete(modelViewer);
    markExploded(modelViewer, false);
    prepareWhenIdle(modelViewer, scene);
    return;
  }

  const cache = getOrInitExplodeCache(modelViewer, scene);
  if (!cache || cache.parts.size === 0) return;

  // Ease the whole move so parts lift off gently and settle softly.
  const eased = factor * factor * (3 - 2 * factor);
  markExploded(modelViewer, factor > 0);

  for (const rec of cache.splits) {
    rec.active = factor > 0;
    showSplit(rec);
  }

  // Position each part strictly relative to originalPosition without accumulating delta
  const turn = new THREE.Quaternion();
  for (const [mesh, state] of cache.parts) {
    if (factor === 0 || state.scaleFactor === 0) {
      mesh.position.set(state.originalPosition.x, state.originalPosition.y, state.originalPosition.z);
      if (state.originalQuaternion) mesh.quaternion.copy(state.originalQuaternion);
    } else {
      // localDirection holds the whole move to the flat lay.
      mesh.position.set(
        state.originalPosition.x + state.localDirection.x * eased,
        state.originalPosition.y + state.localDirection.y * eased,
        state.originalPosition.z + state.localDirection.z * eased
      );
      if (state.originalQuaternion && state.targetQuaternion) {
        turn.copy(state.originalQuaternion).slerp(state.targetQuaternion, eased);
        mesh.quaternion.set(turn.x, turn.y, turn.z, turn.w);
      }
    }

    if (mesh.matrixWorldNeedsUpdate !== undefined) {
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  scene.updateMatrixWorld?.(true);
  if (factor > 0) keepAboveFloor(scene, cache);
  if (options.tilt !== false) tiltCamera(modelViewer, eased, cache);

  // Queue a render frame in <model-viewer> without snapping the camera
  try {
    const sym = Object.getOwnPropertySymbols(modelViewer).find((s) => s.description === 'scene');
    const ms = sym ? modelViewer[sym] : null;
    // The ground shadow is drawn from the parts where they are now.
    ms?.queueShadowRender?.();
    if (ms && typeof ms.queueRender === 'function') {
      ms.queueRender();
    } else if (ms) {
      ms.isDirty = true;
    } else if (typeof modelViewer.requestUpdate === 'function') {
      modelViewer.requestUpdate();
    }
  } catch {
    if (typeof modelViewer.requestUpdate === 'function') {
      modelViewer.requestUpdate();
    }
  }
}
