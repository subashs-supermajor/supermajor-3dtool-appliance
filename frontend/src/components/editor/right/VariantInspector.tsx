import React, { useEffect, useRef, useState } from 'react';
import { SceneConfig } from '../../../types';
import { PaletteIcon, UploadIcon, BoxIcon, CloseIcon, ImageIcon, TrashIcon, FullscreenIcon } from '../../icons';
import { useStore } from '../../../state/store';
import { uploadTooLargeMessage } from '../../../utils/uploadLimit';
import { saveModelFile, deleteModelFile, registerLiveBlob } from '../../../services/db/modelStorage';
import { convertGltfPbrIfNeeded } from '../../../utils/gltfPbrConverter';
import { getThreeScene } from '../../../utils/explodeModel';
import { LucideCamera } from 'lucide-react';
import { captureCleanModelSnapshot } from '../../../utils/modelSnapshot';
import { cloneDefaultVariantSettings } from '../../../utils/variantIsolation';
import { VariantItem } from '../../../types';

interface VariantInspectorProps {
  variantId: string;
  modelId: string;
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onDeleteVariant: (variantId: string) => void;
  /** Deletes the main model (the first variant's model). */
  onDeleteMainModel?: () => void;
}

export const VariantInspector: React.FC<VariantInspectorProps> = ({
  variantId,
  modelId,
  config,
  onUpdateConfig,
  onDeleteVariant,
  onDeleteMainModel,
}) => {
  const { showToast, updateModel, uploadLimitMb } = useStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [showImageModal, setShowImageModal] = useState<boolean>(false);

  // Looks built into the loaded 3D file (glTF material variants).
  const [fileVariants, setFileVariants] = useState<string[]>([]);
  useEffect(() => {
    // The viewer element is replaced when models or Preview mode change, so
    // always look it up afresh, and listen for any viewer's 'load' (capture
    // phase, since that event doesn't bubble).
    const read = () => {
      const mv: any = document.getElementById('mv');
      setFileVariants(mv && Array.isArray(mv.availableVariants) ? [...mv.availableVariants] : []);
    };
    const onLoad = (e: Event) => {
      if ((e.target as Element | null)?.tagName === 'MODEL-VIEWER') read();
    };
    read();
    document.addEventListener('load', onLoad, true);
    return () => document.removeEventListener('load', onLoad, true);
  }, [modelId, config.activeVariant]);

  const v = config.variants.find((x) => x.id === variantId) || config.variants[0];

  if (!v) return null;

  const unmappedFileVariants = fileVariants.filter(
    (name) => !config.variants.some((row) => row.fileVariant === name)
  );

  const handleSetFileVariant = (name: string) => {
    onUpdateConfig((c) => ({
      ...c,
      variants: c.variants.map((row) => (row.id === v.id ? { ...row, fileVariant: name || null } : row)),
    }));
  };

  const handleImportFileVariants = () => {
    if (unmappedFileVariants.length === 0) return;
    const palette = ['#2C55E8', '#D2622F', '#3E8B45', '#C99A18', '#7A4DD6', '#E74C3C', '#34495E'];
    const stamp = Date.now();
    onUpdateConfig((c) => {
      const added: VariantItem[] = unmappedFileVariants.map((name, i) => ({
        id: `c${stamp}_${i}`,
        label: name.charAt(0).toUpperCase() + name.slice(1),
        hex: palette[(c.variants.length + i) % palette.length],
        fileVariant: name,
        ...cloneDefaultVariantSettings(),
      }));
      return { ...c, variants: [...c.variants, ...added] };
    });
    showToast(
      `Added ${unmappedFileVariants.length} variant${unmappedFileVariants.length === 1 ? '' : 's'} from the 3D file`
    );
  };

  // The default variant is not a separate asset — it IS the base model. Its
  // hard-coded "c1" id is shared by every model, so its 3D file must be stored
  // under the (unique) model id, never the variant id.
  const isDefaultVariantRow = v.id === 'c1' || v.id === 'default' || v.id === config.variants[0]?.id;
  const modelFileKey = isDefaultVariantRow ? modelId : v.id;

  const currentImage = v.customImage || v.thumbnail || v.image;

  const shade = (hex: string, a: number) => {
    try {
      const n = parseInt(hex.replace('#', ''), 16);
      const f = (c: number) => Math.max(0, Math.min(255, c + a)).toString(16).padStart(2, '0');
      return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
    } catch {
      return hex;
    }
  };

  const handleCapture3DSnapshot = async () => {
    try {
      const mv = document.getElementById('mv') as any;
      if (!mv) {
        showToast('Could not find 3D viewer');
        return;
      }

      showToast('Capturing snapshot...');
      const processedUrl = await captureCleanModelSnapshot(mv);
      if (processedUrl) {
        onUpdateConfig((c) => ({
          ...c,
          variants: c.variants.map((item) =>
            item.id === v.id
              ? {
                  ...item,
                  thumbnail: processedUrl,
                  customImage: processedUrl,
                  image: processedUrl,
                }
              : item
          ),
        }));

        if (isDefaultVariantRow && modelId) {
          updateModel(modelId, (prev) => ({
            ...prev,
            thumbnail: processedUrl,
            customImage: processedUrl,
          }));
        }

        showToast(`Saved snapshot for variant "${v.label}"`);
        return;
      }
      showToast('Could not capture snapshot from 3D view');
    } catch (err) {
      console.warn('Snapshot capture error:', err);
      showToast('Error capturing snapshot');
    }
  };

  const handleImageUpload = (file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WebP, SVG)');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        // Compose image onto solid white background
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(img.naturalWidth || 800, 400);
        canvas.height = Math.max(img.naturalHeight || 800, 400);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const finalUrl = canvas.toDataURL('image/png', 0.95);

          onUpdateConfig((c) => ({
            ...c,
            variants: c.variants.map((item) =>
              item.id === v.id
                ? {
                  ...item,
                  thumbnail: finalUrl,
                  customImage: finalUrl,
                  image: finalUrl,
                }
                : item
            ),
          }));
          showToast(`Saved image for variant "${v.label}"`);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteImage = () => {
    onUpdateConfig((c) => ({
      ...c,
      variants: c.variants.map((item) =>
        item.id === v.id
          ? {
            ...item,
            thumbnail: undefined,
            customImage: undefined,
            image: undefined,
          }
          : item
      ),
    }));
    showToast(`Removed image from variant "${v.label}"`);
  };

  const handleVariantFileUpload = async (file: File) => {
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      showToast('Please select a .glb or .gltf 3D file');
      return;
    }
    const tooLarge = uploadTooLargeMessage(file, uploadLimitMb);
    if (tooLarge) {
      showToast(tooLarge);
      return;
    }

    // Upgrade any material that only defines the archived
    // KHR_materials_pbrSpecularGlossiness extension (unsupported by current
    // model-viewer/three.js — renders flat white) to standard
    // pbrMetallicRoughness before the variant is previewed.
    let fileForUpload: File | Blob = file;
    try {
      const { blob, converted } = await convertGltfPbrIfNeeded(file);
      if (converted) fileForUpload = blob;
    } catch (err) {
      console.warn('gltfPbrConverter: skipping conversion, using original file:', err);
    }

    const src = URL.createObjectURL(fileForUpload);
    const mb = file.size / (1024 * 1024);

    // Register the live blob URL immediately so Stage.tsx's resolvedSrc
    // effect can find it in the live cache without waiting for IndexedDB.
    registerLiveBlob(v.id, src);
    registerLiveBlob(src, src);

    saveModelFile(modelFileKey, fileForUpload);

    const rawName = file.name.replace(/\.[^/.]+$/, '');

    onUpdateConfig((c) => ({
      ...c,
      activeVariant: v.id,
      variants: c.variants.map((item) =>
        item.id === v.id
          ? {
            ...item,
            src,
            fileName: file.name,
            mb,
            thumbnail: undefined,
            image: undefined,
            customImage: undefined,
            label:
              isDefaultVariantRow || /^Variant \d+$/.test(item.label || '') || item.label === 'Default' || !item.label
                ? rawName
                : item.label,
          }
          : item
      ),
    }));

    // Replacing the default variant's model IS replacing the base model.
    if (isDefaultVariantRow && modelId) {
      updateModel(modelId, (prev) => ({
        ...prev,
        name: prev.name === 'Untitled' || prev.name === 'Untitled Model' || !prev.src ? rawName : prev.name,
        src,
        mb,
        thumbnail: undefined,
        customImage: undefined,
      }));
    }

    showToast(`3D model uploaded for variant ${v.label}`);
  };

  // Removing a variant's 3D model also clears its picture, and its name and
  // swatch go back to the defaults. For the first variant this deletes the main
  // model (which resets that row the same way).
  const handleRemoveVariantModel = () => {
    if (isDefaultVariantRow && onDeleteMainModel) {
      onDeleteMainModel();
      return;
    }
    deleteModelFile(modelFileKey);
    const rowIndex = config.variants.findIndex((item) => item.id === v.id);
    onUpdateConfig((c) => ({
      ...c,
      variants: c.variants.map((item) =>
        item.id === v.id
          ? {
            ...item,
            src: undefined,
            fileName: undefined,
            mb: undefined,
            fileVariant: null,
            label: rowIndex === 0 ? 'Default' : `Variant ${rowIndex + 1}`,
            hex: '#E8E3D7',
            thumbnail: undefined,
            image: undefined,
            customImage: undefined,
          }
          : item
      ),
    }));
    showToast('3D model removed from the variant');
  };

  return (
    <div>
      <div className="rp-h">
        <div className="ic">
          <PaletteIcon size={14} />
        </div>
        <div>
          <h3>Color Variants</h3>
          <div className="t">Variant Settings</div>
        </div>
      </div>

      <div className="rp-b">
        {/* Looks built into the 3D file */}
        {fileVariants.length > 0 && (
          <div className="grp">
            <div className="gh">From the 3D file</div>
            <label
              htmlFor="variant-file-look"
              style={{ display: 'block', fontSize: '11px', color: 'var(--ink-2)', marginBottom: '6px' }}
            >
              This file has {fileVariants.length} built-in look{fileVariants.length === 1 ? '' : 's'}. Show for this variant:
            </label>
            <select
              id="variant-file-look"
              style={{ width: '100%', marginBottom: '8px' }}
              value={v.fileVariant || ''}
              onChange={(e) => handleSetFileVariant(e.target.value)}
            >
              <option value="">File default</option>
              {fileVariants.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            {unmappedFileVariants.length > 0 && (
              <button
                type="button"
                className="btn btn-sec"
                style={{ width: '100%' }}
                onClick={handleImportFileVariants}
              >
                Add {unmappedFileVariants.length} variant{unmappedFileVariants.length === 1 ? '' : 's'} from file
              </button>
            )}
          </div>
        )}

        {/* Variant Visual Preview & Image Management */}
        <div className="grp">
          <div className="gh" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Preview</span>
            {currentImage && (
              <span style={{ fontSize: '10px', color: 'var(--blue, #3b82f6)', fontWeight: 600 }}>
                ✓  
              </span>
            )}
          </div>

          {currentImage ? (
            <div style={{ marginBottom: '12px' }}>
              {/* Clickable Image Preview with Clean White Background */}
              <div
                onClick={() => setShowImageModal(true)}
                style={{
                  height: '115px',
                  borderRadius: 'var(--r-sm, 8px)',
                  position: 'relative',
                  overflow: 'hidden',
                  background: '#ffffff',
                  border: '1px solid var(--line, rgba(0,0,0,0.12))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  transition: 'background 0.2s ease, transform 0.15s ease',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                }}
                title="Click to view full image in detail"
              >
                <img
                  src={currentImage}
                  alt={v.label}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                  }}
                />

                {/* View Overlay Hover Cue */}
                <div
                  style={{
                    position: 'absolute',
                    top: '6px',
                    right: '6px',
                    background: 'rgba(0,0,0,0.5)',
                    color: '#fff',
                    borderRadius: '4px',
                    padding: '2px 5px',
                    fontSize: '9.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px',
                  }}
                >
                  <FullscreenIcon size={10} />
                  <span>Click to view</span>
                </div>

                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    padding: '4px 8px',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: 600,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                </div>
              </div>

              {/* Action Buttons for Existing Image: Edit, Snapshot, Delete */}
              <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                <button
                  className="btn btn-sec"
                  style={{ flex: 1, fontSize: '11px', height: '28px', justifyContent: 'center', gap: '5px' }}
                  onClick={() => imageInputRef.current?.click()}
                  title="Upload Image"
                >
                  <ImageIcon size={12} />
                  <span>Upload</span>
                </button>

                <button
                  className="btn btn-sec"
                  style={{ fontSize: '11px', height: '28px', justifyContent: 'center', gap: '5px' }}
                  onClick={handleCapture3DSnapshot}
                  title="Capture"
                >
                  <LucideCamera size={12} />
                  <span>Snap</span>
                </button>

                <button
                  className="btn btn-gh"
                  style={{ fontSize: '11px', height: '28px', color: 'var(--red, #e74c3c)', padding: '0 8px' }}
                  onClick={handleDeleteImage}
                  title="Delete image and revert to color swatch"
                >
                  <TrashIcon size={13} />
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  height: '80px',
                  borderRadius: 'var(--r-sm, 8px)',
                  marginBottom: '8px',
                  background: `linear-gradient(140deg, ${v.hex || '#ffff'}, ${shade(v.hex || '#ffff', 40)} 52%, ${v.hex || '#ffff'})`,
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: '8px',
                  color: '#fff',
                  fontSize: '11px',
                  fontWeight: 600,
                  textShadow: '0 1px 3px rgba(0,0,0,0.5)',
                }}
              >
                {v.label} {config.activeVariant === v.id ? '(Active)' : ''}
              </div>

              {/* Buttons to Add Image */}
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  className="btn btn-sec"
                  style={{ flex: 1, fontSize: '11px', height: '28px', justifyContent: 'center', gap: '5px' }}
                  onClick={() => imageInputRef.current?.click()}
                  title="Upload Image"
                >
                  <ImageIcon size={12} />
                  <span>Upload</span>
                </button>

                <button
                  className="btn btn-sec"
                  style={{ flex: 1, fontSize: '11px', height: '28px', justifyContent: 'center', gap: '5px' }}
                  onClick={handleCapture3DSnapshot}
                  title="Capture snap"
                >
                  <LucideCamera size={12} />
                  <span>Snap</span>
                </button>
              </div>
            </div>
          )}

          {/* Hidden Image File Picker */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImageUpload(file);
              e.target.value = '';
            }}
          />

          <div className="field" style={{ marginTop: '12px' }}>
            <label style={{ fontSize: '12px', fontWeight: 500, display: 'block', marginBottom: '5px' }}>
              Variant Name
            </label>
            <input
              type="text"
              value={v.label}
              onChange={(e) =>
                onUpdateConfig((c) => ({
                  ...c,
                  variants: c.variants.map((item) =>
                    item.id === v.id ? { ...item, label: e.target.value } : item
                  ),
                }))
              }
            />
          </div>

          <div className="field" style={{ marginTop: '12px' }}>
            <label style={{ fontSize: '12px', fontWeight: 500, display: 'block', marginBottom: '5px' }}>
              Swatch Color
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="color"
                value={v.hex.startsWith('#') ? v.hex : '#ffffffff'}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  border: '1px solid var(--line)',
                  padding: '1px',
                  cursor: 'pointer',
                  background: 'none',
                }}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    variants: c.variants.map((item) =>
                      item.id === v.id ? { ...item, hex: e.target.value } : item
                    ),
                  }))
                }
              />
              <input
                type="text"
                value={v.hex}
                style={{ flex: 1 }}
                onChange={(e) =>
                  onUpdateConfig((c) => ({
                    ...c,
                    variants: c.variants.map((item) =>
                      item.id === v.id ? { ...item, hex: e.target.value } : item
                    ),
                  }))
                }
              />
            </div>
          </div>
        </div>

        {/* 3D Model Attachment for Variant */}
        {/* <div className="grp">
          <div className="gh">Variant 3D Model Asset</div>

          {v.src ? (
            <div
              style={{
                background: 'var(--paper-2, #f5f4f0)',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--line, rgba(0,0,0,0.08))',
                marginBottom: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <BoxIcon size={14} style={{ color: 'var(--blue, #3b82f6)' }} />
                <span style={{ fontSize: '10px', fontWeight: 600, wordBreak: 'break-all' }}>
                  {v.fileName || `${v.label}.glb`}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--ink-3, #99958a)' }}>
                Size · {v.mb ? `${v.mb.toFixed(1)} MB` : 'Attached'}
              </div>

              <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                <button
                  className="btn btn-sec"
                  style={{ flex: 1, fontSize: '11px', height: '26px', justifyContent: 'center' }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Replace
                </button>
                <button
                  className="btn btn-gh"
                  style={{ fontSize: '11px', height: '26px', color: 'var(--red, #e74c3c)' }}
                  onClick={handleRemoveVariantModel}
                  title="Remove custom 3D model"
                >
                  <CloseIcon size={13} />
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: '10px' }}>
              <p style={{ fontSize: '12px', color: 'var(--ink-2, #6b6860)', marginBottom: '8px', lineHeight: 1.4 }}>
                Optionally upload a separate 3D geometry file (.glb) for this specific variant:
              </p>
              <button
                className="btn btn-sec"
                style={{ width: '100%', gap: '6px', justifyContent: 'center' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={14} />
                <span>Upload 3D Model (.glb)</span>
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleVariantFileUpload(file);
              e.target.value = '';
            }}
          />

          <button
            className="btn btn-pri"
            style={{ width: '100%', marginTop: '6px', height: '32px', fontSize: '12px' }}
            onClick={() => {
              onUpdateConfig((c) => ({
                ...c,
                activeVariant: v.id,
              }));
              showToast(`Switched active variant to ${v.label}`);
            }}
          >
            {config.activeVariant === v.id ? 'Active Variant' : 'Select This Variant'}
          </button>

          {!isDefaultVariantRow && (
            <button
              className="btn btn-gh"
              style={{ width: '100%', marginTop: '6px', color: 'var(--red)' }}
              onClick={() => onDeleteVariant(v.id)}
            >
              Delete variant
            </button>
          )}
        </div> */}
      </div>

      {/* Full Resolution Image Lightbox Modal */}
      {showImageModal && currentImage && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            background: 'rgba(0,0,0,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(6px)',
            padding: '24px',
          }}
          onClick={() => setShowImageModal(false)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              maxWidth: '560px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderBottom: '1px solid rgba(0,0,0,0.08)',
              }}
            >
              <div>
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>{v.label}</h4>
                <div style={{ fontSize: '11px', color: 'var(--ink-3)', marginTop: '2px' }}>
                  Swatch Color: <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{v.hex}</span>
                </div>
              </div>
              <button
                className="btn btn-gh"
                style={{ width: '28px', height: '28px', padding: 0, borderRadius: '50%', justifyContent: 'center' }}
                onClick={() => setShowImageModal(false)}
              >
                <CloseIcon size={14} />
              </button>
            </div>

            {/* Display on clean white background */}
            <div
              style={{
                width: '100%',
                height: '340px',
                background: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '20px',
              }}
            >
              <img
                src={currentImage}
                alt={v.label}
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain',
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
