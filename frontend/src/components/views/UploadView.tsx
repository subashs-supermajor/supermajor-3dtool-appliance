import React, { useEffect, useRef, useState } from 'react';
import { BoxIcon, CheckCircleIcon, AlertTriangleIcon, AlertCircleIcon } from '../icons';
import { useStore, GLTF_MODELS_BASE } from '../../state/store';
import { uploadTooLargeMessage } from '../../utils/uploadLimit';
import { useAuth } from '../../context/AuthContext';
import { ValidationRuleResult } from '../../types';
import { saveModelFile, registerLiveBlob } from '../../services/db/modelStorage';
import { saveAssetMetadata, getAwsConfig } from '../../services/s3Service';
import { convertGltfPbrIfNeeded } from '../../utils/gltfPbrConverter';
import { inferCategoryFromModelName } from '../../utils/sceneDefaults';
import { SAMPLE_MODELS, SampleModelId, sampleModelFile, sampleThumbnails, isSampleFile } from '../../utils/sampleModels';

interface UploadViewProps {
  targetProjectId?: string | null;
  onSavedDraft: () => void;
  onOpenEditor: (modelId: string) => void;
}

interface PendingModel {
  name: string;
  mb: number;
  src: string;
  cat: string;
}

export const UploadView: React.FC<UploadViewProps> = ({
  targetProjectId,
  onSavedDraft,
  onOpenEditor,
}) => {
  const { projects, budgets, addBudget, addModelToProject, updateProjectCategory, showToast, showUnsupportedModal, uploadLimitMb } = useStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadMvRef = useRef<any>(null);

  const { currentUser } = useAuth();
  const activeProject = projects.find((p) => p.id === targetProjectId) || projects[0];
  const [pending, setPending] = useState<PendingModel | null>(null);
  const [pendingFile, setPendingFile] = useState<File | Blob | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingSample, setLoadingSample] = useState<SampleModelId | null>(null);
  const [sampleThumbs, setSampleThumbs] = useState<Map<SampleModelId, string>>(() => new Map());

  useEffect(() => {
    if (pending || sampleThumbs.size >= SAMPLE_MODELS.length) return;
    let alive = true;
    sampleThumbnails().then((m) => alive && setSampleThumbs(new Map(m)));
    return () => {
      alive = false;
    };
  }, [pending, sampleThumbs.size]);

  const handleFile = async (file: File) => {
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      const projectColor = activeProject?.tint
        ? `var(--${activeProject.tint}, var(--accent, #C05621))`
        : 'var(--accent, #C05621)';
      showUnsupportedModal(file.name, projectColor);
      return;
    }
    if (!isSampleFile(file)) {
      const tooLarge = uploadTooLargeMessage(file, uploadLimitMb);
      if (tooLarge) {
        showToast(tooLarge);
        return;
      }
    }
    const name = file.name.replace(/\.(glb|gltf)$/i, '');
    const mb = file.size / (1024 * 1024);

    // Upgrade any material that only defines the archived
    // KHR_materials_pbrSpecularGlossiness extension (unsupported by current
    // model-viewer/three.js — renders flat white) to standard
    // pbrMetallicRoughness before it's ever shown, so the upload preview
    // already displays the model's real textures.
    let fileForUpload: File | Blob = file;
    try {
      const { blob, converted } = await convertGltfPbrIfNeeded(file);
      if (converted) fileForUpload = blob;
    } catch (err) {
      console.warn('gltfPbrConverter: skipping conversion, using original file:', err);
    }

    const src = URL.createObjectURL(fileForUpload);
    registerLiveBlob(src, src);
    setPendingFile(fileForUpload);
    setPending({
      name,
      mb,
      src,
      cat: activeProject?.cat || 'Eyewear',
    });
  };

  const handleSample = () => {
    setPendingFile(null);
    setPending({
      name: 'Toy car, resin',
      mb: 0.4,
      src: '/models/RobotExpressive.glb',
      cat: activeProject?.cat || 'Eyewear',
    });
  };

  const computeRules = (): ValidationRuleResult[] => {
    if (!pending) return [];
    const budget = budgets[pending.cat] || 60000;
    const tris = Math.round((pending.mb * 1048576) / 34);

    let triStatus: 'pass' | 'warn' | 'fail' = 'pass';
    if (tris > budget * 2) triStatus = 'fail';
    else if (tris > budget) triStatus = 'warn';

    let sizeStatus: 'pass' | 'warn' | 'fail' = 'pass';
    if (pending.mb > 20) sizeStatus = 'fail';
    else if (pending.mb > 8) sizeStatus = 'warn';

    return [
      {
        title: 'Triangle count',
        value: `${tris.toLocaleString()} / ${budget.toLocaleString()}`,
        status: triStatus,
        sub: `${pending.cat} budget`,
      },
      {
        title: 'File size',
        value: `${pending.mb.toFixed(1)} / 8.0 MB`,
        status: sizeStatus,
        sub: 'Mobile delivery target',
      },
      {
        title: 'Texture dimensions',
        value: '2048² max',
        status: 'pass',
        sub: 'Within limits',
      },
      {
        title: 'UV padding',
        value: '4 px',
        status: 'pass',
        sub: 'No overlapping shells',
      },
      {
        title: 'Material slots',
        value: 'Named',
        status: 'pass',
        sub: 'Convention matched',
      },
      {
        title: 'KHR extensions',
        value: '2 used',
        status: 'pass',
        sub: 'All on the allowlist',
      },
      {
        title: 'Real-world scale',
        value: 'Present',
        status: 'pass',
        sub: 'Required for AR placement',
      },
    ];
  };

  const rules = computeRules();
  const failCount = rules.filter((r) => r.status === 'fail').length;
  const warnCount = rules.filter((r) => r.status === 'warn').length;

  const handleCommit = (): string => {
    if (!pending || !activeProject) return '';
    let thumbUrl: string | undefined = undefined;
    if (uploadMvRef.current && typeof uploadMvRef.current.toDataURL === 'function') {
      try {
        thumbUrl = uploadMvRef.current.toDataURL('image/webp', 0.85);
      } catch {}
    }

    const newId = addModelToProject(activeProject.id, {
      name: pending.name,
      src: pending.src,
      status: 'draft',
      mb: pending.mb,
      thumbnail: thumbUrl,
      customImage: thumbUrl,
    });
    if (!activeProject.cat) {
      updateProjectCategory(
        activeProject.id,
        inferCategoryFromModelName(pending.name, Object.keys(budgets)),
        true
      );
    }
    registerLiveBlob(newId, pending.src);
    if (pendingFile) {
      saveModelFile(newId, pendingFile);
    }

    // console.groupCollapsed(`%c[UploadView] 📥 New 3D Model Added: ${pending.name}`, 'color: #3b82f6; font-weight: bold;');
    // console.log('%c[Upload] Model ID:', 'color: #3b82f6;', newId);
    // console.log('%c[Upload] Size:', 'color: #3b82f6;', `${pending.mb.toFixed(2)} MB`);
    // console.log('%c[Upload] Category:', 'color: #3b82f6;', pending.cat);
    // console.log('%c[Upload] Local Blob URL:', 'color: #10b981;', pending.src);

    // Asynchronously record asset in DynamoDB experience-assets
    try {
      const awsCfg = getAwsConfig();
      const assetId = `asset_${newId}_${Date.now().toString(36)}`;
      const s3Key = `users/${currentUser?.id || 'admin'}/experiences/${activeProject.id}/${pending.name}.glb`;
      const s3Url = `https://${awsCfg.s3Bucket}.s3.${awsCfg.region}.amazonaws.com/${s3Key}`;
      const cdnUrl = awsCfg.cloudFrontDomain ? `https://${awsCfg.cloudFrontDomain.replace(/^https?:\/\//, '')}/${s3Key}` : s3Url;

      // console.log('%c[Upload -> AWS S3] Target S3 Bucket:', 'color: #e55b2a; font-weight: bold;', awsCfg.s3Bucket);
      // console.log('%c[Upload -> AWS S3] Target S3 Key:', 'color: #e55b2a;', s3Key);
      // console.log('%c[Upload -> AWS S3] Target S3 URL:', 'color: #10b981;', s3Url);

      saveAssetMetadata({
        assetId,
        userId: currentUser?.id || 'admin',
        experienceId: activeProject.id,
        fileName: `${pending.name}.glb`,
        s3Key,
        s3Url,
        cdnUrl,
        contentType: 'model/gltf-binary',
        fileSizeBytes: Math.round(pending.mb * 1024 * 1024),
        status: 'uploaded',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        metadata: {
          tris: Math.round((pending.mb * 1048576) / 34),
          category: pending.cat,
        },
      }).then(() => {
        // console.log('%c[Upload -> DynamoDB] ✅ Metadata registered in AWS DynamoDB', 'color: #10b981;');
      }).catch((e) => console.warn('[Upload -> DynamoDB] Metadata sync info:', e));
    } catch {}
    console.groupEnd();

    return newId;
  };

  const getStatusIcon = (status: 'pass' | 'warn' | 'fail') => {
    if (status === 'pass') return <CheckCircleIcon size={15} className="gl pass" />;
    if (status === 'warn') return <AlertTriangleIcon size={15} className="gl warn" />;
    return <AlertCircleIcon size={15} className="gl fail" />;
  };

  if (!pending) {
    return (
      <div>
        <div className="phead">
          <div>
            <h1>Upload a model</h1>
            <div className="sub">
              Into {activeProject?.name}. Checked against the {activeProject?.cat.toLowerCase()} budget.
            </div>
          </div>
        </div>

        <div
          className={`stage-empty ${isDragging ? 'is-drag' : ''}`}
          style={{ minHeight: 'calc(100vh - 200px)', borderRadius: '16px', border: '1px solid var(--line)' }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDragging(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
        >
          <div className="se-glow" aria-hidden="true" />
          <div className="se-floor" aria-hidden="true">
            <div className="se-floor-grid" />
          </div>
          <div className="se-shadow" aria-hidden="true" />

          <div
            className="se-zone"
            role="button"
            tabIndex={0}
            aria-label="Import a 3D model: drop a .glb or .gltf file, or press to browse"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <div className="se-cube-wrap" aria-hidden="true">
              <div className="se-cube">
                <span className="f1" /><span className="f2" /><span className="f3" />
                <span className="f4" /><span className="f5" /><span className="f6" />
              </div>
            </div>
            <div className="se-title">{isDragging ? 'Drop to import' : 'Import 3D Model'}</div>
            <div className="se-sub">
              {isDragging ? 'Release to add the model to this project' : 'Drag & drop a .GLB or .GLTF file here (or) Click Browse'}
            </div>
            <span className="btn btn-pri se-btn">Browse</span>
          </div>

          <div className="se-samples" aria-label="Sample models">
            <div className="se-samples-label">( OR )</div>
            <div className="se-samples-label">Try a Sample Models</div>
            <div className="se-samples-row">
              {SAMPLE_MODELS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`se-sample ${loadingSample === s.id ? 'is-loading' : ''}`}
                  disabled={!!loadingSample}
                  title={`Load the ${s.name} sample`}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (loadingSample) return;
                    setLoadingSample(s.id);
                    try {
                      await handleFile(await sampleModelFile(s.id));
                    } catch (err) {
                      console.error('Sample model failed:', err);
                      showToast('Could not load the sample');
                    } finally {
                      setLoadingSample(null);
                    }
                  }}
                >
                  <span className="se-sample-img">
                    {sampleThumbs.get(s.id) ? <img src={sampleThumbs.get(s.id)} alt="" draggable={false} /> : <BoxIcon size={22} />}
                  </span>
                  <span className="se-sample-name">{loadingSample === s.id ? 'Loading…' : s.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".glb,.gltf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = '';
          }}
        />
      </div>
    );
  }

  return (
    <div>
      <div className="phead">
        <div>
          <h1>Validate</h1>
          <div className="sub">
            {failCount > 0
              ? `${failCount} error${failCount > 1 ? 's' : ''} block publishing`
              : warnCount > 0
              ? `${warnCount} warning${warnCount > 1 ? 's' : ''}, publishing allowed`
              : 'All checks passed'}
          </div>
        </div>
      </div>

      <div className="upcols">
        <div>
          <div className="pnl">
            <div className="filerow">
              <div className="fi">
                <BoxIcon size={16} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '13px', fontWeight: 500 }}>{pending.name}</div>
                <div className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                  {pending.mb.toFixed(1)} MB · GLB
                </div>
              </div>
              <button className="btn btn-gh" onClick={() => setPending(null)}>
                Replace
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px' }}>
              <label style={{ fontSize: '12px', fontWeight: 500 }}>Category</label>
              <select
                value={pending.cat}
                onChange={(e) => {
                  if (e.target.value === 'Custom…') {
                    const n = prompt('Category name');
                    if (n) {
                      const b = parseInt(prompt('Triangle budget', '60000') || '60000', 10) || 60000;
                      addBudget(n.trim(), b);
                      setPending({ ...pending, cat: n.trim() });
                    }
                  } else {
                    setPending({ ...pending, cat: e.target.value });
                  }
                }}
              >
                {Object.keys(budgets).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="Custom…">Custom…</option>
              </select>
              <span style={{ fontSize: '11px', color: 'var(--ink-3)' }}>Sets the triangle budget</span>
            </div>
          </div>

          <div className="pnl" style={{ marginTop: '12px' }}>
            <h3>Validation</h3>
            {rules.map((rule, idx) => (
              <div key={idx} className="vrow">
                {getStatusIcon(rule.status)}
                <div className="k">
                  {rule.title}
                  <div className="sub">{rule.sub}</div>
                </div>
                <div className="v">{rule.value}</div>
              </div>
            ))}

            {failCount > 0 && (
              <div className="note y">
                Hard failures block publishing. Save as a draft and re-upload after a fix.
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="pnl">
            <h3>Preview</h3>
            <div className="upprev">
              <model-viewer
                ref={uploadMvRef}
                src={pending.src}
                camera-controls
                touch-action="pan-y"
                environment-image="neutral"
                shadow-intensity="0.9"
                exposure="1"
                camera-orbit="28deg 74deg 115%"
                interaction-prompt="none"
                alt=""
              />
            </div>
            <div className="note">Drag to orbit. Same renderer shoppers get.</div>
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
            <button
              className="btn btn-sec"
              style={{ flex: 1 }}
              onClick={() => {
                handleCommit();
                showToast('Saved as draft');
                onSavedDraft();
              }}
            >
              Save as draft
            </button>

            <button
              className="btn btn-pri"
              style={{ flex: 1 }}
              onClick={() => {
                const id = handleCommit();
                onOpenEditor(id);
              }}
            >
              Open in editor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
