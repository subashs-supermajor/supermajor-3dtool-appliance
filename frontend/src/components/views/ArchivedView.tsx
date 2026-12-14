import React, { useState } from 'react';
import { ModelViewerCard } from '../common/ModelViewerCard';
import { useStore } from '../../state/store';
import { CheckCircleIcon, RotateCcwIcon, RotateCwIcon, ClockIcon, FolderIcon, EyeIcon, TrashIcon } from '../icons';
import { ViewModeToggle, useCollectionViewMode } from '../common/ViewModeToggle';
import { ModelRowThumbnail } from './ProjectDetailView';
import { formatLastWorked } from '../../utils/dateFormat';
import { formatModelSize } from '../../utils/formatSize';
import { ModelItem } from '../../types';

interface ArchivedViewProps {
  onOpenModel: (modelId: string) => void;
  onPreviewModel: (modelId: string) => void;
}

export const ArchivedView: React.FC<ArchivedViewProps> = ({ onOpenModel, onPreviewModel }) => {
  const { archived, restoreModels, moveModelToBin, refreshProjects, showToast } = useStore();
  const [viewMode, setViewMode] = useCollectionViewMode();
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);

  const items = archived || [];
  const selectedList = items.filter((m) => selectedIds.has(m.id)).map((m) => m.id);
  const allSelected = items.length > 0 && selectedList.length === items.length;

  const toggleSelected = (modelId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(modelId)) next.delete(modelId);
      else next.add(modelId);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleUnarchiveSelected = () => {
    if (selectedList.length === 0) return;
    restoreModels(selectedList);
    exitSelectMode();
  };

  const checkbox = (m: ModelItem) => (
    <input
      type="checkbox"
      checked={selectedIds.has(m.id)}
      onChange={() => toggleSelected(m.id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Select ${m.name}`}
    />
  );

  const rowActions = (m: ModelItem) => (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
      <button type="button" className="btn btn-sec select-bar__btn" onClick={() => restoreModels([m.id])}>
        <RotateCcwIcon size={13} />
        <span>Unarchive</span>
      </button>
      <button type="button" className="btn btn-sec select-bar__btn" onClick={() => onPreviewModel(m.id)} title="Preview model" aria-label={`Preview ${m.name}`}>
        <EyeIcon size={13} />
      </button>
      <button type="button" className="btn btn-sec select-bar__btn bin-row__forever" onClick={() => moveModelToBin(m.id)} title="Move to Recycle bin" aria-label={`Delete ${m.name}`}>
        <TrashIcon size={13} />
      </button>
    </div>
  );

  const handleRefresh = () => {
    setIsRefreshing(true);
    refreshProjects?.();
    setTimeout(() => {
      setIsRefreshing(false);
      showToast('Archived models refreshed');
    }, 350);
  };

  return (
    <div>
      <div className="phead" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1>Archived</h1>
          <div className="sub">Models removed from projects but not deleted.</div>
        </div>

        {selectMode ? (
          <div className="select-bar" role="toolbar" aria-label="Selected archived models">
            <span className="select-bar__count" aria-live="polite">
              {selectedList.length} selected
            </span>
            <button
              type="button"
              className="btn btn-sec select-bar__btn"
              onClick={() => setSelectedIds(allSelected ? new Set() : new Set(items.map((m) => m.id)))}
              disabled={items.length === 0}
            >
              {allSelected ? 'Clear' : 'Select all'}
            </button>
            <button
              type="button"
              className="btn btn-pri select-bar__btn"
              onClick={handleUnarchiveSelected}
              disabled={selectedList.length === 0}
            >
              {/* <RotateCcwIcon size={13} /> */}
              <span>Unarchive</span>
            </button>
            <button type="button" className="btn btn-sec select-bar__btn" onClick={exitSelectMode}>
              Done
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ViewModeToggle value={viewMode} onChange={setViewMode} />
            <button
              type="button"
              className="btn btn-sec select-bar__btn"
              onClick={() => setSelectMode(true)}
              disabled={items.length === 0}
              title="Select archived models to unarchive them together"
            >
              <CheckCircleIcon size={13} />
              <span>Select</span>
            </button>
            <button
              type="button"
              className="btn btn-sec select-bar__btn"
              onClick={handleRefresh}
              title="Refresh archived models"
            >
              <RotateCwIcon
                size={13}
                style={{
                  transition: 'transform 0.35s ease',
                  transform: isRefreshing ? 'rotate(360deg)' : 'none',
                }}
              />
              <span>Refresh</span>
            </button>
          </div>
        )}
      </div>

      {items.length > 0 ? (
        viewMode === 'grid' ? (
          <div className="grid g4">
            {items.map((m, i) => (
              <ModelViewerCard
                key={m.id}
                index={i}
                model={m}
                isArchived={true}
                selectMode={selectMode}
                isSelected={selectedIds.has(m.id)}
                onToggleSelect={toggleSelected}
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
                    {selectMode && <th style={{ width: '40px' }} />}
                    <th style={{ width: '56px', textAlign: 'center' }}>Preview</th>
                    <th>Model Name</th>
                    <th style={{ width: '160px' }}>Project</th>
                    <th style={{ width: '90px' }}>Size</th>
                    <th style={{ width: '210px' }}>Last Worked</th>
                    {!selectMode && <th style={{ width: '200px', textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((m) => (
                    <tr
                      key={m.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => (selectMode ? toggleSelected(m.id) : onOpenModel(m.id))}
                    >
                      {selectMode && <td>{checkbox(m)}</td>}
                      <td style={{ textAlign: 'center' }}>
                        <ModelRowThumbnail model={m} />
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--ink)' }}>{m.name}</div>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{m.pname || '—'}</span>
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: '12px' }}>{formatModelSize(m.mb)}</span>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{formatLastWorked(m.updated)}</span>
                      </td>
                      {!selectMode && (
                        <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                          {rowActions(m)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="detail-list">
            {items.map((m) => (
              <div
                key={m.id}
                className={`detail-row ${selectMode && selectedIds.has(m.id) ? 'is-selected' : ''}`}
                onClick={() => (selectMode ? toggleSelected(m.id) : onOpenModel(m.id))}
              >
                {selectMode && checkbox(m)}
                <div className="detail-row__thumb">
                  <ModelRowThumbnail model={m} />
                </div>
                <div className="detail-row__body">
                  <div className="detail-row__title">{m.name}</div>
                  <div className="detail-row__meta">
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
                {!selectMode && (
                  <div className="detail-row__actions" onClick={(e) => e.stopPropagation()}>
                    {rowActions(m)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="empty">
          <h3>Nothing archived</h3>
          <p>Archived models keep their embed links live but stop appearing in active projects.</p>
        </div>
      )}
    </div>
  );
};
