import React, { useMemo, useState } from 'react';
import { RecycleBinEntry } from '../../types';
import { useStore, RECYCLE_BIN_DAYS } from '../../state/store';
import { BoxIcon, FolderIcon, TrashIcon, RotateCcwIcon } from '../icons';
import { ConfirmDeleteModal } from '../modals/ConfirmDeleteModal';
import { Modal } from '../common/Modal';
import { formatLastWorked } from '../../utils/dateFormat';
import { ViewModeToggle, useCollectionViewMode } from '../common/ViewModeToggle';

const DAY_MS = 24 * 60 * 60 * 1000;

const daysLeft = (deletedAt: string) =>
  Math.max(0, Math.ceil((Date.parse(deletedAt) + RECYCLE_BIN_DAYS * DAY_MS - Date.now()) / DAY_MS));

const entryName = (e: RecycleBinEntry) => (e.kind === 'project' ? e.project.name : e.models[0]?.name) || 'Untitled';

const entryThumb = (e: RecycleBinEntry) => {
  const m = e.models[0];
  return m?.customImage || m?.thumbnail || m?.cfg?.variants?.[0]?.customImage || m?.cfg?.variants?.[0]?.thumbnail;
};

export const RecycleBinView: React.FC = () => {
  const { recycleBin, restoreFromBin, deleteFromBinForever, projects, archived } = useStore();
  const [viewMode, setViewMode] = useCollectionViewMode();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [confirmForever, setConfirmForever] = useState<RecycleBinEntry[] | null>(null);
  const [askWithProject, setAskWithProject] = useState<RecycleBinEntry | null>(null);

  const entries = useMemo(
    () => [...recycleBin].sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt)),
    [recycleBin]
  );
  const selected = entries.filter((e) => selectedIds.has(e.id));
  const allSelected = entries.length > 0 && selected.length === entries.length;

  const toggle = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // A model whose project is also in the bin: offer to bring the project back with it.
  const parentInBin = (e: RecycleBinEntry) =>
    e.kind === 'model' &&
    e.origin === 'projects' &&
    !projects.some((p) => p.id === e.project.id) &&
    !archived.some((m) => m.pid === e.project.id) &&
    recycleBin.some((x) => x.kind === 'project' && x.origin === 'projects' && x.project.id === e.project.id);

  const runRestore = async (list: RecycleBinEntry[], withProject?: boolean) => {
    const ids = list.map((e) => e.id);
    setBusyIds((prev) => new Set([...prev, ...ids]));
    try {
      // Projects first, so models restored with them land in their project.
      const ordered = [...list].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'project' ? -1 : 1));
      for (const e of ordered) await restoreFromBin(e.id, { withProject });
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  };

  const restoreOne = (e: RecycleBinEntry) => {
    if (parentInBin(e)) setAskWithProject(e);
    else runRestore([e]);
  };

  const where = (e: RecycleBinEntry) => {
    if (e.origin === 'archived') return `Archived · ${e.project.name}`;
    if (e.kind === 'project') return `Home · ${e.models.length} model${e.models.length === 1 ? '' : 's'}`;
    return `Project · ${e.project.name}`;
  };

  const checkbox = (e: RecycleBinEntry) => (
    <input
      type="checkbox"
      className="bin-row__check"
      checked={selectedIds.has(e.id)}
      onChange={() => toggle(e.id)}
      aria-label={`Select ${entryName(e)}`}
    />
  );

  const thumbOf = (e: RecycleBinEntry, iconSize: number) => {
    const thumb = entryThumb(e);
    if (thumb) return <img src={thumb} alt="" />;
    return e.kind === 'project' ? <FolderIcon size={iconSize} /> : <BoxIcon size={iconSize} />;
  };

  const kindChip = (e: RecycleBinEntry) => (
    <span className="chip" style={{ fontSize: '10px', marginRight: '6px' }}>
      {e.kind === 'project' ? 'Project' : 'Model'}
    </span>
  );

  const expiry = (e: RecycleBinEntry) => {
    const left = daysLeft(e.deletedAt);
    return (
      <span className={left <= 3 ? 'bin-row__soon' : ''}>
        {left === 0 ? 'Deletes today' : `Deletes in ${left} day${left === 1 ? '' : 's'}`}
      </span>
    );
  };

  const actions = (e: RecycleBinEntry) => {
    const isBusy = busyIds.has(e.id);
    return (
      <div className="bin-row__actions">
        <button type="button" className="btn btn-sec select-bar__btn" disabled={isBusy} onClick={() => restoreOne(e)}>
          <RotateCcwIcon size={13} />
          <span>{isBusy ? 'Restoring…' : 'Restore'}</span>
        </button>
        <button
          type="button"
          className="btn btn-sec select-bar__btn bin-row__forever"
          disabled={isBusy}
          onClick={() => setConfirmForever([e])}
          aria-label={`Delete ${entryName(e)} forever`}
        >
          <TrashIcon size={13} />
        </button>
      </div>
    );
  };

  return (
    <div>
      <div className="phead" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1>Recycle bin</h1>
          <div className="sub">
            Deleted projects and models stay here for {RECYCLE_BIN_DAYS} days, then are removed for good. Restore puts
            them back where they were. Published links are not affected.
          </div>
        </div>
        <ViewModeToggle value={viewMode} onChange={setViewMode} />
      </div>

      {entries.length > 0 && (
        <div className="select-bar" role="toolbar" aria-label="Recycle bin actions" style={{ justifyContent: 'flex-start', marginBottom: '14px' }}>
          <button
            type="button"
            className="btn btn-sec select-bar__btn"
            onClick={() => setSelectedIds(allSelected ? new Set() : new Set(entries.map((e) => e.id)))}
          >
            {allSelected ? 'Clear selection' : 'Select all'}
          </button>
          <span className="select-bar__count" aria-live="polite">
            {selected.length} selected
          </span>
          <button
            type="button"
            className="btn btn-sec select-bar__btn"
            disabled={selected.length === 0}
            onClick={() => runRestore(selected, false)}
          >
            <RotateCcwIcon size={13} />
            <span>Restore{selected.length > 0 ? ` (${selected.length})` : ''}</span>
          </button>
          <button
            type="button"
            className="btn select-bar__btn select-bar__delete"
            disabled={selected.length === 0}
            onClick={() => setConfirmForever(selected)}
          >
            <TrashIcon size={13} />
            <span>Delete forever{selected.length > 0 ? ` (${selected.length})` : ''}</span>
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn btn-sec select-bar__btn" onClick={() => setConfirmForever(entries)}>
            Empty bin
          </button>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="empty">
          <h3>Recycle bin is empty</h3>
          <p>Projects and models you delete appear here for {RECYCLE_BIN_DAYS} days.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid g4">
          {entries.map((e) => (
            <div key={e.id} className={`card bin-card ${selectedIds.has(e.id) ? 'is-selected' : ''}`}>
              <div className="bin-card__thumb">
                {checkbox(e)}
                {thumbOf(e, 40)}
              </div>
              <div className="bin-card__body">
                <div className="bin-row__name" title={entryName(e)}>
                  {kindChip(e)}
                  {entryName(e)}
                </div>
                <div className="bin-row__meta">
                  <span>{where(e)}</span>
                </div>
                <div className="bin-row__meta">{expiry(e)}</div>
                {actions(e)}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'table' ? (
        <div className="card" style={{ padding: 0, overflow: 'hidden', border: '1px solid var(--line)' }}>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '40px' }} />
                  <th style={{ width: '60px', textAlign: 'center' }}>Preview</th>
                  <th>Name</th>
                  <th style={{ width: '200px' }}>From</th>
                  <th style={{ width: '200px' }}>Deleted</th>
                  <th style={{ width: '130px' }}>Removed in</th>
                  <th style={{ width: '170px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td>{checkbox(e)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="bin-row__thumb" style={{ margin: '0 auto' }}>{thumbOf(e, 18)}</div>
                    </td>
                    <td>
                      {kindChip(e)}
                      <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--ink)' }}>{entryName(e)}</span>
                    </td>
                    <td style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{where(e)}</td>
                    <td style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{formatLastWorked(e.deletedAt)}</td>
                    <td style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{expiry(e)}</td>
                    <td style={{ textAlign: 'right' }}>{actions(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <ul className="bin-list">
          {entries.map((e) => (
            <li key={e.id} className={`bin-row ${selectedIds.has(e.id) ? 'is-selected' : ''}`}>
              {checkbox(e)}
              <div className="bin-row__thumb" aria-hidden="true">
                {thumbOf(e, 18)}
              </div>
              <div className="bin-row__info">
                <div className="bin-row__name" title={entryName(e)}>
                  {kindChip(e)}
                  {entryName(e)}
                </div>
                <div className="bin-row__meta">
                  <span>{where(e)}</span>
                  <span>·</span>
                  <span>Deleted {formatLastWorked(e.deletedAt)}</span>
                  <span>·</span>
                  {expiry(e)}
                </div>
              </div>
              {actions(e)}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDeleteModal
        isOpen={Boolean(confirmForever)}
        title={
          confirmForever && confirmForever.length === 1
            ? 'Delete forever?'
            : `Delete ${confirmForever?.length || 0} items forever?`
        }
        itemName=""
        confirmLabel="Delete forever"
        message={
          <>
            {(confirmForever || []).slice(0, 5).map((e) => (
              <span key={e.id} style={{ display: 'block', color: 'var(--ink)', fontWeight: 600 }}>
                {entryName(e)}
              </span>
            ))}
            {(confirmForever?.length || 0) > 5 && (
              <span style={{ display: 'block' }}>and {(confirmForever?.length || 0) - 5} more</span>
            )}
            <span style={{ display: 'block', marginTop: '8px' }}>
              These will be removed with their 3D files and can't be restored. Published links are not affected.
            </span>
          </>
        }
        onClose={() => setConfirmForever(null)}
        onConfirm={() => {
          if (!confirmForever) return;
          const ids = confirmForever.map((e) => e.id);
          deleteFromBinForever(ids);
          setSelectedIds((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
        }}
      />

      <Modal isOpen={Boolean(askWithProject)} onClose={() => setAskWithProject(null)} maxWidth={440}>
        <div style={{ padding: '20px 22px 14px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 600, margin: 0 }}>Restore the project too?</h3>
          <p style={{ fontSize: '12.5px', color: 'var(--ink-2)', lineHeight: 1.5, margin: '8px 0 0' }}>
            <strong style={{ color: 'var(--ink)' }}>"{askWithProject ? entryName(askWithProject) : ''}"</strong> belonged to
            the project <strong style={{ color: 'var(--ink)' }}>"{askWithProject?.project.name}"</strong>, which is also in
            the Recycle bin.
          </p>
        </div>
        <div className="mfoot" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '12px 22px', borderTop: '1px solid var(--line)' }}>
          <button type="button" className="btn btn-sec" onClick={() => setAskWithProject(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-sec"
            onClick={() => {
              const e = askWithProject;
              setAskWithProject(null);
              if (e) runRestore([e], false);
            }}
          >
            Model only
          </button>
          <button
            type="button"
            className="btn btn-pri"
            onClick={() => {
              const e = askWithProject;
              setAskWithProject(null);
              if (e) runRestore([e], true);
            }}
          >
            Restore project and model
          </button>
        </div>
      </Modal>
    </div>
  );
};
