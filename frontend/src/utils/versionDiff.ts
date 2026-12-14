import { SceneConfig } from '../types';
import { toDisplayExposure } from './sceneDefaults';
import { configFingerprint } from './versionSnapshot';
import { ensureVariantSettings } from './variantIsolation';

export interface DiffItem {
  label: string;
  before: string;
  after: string;
  status: 'changed' | 'added' | 'removed' | 'unchanged';
}

export interface DiffCategory {
  title: string;
  icon: string;
  items: DiffItem[];
  hasChanges: boolean;
}

/**
 * Computes a list of human-readable change summary bullet points between two configurations.
 */
export function computeConfigChangeSummary(
  prev?: SceneConfig | null,
  next?: SceneConfig | null
): string[] {
  if (!next) return [];
  if (!prev) return ['Initial project snapshot'];

  const changes: string[] = [];

  // 1. Materials & Textures
  const prevMats = prev.materials || [];
  const nextMats = next.materials || [];

  if (prevMats.length !== nextMats.length) {
    changes.push(`Materials: ${nextMats.length} custom override${nextMats.length === 1 ? '' : 's'} (was ${prevMats.length})`);
  } else {
    // Check specific material differences
    nextMats.forEach((mNext) => {
      const mPrev = prevMats.find((m) => m.name === mNext.name || m.id === mNext.id);
      if (!mPrev) {
        changes.push(`Material "${mNext.name}": Custom override added`);
      } else {
        if (mNext.baseColor !== mPrev.baseColor && mNext.baseColor) {
          changes.push(`Material "${mNext.name}": Base color set to ${mNext.baseColor}`);
        }
        if (mNext.presetName !== mPrev.presetName && mNext.presetName) {
          changes.push(`Material "${mNext.name}": Preset set to "${mNext.presetName}"`);
        }
        if (mNext.textureUrl !== mPrev.textureUrl) {
          changes.push(`Material "${mNext.name}": Diffuse texture ${mNext.textureUrl ? 'updated' : 'removed'}`);
        }
        if (mNext.roughness !== mPrev.roughness && mNext.roughness !== undefined) {
          changes.push(`Material "${mNext.name}": Roughness ${Math.round(mNext.roughness * 100)}%`);
        }
        if (mNext.metalness !== mPrev.metalness && mNext.metalness !== undefined) {
          changes.push(`Material "${mNext.name}": Metalness ${Math.round(mNext.metalness * 100)}%`);
        }
      }
    });
  }

  // 2. Variants
  const prevVars = prev.variants || [];
  const nextVars = next.variants || [];
  if (prevVars.length !== nextVars.length) {
    changes.push(`Variants: ${nextVars.length} variant${nextVars.length === 1 ? '' : 's'} available (${nextVars.length > prevVars.length ? '+' : ''}${nextVars.length - prevVars.length})`);
  }
  if (prev.activeVariant !== next.activeVariant) {
    const vLabel = nextVars.find((v) => v.id === next.activeVariant)?.label || next.activeVariant;
    changes.push(`Active variant changed to "${vLabel}"`);
  }

  // 3. Hotspots
  const prevHs = prev.hotspots || [];
  const nextHs = next.hotspots || [];
  if (prevHs.length !== nextHs.length) {
    changes.push(`Hotspots: ${nextHs.length} annotation${nextHs.length === 1 ? '' : 's'} (${nextHs.length > prevHs.length ? '+' : ''}${nextHs.length - prevHs.length})`);
  } else if (JSON.stringify(prevHs) !== JSON.stringify(nextHs)) {
    changes.push(`Hotspots: Position or text updated`);
  }

  // 4. Lighting & Environment
  if (prev.scene?.envId !== next.scene?.envId) {
    changes.push(`Environment: Changed to "${next.scene?.envId || 'Default'}"`);
  }
  if (prev.scene?.exposure !== next.scene?.exposure && next.scene?.exposure !== undefined) {
    changes.push(`Lighting: Exposure set to ${toDisplayExposure(next.scene.exposure).toFixed(2)} EV`);
  }
  if (prev.scene?.shadowIntensity !== next.scene?.shadowIntensity && next.scene?.shadowIntensity !== undefined) {
    changes.push(`Lighting: Shadow intensity ${Math.round((next.scene.shadowIntensity || 0) * 100)}%`);
  }
  if ((prev.lights || []).length !== (next.lights || []).length) {
    changes.push(`Studio Lights: ${(next.lights || []).length} light sources configured`);
  }

  // 5. Camera & Views
  if (prev.scene?.fov !== next.scene?.fov && next.scene?.fov) {
    changes.push(`Camera: FOV set to ${next.scene.fov}°`);
  }
  if (prev.scene?.turntable !== next.scene?.turntable && next.scene?.turntable !== undefined) {
    changes.push(`Camera: Turntable angle set to ${next.scene.turntable}°`);
  }
  if ((prev.views || []).length !== (next.views || []).length) {
    changes.push(`Saved Views: ${(next.views || []).length} preset angles`);
  }

  // 6. Scene Display & Effects
  if (prev.scene?.wireframe !== next.scene?.wireframe) {
    changes.push(`Display: Wireframe mode ${next.scene?.wireframe ? 'enabled' : 'disabled'}`);
  }
  if (prev.scene?.xray !== next.scene?.xray) {
    changes.push(`Display: X-Ray mode ${next.scene?.xray ? 'enabled' : 'disabled'}`);
  }
  if (prev.scene?.explode !== next.scene?.explode && next.scene?.explode !== undefined) {
    changes.push(`Scene: Explode separation set to ${Math.round((next.scene.explode || 0) * 100)}%`);
  }
  if (prev.scene?.bg !== next.scene?.bg) {
    changes.push(`Scene: Background color set to ${next.scene?.bg || 'Default'}`);
  }

  return changes.length > 0 ? changes : ['Scene parameters and configuration updated'];
}

/**
 * Computes structured side-by-side comparison categories for the Compare Modal.
 */
export function computeDetailedConfigDiff(
  vBefore: SceneConfig,
  vAfter: SceneConfig
): DiffCategory[] {
  const categories: DiffCategory[] = [];

  // Category 1: Materials & Textures
  const matItems: DiffItem[] = [];
  const bMats = vBefore.materials || [];
  const aMats = vAfter.materials || [];
  const allMatNames = Array.from(new Set([...bMats.map((m) => m.name), ...aMats.map((m) => m.name)]));

  if (allMatNames.length === 0) {
    matItems.push({
      label: 'Material Overrides',
      before: 'Default Model Shaders',
      after: 'Default Model Shaders',
      status: 'unchanged',
    });
  } else {
    allMatNames.forEach((name) => {
      const bm = bMats.find((m) => m.name === name);
      const am = aMats.find((m) => m.name === name);

      if (!bm && am) {
        matItems.push({
          label: `Material "${name}"`,
          before: 'Default',
          after: `${am.presetName || am.baseColor || 'Custom PBR'} (Metal: ${Math.round((am.metalness ?? 0) * 100)}%, Rough: ${Math.round((am.roughness ?? 0.5) * 100)}%)`,
          status: 'added',
        });
      } else if (bm && !am) {
        matItems.push({
          label: `Material "${name}"`,
          before: `${bm.presetName || bm.baseColor || 'Custom PBR'}`,
          after: 'Reset to Default',
          status: 'removed',
        });
      } else if (bm && am) {
        const bDesc = `${bm.presetName || bm.baseColor || 'PBR'} (M:${Math.round((bm.metalness ?? 0) * 100)}% R:${Math.round((bm.roughness ?? 0.5) * 100)}%)`;
        const aDesc = `${am.presetName || am.baseColor || 'PBR'} (M:${Math.round((am.metalness ?? 0) * 100)}% R:${Math.round((am.roughness ?? 0.5) * 100)}%)`;
        const isChanged = JSON.stringify(bm) !== JSON.stringify(am);
        matItems.push({
          label: `Material "${name}"`,
          before: bDesc,
          after: aDesc,
          status: isChanged ? 'changed' : 'unchanged',
        });
      }
    });
  }

  categories.push({
    title: 'Materials & Surface Textures',
    icon: '🎨',
    items: matItems,
    hasChanges: matItems.some((i) => i.status !== 'unchanged'),
  });

  // Category 2: Variants & Models
  const varItems: DiffItem[] = [];
  const bVars = vBefore.variants || [];
  const aVars = vAfter.variants || [];

  varItems.push({
    label: 'Total Variants',
    before: `${bVars.length} Variant${bVars.length === 1 ? '' : 's'}`,
    after: `${aVars.length} Variant${aVars.length === 1 ? '' : 's'}`,
    status: bVars.length === aVars.length ? 'unchanged' : 'changed',
  });

  const bActVar = bVars.find((v) => v.id === vBefore.activeVariant)?.label || vBefore.activeVariant || 'Default';
  const aActVar = aVars.find((v) => v.id === vAfter.activeVariant)?.label || vAfter.activeVariant || 'Default';
  varItems.push({
    label: 'Active Selected Variant',
    before: bActVar,
    after: aActVar,
    status: bActVar === aActVar ? 'unchanged' : 'changed',
  });

  categories.push({
    title: 'Variants & Colorways',
    icon: '📦',
    items: varItems,
    hasChanges: varItems.some((i) => i.status !== 'unchanged'),
  });

  // Category 3: Hotspots & Annotations
  const hsItems: DiffItem[] = [];
  const bHs = vBefore.hotspots || [];
  const aHs = vAfter.hotspots || [];

  hsItems.push({
    label: 'Hotspots Count',
    before: `${bHs.length} Annotation${bHs.length === 1 ? '' : 's'}`,
    after: `${aHs.length} Annotation${aHs.length === 1 ? '' : 's'}`,
    status: bHs.length === aHs.length ? 'unchanged' : 'changed',
  });

  if (aHs.length > 0 || bHs.length > 0) {
    const maxHs = Math.max(bHs.length, aHs.length);
    for (let i = 0; i < maxHs; i++) {
      const bh = bHs[i];
      const ah = aHs[i];
      if (!bh && ah) {
        hsItems.push({
          label: `Hotspot ${i + 1}`,
          before: '—',
          after: `"${ah.label || 'Point'}"`,
          status: 'added',
        });
      } else if (bh && !ah) {
        hsItems.push({
          label: `Hotspot ${i + 1}`,
          before: `"${bh.label || 'Point'}"`,
          after: '—',
          status: 'removed',
        });
      } else if (bh && ah) {
        const isChanged = bh.label !== ah.label || bh.position !== ah.position;
        hsItems.push({
          label: `Hotspot ${i + 1}`,
          before: `"${bh.label || 'Point'}"`,
          after: `"${ah.label || 'Point'}"`,
          status: isChanged ? 'changed' : 'unchanged',
        });
      }
    }
  }

  categories.push({
    title: 'Hotspots & Annotations',
    icon: '📍',
    items: hsItems,
    hasChanges: hsItems.some((i) => i.status !== 'unchanged'),
  });

  // Category 4: Environment & Lighting
  const envItems: DiffItem[] = [];
  const bEnv = vBefore.scene?.envId || 'neutral';
  const aEnv = vAfter.scene?.envId || 'neutral';
  envItems.push({
    label: 'HDRI Environment Preset',
    before: bEnv,
    after: aEnv,
    status: bEnv === aEnv ? 'unchanged' : 'changed',
  });

  const bExp = toDisplayExposure(vBefore.scene?.exposure).toFixed(2);
  const aExp = toDisplayExposure(vAfter.scene?.exposure).toFixed(2);
  envItems.push({
    label: 'Exposure (EV)',
    before: `${bExp} EV`,
    after: `${aExp} EV`,
    status: bExp === aExp ? 'unchanged' : 'changed',
  });

  const bShad = Math.round((vBefore.scene?.shadowIntensity ?? 1.0) * 100);
  const aShad = Math.round((vAfter.scene?.shadowIntensity ?? 1.0) * 100);
  envItems.push({
    label: 'Shadow Intensity',
    before: `${bShad}%`,
    after: `${aShad}%`,
    status: bShad === aShad ? 'unchanged' : 'changed',
  });

  const bLights = (vBefore.lights || []).length;
  const aLights = (vAfter.lights || []).length;
  envItems.push({
    label: 'Studio Lights',
    before: `${bLights} Light source${bLights === 1 ? '' : 's'}`,
    after: `${aLights} Light source${aLights === 1 ? '' : 's'}`,
    status: bLights === aLights ? 'unchanged' : 'changed',
  });

  categories.push({
    title: 'Environment & Lighting',
    icon: '💡',
    items: envItems,
    hasChanges: envItems.some((i) => i.status !== 'unchanged'),
  });

  // Category 5: Camera & Views
  const camItems: DiffItem[] = [];
  const bFov = vBefore.scene?.fov ?? 30;
  const aFov = vAfter.scene?.fov ?? 30;
  camItems.push({
    label: 'Field of View (FOV)',
    before: `${bFov}°`,
    after: `${aFov}°`,
    status: bFov === aFov ? 'unchanged' : 'changed',
  });

  const bTurn = vBefore.scene?.turntable ?? 0;
  const aTurn = vAfter.scene?.turntable ?? 0;
  camItems.push({
    label: 'Turntable Angle',
    before: `${bTurn}°`,
    after: `${aTurn}°`,
    status: bTurn === aTurn ? 'unchanged' : 'changed',
  });

  const bViews = (vBefore.views || []).length;
  const aViews = (vAfter.views || []).length;
  camItems.push({
    label: 'Saved Camera Views',
    before: `${bViews} Preset View${bViews === 1 ? '' : 's'}`,
    after: `${aViews} Preset View${aViews === 1 ? '' : 's'}`,
    status: bViews === aViews ? 'unchanged' : 'changed',
  });

  categories.push({
    title: 'Camera & Navigation',
    icon: '📷',
    items: camItems,
    hasChanges: camItems.some((i) => i.status !== 'unchanged'),
  });

  // Category 6: Scene Display & Effects
  const sceneItems: DiffItem[] = [];
  const bWire = !!vBefore.scene?.wireframe;
  const aWire = !!vAfter.scene?.wireframe;
  sceneItems.push({
    label: 'Wireframe Mode',
    before: bWire ? 'Enabled' : 'Disabled',
    after: aWire ? 'Enabled' : 'Disabled',
    status: bWire === aWire ? 'unchanged' : 'changed',
  });

  const bXray = !!vBefore.scene?.xray;
  const aXray = !!vAfter.scene?.xray;
  sceneItems.push({
    label: 'X-Ray Mode',
    before: bXray ? 'Enabled' : 'Disabled',
    after: aXray ? 'Enabled' : 'Disabled',
    status: bXray === aXray ? 'unchanged' : 'changed',
  });

  const bExplode = Math.round((vBefore.scene?.explode ?? 0) * 100);
  const aExplode = Math.round((vAfter.scene?.explode ?? 0) * 100);
  sceneItems.push({
    label: 'Explode Displacement',
    before: `${bExplode}%`,
    after: `${aExplode}%`,
    status: bExplode === aExplode ? 'unchanged' : 'changed',
  });

  const bBg = vBefore.scene?.bg || 'Default (#EDEDED)';
  const aBg = vAfter.scene?.bg || 'Default (#EDEDED)';
  sceneItems.push({
    label: 'Background',
    before: bBg,
    after: aBg,
    status: bBg === aBg ? 'unchanged' : 'changed',
  });

  categories.push({
    title: 'Scene Display & Effects',
    icon: '⚙️',
    items: sceneItems,
    hasChanges: sceneItems.some((i) => i.status !== 'unchanged'),
  });

  return categories;
}

/** One setting that differs between a saved version and the current scene. */
export interface VersionDifference {
  group: string;
  label: string;
  /** Value in the saved version. */
  before: string;
  /** Value in the current scene. */
  after: string;
}

/** Flat list of the settings that differ between a saved version and the current scene. */
export function listVersionDifferences(version: SceneConfig, current: SceneConfig): VersionDifference[] {
  return computeDetailedConfigDiff(version, current).flatMap((cat) =>
    cat.items
      .filter((i) => i.status !== 'unchanged')
      .map((i) => ({ group: cat.title, label: i.label, before: i.before, after: i.after }))
  );
}

/** Shown name of a version, without the "Auto-save: " prefix auto-saves carry. */
export function versionDisplayName(v: { name?: string; note?: string }): string {
  let name = (v.name || v.note || 'Untitled version').replace(/^Auto-save:\s*/i, '');
  // Backups of backups nest their names; keep only the innermost one.
  const nested = /^(?:Backup before restoring|Before restoring)\s*"(.*)"$/i;
  let inner = name;
  while (nested.test(inner)) inner = inner.replace(nested, '$1');
  if (inner !== name) name = `Before restoring "${inner}"`;
  return name;
}

/** Fingerprint of a scene after the same normalisation the editor applies, for "is this the same scene?" checks. */
export function sceneKey(cfg?: SceneConfig | null): string {
  if (!cfg) return '';
  try {
    return configFingerprint(ensureVariantSettings(cfg));
  } catch {
    return configFingerprint(cfg);
  }
}
