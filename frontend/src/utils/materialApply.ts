import { MaterialOverride, SceneConfig } from '../types';
import { createTransformedTexture } from './textureTransform';
import { getThreeScene } from './explodeModel';
import { isNonModelMesh as isNonModelMeshShared } from './sceneMeshFilter';
import { queueModelViewerRender } from './animationEngine';

/**
 * Materials are shown exactly as the model file defines them (colour,
 * metal/roughness, transparency, glass, cut-outs…). Only settings the user
 * changes in the editor are applied on top, and the view modes (X-ray,
 * wireframe) restore the file's look when switched off.
 */

/**
 * Filter out non-model elements such as:
 * - shadow planes
 * - helpers
 * - grid
 * - highlights
 * - model-viewer's contact-shadow floor
 *
 * Always use the shared helper so that model-viewer's internal
 * non-model meshes are not accidentally modified.
 */
function isNonModelMesh(obj: any): boolean {
  if (!obj || !obj.isMesh) return true;
  return isNonModelMeshShared(obj);
}

/** The material's current base-colour alpha (kept when only its colour changes). */
function currentAlpha(mat: any): number {
  const a = mat?.pbrMetallicRoughness?.baseColorFactor?.[3];
  return typeof a === 'number' ? a : 1.0;
}

const isRenderOnlyMaterial = (material: any) =>
  material.isShadowMaterial || material.isMeshDepthMaterial || material.type === 'ShadowMaterial';

/**
 * X-ray and wireframe on the Three.js scene. X-ray remembers each material's
 * own values the first time it turns on and puts them back when it turns off.
 */
const XRAY_OPACITY = 0.35;
const XRAY_FADE_MS = 380;

function applyViewModesToThreeScene(pmv: any, isWireframe: boolean, isXRay: boolean) {
  try {
    const scene = getThreeScene(pmv);
    if (!scene || typeof scene.traverse !== 'function') return;

    // X-ray eases in and out when it is switched, rather than jumping.
    const changed = !!pmv.__smXrayApplied !== isXRay;
    // Applied again while the same fade is still running (other settings changed):
    // leave the fade alone and only keep the wireframe flag current.
    if (!changed && pmv.__smXrayFade) {
      scene.traverse((object: any) => {
        if (!object.isMesh || isNonModelMesh(object)) return;
        (Array.isArray(object.material) ? object.material : [object.material]).forEach((material: any) => {
          if (!material || isRenderOnlyMaterial(material)) return;
          material.wireframe = isWireframe;
          material.needsUpdate = true;
        });
      });
      return;
    }
    pmv.__smXrayApplied = isXRay;
    if (pmv.__smXrayFade) {
      cancelAnimationFrame(pmv.__smXrayFade.raf);
      pmv.__smXrayFade.finish?.();
      pmv.__smXrayFade = null;
    }
    pmv.__smXrayDeferred = [];
    const fades: { material: any; from: number; to: number; done?: () => void }[] = [];

    scene.traverse((object: any) => {
      if (!object.isMesh || isNonModelMesh(object)) return;

      // Normal meshes should use default render order
      if (object.renderOrder > 0) {
        object.renderOrder = 0;
      }

      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material: any) => {
        if (!material || isRenderOnlyMaterial(material)) return;
        const ud = material.userData || (material.userData = {});

        if (isXRay) {
          if (!ud.__smBeforeXray) {
            ud.__smBeforeXray = {
              transparent: material.transparent,
              opacity: material.opacity,
              depthWrite: material.depthWrite,
              depthTest: material.depthTest,
              transmission: material.transmission,
              transmissionMap: material.transmissionMap,
            };
          }
          // X-Ray mode: intentional semi-transparency via opacity
          const from = material.opacity;
          material.transparent = true;
          if (changed && from > XRAY_OPACITY) {
            fades.push({ material, from, to: XRAY_OPACITY });
          } else {
            material.opacity = XRAY_OPACITY;
          }
          if ('transmission' in material) {
            material.transmission = 0;
          }
          if ('transmissionMap' in material && material.transmissionMap) {
            material.transmissionMap = null;
          }
          material.depthWrite = false;
          material.depthTest = true;
        } else if (ud.__smBeforeXray) {
          const before = ud.__smBeforeXray;
          const restore = () => {
            material.transparent = before.transparent;
            material.opacity = before.opacity;
            material.depthWrite = before.depthWrite;
            material.depthTest = before.depthTest;
            material.needsUpdate = true;
          };
          // The viewer's own material reset may already have put opacity back, so
          // the fade starts from the X-ray value either way.
          if (changed && before.opacity > XRAY_OPACITY) {
            // Stays see-through while it fades back, then goes back to how the file had it.
            // (Resetting the viewer's own material may have switched transparency off.)
            material.transparent = true;
            material.opacity = XRAY_OPACITY;
            fades.push({ material, from: XRAY_OPACITY, to: before.opacity, done: restore });
          } else {
            restore();
          }
          if ('transmission' in material) material.transmission = before.transmission;
          if ('transmissionMap' in material) material.transmissionMap = before.transmissionMap;
          delete ud.__smBeforeXray;
        }

        material.wireframe = isWireframe;
        material.needsUpdate = true;
      });
    });

    if (fades.length > 0) {
      const t0 = performance.now();
      const set = (k: number) => {
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        fades.forEach((f) => { f.material.opacity = f.from + (f.to - f.from) * e; });
        queueModelViewerRender(pmv);
      };
      const finish = () => {
        fades.forEach((f) => {
          f.material.opacity = f.to;
          f.done?.();
        });
        const later: Array<() => void> = pmv.__smXrayDeferred || [];
        pmv.__smXrayDeferred = [];
        later.forEach((fn) => fn());
        queueModelViewerRender(pmv);
      };
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / XRAY_FADE_MS);
        if (k < 1) {
          set(k);
          pmv.__smXrayFade.raf = requestAnimationFrame(step);
        } else {
          pmv.__smXrayFade = null;
          finish();
        }
      };
      pmv.__smXrayFade = { raf: requestAnimationFrame(step), finish };
    }
  } catch (err) {
    console.warn('[materialApply] view mode error:', err);
  }
}

/**
 * Applies the view modes (X-ray, wireframe) to a <model-viewer>. The model's
 * materials are otherwise left as the file defines them.
 */
export function normalizeModelMaterials(
  pmv: any,
  sceneConfig?: SceneConfig,
  initialMaterialsMap?: Map<string, any>
) {
  if (!pmv) return;

  const isXRay = !!sceneConfig?.scene?.xray;
  const isWireframe = !!sceneConfig?.scene?.wireframe;

  const mats: any[] = pmv.model?.materials && Array.isArray(pmv.model.materials) ? pmv.model.materials : [];
  const beforeXray: Map<number, string> = pmv.__smAlphaBeforeXray || (pmv.__smAlphaBeforeXray = new Map());

  // 1. Each wrapper material's own alpha mode, read before X-ray touches the
  //    Three.js materials (model-viewer reports it from them).
  if (isXRay) {
    mats.forEach((mat: any, idx: number) => {
      if (!mat || mat.isLoaded === false || beforeXray.has(idx)) return;
      try {
        beforeXray.set(idx, mat.getAlphaMode?.() || 'OPAQUE');
      } catch {}
    });
  }

  // 2. Three.js scene, so X-ray remembers the materials' own values.
  applyViewModesToThreeScene(pmv, isWireframe, isXRay);

  // 3. <model-viewer> wrapper materials: X-ray blends; off again, each gets its own alpha mode back.
  mats.forEach((mat: any, idx: number) => {
    if (!mat || mat.isLoaded === false) return;
    try {
      if (isXRay) {
        mat.setAlphaMode?.('BLEND');
      } else if (beforeXray.has(idx)) {
        const original = beforeXray.get(idx);
        beforeXray.delete(idx);
        // While X-ray is still fading out the material stays blended; it goes back after.
        if (pmv.__smXrayFade && pmv.__smXrayDeferred) pmv.__smXrayDeferred.push(() => mat.setAlphaMode?.(original));
        else mat.setAlphaMode?.(original);
      }
    } catch {}
  });

  // 4. Mark model-viewer scene dirty for immediate repaint
  queueModelViewerRender(pmv);

  // Keep initialMaterialsMap referenced for type compatibility
  void initialMaterialsMap;
}

/**
 * Key for a material's original settings in the "initial materials" map: its
 * position in the file. Names can't be used — files often give several (or
 * all) materials the same name, e.g. "Material", and keying by name made every
 * material get one material's transparency, texture and shine on each reset.
 */
export const initialMaterialKey = (index: number) => `#${index}`;

/**
 * Resets all model-viewer materials back to their baseline initial values
 * captured when the model was first loaded. Prevents material leaks between variants.
 */
export function resetModelMaterialsToInitial(
  pmv: any,
  initialMaterialsMap?: Map<string, any>
) {
  if (!pmv || !pmv.model?.materials || !initialMaterialsMap || initialMaterialsMap.size === 0) return;

  pmv.model.materials.forEach((mat: any, idx: number) => {
    try {
      const initial = initialMaterialsMap.get(initialMaterialKey(idx));
      if (!initial || mat.isLoaded === false || !mat.pbrMetallicRoughness) return;

      if (initial.baseColorFactor) {
        mat.pbrMetallicRoughness.setBaseColorFactor([...initial.baseColorFactor]);
      }
      mat.pbrMetallicRoughness.setMetallicFactor(initial.metallicFactor ?? 0);
      mat.pbrMetallicRoughness.setRoughnessFactor(initial.roughnessFactor ?? 0.5);
      if (mat.pbrMetallicRoughness.baseColorTexture) {
        mat.pbrMetallicRoughness.baseColorTexture.setTexture(initial.texture ?? null);
      }
      mat.setAlphaMode?.(initial.alphaMode || 'OPAQUE');
    } catch (err) {
      // Ignore unloaded variant materials safely
    }
  });

  queueModelViewerRender(pmv);
}

/**
 * Apply the user's material settings to the model-viewer material. Only the
 * settings the user changed are applied; everything else stays as the file
 * defines it.
 */
export function applyPbrMaterialsToViewer(
  pmv: any,
  materialsList: MaterialOverride[] = [],
  initialMaterialsMap?: Map<string, any>
) {
  if (!pmv || !pmv.model?.materials || pmv.model.materials.length === 0) return;

  // Reset to initial baseline first if map provided so removed/unspecified overrides don't leak
  if (initialMaterialsMap && initialMaterialsMap.size > 0) {
    resetModelMaterialsToInitial(pmv, initialMaterialsMap);
  }

  if (!materialsList || materialsList.length === 0) return;

  materialsList.forEach((mOverride) => {
    if (!mOverride || !mOverride.name) return;

    const hasCustomSettings =
      mOverride.baseColor !== undefined ||
      mOverride.metalness !== undefined ||
      mOverride.roughness !== undefined ||
      mOverride.alphaMode !== undefined ||
      mOverride.textureUrl !== undefined ||
      mOverride.opacity !== undefined;

    if (!hasCustomSettings) return;

    const targetMats = pmv.model.materials.filter(
      (item: any) =>
        item.name === mOverride.name ||
        item.name === mOverride.id
    );

    targetMats.forEach((mat: any) => {
      try {
        if (!mat || mat.isLoaded === false || !mat.pbrMetallicRoughness) return;

        // Base colour and opacity (alpha): a new colour keeps the material's own
        // opacity unless the user set one.
        const alpha = mOverride.opacity !== undefined ? mOverride.opacity : currentAlpha(mat);
        if (mOverride.baseColor) {
          const hex = mOverride.baseColor.replace('#', '');
          if (hex.length === 6) {
            const r = parseInt(hex.substring(0, 2), 16) / 255;
            const g = parseInt(hex.substring(2, 4), 16) / 255;
            const b = parseInt(hex.substring(4, 6), 16) / 255;
            mat.pbrMetallicRoughness.setBaseColorFactor([r, g, b, alpha]);
          }
        } else if (mOverride.opacity !== undefined && mat.pbrMetallicRoughness.baseColorFactor) {
          const prev = mat.pbrMetallicRoughness.baseColorFactor;
          mat.pbrMetallicRoughness.setBaseColorFactor([prev[0] ?? 1, prev[1] ?? 1, prev[2] ?? 1, alpha]);
        }
        if (mOverride.alphaMode) {
          mat.setAlphaMode?.(mOverride.alphaMode);
        }

        // Metallic
        if (mOverride.metalness !== undefined) {
          mat.pbrMetallicRoughness.setMetallicFactor(mOverride.metalness);
        }

        // Roughness
        if (mOverride.roughness !== undefined) {
          mat.pbrMetallicRoughness.setRoughnessFactor(mOverride.roughness);
        }

        // Texture
        if (mOverride.textureUrl) {
          const rotation = mOverride.textureRotation || 0;
          const scale = mOverride.textureScale || 1;

          createTransformedTexture(mOverride.textureUrl, rotation, scale)
            .then((transformedUrl) => pmv.createTexture(transformedUrl))
            .then((texture: any) => {
              if (texture && mat.pbrMetallicRoughness.baseColorTexture) {
                mat.pbrMetallicRoughness.baseColorTexture.setTexture(texture);
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        console.warn('[materialApply] PBR material apply error:', err);
      }
    });
  });

  queueModelViewerRender(pmv);
}

/**
 * Apply a variant color to a specific model-viewer material. Only the colour
 * changes; the material keeps its own opacity and other settings.
 */
export function applyVariantColor(
  pmv: any,
  hexColor?: string,
  targetMaterialName?: string
) {
  if (!pmv || !hexColor) return;

  const cleanHex = hexColor.replace('#', '');
  if (cleanHex.length !== 6) return;

  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;

  if (pmv.model?.materials && pmv.model.materials.length > 0) {
    const mat = targetMaterialName
      ? pmv.model.materials.find((m: any) => m.name === targetMaterialName || m.id === targetMaterialName)
      : pmv.model.materials.length === 1
        ? pmv.model.materials[0]
        : null;
    try {
      if (mat?.isLoaded !== false && mat?.pbrMetallicRoughness) {
        mat.pbrMetallicRoughness.setBaseColorFactor([r, g, b, currentAlpha(mat)]);
      }
    } catch {}
  }

  queueModelViewerRender(pmv);
}
