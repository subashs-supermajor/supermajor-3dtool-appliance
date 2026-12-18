import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MaterialOverride, VariantItem } from '../types';

/**
 * Loads an existing GLB binary, applies material overrides and/or variant swatch colors,
 * and exports a self-contained binary GLB Blob.
 *
 * This ensures that external native AR viewers (such as Google Scene Viewer on Android
 * and Apple Quick Look on iOS) display the exact customized materials and variant appearance,
 * because external AR viewers download the GLB file directly from S3 and cannot execute
 * dynamic browser JavaScript / React state.
 */
export async function bakeGlbWithConfig(
  input: Blob | ArrayBuffer,
  materials?: MaterialOverride[],
  variant?: VariantItem | { hex?: string; label?: string }
): Promise<Blob> {
  const buffer = input instanceof Blob ? await input.arrayBuffer() : input;

  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, '');

  const scene = gltf.scene || gltf.scenes[0];
  if (!scene) {
    throw new Error('No scene found in GLB binary');
  }

  // 0. A look built into the file (KHR_materials_variants). three.js neither shows
  // nor exports these, so the chosen look's materials are put on the model itself.
  const fileLook = (variant as VariantItem | undefined)?.fileVariant;
  if (fileLook) {
    const looks: Array<{ name: string }> = gltf.parser.json.extensions?.KHR_materials_variants?.variants || [];
    const index = looks.findIndex((l) => l.name === fileLook);
    const jobs: Promise<void>[] = [];
    scene.traverse((obj: any) => {
      const mappings: Array<{ material: number; variants: number[] }> =
        obj.userData?.gltfExtensions?.KHR_materials_variants?.mappings || [];
      const match = index >= 0 ? mappings.find((m) => m.variants.includes(index)) : undefined;
      if (!match) return;
      jobs.push(
        gltf.parser.getDependency('material', match.material).then((material: THREE.Material) => {
          obj.material = material;
          gltf.parser.assignFinalMaterial(obj);
        })
      );
    });
    await Promise.all(jobs);
  }

  // 1. If variant is strictly a color swatch (no distinct 3D model file and not default), tint single-material models
  const isColorOnlySwatch =
    variant &&
    (variant as any).isColorSwatch === true &&
    !(variant as any).src &&
    (variant as any).id !== 'c1' &&
    (variant as any).id !== 'default';

  if (isColorOnlySwatch && variant?.hex) {
    const hex = variant.hex.replace('#', '');
    if (hex.length === 6) {
      const r = parseInt(hex.substring(0, 2), 16) / 255;
      const g = parseInt(hex.substring(2, 4), 16) / 255;
      const b = parseInt(hex.substring(4, 6), 16) / 255;

      // Count distinct model materials to avoid wiping multi-material models
      const distinctMats = new Set<string>();
      scene.traverse((obj: any) => {
        if (obj.isMesh && obj.material) {
          const name = (obj.name || '').toLowerCase();
          if (name.includes('shadow') || name.includes('ground') || name.includes('grid')) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m: any) => {
            if (m?.name) distinctMats.add(m.name);
          });
        }
      });

      if (distinctMats.size <= 1) {
        scene.traverse((obj: any) => {
          if (obj.isMesh && obj.material) {
            const name = (obj.name || '').toLowerCase();
            if (name.includes('shadow') || name.includes('ground') || name.includes('grid')) return;

            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m: any) => {
              if (m && m.color) {
                m.color.setRGB(r, g, b);
                m.needsUpdate = true;
              }
            });
          }
        });
      }
    }
  }

  // 2. Apply customized PBR material overrides
  if (materials && materials.length > 0) {
    const textureLoader = new THREE.TextureLoader();

    for (const mOverride of materials) {
      if (!mOverride || !mOverride.name) continue;
      const hex = mOverride.baseColor ? mOverride.baseColor.replace('#', '') : null;
      let loadedTexture: THREE.Texture | null = null;

      if (mOverride.textureUrl) {
        try {
          loadedTexture = await new Promise<THREE.Texture>((resolve, reject) => {
            textureLoader.load(mOverride.textureUrl!, resolve, undefined, reject);
          });
          if (loadedTexture) {
            loadedTexture.flipY = false;
            loadedTexture.colorSpace = THREE.SRGBColorSpace;
            if (mOverride.textureRotation) {
              loadedTexture.rotation = (mOverride.textureRotation * Math.PI) / 180;
            }
            if (mOverride.textureScale && mOverride.textureScale !== 1) {
              loadedTexture.repeat.set(mOverride.textureScale, mOverride.textureScale);
              loadedTexture.wrapS = THREE.RepeatWrapping;
              loadedTexture.wrapT = THREE.RepeatWrapping;
            }
          }
        } catch (texErr) {
          console.warn('[glbBaker] Could not load texture for GLB baking:', texErr);
        }
      }

      scene.traverse((obj: any) => {
        if (obj.isMesh && obj.material) {
          const name = (obj.name || '').toLowerCase();
          if (name.includes('shadow') || name.includes('ground') || name.includes('grid')) return;

          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m: any) => {
            const matName = (m.name || '').toLowerCase();
            const targetName = (mOverride.name || '').toLowerCase();
            // STRICT exact match only — NEVER apply to other meshes
            const matches = m.name && mOverride.name && (matName === targetName || m.name === mOverride.id);

            if (matches) {
              if (hex && hex.length === 6) {
                const r = parseInt(hex.substring(0, 2), 16) / 255;
                const g = parseInt(hex.substring(2, 4), 16) / 255;
                const b = parseInt(hex.substring(4, 6), 16) / 255;
                if (m.color) {
                  m.color.setRGB(r, g, b);
                }
              }
              if (mOverride.roughness !== undefined && 'roughness' in m) {
                m.roughness = mOverride.roughness;
              }
              if (mOverride.metalness !== undefined && 'metalness' in m) {
                m.metalness = mOverride.metalness;
              }
              if (mOverride.opacity !== undefined) {
                m.opacity = mOverride.opacity;
                if (mOverride.opacity < 1) {
                  m.transparent = true;
                }
              }
              if (loadedTexture && 'map' in m) {
                m.map = loadedTexture;
              }
              m.needsUpdate = true;
            }
          });
        }
      });
    }
  }

  // 3. Export to binary GLB format
  const exporter = new GLTFExporter();
  const exported = await exporter.parseAsync(scene, {
    binary: true,
    animations: gltf.animations || [],
  });

  return new Blob([exported as ArrayBuffer], { type: 'model/gltf-binary' });
}
