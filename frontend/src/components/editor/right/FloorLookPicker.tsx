import React, { useRef, useState } from 'react';
import { FLOOR_CATEGORIES, FLOOR_LOOKS, FloorLook, findFloorLook, paintFloor } from '../../../constants/floorLooks';
import { EnvPreset } from '../../../types';
import { ChevronDownIcon, ChevronRightIcon } from '../../icons';
import { Flyout } from '../../common/Flyout';
import { EnvSphereGrid } from '../../common/EnvSphereGrid';

const NONE_ID = 'none';
const NONE_SWATCH = 'radial-gradient(circle at 34% 26%,#fff,#ececec 48%,#c9c9c9)';

/** A round preview: the backdrop above, the floor lying flat below. */
const paintSwatch = (look: FloorLook): string => {
  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, size);
  look.sky.forEach((color, i) => g.addColorStop([0, 0.52, 1][i], color));
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  c.drawImage(paintFloor(look, 320), -size * 0.3, size * 0.4, size * 1.6, size * 0.85);
  return canvas.toDataURL();
};

// The looks in the shape the sphere grid takes. Painted once, when first opened.
let swatches: EnvPreset[] | null = null;
const getSwatches = (): EnvPreset[] =>
  (swatches ||= FLOOR_LOOKS.map(
    (l) => ({ id: l.id, n: l.name, b: l.backdrop, thumb: paintSwatch(l), category: l.category }) as EnvPreset
  ));

const Library: React.FC<{ activeId: string; onSelect: (id: string) => void }> = ({ activeId, onSelect }) => {
  const [category, setCategory] = useState('all');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const looks = getSwatches().filter(
    (s) => (category === 'all' || s.category === category) && (!q || `${s.n} ${s.category}`.toLowerCase().includes(q))
  );
  const none = { id: NONE_ID, n: 'No floor', b: NONE_SWATCH, category: '' } as EnvPreset;
  const shown = category === 'all' && !q ? [none, ...looks] : looks;
  const categories = [
    { id: 'all', label: 'All Floors', count: FLOOR_LOOKS.length },
    ...FLOOR_CATEGORIES.map((id) => ({ id, label: id, count: FLOOR_LOOKS.filter((l) => l.category === id).length })),
  ];

  return (
    <div className="env-lib">
      <div className="env-search">
        <input
          type="text"
          className="env-search-input"
          placeholder="Search floors…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(false)}
        />
        {query && (
          <button type="button" className="env-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
            ×
          </button>
        )}
      </div>

      <div className="env-cat-dropdown">
        <button type="button" className="env-cat-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <span className="env-cat-btn-label">{categories.find((c) => c.id === category)!.label}</span>
          <span className="env-cat-btn-count">{looks.length}</span>
          <ChevronDownIcon size={13} style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
        </button>
        {open && (
          <div className="env-cat-list">
            {categories.map((cat) => (
              <button
                type="button"
                key={cat.id}
                className={`env-cat-row ${category === cat.id ? 'on' : ''}`}
                onClick={() => {
                  setCategory(cat.id);
                  setOpen(false);
                }}
              >
                <ChevronRightIcon size={12} />
                <span className="env-cat-row-label">{cat.label}</span>
                <span className="env-cat-row-count">{cat.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="envsphere-empty">No floors found</div>
      ) : (
        <EnvSphereGrid envs={shown} activeId={activeId} onSelect={onSelect} />
      )}
    </div>
  );
};

/** Scene panel: the "Floor look" row and the library that opens beside it. */
export const FloorLookPicker: React.FC<{ value?: string; onChange: (id: string | undefined) => void }> = ({
  value,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const selected = findFloorLook(value);

  return (
    <>
      <button
        ref={rowRef}
        type="button"
        className="prow"
        style={{ borderBottom: '1px solid var(--line, #e2e0db)', padding: '10px 0' }}
        onClick={() => setOpen(true)}
      >
        <span className="nm">Floor look</span>
        <span className="val" style={{ color: 'var(--ink-3)' }}>{selected ? selected.name : 'None'}</span>
        <span className="pv" style={{ background: selected ? selected.backdrop : NONE_SWATCH }} />
        <span className="cv">
          <ChevronRightIcon size={13} />
        </span>
      </button>

      <Flyout isOpen={open} anchorEl={rowRef.current} className="flyout-env" onClose={() => setOpen(false)}>
        <div className="fy-tabs">
          <button type="button" className="on">Library</button>
        </div>
        <div className="fy-b">
          <Library activeId={selected?.id || NONE_ID} onSelect={(id) => onChange(id === NONE_ID ? undefined : id)} />
        </div>
      </Flyout>
    </>
  );
};
