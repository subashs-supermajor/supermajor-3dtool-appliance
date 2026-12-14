import React, { useState } from 'react';
import { LayoutGrid, Table2, LayoutList, type LucideIcon } from 'lucide-react';

export type CollectionViewMode = 'grid' | 'table' | 'detail';

const VIEW_MODE_KEY = 'sm_collection_view';

/** The chosen view, shared by every list page and kept for the next visit. */
export function useCollectionViewMode(): [CollectionViewMode, (mode: CollectionViewMode) => void] {
  const [mode, setMode] = useState<CollectionViewMode>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem(VIEW_MODE_KEY) : null;
    return saved === 'table' || saved === 'detail' ? saved : 'grid';
  });
  const change = (next: CollectionViewMode) => {
    setMode(next);
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      /* the choice just isn't remembered */
    }
  };
  return [mode, change];
}

interface ViewModeToggleProps {
  value: CollectionViewMode;
  onChange: (mode: CollectionViewMode) => void;
}

const MODES: Array<{ id: CollectionViewMode; label: string; Icon: LucideIcon }> = [
  { id: 'grid', label: 'Grid view', Icon: LayoutGrid },
  { id: 'table', label: 'Table view', Icon: Table2 },
  { id: 'detail', label: 'Detail view', Icon: LayoutList },
];

export const ViewModeToggle: React.FC<ViewModeToggleProps> = ({ value, onChange }) => {
  return (
    <div className="view-toggle" role="group" aria-label="View mode">
      {MODES.map(({ id, label, Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            className={`view-toggle-btn ${active ? 'on' : ''}`}
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => onChange(id)}
          >
            <Icon size={14} />
          </button>
        );
      })}
    </div>
  );
};
