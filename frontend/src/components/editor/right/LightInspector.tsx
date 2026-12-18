import React, { useRef, useState } from 'react';
import { SceneConfig, LightItem } from '../../../types';
import {
  SunIcon,
  ShadowIcon,
  PointLightIcon,
  SpotLightIcon,
  DirectionalLightIcon,
  RectangleLightIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  TrashIcon,
} from '../../icons';
import { ENVS } from '../../../state/store';
import { toDisplayExposure, fromDisplayExposure } from '../../../utils/sceneDefaults';
import { Flyout } from '../../common/Flyout';
import { EnvironmentLibraryPicker } from '../../common/EnvironmentLibraryPicker';
import { ColorPickerPanel } from '../../common/ColorPickerPanel';
import { EditableSliderValue } from '../../common/EditableSliderValue';

interface LightInspectorProps {
  lightId: string;
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onDeleteLight?: (id: string) => void;
}

export const LightInspector: React.FC<LightInspectorProps> = ({
  lightId,
  config,
  onUpdateConfig,
  onDeleteLight,
}) => {
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const [colorFlyoutOpen, setColorFlyoutOpen] = useState(false);
  const presetBtnRef = useRef<HTMLButtonElement>(null);
  const colorBtnRef = useRef<HTMLButtonElement>(null);

  const light = config.lights.find((l) => l.id === lightId) || config.lights[0];
  const s = config.scene;
  const currentEnv = ENVS.find((e) => e.id === s.envId) || ENVS[0];

  const updateLight = (partial: Partial<LightItem>) => {
    onUpdateConfig((c) => ({
      ...c,
      lights: c.lights.map((l) => (l.id === light.id ? { ...l, ...partial } : l)),
    }));
  };

  // 1. Image-based light (Environment)
  if (light.type === 'ibl') {
    return (
      <div>
        <div className="rp-h" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="ic">
              <SunIcon size={14} />
            </div>
            <div>
              <h3>{light.name}</h3>
              <div className="t">Environment Settings</div>
            </div>
          </div>
        </div>

        <div className="rp-b">
          <div className="grp">
            <button
              ref={presetBtnRef}
              className="prow"
              onClick={() => setFlyoutOpen(true)}
            >
              <span className="nm">Preset</span>
              <span className="val" style={{ color: 'var(--ink-3)' }}>
                {currentEnv.n}
              </span>
              <span className="pv" style={{ background: currentEnv.b }} />
              <span className="cv">
                <ChevronRightIcon size={13} />
              </span>
            </button>

            <div className="prow">
              <span className="nm">Enabled</span>
              <button
                aria-label="Enabled"
                className={`tg ${light.on ? 'on' : ''}`}
                role="switch"
                aria-checked={!!light.on}
                onClick={() => updateLight({ on: !light.on })}
              />
            </div>
          </div>

          <div className="grp">
            <div className="row">
              <span className="lbl">Exposure</span>
              <EditableSliderValue
                ariaLabel="Exposure value"
                value={toDisplayExposure(s.exposure)}
                min={0.2}
                max={2}
                step={0.01}
                decimals={2}
                suffix=" EV"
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

            <div className="row" style={{ marginTop: '12px' }}>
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
            <div className="hint" style={{ marginTop: '6px' }}>
              Rotates the model against fixed lighting.
            </div>
          </div>
        </div>

        <Flyout
          isOpen={flyoutOpen}
          anchorEl={presetBtnRef.current}
          className="flyout-env"
          onClose={() => setFlyoutOpen(false)}
        >
          <div className="fy-b">
            <div className="gh" style={{ marginBottom: '8px' }}>
              Environment Presets
            </div>
            <EnvironmentLibraryPicker
              activeId={s.envId}
              onSelect={(id) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, envId: id },
                }))
              }
            />
          </div>
        </Flyout>
      </div>
    );
  }

  // 2. Contact Shadow Inspector
  if (light.type === 'shadow') {
    const isShadowActive = s.shadow && light.on;
    const shadowColor = light.color || s.shadowColor || '#000000';
    return (
      <div>
        <div className="rp-h" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="ic">
              <ShadowIcon size={14} />
            </div>
            <div>
              <h3>{light.name}</h3>
              <div className="t">Contact shadow</div>
            </div>
          </div>
        </div>

        <div className="rp-b">
          <div className="grp">
            <div className="prow">
              <span className="nm">Enabled</span>
              <button
                aria-label="Enabled"
                className={`tg ${isShadowActive ? 'on' : ''}`}
                role="switch"
                aria-checked={!!isShadowActive}
                onClick={() => {
                  const nextOn = !isShadowActive;
                  onUpdateConfig((c) => ({
                    ...c,
                    scene: { ...c.scene, shadow: nextOn },
                    lights: c.lights.map((l) => (l.id === light.id ? { ...l, on: nextOn } : l)),
                  }));
                }}
              />
            </div>

            <button
              ref={colorBtnRef}
              className="prow"
              onClick={() => setColorFlyoutOpen(true)}
              style={{ marginTop: '4px' }}
            >
              <span className="nm">Color</span>
              <span
                className="val"
                style={{
                  color: 'var(--ink-2)',
                  fontFamily: 'Space Mono, monospace',
                  fontSize: '11px',
                  textTransform: 'uppercase',
                }}
              >
                {shadowColor}
              </span>
              <span
                className="pv"
                style={{
                  background: shadowColor,
                  border: '1px solid var(--line-2)',
                  width: '18px',
                  height: '18px',
                  borderRadius: '50%',
                }}
              />
              <span className="cv">
                <ChevronRightIcon size={13} />
              </span>
            </button>

            <div className="row" style={{ marginTop: '12px' }}>
              <span className="lbl">Intensity</span>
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
              aria-label="Intensity"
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
              <span className="lbl">Softness</span>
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
              aria-label="Softness"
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

            <div className="prow" style={{ marginTop: '10px' }}>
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
          </div>
        </div>

        {/* Shadow Color Picker Flyout */}
        <Flyout
          isOpen={colorFlyoutOpen}
          anchorEl={colorBtnRef.current}
          className="flyout-env"
          onClose={() => setColorFlyoutOpen(false)}
        >
          <div className="fy-b">
            <div className="gh" style={{ marginBottom: '8px' }}>
              Shadow Color
            </div>
            <ColorPickerPanel
              value={shadowColor}
              onChange={(hex) => {
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, shadowColor: hex },
                  lights: c.lights.map((l) => (l.id === light.id ? { ...l, color: hex } : l)),
                }));
              }}
            />
          </div>
        </Flyout>
      </div>
    );
  }

  // 3. Custom Lights: Point Light, Spot Light, Directional Light, Area Light
  const getLightIcon = () => {
    switch (light.type) {
      case 'point':
        return <PointLightIcon size={14} />;
      case 'spot':
        return <SpotLightIcon size={14} />;
      case 'directional':
        return <DirectionalLightIcon size={14} />;
      case 'rectangle':
        return <RectangleLightIcon size={14} />;
      default:
        return <SunIcon size={14} />;
    }
  };

  const getLightTypeTitle = () => {
    switch (light.type) {
      case 'point':
        return 'Point light source';
      case 'spot':
        return 'Spot light cone';
      case 'directional':
        return 'Directional parallel light';
      case 'rectangle':
        return 'Area light';
      default:
        return 'Light source';
    }
  };

  const posX = light.position?.[0] ?? (light.type === 'directional' ? 2 : light.type === 'rectangle' ? 0 : 1);
  const posY = light.position?.[1] ?? (light.type === 'directional' ? 4 : light.type === 'spot' ? 3 : 2);
  const posZ = light.position?.[2] ?? (light.type === 'directional' ? 3 : light.type === 'spot' ? 2 : 1);

  return (
    <div>
      <div className="rp-h" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div className="ic" style={{ color: 'var(--accent, #c05621)' }}>
            {getLightIcon()}
          </div>
          <div>
            <h3>{light.name}</h3>
            <div className="t">{getLightTypeTitle()}</div>
          </div>
        </div>
        <button
          type="button"
          title="Delete this light"
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '4px',
            color: 'var(--ink-3)',
            borderRadius: '4px',
          }}
          onClick={() => {
            if (onDeleteLight) {
              onDeleteLight(light.id);
            } else {
              onUpdateConfig((c) => ({
                ...c,
                lights: c.lights.filter((l) => l.id !== light.id),
              }));
            }
          }}
        >
          <TrashIcon size={14} />
        </button>
      </div>

      <div className="rp-b">
        {/* General Settings: Enabled, Color, Intensity */}
        <div className="grp">
          <div className="prow">
            <span className="nm">Enabled</span>
            <button
              aria-label="Enabled"
              className={`tg ${light.on ? 'on' : ''}`}
              role="switch"
              aria-checked={!!light.on}
              onClick={() => updateLight({ on: !light.on })}
            />
          </div>

          <button
            ref={colorBtnRef}
            className="prow"
            onClick={() => setColorFlyoutOpen(true)}
            style={{ marginTop: '4px' }}
          >
            <span className="nm">Color</span>
            <span
              className="val"
              style={{
                color: 'var(--ink-2)',
                fontFamily: 'Space Mono, monospace',
                fontSize: '11px',
                textTransform: 'uppercase',
              }}
            >
              {light.color || '#FFFFFF'}
            </span>
            <span
              className="pv"
              style={{
                background: light.color || '#FFFFFF',
                border: '1px solid var(--line-2)',
                width: '18px',
                height: '18px',
                borderRadius: '50%',
              }}
            />
            <span className="cv">
              <ChevronRightIcon size={13} />
            </span>
          </button>

          <div className="row" style={{ marginTop: '12px' }}>
            <span className="lbl">Intensity</span>
            <EditableSliderValue
              ariaLabel="Light intensity value"
              value={light.intensity ?? (light.type === 'rectangle' ? 8 : 4)}
              min={0}
              max={light.type === 'rectangle' ? 30 : 20}
              step={0.1}
              decimals={1}
              onChange={(v) => updateLight({ intensity: v })}
            />
          </div>
          <input
            aria-label="Intensity"
            type="range"
            min="0"
            max={light.type === 'rectangle' ? '30' : '20'}
            step="0.1"
            value={light.intensity ?? (light.type === 'rectangle' ? 8 : 4)}
            onChange={(e) => updateLight({ intensity: Number(e.target.value) })}
          />

          {light.type !== 'rectangle' && (
            <div className="prow" style={{ marginTop: '10px' }}>
              <span className="nm">Cast shadow</span>
              <button
                aria-label="Cast shadow"
                className={`tg ${light.castShadow !== false ? 'on' : ''}`}
                role="switch"
                aria-checked={light.castShadow !== false}
                onClick={() => updateLight({ castShadow: light.castShadow === false })}
              />
            </div>
          )}
        </div>

        {/* 3D Position Coordinates */}
        <div className="grp">
          <div className="gh" style={{ marginBottom: '8px' }}>
            Position in Scene
          </div>

          <div className="row">
            <span className="lbl">Position X (Left / Right)</span>
            <EditableSliderValue
              ariaLabel="Position X value"
              value={posX}
              min={-6}
              max={6}
              step={0.05}
              decimals={2}
              onChange={(v) => updateLight({ position: [v, posY, posZ] })}
            />
          </div>
          <input
            aria-label="Position X (Left / Right)"
            type="range"
            min="-6"
            max="6"
            step="0.05"
            value={posX}
            onChange={(e) => updateLight({ position: [Number(e.target.value), posY, posZ] })}
          />

          <div className="row" style={{ marginTop: '10px' }}>
            <span className="lbl">Position Y (Height)</span>
            <EditableSliderValue
              ariaLabel="Position Y value"
              value={posY}
              min={-2}
              max={8}
              step={0.05}
              decimals={2}
              onChange={(v) => updateLight({ position: [posX, v, posZ] })}
            />
          </div>
          <input
            aria-label="Position Y (Height)"
            type="range"
            min="-2"
            max="8"
            step="0.05"
            value={posY}
            onChange={(e) => updateLight({ position: [posX, Number(e.target.value), posZ] })}
          />

          <div className="row" style={{ marginTop: '10px' }}>
            <span className="lbl">Position Z (Front / Back)</span>
            <EditableSliderValue
              ariaLabel="Position Z value"
              value={posZ}
              min={-6}
              max={6}
              step={0.05}
              decimals={2}
              onChange={(v) => updateLight({ position: [posX, posY, v] })}
            />
          </div>
          <input
            aria-label="Position Z (Front / Back)"
            type="range"
            min="-6"
            max="6"
            step="0.05"
            value={posZ}
            onChange={(e) => updateLight({ position: [posX, posY, Number(e.target.value)] })}
          />
        </div>

        {/* Type Specific Parameters */}
        {light.type === 'spot' && (
          <div className="grp">
            <div className="gh" style={{ marginBottom: '8px' }}>
              Spot Light Shape
            </div>

            <div className="row">
              <span className="lbl">Beam Angle</span>
              <EditableSliderValue
                ariaLabel="Beam Angle value"
                value={light.angle ?? 45}
                min={10}
                max={90}
                step={1}
                suffix="°"
                onChange={(v) => updateLight({ angle: v })}
              />
            </div>
            <input
              aria-label="Beam Angle"
              type="range"
              min="10"
              max="90"
              step="1"
              value={light.angle ?? 45}
              onChange={(e) => updateLight({ angle: Number(e.target.value) })}
            />

            <div className="row" style={{ marginTop: '10px' }}>
              <span className="lbl">Edge Softness (Penumbra)</span>
              <EditableSliderValue
                ariaLabel="Edge Softness value"
                value={Math.round((light.penumbra ?? 0.25) * 100)}
                min={0}
                max={100}
                step={2}
                suffix="%"
                onChange={(v) => updateLight({ penumbra: v / 100 })}
              />
            </div>
            <input
              aria-label="Edge Softness (Penumbra)"
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={light.penumbra ?? 0.25}
              onChange={(e) => updateLight({ penumbra: Number(e.target.value) })}
            />

            <div className="row" style={{ marginTop: '10px' }}>
              <span className="lbl">Distance Range</span>
              <EditableSliderValue
                ariaLabel="Distance Range value"
                value={light.distance ?? 15}
                min={1}
                max={40}
                step={0.5}
                decimals={1}
                suffix="m"
                onChange={(v) => updateLight({ distance: v })}
              />
            </div>
            <input
              aria-label="Distance Range"
              type="range"
              min="1"
              max="40"
              step="0.5"
              value={light.distance ?? 15}
              onChange={(e) => updateLight({ distance: Number(e.target.value) })}
            />
          </div>
        )}

        {light.type === 'point' && (
          <div className="grp">
            <div className="gh" style={{ marginBottom: '8px' }}>
              Point Falloff
            </div>

            <div className="row">
              <span className="lbl">Range</span>
              <EditableSliderValue
                ariaLabel="Range value"
                value={light.distance ?? 15}
                min={0}
                max={40}
                step={1}
                suffix="m"
                zeroLabel="Infinite"
                onChange={(v) => updateLight({ distance: v })}
              />
            </div>
            <input
              aria-label="Range"
              type="range"
              min="0"
              max="40"
              step="1"
              value={light.distance ?? 15}
              onChange={(e) => updateLight({ distance: Number(e.target.value) })}
            />

            <div className="row" style={{ marginTop: '10px' }}>
              <span className="lbl">Decay</span>
              <EditableSliderValue
                ariaLabel="Decay value"
                value={light.decay ?? 2}
                min={0}
                max={2}
                step={0.1}
                decimals={1}
                onChange={(v) => updateLight({ decay: v })}
              />
            </div>
            <input
              aria-label="Decay"
              type="range"
              min="0"
              max="2"
              step="0.1"
              value={light.decay ?? 2}
              onChange={(e) => updateLight({ decay: Number(e.target.value) })}
            />
          </div>
        )}

        {light.type === 'rectangle' && (
          <div className="grp">
            <div className="gh" style={{ marginBottom: '8px' }}>
              Area Light Dimensions
            </div>

            <div className="row">
              <span className="lbl">Width</span>
              <EditableSliderValue
                ariaLabel="Width value"
                value={light.width ?? 1.5}
                min={0.2}
                max={6}
                step={0.1}
                decimals={2}
                suffix="m"
                onChange={(v) => updateLight({ width: v })}
              />
            </div>
            <input
              aria-label="Width"
              type="range"
              min="0.2"
              max="6"
              step="0.1"
              value={light.width ?? 1.5}
              onChange={(e) => updateLight({ width: Number(e.target.value) })}
            />

            <div className="row" style={{ marginTop: '10px' }}>
              <span className="lbl">Height</span>
              <EditableSliderValue
                ariaLabel="Height value"
                value={light.height ?? 1.0}
                min={0.2}
                max={6}
                step={0.1}
                decimals={2}
                suffix="m"
                onChange={(v) => updateLight({ height: v })}
              />
            </div>
            <input
              aria-label="Height"
              type="range"
              min="0.2"
              max="6"
              step="0.1"
              value={light.height ?? 1.0}
              onChange={(e) => updateLight({ height: Number(e.target.value) })}
            />
          </div>
        )}

        {/* Delete Light Action */}
        <div style={{ marginTop: '16px', padding: '0 4px' }}>
          <button
            type="button"
            className="btn btn-sec"
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              color: '#B23B2E',
              borderColor: 'rgba(178, 59, 46, 0.3)',
              fontSize: '11px',
              padding: '6px 12px',
            }}
            onClick={() => {
              if (onDeleteLight) {
                onDeleteLight(light.id);
              } else {
                onUpdateConfig((c) => ({
                  ...c,
                  lights: c.lights.filter((l) => l.id !== light.id),
                }));
              }
            }}
          >
            <TrashIcon size={12} />
            <span>Remove {light.name}</span>
          </button>
        </div>
      </div>

      {/* Color Picker Flyout */}
      <Flyout
        isOpen={colorFlyoutOpen}
        anchorEl={colorBtnRef.current}
        className="flyout-env"
        onClose={() => setColorFlyoutOpen(false)}
      >
        <div className="fy-b">
          <div className="gh" style={{ marginBottom: '8px' }}>
            Light Color
          </div>
          <ColorPickerPanel
            value={light.color || '#FFFFFF'}
            onChange={(hex) => updateLight({ color: hex })}
          />
        </div>
      </Flyout>
    </div>
  );
};
