/**
 * Geometry readout for the Inspect panel: vertices, edges, textures, lines and
 * how many faces are triangles, quadrilaterals or N-gons.
 *
 * A loaded model only holds triangles (that is all the GPU draws), so the
 * original face shapes are rebuilt: triangles that share an edge and lie in the
 * same plane are treated as one face. Two such triangles make a quad, more
 * make an N-gon. This is an estimate of how the model was built.
 */

export interface GeometryInput {
  /** Flat x,y,z positions. */
  positions: ArrayLike<number>;
  /** Triangle corner indices; omitted when the positions are already triangle after triangle. */
  index?: ArrayLike<number> | null;
  /** How many times the model uses this geometry. */
  instances?: number;
}

export interface GeometryStats {
  /** Corner points, with points at the same place counted once. */
  vertices: number;
  /** Edges of the faces (the diagonal inside a quad is not an edge). */
  edges: number;
  /** Triangles that are drawn. */
  renderTriangles: number;
  /** Faces that are triangles. */
  triangleFaces: number;
  quadFaces: number;
  ngonFaces: number;
  /** Most sides on any N-gon (0 when there are none). */
  largestNgon: number;
}

export const EMPTY_GEOMETRY_STATS: GeometryStats = {
  vertices: 0,
  edges: 0,
  renderTriangles: 0,
  triangleFaces: 0,
  quadFaces: 0,
  ngonFaces: 0,
  largestNgon: 0,
};

/** Two neighbouring triangles count as one flat face when their normals agree this closely. */
const COPLANAR_DOT = 0.99995;
const QUANT = 1e4;

function analyzeOne(positions: ArrayLike<number>, index?: ArrayLike<number> | null) {
  const vertCount = Math.floor(positions.length / 3);
  const cornerCount = index ? index.length : vertCount;
  const triCount = Math.floor(cornerCount / 3);

  // Points at the same place become one vertex.
  const weld = new Int32Array(vertCount);
  const seen = new Map<string, number>();
  for (let i = 0; i < vertCount; i++) {
    const key =
      Math.round(positions[i * 3] * QUANT) + '_' + Math.round(positions[i * 3 + 1] * QUANT) + '_' + Math.round(positions[i * 3 + 2] * QUANT);
    let id = seen.get(key);
    if (id === undefined) {
      id = seen.size;
      seen.set(key, id);
    }
    weld[i] = id;
  }
  const vertices = seen.size;

  const corner = (t: number, k: number) => weld[index ? index[t * 3 + k] : t * 3 + k];
  const rawCorner = (t: number, k: number) => (index ? index[t * 3 + k] : t * 3 + k);

  // Face normals.
  const nx = new Float32Array(triCount);
  const ny = new Float32Array(triCount);
  const nz = new Float32Array(triCount);
  const valid = new Uint8Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const a = rawCorner(t, 0), b = rawCorner(t, 1), c = rawCorner(t, 2);
    const ux = positions[b * 3] - positions[a * 3], uy = positions[b * 3 + 1] - positions[a * 3 + 1], uz = positions[b * 3 + 2] - positions[a * 3 + 2];
    const vx = positions[c * 3] - positions[a * 3], vy = positions[c * 3 + 1] - positions[a * 3 + 1], vz = positions[c * 3 + 2] - positions[a * 3 + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z);
    if (len > 1e-12 && Number.isFinite(len)) {
      nx[t] = x / len; ny[t] = y / len; nz[t] = z / len; valid[t] = 1;
    }
  }

  // Which triangles meet at each edge.
  const edgeTris = new Map<number, number[]>();
  const vCount = vertices + 1;
  const edgeKey = (a: number, b: number) => (a < b ? a * vCount + b : b * vCount + a);
  for (let t = 0; t < triCount; t++) {
    const c0 = corner(t, 0), c1 = corner(t, 1), c2 = corner(t, 2);
    if (c0 === c1 || c1 === c2 || c0 === c2) continue; // collapsed to a line or point
    for (const [a, b] of [[c0, c1], [c1, c2], [c2, c0]]) {
      const k = edgeKey(a, b);
      const list = edgeTris.get(k);
      if (list) list.push(t);
      else edgeTris.set(k, [t]);
    }
  }

  // Join flat neighbours into faces.
  const parent = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) parent[t] = t;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  edgeTris.forEach((list) => {
    if (list.length !== 2) return; // open or shared by 3+: keep apart
    const [p, q] = list;
    if (!valid[p] || !valid[q]) return;
    if (nx[p] * nx[q] + ny[p] * ny[q] + nz[p] * nz[q] >= COPLANAR_DOT) parent[find(p)] = find(q);
  });

  // Sides of each face = its edges that border another face (or nothing).
  const sides = new Map<number, number>();
  let edges = 0;
  edgeTris.forEach((list) => {
    const roots = new Set(list.map(find));
    if (roots.size === 1 && list.length === 2) return; // inside one face
    edges++;
    roots.forEach((r) => sides.set(r, (sides.get(r) || 0) + 1));
  });
  // Triangles that collapsed contribute nothing; count each remaining face once.
  let triangleFaces = 0, quadFaces = 0, ngonFaces = 0, largestNgon = 0;
  const live = new Set<number>();
  for (let t = 0; t < triCount; t++) {
    const c0 = corner(t, 0), c1 = corner(t, 1), c2 = corner(t, 2);
    if (c0 === c1 || c1 === c2 || c0 === c2) continue;
    live.add(find(t));
  }
  live.forEach((r) => {
    const n = sides.get(r) || 3;
    if (n <= 3) triangleFaces++;
    else if (n === 4) quadFaces++;
    else {
      ngonFaces++;
      if (n > largestNgon) largestNgon = n;
    }
  });

  return { vertices, edges, renderTriangles: triCount, triangleFaces, quadFaces, ngonFaces, largestNgon };
}

/** Adds up the readout for every geometry of a model. */
export function analyzeGeometries(inputs: GeometryInput[]): GeometryStats {
  const total: GeometryStats = { ...EMPTY_GEOMETRY_STATS };
  for (const g of inputs) {
    const n = Math.max(1, g.instances ?? 1);
    const r = analyzeOne(g.positions, g.index);
    total.vertices += r.vertices * n;
    total.edges += r.edges * n;
    total.renderTriangles += r.renderTriangles * n;
    total.triangleFaces += r.triangleFaces * n;
    total.quadFaces += r.quadFaces * n;
    total.ngonFaces += r.ngonFaces * n;
    total.largestNgon = Math.max(total.largestNgon, r.largestNgon);
  }
  return total;
}

/** Different textures used by these materials (each picture counted once). */
export function countTextures(materials: any[]): number {
  const seen = new Set<string | number>();
  for (const m of materials) {
    if (!m) continue;
    for (const key of Object.keys(m)) {
      const v = m[key];
      if (v && v.isTexture) seen.add(v.uuid ?? v.id);
    }
  }
  return seen.size;
}

/** Line segments drawn by Line, LineLoop and LineSegments objects. */
export function countLineSegments(objects: any[]): number {
  let total = 0;
  for (const o of objects) {
    const g = o?.geometry;
    const pos = g?.attributes?.position;
    if (!pos) continue;
    const points = g.index ? g.index.count : pos.count;
    if (o.isLineSegments) total += Math.floor(points / 2);
    else if (o.isLineLoop) total += points;
    else if (o.isLine) total += Math.max(points - 1, 0);
  }
  return total;
}
