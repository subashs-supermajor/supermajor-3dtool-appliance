import { safeLink } from '../../../utils/safeLink';
import React, { useRef, useState } from 'react';
import { SceneConfig } from '../../../types';
import { PinIcon, PlusIcon, TrashIcon, ImageIcon, TypeIcon, LinkIcon, UploadIcon } from '../../icons';
import { hotspotLabel, isAutoHotspotName } from '../../../utils/hotspotLabel';

interface HotspotInspectorProps {
  hotspotId: string;
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onDeleteHotspot: (hotspotId: string) => void;
  onStartPlaceHotspot?: () => void;
}

const MAX_DESC = 150;

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--line)',
  background: 'var(--card-bg, #fff)',
  fontSize: '12px',
  outline: 'none',
};

const numStyle: React.CSSProperties = {
  width: '64px',
  padding: '4px 6px',
  fontSize: '11.5px',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--line)',
  background: 'var(--card-bg, #fff)',
  outline: 'none',
  textAlign: 'center',
};

const labelStyle: React.CSSProperties = {
  fontSize: '11px',
  fontWeight: 600,
  display: 'block',
  marginBottom: '4px',
};

const FieldHeader: React.FC<{ title: string; onRemove: () => void }> = ({ title, onRemove }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
    <span style={{ fontSize: '11px', fontWeight: 600 }}>{title}</span>
    <button
      className="btn btn-gh"
      style={{ height: '20px', padding: '0 6px', fontSize: '11px', color: 'var(--red)' }}
      onClick={onRemove}
      title={`Remove ${title.toLowerCase()}`}
    >
      ✕
    </button>
  </div>
);

/** Hotspot settings before any hotspot is placed: the same fields, empty and inactive. */
const EmptyHotspotSettings: React.FC = () => {
  const chip: React.CSSProperties = { height: '24px', padding: '0 10px', fontSize: '11px', gap: '4px' };
  return (
    <div style={{ paddingBottom: '24px' }}>
      <div className="rp-h">
        <div className="ic">
          <PinIcon size={14} />
        </div>
        <div>
          <h3>Hotspot</h3>
          <div className="t">Annotation card</div>
        </div>
      </div>
      <div className="rp-b">
        <div className="grp">
          <label style={labelStyle}>Title</label>
          <input type="text" placeholder="Enter Your Title" value="" disabled readOnly style={inputStyle} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
            {['Description', 'Image', 'Button'].map((n) => (
              <button key={n} className="btn btn-sec" style={chip} disabled>
                <PlusIcon size={10} /> {n}
              </button>
            ))}
          </div>
        </div>
        <div className="grp">
          <label style={labelStyle}>Camera view</label>
          <button className="btn btn-sec" style={{ width: '100%', height: '28px', fontSize: '11px' }} disabled>
            Save
          </button>
        </div>
        <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--ink-3, #8b857a)', marginTop: '4px' }}>
          Click + in the Hotspots list, then click the model to place a hotspot. Its settings can then be edited here.
        </div>
      </div>
    </div>
  );
};

export const HotspotInspector: React.FC<HotspotInspectorProps> = ({
  hotspotId,
  config,
  onUpdateConfig,
  onDeleteHotspot,
  onStartPlaceHotspot,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imageOpen, setImageOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const index = config.hotspots.findIndex((x) => x.id === hotspotId);
  const h = config.hotspots[index];

  // No hotspot yet: show the settings, empty, until one is placed on the model.
  if (!h) return <EmptyHotspotSettings />;

  const updateH = (fields: Partial<typeof h>) => {
    onUpdateConfig((c) => ({
      ...c,
      hotspots: c.hotspots.map((item) =>
        item.id === h.id ? { ...item, ...fields } : item
      ),
    }));
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (loadEv) => {
      const dataUrl = loadEv.target?.result as string;
      if (dataUrl) {
        updateH({ imageUrl: dataUrl, imageSize: h.imageSize || 'md' });
      }
    };
    reader.readAsDataURL(file);
  };

  const saveCameraView = () => {
    const mv: any = document.querySelector('model-viewer#mv');
    const o = mv?.getCameraOrbit?.();
    const t = mv?.getCameraTarget?.();
    if (!o || !t) return;
    updateH({
      cameraOrbit: `${o.theta}rad ${o.phi}rad ${o.radius}m`,
      cameraTarget: `${t.x}m ${t.y}m ${t.z}m`,
    });
  };

  // An opened-but-empty description is stored as '' so it stays open after a
  // refresh; it only goes away through its ✕ button.
  const hasDesc = h.description !== undefined;
  const hasImage = !!h.imageUrl || imageOpen;
  const hasButton = h.buttonText !== undefined;

  const removeImage = () => {
    if (h.imageUrl && !window.confirm('Remove this image?')) return;
    setImageOpen(false);
    updateH({ imageUrl: undefined, imageSize: undefined });
  };

  const removeDesc = () => {
    if ((h.description || '').length > 40 && !window.confirm('Remove this description?')) return;
    updateH({ description: undefined });
  };

  const nums = (h.position || '').trim().split(/\s+/).map((v) => parseFloat(v));

  const chip: React.CSSProperties = { height: '24px', padding: '0 10px', fontSize: '11px', gap: '4px' };

  return (
    <div style={{ paddingBottom: '24px' }}>
      <div className="rp-h">
        <div className="ic">
          <PinIcon size={14} />
        </div>
        <div>
          <h3>Hotspot {index + 1}</h3>
          <div className="t">Annotation card</div>
        </div>
      </div>

      <div className="rp-b">
        {/* Title (the only required field) */}
        <div className="grp">
          <label style={labelStyle}>Title</label>
          <input
            type="text"
            placeholder="e.g. Ergonomic Leather Cushion"
            value={isAutoHotspotName(h.label) ? '' : h.label || ''}
            style={inputStyle}
            onChange={(e) => updateH({ label: e.target.value })}
          />

          {/* Add-optional-field chips */}
          {(!hasDesc || !hasImage || !hasButton) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
              {!hasDesc && (
                <button className="btn btn-sec" style={chip} onClick={() => updateH({ description: '' })}>
                  <PlusIcon size={10} /> Description
                </button>
              )}
              {!hasImage && (
                <button className="btn btn-sec" style={chip} onClick={() => setImageOpen(true)}>
                  <PlusIcon size={10} /> Image
                </button>
              )}
              {!hasButton && (
                <button
                  className="btn btn-sec"
                  style={chip}
                  onClick={() => updateH({ buttonText: '', buttonUrl: '', buttonSize: 'md' })}
                >
                  <PlusIcon size={10} /> Button
                </button>
              )}
            </div>
          )}
        </div>

        {/* Description */}
        {hasDesc && (
          <div className="grp" style={{ marginTop: '10px' }}>
            <FieldHeader title="Description" onRemove={removeDesc} />
            <textarea
              placeholder="Short feature detail, material, dimensions..."
              value={h.description || ''}
              rows={3}
              maxLength={MAX_DESC}
              style={{ ...inputStyle, lineHeight: '1.4', resize: 'vertical' }}
              onChange={(e) => updateH({ description: e.target.value })}
            />
            <div style={{ textAlign: 'right', fontSize: '10px', color: '#999', marginTop: '2px' }}>
              {(h.description || '').length}/{MAX_DESC}
            </div>
          </div>
        )}

        {/* Image */}
        {hasImage && (
          <div className="grp" style={{ marginTop: '10px' }}>
            <FieldHeader title="Image" onRemove={removeImage} />
            {h.imageUrl ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <img
                  src={h.imageUrl}
                  alt="Hotspot"
                  style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)' }}
                />
                <button
                  className="btn btn-sec"
                  style={{ height: '24px', fontSize: '11px' }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Replace
                </button>
                <div style={{ display: 'flex', gap: '4px', marginLeft: 'auto' }}>
                  {(['sm', 'md', 'lg'] as const).map((sz) => (
                    <button
                      key={sz}
                      className={`btn ${h.imageSize === sz || (!h.imageSize && sz === 'md') ? 'btn-pri' : 'btn-sec'}`}
                      style={{ height: '22px', padding: '0 7px', fontSize: '10.5px' }}
                      onClick={() => updateH({ imageSize: sz })}
                    >
                      {sz.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <button
                className="btn btn-sec"
                style={{ width: '100%', height: '30px', fontSize: '11px', gap: '6px' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={12} />
                Upload image
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleImageUpload}
            />
          </div>
        )}

        {/* Button */}
        {hasButton && (
          <div className="grp" style={{ marginTop: '10px' }}>
            <FieldHeader
              title="Button"
              onRemove={() => updateH({ buttonText: undefined, buttonUrl: undefined, buttonSize: undefined })}
            />
            <input
              type="text"
              placeholder="Enter Name"
              value={h.buttonText || ''}
              style={{ ...inputStyle, marginBottom: '6px' }}
              onChange={(e) => updateH({ buttonText: e.target.value })}
            />
            <input
              type="text"
              placeholder="Paste URL Link"
              value={h.buttonUrl || ''}
              style={inputStyle}
              onChange={(e) => updateH({ buttonUrl: e.target.value })}
            />
            {h.buttonUrl?.trim() && !safeLink(h.buttonUrl) && (
              <div role="alert" style={{ fontSize: '11px', color: 'var(--red)', marginTop: '4px' }}>
                This link won't open. Use a web address (https://…), mailto: or tel:.
              </div>
            )}
          </div>
        )}

        {/* Camera view */}
        <div className="grp" style={{ marginTop: '12px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, marginBottom: '4px' }}>Camera view</div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <button className="btn btn-sec" style={{ flex: 1, height: '26px', fontSize: '11px' }} onClick={saveCameraView}>
              {h.cameraOrbit ? 'Update view' : 'Save'}
            </button>
            {h.cameraOrbit && (
              <button
                className="btn btn-gh"
                style={{ height: '26px', fontSize: '11px', color: 'var(--red)' }}
                onClick={() => updateH({ cameraOrbit: undefined, cameraTarget: undefined })}
              >
                Clear
              </button>
            )}
          </div>
          <div style={{ fontSize: '10px', color: '#999', marginTop: '4px' }}>
            {h.cameraOrbit
              ? 'Saved. The camera flies here when this hotspot is opened.'
              : 'Rotate the model, then save. Otherwise the camera faces the hotspot automatically.'}
          </div>
        </div>

        {/* Style (collapsed) */}
        <div className="grp" style={{ marginTop: '12px', borderTop: '1px solid var(--line)', paddingTop: '8px' }}>
          <button
            className="btn btn-gh"
            style={{ width: '100%', justifyContent: 'space-between', height: '26px', fontSize: '11px', fontWeight: 600 }}
            onClick={() => setStyleOpen((v) => !v)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <TypeIcon size={12} /> Card style
            </span>
            <span>{styleOpen ? '▾' : '▸'}</span>
          </button>
          {styleOpen && (
            <div style={{ marginTop: '8px' }}>
              {([
                { lbl: 'Title size', key: 'titleFontSize', def: 12, min: 8, max: 36 },
                { lbl: 'Body size', key: 'fontSize', def: 11, min: 8, max: 30 },
                { lbl: 'Card width', key: 'cardWidth', def: 230, min: 140, max: 500 },
              ] as const).map((f) => (
                <div key={f.key} className="row" style={{ alignItems: 'center', marginBottom: '6px' }}>
                  <span className="lbl" style={{ fontSize: '11px' }}>{f.lbl} (px)</span>
                  <input
                    type="number"
                    min={f.min}
                    max={f.max}
                    value={(h as any)[f.key] || f.def}
                    onChange={(e) => updateH({ [f.key]: Number(e.target.value) || f.def } as any)}
                    style={numStyle}
                  />
                </div>
              ))}

              {hasButton && (
                <div className="row" style={{ alignItems: 'center' }}>
                  <span className="lbl" style={{ fontSize: '11px' }}>Button size</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {(['sm', 'md', 'lg'] as const).map((sz) => (
                      <button
                        key={sz}
                        className={`btn ${h.buttonSize === sz || (!h.buttonSize && sz === 'md') ? 'btn-pri' : 'btn-sec'}`}
                        style={{ height: '22px', padding: '0 7px', fontSize: '10.5px' }}
                        onClick={() => updateH({ buttonSize: sz })}
                      >
                        {sz.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Delete this hotspot */}
        <div className="grp" style={{ borderBottom: 'none' }}>
          <button
            type="button"
            className="btn btn-sec"
            style={{ width: '100%', height: '28px', fontSize: '11px', gap: '6px', color: 'var(--red, #B23B2E)' }}
            onClick={() => {
              if (!window.confirm(`Delete ${hotspotLabel(h.label, index)}?`)) return;
              onDeleteHotspot(h.id);
            }}
            title="Remove this hotspot from the model"
          >
            <TrashIcon size={12} />
            Delete
          </button>
        </div>

        {/* Position (collapsed) */}
        {/* <div className="grp" style={{ marginTop: '4px' }}>
          <div style={{ fontSize: '10.5px', color: '#888', margin: '4px 0' }}>
            Position is locked. To change it, delete this hotspot and place a new one.
          </div>
          <button
            className="btn btn-gh"
            style={{ width: '100%', justifyContent: 'space-between', height: '24px', fontSize: '10.5px' }}
            onClick={() => setAdvancedOpen((v) => !v)}
          >
            <span>Advanced (coordinates)</span>
            <span>{advancedOpen ? '▾' : '▸'}</span>
          </button>
          {advancedOpen && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', marginTop: '6px' }}>
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <div
                  key={axis}
                  style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', padding: '4px 6px', background: 'var(--card-bg, #fff)' }}
                >
                  <div style={{ fontSize: '9px', fontWeight: 700, color: '#888' }}>{axis}</div>
                  <div style={{ fontSize: '10.5px', fontFamily: 'Space Mono, monospace' }}>
                    {Number.isFinite(nums[i]) ? nums[i].toFixed(4) : '0.0000'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div> */}

        {/* <div style={{ marginTop: '12px' }}>
          {onStartPlaceHotspot && (
            <button
              className="btn btn-sec"
              style={{ width: '100%', height: '28px', fontSize: '11px', gap: '6px' }}
              onClick={onStartPlaceHotspot}
            >
              <PlusIcon size={12} />
              Add another hotspot
            </button>
          )}
          <button
            className="btn btn-gh"
            style={{ width: '100%', marginTop: '8px', height: '28px', fontSize: '11px', color: 'var(--red)', gap: '6px' }}
            onClick={() => onDeleteHotspot(h.id)}
          >
            <TrashIcon size={12} />
            Delete hotspot
          </button>
        </div> */}
      </div>
    </div>
  );
};
