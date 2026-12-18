import React from 'react';
import { SceneConfig } from '../../../types';
import { CameraIcon, EyeIcon, EyeOffIcon } from '../../icons';
import { useStore, DEFAULT_SAVED_VIEWS } from '../../../state/store';
import { applyCameraSnapshot } from '../../../utils/cameraState';
import { EditableSliderValue } from '../../common/EditableSliderValue';

interface ViewInspectorProps {
  viewId: string;
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onDeleteView: (viewId: string) => void;
}

export const ViewInspector: React.FC<ViewInspectorProps> = ({
  viewId,
  config,
  onUpdateConfig,
  onDeleteView,
}) => {
  const { showToast } = useStore();
  const v = config.views.find((x) => x.id === viewId) || config.views[0];

  if (!v) return null;

  const isViewActive = config.activeViewId === v.id;
  const isFixed = DEFAULT_SAVED_VIEWS.some(
    (df) => df.id === v.id || df.name.toLowerCase() === v.name.toLowerCase()
  );

  const handleToggleView = () => {
    const mv: any = document.querySelector('model-viewer#mv');
    if (isViewActive) {
      if (mv) {
        const snap = mv.__originalCameraState;
        if (snap) {
          applyCameraSnapshot(mv, snap);
        } else {
          mv.cameraOrbit = '28deg 74deg 120%';
        }
      }
      onUpdateConfig((c) => ({ ...c, activeViewId: undefined }));
      showToast('View reset to default camera');
    } else {
      if (mv) {
        const snap = mv.__originalCameraState;
        if (snap?.target) {
          mv.cameraTarget = snap.target;
        }
        mv.cameraOrbit = v.orbit;
      }
      onUpdateConfig((c) => ({ ...c, activeViewId: v.id }));
      showToast(`Applied view: ${v.name}`);
    }
  };

  const handleUpdateFromCamera = () => {
    const mv: any = document.querySelector('model-viewer#mv');
    if (mv) {
      const o = mv.getCameraOrbit();
      const orbitStr = `${((o.theta * 180) / Math.PI).toFixed(0)}deg ${((o.phi * 180) / Math.PI).toFixed(0)}deg 105%`;
      onUpdateConfig((c) => ({
        ...c,
        views: c.views.map((item) => (item.id === v.id ? { ...item, orbit: orbitStr } : item)),
      }));
      showToast('View updated from current camera');
    }
  };

  return (
    <div>
      <div className="rp-h" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div className="ic">
            <CameraIcon size={14} />
          </div>
          <div>
            <h3>{v.name}</h3>
            <div className="t">Camera Settings</div>
          </div>
        </div>
        {/* <button
          type="button"
          className="btn btn-gh"
          style={{ padding: '6px', color: isViewActive ? 'var(--ink)' : 'var(--ink-3)' }}
          title={isViewActive ? `Deactivate view (reset camera)` : `Apply ${v.name} to 3D model`}
          onClick={handleToggleView}
        >
          {isViewActive ? <EyeIcon size={15} /> : <EyeOffIcon size={15} />}
        </button> */}
      </div>

      <div className="rp-b">
        <div className="grp">
          <div className="field">
            <label style={{ fontSize: '10px', fontWeight: 500, display: 'block', marginBottom: '5px' }}>
              Name
            </label>
            <input
              type="text"
              value={v.name}
              disabled={isFixed}
              title={isFixed ? 'Fixed view name cannot be changed' : undefined}
              style={{ fontSize: '10px' }}
              onChange={(e) =>
                onUpdateConfig((c) => ({
                  ...c,
                  views: c.views.map((item) =>
                    item.id === v.id ? { ...item, name: e.target.value } : item
                  ),
                }))
              }
            />
          </div>

          <div className="row">
            <span className="lbl" style={{ fontSize: '10px' }}>Orbit</span>
            <span className="val" style={{ fontSize: '10px' }}>
              {v.orbit}
            </span>
          </div>

          <button
            className={`btn ${isViewActive ? 'btn-pri' : 'btn-sec'}`}
            style={{ width: '100%', marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '10px' }}
            onClick={handleToggleView}
          >
            {/* {isViewActive ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />} */}
            {isViewActive ? 'Click to View' : 'Apply to 3D model'}
          </button>

          <button
            className="btn btn-sec"
            style={{ width: '100%', marginTop: '6px', fontSize: '10px' }}
            onClick={handleUpdateFromCamera}
          >
            Update from current camera
          </button>

          {!isFixed && (
            <button
              className="btn btn-gh"
              style={{ width: '100%', marginTop: '6px', color: 'var(--red)', fontSize: '10px' }}
              onClick={() => onDeleteView(v.id)}
            >
              Delete view
            </button>
          )}
        </div>

        {/* Camera Settings moved inside Camera Views settings */}
        <div className="grp">
          <div className="gh" style={{ fontSize: '10px' }}>Camera</div>
          <div className="row">
            <span className="lbl" style={{ fontSize: '10px' }}>Field of view</span>
            <EditableSliderValue
              ariaLabel="Field of view value"
              value={config.scene.fov || 29}
              min={12}
              max={90}
              step={1}
              suffix="°"
              style={{ fontSize: '10px' }}
              onChange={(v) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, fov: v },
                }))
              }
            />
          </div>
          <input
            aria-label="Field of view"
            type="range"
            min="12"
            max="90"
            value={config.scene.fov || 29}
            onChange={(e) =>
              onUpdateConfig((c) => ({
                ...c,
                scene: { ...c.scene, fov: Number(e.target.value) },
              }))
            }
          />

          <div className="row" style={{ marginTop: '12px' }}>
            <span className="lbl" style={{ fontSize: '10px' }}>Turntable</span>
            <EditableSliderValue
              ariaLabel="Turntable value"
              value={config.scene.turntable ?? 0}
              min={0}
              max={360}
              step={1}
              suffix="°"
              style={{ fontSize: '10px' }}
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
            value={config.scene.turntable ?? 0}
            onChange={(e) =>
              onUpdateConfig((c) => ({
                ...c,
                scene: { ...c.scene, turntable: Number(e.target.value) },
              }))
            }
          />

          <div className="row" style={{ marginTop: '12px' }}>
            <span className="lbl" style={{ fontSize: '10px' }}>Orbit limits</span>
            <select
              aria-label="Orbit limits"
              value={config.scene.limits || 'free'}
              style={{ fontSize: '10px' }}
              onChange={(e) =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: {
                    ...c.scene,
                    limits: e.target.value as 'free' | 'horizon' | 'front',
                  },
                }))
              }
            >
              <option value="free">Free orbit</option>
              <option value="horizon">Locked to horizon</option>
              <option value="front">Front hemisphere</option>
            </select>
          </div>

          <div className="row" style={{ marginTop: '12px' }}>
            <span className="lbl" style={{ fontSize: '10px' }}>Auto-rotate</span>
            <button
              aria-label="Auto-rotate"
              className={`tg ${config.scene.autoRotate ? 'on' : ''}`}
              role="switch"
              aria-checked={!!config.scene.autoRotate}
              onClick={() =>
                onUpdateConfig((c) => ({
                  ...c,
                  scene: { ...c.scene, autoRotate: !c.scene.autoRotate },
                }))
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
};
