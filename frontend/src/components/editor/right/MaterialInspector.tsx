import React, { useRef, useState, useEffect } from 'react';
import { SceneConfig, MaterialOverride } from '../../../types';
import { PaletteIcon, UploadIcon, ChevronRightIcon, ChevronDownIcon, RotateCcwIcon, RotateCwIcon, TrashIcon, CheckCircleIcon, LockIcon } from '../../icons';
import { readableName } from '../../../utils/materialGroups';
import { useStore } from '../../../state/store';
import { Flyout } from '../../common/Flyout';
import { initialMaterialKey } from '../../../utils/materialApply';
import { EditableSliderValue } from '../../common/EditableSliderValue';
import { isOptionLoaded, markOptionLoaded, LoadedOptionKind } from '../../../utils/loadedOptions';

// How long a texture or colour shows its loading ring the first time a user picks it.
const OPTION_LOAD_MS = 1500;

interface MaterialInspectorProps {
  materialId?: string;
  config: SceneConfig;
  availableMaterials?: string[];
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onApplyMaterialToViewer?: (mat: MaterialOverride) => void;
  onSelectMaterial?: (materialName: string) => void;
}

export const PREDEFINED_TEXTURE_PRESETS = [
  {
    id: 'carbon-fiber',
    name: 'Carbon Fiber',
    color: '#151515',
    roughness: 0.28,
    metalness: 0.85,
    preview: 'radial-gradient(circle at 35% 30%, #484848 0%, #202020 50%, #0a0a0a 100%)',
    sub: 'Twill weave finish',
    category: 'Composites',
  },
  {
    id: 'brushed-titanium',
    name: 'Brushed Titanium',
    color: '#B0B5BA',
    roughness: 0.35,
    metalness: 0.95,
    preview: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #b8bec4 50%, #5a626a 100%)',
    sub: 'Anodized metal',
    category: 'Metals',
  },
  {
    id: 'perforated-mesh',
    name: 'Perforated Mesh',
    color: '#222222',
    roughness: 0.65,
    metalness: 0.15,
    preview: 'radial-gradient(circle at 35% 30%, #4e4e4e 0%, #222222 55%, #101010 100%)',
    sub: 'Sports synthetic',
    category: 'Composites',
  },
  {
    id: 'saffiano-leather',
    name: 'Saffiano Leather',
    color: '#3B2418',
    roughness: 0.55,
    metalness: 0.05,
    preview: 'radial-gradient(circle at 35% 30%, #68422d 0%, #3B2418 55%, #190c06 100%)',
    sub: 'Textured grain',
    category: 'Leather & Fabric',
  },
  {
    id: 'obsidian-marble',
    name: 'Obsidian Marble',
    color: '#1C1E24',
    roughness: 0.12,
    metalness: 0.3,
    preview: 'radial-gradient(circle at 35% 25%, #3a4150 0%, #1c1e24 60%, #0c0d10 100%)',
    sub: 'Polished stone',
    category: 'Stone & Ceramic',
  },
  {
    id: 'soft-fabric',
    name: 'Soft Knit Fabric',
    color: '#E8E5DF',
    roughness: 0.88,
    metalness: 0.0,
    preview: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #e8e5df 55%, #b2ada4 100%)',
    sub: 'Woven yarn',
    category: 'Leather & Fabric',
  },
  {
    id: 'anodized-gold',
    name: 'Anodized Gold',
    color: '#D4AF37',
    roughness: 0.22,
    metalness: 0.92,
    preview: 'radial-gradient(circle at 35% 30%, #fff0a8 0%, #D4AF37 50%, #856411 100%)',
    sub: '18K luster',
    category: 'Metals',
  },
  {
    id: 'matte-rubber',
    name: 'Matte Rubber',
    color: '#1E1E1E',
    roughness: 0.72,
    metalness: 0.02,
    preview: 'radial-gradient(circle at 35% 30%, #3a3a3a 0%, #1e1e1e 60%, #0d0d0d 100%)',
    sub: 'Tactile grip',
    category: 'Rubber & Plastic',
  },
  {
    id: 'polished-chrome',
    name: 'Polished Chrome',
    color: '#F0F4F8',
    roughness: 0.05,
    metalness: 1.0,
    preview: 'radial-gradient(circle at 30% 25%, #ffffff 0%, #d8e0e6 45%, #6a7682 100%)',
    sub: 'Mirror luster',
    category: 'Metals',
  },
  {
    id: 'walnut-wood',
    name: 'Walnut Wood',
    color: '#5C3A21',
    roughness: 0.45,
    metalness: 0.0,
    preview: 'radial-gradient(circle at 35% 30%, #8b5a35 0%, #5c3a21 55%, #2a170a 100%)',
    sub: 'Rich grain',
    category: 'Wood',
  },
  {
    id: 'emerald-ceramic',
    name: 'Emerald Ceramic',
    color: '#1A5340',
    roughness: 0.15,
    metalness: 0.1,
    preview: 'radial-gradient(circle at 35% 25%, #349675 0%, #1A5340 55%, #0a251c 100%)',
    sub: 'Glazed porcelain',
    category: 'Stone & Ceramic',
  },
  {
    id: 'frosted-glass',
    name: 'Frosted Glass',
    color: '#EDF5F7',
    roughness: 0.25,
    metalness: 0.05,
    preview: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #d2e7ec 55%, #88abb5 100%)',
    sub: 'Translucent matte',
    category: 'Glass',
  },
];

// Fixed display order for the category dropdown — derived (id/label/count)
// from whatever presets actually exist above, so adding/removing a preset's
// category never needs a second list kept in sync by hand.
const TEXTURE_CATEGORY_ORDER = [
  'Metals',
  'Composites',
  'Leather & Fabric',
  'Stone & Ceramic',
  'Wood',
  'Rubber & Plastic',
  'Glass',
];
const TEXTURE_CATEGORIES: { id: string; label: string; count: number }[] = (() => {
  const counts = new Map<string, number>();
  PREDEFINED_TEXTURE_PRESETS.forEach((p) => counts.set(p.category, (counts.get(p.category) || 0) + 1));
  return TEXTURE_CATEGORY_ORDER.filter((c) => counts.has(c)).map((c) => ({
    id: c,
    label: c,
    count: counts.get(c) as number,
  }));
})();

export const MaterialInspector: React.FC<MaterialInspectorProps> = ({
  materialId,
  config,
  availableMaterials = [],
  onUpdateConfig,
  onApplyMaterialToViewer,
  onSelectMaterial,
}) => {
  const { showToast } = useStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const presetBtnRef = useRef<HTMLButtonElement>(null);
  const colorBtnRef = useRef<HTMLButtonElement>(null);
  const diffuseBtnRef = useRef<HTMLButtonElement>(null);

  const [flyoutOpen, setFlyoutOpen] = useState<'preset' | 'color' | 'diffuse' | null>(null);
  // Locked in the Materials list: shown read-only until it is unlocked.
  const isMaterialLocked = !!materialId && (config.lockedMaterials || []).includes(materialId);
  useEffect(() => {
    if (isMaterialLocked) setFlyoutOpen(null);
  }, [isMaterialLocked]);
  const [texturePresetTab, setTexturePresetTab] = useState<'presets' | 'custom'>('presets');
  const [textureCategory, setTextureCategory] = useState<string>('all');
  const [isTextureCatOpen, setIsTextureCatOpen] = useState(false);

  // Uploaded Textures Gallery state (stored in localStorage)
  const [uploadedTextures, setUploadedTextures] = useState<Array<{ id: string; name: string; url: string }>>(() => {
    try {
      const saved = localStorage.getItem('sm_uploaded_textures');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const materialsList = config.materials || [];
  // The toolbar button can open this panel with a placeholder name ("Default")
  // that is not a material of the model: use a real one instead, so the panel
  // shows that material's actual values.
  const isKnownMaterial = (name?: string) =>
    !!name && (availableMaterials.includes(name) || (config.materials || []).some((m) => m.name === name));
  const activeMatName =
    (isKnownMaterial(materialId) && materialId) ||
    (isKnownMaterial(config.activeMaterial) && config.activeMaterial) ||
    availableMaterials[0] ||
    materialId ||
    config.activeMaterial ||
    'Default Material';
  const currentMat =
    materialsList.find((m) => m.name === activeMatName) || {
      id: 'mat_' + activeMatName,
      name: activeMatName,
      baseColor: undefined,
      // Unset until the user changes them: the model keeps its own values.
      roughness: undefined,
      metalness: undefined,
      opacity: undefined,
      alphaMode: undefined,
      presetName: undefined,
      textureUrl: undefined,
      textureRotation: 0,
      textureScale: 1,
    };

  // Re-read the model's values whenever a 3D viewer finishes loading. Listened
  // for on the whole document (capture phase), because the viewer element is
  // replaced when a model or Preview mode changes, and its 'load' doesn't bubble.
  const [, setModelLoadTick] = useState(0);
  useEffect(() => {
    const onLoad = (e: Event) => {
      if ((e.target as Element | null)?.tagName === 'MODEL-VIEWER') {
        // After the editor has recorded the model's original values.
        window.setTimeout(() => setModelLoadTick((t) => t + 1), 0);
      }
    };
    document.addEventListener('load', onLoad, true);
    // The model may already be loaded when the panel opens.
    const t = window.setTimeout(() => setModelLoadTick((n) => n + 1), 300);
    return () => {
      document.removeEventListener('load', onLoad, true);
      window.clearTimeout(t);
    };
  }, []);

  // The model's own values for this material, shown until the user changes them.
  // Taken from the values captured when the model loaded (not the live material,
  // which a selection highlight or an earlier edit may have changed), and only
  // from a loaded material: variant-only materials share names but have no data.
  const modelMat = (() => {
    try {
      const mv: any = document.querySelector('.well model-viewer');
      const mats: any[] = mv?.model?.materials || [];
      const idx = mats.findIndex((x: any) => x && x.name === activeMatName && x.isLoaded !== false);
      if (idx < 0) return null;
      const initial = mv?.__initialMaterials?.get?.(initialMaterialKey(idx));
      if (initial) {
        return {
          metalness: initial.metallicFactor as number,
          roughness: initial.roughnessFactor as number,
          opacity: (initial.baseColorFactor?.[3] ?? 1) as number,
        };
      }
      const pbr = mats[idx]?.pbrMetallicRoughness;
      if (!pbr) return null;
      return {
        metalness: pbr.metallicFactor as number,
        roughness: pbr.roughnessFactor as number,
        opacity: (pbr.baseColorFactor?.[3] ?? 1) as number,
      };
    } catch {
      return null;
    }
  })();

  const updateCurrentMaterial = (updater: (prev: MaterialOverride) => MaterialOverride) => {
    const updated = updater(currentMat);
    onUpdateConfig((c) => {
      const existing = (c.materials || []).filter((m) => m.name !== activeMatName);
      return {
        ...c,
        materials: [...existing, updated],
        activeMaterial: activeMatName,
      };
    });
    if (onApplyMaterialToViewer) {
      onApplyMaterialToViewer(updated);
    }
  };

  const handleResetMaterial = () => {
    onUpdateConfig((c) => ({
      ...c,
      materials: (c.materials || []).filter((m) => m.name !== activeMatName),
    }));
    setFlyoutOpen(null);
    showToast(`Reset ${activeMatName} to original model values`);
  };

  // First pick of a texture or colour by this user: show the loading ring, then
  // apply. Once applied it is remembered for the user, and applies at once.
  const [loadingOption, setLoadingOption] = useState<{ kind: LoadedOptionKind; id: string } | null>(null);
  const loadTimerRef = useRef<number | null>(null);
  // Switching to another material (or closing the panel) cancels a pending apply.
  useEffect(
    () => () => {
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
      setLoadingOption(null);
    },
    [activeMatName]
  );
  const applyAfterFirstLoad = (kind: LoadedOptionKind, id: string, apply: () => void) => {
    if (loadingOption && loadingOption.kind === kind && loadingOption.id === id) return;
    if (loadTimerRef.current !== null) {
      window.clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    if (isOptionLoaded(kind, id)) {
      setLoadingOption(null);
      apply();
      return;
    }
    setLoadingOption({ kind, id });
    loadTimerRef.current = window.setTimeout(() => {
      loadTimerRef.current = null;
      markOptionLoaded(kind, id);
      setLoadingOption(null);
      apply();
    }, OPTION_LOAD_MS);
  };
  const isOptionLoading = (kind: LoadedOptionKind, id: string) =>
    !!loadingOption && loadingOption.kind === kind && loadingOption.id === id;

  // Toggle Texture Preset: 1st click applies, 2nd click unapplies
  const handleTogglePreset = (preset: (typeof PREDEFINED_TEXTURE_PRESETS)[0]) => {
    if (isOptionLoading('texture', preset.id)) return;
    if (currentMat.presetName === preset.name) {
      updateCurrentMaterial((prev) => ({
        ...prev,
        presetName: undefined,
        baseColor: undefined,
        roughness: undefined,
        metalness: undefined,
      }));
      showToast(`Unapplied ${preset.name}`);
    } else {
      applyAfterFirstLoad('texture', preset.id, () => {
        updateCurrentMaterial((prev) => ({
          ...prev,
          baseColor: preset.color,
          roughness: preset.roughness,
          metalness: preset.metalness,
          presetName: preset.name,
        }));
        showToast(`Applied ${preset.name}`);
      });
    }
  };

  // Toggle Base Color: 1st click applies, 2nd click unapplies
  const handleToggleBaseColor = (hex: string) => {
    if (isOptionLoading('color', hex)) return;
    if (currentMat.baseColor === hex) {
      updateCurrentMaterial((prev) => ({
        ...prev,
        baseColor: undefined,
      }));
      showToast('Unapplied base color');
    } else {
      applyAfterFirstLoad('color', hex, () => {
        updateCurrentMaterial((prev) => ({
          ...prev,
          baseColor: hex,
        }));
        showToast(`Applied color ${hex}`);
      });
    }
  };

  // Toggle Diffuse Texture Map: 1st click applies, 2nd click unapplies
  const handleToggleDiffuseMap = (url: string, name: string) => {
    if (currentMat.textureUrl === url) {
      updateCurrentMaterial((prev) => ({
        ...prev,
        textureUrl: undefined,
        presetName: prev.presetName === name ? undefined : prev.presetName,
      }));
      showToast('Unapplied diffuse texture');
    } else {
      updateCurrentMaterial((prev) => ({
        ...prev,
        textureUrl: url,
        presetName: name,
      }));
      showToast(`Applied ${name}`);
    }
  };

  const handleTextureUpload = (file: File) => {
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
      showToast('Please select a PNG, JPG, or WebP texture');
      return;
    }
    const textureUrl = URL.createObjectURL(file);
    const newTex = {
      id: 'tex_' + Date.now(),
      name: file.name,
      url: textureUrl,
    };

    setUploadedTextures((prev) => {
      const filtered = prev.filter((t) => t.name !== file.name);
      const next = [newTex, ...filtered];
      try {
        localStorage.setItem('sm_uploaded_textures', JSON.stringify(next.slice(0, 20)));
      } catch {}
      return next;
    });

    updateCurrentMaterial((prev) => ({
      ...prev,
      textureUrl,
      presetName: file.name,
      textureRotation: prev.textureRotation || 0,
      textureScale: prev.textureScale || 1,
    }));
    showToast(`Uploaded & applied ${file.name}`);
  };

  const handleDeleteUploadedTexture = (id: string, url: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setUploadedTextures((prev) => {
      const next = prev.filter((t) => t.id !== id);
      try {
        localStorage.setItem('sm_uploaded_textures', JSON.stringify(next));
      } catch {}
      return next;
    });

    if (currentMat.textureUrl === url) {
      updateCurrentMaterial((prev) => ({
        ...prev,
        textureUrl: undefined,
        presetName: undefined,
      }));
    }

    showToast('Custom texture deleted');
  };

  const paletteColors = [
    '#FFFFFF',
    '#F1F0EE',
    '#EDEDED',
    '#D6D6D6',
    '#B4B4B4',
    '#7A7A7A',
    '#3A3A3A',
    '#1A1A1A',
    '#C33C2C',
    '#2C55E8',
    '#3E8B45',
    '#D4AF37',
    '#E55B2A',
    '#8E44AD',
    '#3B2418',
  ];

  return (
    <div>
      {/* Right Panel Header */}
      <div className="rp-h">
        <div className="ic">
          <PaletteIcon size={14} />
        </div>
        <div>
          <h3>Material</h3>
          <div className="t">PBR &amp; Textures</div>
        </div>
      </div>

      {isMaterialLocked && (
        <div className="mat-locked-note" role="status">
          <LockIcon size={12} />
          <span>
            <b>{readableName(materialId)}</b> is locked. Unlock it in the Materials list to edit it.
          </span>
        </div>
      )}
      {/* A locked material is read-only: every control below is disabled. */}
      <fieldset
        disabled={isMaterialLocked}
        className={`mat-fs ${isMaterialLocked ? 'is-locked' : ''}`}
        aria-disabled={isMaterialLocked || undefined}
      >
      <div className="rp-b">
        {/* Material Selection Group */}
        {/* <div className="grp">
          <div className="gh">Active Mesh Material</div>
          <select
            className="sel"
            style={{
              width: '100%',
              padding: '6px 9px',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--line)',
              background: 'var(--card-bg, #fff)',
              fontSize: '11px',
              fontWeight: 500,
              cursor: 'pointer',
              outline: 'none',
              marginBottom: '6px',
            }}
            value={activeMatName}
            onChange={(e) => {
              const selected = e.target.value;
              onUpdateConfig((c) => ({
                ...c,
                activeMaterial: selected,
              }));
              if (onSelectMaterial) {
                onSelectMaterial(selected);
              }
            }}
          >
            {availableMaterials.length > 0 ? (
              availableMaterials.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))
            ) : (
              <option value={activeMatName}>{activeMatName}</option>
            )}
          </select>
        </div> */}

        {/* Surface & Presets Section */}
        <div className="grp">
          <div className="gh">Surface &amp; Presets</div>

          {/* Texture Preset Row (Clean, opens flyout with Predefined / Custom tabs) */}
          <button
            ref={presetBtnRef}
            className="prow"
            onClick={() => {
              setTexturePresetTab('presets');
              setFlyoutOpen(flyoutOpen === 'preset' ? null : 'preset');
            }}
          >
            <span className="nm" style={{ fontSize: '12px' }}>
              Textures
            </span>
            <span className="val" style={{ color: 'var(--ink-3)', fontSize: '11px' }}>
              {currentMat.presetName || 'None'}
            </span>
            <span
              className="pv"
              style={{
                background:
                  PREDEFINED_TEXTURE_PRESETS.find((p) => p.name === currentMat.presetName)?.preview ||
                  currentMat.baseColor ||
                  '#EDEDED',
              }}
            />
            <span className="cv">
              <ChevronRightIcon size={13} />
            </span>
          </button>

          {/* Base Color Row (Clean, opens flyout) */}
          <button
            ref={colorBtnRef}
            className="prow"
            onClick={() => setFlyoutOpen(flyoutOpen === 'color' ? null : 'color')}
          >
            <span className="nm" style={{ fontSize: '12px' }}>
              Color
            </span>
            <span
              className="val"
              style={{
                color: 'var(--ink-3)',
                fontSize: '11px',
                fontFamily: 'Space Mono, monospace',
              }}
            >
              {currentMat.baseColor }
            </span>
            <span className="pv" style={{ background: currentMat.baseColor || '#FFFFFF' }} />
            <span className="cv">
              <ChevronRightIcon size={13} />
            </span>
          </button>

          {/* Diffuse Texture Map Row (Opens custom tab of texture preset flyout) */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleTextureUpload(file);
            }}
          />
        </div>

        {/* Texture Transform & Orientation Controls (Visible when a diffuse texture is applied) */}
        {currentMat.textureUrl && (
          <div className="grp">
            <div className="gh" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Texture Orientation</span>
              {(currentMat.textureRotation !== 0 || currentMat.textureScale !== 1) && (
                <button
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--ink-2)',
                    fontSize: '10px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  onClick={() =>
                    updateCurrentMaterial((prev) => ({
                      ...prev,
                      textureRotation: 0,
                      textureScale: 1,
                    }))
                  }
                  title="Reset texture angle and scale"
                >
                  <RotateCcwIcon size={10} />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {/* Rotation Degree Slider */}
            <div className="row" style={{ marginTop: '4px' }}>
              <span className="lbl" style={{ fontSize: '11px' }}>
                Rotation Angle
              </span>
              <EditableSliderValue
                ariaLabel="Rotation Angle value"
                value={Math.round(currentMat.textureRotation || 0)}
                min={0}
                max={360}
                step={1}
                suffix="°"
                style={{ fontSize: '11px' }}
                onChange={(v) =>
                  updateCurrentMaterial((prev) => ({
                    ...prev,
                    textureRotation: v,
                  }))
                }
              />
            </div>
            <input
              type="range"
              min="0"
              max="360"
              step="1"
              value={currentMat.textureRotation || 0}
              onChange={(e) =>
                updateCurrentMaterial((prev) => ({
                  ...prev,
                  textureRotation: parseFloat(e.target.value),
                }))
              }
            />

            {/* Clean Segmented Angle Snap Buttons & Rotate +90° action */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '6px', marginBottom: '12px' }}>
              {[0, 90, 180, 270].map((deg) => {
                const isSelected = Math.round(currentMat.textureRotation || 0) === deg;
                return (
                  <button
                    key={deg}
                    type="button"
                    className={`btn ${isSelected ? 'btn-pri' : 'btn-sec'}`}
                    style={{
                      flex: 1,
                      height: '24px',
                      padding: 0,
                      fontSize: '10px',
                      fontFamily: 'Space Mono, monospace',
                      justifyContent: 'center',
                    }}
                    onClick={() =>
                      updateCurrentMaterial((prev) => ({
                        ...prev,
                        textureRotation: deg,
                      }))
                    }
                  >
                    {deg}°
                  </button>
                );
              })}
              <button
                type="button"
                className="btn btn-sec"
                style={{
                  height: '24px',
                  padding: '0 8px',
                  fontSize: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
                onClick={() =>
                  updateCurrentMaterial((prev) => ({
                    ...prev,
                    textureRotation: ((prev.textureRotation || 0) + 90) % 360,
                  }))
                }
                title="Rotate +90 degrees"
              >
                <RotateCwIcon size={11} />
                <span>+90°</span>
              </button>
            </div>

            {/* Tiling Scale Slider */}
            <div className="row">
              <span className="lbl" style={{ fontSize: '11px' }}>
                Texture Scale (Tiling)
              </span>
              <EditableSliderValue
                ariaLabel="Texture Scale value"
                value={currentMat.textureScale || 1}
                min={0.2}
                max={4.0}
                step={0.1}
                decimals={1}
                suffix="x"
                style={{ fontSize: '11px' }}
                onChange={(v) =>
                  updateCurrentMaterial((prev) => ({
                    ...prev,
                    textureScale: v,
                  }))
                }
              />
            </div>
            <input
              type="range"
              min="0.2"
              max="4.0"
              step="0.1"
              value={currentMat.textureScale || 1}
              onChange={(e) =>
                updateCurrentMaterial((prev) => ({
                  ...prev,
                  textureScale: parseFloat(e.target.value),
                }))
              }
            />

            {/* Clean Scale Presets */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '6px' }}>
              {[0.5, 1.0, 2.0, 3.0].map((sc) => {
                const isSelected = Math.abs((currentMat.textureScale || 1) - sc) < 0.05;
                return (
                  <button
                    key={sc}
                    type="button"
                    className={`btn ${isSelected ? 'btn-pri' : 'btn-sec'}`}
                    style={{
                      flex: 1,
                      height: '24px',
                      padding: 0,
                      fontSize: '10px',
                      fontFamily: 'Space Mono, monospace',
                      justifyContent: 'center',
                    }}
                    onClick={() =>
                      updateCurrentMaterial((prev) => ({
                        ...prev,
                        textureScale: sc,
                      }))
                    }
                  >
                    {sc.toFixed(1)}x
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Common Physical Parameters Section */}
        <div className="grp">
          <div className="gh">Physical Parameters</div>

          <div className="row" style={{ marginTop: '2px' }}>
            <span className="lbl" style={{ fontSize: '11px' }}>
              Metalness
            </span>
            <EditableSliderValue
              ariaLabel="Metalness value"
              value={Math.round((currentMat.metalness ?? modelMat?.metalness ?? 0) * 100)}
              min={0}
              max={100}
              step={1}
              suffix="%"
              style={{ fontSize: '11px' }}
              onChange={(v) =>
                updateCurrentMaterial((prev) => ({
                  ...prev,
                  metalness: v / 100,
                }))
              }
            />
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={currentMat.metalness ?? modelMat?.metalness ?? 0}
            onChange={(e) =>
              updateCurrentMaterial((prev) => ({
                ...prev,
                metalness: parseFloat(e.target.value),
              }))
            }
          />

          <div className="row" style={{ marginTop: '10px' }}>
            <span className="lbl" style={{ fontSize: '11px' }}>
              Roughness
            </span>
            <EditableSliderValue
              ariaLabel="Roughness value"
              value={Math.round((currentMat.roughness ?? modelMat?.roughness ?? 0.5) * 100)}
              min={0}
              max={100}
              step={1}
              suffix="%"
              style={{ fontSize: '11px' }}
              onChange={(v) =>
                updateCurrentMaterial((prev) => ({
                  ...prev,
                  roughness: v / 100,
                }))
              }
            />
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={currentMat.roughness ?? modelMat?.roughness ?? 0.5}
            onChange={(e) =>
              updateCurrentMaterial((prev) => ({
                ...prev,
                roughness: parseFloat(e.target.value),
              }))
            }
          />

          <div className="row" style={{ marginTop: '10px' }}>
            <span className="lbl" style={{ fontSize: '11px' }}>
              Opacity
            </span>
            <EditableSliderValue
              ariaLabel="Opacity value"
              value={Math.round((currentMat.opacity ?? modelMat?.opacity ?? 1.0) * 100)}
              min={5}
              max={100}
              step={1}
              suffix="%"
              style={{ fontSize: '11px' }}
              onChange={(v) => {
                const next = v / 100;
                updateCurrentMaterial((prev) => ({
                  ...prev,
                  opacity: next,
                  alphaMode: next < 0.99 ? 'BLEND' : 'OPAQUE',
                }));
              }}
            />
          </div>
          <input
            type="range"
            min="0.05"
            max="1"
            step="0.01"
            value={currentMat.opacity ?? modelMat?.opacity ?? 1.0}
            onChange={(e) =>
              updateCurrentMaterial((prev) => ({
                ...prev,
                opacity: parseFloat(e.target.value),
                alphaMode: parseFloat(e.target.value) < 0.99 ? 'BLEND' : 'OPAQUE',
              }))
            }
          />
        </div>

        {/* Reset Material to Original Button */}
        <div className="grp" style={{ borderBottom: 'none' }}>
          <button
            className="btn btn-sec"
            style={{
              width: '100%',
              height: '28px',
              fontSize: '11px',
              gap: '6px',
              color: 'var(--ink-2)',
            }}
            onClick={handleResetMaterial}
            title="Restore original model values & textures"
          >
            <RotateCcwIcon size={12} />
            Reset to Original Values
          </button>
        </div>
      </div>
      </fieldset>

      {/* Flyout 1: Texture Preset Library & Custom Diffuse Map (Two-Panel Tabbed Flyout in Sphere Format) */}
      <Flyout
        isOpen={flyoutOpen === 'preset' || flyoutOpen === 'diffuse'}
        anchorEl={flyoutOpen === 'diffuse' ? diffuseBtnRef.current : presetBtnRef.current}
        className="flyout-env"
        onClose={() => setFlyoutOpen(null)}
      >
        <div className="fy-tabs">
          <button
            className={texturePresetTab === 'presets' ? 'on' : ''}
            onClick={() => setTexturePresetTab('presets')}
          >
            Predefined
          </button>
          <button
            className={texturePresetTab === 'custom' ? 'on' : ''}
            onClick={() => setTexturePresetTab('custom')}
          >
            Custom
          </button>
        </div>

        <div className="fy-b">
          {texturePresetTab === 'presets' ? (
            /* Panel 1: Predefined Textures Library, browsable by category —
               same category-dropdown + sphere-grid UI as the Environment
               library, so both pickers behave and look identically. */
            <div className="env-lib">
              <div className="env-cat-dropdown">
                <button
                  type="button"
                  className="env-cat-btn"
                  onClick={() => setIsTextureCatOpen((v) => !v)}
                  aria-expanded={isTextureCatOpen}
                >
                  <span className="env-cat-btn-label">
                    {textureCategory === 'all' ? 'All Textures' : textureCategory}
                  </span>
                  <span className="env-cat-btn-count">
                    {textureCategory === 'all'
                      ? PREDEFINED_TEXTURE_PRESETS.length
                      : TEXTURE_CATEGORIES.find((c) => c.id === textureCategory)?.count ?? 0}
                  </span>
                  <ChevronDownIcon size={13} style={{ transform: isTextureCatOpen ? 'rotate(180deg)' : 'none' }} />
                </button>

                {isTextureCatOpen && (
                  <div className="env-cat-list">
                    <button
                      type="button"
                      className={`env-cat-row ${textureCategory === 'all' ? 'on' : ''}`}
                      onClick={() => {
                        setTextureCategory('all');
                        setIsTextureCatOpen(false);
                      }}
                    >
                      <ChevronRightIcon size={12} />
                      <span className="env-cat-row-label">All Textures</span>
                      <span className="env-cat-row-count">{PREDEFINED_TEXTURE_PRESETS.length}</span>
                    </button>
                    {TEXTURE_CATEGORIES.map((cat) => (
                      <button
                        type="button"
                        key={cat.id}
                        className={`env-cat-row ${textureCategory === cat.id ? 'on' : ''}`}
                        onClick={() => {
                          setTextureCategory(cat.id);
                          setIsTextureCatOpen(false);
                        }}
                      >
                        <ChevronRightIcon size={12} />
                        <span className="env-cat-row-label">{cat.label}</span>
                        <span className="env-cat-row-count">{cat.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!isTextureCatOpen && (
                <div className="envsphere-grid">
                  {PREDEFINED_TEXTURE_PRESETS.filter(
                    (preset) => textureCategory === 'all' || preset.category === textureCategory
                  ).map((preset) => {
                    const isPresetActive = currentMat.presetName === preset.name;
                    const isPresetLoading = isOptionLoading('texture', preset.id);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`envsphere ${isPresetActive ? 'on' : ''} ${isPresetLoading ? 'loading' : ''}`}
                        aria-pressed={isPresetActive}
                        aria-busy={isPresetLoading}
                        onClick={() => handleTogglePreset(preset)}
                        title={isPresetActive ? `Click to unapply ${preset.name}` : `Apply ${preset.name} (${preset.sub})`}
                      >
                        <span className="ball-wrap">
                          <span className="ball" style={{ background: preset.preview }} />
                          {isPresetLoading && (
                            <svg className="env-progress-ring" viewBox="0 0 80 80" aria-hidden="true">
                              <circle className="env-progress-track" cx="40" cy="40" r="38" />
                              <circle
                                className="env-progress-fill"
                                cx="40"
                                cy="40"
                                r="38"
                                style={{ animationDuration: `${OPTION_LOAD_MS}ms` }}
                              />
                            </svg>
                          )}
                          {isPresetActive && !isPresetLoading && (
                            <span className="check">
                              <CheckCircleIcon size={13} />
                            </span>
                          )}
                        </span>
                        <span className="sphere-label">{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Panel 2: Custom Diffuse Texture Map */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Custom Upload Action */}
              <div>
                <button
                  className="btn btn-sec"
                  style={{ width: '100%', height: '28px', fontSize: '11px', gap: '5px' }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={12} />
                  {currentMat.textureUrl ? 'Upload / Replace Texture' : 'Upload Texture Image'}
                </button>
              </div>

              {/* Active Texture Info Card if Uploaded */}
              {currentMat.textureUrl && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 9px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid var(--accent, #111)',
                    background: 'rgba(0,0,0,0.02)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <img
                      src={currentMat.textureUrl}
                      alt="Active Texture"
                      style={{ width: '28px', height: '28px', borderRadius: '4px', objectFit: 'cover' }}
                    />
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 600 }}>{currentMat.presetName || 'Custom Texture'}</div>
                      <div style={{ fontSize: '9.5px', color: 'var(--ink-3)' }}>
                        Angle: {Math.round(currentMat.textureRotation || 0)}° · Scale: {(currentMat.textureScale || 1).toFixed(1)}x
                      </div>
                    </div>
                  </div>

                  <button
                    className="btn btn-sec"
                    style={{ height: '22px', fontSize: '10px', padding: '0 6px', color: 'var(--red, #B23B2E)' }}
                    onClick={() =>
                      updateCurrentMaterial((prev) => ({
                        ...prev,
                        textureUrl: undefined,
                        presetName: undefined,
                      }))
                    }
                  >
                    Unapply
                  </button>
                </div>
              )}

              {/* Uploaded / Imported Textures Gallery */}
              <div>
                <div
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 600,
                    color: 'var(--ink-3)',
                    marginBottom: '6px',
                    textTransform: 'uppercase',
                    letterSpacing: '.06em',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Uploaded Textures</span>
                  {uploadedTextures.length > 0 && (
                    <span style={{ fontSize: '9.5px', fontWeight: 500, color: 'var(--ink-3)' }}>
                      {uploadedTextures.length} saved
                    </span>
                  )}
                </div>

                {uploadedTextures.length > 0 ? (
                  <div className="envsphere-grid" style={{ maxHeight: '240px' }}>
                    {uploadedTextures.map((tex) => {
                      const isApplied = currentMat.textureUrl === tex.url;
                      return (
                        <div key={tex.id} style={{ position: 'relative', display: 'flex', justifyContent: 'center' }}>
                          <button
                            type="button"
                            className={`envsphere ${isApplied ? 'on' : ''}`}
                            aria-pressed={isApplied}
                            onClick={() => handleToggleDiffuseMap(tex.url, tex.name)}
                            title={isApplied ? `Click to unapply ${tex.name}` : `Apply ${tex.name}`}
                          >
                            <span className="ball-wrap">
                              <span
                                className="ball"
                                style={{
                                  backgroundImage: `url(${tex.url})`,
                                  backgroundSize: 'cover',
                                  backgroundPosition: 'center',
                                }}
                              />
                              {isApplied && (
                                <span className="check">
                                  <CheckCircleIcon size={13} />
                                </span>
                              )}
                            </span>
                            <span className="sphere-label">{tex.name}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleDeleteUploadedTexture(tex.id, tex.url, e)}
                            title={`Delete ${tex.name}`}
                            style={{
                              position: 'absolute',
                              top: '-2px',
                              right: '4px',
                              width: '18px',
                              height: '18px',
                              borderRadius: '50%',
                              background: 'rgba(0, 0, 0, 0.65)',
                              border: 'none',
                              color: '#ffffff',
                              display: 'grid',
                              placeItems: 'center',
                              cursor: 'pointer',
                              zIndex: 10,
                              transition: 'all 0.15s ease',
                              padding: 0,
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = 'var(--red, #e74c3c)';
                              e.currentTarget.style.transform = 'scale(1.15)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = 'rgba(0, 0, 0, 0.65)';
                              e.currentTarget.style.transform = 'scale(1)';
                            }}
                          >
                            <TrashIcon size={9} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '14px 10px',
                      borderRadius: 'var(--r-sm)',
                      border: '1px dashed var(--line)',
                      textAlign: 'center',
                      fontSize: '11px',
                      color: 'var(--ink-3)',
                    }}
                  >
                    No uploaded textures yet.
                    <div style={{ fontSize: '10px', marginTop: '2px', color: 'var(--ink-3)' }}>
                      Import PNG or JPG images above to display in this gallery.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Flyout>

      {/* Flyout 2: Base Color Swatches & Picker (Click to apply, 2nd click unapplies) */}
      <Flyout
        isOpen={flyoutOpen === 'color'}
        anchorEl={colorBtnRef.current}
        onClose={() => setFlyoutOpen(null)}
      >
        <div className="fy-tabs" style={{ padding: '0 12px' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 600, padding: '8px 0' }}>Color</span>
        </div>

        <div className="fy-b" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="row" style={{ alignItems: 'center', marginBottom: '4px' }}>
            <span className="lbl" style={{ fontSize: '11px', fontWeight: 600 }}>
              Custom Hex Color
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="color"
                value={currentMat.baseColor || '#FFFFFF'}
                onChange={(e) =>
                  updateCurrentMaterial((prev) => ({
                    ...prev,
                    baseColor: e.target.value,
                  }))
                }
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  border: '1px solid var(--line)',
                  cursor: 'pointer',
                  padding: 0,
                  background: 'none',
                }}
              />
              <span className="mono val" style={{ fontSize: '10px' }}>
                {currentMat.baseColor || '#FFFFFF'}
              </span>
            </div>
          </div>

          <div className="swgrid">
            {paletteColors.map((hex) => {
              const isColorLoading = isOptionLoading('color', hex);
              return (
                <button
                  key={hex}
                  className={`swc ${currentMat.baseColor === hex ? 'on' : ''} ${isColorLoading ? 'loading' : ''}`}
                  style={{ background: hex, border: '1px solid rgba(0,0,0,0.1)' }}
                  aria-busy={isColorLoading}
                  onClick={() => handleToggleBaseColor(hex)}
                  title={currentMat.baseColor === hex ? 'Click to unapply color' : `Apply color ${hex}`}
                >
                  {isColorLoading && (
                    <svg className="swc-progress-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                      <rect className="bg-swatch-progress-track" x="2" y="2" width="96" height="96" rx="14" ry="14" />
                      <rect
                        className="bg-swatch-progress-fill"
                        x="2"
                        y="2"
                        width="96"
                        height="96"
                        rx="14"
                        ry="14"
                        pathLength={100}
                        style={{ animationDuration: `${OPTION_LOAD_MS}ms` }}
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </Flyout>
    </div>
  );
};
