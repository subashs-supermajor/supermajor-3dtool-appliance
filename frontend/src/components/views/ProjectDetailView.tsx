import React, { useState, useRef, useEffect } from 'react';
import { formatModelSize } from '../../utils/formatSize';
import { ModelViewerCard } from '../common/ModelViewerCard';
import {
  UploadIcon,
  TrashIcon,
  EditIcon,
  GridIcon,
  TableIcon,
  MoreDotsIcon,
  EyeIcon,
  ArchiveIcon,
  CloseIcon,
  BoxIcon,
  ClockIcon,
} from '../icons';
import { Menu } from '../common/Menu';
import { useStore } from '../../state/store';
import { ConfirmDeleteModal } from '../modals/ConfirmDeleteModal';
import { formatLastWorked, getProjectLastWorked } from '../../utils/dateFormat';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { ModelItem } from '../../types';
import { getDefaultProjectModelSrc } from '../../utils/modelFallback';
import { CardModel } from '../common/CardModel';
import { ViewModeToggle, useCollectionViewMode } from '../common/ViewModeToggle';

interface ProjectDetailViewProps {
  projectId: string;
  searchQuery: string;
  onOpenModel: (modelId: string) => void;
  onPreviewModel: (modelId: string) => void;
  onOpenUpload: (projectId: string) => void;
  onOpenRenameProject?: (project: any) => void;
  onNavigateHome?: () => void;
}

export const ModelRowThumbnail: React.FC<{ model: ModelItem }> = ({ model }) => {
  const hasImportedModel = Boolean(model.src && model.src.trim() !== '');
  const [src, setSrc] = useState<string>(() => {
    if (!hasImportedModel) return '';
    if (model.src && !model.src.startsWith('blob:')) return model.src;
    if (isLiveBlobUrl(model.src)) return model.src;
    return '';
  });

  useEffect(() => {
    let isCancelled = false;
    const resolve = async () => {
      if (!hasImportedModel) {
        if (!isCancelled) setSrc('');
        return;
      }
      if (model.src && (!model.src.startsWith('blob:') || isLiveBlobUrl(model.src))) {
        if (!isCancelled) setSrc(model.src);
        return;
      }
      if (model.id) {
        const liveUrl = await getOrRestoreLiveBlobUrl(model.id);
        if (liveUrl && !isCancelled) {
          setSrc(liveUrl);
          return;
        }
      }
      if (!isCancelled) {
        setSrc(getDefaultProjectModelSrc(model.pname, model.name));
      }
    };
    resolve();
    return () => {
      isCancelled = true;
    };
  }, [hasImportedModel, model.src, model.id, model.pname, model.name]);

  const finalSrc = hasImportedModel ? (src || getDefaultProjectModelSrc(model.pname, model.name)) : '';

  return (
    <div
      style={{
        width: '42px',
        height: '42px',
        borderRadius: '6px',
        background: 'var(--sunken)',
        overflow: 'hidden',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: '1px solid var(--line)',
        flexShrink: 0,
      }}
    >
      {finalSrc && (model.customImage || model.thumbnail) ? (
        <img
          src={model.customImage || model.thumbnail}
          alt={model.name}
          draggable={false}
          style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
        />
      ) : finalSrc ? (
        <CardModel compact
            viewerProps={{
              src: finalSrc,
              'camera-orbit': '28deg 74deg 115%',
              'camera-target': 'auto auto auto',
              'environment-image': 'neutral',
              exposure: '1',
              'interaction-prompt': 'none',
              loading: 'lazy',
              'disable-zoom': true,
              'disable-pan': true,
              style: { width: '100%', height: '100%', pointerEvents: 'none' },
              alt: model.name,
            }}
          />
      ) : (
        <BoxIcon size={18} style={{ color: 'var(--ink-3)' }} />
      )}
    </div>
  );
};

export const ModelRowActions: React.FC<{
  model: ModelItem;
  onOpen: () => void;
  onPreview: () => void;
}> = ({ model, onOpen, onPreview }) => {
  const { duplicateModel, archiveModel, moveModelToBin } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  const items = [
    {
      text: 'Open in editor',
      run: onOpen,
    },
    {
      text: 'Preview',
      icon: <EyeIcon size={14} />,
      run: onPreview,
    },
    {
      text: 'Duplicate',
      run: () => duplicateModel(model.id),
    },
    { sep: true },
    {
      text: 'Archive',
      icon: <ArchiveIcon size={14} />,
      run: () => archiveModel(model.id),
    },
    {
      text: 'Move to Recycle bin',
      icon: <CloseIcon size={14} />,
      danger: true,
      run: () => moveModelToBin(model.id),
    },
  ];

  return (
    <div
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        className="btn btn-sec"
        style={{ height: '28px', fontSize: '11.5px', padding: '0 10px' }}
        onClick={onOpen}
        title="Open in 3D editor"
      >
        Edit
      </button>
      <button
        className="btn btn-sec"
        style={{ height: '28px', width: '28px', padding: 0, justifyContent: 'center' }}
        onClick={onPreview}
        title="Preview model"
      >
        <EyeIcon size={13} />
      </button>
      <button
        ref={btnRef}
        className="btn btn-gh"
        style={{ height: '28px', width: '28px', padding: 0, justifyContent: 'center' }}
        onClick={() => setMenuOpen(true)}
        title="More actions"
      >
        <MoreDotsIcon size={14} />
      </button>
      <Menu
        isOpen={menuOpen}
        anchorEl={btnRef.current}
        items={items}
        align="right"
        onClose={() => setMenuOpen(false)}
      />
    </div>
  );
};

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  projectId,
  searchQuery,
  onOpenModel,
  onPreviewModel,
  onOpenUpload,
  onOpenRenameProject,
  onNavigateHome,
}) => {
  const { projects, budgets, deleteProject, archiveProject, findProject } = useStore();
  const project = projects.find((p) => p.id === projectId) || (findProject ? findProject(projectId) : null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const [viewMode, setViewMode] = useCollectionViewMode();

  if (!project) {
    return (
      <div className="empty">
        <h3>Project not found</h3>
      </div>
    );
  }

  const budget = budgets[project.cat] || 60000;
  const filteredModels = project.models.filter((m) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return m.name.toLowerCase().includes(q);
  });

  const handleDeleteConfirmed = () => {
    deleteProject(project.id);
    if (onNavigateHome) {
      onNavigateHome();
    }
  };

  const projectMenuItems = [
    {
      text: 'Rename project',
      icon: <EditIcon size={14} />,
      run: () => onOpenRenameProject?.(project),
    },
    {
      text: 'Upload model',
      icon: <UploadIcon size={14} />,
      run: () => onOpenUpload(project.id),
    },
    {
      text: 'Archive project',
      icon: <ArchiveIcon size={14} />,
      run: () => {
        archiveProject(project.id);
        onNavigateHome();
      },
    },
    { sep: true },
    {
      text: 'Delete project',
      icon: <TrashIcon size={14} />,
      danger: true,
      run: () => setIsDeleteModalOpen(true),
    },
  ];

  const getStatusChip = (status: string) => {
    switch (status) {
      case 'published':
        return (
          <span className="chip live">
            <span className="dot" />
            Published
          </span>
        );
      case 'processing':
        return (
          <span className="chip proc">
            <span className="dot" />
            Processing
          </span>
        );
      default:
        return (
          <span className="chip">
            <span className="dot" />
            Draft
          </span>
        );
    }
  };

  return (
    <div>
      <div className="phead" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1>{project.name}</h1>
          <div className="sub">
            {project.desc} · {project.cat} budget, {budget.toLocaleString()} triangles · Last worked: {getProjectLastWorked(project)}
          </div>
        </div>

        {/* View Mode Toggle: Grid view, Table view, and Detail view */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ViewModeToggle value={viewMode} onChange={setViewMode} />

          {/* Project Options Menu Button */}
          <button
            ref={menuBtnRef}
            className="btn btn-sec"
            style={{
              height: '32px',
              width: '32px',
              padding: 0,
              justifyContent: 'center',
            }}
            onClick={() => setProjectMenuOpen(true)}
            title="Project options"
          >
            <MoreDotsIcon size={15} />
          </button>
        </div>
      </div>

      {project.models.length > 0 ? (
        viewMode === 'grid' ? (
          <div className="grid g4">
            {filteredModels.map((m, i) => (
              <ModelViewerCard
                key={m.id}
                index={i}
                model={m}
                onOpen={onOpenModel}
                onPreview={onPreviewModel}
              />
            ))}

            <button className="newcard" onClick={() => onOpenUpload(project.id)}>
              <div className="ic">
                <UploadIcon size={16} />
              </div>
              <div style={{ fontSize: '13px', fontWeight: 500 }}>Upload model</div>
              <div style={{ fontSize: '11px', color: 'var(--ink-3)', marginTop: '3px' }}>
                GLB or glTF
              </div>
            </button>
          </div>
        ) : viewMode === 'detail' ? (
          <div className="detail-list">
            {filteredModels.map((m) => (
              <div
                key={m.id}
                className="detail-row"
                onClick={() => onOpenModel(m.id)}
              >
                <div className="detail-row__thumb">
                  <ModelRowThumbnail model={m} />
                </div>
                <div className="detail-row__body">
                  <div className="detail-row__title">{m.name}</div>
                  <div className="detail-row__meta">
                    {getStatusChip(m.status)}
                    <span className="mono">{formatModelSize(m.mb)}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <ClockIcon size={12} />
                      {formatLastWorked(m.updated)}
                    </span>
                  </div>
                </div>
                <div className="detail-row__actions" onClick={(e) => e.stopPropagation()}>
                  <ModelRowActions
                    model={m}
                    onOpen={() => onOpenModel(m.id)}
                    onPreview={() => onPreviewModel(m.id)}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card" style={{ padding: 0, overflow: 'hidden', border: '1px solid var(--line)' }}>
            <div
              style={{
                padding: '12px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--line)',
                background: 'var(--paper)',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink)' }}>
                Models ({filteredModels.length})
              </div>
              <button
                className="btn btn-pri"
                style={{ fontSize: '12px', height: '30px' }}
                onClick={() => onOpenUpload(project.id)}
              >
                <UploadIcon size={13} />
                <span>Upload model</span>
              </button>
            </div>

            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '56px', textAlign: 'center' }}>Preview</th>
                    <th>Model Name</th>
                    <th style={{ width: '130px' }}>Status</th>
                    <th style={{ width: '100px' }}>Size</th>
                    <th style={{ width: '220px' }}>Last Worked</th>
                    <th style={{ width: '170px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredModels.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--ink-3)' }}>
                        <BoxIcon size={24} style={{ opacity: 0.4, marginBottom: '6px' }} />
                        <div style={{ fontSize: '13px', fontWeight: 500 }}>No models found matching "{searchQuery}"</div>
                      </td>
                    </tr>
                  ) : (
                    filteredModels.map((m) => (
                      <tr
                        key={m.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => onOpenModel(m.id)}
                      >
                        {/* 3D Preview Thumbnail */}
                        <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <ModelRowThumbnail model={m} />
                        </td>

                        {/* Model Name */}
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--ink)' }} title={m.name}>
                            {m.name}
                          </div>
                        </td>

                        {/* Status Badge */}
                        <td>{getStatusChip(m.status)}</td>

                        {/* File Size */}
                        <td>
                          <span className="mono" style={{ fontSize: '12px' }}>
                            {formatModelSize(m.mb)}
                          </span>
                        </td>

                        {/* Last Worked Date & Time */}
                        <td>
                          <div style={{ fontSize: '12px', color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <ClockIcon size={12} style={{ opacity: 0.6, flexShrink: 0 }} />
                            <span>{formatLastWorked(m.updated)}</span>
                          </div>
                        </td>

                        {/* Row Actions */}
                        <td style={{ textAlign: 'right' }}>
                          <ModelRowActions
                            model={m}
                            onOpen={() => onOpenModel(m.id)}
                            onPreview={() => onPreviewModel(m.id)}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="empty">
          <h3>No models yet</h3>
          <p>
            Upload a GLB to start. It's checked against the {project.cat.toLowerCase()} budget before it can be published.
          </p>
          <button className="btn btn-pri btn-lg" onClick={() => onOpenUpload(project.id)}>
            Upload your first model
          </button>
        </div>
      )}

      {/* Project Options Dropdown Menu */}
      <Menu
        isOpen={projectMenuOpen}
        anchorEl={menuBtnRef.current}
        items={projectMenuItems}
        align="right"
        onClose={() => setProjectMenuOpen(false)}
      />

      {/* Confirmation Modal for Project Deletion */}
      <ConfirmDeleteModal
        isOpen={isDeleteModalOpen}
        title="Delete project"
        itemName={project.name}
        itemType="project"
        message={
          <>
            <strong style={{ color: 'var(--ink)' }}>"{project.name}"</strong> and its models will move to the Recycle bin
            for 30 days. You can restore them from there until then.
          </>
        }
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleDeleteConfirmed}
      />
    </div>
  );
};
