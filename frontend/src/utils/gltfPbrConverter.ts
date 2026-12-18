/**
 * Converts a binary GLB whose materials rely solely on the archived
 * `KHR_materials_pbrSpecularGlossiness` extension into standard glTF 2.0
 * `pbrMetallicRoughness` materials.
 *
 * Why this exists: modern `@google/model-viewer` (v4) and three.js's
 * GLTFLoader have dropped support for `KHR_materials_pbrSpecularGlossiness`
 * (it was archived by the Khronos Group in favor of `pbrMetallicRoughness`).
 * A glTF/GLB that defines a material *only* via that extension — with no
 * `pbrMetallicRoughness` fallback — gets silently stripped of its color and
 * texture by these loaders, and renders as flat white. `flying_bee.glb` is
 * one such file: its materials carry `diffuseTexture` / `diffuseFactor`
 * under the spec-gloss extension and nothing else.
 *
 * This operates purely on the GLB's JSON chunk. Geometry, skinning,
 * animations, and the embedded binary buffer are copied through
 * byte-for-byte untouched, and texture images are re-pointed to (via the
 * same {index, texCoord} reference `baseColorTexture` and `diffuseTexture`
 * both use) rather than re-encoded, so there is no image quality loss.
 */

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_VERSION = 2;
const CHUNK_TYPE_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_TYPE_BIN = 0x004e4942; // 'BIN\0'

export interface GltfPbrConversionResult {
  blob: Blob;
  converted: boolean;
}

/**
 * Rewrites any material that leans on KHR_materials_pbrSpecularGlossiness
 * without a usable pbrMetallicRoughness.baseColorTexture fallback, mapping:
 *   diffuseTexture      -> pbrMetallicRoughness.baseColorTexture
 *   diffuseFactor       -> pbrMetallicRoughness.baseColorFactor
 *   glossinessFactor    -> pbrMetallicRoughness.roughnessFactor = 1 - glossiness
 *   specularFactor (avg)-> a heuristic metallicFactor (spec-gloss has no
 *                          direct metalness equivalent)
 * Returns true if any material was actually changed.
 */
function convertMaterialsInPlace(json: any): boolean {
  if (!json || !Array.isArray(json.materials)) return false;

  let changed = false;

  for (const material of json.materials) {
    const specGloss = material?.extensions?.KHR_materials_pbrSpecularGlossiness;
    if (!specGloss) continue;

    // Already has a working standard fallback texture — leave it alone.
    if (material.pbrMetallicRoughness?.baseColorTexture) continue;

    const pbr: any = { ...(material.pbrMetallicRoughness || {}) };

    if (specGloss.diffuseTexture) {
      // Identical {index, texCoord} shape as baseColorTexture — this reuses
      // the exact same embedded image/texture entry, no re-encoding.
      pbr.baseColorTexture = specGloss.diffuseTexture;
    }
    if (Array.isArray(specGloss.diffuseFactor)) {
      pbr.baseColorFactor = specGloss.diffuseFactor;
    }

    const glossiness = typeof specGloss.glossinessFactor === 'number' ? specGloss.glossinessFactor : 1.0;
    pbr.roughnessFactor = Math.max(0, Math.min(1, 1.0 - glossiness));

    if (typeof pbr.metallicFactor !== 'number') {
      const specular = Array.isArray(specGloss.specularFactor) ? specGloss.specularFactor : null;
      const specularAvg = specular ? (Number(specular[0]) + Number(specular[1]) + Number(specular[2])) / 3 : 0;
      // Spec-gloss has no direct metalness equivalent; a low, non-zero
      // default preserves a specular highlight without turning an
      // otherwise-diffuse surface into a mirror.
      pbr.metallicFactor = specularAvg > 0.6 ? 0.3 : 0.1;
    }

    material.pbrMetallicRoughness = pbr;
    delete material.extensions.KHR_materials_pbrSpecularGlossiness;
    if (material.extensions && Object.keys(material.extensions).length === 0) {
      delete material.extensions;
    }
    changed = true;
  }

  if (changed) {
    if (Array.isArray(json.extensionsUsed)) {
      json.extensionsUsed = json.extensionsUsed.filter((e: string) => e !== 'KHR_materials_pbrSpecularGlossiness');
      if (json.extensionsUsed.length === 0) delete json.extensionsUsed;
    }
    if (Array.isArray(json.extensionsRequired)) {
      json.extensionsRequired = json.extensionsRequired.filter((e: string) => e !== 'KHR_materials_pbrSpecularGlossiness');
      if (json.extensionsRequired.length === 0) delete json.extensionsRequired;
    }
  }

  return changed;
}

/**
 * Rebuilds a binary GLB from a (possibly edited) JSON chunk plus the
 * original BIN chunk bytes, padding each to the 4-byte boundary the glTF
 * 2.0 binary container format requires (JSON padded with spaces, BIN
 * padded with zero bytes, per spec).
 */
function rebuildGlb(json: any, binChunk: Uint8Array | null): ArrayBuffer {
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPadding = (4 - (jsonBytes.length % 4)) % 4;
  if (jsonPadding > 0) {
    const padded = new Uint8Array(jsonBytes.length + jsonPadding);
    padded.set(jsonBytes);
    padded.fill(0x20, jsonBytes.length); // ASCII space
    jsonBytes = padded;
  }

  let binBytes: Uint8Array | null = null;
  if (binChunk && binChunk.length > 0) {
    const binPadding = (4 - (binChunk.length % 4)) % 4;
    if (binPadding > 0) {
      const padded = new Uint8Array(binChunk.length + binPadding); // zero-filled by default
      padded.set(binChunk);
      binBytes = padded;
    } else {
      binBytes = binChunk;
    }
  }

  const CHUNK_HEADER_SIZE = 8;
  const GLB_HEADER_SIZE = 12;
  const totalSize =
    GLB_HEADER_SIZE +
    CHUNK_HEADER_SIZE + jsonBytes.length +
    (binBytes ? CHUNK_HEADER_SIZE + binBytes.length : 0);

  const out = new ArrayBuffer(totalSize);
  const view = new DataView(out);
  let offset = 0;

  view.setUint32(offset, GLB_MAGIC, true); offset += 4;
  view.setUint32(offset, GLB_VERSION, true); offset += 4;
  view.setUint32(offset, totalSize, true); offset += 4;

  view.setUint32(offset, jsonBytes.length, true); offset += 4;
  view.setUint32(offset, CHUNK_TYPE_JSON, true); offset += 4;
  new Uint8Array(out, offset, jsonBytes.length).set(jsonBytes);
  offset += jsonBytes.length;

  if (binBytes) {
    view.setUint32(offset, binBytes.length, true); offset += 4;
    view.setUint32(offset, CHUNK_TYPE_BIN, true); offset += 4;
    new Uint8Array(out, offset, binBytes.length).set(binBytes);
    offset += binBytes.length;
  }

  return out;
}

function toBlob(buffer: ArrayBuffer): Blob {
  return new Blob([buffer], { type: 'model/gltf-binary' });
}

/**
 * Reads a GLB binary and, if any material relies on
 * KHR_materials_pbrSpecularGlossiness without a usable standard fallback,
 * rewrites it to pbrMetallicRoughness in place. Non-GLB input (a plain
 * .gltf JSON, a non-binary buffer, or anything that fails to parse) and
 * GLBs needing no change are returned as-is with `converted: false`.
 */
export async function convertGltfPbrIfNeeded(input: ArrayBuffer | Blob): Promise<GltfPbrConversionResult> {
  const buffer = input instanceof Blob ? await input.arrayBuffer() : input;

  if (buffer.byteLength < 12) {
    return { blob: toBlob(buffer), converted: false };
  }

  const header = new DataView(buffer, 0, 12);
  if (header.getUint32(0, true) !== GLB_MAGIC) {
    // Not a binary GLB container (e.g. a .gltf JSON file) — nothing this
    // utility can safely rewrite.
    return { blob: toBlob(buffer), converted: false };
  }

  let offset = 12;
  let jsonChunk: { start: number; length: number } | null = null;
  let binChunk: Uint8Array | null = null;

  while (offset + 8 <= buffer.byteLength) {
    const chunkHeader = new DataView(buffer, offset, 8);
    const chunkLength = chunkHeader.getUint32(0, true);
    const chunkType = chunkHeader.getUint32(4, true);
    const chunkStart = offset + 8;
    if (chunkStart + chunkLength > buffer.byteLength) break;

    if (chunkType === CHUNK_TYPE_JSON && !jsonChunk) {
      jsonChunk = { start: chunkStart, length: chunkLength };
    } else if (chunkType === CHUNK_TYPE_BIN && !binChunk) {
      binChunk = new Uint8Array(buffer.slice(chunkStart, chunkStart + chunkLength));
    }
    offset = chunkStart + chunkLength;
  }

  if (!jsonChunk) {
    return { blob: toBlob(buffer), converted: false };
  }

  let json: any;
  try {
    const jsonText = new TextDecoder().decode(new Uint8Array(buffer, jsonChunk.start, jsonChunk.length));
    json = JSON.parse(jsonText);
  } catch {
    return { blob: toBlob(buffer), converted: false };
  }

  const hasSpecGloss =
    Array.isArray(json.materials) &&
    json.materials.some((m: any) => !!m?.extensions?.KHR_materials_pbrSpecularGlossiness);
  if (!hasSpecGloss) {
    return { blob: toBlob(buffer), converted: false };
  }

  const changed = convertMaterialsInPlace(json);
  if (!changed) {
    return { blob: toBlob(buffer), converted: false };
  }

  const rebuilt = rebuildGlb(json, binChunk);
  return { blob: new Blob([rebuilt], { type: 'model/gltf-binary' }), converted: true };
}

/** Name of the node this app puts above a file's own roots to turn it. */
const TURN_NODE = 'sm_turn';

/**
 * Turns the model inside a .glb about the vertical axis, so a file made facing
 * the wrong way is right everywhere it is shown (editor, cards, published page,
 * AR). Only the node tree changes; geometry and textures are copied through.
 * Returns null when the input is not a readable .glb.
 */
export async function turnGlb(input: ArrayBuffer | Blob, degrees: number): Promise<Blob | null> {
  const buffer = input instanceof Blob ? await input.arrayBuffer() : input;
  if (buffer.byteLength < 20 || new DataView(buffer).getUint32(0, true) !== GLB_MAGIC) return null;

  let json: any = null;
  let binChunk: Uint8Array | null = null;
  for (let offset = 12; offset + 8 <= buffer.byteLength; ) {
    const header = new DataView(buffer, offset, 8);
    const length = header.getUint32(0, true);
    const type = header.getUint32(4, true);
    const start = offset + 8;
    if (start + length > buffer.byteLength) return null;
    if (type === CHUNK_TYPE_JSON) {
      try {
        json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, length)));
      } catch {
        return null;
      }
    } else if (type === CHUNK_TYPE_BIN && !binChunk) {
      binChunk = new Uint8Array(buffer.slice(start, start + length));
    }
    offset = start + length;
  }
  if (!json?.nodes?.length || !json.scenes?.length) return null;

  for (const scene of json.scenes) {
    if (!scene.nodes?.length) continue;
    const only = scene.nodes.length === 1 ? json.nodes[scene.nodes[0]] : null;
    // Turned before: add to that turn instead of stacking another node.
    const turn = only?.name === TURN_NODE ? only : { name: TURN_NODE, children: scene.nodes };
    if (turn !== only) scene.nodes = [json.nodes.push(turn) - 1];
    const before = turn.rotation ? 2 * Math.atan2(turn.rotation[1], turn.rotation[3]) : 0;
    const half = (before + (degrees * Math.PI) / 180) / 2;
    turn.rotation = [0, Math.sin(half), 0, Math.cos(half)];
  }
  return toBlob(rebuildGlb(json, binChunk));
}
