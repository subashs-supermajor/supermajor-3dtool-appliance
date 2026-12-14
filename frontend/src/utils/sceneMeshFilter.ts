/**
 * Single source of truth for telling model-viewer's internal helper objects
 * apart from real, loaded-model geometry.
 *
 * <model-viewer>'s built-in contact shadow (see
 * @google/model-viewer/src/three-components/Shadow.ts) renders its "floor"
 * catcher as an UNNAMED `THREE.Mesh` using a plain `THREE.MeshBasicMaterial`
 * (not `THREE.ShadowMaterial`). The mesh's RGB is always black — only its
 * alpha channel (a blurred, soft-edged shadow texture) varies — and it is
 * parented under the shadow's own `OrthographicCamera`, with
 * `mesh.userData.noHit = true` set by model-viewer itself.
 *
 * Because that floor mesh has no name and isn't a `ShadowMaterial`, any
 * classifier that only checks `name.includes('shadow')` or
 * `material.isShadowMaterial` will MISS it and treat it as ordinary model
 * geometry. Code that then "normalizes" opaque materials (forcing
 * `transparent = false; opacity = 1`) will strip the alpha channel from the
 * shadow floor, turning the soft alpha-blended shadow blob into a solid,
 * hard-edged, opaque BLACK RECTANGLE the size of the shadow's blur plane.
 * This was the root cause of the giant black contact-shadow rectangle bug —
 * see materialApply.ts's normalizeModelMaterials, which runs on every model
 * load and every scene/lights config change.
 *
 * Always use this helper (never a name-substring or ShadowMaterial-only
 * check) before mutating a scene mesh's material, visibility, or transform
 * in bulk.
 */
export const isNonModelMesh = (object: any): boolean => {
  if (!object) return false;
  if ((object as any).__isMaterialHighlight || (object as any).__isLightHelper) return true;
  // Explode pieces stand in for their original mesh; tools act on the original.
  if ((object as any).__explodePieceOf) return true;
  if (
    object.name === '__material_highlight__' ||
    object.name === '__supermajor_3d_grid__' ||
    object.name === '__custom_light_helper__'
  ) return true;
  // model-viewer flags its shadow catcher / blur plane with userData.noHit
  if (object.userData?.noHit === true) return true;
  // The shadow catcher + blur plane are parented under the shadow's own OrthographicCamera
  let parent = object.parent;
  while (parent) {
    if (parent.isCamera) return true;
    parent = parent.parent;
  }
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  if (materials.some((m: any) => m && (m.isShadowMaterial || m.type === 'ShadowMaterial' || m.isMeshDepthMaterial))) {
    return true;
  }
  return false;
};
