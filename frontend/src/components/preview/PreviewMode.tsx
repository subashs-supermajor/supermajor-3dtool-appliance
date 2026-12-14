import React, { useRef, useState } from 'react';
import { ModelItem, SceneConfig } from '../../types';
import { ChevronLeftIcon, ChevronDownIcon, EditIcon, BoxIcon } from '../icons';
import { Menu } from '../common/Menu';
import { ENVS, useStore } from '../../state/store';
import { DEFAULT_EXPOSURE } from '../../utils/sceneDefaults';
import { applyModelExplode } from '../../utils/explodeModel';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { createTransformedTexture } from '../../utils/textureTransform';
import { getScopedHotspots, getHotspotRenderPosition, parseCoordString } from '../../utils/hotspotScope';
import { hotspotLabel } from '../../utils/hotspotLabel';
import { applyPbrMaterialsToViewer, applyVariantColor, normalizeModelMaterials, resetModelMaterialsToInitial, initialMaterialKey } from '../../utils/materialApply';
import { SHARED_ORBIT_CONFIG, applySharedOrbitControls, beginSmoothGlide, shortestOrbit } from '../../constants/orbitConfig';
import { getEffectiveVariantSettings } from '../../utils/variantIsolation';
import { resetModelTransforms } from '../../utils/animationEngine';
import { copyToClipboard } from '../../utils/clipboard';
import { FloorStage } from '../common/FloorStage';

interface PreviewModeProps {
  model: ModelItem;
  config: SceneConfig;
  onExit: () => void;
  onEdit: () => void;
  onOpenRename: () => void;
}

export const PreviewMode: React.FC<PreviewModeProps> = ({
  model,
  config,
  onExit,
  onEdit,
  onOpenRename,
}) => {
  const { showToast } = useStore();
  const [activeVariant, setActiveVariant] = useState(config.activeVariant || config.variants[0]?.id);
  const [activeHotspotId, setActiveHotspotId] = useState<string | null>(null);
  const [nameMenuOpen, setNameMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const nameBtnRef = useRef<HTMLButtonElement>(null);
  const shareBtnRef = useRef<HTMLButtonElement>(null);
  const pmvRef = useRef<any>(null);

  const effectiveSettings = getEffectiveVariantSettings(config, activeVariant);
  const envPreset = ENVS.find((e) => e.id === effectiveSettings.scene.envId) || ENVS[0];
  const ibl = effectiveSettings.lights.find((l) => l.type === 'ibl');
  const sh = effectiveSettings.lights.find((l) => l.type === 'shadow');

  const publishedProjectId = model.pid || model.id;
  const publishedUrl = `${window.location.origin}/e/${publishedProjectId}`;

  const nameMenuItems = [
    { text: 'Rename', run: onOpenRename },
    {
      text: 'Full screen',
      run: () => {
        const el = document.getElementById('pvstage') as any;
        (el?.requestFullscreen || el?.webkitRequestFullscreen)?.call(el);
      },
    },
    { sep: true },
    {
      text: 'Copy public link',
      run: async () => {
        await copyToClipboard(publishedUrl);
        showToast('Link copied');
      },
    },
  ];

  const shareMenuItems = [
    {
      text: 'Copy public link',
      run: async () => {
        await copyToClipboard(publishedUrl);
        showToast('Link copied');
      },
    },
    {
      text: 'Copy embed snippet',
      run: async () => {
        const embedUrl = `${publishedUrl}${publishedUrl.includes('?') ? '&' : '?'}embed=true`;
        await copyToClipboard(
          `<iframe src="${embedUrl}" width="100%" height="600" frameborder="0" allow="camera; gyroscope; accelerometer; xr-spatial-tracking; fullscreen" allowfullscreen style="border: none; border-radius: 8px;"></iframe>`
        );
        showToast('Embed iframe copied');
      },
    },
  ];

  const handleLaunchAR = () => {
    const pmv = pmvRef.current;
    if (pmv?.canActivateAR) {
      applyPbrMaterialsToViewer(pmv, effectiveSettings.materials || [], initialMaterialsRef.current);
      const isColorOnly =
        activeVariantObj &&
        !activeVariantObj.src &&
        activeVariantObj.id !== 'c1' &&
        activeVariantObj.id !== 'default' &&
        activeVariantObj.id !== config.variants[0]?.id;
      if (isColorOnly && activeVariantObj?.hex) {
        applyVariantColor(pmv, activeVariantObj.hex);
      }
      normalizeModelMaterials(pmv, { ...config, scene: effectiveSettings.scene });
      pmv.activateAR();
    } else {
      showToast('AR needs a phone or tablet with WebXR support');
    }
  };

  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    const handleError = (e: any) => {
      console.warn('Preview mode: Model load event:', e);
    };
    pmv.addEventListener('error', handleError);
    return () => {
      pmv.removeEventListener('error', handleError);
    };
  }, []);

  const getMinOrbit = (limits?: string) => {
    if (limits === 'front') return '-45deg 45deg 5%';
    return 'auto auto 5%';
  };

  const getMaxOrbit = (limits?: string) => {
    if (limits === 'horizon') return 'auto 90deg Infinity';
    if (limits === 'front') return '45deg 135deg Infinity';
    return 'auto auto Infinity';
  };

  const activeVariantObj = config.variants.find((v) => v.id === activeVariant);
  const activeModelSrc = activeVariantObj?.src || model.src;

  // The variant the shopper currently has selected — drives which hotspots show.
  const activeVariantId = activeVariant || config.activeVariant || config.variants[0]?.id;

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (activeModelSrc && !activeModelSrc.startsWith('blob:')) return activeModelSrc;
    if (isLiveBlobUrl(activeModelSrc)) return activeModelSrc;
    return '';
  });

  React.useEffect(() => {
    let isCancelled = false;
    const resolve = async () => {
      if (!model) return;

      // Resolve the model source with the SAME priority as the editor: a variant
      // that has its own uploaded 3D file always wins — because that is the
      // geometry the hotspots were placed against. Loading a different mesh is
      // what pushed the hotspots out of position on the preview / published
      // pages.
      const variantSrc = activeVariantObj?.src;
      // The default variant's id ("c1") is a literal shared by every model, so it
      // must never be used as a storage key — that leaks another model's file.
      // Its binary lives under the (unique) model id.
      const isDefaultVariantRow =
        !activeVariantObj ||
        activeVariantObj.id === 'c1' ||
        activeVariantObj.id === 'default' ||
        activeVariantObj.id === config.variants[0]?.id;
      const variantFileId = isDefaultVariantRow ? model.id : activeVariantObj?.id;

      if (variantSrc && !variantSrc.startsWith('blob:')) {
        if (!isCancelled) setResolvedSrc(variantSrc);
        return;
      }
      if (variantSrc && isLiveBlobUrl(variantSrc)) {
        if (!isCancelled) setResolvedSrc(variantSrc);
        return;
      }
      if (variantFileId) {
        const varBlob = await getOrRestoreLiveBlobUrl(variantFileId);
        if (varBlob && !isCancelled) {
          setResolvedSrc(varBlob);
          return;
        }
      }

      // Fall back to the base model only when the variant has no file of its own.
      if (model.src && !model.src.startsWith('blob:')) {
        if (!isCancelled) setResolvedSrc(model.src);
        return;
      }
      if (model.src && isLiveBlobUrl(model.src)) {
        if (!isCancelled) setResolvedSrc(model.src);
        return;
      }
      if (model.id) {
        const defaultBlob = await getOrRestoreLiveBlobUrl(model.id);
        if (defaultBlob && !isCancelled) {
          setResolvedSrc(defaultBlob);
          return;
        }
      }

      if (!isCancelled) {
        if (model.src && !model.src.startsWith('blob:')) {
          setResolvedSrc(model.src);
        } else {
          setResolvedSrc('/models/RobotExpressive.glb');
        }
      }
    };

    resolve();
    return () => {
      isCancelled = true;
    };
  }, [activeVariant, activeVariantObj?.id, activeVariantObj?.src, model?.id, model?.src, config.variants]);

  // Sync variant changes to 3D model-viewer
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    if (activeVariantObj && !activeVariantObj.src && pmv.variantName !== undefined) {
      try {
        pmv.variantName = activeVariantObj.label;
      } catch {
        // ignore if model does not contain GLTF variant extensions
      }
    }
  }, [activeVariant, activeVariantObj]);

  // Apply explode parts displacement whenever effectiveSettings.scene.explode changes
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    const handleExplode = () => {
      applyModelExplode(pmv, effectiveSettings.scene.explode ?? 0);
    };

    pmv.addEventListener('load', handleExplode);
    applyModelExplode(pmv, effectiveSettings.scene.explode ?? 0);

    return () => {
      pmv.removeEventListener('load', handleExplode);
    };
  }, [effectiveSettings.scene.explode, resolvedSrc]);

  // Restore variant-specific camera when switching variants in preview
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    if (effectiveSettings.camera) {
      if (effectiveSettings.camera.orbit) pmv.cameraOrbit = effectiveSettings.camera.orbit;
      if (effectiveSettings.camera.target) pmv.cameraTarget = effectiveSettings.camera.target;
      if (effectiveSettings.camera.fov) pmv.fieldOfView = `${effectiveSettings.camera.fov}deg`;
    }
    resetModelTransforms(pmv);
  }, [activeVariant]);

  const initialMaterialsRef = useRef<Map<string, any>>(new Map());

  // Apply custom PBR material overrides so the preview matches the editor —
  // base colour, metalness, roughness, alpha mode / opacity and textures.
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    const handleApply = () => {
      if (initialMaterialsRef.current.size === 0 && pmv.model?.materials) {
        pmv.model.materials.forEach((mat: any, idx: number) => {
          if (!mat || mat.isLoaded === false) return;
          try {
            // Keyed by position: several materials in one file can share a name.
            if (mat.pbrMetallicRoughness) {
              initialMaterialsRef.current.set(initialMaterialKey(idx), {
                baseColorFactor: mat.pbrMetallicRoughness.baseColorFactor ? [...mat.pbrMetallicRoughness.baseColorFactor] : null,
                metallicFactor: mat.pbrMetallicRoughness.metallicFactor ?? 0,
                roughnessFactor: mat.pbrMetallicRoughness.roughnessFactor ?? 0.5,
                alphaMode: mat.getAlphaMode?.() || mat.alphaMode || 'OPAQUE',
                texture: mat.pbrMetallicRoughness.baseColorTexture?.texture || null,
              });
            }
          } catch {}
        });
      }

      applySharedOrbitControls(pmv);
      applyPbrMaterialsToViewer(pmv, effectiveSettings.materials || [], initialMaterialsRef.current);
      const isColorOnly =
        activeVariantObj &&
        !activeVariantObj.src &&
        activeVariantObj.id !== 'c1' &&
        activeVariantObj.id !== 'default' &&
        activeVariantObj.id !== config.variants[0]?.id;
      if (isColorOnly && activeVariantObj?.hex) {
        applyVariantColor(pmv, activeVariantObj.hex);
      }
      normalizeModelMaterials(pmv, { ...config, scene: effectiveSettings.scene });
    };

    const handleArStatus = (e: any) => {
      const status = e.detail?.status;
      if (status === 'session-started' || status === 'object-placed') {
        handleApply();
      }
    };

    pmv.addEventListener('load', handleApply);
    pmv.addEventListener('ar-status', handleArStatus);
    // If materials already loaded in the DOM, apply immediately
    if (pmv.model?.materials && pmv.model.materials.length > 0) {
      handleApply();
    }

    return () => {
      pmv.removeEventListener('load', handleApply);
      pmv.removeEventListener('ar-status', handleArStatus);
    };
  }, [effectiveSettings.materials, resolvedSrc, activeVariant, activeVariantObj]);

  // When active variant switches in Preview mode, reset transforms and restore camera
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    resetModelTransforms(pmv);
    if (effectiveSettings.camera?.orbit) {
      pmv.cameraOrbit = effectiveSettings.camera.orbit;
      if (effectiveSettings.camera.target) pmv.cameraTarget = effectiveSettings.camera.target;
      if (effectiveSettings.camera.fov) pmv.fieldOfView = `${effectiveSettings.camera.fov}deg`;
      if (typeof pmv.jumpCameraToGoal === 'function') pmv.jumpCameraToGoal();
    }
  }, [activeVariant]);

  // Smoothly glide the camera to face the selected hotspot, and ease back to the
  // default framing on deselect. model-viewer interpolates the pose itself, so we
  // deliberately never call jumpCameraToGoal() here.
  const focusedHotspotIdRef = useRef<string | null>(null);
  React.useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    if (activeHotspotId) {
      if (focusedHotspotIdRef.current === activeHotspotId) return;
      const targetHotspot = getScopedHotspots(config, model.id, { includeHidden: false, activeVariantId })
        .find((h) => h.id === activeHotspotId);
      if (!targetHotspot || !targetHotspot.position) return;

      focusedHotspotIdRef.current = activeHotspotId;
      beginSmoothGlide(pmv);
      if (targetHotspot.cameraOrbit) {
        pmv.cameraTarget = targetHotspot.cameraTarget || 'auto auto auto';
        pmv.cameraOrbit = shortestOrbit(pmv, targetHotspot.cameraOrbit);
        return;
      }
      pmv.cameraTarget = 'auto auto auto';

      const [hx, hy, hz] = parseCoordString(targetHotspot.position);
      const [nx, ny, nz] = parseCoordString(targetHotspot.normal);
      const hasNormal = nx !== 0 || ny !== 0 || nz !== 0;
      const dx = hasNormal ? nx : hx;
      const dy = hasNormal ? ny : hy;
      const dz = hasNormal ? nz : hz;

      if (dx === 0 && dy === 0 && dz === 0) {
        pmv.cameraOrbit = shortestOrbit(pmv, '28deg 74deg 115%');
      } else {
        const theta = Math.atan2(dx, dz) * (180 / Math.PI);
        const horiz = Math.hypot(dx, dz) || 1e-6;
        let phi = 90 - Math.atan2(dy, horiz) * (180 / Math.PI);
        phi = Math.min(Math.max(phi, 15), 90);
        pmv.cameraOrbit = shortestOrbit(pmv, `${theta.toFixed(1)}deg ${phi.toFixed(1)}deg 115%`);
      }
    } else if (focusedHotspotIdRef.current) {
      focusedHotspotIdRef.current = null;
      beginSmoothGlide(pmv);
      pmv.cameraTarget = 'auto auto auto';
      pmv.cameraOrbit = shortestOrbit(pmv, '28deg 74deg auto');
    }
  }, [activeHotspotId, resolvedSrc]);

  return (
    <div className="pvmode on">
      <header className="pvtop">
        <button className="btn btn-sec" onClick={onExit}>
          <ChevronLeftIcon size={14} />
          <span>Exit preview</span>
        </button>

        <div className="sp" />

        <button
          ref={nameBtnRef}
          className="namebtn"
          onClick={() => setNameMenuOpen(true)}
        >
          <span>{model.name}</span>
          <ChevronDownIcon size={13} />
        </button>

        <div className="sp" />

        <button
          ref={shareBtnRef}
          className="btn btn-pri"
          onClick={() => setShareMenuOpen(true)}
        >
          Share
        </button>
      </header>

      <div
        id="pvstage"
        className={`pvstage ${effectiveSettings.scene.mode === 'dark' ? 'dark' : ''}`}
        style={{ background: (effectiveSettings.scene.bg && (effectiveSettings.scene.bgType === 'solid' || (effectiveSettings.scene.bg !== '#FFFFFF' && effectiveSettings.scene.bg !== '#EDEDED'))) ? effectiveSettings.scene.bg : '#f4f3ef' }}
      >
        <FloorStage lookId={effectiveSettings.scene.floorId} viewerId="pmv" />
        <model-viewer
          key={resolvedSrc || model?.id || 'pmv'}
          ref={pmvRef}
          id="pmv"
          src={resolvedSrc || undefined}
          variant-name={activeVariantObj?.fileVariant || undefined}
          poster={activeVariantObj?.customImage || activeVariantObj?.thumbnail || activeVariantObj?.image || model.customImage || model.thumbnail || undefined}
          alt={model.name}
          camera-controls
          touch-action={SHARED_ORBIT_CONFIG.touchAction}
          orbit-sensitivity={SHARED_ORBIT_CONFIG.orbitSensitivity.toString()}
          interpolation-decay={SHARED_ORBIT_CONFIG.interpolationDecay.toString()}
          zoom-sensitivity={SHARED_ORBIT_CONFIG.zoomSensitivity.toString()}
          pan-sensitivity={SHARED_ORBIT_CONFIG.panSensitivity.toString()}
          shadow-intensity={
            effectiveSettings.scene.shadow && sh?.on
              ? Math.min(Math.max((envPreset.sh ? envPreset.sh * 0.72 : 0.72) * (effectiveSettings.scene.shadowIntensity ?? 1.0), 0), 2.0).toFixed(2)
              : '0'
          }
          shadow-softness={effectiveSettings.scene.softness ?? 0.8}
          tone-mapping="neutral"
          exposure={ibl?.on ? (effectiveSettings.scene.exposure || DEFAULT_EXPOSURE) * (envPreset.ev || 1) : 0.32}
          environment-image={ibl?.on ? envPreset.img : 'neutral'}
          camera-target="auto auto auto"
          camera-orbit="28deg 74deg auto"
          field-of-view={`${effectiveSettings.scene.fov || 29}deg`}
          min-field-of-view="10deg"
          max-field-of-view="90deg"
          orientation={`0deg 0deg ${effectiveSettings.scene.turntable || 0}deg`}
          min-camera-orbit={getMinOrbit(effectiveSettings.scene.limits)}
          max-camera-orbit={getMaxOrbit(effectiveSettings.scene.limits)}
          auto-rotate={effectiveSettings.scene.autoRotate ? '' : undefined}
          auto-rotate-delay="0"
          rotation-per-second="24deg"
          interaction-prompt="none"
          ar
          ar-modes="webxr scene-viewer quick-look"
          ar-scale="auto"
          bounds="tight"
          ar-placement={config.ar?.placement?.toLowerCase() === 'wall' ? 'wall' : 'floor'}
        >
          {/* Feature hotspots scoped to the active model / variant */}
          {getScopedHotspots(config, model.id, { includeHidden: false, activeVariantId }).map((h, i) => {
            const isSelected = activeHotspotId === h.id;
            return (
              <div
                key={h.id}
                slot={`hotspot-${h.id}`}
                data-position={getHotspotRenderPosition(h, config.ar?.dims)}
                data-normal={h.normal || '0m 1m 0m'}
                style={{ transform: 'translate(-50%, -50%)', zIndex: isSelected ? 1000 : 20 }}
              >
                <button
                  type="button"
                  className={`hs ${isSelected ? 'sel' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveHotspotId(isSelected ? null : h.id);
                  }}
                  title={isSelected ? 'Click to close info' : hotspotLabel(h.label, i)}
                >
                  {i + 1}
                  {!isSelected && (
                    <span className="hs-preview-pill">{hotspotLabel(h.label, i)}</span>
                  )}
                </button>

                {isSelected && (
                  <div
                    className="hs-card"
                    style={{
                      width: h.cardWidth ? `${h.cardWidth}px` : '230px',
                      fontFamily: "'Inter', sans-serif",
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {h.imageUrl && (
                      <div
                        style={{
                          width: '100%',
                          height: h.imageSize === 'sm' ? '75px' : h.imageSize === 'lg' ? '140px' : '100px',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          marginBottom: '8px',
                          background: '#f0f0f0',
                        }}
                      >
                        <img
                          src={h.imageUrl}
                          alt={h.label || 'Hotspot'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                    )}

                    <div className="hs-card-head">
                      <span
                        className="hs-card-title"
                        style={{
                          fontSize: h.titleFontSize ? `${h.titleFontSize}px` : '12px',
                          fontFamily: "'Inter', sans-serif",
                        }}
                      >
                        {hotspotLabel(h.label, i)}
                      </span>
                      <button
                        type="button"
                        className="hs-card-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveHotspotId(null);
                        }}
                        title="Close info"
                      >
                        ×
                      </button>
                    </div>

                    {h.description ? (
                      <div
                        className="hs-card-body"
                        style={{
                          fontSize: h.fontSize ? `${h.fontSize}px` : '11px',
                          fontFamily: "'Inter', sans-serif",
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {h.description}
                      </div>
                    ) : null}

                    {/* Optional Interactive CTA Button */}
                    {h.buttonText && (
                      <a
                        href={h.buttonUrl || '#'}
                        target={h.buttonUrl && h.buttonUrl.startsWith('http') ? '_blank' : '_self'}
                        rel="noreferrer"
                        className="hs-card-btn"
                        style={{
                          display: 'block',
                          textAlign: 'center',
                          marginTop: '8px',
                          padding: h.buttonSize === 'sm' ? '4px 8px' : h.buttonSize === 'lg' ? '8px 14px' : '6px 10px',
                          fontSize: h.buttonSize === 'sm' ? '10.5px' : h.buttonSize === 'lg' ? '12.5px' : '11.5px',
                          background: 'var(--orange, #e55b2a)',
                          color: '#ffffff',
                          borderRadius: '6px',
                          fontWeight: 600,
                          textDecoration: 'none',
                          boxShadow: '0 2px 6px rgba(229, 91, 42, 0.3)',
                          transition: 'opacity 0.15s ease',
                        }}
                        onClick={(e) => {
                          if (!h.buttonUrl || h.buttonUrl === '#') {
                            e.preventDefault();
                            showToast(`Feature: ${h.buttonText}`);
                          }
                        }}
                      >
                        {h.buttonText}
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Floating pill variant bar (Inside model-viewer for WebXR AR DOM Overlay support) */}
          <div
            className="floating-variant-bar"
            style={{
              position: 'absolute',
              bottom: '28px',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              background: '#ffffff',
              padding: '6px 8px 6px 12px',
              borderRadius: '9999px',
              boxShadow: '0 8px 32px rgba(0,0,0,0.14)',
              border: '1px solid rgba(0,0,0,0.06)',
              zIndex: 20,
              gap: '8px',
              maxWidth: 'calc(100vw - 32px)',
              boxSizing: 'border-box',
              whiteSpace: 'nowrap',
              pointerEvents: 'auto',
            }}
          >
            {config.variants && config.variants.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto', flexShrink: 1, scrollbarWidth: 'none' }}>
                {config.variants.map((v) => {
                  const isSelected = activeVariant === v.id;
                  const vImg = v.customImage || v.thumbnail || v.image;
                  return (
                    <button
                      key={v.id}
                      style={{
                        width: vImg ? '26px' : '22px',
                        height: vImg ? '26px' : '22px',
                        borderRadius: '50%',
                        background: vImg ? `#ffffff url("${vImg}") center/cover no-repeat` : (v.hex || '#1c1b18'),
                        border: vImg ? '1px solid rgba(0,0,0,0.12)' : 'none',
                        cursor: 'pointer',
                        boxShadow: isSelected
                          ? '0 0 0 2px #fff, 0 0 0 4px #1c1b18'
                          : '0 1px 3px rgba(0,0,0,0.12)',
                        margin: isSelected ? '0 2px' : '0',
                        transition: 'all 0.15s ease',
                        padding: 0,
                        flexShrink: 0,
                        overflow: 'hidden',
                      }}
                      title={v.label}
                      onClick={() => {
                        if (v.id === activeVariant) return;
                        setActiveHotspotId(null);
                        focusedHotspotIdRef.current = null;
                        setActiveVariant(v.id);
                      }}
                    />
                  );
                })}
                <span
                  style={{
                    width: '1px',
                    height: '18px',
                    background: 'rgba(0,0,0,0.12)',
                    margin: '0 4px',
                    flexShrink: 0,
                  }}
                />
              </div>
            )}

            <button
              style={{
                background: '#bf5021',
                color: '#ffffff',
                border: 'none',
                borderRadius: '9999px',
                padding: '8px 16px',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                boxShadow: '0 2px 8px rgba(191,80,33,0.35)',
                transition: 'background 0.15s ease, transform 0.15s ease',
              }}
              onClick={handleLaunchAR}
              title="View in your room via Augmented Reality"
            >
              <BoxIcon size={14} style={{ stroke: '#ffffff', flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap' }}>View in AR</span>
            </button>
          </div>
        </model-viewer>

        <div className="pvmark">Powered by Super Major</div>
      </div>

      <Menu
        isOpen={nameMenuOpen}
        anchorEl={nameBtnRef.current}
        items={nameMenuItems}
        onClose={() => setNameMenuOpen(false)}
      />

      <Menu
        isOpen={shareMenuOpen}
        anchorEl={shareBtnRef.current}
        items={shareMenuItems}
        align="right"
        onClose={() => setShareMenuOpen(false)}
      />
    </div>
  );
};
