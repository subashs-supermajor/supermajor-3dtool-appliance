import * as THREE from 'three';
import {
  CustomAnimationClip,
  AnimationTrack,
  AnimationKeyframe,
  EasingType,
  AnimationTrackProperty,
  SceneAnimationConfig,
} from '../types';
import { getThreeScene, applyModelExplode } from './explodeModel';

// ==========================================
// 1. EASING FUNCTIONS
// ==========================================
export const EASING_FUNCTIONS: Record<EasingType, (t: number) => number> = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => t * (2 - t),
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeAuto: (t) => t * t * (3 - 2 * t),
  constant: (t) => (t < 1 ? 0 : 1),
  smooth: (t) => t * t * (3 - 2 * t),
  cubic: (t) => t * t * t,
  quartic: (t) => t * t * t * t,
  quintic: (t) => t * t * t * t * t,
  back: (t) => {
    const s = 1.70158;
    return t * t * ((s + 1) * t - s);
  },
  elastic: (t) => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    return -Math.pow(2, 10 * (t - 1)) * Math.sin(((t - 1.1) * 2 * Math.PI) / 0.4);
  },
  bounce: (t) => {
    let n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
};

export function evaluateEasing(type: EasingType = 'easeInOut', t: number): number {
  const fn = EASING_FUNCTIONS[type] || EASING_FUNCTIONS.easeInOut;
  return fn(Math.max(0, Math.min(1, t)));
}

// ==========================================
// 2. INTERPOLATION HELPERS
// ==========================================
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpDegrees(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVector3(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  t: number
): { x: number; y: number; z: number } {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
  };
}

export function lerpColor(hexA: string, hexB: string, t: number): string {
  try {
    const cleanA = hexA.replace('#', '');
    const cleanB = hexB.replace('#', '');
    const numA = parseInt(cleanA, 16);
    const numB = parseInt(cleanB, 16);

    const rA = (numA >> 16) & 255;
    const gA = (numA >> 8) & 255;
    const bA = numA & 255;

    const rB = (numB >> 16) & 255;
    const gB = (numB >> 8) & 255;
    const bB = numB & 255;

    const r = Math.round(lerp(rA, rB, t));
    const g = Math.round(lerp(gA, gB, t));
    const b = Math.round(lerp(bA, bB, t));

    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  } catch {
    return hexB;
  }
}

// ==========================================
// 3. TRACK VALUE EVALUATOR
// ==========================================
export function evaluateTrackValue(track: AnimationTrack, time: number): any {
  if (!track.keyframes || track.keyframes.length === 0) return null;

  // Sort keyframes by time
  const sorted = [...track.keyframes].sort((a, b) => a.time - b.time);

  if (time <= sorted[0].time) {
    return sorted[0].value;
  }
  if (time >= sorted[sorted.length - 1].time) {
    return sorted[sorted.length - 1].value;
  }

  // Find surrounding keyframes
  let prev = sorted[0];
  let next = sorted[1];
  for (let i = 0; i < sorted.length - 1; i++) {
    if (time >= sorted[i].time && time <= sorted[i + 1].time) {
      prev = sorted[i];
      next = sorted[i + 1];
      break;
    }
  }

  const range = next.time - prev.time;
  if (range <= 0.0001) return prev.value;

  const rawRatio = (time - prev.time) / range;
  const easedRatio = evaluateEasing(next.easing || 'easeInOut', rawRatio);

  const p = track.property;

  // Numbers (position.x, opacity, explode, fov, etc.)
  if (typeof prev.value === 'number' && typeof next.value === 'number') {
    return lerp(prev.value, next.value, easedRatio);
  }

  // Vectors {x, y, z}
  if (
    typeof prev.value === 'object' &&
    prev.value !== null &&
    'x' in prev.value &&
    typeof next.value === 'object' &&
    next.value !== null &&
    'x' in next.value
  ) {
    if (p.includes('rotation')) {
      return {
        x: lerpDegrees(prev.value.x, next.value.x, easedRatio),
        y: lerpDegrees(prev.value.y, next.value.y, easedRatio),
        z: lerpDegrees(prev.value.z, next.value.z, easedRatio),
      };
    }
    return lerpVector3(prev.value, next.value, easedRatio);
  }

  // Colors
  if (
    typeof prev.value === 'string' &&
    typeof next.value === 'string' &&
    prev.value.startsWith('#') &&
    next.value.startsWith('#')
  ) {
    return lerpColor(prev.value, next.value, easedRatio);
  }

  // Camera Orbit strings ("deg deg %")
  if (p === 'camera.orbit' && typeof prev.value === 'string' && typeof next.value === 'string') {
    try {
      const matchA = prev.value.match(/(-?\d+(?:\.\d+)?)deg\s+(-?\d+(?:\.\d+)?)deg\s+(\d+(?:\.\d+)?)%/);
      const matchB = next.value.match(/(-?\d+(?:\.\d+)?)deg\s+(-?\d+(?:\.\d+)?)deg\s+(\d+(?:\.\d+)?)%/);
      if (matchA && matchB) {
        const theta = lerp(parseFloat(matchA[1]), parseFloat(matchB[1]), easedRatio);
        const phi = lerp(parseFloat(matchA[2]), parseFloat(matchB[2]), easedRatio);
        const radius = lerp(parseFloat(matchA[3]), parseFloat(matchB[3]), easedRatio);
        return `${theta.toFixed(1)}deg ${phi.toFixed(1)}deg ${radius.toFixed(0)}%`;
      }
    } catch {}
  }

  // Step booleans / strings
  return easedRatio >= 0.5 ? next.value : prev.value;
}

// ==========================================
// 4. ANIMATABLE NODE HIERARCHY DETECTION
// ==========================================
export interface AnimatableNodeInfo {
  id: string; // unique node key / name
  name: string;
  type: 'root' | 'mesh' | 'group' | 'bone' | 'material' | 'camera' | 'scene';
  threeObject?: any;
  hasGeometry?: boolean;
  children?: AnimatableNodeInfo[];
}

export function inspectAnimatableNodes(modelViewer: any): AnimatableNodeInfo[] {
  if (!modelViewer) return [];
  const scene = getThreeScene(modelViewer);
  if (!scene) return [];

  const results: AnimatableNodeInfo[] = [
    { id: 'root', name: 'Entire Model (Root)', type: 'root' },
    { id: 'camera', name: 'Camera', type: 'camera' },
    { id: 'scene', name: 'Scene & Explode', type: 'scene' },
  ];

  const partMap = new Map<string, AnimatableNodeInfo>();

  scene.traverse?.((obj: any) => {
    const objName = obj.name || '';
    const lower = objName.toLowerCase();
    if (
      lower.includes('shadow') ||
      lower.includes('ground') ||
      lower.includes('grid') ||
      lower.includes('floor') ||
      (obj as any).__isMaterialHighlight
    ) {
      return;
    }

    if (obj.isMesh || (obj.isGroup && obj.children.length > 0) || obj.isBone) {
      const displayName = objName || (obj.isMesh ? `Part ${partMap.size + 1}` : `Group ${partMap.size + 1}`);
      const partKey = objName || `node_${obj.uuid || partMap.size + 1}`;

      if (!partMap.has(partKey)) {
        partMap.set(partKey, {
          id: partKey,
          name: displayName,
          type: obj.isMesh ? 'mesh' : obj.isBone ? 'bone' : 'group',
          threeObject: obj,
          hasGeometry: Boolean(obj.geometry),
        });
      }
    }
  });

  results.push(...Array.from(partMap.values()));
  return results;
}

// ==========================================
// 5. RUNTIME ANIMATION APPLIER
// ==========================================

/**
 * Walks up from whatever `getThreeScene` returned to model-viewer's `ModelScene`
 * — the node that owns `queueRender()` and the `models` array. Returns the best
 * available node if the real ModelScene can't be reached.
 */
export function getModelScene(modelViewer: any): any | null {
  let scene = getThreeScene(modelViewer);
  if (!scene) return null;
  let node: any = scene;
  while (node && typeof node.queueRender !== 'function' && node.parent) {
    node = node.parent;
  }
  return node && typeof node.queueRender === 'function' ? node : scene;
}

/**
 * Flags model-viewer to repaint the next frame. model-viewer only renders
 * on-demand, so after mutating an Object3D directly (gizmo drag, keyframe
 * apply) nothing shows on screen until the scene is marked dirty.
 */
export function queueModelViewerRender(modelViewer: any) {
  const ms = getModelScene(modelViewer);
  try {
    if (ms && typeof ms.queueRender === 'function') ms.queueRender();
    else if (ms) ms.isDirty = true;
  } catch {}
}

let lastShadowBoundsUpdate = 0;

/**
 * Marks the contact shadow dirty so it follows position, rotation, and scale
 * animations in real time while throttling expensive bounding-box traversals.
 */
export function refreshModelViewerShadow(modelViewer: any, forceBounds = false, skipBoundsUpdate = false) {
  const ms = getModelScene(modelViewer);
  if (!ms) return;
  try {
    if (!skipBoundsUpdate) {
      const now = performance.now();
      if (forceBounds || now - lastShadowBoundsUpdate > 150) {
        lastShadowBoundsUpdate = now;
        if (typeof ms.updateBoundingBox === 'function') ms.updateBoundingBox();
        if (typeof ms.updateShadow === 'function') ms.updateShadow();
      }
    }
    if (typeof ms.queueShadowRender === 'function') {
      ms.queueShadowRender();
    } else if (ms.shadow) {
      ms.shadow.needsUpdate = true;
    }
  } catch {}
  queueModelViewerRender(modelViewer);
}

/** Detects whether an object is model-viewer's shadow camera, shadow catcher, grid, or non-model utility node. */
export function isShadowOrUtilityNode(obj: any): boolean {
  if (!obj) return true;
  if (obj.isCamera) return true;
  if (obj.userData?.noHit === true) return true;
  if (obj.__isMaterialHighlight || obj.name === '__material_highlight__' || obj.name === '__supermajor_3d_grid__') return true;

  let parent = obj.parent;
  while (parent) {
    if (parent.isCamera) return true;
    parent = parent.parent;
  }

  const name = (obj.name || '').toLowerCase();
  if (
    name === 'shadow' ||
    name.includes('shadow') ||
    name.includes('ground') ||
    name.includes('grid') ||
    name.includes('floor') ||
    name === 'pivot' ||
    name === 'target'
  ) {
    return true;
  }

  if (obj.isMesh) {
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    if (mats.some((m: any) => m && (m.isShadowMaterial || m.isMeshDepthMaterial))) {
      return true;
    }
  }

  if (obj.children && obj.children.length > 0) {
    for (const child of obj.children) {
      if (child.isCamera || child.userData?.noHit === true) return true;
      if (child.isMesh) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        if (mats.some((m: any) => m && (m.isShadowMaterial || m.isMeshDepthMaterial))) {
          return true;
        }
      }
    }
  }

  return false;
}

/** Find the actual loaded model Object3D inside model-viewer's scene graph (strictly excluding shadow & utility nodes). */
function findModelRoot(scene: any): any | null {
  if (!scene) return null;

  // 1. Preferred: model-viewer's ModelScene exposes .currentModel or .models
  let msNode: any = scene;
  while (msNode && !Array.isArray(msNode.models) && !msNode.currentModel && msNode.parent) {
    msNode = msNode.parent;
  }
  if (msNode) {
    if (msNode.currentModel && !isShadowOrUtilityNode(msNode.currentModel)) {
      return msNode.currentModel;
    }
    if (Array.isArray(msNode.models) && msNode.models[0] && !isShadowOrUtilityNode(msNode.models[0])) {
      return msNode.models[0];
    }
  }

  // 2. Otherwise, check "Target" group for the actual loaded model child (skipping shadow)
  let target: any = null;
  scene.traverse?.((o: any) => {
    if (!target && o.name === 'Target') target = o;
  });
  if (target && target.children && target.children.length > 0) {
    const modelChild = target.children.find((c: any) => {
      if (isShadowOrUtilityNode(c)) return false;
      let hasGeometry = false;
      c.traverse?.((sub: any) => {
        if (sub.isMesh && !isShadowOrUtilityNode(sub)) hasGeometry = true;
      });
      return hasGeometry || (c.children && c.children.length > 0);
    });
    if (modelChild) return modelChild;
  }

  // 3. Fallback: first non-utility child with real geometric meshes
  for (const child of (scene.children || [])) {
    if (isShadowOrUtilityNode(child)) continue;
    let hasGeometry = false;
    child.traverse?.((sub: any) => {
      if (sub.isMesh && !isShadowOrUtilityNode(sub)) hasGeometry = true;
    });
    if (hasGeometry) {
      return child;
    }
  }

  return null;
}

/**
 * Resolves the live Three.js Object3D that a transform track / gizmo targets.
 * `nodeId` of 'root'/'model' (or empty) resolves to the loaded model root;
 * 'camera'/'scene' have no direct Object3D and return null; anything else is
 * matched by node name or `node_<uuid>` against the scene graph.
 */
export function resolveAnimTargetObject(modelViewer: any, nodeId: string): any | null {
  const scene = getThreeScene(modelViewer);
  if (!scene) return null;
  if (!nodeId || nodeId === 'root' || nodeId === 'model') return findModelRoot(scene);
  if (nodeId === 'camera' || nodeId === 'scene') return null;
  let found: any = null;
  scene.traverse?.((o: any) => {
    if (!found && !isShadowOrUtilityNode(o) && (o.name === nodeId || `node_${o.uuid}` === nodeId)) {
      found = o;
    }
  });
  return found || findModelRoot(scene);
}

export function applyAnimationEvaluations(modelViewer: any, clip: CustomAnimationClip, time: number) {
  if (!modelViewer || !clip || !clip.tracks) return;

  const scene = getThreeScene(modelViewer);
  if (!scene) return;

  for (const track of clip.tracks) {
    if (!track.keyframes || track.keyframes.length === 0) continue;
    const value = evaluateTrackValue(track, time);
    if (value === null || value === undefined) continue;

    // 1. Camera Tracks
    if (track.targetType === 'camera' || track.targetNodeId === 'camera') {
      if (track.property === 'camera.orbit') {
        modelViewer.cameraOrbit = String(value);
      } else if (track.property === 'camera.fov') {
        modelViewer.fieldOfView = `${value}deg`;
      } else if (track.property === 'camera.target') {
        modelViewer.cameraTarget = String(value);
      }
      continue;
    }

    // 2. Scene Explode Track
    if (track.property === 'scene.explode') {
      // A clip that moves the camera itself keeps its own camera path.
      applyModelExplode(modelViewer, Number(value), {
        tilt: !clip.tracks.some((t: any) => t.property === 'camera.orbit'),
        smooth: false, // playback gives a value for every frame already
      });
      continue;
    }

    // 3. Find target object in Three.js scene
    let targetObj: any = null;
    if (track.targetNodeId === 'root' || track.targetType === 'model') {
      targetObj = findModelRoot(scene);
    } else if (track.targetNodeId && track.targetNodeId !== '') {
      // Named mesh / group
      scene.traverse?.((o: any) => {
        if (!targetObj && (o.name === track.targetNodeId || `node_${o.uuid}` === track.targetNodeId)) {
          targetObj = o;
        }
      });
    }

    if (!targetObj) continue;

    // Cache original transforms once before animation mutates them
    if (targetObj.userData && !targetObj.userData.__origPosition) {
      targetObj.userData.__origPosition = targetObj.position.clone();
      targetObj.userData.__origRotation = targetObj.rotation.clone();
      targetObj.userData.__origScale = targetObj.scale.clone();
    }

    // Apply Transforms
    if (track.property === 'position') {
      if (typeof value === 'object' && value !== null && 'x' in value) {
        targetObj.position.set(Number(value.x) || 0, Number(value.y) || 0, Number(value.z) || 0);
      }
    } else if (track.property === 'position.x') {
      targetObj.position.x = Number(value);
    } else if (track.property === 'position.y') {
      targetObj.position.y = Number(value);
    } else if (track.property === 'position.z') {
      targetObj.position.z = Number(value);
    } else if (track.property === 'rotation') {
      if (typeof value === 'object' && value !== null && 'x' in value) {
        targetObj.rotation.set(
          THREE.MathUtils.degToRad(Number(value.x) || 0),
          THREE.MathUtils.degToRad(Number(value.y) || 0),
          THREE.MathUtils.degToRad(Number(value.z) || 0)
        );
      }
    } else if (track.property === 'rotation.x') {
      targetObj.rotation.x = THREE.MathUtils.degToRad(Number(value));
    } else if (track.property === 'rotation.y') {
      targetObj.rotation.y = THREE.MathUtils.degToRad(Number(value));
    } else if (track.property === 'rotation.z') {
      targetObj.rotation.z = THREE.MathUtils.degToRad(Number(value));
    } else if (track.property === 'scale') {
      if (typeof value === 'object' && value !== null && 'x' in value) {
        targetObj.scale.set(Number(value.x) || 1, Number(value.y) || 1, Number(value.z) || 1);
      }
    } else if (track.property === 'scale.x') {
      targetObj.scale.x = Number(value);
    } else if (track.property === 'scale.y') {
      targetObj.scale.y = Number(value);
    } else if (track.property === 'scale.z') {
      targetObj.scale.z = Number(value);
    } else if (track.property === 'visibility') {
      targetObj.visible = Boolean(value);
    } else if (track.property === 'opacity') {
      targetObj.traverse?.((child: any) => {
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m: any) => {
            // The material's own look, put back by resetModelTransforms.
            const ud = m.userData || (m.userData = {});
            if (!ud.__smBeforeOpacityAnim) ud.__smBeforeOpacityAnim = { transparent: m.transparent, opacity: m.opacity };
            m.transparent = value < 1.0;
            m.opacity = Math.max(0, Math.min(1, value));
            m.needsUpdate = true;
          });
        }
      });
    }
  }

  // model-viewer renders on-demand — make sure the frame we just evaluated
  // actually reaches the screen. Skip updateBoundingBox() during explode-only
  // playback because ModelScene.updateBoundingBox() detaches/re-attaches the
  // model and traverses all vertices on the CPU, causing visible flickering.
  const hasPositionOrScaleTrack = clip.tracks.some(
    (t) =>
      t.property === 'position' ||
      t.property.startsWith('position.') ||
      t.property === 'scale' ||
      t.property.startsWith('scale.')
  );
  refreshModelViewerShadow(modelViewer, false, !hasPositionOrScaleTrack);
}

/**
 * Resets all model and node transforms back to default rest pose (position: 0, rotation: 0, scale: 1).
 * Used when an animation is removed, deleted, or cleared.
 */
export function resetModelTransforms(modelViewer: any) {
  if (!modelViewer) return;
  const scene = getThreeScene(modelViewer);
  if (!scene) return;

  const root = findModelRoot(scene);
  if (root) {
    if (root.userData?.__origPosition) {
      root.position.copy(root.userData.__origPosition);
    }
    if (root.userData?.__origRotation) {
      root.rotation.copy(root.userData.__origRotation);
    }
    if (root.userData?.__origScale) {
      root.scale.copy(root.userData.__origScale);
    }
    root.visible = true;
    root.updateMatrixWorld?.(true);
  }

  scene.traverse?.((obj: any) => {
    if (!isShadowOrUtilityNode(obj) && obj !== scene) {
      if (obj.userData?.__origPosition) {
        obj.position.copy(obj.userData.__origPosition);
      }
      if (obj.userData?.__origRotation) {
        obj.rotation.copy(obj.userData.__origRotation);
      }
      if (obj.userData?.__origScale) {
        obj.scale.copy(obj.userData.__origScale);
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m: any) => {
          // Undo an opacity animation only; otherwise the material is as authored.
          const before = m.userData?.__smBeforeOpacityAnim;
          if (!before) return;
          m.transparent = before.transparent;
          m.opacity = before.opacity;
          delete m.userData.__smBeforeOpacityAnim;
          m.needsUpdate = true;
        });
      }
      obj.updateMatrixWorld?.(true);
    }
  });

  refreshModelViewerShadow(modelViewer);
}

// ==========================================
// 6. ANIMATION PRESET GENERATORS
// ==========================================

/**
 * Generates a 360° Spin turntable animation
 */
export function createTurntableClip(opts: {
  name?: string;
  axis?: 'Y' | 'X' | 'Z';
  direction?: 'cw' | 'ccw';
  duration?: number;
  loop?: boolean;
  easing?: EasingType;
}): CustomAnimationClip {
  const duration = opts.duration || 6;
  const mult = opts.direction === 'ccw' ? -1 : 1;
  const easing = opts.easing || 'linear';

  return {
    id: `anim_turntable_${Date.now()}`,
    name: opts.name || '360° Product Spin',
    type: 'turntable',
    duration,
    fps: 30,
    loop: opts.loop ?? true,
    speed: 1,
    tracks: [
      {
        id: `trk_root_rot_${Date.now()}`,
        targetType: 'model',
        targetNodeId: 'root',
        targetName: 'Entire Model',
        property: 'rotation',
        keyframes: [
          { id: 'kf_0', time: 0, value: { x: 0, y: 0, z: 0 }, easing },
          { id: 'kf_1', time: duration / 2, value: { x: 0, y: 180 * mult, z: 0 }, easing },
          { id: 'kf_2', time: duration, value: { x: 0, y: 360 * mult, z: 0 }, easing },
        ],
      },
    ],
  };
}

/**
 * Generates an Exploded View animation
 */
export function createExplodeClip(opts: {
  name?: string;
  duration?: number;
  start?: number;
  end?: number;
  easing?: EasingType;
}): CustomAnimationClip {
  const duration = opts.duration || 4;
  const start = opts.start ?? 0;
  const end = opts.end ?? 100;
  const easing = opts.easing || 'easeInOut';

  return {
    id: `anim_explode_${Date.now()}`,
    name: opts.name || 'Exploded View Assembly',
    type: 'explode',
    duration,
    fps: 30,
    loop: true,
    pingPong: true,
    speed: 1,
    tracks: [
      {
        id: `trk_scene_explode_${Date.now()}`,
        targetType: 'scene',
        targetNodeId: 'scene',
        targetName: 'Model Explode',
        property: 'scene.explode',
        keyframes: [
          { id: 'kf_0', time: 0, value: start, easing },
          { id: 'kf_1', time: duration, value: end, easing },
        ],
      },
    ],
  };
}

/**
 * Generates an Assembly animation (reverse explode into place)
 */
export function createAssembleClip(opts: {
  name?: string;
  duration?: number;
  easing?: EasingType;
}): CustomAnimationClip {
  const duration = opts.duration || 3.5;
  const easing = opts.easing || 'easeOut';

  return {
    id: `anim_assemble_${Date.now()}`,
    name: opts.name || 'Product Assembly',
    type: 'assemble',
    duration,
    fps: 30,
    loop: false,
    speed: 1,
    tracks: [
      {
        id: `trk_assemble_${Date.now()}`,
        targetType: 'scene',
        targetNodeId: 'scene',
        targetName: 'Assembly Sequence',
        property: 'scene.explode',
        keyframes: [
          { id: 'kf_0', time: 0, value: 100, easing },
          { id: 'kf_1', time: duration, value: 0, easing },
        ],
      },
    ],
  };
}

/**
 * Generates a Camera Showcase animation
 */
export function createCameraShowcaseClip(opts: {
  name?: string;
  duration?: number;
}): CustomAnimationClip {
  const duration = opts.duration || 8;

  return {
    id: `anim_cam_${Date.now()}`,
    name: opts.name || 'Camera Showcase',
    type: 'camera',
    duration,
    fps: 30,
    loop: true,
    speed: 1,
    tracks: [
      {
        id: `trk_cam_orbit_${Date.now()}`,
        targetType: 'camera',
        targetNodeId: 'camera',
        targetName: 'Camera Orbit',
        property: 'camera.orbit',
        keyframes: [
          { id: 'kf_0', time: 0, value: '0deg 75deg 115%', easing: 'easeInOut' },
          { id: 'kf_1', time: duration * 0.33, value: '90deg 60deg 105%', easing: 'easeInOut' },
          { id: 'kf_2', time: duration * 0.66, value: '180deg 75deg 115%', easing: 'easeInOut' },
          { id: 'kf_3', time: duration, value: '360deg 75deg 115%', easing: 'easeInOut' },
        ],
      },
      {
        id: `trk_cam_fov_${Date.now()}`,
        targetType: 'camera',
        targetNodeId: 'camera',
        targetName: 'Field of View',
        property: 'camera.fov',
        keyframes: [
          { id: 'kf_fov_0', time: 0, value: 45, easing: 'easeInOut' },
          { id: 'kf_fov_1', time: duration * 0.5, value: 35, easing: 'easeInOut' },
          { id: 'kf_fov_2', time: duration, value: 45, easing: 'easeInOut' },
        ],
      },
    ],
  };
}

/**
 * Generates a Custom Blank animation
 */
export function createCustomBlankClip(name: string = 'Animation 1', duration: number = 4): CustomAnimationClip {
  return {
    id: `anim_custom_${Date.now()}`,
    name,
    type: 'custom',
    duration,
    fps: 30,
    loop: true,
    speed: 1,
    markIn: 0,
    markOut: duration,
    playbackType: 'single',
    tracks: [
      {
        id: `trk_root_rot_${Date.now()}`,
        targetType: 'model',
        targetNodeId: 'root',
        targetName: 'Entire Model Rotation',
        property: 'rotation',
        keyframes: [
          { id: 'kf_0', time: 0, value: { x: 0, y: 0, z: 0 }, easing: 'easeAuto' },
          { id: 'kf_1', time: duration, value: { x: 0, y: 360, z: 0 }, easing: 'easeAuto' },
        ],
      },
    ],
  };
}

/**
 * Creates default Vectary animation clip with 0s - 4s Master Handlers
 */
// Kept in its own module (no three.js) so the app's start-up code can use it.
export { createDefaultVectaryClip } from './defaultAnimationClip';

/**
 * Inverts an animation clip by reversing the time of all keyframes (Vectary feature)
 */
export function invertAnimationClip(clip: CustomAnimationClip): CustomAnimationClip {
  const duration = clip.duration || 4;
  return {
    ...clip,
    tracks: (clip.tracks || []).map((t) => ({
      ...t,
      keyframes: (t.keyframes || [])
        .map((k) => ({
          ...k,
          time: Number(Math.max(0, duration - k.time).toFixed(2)),
        }))
        .sort((a, b) => a.time - b.time),
    })),
  };
}

/**
 * Duplicates an animation clip
 */
export function duplicateAnimationClip(clip: CustomAnimationClip): CustomAnimationClip {
  return {
    ...JSON.parse(JSON.stringify(clip)),
    id: `anim_copy_${Date.now()}`,
    name: `${clip.name} (Copy)`,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Proportionally scales all keyframes when dragging a Master Handler
 */
export function scaleKeyframesProportionally(
  clip: CustomAnimationClip,
  oldDuration: number,
  newDuration: number
): CustomAnimationClip {
  if (oldDuration <= 0 || newDuration <= 0) return clip;
  const ratio = newDuration / oldDuration;

  return {
    ...clip,
    duration: Number(newDuration.toFixed(2)),
    markOut: clip.markOut !== undefined ? Number((clip.markOut * ratio).toFixed(2)) : newDuration,
    tracks: (clip.tracks || []).map((t) => ({
      ...t,
      keyframes: (t.keyframes || []).map((k) => ({
        ...k,
        time: Number((k.time * ratio).toFixed(2)),
      })),
    })),
  };
}
