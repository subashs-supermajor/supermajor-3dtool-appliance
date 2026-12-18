import React, { useEffect, useRef, useState } from 'react';
import { SceneConfig } from '../../../types';
import { BoxIcon, ChevronRightIcon, ChevronDownIcon, UploadIcon, CheckCircleIcon, RotateCcwIcon } from '../../icons';
import { ENVS, RECOMMENDED_SCENE_LOOK } from '../../../state/store';
import { toDisplayExposure, fromDisplayExposure } from '../../../utils/sceneDefaults';
import { Flyout } from '../../common/Flyout';
import { EnvironmentLibraryPicker } from '../../common/EnvironmentLibraryPicker';
import { EditableSliderValue } from '../../common/EditableSliderValue';
import { ColorPickerPanel } from '../../common/ColorPickerPanel';
import { applyCameraSnapshot } from '../../../utils/cameraState';
import { isHexDark, isGradientDark, getColorName } from '../../../utils/color';
import { isOptionLoaded, markOptionLoaded } from '../../../utils/loadedOptions';

// Backgrounds this user has already applied switch instantly (kept per user,
// across reloads); a new one shows the loading ring first.
const loadedBgSwatches = {
  has: (key: string) => isOptionLoaded('bg', key),
  add: (key: string) => markOptionLoaded('bg', key),
};

import { FloorLookPicker } from './FloorLookPicker';
interface SceneInspectorProps {
  /** Turns the model file about the vertical axis; absent when there is no model. */
  onTurnModel?: (degrees: number) => void;
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
}

export const SceneInspector: React.FC<SceneInspectorProps> = ({ config, onUpdateConfig, onTurnModel }) => {
  const [flyoutType, setFlyoutType] = useState<'env' | 'bg' | null>(null);
  const [flyoutTab, setFlyoutTab] = useState<'lib' | 'adj'>('lib');
  const [isBgDropdownOpen, setIsBgDropdownOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<'effects' | 'advanced' | null>(null);
  const [showSaturation, setShowSaturation] = useState<boolean>(() => {
    return config.scene.saturation !== undefined && config.scene.saturation !== 1;
  });
  const [showExplode, setShowExplode] = useState<boolean>(() => {
    return (config.scene.explode ?? 0) > 0;
  });
  const effectsMenuRef = useRef<HTMLDivElement>(null);
  const advancedMenuRef = useRef<HTMLDivElement>(null);
  const effectsBtnRef = useRef<HTMLButtonElement>(null);
  const advancedBtnRef = useRef<HTMLButtonElement>(null);
  const envBtnRef = useRef<HTMLButtonElement>(null);
  const bgBtnRef = useRef<HTMLButtonElement>(null);
  const bgDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const s = config.scene;
  const currentEnv = ENVS.find((e) => e.id === s.envId) || ENVS[0];

  // The default environment for every model (RECOMMENDED_SCENE_LOOK in store.tsx).
  const isDefaultEnv = s.envId === RECOMMENDED_SCENE_LOOK.envId;

  const BG_OPTIONS = ['Solid', 'Environment', 'Linear', 'Radial', 'Transparent',] as const;
  type BgOption = typeof BG_OPTIONS[number];

  const currentBgMode: BgOption = (() => {
    if (s.bgType === 'transparent' || s.bg === 'transparent') return 'Transparent';
    if (s.bgType === 'environment' || s.bg === 'environment') return 'Environment';
    if (s.bgType === 'radial' || s.bg?.startsWith('radial-gradient')) return 'Radial';
    if (s.bgType === 'linear' || s.bg?.startsWith('linear-gradient')) return 'Linear';
    return 'Solid';
  })();

  useEffect(() => {
    if (!isBgDropdownOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (bgDropdownRef.current && !bgDropdownRef.current.contains(e.target as Node)) {
        setIsBgDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isBgDropdownOpen]);

  useEffect(() => {
    if (!activeMenu) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        activeMenu === 'effects' &&
        effectsMenuRef.current &&
        !effectsMenuRef.current.contains(target) &&
        effectsBtnRef.current &&
        !effectsBtnRef.current.contains(target)
      ) {
        setActiveMenu(null);
      } else if (
        activeMenu === 'advanced' &&
        advancedMenuRef.current &&
        !advancedMenuRef.current.contains(target) &&
        advancedBtnRef.current &&
        !advancedBtnRef.current.contains(target)
      ) {
        setActiveMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveMenu(null);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeMenu]);

  // Restore the camera to the exact pose captured when this model loaded
  // (position, target, zoom distance, rotation and FOV). The Stage stashes that
  // snapshot on the <model-viewer> element as `__originalCameraState`.
  const handleResetCamera = () => {
    const mv: any = document.querySelector('model-viewer#mv');
    if (!mv) return;
    const c = mv.getBoundingBoxCenter?.();
    const targetStr = c && Number.isFinite(c.y) && c.y !== 0 ? `${c.x}m ${c.y}m ${c.z}m` : 'auto auto auto';
    mv.setAttribute('camera-target', targetStr);
    mv.cameraTarget = targetStr;
    mv.setAttribute('camera-orbit', '28deg 74deg 120%');
    mv.cameraOrbit = '28deg 74deg 120%';
    mv.setAttribute('min-field-of-view', '10deg');
    mv.setAttribute('max-field-of-view', '90deg');
    mv.setAttribute('field-of-view', '29deg');
    mv.fieldOfView = '29deg';
    mv.setAttribute('orientation', '0deg 0deg 0deg');
    mv.orientation = '0deg 0deg 0deg';
    if (typeof mv.jumpCameraToGoal === 'function') {
      mv.jumpCameraToGoal();
    }
    onUpdateConfig((cfg) => ({ ...cfg, activeViewId: undefined, scene: { ...cfg.scene, fov: 29, turntable: 0 } }));
  };

  const backdropColors = [
    '#FFFFFF',
    '#FFFAEE',
    '#F1F0EE',
    '#EDEDED',
    '#D6D6D6',
    '#B4B4B4',
    '#7A7A7A',
    '#3A3A3A',
    '#242424',
    '#1A1A1A',
    '#0D0D0D',
  ];

  const backdropGradients = [
    'linear-gradient(135deg,#e9e9e9,#ffffff)',
    'linear-gradient(135deg,#f4ecd8,#fffaf0)',
    'linear-gradient(135deg,#cfe0fb,#eef4ff)',
    'linear-gradient(135deg,#dcd0f7,#f2ecff)',
    'linear-gradient(135deg,#fbd3e6,#fff0f6)',
    'linear-gradient(135deg,#bdeed4,#eafcf2)',
    'linear-gradient(135deg,#ffd8a8,#fff1de)',
    'linear-gradient(135deg,#9cc3f2,#dcebff)',
    'linear-gradient(135deg,#b79cf2,#e9dcff)',
    'linear-gradient(135deg,#ffb199,#ffe3d8)',
  ];

  const GRADIENT_NAMES: Record<string, string> = {
    'linear-gradient(135deg,#e9e9e9,#ffffff)': 'Clean White',
    'linear-gradient(135deg,#f4ecd8,#fffaf0)': 'Warm Cream',
    'linear-gradient(135deg,#cfe0fb,#eef4ff)': 'Sky Blue',
    'linear-gradient(135deg,#dcd0f7,#f2ecff)': 'Lavender',
    'linear-gradient(135deg,#fbd3e6,#fff0f6)': 'Blush Pink',
    'linear-gradient(135deg,#bdeed4,#eafcf2)': 'Mint Green',
    'linear-gradient(135deg,#ffd8a8,#fff1de)': 'Peach',
    'linear-gradient(135deg,#9cc3f2,#dcebff)': 'Ocean Blue',
    'linear-gradient(135deg,#b79cf2,#e9dcff)': 'Deep Violet',
    'linear-gradient(135deg,#ffb199,#ffe3d8)': 'Coral Sunset',
  };

  const getGradientName = (grad: string, mode: 'Linear' | 'Radial'): string => {
    const linearKey = grad.replace('radial-gradient(circle at center,', 'linear-gradient(135deg,');
    const baseName = GRADIENT_NAMES[linearKey];
    if (baseName) return baseName;
    return mode === 'Radial' ? 'Radial Gradient' : 'Linear Gradient';
  };

  const backdropRadialGradients = [
    'radial-gradient(circle at center, #ffffff 0%, #d8d8d8 100%)',
    'radial-gradient(circle at center, #fffaf0 0%, #dfd5be 100%)',
    'radial-gradient(circle at center, #eef4ff 0%, #b8d2fc 100%)',
    'radial-gradient(circle at center, #f5f0ff 0%, #c4b5fd 100%)',
    'radial-gradient(circle at center, #fff0f6 0%, #fbcfe8 100%)',
    'radial-gradient(circle at center, #eafcf2 0%, #a7f3d0 100%)',
    'radial-gradient(circle at center, #fff1de 0%, #fed7aa 100%)',
    'radial-gradient(circle at center, #383838 0%, #0d0d0d 100%)',
    'radial-gradient(circle at center, #1e293b 0%, #090d16 100%)',
    'radial-gradient(circle at center, #1e1b4b 0%, #030712 100%)',
  ];

  const [loadingBgKey, setLoadingBgKey] = useState<string | null>(null);
  const bgSelectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (bgSelectTimerRef.current !== null) {
        window.clearTimeout(bgSelectTimerRef.current);
      }
    };
  }, []);

  const applyBgWithFirstClickDelay = (bgValue: string, applyFn: () => void) => {
    if (bgValue === loadingBgKey) return;
    if (bgSelectTimerRef.current !== null) {
      window.clearTimeout(bgSelectTimerRef.current);
      bgSelectTimerRef.current = null;
    }
    if (loadedBgSwatches.has(bgValue)) {
      setLoadingBgKey(null);
      applyFn();
      return;
    }
    setLoadingBgKey(bgValue);
    bgSelectTimerRef.current = window.setTimeout(() => {
      bgSelectTimerRef.current = null;
      loadedBgSwatches.add(bgValue);
      setLoadingBgKey(null);
      applyFn();
    }, 2000);
  };

  // A swatch the user picked (bgType 'solid') is highlighted as itself, even
  // #EDEDED, which is also the old default background.
  const isDefaultBg = s.bgType !== 'solid' && (!s.bg || s.bg === '#f4f3ef' || s.bg === '#FFFFFF' || s.bg === '#EDEDED');

  const bgPreviewStyle = (() => {
    if (currentBgMode === 'Transparent') {
      return 'repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 50% / 8px 8px';
    }
    if (currentBgMode === 'Environment') {
      return currentEnv.b;
    }
    if (isDefaultBg) {
      return '#FFFFFF';
    }
    return s.bg || '#FFFFFF';
  })();

  const bgLabel = (() => {
    if (currentBgMode === 'Transparent') return 'Transparent';
    if (currentBgMode === 'Environment') return currentEnv.n || 'Environment';
    if (currentBgMode === 'Linear' || currentBgMode === 'Radial') {
      return s.bg ? getGradientName(s.bg, currentBgMode) : (currentBgMode === 'Radial' ? 'Radial' : 'Gradient');
    }
    if (isDefaultBg) return 'White';
    return getColorName(s.bg);
  })();

  const handleSelectBgMode = (mode: BgOption) => {
    setIsBgDropdownOpen(false);
    if (mode === 'Transparent') {
      onUpdateConfig((c) => ({
        ...c,
        scene: { ...c.scene, floorId: undefined, bg: 'transparent', bgType: 'transparent', mode: 'light' },
      }));
    } else if (mode === 'Environment') {
      onUpdateConfig((c) => ({
        ...c,
        scene: { ...c.scene, floorId: undefined, bg: 'environment', bgType: 'environment', mode: 'light' },
      }));
    } else if (mode === 'Solid') {
      const solidColor = (/^#[0-9a-fA-F]{3,6}$/.test(s.bg || '') && s.bg !== '#EDEDED') ? s.bg : '#FFFFFF';
      onUpdateConfig((c) => ({
        ...c,
        scene: { ...c.scene, floorId: undefined, bg: solidColor, bgType: 'solid', mode: isHexDark(solidColor) ? 'dark' : 'light' },
      }));
    } else if (mode === 'Linear') {
      const linearBg = s.bg?.startsWith('linear-gradient')
        ? s.bg
        : (s.bg?.startsWith('radial-gradient')
          ? s.bg.replace('radial-gradient(circle at center,', 'linear-gradient(135deg,')
          : backdropGradients[0]);
      onUpdateConfig((c) => ({
        ...c,
        scene: { ...c.scene, floorId: undefined, bg: linearBg, bgType: 'linear', mode: isGradientDark(linearBg) ? 'dark' : 'light' },
      }));
    } else if (mode === 'Radial') {
      const radialBg = s.bg?.startsWith('radial-gradient')
        ? s.bg
        : (s.bg?.startsWith('linear-gradient')
          ? s.bg.replace('linear-gradient(135deg,', 'radial-gradient(circle at center,')
          : backdropGradients[0].replace('linear-gradient(135deg,', 'radial-gradient(circle at center,'));
      onUpdateConfig((c) => ({
        ...c,
        scene: { ...c.scene, floorId: undefined, bg: radialBg, bgType: 'radial', mode: isGradientDark(radialBg) ? 'dark' : 'light' },
      }));
    }
  };

  const dims = config.ar.dims;

  return (
    <div>
      <div className="rp-h" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div className="ic">
            <BoxIcon size={14} />
          </div>
          <div>
            <h3>Scene</h3>
            <div className="t">Model settings</div>
          </div>
        </div>

      </div>

      <div className="rp-b">
        {/* 1st Group: Environment & Background */}
        <div>
          <button
            ref={envBtnRef}
            className="prow"
            style={{ borderBottom: 'none', padding: '10px 0' }}
            onClick={() => setFlyoutType('env')}
          >
            <span className="nm">Environment</span>
            <span className="val" style={{ color: 'var(--ink-3)' }}>
              {currentEnv.n}
              {isDefaultEnv ? ' · Default' : ''}
            </span>
            <span className="pv" style={{ background: currentEnv.b }} />
            <span className="cv">
              <ChevronRightIcon size={13} />
            </span>
          </button>

          <button
            ref={bgBtnRef}
            className="prow"
            style={{ borderBottom: 'none', padding: '10px 0' }}
            onClick={() => setFlyoutType('bg')}
          >
            <span className="nm">Background</span>
            <span
              className="val"
              style={{
                color: 'var(--ink-3)',
                maxWidth: '120px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                textAlign: 'right',
              }}
            >
              {bgLabel}
            </span>
            <span className="pv" style={{ background: bgPreviewStyle }} />
            <span className="cv">
              <ChevronRightIcon size={13} />
            </span>
          </button>

          <FloorLookPicker
          value={s.floorId}
          onChange={(floorId) => onUpdateConfig((c) => ({ ...c, scene: { ...c.scene, floorId } }))}
        />
        </div>

        {/* 2nd Group: Ground plane, Contact shadow, Wireframe, X-Ray */}
        <div>
          {/* {onTurnModel && (
            <div className="prow" style={{ borderBottom: 'none', padding: '10px 0' }}>
              <span className="nm">Model front</span>
              {[90, 180].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  className="btn btn-sec"
                  title={`Turn the model ${deg}°. Saved in the model itself.`}
                  style={{ marginLeft: '6px', padding: '3px 8px', fontSize: '11.5px' }}
                  onClick={() => onTurnModel(deg)}
                >
                  Turn {deg}°
                </button>
              ))}
            </div>
          )} */}

          <div className="prow" style={{ borderBottom: 'none', padding: '10px 0' }}>
            <span className="nm">Ground plane</span>
            <button
              aria-label="Ground plane"
              className={`tg ${s.ground ? 'on' : ''}`}
              role="switch"
              aria-checked={!!s.ground}
              onClick={() =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, ground: !c.scene.ground },
                }))
              }
            />
          </div>

          <div className="prow" style={{ borderBottom: 'none', padding: '10px 0' }}>
            <span className="nm">Contact shadow</span>
            <button
              aria-label="Contact shadow"
              className={`tg ${s.shadow ? 'on' : ''}`}
              role="switch"
              aria-checked={!!s.shadow}
              onClick={() =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, shadow: !c.scene.shadow },
                }))
              }
            />
          </div>

          <div className="prow" style={{ borderBottom: 'none', padding: '10px 0' }}>
            <span className="nm">Wireframe</span>
            <button
              aria-label="Wireframe"
              className={`tg ${s.wireframe ? 'on' : ''}`}
              role="switch"
              aria-checked={!!s.wireframe}
              onClick={() =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, wireframe: !c.scene.wireframe },
                }))
              }
            />
          </div>

          <div className="prow" style={{ borderBottom: '1px solid var(--line, #e2e0db)', padding: '10px 0' }}>
            <span className="nm">X-Ray</span>
            <button
              aria-label="X-Ray"
              className={`tg ${s.xray ? 'on' : ''}`}
              role="switch"
              aria-checked={!!s.xray}
              onClick={() =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, xray: !c.scene.xray },
                }))
              }
            />
          </div>
        </div>

        {/* 3rd Group: Saturation, Explode parts, Effects, Advanced */}
        <div style={{ paddingBottom: showSaturation ? '8px' : 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 0',
              cursor: 'pointer',
              userSelect: 'none',
            }}
            onClick={() => setShowSaturation(!showSaturation)}
          >
            <span className="lbl" style={{ fontSize: '11px' }}>Saturation</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {showSaturation && (
                <>
                  <button
                    type="button"
                    title="Reset saturation"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: (s.saturation ?? 1) !== 1 ? 'var(--accent, #C05621)' : 'var(--ink-3, #999)',
                      borderRadius: '3px',
                      transition: 'color var(--fast), background var(--fast)',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: { ...c.scene, saturation: 1 },
                      }));
                    }}
                  >
                    <RotateCcwIcon size={11} />
                  </button>
                  <EditableSliderValue
                    ariaLabel="Saturation value"
                    value={Math.round((s.saturation ?? 1) * 100)}
                    min={0}
                    max={200}
                    step={5}
                    suffix="%"
                    style={{ fontSize: '10px' }}
                    onChange={(v) =>
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: { ...c.scene, saturation: v / 100 },
                      }))
                    }
                  />
                </>
              )}
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 500,
                  color: 'var(--ink-2, #555)',
                  lineHeight: 1,
                  display: 'inline-block',
                  transition: 'transform 0.2s ease',
                  transform: showSaturation ? 'rotate(45deg)' : 'none',
                  padding: '2px 0',
                }}
              >
                +
              </span>
            </div>
          </div>
          {showSaturation && (
            <input
              type="range"
              min="0"
              max="2"
              step="0.05"
              value={s.saturation ?? 1}
              style={{ marginTop: '4px', marginBottom: '4px' }}
              onChange={(e) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, saturation: Number(e.target.value) },
                }))
              }
            />
          )}
        </div>

        {/* Explode View */}
        <div style={{ paddingBottom: showExplode ? '8px' : 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 0',
              cursor: 'pointer',
              userSelect: 'none',
            }}
            onClick={() => setShowExplode(!showExplode)}
          >
            <span className="lbl" style={{ fontSize: '11px' }}>Explode</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {showExplode && (
                <>
                  <button
                    type="button"
                    title="Reset explode"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: (s.explode ?? 0) > 0 ? 'var(--accent, #C05621)' : 'var(--ink-3, #999)',
                      borderRadius: '3px',
                      transition: 'color var(--fast), background var(--fast)',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: { ...c.scene, explode: 0 },
                      }));
                    }}
                  >
                    <RotateCcwIcon size={11} />
                  </button>
                  <EditableSliderValue
                    ariaLabel="Explode value"
                    value={s.explode ?? 0}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    style={{ fontSize: '10px' }}
                    onChange={(v) =>
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: { ...c.scene, explode: v },
                      }))
                    }
                  />
                </>
              )}
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 500,
                  color: 'var(--ink-2, #555)',
                  lineHeight: 1,
                  display: 'inline-block',
                  transition: 'transform 0.2s ease',
                  transform: showExplode ? 'rotate(45deg)' : 'none',
                  padding: '2px 0',
                }}
              >
                +
              </span>
            </div>
          </div>
          {showExplode && (
            <input
              type="range"
              min="0"
              max="100"
              value={s.explode ?? 0}
              style={{ marginTop: '4px', marginBottom: '4px' }}
              onChange={(e) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, explode: Number(e.target.value) },
                }))
              }
            />
          )}
        </div>

        {/* Effects Section matching Image 1 */}
        {/* <div style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setActiveMenu(activeMenu === 'effects' ? null : 'effects')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 0',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--ink, #16150F)' }}>Effects</span>
            <span
              ref={effectsBtnRef}
              style={{
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--ink-2, #555)',
                lineHeight: 1,
                display: 'inline-block',
                padding: '2px 0',
              }}
            >
              +
            </span>
          </button>

          {activeMenu === 'effects' && (
            <div
              ref={effectsMenuRef}
              style={{
                position: 'absolute',
                top: '-110px',
                right: '4px',
                width: '180px',
                background: '#ffffff',
                borderRadius: '8px',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.08)',
                border: '1px solid rgba(0, 0, 0, 0.06)',
                padding: '6px 0',
                zIndex: 100,
              }}
            >
              {[
                'Reflections',
                'Ambient Occlusion',
                'Soft Shadows',
                'Fading',
                'Smooth edges',
                'Adjustments',
                'Color Balance',
                'Vignette',
                'Grain',
                'Bloom',
              ].map((item) => (
                <button
                  key={item}
                  type="button"
                  style={{
                    width: '100%',
                    padding: '8px 8px',
                    fontSize: '9.5px',
                    fontWeight: 400,
                    color: '#16150F',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'block',
                    transition: 'background 0.12s ease',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f5f5f7')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  onClick={() => {
                    setActiveMenu(null);
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          )}
        </div> */}

        {/* Advanced Section matching Image 2 */}
        {/* <div style={{ position: 'relative', borderBottom: '1px solid var(--line, #e2e0db)' }}>
          <button
            type="button"
            onClick={() => setActiveMenu(activeMenu === 'advanced' ? null : 'advanced')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 0',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--ink, #16150F)' }}>Advanced</span>
            <span
              ref={advancedBtnRef}
              style={{
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--ink-2, #555)',
                lineHeight: 1,
                display: 'inline-block',
                padding: '2px 0',
              }}
            >
              +
            </span>
          </button>

          {activeMenu === 'advanced' && (
            <div
              ref={advancedMenuRef}
              style={{
                position: 'absolute',
                top: '0px',
                right: '4px',
                width: '180px',
                background: '#ffffff',
                borderRadius: '8px',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.08)',
                border: '1px solid rgba(0, 0, 0, 0.06)',
                padding: '6px 0',
                zIndex: 100,
              }}
            >
              {[
                { label: 'Loading screen', locked: false, beta: false },
                { label: 'Mouse controls', locked: false, beta: false },
                { label: 'Interaction prompt', locked: false, beta: false },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={item.locked}
                  style={{
                    width: '100%',
                    padding: '6px 16px',
                    fontSize: '13px',
                    fontWeight: 400,
                    color: item.locked ? '#8e8e93' : '#16150F',
                    background: 'transparent',
                    border: 'none',
                    cursor: item.locked ? 'default' : 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'background 0.12s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!item.locked) e.currentTarget.style.backgroundColor = '#f5f5f7';
                  }}
                  onMouseLeave={(e) => {
                    if (!item.locked) e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                  onClick={() => {
                    if (!item.locked) {
                      setActiveMenu(null);
                    }
                  }}
                >
                  <span>{item.label}</span>
                  {item.beta && (
                    <span
                      style={{
                        border: '1px solid #d1d1d6',
                        borderRadius: '4px',
                        fontSize: '10px',
                        padding: '1px 5px',
                        color: '#8e8e93',
                        lineHeight: 1.2,
                        fontWeight: 400,
                      }}
                    >
                      Beta
                    </span>
                  )}
                  {item.locked && (
                    <>
                      <span style={{ color: '#8e8e93', fontSize: '12px', lineHeight: 1 }}>·</span>
                      <svg
                        width={12}
                        height={12}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ color: '#8e8e93', flexShrink: 0 }}
                      >
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </>
                  )}
                </button>
              ))}
            </div>
          )}
        </div> */}


      </div>

      {/* Flyout for Environment */}
      <Flyout
        isOpen={flyoutType === 'env'}
        anchorEl={envBtnRef.current}
        className="flyout-env"
        onClose={() => setFlyoutType(null)}
      >
        <div className="fy-tabs">
          <button
            className={flyoutTab === 'lib' ? 'on' : ''}
            onClick={() => setFlyoutTab('lib')}
          >
            Library
          </button>
          <button
            className={flyoutTab === 'adj' ? 'on' : ''}
            onClick={() => setFlyoutTab('adj')}
          >
            Adjust
          </button>
        </div>

        <div className="fy-b">
          {flyoutTab === 'lib' ? (
            <EnvironmentLibraryPicker
              activeId={s.envId}
              onSelect={(id) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, envId: id },
                }))
              }
            />
          ) : (
            <div>
              <div className="row">
                <span className="lbl">Exposure</span>
                <EditableSliderValue
                  ariaLabel="Exposure value"
                  value={toDisplayExposure(s.exposure)}
                  min={0.2}
                  max={2}
                  step={0.01}
                  decimals={2}
                  onChange={(v) =>
                    onUpdateConfig((c) => ({
                      ...c,
                      scene: { ...c.scene, exposure: fromDisplayExposure(v) },
                    }))
                  }
                />
              </div>
              <input
                aria-label="Exposure"
                type="range"
                min="0.2"
                max="2"
                step="0.01"
                value={toDisplayExposure(s.exposure)}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    scene: { ...c.scene, exposure: fromDisplayExposure(Number(e.target.value)) },
                  }))
                }
              />

              <div className="row" style={{ marginTop: '10px' }}>
                <span className="lbl">Turntable</span>
                <EditableSliderValue
                  ariaLabel="Turntable value"
                  value={s.turntable}
                  min={0}
                  max={360}
                  step={1}
                  suffix="°"
                  onChange={(v) =>
                    onUpdateConfig((c) => ({
                      ...c,
                      scene: { ...c.scene, turntable: v },
                    }))
                  }
                />
              </div>
              <input
                aria-label="Turntable"
                type="range"
                min="0"
                max="360"
                value={s.turntable}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    scene: { ...c.scene, turntable: Number(e.target.value) },
                  }))
                }
              />

              <div className="row" style={{ marginTop: '10px' }}>
                <span className="lbl">Shadow intensity</span>
                <EditableSliderValue
                  ariaLabel="Shadow intensity value"
                  value={s.shadowIntensity ?? 1.0}
                  min={0}
                  max={2}
                  step={0.05}
                  decimals={2}
                  onChange={(v) =>
                    onUpdateConfig((c) => ({
                      ...c,
                      scene: { ...c.scene, shadowIntensity: v },
                    }))
                  }
                />
              </div>
              <input
                aria-label="Shadow intensity"
                type="range"
                min="0"
                max="2"
                step="0.05"
                value={s.shadowIntensity ?? 1.0}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    scene: { ...c.scene, shadowIntensity: Number(e.target.value) },
                  }))
                }
              />

              <div className="row" style={{ marginTop: '10px' }}>
                <span className="lbl">Shadow softness</span>
                <EditableSliderValue
                  ariaLabel="Shadow softness value"
                  value={s.softness}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(v) =>
                    onUpdateConfig((c) => ({
                      ...c,
                      scene: { ...c.scene, softness: v },
                    }))
                  }
                />
              </div>
              <input
                aria-label="Shadow softness"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={s.softness}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    scene: { ...c.scene, softness: Number(e.target.value) },
                  }))
                }
              />
            </div>
          )}
        </div>
      </Flyout>

      {/* Flyout for Background Color */}
      <Flyout
        isOpen={flyoutType === 'bg'}
        anchorEl={bgBtnRef.current}
        className="flyout-bg"
        onClose={() => {
          setFlyoutType(null);
          setIsBgDropdownOpen(false);
        }}
      >
        <div className="fy-b bg-fy-b">
          <div className="gh">Background</div>
          <div className="bg-swatch-grid">
            {backdropColors.map((color) => {
              const isSelected = isDefaultBg ? color === '#FFFFFF' : s.bg === color;
              const isLoading = loadingBgKey === color;
              return (
                <button
                  key={color}
                  type="button"
                  className={`bg-swatch ${isSelected ? 'on' : ''} ${isLoading ? 'loading' : ''}`}
                  style={{ background: color }}
                  title={getColorName(color)}
                  aria-busy={isLoading}
                  onClick={() =>
                    applyBgWithFirstClickDelay(color, () =>
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: {
                          ...c.scene,
                          bg: color,
                          bgType: 'solid',
                          mode: isHexDark(color) ? 'dark' : 'light',
                        },
                      }))
                    )
                  }
                >
                  {isLoading && (
                    <svg className="bg-swatch-progress-ring" viewBox="0 0 100 54" preserveAspectRatio="none" aria-hidden="true">
                      <rect className="bg-swatch-progress-track" x="2" y="2" width="96" height="50" rx="8" ry="8" />
                      <rect className="bg-swatch-progress-fill" x="2" y="2" width="96" height="50" rx="8" ry="8" pathLength={100} />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>

          <div className="gh">{currentBgMode === 'Radial' ? 'Radial Gradient' : 'Linear Gradient'}</div>
          <div className="bg-swatch-grid">
            {backdropGradients.map((gradient) => {
              const appliedBg = currentBgMode === 'Radial'
                ? gradient.replace('linear-gradient(135deg,', 'radial-gradient(circle at center,')
                : gradient;
              const isSelected = s.bg === appliedBg;
              const isLoading = loadingBgKey === appliedBg;
              const gradName = getGradientName(gradient, currentBgMode === 'Radial' ? 'Radial' : 'Linear');
              return (
                <button
                  key={gradient}
                  type="button"
                  className={`bg-swatch ${isSelected ? 'on' : ''} ${isLoading ? 'loading' : ''}`}
                  style={{ background: appliedBg }}
                  title={gradName}
                  aria-busy={isLoading}
                  onClick={() =>
                    applyBgWithFirstClickDelay(appliedBg, () =>
                      onUpdateConfig((c) => ({
                        ...c,
                        scene: {
                          ...c.scene,
                          bg: appliedBg,
                          bgType: currentBgMode === 'Radial' ? 'radial' : 'linear',
                          mode: isGradientDark(appliedBg) ? 'dark' : 'light',
                        },
                      }))
                    )
                  }
                >
                  {isLoading && (
                    <svg className="bg-swatch-progress-ring" viewBox="0 0 100 54" preserveAspectRatio="none" aria-hidden="true">
                      <rect className="bg-swatch-progress-track" x="2" y="2" width="96" height="50" rx="8" ry="8" />
                      <rect className="bg-swatch-progress-fill" x="2" y="2" width="96" height="50" rx="8" ry="8" pathLength={100} />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>

          {/* Mode Dropdown Feature placed below hexacode color value */}
          <div ref={bgDropdownRef} style={{ position: 'relative', marginTop: '10px' }}>
            <div className="gh" style={{ marginBottom: '6px' }}>Mode</div>
            <button
              type="button"
              onClick={() => setIsBgDropdownOpen(!isBgDropdownOpen)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                height: '32px',
                padding: '0 10px',
                background: 'var(--paper)',
                border: '1px solid var(--line)',
                borderRadius: 'var(--r-sm)',
                fontSize: '12px',
                color: 'var(--ink)',
                cursor: 'pointer',
                outline: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    width: '14px',
                    height: '14px',
                    borderRadius: '3px',
                    border: '1px solid var(--line)',
                    background: bgPreviewStyle,
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontWeight: 500 }}>{currentBgMode}</span>
              </div>
              <ChevronDownIcon
                size={13}
                style={{
                  color: 'var(--ink-3)',
                  transform: isBgDropdownOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.15s ease',
                }}
              />
            </button>

            {isBgDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 'calc(50% + 1px)',
                  left: 0,
                  right: 0,
                  background: '#ffffff',
                  border: '1px solid rgba(0, 0, 0, 0.12)',
                  borderRadius: '8px',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)',
                  zIndex: 1000,
                  padding: '0px 0',
                  overflow: 'hidden',
                }}
              >
                {BG_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleSelectBgMode(opt)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 16px',
                      fontSize: '11px',
                      background: currentBgMode === opt ? '#ececec' : 'transparent',
                      border: 'none',
                      color: '#1a1a1a',
                      cursor: 'pointer',
                      fontWeight: currentBgMode === opt ? 500 : 400,
                      fontFamily: 'inherit',
                      transition: 'background 0.1s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (currentBgMode !== opt) e.currentTarget.style.background = '#f5f5f5';
                    }}
                    onMouseLeave={(e) => {
                      if (currentBgMode !== opt) e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="gh">Custom color</div>
          <ColorPickerPanel
            value={/^#[0-9a-fA-F]{3,6}$/.test(s.bg || '') && !isDefaultBg ? s.bg : '#FFFFFF'}
            onChange={(hex) =>
              onUpdateConfig((c) => ({
                ...c,
                scene: { ...c.scene, floorId: undefined, bg: hex, bgType: 'solid', mode: isHexDark(hex) ? 'dark' : 'light' },
              }))
            }
          />


        </div>
      </Flyout>
    </div>
  );
};
