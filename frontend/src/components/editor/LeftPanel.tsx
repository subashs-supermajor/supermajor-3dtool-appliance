import React, { useState, useEffect } from 'react';
import { SceneConfig, SelectionTarget, ModelItem } from '../../types';
import { getScopedHotspots } from '../../utils/hotspotScope';
import { hotspotLabel } from '../../utils/hotspotLabel';
import { selectedMaterialNames, extendMaterialSelection } from '../../utils/materialSelection';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { getDefaultProjectModelSrc } from '../../utils/modelFallback';
import {
  BoxIcon,
  SunIcon,
  ShadowIcon,
  PointLightIcon,
  SpotLightIcon,
  DirectionalLightIcon,
  RectangleLightIcon,
  CameraIcon,
  PaletteIcon,
  PinIcon,
  PlayIcon,
  PauseIcon,
  ShareIcon,
  ChartIcon,
  PlusIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  LayersIcon,
  HistoryIcon,
  SlidersIcon,
  TrashIcon,
  FolderIcon,
  LockIcon,
  UnlockIcon,
  SearchIcon,
} from '../icons';
import { MaterialGroup, readableName } from '../../utils/materialGroups';
import { applyCameraSnapshot } from '../../utils/cameraState';
import { resetModelTransforms } from '../../utils/animationEngine';
import { useStore } from '../../state/store';

interface LeftPanelProps {
  config: SceneConfig;
  modelId?: string;
  projectName?: string;
  onNavigateToWorkspaces?: () => void;
  onOpenModel?: (modelId: string) => void;
  selectedTarget: SelectionTarget;
  availableAnimations: string[];
  availableMaterials?: string[];
  /** Model objects with the materials inside each; empty shows a flat list. */
  materialGroups?: MaterialGroup[];
  onSelectTarget: (target: SelectionTarget) => void;
  onToggleLight: (lightId: string) => void;
  onAddView: () => void;
  onAddVariant: () => void;
  onDeleteVariant?: (variantId: string) => void;
  onStartPlaceHotspot: () => void;
  onUpdateConfig?: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onTogglePartVisibility?: (partName: string) => void;
  disabled?: boolean;
  activeTab?: 'project' | 'workspaces';
  onTabChange?: (tab: 'project' | 'workspaces') => void;
}

const WorkspaceModelCard: React.FC<{
  model: ModelItem & { pid?: string; pname?: string };
  isActive: boolean;
  onSelect: (modelId: string) => void;
}> = ({ model, isActive, onSelect }) => {
  const [liveThumb, setLiveThumb] = useState<string | null>(null);

  useEffect(() => {
    const handleSnapshot = (e: any) => {
      if (e.detail?.modelId === model.id && e.detail?.snapshotUrl) {
        setLiveThumb(e.detail.snapshotUrl);
      }
    };
    window.addEventListener('sm_live_model_snapshot', handleSnapshot);
    return () => window.removeEventListener('sm_live_model_snapshot', handleSnapshot);
  }, [model.id]);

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

  const finalSrc = src || (hasImportedModel ? model.src : getDefaultProjectModelSrc(model.pname, model.name));
  const currentThumbnail = (isActive && liveThumb) || liveThumb || model.thumbnail || model.customImage;

  return (
    <button
      type="button"
      onClick={() => {
        if (!isActive) {
          onSelect(model.id);
        }
      }}
      title={`${model.name}${model.pname ? ` (${model.pname})` : ''}`}
      style={{
        position: 'relative',
        width: '100%',
        borderRadius: '10px',
        background: 'var(--paper, #fff)',
        border: isActive ? '1.5px solid var(--accent, #C05621)' : '1px solid var(--line, #e2e0db)',
        boxShadow: isActive ? '0 0 0 1px var(--accent, #C05621)' : 'none',
        overflow: 'hidden',
        padding: 0,
        margin: 0,
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        textAlign: 'left',
        transition: 'all 0.15s ease',
        outline: 'none',
      }}
      onMouseEnter={(e) => {
        if (!isActive) {
          e.currentTarget.style.borderColor = 'var(--accent, #C05621)';
          e.currentTarget.style.transform = 'translateY(-1px)';
          e.currentTarget.style.boxShadow = '0 2px 6px rgba(0,0,0,0.06)';
        }
      }}
      onMouseLeave={(e) => {
        if (!isActive) {
          e.currentTarget.style.borderColor = 'var(--line, #e2e0db)';
          e.currentTarget.style.transform = 'none';
          e.currentTarget.style.boxShadow = 'none';
        }
      }}
    >
      <div
        style={{
          width: '100%',
          aspectRatio: '4 / 3',
          background: 'var(--sunken, #f4f3ef)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
      {currentThumbnail ? (
        <img
          src={currentThumbnail}
          alt={model.name}
          style={{ width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none', transition: 'opacity 0.2s ease' }}
        />
      ) : finalSrc ? (
        <model-viewer
          src={finalSrc}
          camera-orbit="28deg 74deg 115%"
          camera-target="auto auto auto"
          environment-image="neutral"
          shadow-intensity="0.35"
          shadow-softness="0.9"
          exposure="1"
          interaction-prompt="none"
          loading="lazy"
          disable-zoom
          disable-pan
          style={{ width: '100%', height: '100%', pointerEvents: 'none' }}
          alt={model.name}
        />
      ) : (
        <div style={{ color: 'var(--ink-3, #8B857A)', fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <BoxIcon size={20} />
        </div>
      )}
      </div>
      <div
        style={{
          padding: '7px 10px',
          fontSize: '11.5px',
          fontWeight: isActive ? 600 : 500,
          color: isActive ? 'var(--accent, #C05621)' : 'var(--ink-2, #6b6860)',
          background: isActive ? 'var(--accent-bg, #FBEEE5)' : 'var(--paper, #fff)',
          borderTop: '1px solid var(--line, #e2e0db)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {model.name}
      </div>
    </button>
  );
};

export const LeftPanel: React.FC<LeftPanelProps> = ({
  config,
  modelId,
  projectName,
  onNavigateToWorkspaces,
  onOpenModel,
  selectedTarget,
  availableAnimations,
  availableMaterials = [],
  materialGroups = [],
  onSelectTarget,
  onToggleLight,
  onAddView,
  onAddVariant,
  onDeleteVariant,
  onStartPlaceHotspot,
  onUpdateConfig,
  onTogglePartVisibility,
  disabled = false,
  activeTab: controlledTab,
  onTabChange,
}) => {
  const { showToast, models } = useStore();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [internalTab, setInternalTab] = useState<'project' | 'workspaces'>('project');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: 'project' | 'workspaces') => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  // Workspaces tab: models grouped under their project, the open project first.
  // Only the open project starts expanded; others open when clicked.
  const currentProjectId = models.find((m) => m.id === modelId)?.pid;
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(
    () => new Set(currentProjectId ? [currentProjectId] : [])
  );
  useEffect(() => {
    if (!currentProjectId) return;
    setExpandedProjects((prev) => (prev.has(currentProjectId) ? prev : new Set([...prev, currentProjectId])));
  }, [currentProjectId]);
  const toggleProjectGroup = (pid: string) => {
    setExpandedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };
  const projectGroups = React.useMemo(() => {
    const groups: { pid: string; pname: string; models: typeof models }[] = [];
    const byId = new Map<string, (typeof groups)[number]>();
    for (const m of models) {
      const pid = m.pid || 'unassigned';
      let g = byId.get(pid);
      if (!g) {
        g = { pid, pname: m.pname || 'Untitled Project', models: [] };
        byId.set(pid, g);
        groups.push(g);
      }
      g.models.push(m);
    }
    return currentProjectId
      ? [...groups.filter((g) => g.pid === currentProjectId), ...groups.filter((g) => g.pid !== currentProjectId)]
      : groups;
  }, [models, currentProjectId]);

  // All dropdowns closed by default when importing or opening a model
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    lights: false,
    views: false,
    variants: false,
    materials: false,
    parts: false,
    hotspots: false,
    anim: false,
    delivery: false,
  });

  const isSelected = (type: string, id?: string) => {
    if (selectedTarget.t !== type) return false;
    if (id !== undefined) return 'id' in selectedTarget && selectedTarget.id === id;
    return true;
  };

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Automatically expand or close group based on selectedTarget
  useEffect(() => {
    if (selectedTarget.t === 'scene') {
      setOpenGroups({
        lights: false,
        views: false,
        variants: false,
        materials: false,
        parts: false,
        hotspots: false,
        anim: false,
        delivery: false,
      });
    } else if (selectedTarget.t === 'light') setOpenGroups((prev) => ({ ...prev, lights: true }));
    else if (selectedTarget.t === 'view') setOpenGroups((prev) => ({ ...prev, views: true }));
    else if (selectedTarget.t === 'variant') setOpenGroups((prev) => ({ ...prev, variants: true }));
    else if (selectedTarget.t === 'material') setOpenGroups((prev) => ({ ...prev, materials: true }));
    else if (selectedTarget.t === 'part') setOpenGroups((prev) => ({ ...prev, parts: true }));
    else if (selectedTarget.t === 'hotspot') setOpenGroups((prev) => ({ ...prev, hotspots: true }));
    else if (selectedTarget.t === 'anim') setOpenGroups((prev) => ({ ...prev, anim: true }));
    else if (['version', 'ar', 'share', 'inspect'].includes(selectedTarget.t)) {
      setOpenGroups((prev) => ({ ...prev, delivery: true }));
    }
  }, [selectedTarget.t]);

  // Hotspots belong to the model/variant they were placed on — the list must
  // only show the ones for whatever model is currently on stage.
  const scopedHotspots = getScopedHotspots(config, modelId);

  // Extract materials list from config overrides or detected materials
  const displayMaterials = Array.from(
    new Set([
      ...(availableMaterials || []),
      ...(config.materials || []).map((m) => m.name),
    ])
  );

  // Deleted materials leave the list; locked ones stay, read-only.
  const deletedMaterialSet = new Set(config.deletedMaterials || []);
  const lockedMaterialSet = new Set(config.lockedMaterials || []);
  const listedMaterials = displayMaterials.filter((n) => !deletedMaterialSet.has(n));

  // The Materials tree: each model object with the materials it uses. Materials
  // no object claims (edits kept from another variant) go under "Other materials".
  const materialTree = React.useMemo(() => {
    if (!materialGroups.length) return [] as MaterialGroup[];
    const listed = new Set(listedMaterials);
    const groups = materialGroups
      .map((g) => ({ ...g, materials: g.materials.filter((m) => listed.has(m)) }))
      .filter((g) => g.materials.length > 0);
    const covered = new Set(groups.flatMap((g) => g.materials));
    const leftover = listedMaterials.filter((m) => !covered.has(m));
    if (leftover.length) {
      const other = groups.find((g) => g.id === '__other__');
      if (other) other.materials = [...other.materials, ...leftover];
      else groups.push({ id: '__other__', name: 'Other materials', materials: leftover });
    }
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materialGroups, listedMaterials.join('\u0000')]);
  // Search over material and object names (readable or as in the file). An
  // object whose name matches keeps all of its materials.
  const [materialSearch, setMaterialSearch] = useState('');
  useEffect(() => {
    setMaterialSearch('');
  }, [modelId]);
  const materialQuery = materialSearch.trim().toLowerCase();
  const matchesQuery = (name: string) =>
    name.toLowerCase().includes(materialQuery) || readableName(name).toLowerCase().includes(materialQuery);
  const shownTree = !materialQuery
    ? materialTree
    : materialTree
        .map((g) =>
          g.name.toLowerCase().includes(materialQuery) ? g : { ...g, materials: g.materials.filter(matchesQuery) }
        )
        .filter((g) => g.materials.length > 0);
  const shownFlat = materialQuery ? listedMaterials.filter(matchesQuery) : listedMaterials;
  // Shift-click ranges follow the order the list shows.
  const materialOrder = materialTree.length ? shownTree.flatMap((g) => g.materials) : shownFlat;

  // Collapsed object groups in the Materials tree (all open to start).
  const [collapsedMatGroups, setCollapsedMatGroups] = useState<Set<string>>(() => new Set());
  const toggleMatGroup = (id: string) => {
    setCollapsedMatGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  // The group holding the selected material opens so the row can be seen.
  const selectedMatKey = selectedMaterialNames(selectedTarget).join('\u0000');
  useEffect(() => {
    if (!selectedMatKey || !materialTree.length) return;
    const names = selectedMatKey.split('\u0000');
    setCollapsedMatGroups((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const g of materialTree) {
        if (next.has(g.id) && g.materials.some((m) => names.includes(m))) {
          next.delete(g.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedMatKey, materialTree]);

  const toggleMaterialLock = (matName: string) => {
    if (!onUpdateConfig) return;
    const label = readableName(matName);
    const willLock = !lockedMaterialSet.has(matName);
    onUpdateConfig((prev) => {
      const locked = prev.lockedMaterials || [];
      return {
        ...prev,
        lockedMaterials: locked.includes(matName) ? locked.filter((n) => n !== matName) : [...locked, matName],
      };
    });
    showToast(willLock ? `${label} locked` : `${label} unlocked`);
  };

  const deleteMaterial = (matName: string) => {
    if (!onUpdateConfig) return;
    const label = readableName(matName);
    if (lockedMaterialSet.has(matName)) {
      showToast(`${label} is locked. Unlock it to delete it.`);
      return;
    }
    if (!window.confirm(`Delete "${label}"? The parts of the model that use this material are removed. Undo brings them back.`)) {
      return;
    }
    const selected = selectedMaterialNames(selectedTarget);
    const wasSelected = selected.includes(matName);
    onUpdateConfig((prev) => ({
      ...prev,
      deletedMaterials: Array.from(new Set([...(prev.deletedMaterials || []), matName])),
      hiddenParts: (prev.hiddenParts || []).filter((n) => n !== matName),
      activeMaterial: prev.activeMaterial === matName ? undefined : prev.activeMaterial,
    }));
    if (wasSelected) {
      const rest = selected.filter((n) => n !== matName);
      if (rest.length) {
        onSelectTarget({ t: 'material', id: rest[rest.length - 1], ids: rest, nonce: Date.now() });
        onUpdateConfig((c) => ({ ...c, activeMaterial: rest[rest.length - 1] }));
      } else {
        onSelectTarget({ t: 'scene' });
      }
    }
    showToast(`${label} deleted`);
  };

  // The object rows' lock, delete and eye act on every material inside, as one
  // change (so one undo brings it all back).
  const toggleGroupLock = (g: MaterialGroup) => {
    if (!onUpdateConfig) return;
    const unlock = g.materials.every((m) => lockedMaterialSet.has(m));
    onUpdateConfig((prev) => {
      const rest = (prev.lockedMaterials || []).filter((n) => !g.materials.includes(n));
      return { ...prev, lockedMaterials: unlock ? rest : [...rest, ...g.materials] };
    });
    showToast(unlock ? `${g.name} unlocked` : `${g.name} locked`);
  };

  const toggleGroupVisibility = (g: MaterialGroup) => {
    if (!onUpdateConfig) return;
    // Locked materials keep the visibility they have.
    const names = g.materials.filter((m) => !lockedMaterialSet.has(m));
    if (!names.length) {
      showToast(`${g.name} is locked. Unlock it to hide or show it.`);
      return;
    }
    const show = names.every((m) => config.hiddenParts?.includes(m));
    onUpdateConfig((prev) => {
      const rest = (prev.hiddenParts || []).filter((n) => !names.includes(n));
      return { ...prev, hiddenParts: show ? rest : [...rest, ...names] };
    });
  };

  const deleteGroup = (g: MaterialGroup) => {
    if (!onUpdateConfig) return;
    if (g.materials.some((m) => lockedMaterialSet.has(m))) {
      showToast(`${g.name} has locked materials. Unlock them to delete it.`);
      return;
    }
    const count = g.materials.length === 1 ? 'its material' : `its ${g.materials.length} materials`;
    if (!window.confirm(`Delete "${g.name}" and ${count}? The parts of the model that use them are removed. Undo brings them back.`)) {
      return;
    }
    const gone = new Set(g.materials);
    const selected = selectedMaterialNames(selectedTarget);
    onUpdateConfig((prev) => ({
      ...prev,
      deletedMaterials: Array.from(new Set([...(prev.deletedMaterials || []), ...g.materials])),
      hiddenParts: (prev.hiddenParts || []).filter((n) => !gone.has(n)),
      activeMaterial: prev.activeMaterial && gone.has(prev.activeMaterial) ? undefined : prev.activeMaterial,
    }));
    if (selected.some((n) => gone.has(n))) onSelectTarget({ t: 'scene' });
    showToast(`${g.name} deleted`);
  };

  const renderGroupActions = (shown: MaterialGroup) => {
    // While searching, a row lists only the matches: act on the whole object.
    const g = materialTree.find((x) => x.id === shown.id) || shown;
    const allLocked = g.materials.every((m) => lockedMaterialSet.has(m));
    const anyLocked = g.materials.some((m) => lockedMaterialSet.has(m));
    const allHidden = g.materials.every((m) => config.hiddenParts?.includes(m));
    const action = (
      label: string,
      className: string,
      icon: React.ReactNode,
      run: (group: MaterialGroup) => void
    ) => (
      <span
        className={`eye ${className}`}
        role="button"
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          run(g);
        }}
      >
        {icon}
      </span>
    );
    return (
      <>
        {action(
          allLocked ? `Unlock ${g.name}` : `Lock ${g.name}`,
          anyLocked ? 'keep' : '',
          anyLocked ? <LockIcon size={12} /> : <UnlockIcon size={12} />,
          toggleGroupLock
        )}
        {action(`Delete ${g.name}`, anyLocked ? 'dim' : '', <TrashIcon size={12} />, deleteGroup)}
        {action(
          allHidden ? `Show ${g.name}` : `Hide ${g.name}`,
          `${allHidden ? 'keep' : ''} ${allLocked ? 'dim' : ''}`,
          allHidden ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />,
          toggleGroupVisibility
        )}
      </>
    );
  };

  const renderMaterialRow = (matName: string, nested: boolean) => {
    const matOverride = config.materials?.find((m) => m.name === matName);
    const color = matOverride?.baseColor || '#D4D4D4';
    const active =
      isSelected('material', matName) ||
      (selectedTarget.t === 'material' && selectedMaterialNames(selectedTarget).includes(matName));
    const isHidden = config.hiddenParts?.includes(matName);
    const isLocked = lockedMaterialSet.has(matName);
    const label = readableName(matName);
    return (
      <button
        key={matName}
        className={`li mrow ${nested ? 'nested' : ''} ${active ? 'on' : ''} ${isLocked ? 'locked' : ''}`}
        onMouseDown={(e) => {
          // Keep Shift-click from selecting the list's text.
          if (e.shiftKey) e.preventDefault();
        }}
        onClick={(e) => {
          // Ctrl/Cmd-click adds or removes a material, Shift-click adds a range.
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && selectedTarget.t === 'material' && selectedTarget.id) {
            if (isLocked) {
              showToast(`${label} is locked. Unlock it to select it with others.`);
              return;
            }
            let next = extendMaterialSelection(selectedTarget, matName, e.shiftKey ? 'range' : 'toggle', materialOrder);
            // A range skips locked materials: they can't be edited.
            if (next && (next as any).ids) {
              const ids = ((next as any).ids as string[]).filter((n) => !lockedMaterialSet.has(n));
              next = ids.length
                ? { t: 'material', id: ids.includes(matName) ? matName : ids[ids.length - 1], ids, nonce: Date.now() }
                : null;
            }
            if (next) {
              onSelectTarget(next);
              if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: (next as any).id }));
            } else {
              onSelectTarget({ t: 'scene' });
              if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
            }
            return;
          }
          onSelectTarget({ t: 'material', id: matName, nonce: Date.now() });
          if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: matName }));
        }}
        onDoubleClick={() => {
          onSelectTarget({ t: 'scene' });
          if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
        }}
        // Same name as shown in the list, not the file's raw name.
        title={label}
      >
        <span className="sw" style={{ background: color, opacity: isHidden ? 0.35 : 1 }} />
        <span
          className="n"
          style={{
            textDecoration: isHidden ? 'line-through' : 'none',
            opacity: isHidden ? 0.55 : 1,
          }}
        >
          {label}
        </span>
        <span
          className={`eye ${isLocked ? 'keep' : ''}`}
          role="button"
          aria-label={isLocked ? `Unlock ${label}` : `Lock ${label}`}
          title={isLocked ? `Unlock ${label}` : `Lock ${label}: it can't be selected on the model, edited, hidden or deleted`}
          onClick={(e) => {
            e.stopPropagation();
            toggleMaterialLock(matName);
          }}
        >
          {isLocked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
        </span>
        <span
          className={`eye ${isLocked ? 'dim' : ''}`}
          role="button"
          aria-label={`Delete ${label}`}
          title={isLocked ? `${label} is locked` : `Delete ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            deleteMaterial(matName);
          }}
        >
          <TrashIcon size={12} />
        </span>
        <span
          className={`eye ${isHidden ? 'off' : ''} ${isLocked ? 'dim' : ''}`}
          role="button"
          aria-label={isHidden ? `Show ${label}` : `Hide ${label}`}
          title={isLocked ? `${label} is locked` : isHidden ? `Show ${label}` : `Hide ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            if (isLocked) {
              showToast(`${label} is locked. Unlock it to hide or show it.`);
              return;
            }
            if (onTogglePartVisibility) {
              onTogglePartVisibility(matName);
            } else if (onUpdateConfig) {
              onUpdateConfig((prev) => {
                const currentHidden = prev.hiddenParts || [];
                const nextHidden = currentHidden.includes(matName)
                  ? currentHidden.filter((p) => p !== matName)
                  : [...currentHidden, matName];
                return { ...prev, hiddenParts: nextHidden };
              });
            }
          }}
        >
          {isHidden ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
        </span>
      </button>
    );
  };

  // When collapsed, render vertical icon rail with single right arrow toggle
  if (isCollapsed) {
    return (
      <aside
        className={`lpanel collapsed ${disabled ? 'disabled' : ''}`}
        aria-label="Scene hierarchy collapsed"
        style={disabled ? { pointerEvents: 'none', opacity: 0.6, userSelect: 'none' } : undefined}
      >
        {/* Expand Button (Single Right Arrow) */}
        <div style={{ width: '100%', padding: '0 6px 8px', borderBottom: '1px solid var(--line, #e2e0db)', display: 'flex', justifyContent: 'center' }}>
          <button
            type="button"
            className="btn btn-gh"
            onClick={() => setIsCollapsed(false)}
            style={{
              width: '32px',
              height: '28px',
              padding: 0,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 'var(--r-sm, 6px)',
              background: 'var(--sunken, #efebe3)',
              color: 'var(--ink, #16150F)',
            }}
            title="Expand left panel"
          >
            <ChevronRightIcon size={14} />
          </button>
        </div>

        {/* Vertical Rail of Respective Category Icons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', alignItems: 'center', padding: '6px 0', overflowY: 'auto' }}>
          {/* 1. Scene */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'scene' ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'scene' });
              setIsCollapsed(false);
            }}
            title="Scene Settings"
          >
            <BoxIcon size={16} />
          </button>

          {/* 2. Lighting */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'light' ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'light', id: config.lights[0]?.id || 'ibl' });
              setIsCollapsed(false);
            }}
            title="Lighting"
          >
            <SunIcon size={16} />
          </button>

          {/* 3. Views */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'view' ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'view', id: config.views[0]?.id || 'v1' });
              setIsCollapsed(false);
            }}
            title="Camera Views"
          >
            <CameraIcon size={16} />
          </button>

          {/* 4. Variants */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'variant' ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'variant', id: config.activeVariant || config.variants[0]?.id || 'c1' });
              setIsCollapsed(false);
            }}
            title="Variants"
          >
            <LayersIcon size={16} />
          </button>

          {/* 5. Materials */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'material' ? 'on' : ''}`}
            onClick={() => {
              const firstMat = displayMaterials[0];
              onSelectTarget({ t: 'material', id: firstMat || 'Default' });
              setIsCollapsed(false);
            }}
            title="Materials"
          >
            <PaletteIcon size={16} />
          </button>

          {/* 6. Hotspots */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'hotspot' ? 'on' : ''}`}
            onClick={() => {
              if (scopedHotspots.length > 0) {
                onSelectTarget({ t: 'hotspot', id: scopedHotspots[0].id });
              } else {
                onSelectTarget({ t: 'hotspot', id: 'new' });
              }
              setIsCollapsed(false);
            }}
            title="Hotspots"
          >
            <PinIcon size={16} />
          </button>

          {/* 7. Animation */}
          <button
            type="button"
            className={`lpanel-icon-btn ${selectedTarget.t === 'anim' ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'anim' });
              setIsCollapsed(false);
            }}
            title="Animation"
          >
            <PlayIcon size={16} />
          </button>

          {/* 8. Delivery & History */}
          <button
            type="button"
            className={`lpanel-icon-btn ${['version', 'ar', 'share', 'inspect'].includes(selectedTarget.t) ? 'on' : ''}`}
            onClick={() => {
              onSelectTarget({ t: 'version' });
              setIsCollapsed(false);
            }}
            title="Delivery & Version History"
          >
            <HistoryIcon size={16} />
          </button>
        </div>
      </aside>
    );
  }

  const currentTab = selectedTarget?.t || 'scene';
  const studioTitle = projectName && projectName !== 'Untitled Project' ? projectName : 'Blank Studio';

  return (
    <aside
      className={`lpanel ${disabled ? 'disabled' : ''}`}
      aria-label="Scene hierarchy"
      style={disabled ? { pointerEvents: 'none', opacity: 0.6, userSelect: 'none' } : undefined}
    >
      {/* Top Tabs: Project | Workspaces */}
      <div
        style={{
          display: 'flex',
          alignItems: 'stretch',
          borderBottom: '1px solid var(--line, #e2e0db)',
          background: 'var(--paper, #ffffff)',
          minHeight: '18px',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('project')}
          style={{
            flex: 1,
            padding: '4px 8px',
            fontSize: '12px',
            fontWeight: activeTab === 'project' ? 600 : 500,
            color: activeTab === 'project' ? 'var(--accent, #C05621)' : 'var(--ink-3, #8B857A)',
            border: 'none',
            background: 'transparent',
            borderBottom: activeTab === 'project' ? '2px solid var(--accent, #C05621)' : '2px solid transparent',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'all var(--fast)',
          }}
        >
          Project
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('workspaces')}
          style={{
            flex: 1,
            padding: '4px 8px',
            fontSize: '12px',
            fontWeight: activeTab === 'workspaces' ? 600 : 500,
            color: activeTab === 'workspaces' ? 'var(--accent, #C05621)' : 'var(--ink-3, #8B857A)',
            border: 'none',
            background: 'transparent',
            borderBottom: activeTab === 'workspaces' ? '2px solid var(--accent, #C05621)' : '2px solid transparent',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'all var(--fast)',
          }}
        >
          Workspaces
        </button>
      </div>

      {activeTab === 'workspaces' ? (
        <div style={{ padding: '16px 12px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.05em', marginBottom: '12px' }}>
            Projects
          </div>
          {/* <button
            type="button"
            className="li"
            onClick={() => {
              if (onNavigateToWorkspaces) onNavigateToWorkspaces();
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '6px',
              background: 'var(--sunken, #f4f3ef)',
              color: 'var(--ink, #16150F)',
              border: '1px solid var(--line, #e2e0db)',
              cursor: 'pointer',
              fontSize: '12.5px',
              fontWeight: 500,
              width: '100%',
              marginBottom: '14px',
            }}
          >
            <FolderIcon size={15} />
            <span>Return to Workspaces</span>
          </button> */}

          {models.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--ink-3)', fontSize: '12px' }}>
              No models in workspaces
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {projectGroups.map((g) => {
                const isCurrent = g.models.some((m) => m.id === modelId);
                const isCollapsed = !expandedProjects.has(g.pid);
                return (
                  <section key={g.pid} aria-label={`Project ${g.pname}`}>
                    <button
                      type="button"
                      onClick={() => toggleProjectGroup(g.pid)}
                      aria-expanded={!isCollapsed}
                      title={g.pname}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        width: '100%',
                        padding: '4px 2px',
                        marginBottom: isCollapsed ? 0 : '8px',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                        color: isCurrent ? 'var(--accent, #C05621)' : 'var(--ink, #16150F)',
                      }}
                    >
                      {isCollapsed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
                      <FolderIcon size={13} />
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: '12px',
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {g.pname}
                      </span>
                      {isCurrent && (
                        <span
                          style={{
                            fontSize: '9.5px',
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: '999px',
                            background: 'rgba(192, 86, 33, 0.1)',
                            color: 'var(--accent, #C05621)',
                            flexShrink: 0,
                          }}
                        >
                          Current
                        </span>
                      )}
                      <span style={{ fontSize: '11px', color: 'var(--ink-3, #8B857A)', flexShrink: 0 }}>
                        {g.models.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, 1fr)',
                          gap: '8px',
                        }}
                      >
                        {g.models.map((m) => (
                          <div key={m.id} style={{ minWidth: 0 }}>
                            <WorkspaceModelCard
                              model={m}
                              isActive={m.id === modelId}
                              onSelect={(id) => {
                                if (onOpenModel) onOpenModel(id);
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Scene Setting Item */}
          {currentTab === 'scene' && (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <button
                type="button"
                className={`li ${isSelected('scene') ? 'on' : ''}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '5px 12px',
                  border: 'none',
                  outline: 'none',
                  boxShadow: 'none',
                  background: 'transparent',
                  color: isSelected('scene') ? 'var(--accent, #C05621)' : 'var(--ink, #16150F)',
                  fontSize: '10px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                  transition: 'background var(--fast)',
                }}
                onClick={() => onSelectTarget({ t: 'scene' })}
              >
                <BoxIcon size={13} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '10px', fontWeight: isSelected('scene') ? 600 : 400 }}>Scene</span>
              </button>
            </div>
          )}

          {/* Lighting Group */}
          {currentTab === 'light' && (
            <div className={`lgrp ${openGroups.lights ? '' : 'closed'}`}>
              <div className="lgb" style={{ display: 'block' }}>
                {config.lights.length > 0 ? (
                  config.lights.map((l) => {
                    const displayName = l.name;
                    const isSelectedLight = isSelected('light', l.id);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        className={`li ${isSelectedLight ? 'on' : ''}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '5px 12px',
                          fontSize: '10px',
                        }}
                        onClick={() => onSelectTarget({ t: 'light', id: l.id })}
                      >
                        {l.type === 'point' ? (
                          <PointLightIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        ) : l.type === 'spot' ? (
                          <SpotLightIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        ) : l.type === 'directional' ? (
                          <DirectionalLightIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        ) : l.type === 'rectangle' ? (
                          <RectangleLightIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        ) : l.type === 'shadow' ? (
                          <ShadowIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        ) : (
                          <SunIcon size={13} style={{ flexShrink: 0, opacity: l.on ? 1 : 0.4 }} />
                        )}
                        <span className="n" style={{ fontSize: '10px', fontWeight: isSelectedLight ? 600 : 400 }}>{displayName}</span>
                        <span
                          className={`eye ${l.on ? '' : 'off'}`}
                          title={l.on ? `Turn off ${displayName}` : `Turn on ${displayName}`}
                          aria-label={`Toggle ${displayName}`}
                          style={{ marginLeft: 'auto' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLight(l.id);
                          }}
                        >
                          {l.on ? <EyeIcon size={12} /> : <EyeOffIcon size={12} />}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <button
                    type="button"
                    className="li on"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '5px 12px',
                      fontSize: '10px',
                    }}
                    onClick={() => onSelectTarget({ t: 'light', id: 'l1' })}
                  >
                    <SunIcon size={13} style={{ flexShrink: 0 }} />
                    <span className="n" style={{ fontSize: '10px' }}>Environment</span>
                  </button>
                )}
              </div>
            </div>
          )}

      {/* Views Group */}
      {currentTab === 'view' && (
      <div className={`lgrp ${openGroups.views ? '' : 'closed'}`}>
        <button
          className={`lgh ${selectedTarget.t === 'view' ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('views');
            if (config.views.length > 0) {
              onSelectTarget({ t: 'view', id: config.views[0].id });
            }
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <CameraIcon size={13} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>Views</span>
          {config.views.length > 0 && (
            <span
              className={`eye ${config.activeViewId ? '' : 'off'}`}
              title={config.activeViewId ? 'Active view applied (click to reset view)' : 'Apply view to 3D model'}
              aria-label="Toggle views"
              style={{ marginLeft: 'auto', marginRight: 2 }}
              onClick={(e) => {
                e.stopPropagation();
                const mv: any = document.querySelector('model-viewer#mv');
                if (config.activeViewId) {
                  if (mv) {
                    const snap = mv.__originalCameraState;
                    if (snap) {
                      applyCameraSnapshot(mv, snap);
                    } else {
                      mv.cameraOrbit = '28deg 74deg 120%';
                    }
                  }
                  if (onUpdateConfig) {
                    onUpdateConfig((c) => ({ ...c, activeViewId: undefined }));
                  }
                } else if (config.views[0]) {
                  const firstView = config.views[0];
                  if (mv) {
                    const snap = mv.__originalCameraState;
                    if (snap?.target) {
                      mv.cameraTarget = snap.target;
                    }
                    mv.cameraOrbit = firstView.orbit;
                  }
                  onSelectTarget({ t: 'view', id: firstView.id });
                  if (onUpdateConfig) {
                    onUpdateConfig((c) => ({ ...c, activeViewId: firstView.id }));
                  }
                }
              }}
            >
            </span>
          )}
          <span
            className="add"
            aria-label="Add view"
            title="Save current view"
            style={{ marginLeft: config.views.length > 0 ? 0 : 'auto' }}
            onClick={(e) => {
              e.stopPropagation();
              onAddView();
            }}
          >
            <PlusIcon size={13} />
          </span>
        </button>
        <div className="lgb">
          {config.views.map((v) => {
            const isViewActive = config.activeViewId === v.id;
            return (
              <button
                key={v.id}
                className={`li ${isSelected('view', v.id) ? 'on' : ''}`}
                onClick={() => {
                  onSelectTarget({ t: 'view', id: v.id });
                  const mv: any = document.querySelector('model-viewer#mv');
                  if (mv) {
                    const snap = mv.__originalCameraState;
                    if (snap?.target) {
                      mv.cameraTarget = snap.target;
                    }
                    mv.cameraOrbit = v.orbit;
                  }
                  if (onUpdateConfig) {
                    onUpdateConfig((c) => ({ ...c, activeViewId: v.id }));
                  }
                }}
              >
                {/* <CameraIcon size={13} /> */}
                <span className="n">{v.name}</span>
                <span
                  className={`eye ${isViewActive ? '' : 'off'}`}
                  title={isViewActive ? `Active view: ${v.name} (Click to reset view)` : `Apply view: ${v.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const mv: any = document.querySelector('model-viewer#mv');
                    if (isViewActive) {
                      if (mv) {
                        const snap = mv.__originalCameraState;
                        if (snap) {
                          applyCameraSnapshot(mv, snap);
                        } else {
                          mv.cameraOrbit = '28deg 74deg 120%';
                        }
                      }
                      if (onUpdateConfig) {
                        onUpdateConfig((c) => ({ ...c, activeViewId: undefined }));
                      }
                    } else {
                      if (mv) {
                        const snap = mv.__originalCameraState;
                        if (snap?.target) {
                          mv.cameraTarget = snap.target;
                        }
                        mv.cameraOrbit = v.orbit;
                      }
                      onSelectTarget({ t: 'view', id: v.id });
                      if (onUpdateConfig) {
                        onUpdateConfig((c) => ({ ...c, activeViewId: v.id }));
                      }
                    }
                  }}
                >
                  {isViewActive ? <EyeIcon size={13} /> : <EyeOffIcon size={13} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* Variants Group */}
      {currentTab === 'variant' && (
      <div className={`lgrp ${openGroups.variants ? '' : 'closed'}`}>
        <button
          className={`lgh ${selectedTarget.t === 'variant' ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('variants');
            onSelectTarget({ t: 'variant', id: config.activeVariant });
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <PaletteIcon size={13} style={{ flexShrink: 0 }} />
          <span>Variants</span>
          <span
            className="add"
            aria-label="Add variant"
            title="Add Variant"
            onClick={(e) => {
              e.stopPropagation();
              onAddVariant();
            }}
          >
            <PlusIcon size={13} />
          </span>
        </button>
        <div className="lgb">
          {config.variants.map((v) => (
            <button
              key={v.id}
              className={`li ${v.id === config.activeVariant ? 'on' : ''}`}
              onClick={() => {
                if (onUpdateConfig) {
                  onUpdateConfig((prev) => ({ ...prev, activeVariant: v.id, activeViewId: undefined }));
                }
                onSelectTarget({ t: 'variant', id: v.id });
              }}
            >
              {(() => {
                const variantImg = v.customImage || v.thumbnail || v.image;
                return (
                  <span
                    className="sw"
                    style={{
                      background: variantImg
                        ? `#ffffff url("${variantImg}") center/cover no-repeat`
                        : (v.hex || 'var(--ink)'),
                      border: variantImg ? '1px solid rgba(0,0,0,0.15)' : 'none',
                    }}
                  />
                );
              })()}
              <span className="n">{v.label}</span>
              {v.src && (
                <span
                  title={`3D Model: ${v.fileName || 'model.glb'}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    color: 'var(--ink-3)',
                    marginLeft: 'auto',
                    marginRight: '4px',
                  }}
                >
                  <BoxIcon size={12} />
                </span>
              )}
              {config.variants.length > 1 && onDeleteVariant && (
                <span
                  title="Delete"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '2px 4px',
                    borderRadius: '3px',
                    color: 'var(--ink-3)',
                    marginLeft: v.src ? '2px' : 'auto',
                    opacity: 0.7,
                    cursor: 'pointer',
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteVariant(v.id);
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--red, #B23B2E)')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--ink-3)')}
                >
                  <TrashIcon size={11} />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* Materials Group */}
      {(currentTab === 'material' || currentTab === 'part') && (
      <div className="lgrp">
        {/* Search stands in place of the group heading. */}
        <div className="msearch">
          <SearchIcon size={13} />
          <input
            type="text"
            value={materialSearch}
            onChange={(e) => setMaterialSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMaterialSearch('');
            }}
            placeholder="Search materials"
            aria-label="Search materials"
            spellCheck={false}
          />
          {materialSearch && (
            <button type="button" aria-label="Clear search" title="Clear search" onClick={() => setMaterialSearch('')}>
              ×
            </button>
          )}
        </div>
        <div className="lgb">
          {materialQuery && (materialTree.length > 0 ? shownTree.length : shownFlat.length) === 0 ? (
            <div className="lempty">No materials match "{materialSearch.trim()}"</div>
          ) : materialTree.length > 0 ? (
            shownTree.map((g) => {
              // Search results are always shown open.
              const open = !!materialQuery || !collapsedMatGroups.has(g.id);
              return (
                <div key={g.id} className="mgroup">
                  <button
                    type="button"
                    className={`mgh ${open ? 'open' : ''}`}
                    onClick={() => toggleMatGroup(g.id)}
                    title={`${readableName(g.name)}: ${g.materials.length} material${g.materials.length === 1 ? '' : 's'}`}
                    aria-expanded={open}
                  >
                    {open ? <ChevronDownIcon size={10} /> : <ChevronRightIcon size={10} />}
                    <FolderIcon size={12} style={{ flexShrink: 0 }} />
                    <span className="mgn">{g.name}</span>
                    {renderGroupActions(g)}
                  </button>
                  {open && g.materials.map((matName) => renderMaterialRow(matName, true))}
                </div>
              );
            })
          ) : listedMaterials.length > 0 ? (
            shownFlat.map((matName) => renderMaterialRow(matName, false))
          ) : (
            <button
              className={`li ${isSelected('material') ? 'on' : ''}`}
              onClick={() => {
                const active = isSelected('material');
                const isHighlightDisabled = active && (selectedTarget as any).highlightDisabled === true;
                if (active) {
                  if (!isHighlightDisabled) {
                    onSelectTarget({ t: 'material', id: 'Default Material', highlightDisabled: true });
                  } else {
                    onSelectTarget({ t: 'material', id: 'Default Material', highlightDisabled: false });
                  }
                } else {
                  onSelectTarget({ t: 'material', id: 'Default Material', highlightDisabled: false });
                }
              }}
            >
              <PaletteIcon size={13} />
              <span className="n">PBR Material Editor</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* Model Parts Explorer Group */}
      {/* <div className={`lgrp ${openGroups.parts ? '' : 'closed'}`}>
        <button
          className={`lgh ${selectedTarget.t === 'part' ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('parts');
            if (displayMaterials.length > 0) {
              onSelectTarget({ t: 'part', id: displayMaterials[0] });
            }
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <LayersIcon size={13} style={{ flexShrink: 0 }} />
          <span>Model Parts</span>
        </button>
        <div className="lgb">
          {displayMaterials.length > 0 ? (
            displayMaterials.map((name, idx) => {
              const active = isSelected('part', name) || (selectedTarget.t === 'material' && 'id' in selectedTarget && selectedTarget.id === name);
              const isHidden = config.hiddenParts?.includes(name);
              return (
                <button
                  key={name + idx}
                  className={`li ${active ? 'on' : ''}`}
                  style={{ opacity: isHidden ? 0.55 : 1 }}
                  onClick={() => {
                    if (active) {
                      onSelectTarget({ t: 'scene' });
                      if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
                    } else {
                      onSelectTarget({ t: 'material', id: name });
                      if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: name }));
                    }
                  }}
                  onDoubleClick={() => {
                    onSelectTarget({ t: 'scene' });
                    if (onUpdateConfig) onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
                  }}
                  title={active ? 'Click or double click to deselect' : `Select ${name}`}
                >
                  <LayersIcon size={13} />
                  <span className="n" style={{ textDecoration: isHidden ? 'line-through' : 'none' }}>
                    {name} Mesh
                  </span>
                  <span
                    className={`eye ${isHidden ? 'off' : ''}`}
                    title={isHidden ? `Show ${name} mesh` : `Hide ${name} mesh`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onUpdateConfig) {
                        onUpdateConfig((prev) => {
                          const currentHidden = prev.hiddenParts || [];
                          const nextHidden = currentHidden.includes(name)
                            ? currentHidden.filter((p) => p !== name)
                            : [...currentHidden, name];
                          return { ...prev, hiddenParts: nextHidden };
                        });
                      }
                      if (onTogglePartVisibility) {
                        onTogglePartVisibility(name);
                      }
                    }}
                  >
                    {isHidden ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="lempty">Default Geometry</div>
          )}
        </div>
      </div> */}

      {/* Hotspots Group */}
      {currentTab === 'hotspot' && (
      <div className={`lgrp ${openGroups.hotspots ? '' : 'closed'}`}>
        <button
          className={`lgh ${selectedTarget.t === 'hotspot' ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('hotspots');
            if (scopedHotspots.length > 0) {
              onSelectTarget({ t: 'hotspot', id: scopedHotspots[0].id });
            }
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <PinIcon size={13} style={{ flexShrink: 0 }} />
          <span>Hotspots</span>
          <span
            className="add"
            aria-label="Add hotspot"
            title="Place new hotspot"
            onClick={(e) => {
              e.stopPropagation();
              onStartPlaceHotspot();
            }}
          >
            <PlusIcon size={13} />
          </span>
        </button>
        <div className="lgb">
          {scopedHotspots.length > 0 ? (
            <>
              {scopedHotspots.map((h, i) => {
                const isHidden = h.visible === false;
                return (
                  <button
                    key={h.id}
                    className={`li ${isSelected('hotspot', h.id) ? 'on' : ''}`}
                    onClick={() => onSelectTarget({ t: 'hotspot', id: h.id })}
                  >
                    <PinIcon size={13} style={{ opacity: isHidden ? 0.4 : 1 }} />
                    <span
                      className="n"
                      style={{
                        textDecoration: isHidden ? 'line-through' : 'none',
                        opacity: isHidden ? 0.55 : 1,
                      }}
                    >
                      {hotspotLabel(h.label, i)}
                    </span>
                    {/* <span
                      className="eye"
                      role="button"
                      title={`Delete ${hotspotLabel(h.label, i)}`}
                      aria-label={`Delete ${hotspotLabel(h.label, i)}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!onUpdateConfig) return;
                        if (!window.confirm(`Delete ${hotspotLabel(h.label, i)}?`)) return;
                        onUpdateConfig((prev) => ({
                          ...prev,
                          hotspots: prev.hotspots.filter((item) => item.id !== h.id),
                        }));
                        if (isSelected('hotspot', h.id)) {
                          // Stay in hotspot settings: on the next hotspot, or the empty settings.
                          const next = scopedHotspots.find((item) => item.id !== h.id);
                          onSelectTarget({ t: 'hotspot', id: next ? next.id : 'new' });
                        }
                        showToast('Hotspot deleted');
                      }}
                    >
                      <TrashIcon size={13} />
                    </span> */}
                    <span
                      className={`eye ${isHidden ? 'off' : ''}`}
                      title={isHidden ? `Show ${h.label || 'hotspot'}` : `Hide ${h.label || 'hotspot'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onUpdateConfig) {
                          onUpdateConfig((prev) => ({
                            ...prev,
                            hotspots: prev.hotspots.map((item) =>
                              item.id === h.id ? { ...item, visible: isHidden ? true : false } : item
                            ),
                          }));
                        }
                      }}
                    >
                      {isHidden ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
                    </span>
                  </button>
                );
              })}
            </>
          ) : null}
        </div>
      </div>
      )}

      {/* Animation Group */}
      {currentTab === 'anim' && (
      <div className={`lgrp ${openGroups.anim ? '' : 'closed'}`}>
        <button
          className={`lgh ${selectedTarget.t === 'anim' ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('anim');
            onSelectTarget({ t: 'anim' });
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <PlayIcon size={13} style={{ flexShrink: 0 }} />
          <span>Animation</span>
          <span
            className="add"
            aria-label="Create animation"
            title="Create new animation clip"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTarget({ t: 'anim' });
            }}
          >
            <PlusIcon size={13} />
          </span>
        </button>
        <div className="lgb">
          {/* Imported Clips */}
          {(() => {
            const deletedImported = config.animation?.deletedImportedClips || [];
            const visibleImported = availableAnimations.filter((n) => !deletedImported.includes(n));
            if (visibleImported.length === 0) return null;
            return (
              <div style={{ marginBottom: '4px' }}>
                <div style={{ padding: '3px 8px', fontSize: '9.5px', fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.5px' }}>
                  IMPORTED
                </div>
                {visibleImported.map((animName) => {
                  const isCurrentActive =
                    config.animation?.activeClipType === 'imported' && config.animation?.clip === animName;
                  const isPlaying = isCurrentActive && Boolean(config.animation?.playing);

                  return (
                    <button
                      key={`imp_${animName}`}
                      className={`li ${isSelected('anim', animName) ? 'on' : ''}`}
                      onClick={() => {
                        onSelectTarget({ t: 'anim', id: animName, clipType: 'imported' });
                        if (onUpdateConfig) {
                          onUpdateConfig((prev) => ({
                            ...prev,
                            animation: {
                              ...prev.animation,
                              activeClipId: null,
                              activeClipType: 'imported',
                              clip: animName,
                              playing: true,
                            },
                          }));
                        }
                      }}
                      title={`Select and play ${animName}`}
                    >
                      <PlayIcon size={13} style={{ color: isPlaying ? 'var(--accent, #C05621)' : 'inherit' }} />
                      <span className="n">{animName}</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          width: '20px',
                          height: '20px',
                          display: 'grid',
                          placeItems: 'center',
                          borderRadius: '4px',
                          background: isPlaying ? 'var(--accent-bg, #FBEEE5)' : 'transparent',
                          color: isPlaying ? 'var(--accent, #C05621)' : 'var(--ink-3)',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTarget({ t: 'anim', id: animName, clipType: 'imported' });
                          if (onUpdateConfig) {
                            onUpdateConfig((prev) => ({
                              ...prev,
                              animation: {
                                ...prev.animation,
                                activeClipId: null,
                                activeClipType: 'imported',
                                clip: animName,
                                playing: isCurrentActive ? !prev.animation?.playing : true,
                              },
                            }));
                          }
                        }}
                        title={isPlaying ? 'Pause animation' : 'Play animation'}
                      >
                        {isPlaying ? <PauseIcon size={11} /> : <PlayIcon size={11} />}
                      </span>

                      <span
                        style={{
                          marginLeft: '4px',
                          width: '20px',
                          height: '20px',
                          display: 'grid',
                          placeItems: 'center',
                          borderRadius: '4px',
                          color: 'var(--ink-3)',
                          cursor: 'pointer',
                          opacity: 0.6,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.opacity = '1';
                          e.currentTarget.style.color = '#ef4444';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.opacity = '0.6';
                          e.currentTarget.style.color = 'var(--ink-3)';
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onUpdateConfig) {
                            onUpdateConfig((prev) => {
                              const nextDeleted = Array.from(
                                new Set([...(prev.animation?.deletedImportedClips || []), animName])
                              );
                              const wasActive = prev.animation?.clip === animName;
                              return {
                                ...prev,
                                animation: {
                                  ...prev.animation,
                                  deletedImportedClips: nextDeleted,
                                  ...(wasActive
                                    ? { clip: null, activeClipId: null, activeClipType: undefined, playing: false }
                                    : {}),
                                },
                              };
                            });
                            if (isSelected('anim', animName)) {
                              onSelectTarget({ t: 'anim' });
                            }
                            const mv = document.getElementById('mv') as any;
                            if (mv && mv.animationName === animName && mv.pause) {
                              mv.pause();
                            }
                            showToast(`Animation "${animName}" deleted`);
                          }
                        }}
                        title={`Delete "${animName}"`}
                      >
                        <TrashIcon size={11} />
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* Created Clips: Only display 'Animation 1' */}
          {(() => {
            const rawCreated = config.animation?.createdClips || [];
            const displayClips = rawCreated.filter((c) => c.name === 'Animation 1' || c.id === 'Animation 1');
            if (displayClips.length === 0) return null;
            return (
              <div>
                <div style={{ padding: '3px 8px', fontSize: '9.5px', fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.5px' }}>
                  CREATED
                </div>
                {displayClips.map((c) => {
                  const isCurrentActive =
                    config.animation?.activeClipId === c.id ||
                    config.animation?.clip === c.name ||
                    config.animation?.clip === c.id;
                  const isPlaying = isCurrentActive && Boolean(config.animation?.playing);

                  return (
                    <button
                      key={c.id}
                      className={`li ${isSelected('anim', c.id) || isSelected('anim', c.name) ? 'on' : ''}`}
                      onClick={() => {
                        onSelectTarget({ t: 'anim', id: c.id, clipType: 'created' });
                        if (onUpdateConfig) {
                          onUpdateConfig((prev) => ({
                            ...prev,
                            animation: {
                              ...prev.animation,
                              activeClipId: c.id,
                              activeClipType: 'created',
                              clip: c.name,
                              playing: true,
                              time: 0,
                            },
                          }));
                        }
                      }}
                      title={`Select and play ${c.name}`}
                    >
                      <span className="n">{c.name}</span>
                      <span className="ct">{c.duration}s</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          width: '20px',
                          height: '20px',
                          display: 'grid',
                          placeItems: 'center',
                          borderRadius: '4px',
                          background: isPlaying ? 'var(--accent-bg, #FBEEE5)' : 'transparent',
                          color: isPlaying ? 'var(--accent, #C05621)' : 'var(--ink-3)',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTarget({ t: 'anim', id: c.id, clipType: 'created' });
                          if (onUpdateConfig) {
                            onUpdateConfig((prev) => {
                              const currentActive = prev.animation?.activeClipId === c.id;
                              const nextPlaying = currentActive ? !prev.animation?.playing : true;
                              return {
                                ...prev,
                                animation: {
                                  ...prev.animation,
                                  activeClipId: c.id,
                                  activeClipType: 'created',
                                  clip: c.name,
                                  playing: nextPlaying,
                                  time:
                                    nextPlaying && (prev.animation?.time ?? 0) >= (c.duration || 4)
                                      ? 0
                                      : prev.animation?.time ?? 0,
                                },
                              };
                            });
                          }
                        }}
                        title={isPlaying ? 'Pause animation' : 'Play animation'}
                      >
                        {isPlaying ? <PauseIcon size={11} /> : <PlayIcon size={11} />}
                      </span>

                      <span
                        style={{
                          marginLeft: '4px',
                          width: '20px',
                          height: '20px',
                          display: 'grid',
                          placeItems: 'center',
                          borderRadius: '4px',
                          color: 'var(--ink-3)',
                          cursor: 'pointer',
                          opacity: 0.6,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.opacity = '1';
                          e.currentTarget.style.color = '#ef4444';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.opacity = '0.6';
                          e.currentTarget.style.color = 'var(--ink-3)';
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onUpdateConfig) {
                            onUpdateConfig((prev) => {
                              const remaining = (prev.animation?.createdClips || []).filter((x) => x.id !== c.id);
                              const nextActive = remaining[0] || null;
                              return {
                                ...prev,
                                animation: {
                                  ...prev.animation,
                                  activeClipId: nextActive ? nextActive.id : null,
                                  activeClipType: nextActive ? 'created' : undefined,
                                  clip: nextActive ? nextActive.name : null,
                                  playing: false,
                                  time: 0,
                                  createdClips: remaining,
                                },
                              };
                            });
                            const mv = document.getElementById('mv') as any;
                            if (mv) {
                              resetModelTransforms(mv);
                              if (mv.pause) mv.pause();
                            }
                          }
                        }}
                        title={`Delete "${c.name}"`}
                      >
                        <TrashIcon size={11} />
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {availableAnimations.filter((n) => !(config.animation?.deletedImportedClips || []).includes(n)).length === 0 &&
            (!config.animation?.createdClips || config.animation.createdClips.length === 0) && (
            <button
              className="lempty"
              style={{ width: '100%', textAlign: 'center', cursor: 'pointer', background: 'transparent', border: 'none', padding: '8px', color: 'var(--accent, #C05621)' }}
              onClick={() => onSelectTarget({ t: 'anim' })}
            >
              + Create first animation
            </button>
          )}
        </div>
      </div>
      )}

      {/* Delivery & History Group */}
      {['version', 'ar', 'share', 'inspect'].includes(currentTab) && (
      <div className={`lgrp ${openGroups.delivery ? '' : 'closed'}`}>
        <button
          className={`lgh ${['version', 'ar', 'share', 'inspect'].includes(selectedTarget.t) ? 'on' : ''}`}
          onClick={() => {
            toggleGroup('delivery');
            onSelectTarget({ t: 'version' });
          }}
        >
          <ChevronDownIcon size={11} className="cv" />
          <HistoryIcon size={13} style={{ flexShrink: 0 }} />
          <span>Delivery &amp; History</span>
        </button>
        <div className="lgb">
          <button
            className={`li ${isSelected('version') ? 'on' : ''}`}
            onClick={() => onSelectTarget({ t: 'version' })}
          >
            <HistoryIcon size={13} />
            <span className="n">Version history</span>
          </button>
          <button
            className={`li ${isSelected('ar') ? 'on' : ''}`}
            onClick={() => onSelectTarget({ t: 'ar' })}
          >
            <BoxIcon size={13} />
            <span className="n">AR</span>
          </button>
          {/* <button
            className={`li ${isSelected('share') ? 'on' : ''}`}
            onClick={() => onSelectTarget({ t: 'share' })}
          >
            <ShareIcon size={13} />
            <span className="n">Share &amp; embed</span>
          </button> */}
          <button
            className={`li ${isSelected('inspect') ? 'on' : ''}`}
            onClick={() => onSelectTarget({ t: 'inspect' })}
          >
            <ChartIcon size={13} />
            <span className="n">Inspect</span>
          </button>
        </div>
      </div>
      )}
        </>
      )}
    </aside>
  );
};
