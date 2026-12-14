/**
 * Display helpers shared by the editor stage and the published viewer, so a
 * setting made in the editor looks the same on the public page.
 */
import { getThreeScene, setPartVisible } from './explodeModel';
import { queueModelViewerRender, getModelScene } from './animationEngine';
import { isNonModelMesh } from './sceneMeshFilter';

/** model-viewer's internal three.js scene, found through its symbol-keyed fields. */
function findPipelineScene(mv: any): any | null {
  let curr = mv;
  while (curr && curr !== Object.prototype) {
    for (const sym of Object.getOwnPropertySymbols(curr)) {
      const desc = (sym.description || '').toLowerCase();
      try {
        const val = mv[sym];
        if (val && (desc.includes('scene') || val.isScene || val.name === 'ModelScene' || typeof val.queueRender === 'function')) return val;
      } catch {}
    }
    curr = Object.getPrototypeOf(curr);
  }
  return getModelScene(mv) || getThreeScene(mv);
}

/** Tint model-viewer's contact shadow (its floor mesh is always black by default). */
export function applyShadowColor(mv: any, shadowColorHex: string): void {
  try {
    let modelScene: any = null;
    for (const sym of Object.getOwnPropertySymbols(mv)) {
      const val = (mv as any)[sym];
      if (val && typeof val === 'object') {
        if (typeof val.setShadowIntensity === 'function' || val.name === 'ModelScene') {
          modelScene = val;
          break;
        }
      }
    }
    if (!modelScene) {
      modelScene = getModelScene(mv) || findPipelineScene(mv) || getThreeScene(mv);
    }
    if (!modelScene) return;

    const hookShadowMesh = (mesh: any) => {
      if (!mesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((mat: any) => {
        if (!mat || !mat.isMeshBasicMaterial) return;

        // Update color directly on material
        // Three.js WebGLMaterials automatically syncs material.color to uniforms.diffuse every frame
        if (mat.color && typeof mat.color.set === 'function') {
          mat.color.set(shadowColorHex);
        }

        if (!mat.userData.__customShadowColorHookV3) {
          mat.userData.__customShadowColorHookV3 = true;
          mat.customProgramCacheKey = () => 'custom_contact_shadow_shader_v3';
          mat.onBeforeCompile = (shader: any) => {
            // In Three.js MeshBasicMaterial:
            // diffuseColor begins as vec4( diffuse, opacity ) where diffuse = material.color
            // Default map_fragment multiplies diffuseColor.rgb by sampledDiffuseColor.rgb (which is 0 in model-viewer)
            // We keep diffuseColor.rgb (= diffuse) and scale diffuseColor.a by sampledDiffuseColor.a
            shader.fragmentShader = shader.fragmentShader.replace(
              /#include\s*<map_fragment>/,
              `#ifdef USE_MAP
                vec4 sampledDiffuseColor = texture2D( map, vMapUv );
                diffuseColor.a *= sampledDiffuseColor.a;
              #endif`
            );
          };
          mat.needsUpdate = true;
        }
      });
    };

    // Hook existing shadow floor
    if (modelScene.shadow?.floor) {
      hookShadowMesh(modelScene.shadow.floor);
    }

    // Install hook on setShadowIntensity in case shadow is created/recreated
    if (!modelScene.__shadowHookInstalled) {
      modelScene.__shadowHookInstalled = true;
      const origSetShadowIntensity = modelScene.setShadowIntensity;
      if (typeof origSetShadowIntensity === 'function') {
        modelScene.setShadowIntensity = function (intensity: number) {
          origSetShadowIntensity.call(this, intensity);
          if (this.shadow?.floor) {
            hookShadowMesh(this.shadow.floor);
          }
        };
      }
    }

    // Traverse modelScene to catch shadow mesh if already in hierarchy
    if (typeof modelScene.traverse === 'function') {
      modelScene.traverse((obj: any) => {
        if (obj.isMesh && (obj.userData?.noHit === true || obj === modelScene.shadow?.floor)) {
          hookShadowMesh(obj);
        }
      });
    }

    // Also check pipeline scene if different
    const pipelineScene = findPipelineScene(mv);
    if (pipelineScene && pipelineScene !== modelScene && typeof pipelineScene.traverse === 'function') {
      pipelineScene.traverse((obj: any) => {
        if (obj.isMesh && obj.userData?.noHit === true) {
          hookShadowMesh(obj);
        }
      });
    }

    if (typeof modelScene.queueShadowRender === 'function') {
      modelScene.queueShadowRender();
    }
    if (typeof modelScene.queueRender === 'function') {
      modelScene.queueRender();
    } else {
      queueModelViewerRender(mv);
    }
  } catch (err) {
    console.warn('applyShadowColor error:', err);
  }
}

const normalizePartName = (s?: string) => (s || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Whether a mesh is one of the named parts. A part is named by its mesh name or
 * one of its material names, matched loosely (case, spaces and punctuation ignored,
 * and either name may contain the other), as the editor's part list names them.
 */
export function isPartListed(mesh: any, names: string[]): boolean {
  if (names.length === 0) return false;
  const mNorm = normalizePartName(mesh.name);
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return names.some((name) => {
    const hNorm = normalizePartName(name);
    if (!hNorm) return false;
    if (mNorm === hNorm || (mNorm && (mNorm.includes(hNorm) || hNorm.includes(mNorm)))) return true;
    return mats.some((m: any) => {
      const matNorm = normalizePartName(m?.name);
      return matNorm === hNorm || (matNorm && (matNorm.includes(hNorm) || hNorm.includes(matNorm)));
    });
  });
}

/**
 * The meshes that the listed names refer to. Each name matches its exact mesh
 * or material name(s) first; only a name with no exact match anywhere falls
 * back to the loose match, so "Body_Chrome" no longer also catches "Body".
 */
export function listedParts<T>(meshes: T[], names: string[]): Set<T> {
  const out = new Set<T>();
  for (const name of names) {
    const hNorm = normalizePartName(name);
    if (!hNorm) continue;
    const exact = meshes.filter((mesh: any) => {
      if (normalizePartName(mesh.name) === hNorm) return true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return mats.some((m: any) => normalizePartName(m?.name) === hNorm);
    });
    for (const m of exact.length ? exact : meshes.filter((mesh) => isPartListed(mesh, [name]))) out.add(m);
  }
  return out;
}

/**
 * Everything not to show: parts hidden with the eye, plus materials deleted
 * from the Materials list (deleting keeps them out everywhere, even after
 * Show All or a variant switch).
 */
export function partsNotShown(cfg: { hiddenParts?: string[]; deletedMaterials?: string[] } | null | undefined): string[] {
  const hidden = cfg?.hiddenParts || [];
  const deleted = cfg?.deletedMaterials || [];
  return deleted.length ? Array.from(new Set([...hidden, ...deleted])) : hidden;
}

/** Hide the parts listed in hiddenParts (matched by mesh or material name), or the whole model. */
export function applyPartVisibility(mv: any, hiddenList: string[], isSceneHidden = false): void {
  const scene = getThreeScene(mv);
  if (!scene) return;

  const meshes: any[] = [];
  scene.traverse?.((obj: any) => {
    if (obj.isMesh && !isNonModelMesh(obj)) meshes.push(obj);
  });
  const hidden = isSceneHidden ? null : listedParts(meshes, hiddenList);
  for (const obj of meshes) setPartVisible(obj, hidden ? !hidden.has(obj) : false);
  queueModelViewerRender(mv);
}
