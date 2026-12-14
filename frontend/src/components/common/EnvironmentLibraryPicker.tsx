import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ENVS, ENV_CATEGORIES } from '../../state/store';
import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from '../icons';
import { EnvSphereGrid } from './EnvSphereGrid';
import { isOptionLoaded, markOptionLoaded } from '../../utils/loadedOptions';

// Environments this user has already applied switch instantly (kept per user,
// across reloads); a new one shows the loading ring first.
const loadedEnvIds = {
  has: (id: string) => isOptionLoaded('env', id),
  add: (id: string) => markOptionLoaded('env', id),
};

interface EnvironmentLibraryPickerProps {
  activeId: string;
  onSelect: (id: string) => void;
}

/**
 * The category dropdown ("All Environments" / "Studio" / "Desert & Arid" / …)
 * plus search bar and the sphere grid beneath it, showing whichever environments
 * match in `ENVS`. Used in both LightInspector (Environment Presets) and
 * SceneInspector (Scene Environment Library).
 */
export const EnvironmentLibraryPicker: React.FC<EnvironmentLibraryPickerProps> = ({ activeId, onSelect }) => {
  const [envCategory, setEnvCategory] = useState<string>('all');
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingEnvId, setLoadingEnvId] = useState<string | null>(null);
  const selectTimerRef = useRef<number | null>(null);
  const selectTokenRef = useRef(0);

  useEffect(() => {
    if (activeId) loadedEnvIds.add(activeId);
  }, [activeId]);

  useEffect(() => {
    return () => {
      selectTokenRef.current += 1;
      if (selectTimerRef.current !== null) {
        window.clearTimeout(selectTimerRef.current);
      }
    };
  }, []);

  const handleSelectWithDelay = (id: string) => {
    if (id === loadingEnvId) return;
    if (id === activeId && !loadingEnvId) return;
    if (selectTimerRef.current !== null) {
      window.clearTimeout(selectTimerRef.current);
      selectTimerRef.current = null;
    }
    const token = ++selectTokenRef.current;
    if (loadedEnvIds.has(id)) {
      setLoadingEnvId(null);
      onSelect(id);
      return;
    }

    setLoadingEnvId(id);

    const env = ENVS.find((e) => e.id === id);
    const imgUrl = env?.img || '';
    const preloadPromise = /^https?:/i.test(imgUrl)
      ? fetch(imgUrl, { mode: 'cors' })
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .catch(() => null)
      : Promise.resolve(null);

    const minDelayPromise = new Promise<void>((resolve) => {
      selectTimerRef.current = window.setTimeout(() => {
        selectTimerRef.current = null;
        resolve();
      }, 3000);
    });

    Promise.all([minDelayPromise, preloadPromise]).then(() => {
      if (selectTokenRef.current !== token) return;
      loadedEnvIds.add(id);
      setLoadingEnvId(null);
      onSelect(id);
    });
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredEnvs = useMemo(() => {
    const list = envCategory === 'all' ? ENVS : ENVS.filter((e) => e.category === envCategory);
    if (!q) return list;
    return list.filter(
      (e) =>
        e.n.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q)
    );
  }, [envCategory, q]);

  const allMatchesCount = useMemo(() => {
    if (!q || envCategory === 'all') return 0;
    return ENVS.filter(
      (e) =>
        e.n.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q)
    ).length;
  }, [q, envCategory]);

  const currentCategoryLabel = envCategory === 'all' ? 'All Environments' : envCategory;
  const currentCategoryCount = useMemo(() => {
    if (q) {
      return filteredEnvs.length;
    }
    return envCategory === 'all'
      ? ENVS.length
      : ENV_CATEGORIES.find((c) => c.id === envCategory)?.count ?? 0;
  }, [q, filteredEnvs.length, envCategory]);

  return (
    <div className="env-lib">
      <div className="env-search">
        {/* <SearchIcon size={13} className="env-search-icon" /> */}
        <input
          type="text"
          className="env-search-input"
          placeholder="Search environments…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => {
            if (isCategoryOpen) setIsCategoryOpen(false);
          }}
        />
        {searchQuery && (
          <button
            type="button"
            className="env-search-clear"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
          >
            ×
          </button>
        )}
      </div>

      <div className="env-cat-dropdown">
        <button
          type="button"
          className="env-cat-btn"
          onClick={() => setIsCategoryOpen((v) => !v)}
          aria-expanded={isCategoryOpen}
        >
          <span className="env-cat-btn-label">{currentCategoryLabel}</span>
          <span className="env-cat-btn-count">{currentCategoryCount}</span>
          <ChevronDownIcon size={13} style={{ transform: isCategoryOpen ? 'rotate(180deg)' : 'none' }} />
        </button>

        {isCategoryOpen && (
          <div className="env-cat-list">
            <button
              type="button"
              className={`env-cat-row ${envCategory === 'all' ? 'on' : ''}`}
              onClick={() => {
                setEnvCategory('all');
                setIsCategoryOpen(false);
              }}
            >
              <ChevronRightIcon size={12} />
              <span className="env-cat-row-label">All Environments</span>
              <span className="env-cat-row-count">{ENVS.length}</span>
            </button>
            {ENV_CATEGORIES.map((cat) => (
              <button
                type="button"
                key={cat.id}
                className={`env-cat-row ${envCategory === cat.id ? 'on' : ''}`}
                onClick={() => {
                  setEnvCategory(cat.id);
                  setIsCategoryOpen(false);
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

      {filteredEnvs.length === 0 ? (
        <div className="envsphere-empty">
          <div>No environments found</div>
          {allMatchesCount > 0 && (
            <button
              type="button"
              className="env-search-switch-all"
              onClick={() => setEnvCategory('all')}
            >
              Show {allMatchesCount} in All Environments
            </button>
          )}
        </div>
      ) : (
        <EnvSphereGrid
          envs={filteredEnvs}
          activeId={activeId}
          loadingId={loadingEnvId}
          onSelect={handleSelectWithDelay}
        />
      )}
    </div>
  );
};
