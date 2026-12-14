import React, { useState } from 'react';
import { formatModelSize } from '../../utils/formatSize';
import { ModelViewerCard } from '../common/ModelViewerCard';
import { useStore } from '../../state/store';
import { ViewModeToggle, useCollectionViewMode } from '../common/ViewModeToggle';
import { ModelRowThumbnail, ModelRowActions } from './ProjectDetailView';
import { formatLastWorked } from '../../utils/dateFormat';
import { ClockIcon, FolderIcon } from '../icons';

interface AllModelsViewProps {
  searchQuery: string;
  onOpenModel: (modelId: string) => void;
  onPreviewModel: (modelId: string) => void;
}

export const getStatusChip = (status: string) => {
  switch (status) {
    case 'published':
      return (
        <span className="chip ok">
          <span className="dot" /> Live
        </span>
      );
    case 'warn':
      return (
        <span className="chip warn">
          <span className="dot" /> Warning
        </span>
      );
    default:
      return (
        <span className="chip">
          <span className="dot" /> Draft
        </span>
      );
  }
};

export const AllModelsView: React.FC<AllModelsViewProps> = ({
  searchQuery,
  onOpenModel,
  onPreviewModel,
}) => {
  const { getAllModels, projects } = useStore();
  const [viewMode, setViewMode] = useCollectionViewMode();
  const models = getAllModels();

  const filtered = models.filter((m) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return m.name.toLowerCase().includes(q) || (m.pname && m.pname.toLowerCase().includes(q));
  });

  return (
    <div>
      <div className="phead" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div>
          <h1>All models</h1>
          <div className="sub">
            {models.length} across {projects.length} projects
          </div>
        </div>
        <ViewModeToggle value={viewMode} onChange={setViewMode} />
      </div>

      {filtered.length > 0 ? (
        viewMode === 'grid' ? (
          <div className="grid g4">
            {filtered.map((m, i) => (
              <ModelViewerCard
                key={m.id}
                index={i}
                model={m}
                onOpen={onOpenModel}
                onPreview={onPreviewModel}
              />
            ))}
          </div>
        ) : viewMode === 'table' ? (
          <div className="card" style={{ padding: 0, overflow: 'hidden', border: '1px solid var(--line)' }}>
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '56px', textAlign: 'center' }}>Preview</th>
                    <th>Model Name</th>
                    <th style={{ width: '160px' }}>Project</th>
                    <th style={{ width: '120px' }}>Status</th>
                    <th style={{ width: '90px' }}>Size</th>
                    <th style={{ width: '210px' }}>Last Worked</th>
                    <th style={{ width: '170px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => (
                    <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => onOpenModel(m.id)}>
                      <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                        <ModelRowThumbnail model={m} />
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--ink)' }}>{m.name}</div>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{m.pname || '—'}</span>
                      </td>
                      <td>{getStatusChip(m.status)}</td>
                      <td>
                        <span className="mono" style={{ fontSize: '12px' }}>{formatModelSize(m.mb)}</span>
                      </td>
                      <td>
                        <div style={{ fontSize: '12px', color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <ClockIcon size={12} style={{ opacity: 0.6, flexShrink: 0 }} />
                          <span>{formatLastWorked(m.updated)}</span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <ModelRowActions
                          model={m}
                          onOpen={() => onOpenModel(m.id)}
                          onPreview={() => onPreviewModel(m.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="detail-list">
            {filtered.map((m) => (
              <div key={m.id} className="detail-row" onClick={() => onOpenModel(m.id)}>
                <div className="detail-row__thumb">
                  <ModelRowThumbnail model={m} />
                </div>
                <div className="detail-row__body">
                  <div className="detail-row__title">{m.name}</div>
                  <div className="detail-row__meta">
                    {getStatusChip(m.status)}
                    {m.pname && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <FolderIcon size={12} />
                        {m.pname}
                      </span>
                    )}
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
        )
      ) : (
        <div className="empty">
          <h3>No models found</h3>
          <p>Try searching for a different keyword or upload a new model into a project.</p>
        </div>
      )}
    </div>
  );
};
