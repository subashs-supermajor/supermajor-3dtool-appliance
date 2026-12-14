import React, { useRef, useState, useEffect } from 'react';
import { ModelItem, ProjectItem } from '../../types';
import { useStore } from '../../state/store';
import {
  GridIcon,
  ArchiveIcon,
  CloseIcon,
  PlusIcon,
  MoreDotsIcon,
  FolderIcon,
  UploadIcon,
  CheckCircleIcon,
  AlertTriangleIcon,
  EyeIcon,
  RotateCwIcon,
  BoxIcon,
  ClockIcon,
} from '../icons';
import { Menu } from '../common/Menu';
import { ConfirmDeleteModal } from '../modals/ConfirmDeleteModal';
import { TrashIcon } from '../icons';
import { WorkspaceInvitationsCard } from '../common/WorkspaceInvitationsCard';
import { getProjectLastWorked } from '../../utils/dateFormat';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { getDefaultProjectModelSrc } from '../../utils/modelFallback';
import { CardModel, CardLoader, DelayedThumb } from '../common/CardModel';
import { isProjectLive } from '../../utils/publishState';
import { getPublicPath } from '../../utils/slugify';
import { copyToClipboard } from '../../utils/clipboard';
import { Copy } from 'lucide-react';
import { ViewModeToggle, useCollectionViewMode } from '../common/ViewModeToggle';

/** The live project's public address on this site, or null before it is published. */
const getLiveUrl = (project: ProjectItem): string | null => {
  // Published, and Share to web has not been switched off since.
  if (!isProjectLive(project) || project.shareToWeb === false) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (project.ownerUsername && project.projectSlug) {
    return `${origin}${getPublicPath(project.ownerUsername, project.projectSlug)}`;
  }
  const url = project.publicUrl || '';
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      return `${origin}${u.pathname}${u.search}`;
    } catch {
      return url;
    }
  }
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
};

/** "Live link" row in a project's menu: click the text to open it in a new tab, click the icon to copy it. */
const LiveLinkRow: React.FC<{ url: string; onCopied: (ok: boolean) => void; onOpened: () => void }> = ({
  url,
  onCopied,
  onOpened,
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="mi"
      style={{ cursor: 'pointer', justifyContent: 'space-between' }}
      onClick={(e) => {
        e.stopPropagation();
        window.open(url, '_blank', 'noopener,noreferrer');
        onOpened();
      }}
    >
      <span>Live link</span>
      <button
        type="button"
        aria-label="Copy live link"
        title={copied ? 'Copied' : 'Copy link'}
        onClick={async (e) => {
          e.stopPropagation();
          const ok = await copyToClipboard(url);
          if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }
          onCopied(ok);
        }}
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 22,
          height: 22,
          flexShrink: 0,
          borderRadius: 'var(--r-sm)',
          border: 'none',
          background: 'transparent',
          color: copied ? 'var(--green, #4A7C59)' : 'var(--ink-3)',
          cursor: 'pointer',
        }}
      >
        {copied ? <CheckCircleIcon size={13} /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </div>
  );
};

const ProjectThumbnail: React.FC<{ project: ProjectItem }> = ({ project }) => {
  const heroModel = project.models?.[0];
  const heroImage =
    heroModel?.customImage ||
    heroModel?.thumbnail ||
    heroModel?.cfg?.variants?.[0]?.customImage ||
    heroModel?.cfg?.variants?.[0]?.thumbnail ||
    heroModel?.cfg?.variants?.[0]?.image;

  if (heroImage) {
    return (
      <img
        src={heroImage}
        alt={project.name}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', background: 'transparent' }}
      />
    );
  }

  const hasImportedModel = Boolean(heroModel?.src && heroModel.src.trim() !== '');

  const [src, setSrc] = useState<string>(() => {
    if (!hasImportedModel) return '';
    if (heroModel?.src && !heroModel.src.startsWith('blob:')) return heroModel.src;
    if (heroModel?.src && isLiveBlobUrl(heroModel.src)) return heroModel.src;
    return '';
  });

  useEffect(() => {
    let isCancelled = false;
    const resolve = async () => {
      if (!hasImportedModel || !heroModel) {
        if (!isCancelled) setSrc('');
        return;
      }
      if (heroModel.src && (!heroModel.src.startsWith('blob:') || isLiveBlobUrl(heroModel.src))) {
        if (!isCancelled) setSrc(heroModel.src);
        return;
      }
      if (heroModel.id) {
        const liveBlob = await getOrRestoreLiveBlobUrl(heroModel.id);
        if (liveBlob && !isCancelled) {
          setSrc(liveBlob);
          return;
        }
      }
      if (!isCancelled) {
        setSrc(getDefaultProjectModelSrc(project.cat, project.name || heroModel?.name));
      }
    };
    resolve();
    return () => {
      isCancelled = true;
    };
  }, [hasImportedModel, heroModel?.src, heroModel?.id, project.cat, project.name, heroModel?.name]);

  // The stored file is still being read back after a refresh.
  if (hasImportedModel && !src) return <CardLoader />;

  if (!hasImportedModel) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', color: 'var(--ink-3)' }}>
        <BoxIcon size={26} strokeWidth={1.5} style={{ opacity: 0.35 }} />
        <span style={{ fontSize: '12px', fontWeight: 500, opacity: 0.75 }}>No 3D model</span>
      </div>
    );
  }

  return (
    <CardModel
            viewerProps={{
              src: src,
              'camera-orbit': '28deg 74deg 115%',
              'camera-target': 'auto auto auto',
              'environment-image': 'neutral',
              'shadow-intensity': '0.8',
              exposure: '1',
              'interaction-prompt': 'none',
              loading: 'lazy',
              'disable-zoom': true,
              'disable-pan': true,
              style: { width: '100%', height: '100%', pointerEvents: 'none' },
              alt: project.name,
            }}
          />
  );
};

interface HomeViewProps {
  searchQuery: string;
  onOpenProject: (projectId: string) => void;
  onOpenNewProject: () => void;
  onOpenUpload: (projectId?: string) => void;
  onOpenAllModels: () => void;
  onOpenRenameProject: (project: ProjectItem) => void;
  onOpenRenameModel: (model: ModelItem) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  searchQuery,
  onOpenProject,
  onOpenNewProject,
  onOpenUpload,
  onOpenAllModels,
  onOpenRenameProject,
  onOpenRenameModel,
}) => {
  const { org, projects, activity, deleteProject, deleteProjects, moveModelToBin, archiveProject, refreshProjects, showToast } = useStore();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [activeMenuProject, setActiveMenuProject] = useState<ProjectItem | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<ProjectItem | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [viewMode, setViewMode] = useCollectionViewMode();

  // Select mode: pick several projects and delete them together.
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [modelToDelete, setModelToDelete] = useState<{ model: ModelItem; project: ProjectItem } | null>(null);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };
  const toggleSelected = (pid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  useEffect(() => {
    if (!selectMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmBulkDeleteOpen) exitSelectMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectMode, confirmBulkDeleteOpen]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    refreshProjects();
    // showToast('Projects refreshed');
    setTimeout(() => {
      setIsRefreshing(false);
    }, 600);
  };

  const allModels = projects.flatMap((p) => p.models);
  const needsAttentionCount = allModels.filter((m) => m.status !== 'published').length;

  const filteredProjects = projects.filter((p) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q) || p.cat.toLowerCase().includes(q);
  });

  // Only projects still on screen count as selected (search or deletes can hide some).
  const selectedProjects = filteredProjects.filter((p) => selectedIds.has(p.id));
  const allVisibleSelected = filteredProjects.length > 0 && selectedProjects.length === filteredProjects.length;
  const selectedModelCount = selectedProjects.reduce((n, p) => n + (p.models?.length || 0), 0);

  const catTint: Record<string, string> = {
    Eyewear: 'slate',
    Watches: 'ochre',
    Jewelry: 'purple',
    Handbags: 'clay',
    Footwear: 'moss',
    Other: 'slate',
  };

  const tiles = [
    {
      k: 'Models',
      v: allModels.length,
      m: `of ${org.models.t} on ${org.plan}`,
      t: 'slate',
      icon: <GridIcon size={15} />,
      pct: allModels.length / org.models.t,
    },
    {
      k: 'Storage',
      v: `${org.storage.u.toFixed(1)} GB`,
      m: `of ${org.storage.t} GB`,
      t: 'moss',
      icon: <ArchiveIcon size={15} />,
      pct: org.storage.u / org.storage.t,
    },
    {
      k: 'Views this month',
      v: org.views.toLocaleString(),
      m: 'across 4 embeds',
      t: 'ochre',
      icon: <EyeIcon size={15} />,
      pct: null,
    },
    {
      k: 'Needs attention',
      v: needsAttentionCount,
      m: 'drafts and warnings',
      t: 'clay',
      icon: <AlertTriangleIcon size={15} />,
      pct: null,
    },
  ];

  const activeLiveUrl = activeMenuProject ? getLiveUrl(activeMenuProject) : null;

  const projectMenuItems = activeMenuProject
    ? [
        // Live projects show their public address first: open it or copy it.
        ...(activeLiveUrl
          ? [
              {
                content: (
                  <LiveLinkRow
                    url={activeLiveUrl}
                    onOpened={() => setActiveMenuProject(null)}
                    onCopied={(ok) => showToast(ok ? 'Live link copied' : 'Could not copy the link')}
                  />
                ),
              },
              { sep: true },
            ]
          : []),
        {
          text: 'Open',
          run: () => onOpenProject(activeMenuProject.id),
        },
        {
          text: 'Rename project',
          run: () => onOpenRenameProject(activeMenuProject),
        },
        // One model: rename it directly. Several: list them so the right one is picked.
        ...(activeMenuProject.models.length === 1
          ? [{ text: 'Rename model', run: () => onOpenRenameModel(activeMenuProject.models[0]) }]
          : activeMenuProject.models.length > 1
            ? [
                { sep: true },
                { label: 'Rename model' },
                ...activeMenuProject.models.map((m) => ({
                  text: m.name || 'Untitled Model',
                  run: () => onOpenRenameModel(m),
                })),
                { sep: true },
              ]
            : []),
        {
          text: 'Upload model',
          icon: <UploadIcon size={14} />,
          run: () => onOpenUpload(activeMenuProject.id),
        },
        {
          text: 'Archive',
          icon: <ArchiveIcon size={14} />,
          run: () => archiveProject(activeMenuProject.id),
        },
        { sep: true },
        ...(activeMenuProject.models.length === 1
          ? [
              {
                text: 'Delete model',
                icon: <TrashIcon size={14} />,
                danger: true,
                run: () => setModelToDelete({ model: activeMenuProject.models[0], project: activeMenuProject }),
              },
            ]
          : activeMenuProject.models.length > 1
            ? [
                { label: 'Delete model' },
                ...activeMenuProject.models.map((m) => ({
                  text: m.name || 'Untitled Model',
                  icon: <TrashIcon size={14} />,
                  danger: true,
                  run: () => setModelToDelete({ model: m, project: activeMenuProject }),
                })),
                { sep: true },
              ]
            : []),
        {
          text: 'Delete project',
          icon: <TrashIcon size={14} />,
          danger: true,
          run: () => setProjectToDelete(activeMenuProject),
        },
      ]
    : [];

  return (
    <div>
      <WorkspaceInvitationsCard />
      {/* {!bannerDismissed && needsAttentionCount > 0 && (
        <div className="banner">
          <div>
            <h3>
              {needsAttentionCount} model{needsAttentionCount > 1 ? 's' : ''} waiting to go live
            </h3>
            <p>
              One asset is over its triangle budget and the rest are still drafts. Clearing them takes a few minutes each.
            </p>
            <button className="btn btn-pri" onClick={onOpenAllModels}>
              Review models
            </button>
          </div>
          <div className="art">
            <svg width="188" height="104" viewBox="0 0 188 104" fill="none">
              <rect x="6" y="26" width="52" height="52" rx="9" fill="#fff" opacity=".55" />
              <rect x="46" y="14" width="64" height="64" rx="11" fill="#fff" opacity=".8" />
              <rect x="102" y="26" width="52" height="52" rx="9" fill="#fff" opacity=".55" />
              <path
                d="M78 34l20 11v22L78 78 58 67V45z"
                fill="none"
                stroke="#C05621"
                strokeWidth="1.6"
                strokeLinejoin="round"
                opacity=".85"
              />
              <path
                d="M58 45l20 11 20-11M78 56v22"
                stroke="#C05621"
                strokeWidth="1.6"
                strokeLinejoin="round"
                opacity=".5"
              />
              <circle cx="150" cy="22" r="5" fill="#C05621" opacity=".3" />
              <circle cx="20" cy="88" r="3.5" fill="#C05621" opacity=".22" />
            </svg>
          </div>
          <button
            className="x"
            aria-label="Dismiss banner"
            onClick={() => setBannerDismissed(true)}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )} */}

      <div className="phead">
        <div>
          <h1>Home</h1>
          <div className="sub">Projects group models by collection or brief.</div>
        </div>
      </div>

      {/* <div className="tiles">
        {tiles.map((tile, idx) => {
          const fg = `var(--${tile.t})`;
          const bg = `var(--${tile.t}-bg)`;
          return (
            <div key={idx} className="tile">
              <div className="ti" style={{ background: bg, color: fg }}>
                {tile.icon}
              </div>
              <div className="k">{tile.k}</div>
              <div className="v">{tile.v}</div>
              <div className="m">{tile.m}</div>
              {tile.pct != null && (
                <div className="tbar">
                  <i
                    style={{
                      width: `${Math.min(100, tile.pct * 100)}%`,
                      background: tile.pct > 0.8 ? 'var(--yellow)' : fg,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div> */}

      <div className="sechead" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h2>Projects</h2>
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '999px',
              background: 'var(--sunken)',
              color: 'var(--ink-2)',
              border: '1px solid var(--line)',
            }}
          >
            {filteredProjects.length}
          </span>
        </div>
        {selectMode ? (
          <div className="select-bar" role="toolbar" aria-label="Selected projects">
            <span className="select-bar__count" aria-live="polite">
              {selectedProjects.length} selected
            </span>
            <button
              type="button"
              className="btn btn-sec select-bar__btn"
              onClick={() =>
                setSelectedIds(allVisibleSelected ? new Set() : new Set(filteredProjects.map((p) => p.id)))
              }
              disabled={filteredProjects.length === 0}
            >
              {allVisibleSelected ? 'Clear selection' : 'Select all'}
            </button>
            <button
              type="button"
              className="btn select-bar__btn select-bar__delete"
              onClick={() => setConfirmBulkDeleteOpen(true)}
              disabled={selectedProjects.length === 0}
            >
              <TrashIcon size={13} />
              <span>Delete{selectedProjects.length > 0 ? ` (${selectedProjects.length})` : ''}</span>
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
              disabled={filteredProjects.length === 0}
              title="Select several projects to delete them together"
            >
              <CheckCircleIcon size={13} />
              <span>Select</span>
            </button>
            <button
              type="button"
              className="btn btn-sec"
              onClick={handleRefresh}
              title="Refresh projects"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                height: '30px',
                padding: '0 12px',
                fontSize: '12px',
                fontWeight: 500,
                borderRadius: '8px',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
              }}
            >
              <RotateCwIcon
                size={13}
                style={{
                  transition: 'transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)',
                  transform: isRefreshing ? 'rotate(360deg)' : 'rotate(0deg)',
                }}
              />
              <span>Refresh</span>
            </button>
          </div>
        )}
      </div>

      {viewMode === 'grid' && (
      <div className="grid g4">
        {!selectMode && (
        <button className="newcard" onClick={onOpenNewProject} aria-label="Create new project">
          <div className="ic">
            <PlusIcon size={18} />
          </div>
          <div className="newcard-title">New project</div>
          <div className="newcard-sub">
            Group models by collection
          </div>
        </button>
        )}

        {filteredProjects.map((p, cardIndex) => {
          const t = catTint[p.cat] || 'slate';
          const fg = `var(--${t})`;
          const bg = `var(--${t}-bg)`;
          const liveCount = p.models.filter((m) => m.status === 'published').length;
          const heroModel = p.models[0];
          const isSelected = selectMode && selectedIds.has(p.id);

          return (
            <div
              key={p.id}
              className={`folder ${selectMode ? 'is-selectable' : ''} ${isSelected ? 'is-selected' : ''}`}
              role={selectMode ? 'checkbox' : 'link'}
              aria-checked={selectMode ? isSelected : undefined}
              tabIndex={0}
              aria-label={selectMode ? `Select project ${p.name}` : `Open project ${p.name}`}
              onClick={() => (selectMode ? toggleSelected(p.id) : onOpenProject(p.id))}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  if (selectMode) toggleSelected(p.id);
                  else onOpenProject(p.id);
                }
              }}
            >
              {selectMode && (
                <span className={`folder-check ${isSelected ? 'on' : ''}`} aria-hidden="true">
                  {isSelected && (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
              )}
              {!selectMode && (
              <button
                className="more"
                aria-label={`Options for ${p.name}`}
                title="Project options"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenuProject(p);
                  setMenuAnchor(e.currentTarget);
                }}
              >
                <MoreDotsIcon size={14} />
              </button>
              )}

              <div className="band">
                <DelayedThumb id={p.id} index={cardIndex}>
                  <ProjectThumbnail project={p} />
                </DelayedThumb>
                <span className="ic" style={{ color: fg, background: bg }}>
                  <FolderIcon size={13} />
                  {p.cat && <span>{p.cat}</span>}
                </span>
                {p.models.length > 0 && (
                  <span className="cnt" title={`${p.models.length} 3D model${p.models.length > 1 ? 's' : ''}`}>
                    <BoxIcon size={12} strokeWidth={2} />
                    <span>{p.models.length} {p.models.length === 1 ? 'model' : 'models'}</span>
                  </span>
                )}
              </div>

              <div className="pad">
                <h3 title={p.name}>{p.name}</h3>
                <span className="time" title="Last worked date and time">
                  <ClockIcon size={12} />
                  <span>{getProjectLastWorked(p)}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {viewMode === 'table' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden', border: '1px solid var(--line)' }}>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  {selectMode && <th style={{ width: '40px' }} />}
                  <th style={{ width: '60px', textAlign: 'center' }}>Preview</th>
                  <th>Project Name</th>
                  <th style={{ width: '130px' }}>Category</th>
                  <th style={{ width: '110px' }}>Models</th>
                  <th style={{ width: '210px' }}>Last Worked</th>
                  {!selectMode && <th style={{ width: '110px', textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredProjects.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--ink-3)' }}>
                      No projects found
                    </td>
                  </tr>
                ) : (
                  filteredProjects.map((p) => {
                    const isSelected = selectMode && selectedIds.has(p.id);
                    const t = catTint[p.cat] || 'slate';
                    const fg = `var(--${t})`;
                    const bg = `var(--${t}-bg)`;
                    return (
                      <tr
                        key={p.id}
                        style={{
                          cursor: 'pointer',
                          background: isSelected ? 'rgba(192, 86, 33, 0.06)' : undefined,
                        }}
                        onClick={() => (selectMode ? toggleSelected(p.id) : onOpenProject(p.id))}
                      >
                        {selectMode && (
                          <td>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelected(p.id)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Select project ${p.name}`}
                            />
                          </td>
                        )}
                        <td style={{ textAlign: 'center' }}>
                          <div
                            style={{
                              width: '42px',
                              height: '42px',
                              borderRadius: '6px',
                              background: '#ffffff',
                              border: '1px solid var(--line)',
                              overflow: 'hidden',
                              display: 'grid',
                              placeItems: 'center',
                              margin: '0 auto',
                            }}
                          >
                            <ProjectThumbnail project={p} />
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--ink)' }}>{p.name}</div>
                        </td>
                        <td>
                          {p.cat ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '11px',
                                fontWeight: 500,
                                padding: '2px 8px',
                                borderRadius: '6px',
                                color: fg,
                                background: bg,
                              }}
                            >
                              {p.cat}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--ink-3)', fontSize: '12px' }}>—</span>
                          )}
                        </td>
                        <td>
                          <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>
                            {p.models.length} {p.models.length === 1 ? 'model' : 'models'}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontSize: '12px', color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <ClockIcon size={12} style={{ opacity: 0.6, flexShrink: 0 }} />
                            <span>{getProjectLastWorked(p)}</span>
                          </div>
                        </td>
                        {!selectMode && (
                          <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                className="btn btn-sec"
                                style={{ height: '26px', padding: '0 10px', fontSize: '11.5px' }}
                                onClick={() => onOpenProject(p.id)}
                              >
                                Open
                              </button>
                              <button
                                type="button"
                                className="btn btn-gh"
                                style={{ height: '26px', width: '26px', padding: 0, justifyContent: 'center' }}
                                aria-label={`Options for ${p.name}`}
                                onClick={(e) => {
                                  setActiveMenuProject(p);
                                  setMenuAnchor(e.currentTarget);
                                }}
                              >
                                <MoreDotsIcon size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewMode === 'detail' && (
        <div className="detail-list">
          {filteredProjects.map((p) => {
            const isSelected = selectMode && selectedIds.has(p.id);
            const t = catTint[p.cat] || 'slate';
            const fg = `var(--${t})`;
            const bg = `var(--${t}-bg)`;
            return (
              <div
                key={p.id}
                className={`detail-row ${isSelected ? 'is-selected' : ''}`}
                onClick={() => (selectMode ? toggleSelected(p.id) : onOpenProject(p.id))}
              >
                {selectMode && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelected(p.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select project ${p.name}`}
                  />
                )}
                <div className="detail-row__thumb">
                  <ProjectThumbnail project={p} />
                </div>
                <div className="detail-row__body">
                  <div className="detail-row__title">{p.name}</div>
                  {p.desc && <div className="detail-row__desc">{p.desc}</div>}
                  <div className="detail-row__meta">
                    {p.cat && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '1px 7px',
                          borderRadius: '5px',
                          color: fg,
                          background: bg,
                          fontWeight: 500,
                        }}
                      >
                        <FolderIcon size={11} />
                        {p.cat}
                      </span>
                    )}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <BoxIcon size={12} />
                      {p.models.length} {p.models.length === 1 ? 'model' : 'models'}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <ClockIcon size={12} />
                      {getProjectLastWorked(p)}
                    </span>
                  </div>
                </div>
                {!selectMode && (
                  <div className="detail-row__actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn btn-sec"
                      style={{ height: '28px', padding: '0 12px', fontSize: '12px' }}
                      onClick={() => onOpenProject(p.id)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn btn-gh"
                      style={{ height: '28px', width: '28px', padding: 0, justifyContent: 'center' }}
                      aria-label={`Options for ${p.name}`}
                      onClick={(e) => {
                        setActiveMenuProject(p);
                        setMenuAnchor(e.currentTarget);
                      }}
                    >
                      <MoreDotsIcon size={14} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* <div className="sechead" style={{ marginTop: '28px' }}>
        <h2>Activity</h2>
      </div>

      <div className="act">
        {activity.length > 0 ? (
          activity.map((item) => {
            const c = {
              published: 'var(--moss)',
              warn: 'var(--ochre)',
              draft: 'var(--slate)',
            }[item.type];

            const bgc = {
              published: 'var(--moss-bg)',
              warn: 'var(--ochre-bg)',
              draft: 'var(--slate-bg)',
            }[item.type];

            const iconEl =
              item.type === 'published' ? (
                <CheckCircleIcon size={13} />
              ) : item.type === 'warn' ? (
                <AlertTriangleIcon size={13} />
              ) : (
                <UploadIcon size={13} />
              );

            return (
              <div key={item.id} className="actrow">
                <span
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '7px',
                    background: bgc,
                    color: c,
                    display: 'grid',
                    placeItems: 'center',
                    flex: '0 0 auto',
                  }}
                >
                  {iconEl}
                </span>
                <span>{item.title}</span>
                <span className="who">— {item.user}</span>
                <span className="t">{item.timeAgo}</span>
              </div>
            );
          })
        ) : (
          <div style={{ padding: '16px', color: 'var(--ink-3)', fontSize: '13px', textAlign: 'center' }}>
            No recent activity yet. Upload a 3D model to get started.
          </div>
        )}
      </div> */}

      <Menu
        isOpen={Boolean(activeMenuProject)}
        anchorEl={menuAnchor}
        items={projectMenuItems}
        align="right"
        onClose={() => {
          setActiveMenuProject(null);
          setMenuAnchor(null);
        }}
      />

      <ConfirmDeleteModal
        isOpen={confirmBulkDeleteOpen}
        title={`Delete ${selectedProjects.length} project${selectedProjects.length === 1 ? '' : 's'}?`}
        itemName=""
        confirmLabel={`Delete ${selectedProjects.length} project${selectedProjects.length === 1 ? '' : 's'}`}
        message={
          <>
            {selectedProjects.slice(0, 5).map((p) => (
              <span key={p.id} style={{ display: 'block', color: 'var(--ink)', fontWeight: 600 }}>
                {p.name}
              </span>
            ))}
            {selectedProjects.length > 5 && <span style={{ display: 'block' }}>and {selectedProjects.length - 5} more</span>}
            <span style={{ display: 'block', marginTop: '8px' }}>
              These projects and their {selectedModelCount} model{selectedModelCount === 1 ? '' : 's'} will move to the
              Recycle bin for 30 days. You can restore them from there until then.
            </span>
          </>
        }
        onClose={() => setConfirmBulkDeleteOpen(false)}
        onConfirm={() => {
          deleteProjects(selectedProjects.map((p) => p.id));
          exitSelectMode();
        }}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(modelToDelete)}
        title="Delete model"
        itemName={modelToDelete?.model.name || ''}
        itemType="model"
        message={
          modelToDelete ? (
            <>
              <strong style={{ color: 'var(--ink)' }}>"{modelToDelete.model.name}"</strong> in project{' '}
              <strong style={{ color: 'var(--ink)' }}>"{modelToDelete.project.name}"</strong> will move to the Recycle bin
              for 30 days. You can restore it to this project until then.
              {modelToDelete.project.models.length === 1 && ' The project will be left with no models.'}
            </>
          ) : undefined
        }
        onClose={() => setModelToDelete(null)}
        onConfirm={() => {
          if (modelToDelete) moveModelToBin(modelToDelete.model.id);
        }}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(projectToDelete)}
        title="Delete project"
        itemName={projectToDelete?.name || ''}
        itemType="project"
        message={
          <>
            <strong style={{ color: 'var(--ink)' }}>"{projectToDelete?.name}"</strong> and its models will move to the
            Recycle bin for 30 days. You can restore them from there until then.
          </>
        }
        onClose={() => setProjectToDelete(null)}
        onConfirm={() => {
          if (projectToDelete) {
            deleteProject(projectToDelete.id);
            setProjectToDelete(null);
          }
        }}
      />
    </div>
  );
};
