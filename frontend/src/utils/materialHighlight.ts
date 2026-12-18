import * as THREE from 'three';
import { getThreeScene } from './explodeModel';

const HIGHLIGHT_TAG = '__material_highlight__';

let activeHighlightRaf: number | null = null;
let activeHighlightTimeout: any = null;
let activeOrbitRaf: number | null = null;
// The glide to a clicked part. Kept apart from activeOrbitRaf: clearing a highlight cancels that one.
let activeFocusRaf: number | null = null;

/** Stops any camera move in progress (orbit to a material, glide to a part). */
function stopCameraMoves() {
  if (activeOrbitRaf !== null) cancelAnimationFrame(activeOrbitRaf);
  if (activeFocusRaf !== null) cancelAnimationFrame(activeFocusRaf);
  activeOrbitRaf = null;
  activeFocusRaf = null;
}
const originalMaterialEmissives = new Map<any, { color: THREE.Color; intensity: number }>();

function triggerViewerRender(modelViewer: any) {
  if (!modelViewer) return;
  try {
    if (typeof modelViewer.requestUpdate === 'function') {
      modelViewer.requestUpdate();
    }
    const symbols = Object.getOwnPropertySymbols(modelViewer);
    for (const sym of symbols) {
      const desc = sym.description || '';
      if (desc.toLowerCase().includes('render') && typeof (modelViewer as any)[sym] === 'function') {
        try {
          (modelViewer as any)[sym]();
        } catch {}
      }
    }
    if (typeof modelViewer.jumpCameraToGoal === 'function') {
      modelViewer.jumpCameraToGoal();
    }
  } catch {}
}

/**
 * Clean up all existing highlight meshes, cancel in-flight animations, and restore original material emissive values.
 */
export function removeMaterialHighlight(modelViewer: any) {
  if (activeHighlightRaf !== null) {
    cancelAnimationFrame(activeHighlightRaf);
    activeHighlightRaf = null;
  }
  if (activeHighlightTimeout !== null) {
    clearTimeout(activeHighlightTimeout);
    activeHighlightTimeout = null;
  }
  if (activeOrbitRaf !== null) {
    cancelAnimationFrame(activeOrbitRaf);
    activeOrbitRaf = null;
  }

  // Restore original emissive properties
  originalMaterialEmissives.forEach((orig, mat) => {
    try {
      if (mat && mat.emissive) {
        mat.emissive.copy(orig.color);
        mat.emissiveIntensity = orig.intensity;
        mat.needsUpdate = true;
      }
    } catch {}
  });
  originalMaterialEmissives.clear();

  if (!modelViewer) return;
  const scene = getThreeScene(modelViewer);
  if (!scene) return;

  const toRemove: any[] = [];
  scene.traverse?.((obj: any) => {
    if (obj.name === HIGHLIGHT_TAG || (obj as any).__isMaterialHighlight) {
      toRemove.push(obj);
    }
  });

  for (const obj of toRemove) {
    if (obj.parent) {
      obj.parent.remove(obj);
    }
    obj.traverse?.((child: any) => {
      if (child.material) {
        try {
          if (Array.isArray(child.material)) {
            child.material.forEach((m: any) => m.dispose?.());
          } else {
            child.material.dispose?.();
          }
        } catch {}
      }
    });
  }

  triggerViewerRender(modelViewer);
}

/**
 * Normalizes a name for fuzzy matching across glTF materials and node names
 */
function normalizeName(name?: string): string {
  if (!name) return '';
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Checks if a specific material instance matches the target material name
 */
function isMaterialMatch(
  mat: any,
  targetMaterialName: string,
  totalMaterialsInScene: number,
  allMaterialNames: string[]
): boolean {
  if (!mat || !targetMaterialName) return false;
  const targetNorm = normalizeName(targetMaterialName);
  if (!targetNorm) return false;

  const isDefaultTarget =
    targetNorm === 'default' ||
    targetNorm === 'defaultmaterial' ||
    targetNorm === 'scene' ||
    (allMaterialNames.length <= 1 && allMaterialNames[0] && normalizeName(allMaterialNames[0]) === targetNorm);

  const matName = mat.name || '';
  const matNorm = normalizeName(matName);

  if (matNorm === targetNorm) return true;
  if (matName === targetMaterialName) return true;

  if (matNorm && targetNorm && (matNorm.includes(targetNorm) || targetNorm.includes(matNorm))) {
    return true;
  }

  if (isDefaultTarget && (totalMaterialsInScene <= 1 || !matName)) {
    return true;
  }

  return false;
}

/**
 * Checks if a mesh belongs to the target material or part name
 */
function meshMatchesMaterial(
  mesh: any,
  targetMaterialName: string,
  totalMaterialsInScene: number,
  allMaterialNames: string[]
): boolean {
  if (!targetMaterialName) return false;

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const mat of materials) {
    if (isMaterialMatch(mat, targetMaterialName, totalMaterialsInScene, allMaterialNames)) {
      return true;
    }
  }

  const meshName = mesh.name || '';
  const meshNorm = normalizeName(meshName);
  const targetNorm = normalizeName(targetMaterialName);
  if (meshNorm && targetNorm && (meshNorm === targetNorm || meshNorm.includes(targetNorm) || targetNorm.includes(meshNorm))) {
    return true;
  }

  return false;
}

/**
 * Collect all candidate model meshes and distinct material names from the scene.
 */
function collectModelMeshes(scene: any): { meshes: any[]; allMatNames: string[] } {
  const meshes: any[] = [];
  const sceneMaterialNames = new Set<string>();

  scene.traverse?.((obj: any) => {
    if (obj.isMesh && obj.geometry) {
      const objName = (obj.name || '').toLowerCase();
      const geoType = (obj.geometry.type || '').toLowerCase();
      if (
        objName.includes('shadow') ||
        objName.includes('ground') ||
        objName.includes('grid') ||
        objName.includes('floor') ||
        geoType.includes('plane') ||
        obj.name === HIGHLIGHT_TAG ||
        (obj as any).__isMaterialHighlight
      ) {
        return;
      }
      meshes.push(obj);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m: any) => {
        if (m?.name) sceneMaterialNames.add(m.name);
      });
    }
  });

  return { meshes, allMatNames: Array.from(sceneMaterialNames) };
}

/**
 * Safely parses any color input into a valid THREE.Color.
 * Strips alpha channels from 8-digit (#RRGGBBAA) and 4-digit (#RGBA) hex strings,
 * which Three.js cannot parse natively and otherwise defaults to white.
 */
export function parseColorSafely(
  input: string | number | THREE.Color | null | undefined,
  fallbackHex: string = '#ff0000'
): THREE.Color {
  if (input instanceof THREE.Color) return input.clone();
  if (typeof input === 'number') return new THREE.Color(input);
  if (typeof input === 'string') {
    let str = input.trim();
    if (str.startsWith('#')) {
      if (str.length === 9) {
        str = str.slice(0, 7); // #RRGGBBAA -> #RRGGBB
      } else if (str.length === 5) {
        str = str.slice(0, 4); // #RGBA -> #RGB
      }
    } else if (/^[0-9a-fA-F]{8}$/.test(str)) {
      str = '#' + str.slice(0, 6);
    } else if (/^[0-9a-fA-F]{6}$/.test(str) || /^[0-9a-fA-F]{3}$/.test(str)) {
      str = '#' + str;
    }
    try {
      const col = new THREE.Color();
      col.set(str as any);
      return col;
    } catch {
      return new THREE.Color(fallbackHex);
    }
  }
  return new THREE.Color(fallbackHex);
}

/** The tint over the selected material: blue stands out on most product colours, and unlike red it is not an error colour. */
export const MATERIAL_HIGHLIGHT_COLOR = '#2D7FF9';
/** How strong the tint is at its peak; low enough that the material's own colour and texture still show through. */
const MATERIAL_HIGHLIGHT_OPACITY = 0.35;
/** Width of the blue border around the selected part, in screen pixels. */
const MATERIAL_HIGHLIGHT_BORDER_PX = 2.5;
const MATERIAL_HIGHLIGHT_BORDER_OPACITY = 0.95;

/**
 * A border that follows the outline of the part: the part is drawn again from
 * behind, pushed outwards by a fixed number of screen pixels, so only the rim
 * around its silhouette shows. Thickness stays the same whatever the zoom.
 */
function createBorderMaterial(color: THREE.Color, widthPx: number, heightPx: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    transparent: true,
    opacity: MATERIAL_HIGHLIGHT_BORDER_OPACITY,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const w = Math.max(widthPx, 1);
  const h = Math.max(heightPx, 1);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBorder = { value: new THREE.Vector2((2 * MATERIAL_HIGHLIGHT_BORDER_PX) / w, (2 * MATERIAL_HIGHLIGHT_BORDER_PX) / h) };
    shader.vertexShader =
      'uniform vec2 uBorder;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec3 nView = normalize(normalMatrix * normal);
          vec2 dir = (projectionMatrix * vec4(nView, 0.0)).xy;
          float len = length(dir);
          if (len > 1e-5) gl_Position.xy += dir / len * uBorder * gl_Position.w;
        }`
      );
  };
  return mat;
}

/**
 * Highlights the particular part of the material without any border displaying around the model.
 * Uses surface illumination & clean overlay tint on the exact part geometry, auto-fading after duration.
 */
export function highlightMaterialInScene(
  modelViewer: any,
  targetMaterialName: string | null | undefined,
  durationMs: number = 1500,
  customColor?: string | number | THREE.Color
) {
  if (!modelViewer) return;

  // Always clear previous highlights first
  removeMaterialHighlight(modelViewer);

  if (!targetMaterialName) return;

  // Ensure duration strictly does not exceed 1.5 seconds (1500ms)
  const effectiveDuration = Math.min(durationMs, 1500);

  const scene = getThreeScene(modelViewer);
  if (!scene) {
    const onLoad = () => {
      modelViewer.removeEventListener('load', onLoad);
      highlightMaterialInScene(modelViewer, targetMaterialName, effectiveDuration, customColor);
    };
    modelViewer.addEventListener('load', onLoad);
    return;
  }

  const { meshes, allMatNames } = collectModelMeshes(scene);
  if (meshes.length === 0) return;

  const matchingMeshes = meshes.filter((mesh) =>
    meshMatchesMaterial(mesh, targetMaterialName, allMatNames.length, allMatNames)
  );

  const targetMeshes =
    matchingMeshes.length > 0
      ? matchingMeshes
      : allMatNames.length <= 1
      ? meshes
      : [];

  if (targetMeshes.length === 0) return;

  const highlightColor = parseColorSafely(customColor ?? MATERIAL_HIGHLIGHT_COLOR);

  // Surface overlay material: Normal blending with polygonOffset guarantees the highlight
  // color displays vibrantly and accurately without z-fighting or white/bleached color washout.
  const highlightOverlayMat = new THREE.MeshBasicMaterial({
    color: highlightColor,
    transparent: true,
    opacity: MATERIAL_HIGHLIGHT_OPACITY,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });

  const borderMat = createBorderMaterial(highlightColor, modelViewer.clientWidth || 800, modelViewer.clientHeight || 600);

  targetMeshes.forEach((mesh) => {
    if (mesh.visible === false || !mesh.geometry) return;

    const highlightGroup = new THREE.Group();
    highlightGroup.name = HIGHLIGHT_TAG;
    (highlightGroup as any).__isMaterialHighlight = true;

    let overlayMesh: THREE.Mesh;
    if ((mesh as any).isSkinnedMesh) {
      const skinned = new THREE.SkinnedMesh(mesh.geometry, highlightOverlayMat);
      skinned.skeleton = (mesh as any).skeleton;
      skinned.bindMatrix.copy((mesh as any).bindMatrix);
      skinned.bindMatrixInverse.copy((mesh as any).bindMatrixInverse);
      overlayMesh = skinned;
    } else {
      overlayMesh = new THREE.Mesh(mesh.geometry, highlightOverlayMat);
    }
    overlayMesh.name = HIGHLIGHT_TAG;
    (overlayMesh as any).__isMaterialHighlight = true;
    overlayMesh.renderOrder = 25;
    highlightGroup.add(overlayMesh);

    let borderMesh: THREE.Mesh;
    if ((mesh as any).isSkinnedMesh) {
      const skinned = new THREE.SkinnedMesh(mesh.geometry, borderMat);
      skinned.skeleton = (mesh as any).skeleton;
      skinned.bindMatrix.copy((mesh as any).bindMatrix);
      skinned.bindMatrixInverse.copy((mesh as any).bindMatrixInverse);
      borderMesh = skinned;
    } else {
      borderMesh = new THREE.Mesh(mesh.geometry, borderMat);
    }
    borderMesh.name = HIGHLIGHT_TAG;
    (borderMesh as any).__isMaterialHighlight = true;
    borderMesh.renderOrder = 24;
    highlightGroup.add(borderMesh);

    mesh.add(highlightGroup);
  });

  triggerViewerRender(modelViewer);

  // Animate pulse & fade for duration
  const startTime = performance.now();
  const animate = (now: number) => {
    const elapsed = now - startTime;
    if (elapsed >= effectiveDuration) {
      removeMaterialHighlight(modelViewer);
      return;
    }

    const progress = elapsed / effectiveDuration;
    // Fast rise, steady breathing pulse, smooth easing out before 1.5s
    const fadeIn = Math.min(elapsed / 100, 1);
    const fadeOut = Math.max(0, (effectiveDuration - elapsed) / 350);
    const pulse = 0.85 + 0.15 * Math.sin(progress * Math.PI * 2);
    const intensity = fadeIn * Math.min(1, fadeOut) * pulse;

    highlightOverlayMat.opacity = MATERIAL_HIGHLIGHT_OPACITY * intensity;
    borderMat.opacity = MATERIAL_HIGHLIGHT_BORDER_OPACITY * intensity;

    triggerViewerRender(modelViewer);
    activeHighlightRaf = requestAnimationFrame(animate);
  };

  activeHighlightRaf = requestAnimationFrame(animate);

  activeHighlightTimeout = setTimeout(() => {
    removeMaterialHighlight(modelViewer);
  }, effectiveDuration);
}

/**
 * Smoothly and steadily interpolates the camera orbit angles using sinusoidal easing,
 * taking the shortest angular path so rotation is smooth, steady, and natural.
 * Calls onComplete when the rotation finishes.
 */
function animateCameraOrbit(
  modelViewer: any,
  targetTheta: number,
  targetPhi: number,
  targetRadius: number,
  onComplete?: () => void
) {
  stopCameraMoves();

  const curOrbit = modelViewer.getCameraOrbit?.();
  if (!curOrbit) {
    modelViewer.cameraOrbit = `${targetTheta.toFixed(1)}deg ${targetPhi.toFixed(1)}deg ${targetRadius.toFixed(4)}m`;
    onComplete?.();
    return;
  }

  const startTheta = (curOrbit.theta * 180) / Math.PI;
  const startPhi = (curOrbit.phi * 180) / Math.PI;
  const startRadius = curOrbit.radius || targetRadius;

  // Shortest angular path (-180° to +180°)
  let diffTheta = (targetTheta - startTheta) % 360;
  if (diffTheta > 180) diffTheta -= 360;
  if (diffTheta < -180) diffTheta += 360;

  const diffPhi = targetPhi - startPhi;
  const diffRadius = targetRadius - startRadius;

  // Check if already practically at the target orientation
  const totalAngle = Math.hypot(diffTheta, diffPhi);
  if (totalAngle < 1.5 && Math.abs(diffRadius) < 0.02) {
    modelViewer.cameraOrbit = `${targetTheta.toFixed(2)}deg ${targetPhi.toFixed(2)}deg ${targetRadius.toFixed(4)}m`;
    onComplete?.();
    return;
  }

  // Steady, natural rotation timing: proportional to angle, bounded between 450ms and 800ms
  const durationMs = Math.min(Math.max(totalAngle * 4.2, 450), 800);

  const startTime = performance.now();
  // Smooth and steady sinusoidal ease-in-out curve
  const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

  const step = (now: number) => {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / durationMs, 1);
    const eased = easeInOutSine(progress);

    const curT = startTheta + diffTheta * eased;
    const curP = startPhi + diffPhi * eased;
    const curR = startRadius + diffRadius * eased;

    modelViewer.cameraOrbit = `${curT.toFixed(2)}deg ${curP.toFixed(2)}deg ${curR.toFixed(4)}m`;

    if (progress < 1) {
      activeOrbitRaf = requestAnimationFrame(step);
    } else {
      activeOrbitRaf = null;
      onComplete?.();
    }
  };

  activeOrbitRaf = requestAnimationFrame(step);
}

/**
 * Glides the camera to a clicked part: the point it turns around moves to the
 * part's middle and it comes in close enough to fill the view with that part,
 * keeping the current viewing angle. Eases in and out over about a second.
 */
export function focusCameraOnObject(modelViewer: any, object: any, onComplete?: () => void) {
  stopCameraMoves();
  const scene = getThreeScene(modelViewer);
  const orbit = modelViewer?.getCameraOrbit?.();
  const start = modelViewer?.getCameraTarget?.();
  if (!scene || !object || !orbit || !start) {
    onComplete?.();
    return;
  }

  object.updateWorldMatrix?.(true, false);
  const geo = object.geometry;
  if (geo && !geo.boundingBox) geo.computeBoundingBox?.();
  const box = geo?.boundingBox
    ? new THREE.Box3().copy(geo.boundingBox).applyMatrix4(new THREE.Matrix4().copy(object.matrixWorld))
    : new THREE.Box3().setFromObject(object);
  if (box.isEmpty() || !Number.isFinite(box.min.x)) {
    onComplete?.();
    return;
  }
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  // Camera targets are in the model group's space (model-viewer moves that group).
  const holder = scene.target && typeof scene.target.worldToLocal === 'function' ? scene.target : scene;
  const end = holder.worldToLocal(sphere.center.clone());

  // Not closer than a small share of the model, so a screw doesn't fill the screen.
  const dims = modelViewer.getDimensions?.();
  const modelSize = dims ? Math.max(dims.x, dims.y, dims.z) : sphere.radius * 4;
  const r = Math.max(sphere.radius, modelSize * 0.08);
  const fov = ((modelViewer.getFieldOfView?.() || 30) * Math.PI) / 180;
  const endRadius = (r / Math.sin(fov / 2)) * 1.2;
  const startRadius = orbit.radius || endRadius;

  const durationMs = 900;
  const t0 = performance.now();
  const ease = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
  // The user grabbing or zooming the camera mid-glide takes over. (Not
  // camera-change: the click that started this reports as user interaction.)
  let stopped = false;
  const onUser = () => {
    stopped = true;
    modelViewer.removeEventListener('pointerdown', onUser);
    modelViewer.removeEventListener('wheel', onUser);
  };
  modelViewer.addEventListener('pointerdown', onUser);
  modelViewer.addEventListener('wheel', onUser, { passive: true });
  const step = (now: number) => {
    if (stopped) {
      activeFocusRaf = null;
      return;
    }
    const k = ease(Math.min((now - t0) / durationMs, 1));
    const x = start.x + (end.x - start.x) * k;
    const y = start.y + (end.y - start.y) * k;
    const z = start.z + (end.z - start.z) * k;
    modelViewer.cameraTarget = `${x}m ${y}m ${z}m`;
    modelViewer.cameraOrbit = `${orbit.theta}rad ${orbit.phi}rad ${startRadius + (endRadius - startRadius) * k}m`;
    if (k < 1) {
      activeFocusRaf = requestAnimationFrame(step);
    } else {
      activeFocusRaf = null;
      modelViewer.removeEventListener('pointerdown', onUser);
      modelViewer.removeEventListener('wheel', onUser);
      onComplete?.();
    }
  };
  activeFocusRaf = requestAnimationFrame(step);
}

/**
 * Smoothly and steadily rotates the model view to display the target material part,
 * keeping the model's 3D ground position completely stationary.
 * Calls onComplete when the rotation finishes, allowing the highlight to display on arrival.
 */
export function focusCameraOnMaterial(
  modelViewer: any,
  targetMaterialName: string | null | undefined,
  modelPivot?: { x: number; y: number; z: number } | null,
  originalTarget?: string | null,
  onComplete?: () => void
) {
  if (!modelViewer || !targetMaterialName) {
    onComplete?.();
    return;
  }

  const scene = getThreeScene(modelViewer);
  if (!scene) {
    const onLoad = () => {
      modelViewer.removeEventListener('load', onLoad);
      focusCameraOnMaterial(modelViewer, targetMaterialName, modelPivot, originalTarget, onComplete);
    };
    modelViewer.addEventListener('load', onLoad);
    return;
  }

  const { meshes, allMatNames } = collectModelMeshes(scene);
  if (meshes.length === 0) {
    onComplete?.();
    return;
  }

  const matchingMeshes = meshes.filter((mesh) =>
    meshMatchesMaterial(mesh, targetMaterialName, allMatNames.length, allMatNames)
  );

  const targetMeshes =
    matchingMeshes.length > 0
      ? matchingMeshes
      : allMatNames.length <= 1
      ? meshes
      : [];

  if (targetMeshes.length === 0) {
    onComplete?.();
    return;
  }

  const totalBox = new THREE.Box3();
  targetMeshes.forEach((mesh) => {
    if (mesh.visible === false || !mesh.geometry) return;
    try {
      mesh.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(mesh);
      if (!box.isEmpty()) {
        totalBox.union(box);
      }
    } catch {}
  });

  if (totalBox.isEmpty()) {
    onComplete?.();
    return;
  }

  const center = new THREE.Vector3();
  totalBox.getCenter(center);

  const pivot = modelPivot || { x: 0, y: 0, z: 0 };
  const offset = new THREE.Vector3().subVectors(center, pivot);

  // Preserve model's anchor target so the 3D model's position never moves or floats
  if (originalTarget) {
    modelViewer.cameraTarget = originalTarget;
  }

  // Smoothly and steadily rotate to face the material part from outside
  if (offset.lengthSq() > 0.0001) {
    const dx = offset.x;
    const dy = offset.y;
    const dz = offset.z;
    const theta = Math.atan2(dx, dz) * (180 / Math.PI);
    const horiz = Math.hypot(dx, dz) || 1e-6;
    let phi = 90 - Math.atan2(dy, horiz) * (180 / Math.PI);
    phi = Math.min(Math.max(phi, 20), 85);

    const curOrbit = modelViewer.getCameraOrbit?.();
    const targetRadius = curOrbit?.radius || 1.5;

    // Smooth and steady rotation, then triggers onComplete to display the material highlight
    animateCameraOrbit(modelViewer, theta, phi, targetRadius, onComplete);
  } else {
    onComplete?.();
  }
}
