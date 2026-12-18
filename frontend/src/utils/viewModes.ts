import type { SceneConfig } from '../types';

/**
 * Wireframe and X-ray don't run together. Turning either one on turns the other off.
 * Turning one off never turns the other on.
 * `prev` is the scene before the change and `next` the scene after it.
 */
export function linkViewModes(prev: SceneConfig, next: SceneConfig): SceneConfig {
  if (!prev?.scene || !next?.scene) return next;
  const wireChanged = !!prev.scene.wireframe !== !!next.scene.wireframe;
  const xrayChanged = !!prev.scene.xray !== !!next.scene.xray;
  if (wireChanged === xrayChanged) return next; // nothing to link, or both set on purpose together

  if (wireChanged) {
    // Wireframe on switches X-ray off; wireframe off leaves X-ray alone.
    if (next.scene.wireframe && next.scene.xray) return { ...next, scene: { ...next.scene, xray: false } };
    return next;
  }
  // X-ray changed on its own: turning it on switches wireframe off.
  if (next.scene.xray && next.scene.wireframe) return { ...next, scene: { ...next.scene, wireframe: false } };
  return next;
}
