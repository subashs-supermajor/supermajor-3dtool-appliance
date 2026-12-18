import React, { useRef, useState, useEffect } from 'react';
import { ModelItem, ProjectItem, SceneConfig, SelectionTarget, LightItem } from '../../types';
import {
  MenuIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  UndoIcon,
  RedoIcon,
  EyeIcon,
  ShareIcon,
  BoxIcon,
  SunIcon,
  PointLightIcon,
  SpotLightIcon,
  DirectionalLightIcon,
  RectangleLightIcon,
  VideoCameraIcon,
  RotateCwIcon,
  SlidersIcon,
  LayersIcon,
  PinIcon,
  PlayIcon,
  HistoryIcon,
} from '../icons';
import { HelpMenu } from '../common/HelpMenu';
import { NotificationBell } from '../common/NotificationBell';
import { UserBadge } from '../common/UserBadge';
import { SharePopover } from './SharePopover';
import { configFingerprint, snapshotCfg, MAX_VERSIONS } from '../../utils/versionSnapshot';
import { computeConfigChangeSummary } from '../../utils/versionDiff';
import { partsNotShown } from '../../utils/sceneDisplay';
import { useStore } from '../../state/store';
import { useAuth } from '../../context/AuthContext';
import {
  publishProjectToS3,
  publishProjectLocally,
  createPublishedSnapshot,
  retryPublishToS3,
  republishProjectMetadata,
  PublishError,
  nextVersion,
  resolveBinary,
} from '../../services/publishService';
import { exportModel, downloadBlob, exportNeedsZip, safeFileName, zipFiles } from '../../services/modelExport';
import { EditorMainMenu, ExportRequest } from './EditorMainMenu';
import { setAutosaveEnabled, useAutosaveEnabled } from '../../utils/autosavePreference';
import { ModelViewerCard } from '../common/ModelViewerCard';
import { syncActiveVariantToConfig, syncDefaultVariantLabel } from '../../utils/variantIsolation';
import { Boxes, Layers3 } from 'lucide-react';
import { getPublicPath } from '../../utils/slugify';
import { isModelLive } from '../../utils/publishState';

interface EditorHeaderProps {
  model: ModelItem;
  project: ProjectItem;
  config?: SceneConfig;
  selectedTarget?: SelectionTarget;
  validationStatus: {
    errs: number;
    warns: number;
  };
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onBack: () => void;
  onOpenRename: () => void;
  onOpenCategory?: () => void;
  onImportFile?: (file: File) => void;
  onPreview: () => void;
  isPreviewMode?: boolean;
  onExitPreview?: () => void;
  onSelectTarget: (target: SelectionTarget) => void;
  onUpdateConfig?: (updater: (prev: SceneConfig) => SceneConfig) => void;
}

export const EditorHeader: React.FC<EditorHeaderProps> = ({
  model,
  project,
  config,
  selectedTarget,
  validationStatus,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onBack,
  onOpenRename,
  onOpenCategory,
  onImportFile,
  onPreview,
  isPreviewMode = false,
  onExitPreview,
  onSelectTarget,
  onUpdateConfig,
}) => {
  const { duplicateModel, archiveProject, restoreProject, projects: storeProjects, archived: archivedModels, publishProject, updateProjectPublishStatus, setProjectShareToWeb, setProjectPrivateRestrict, setProjectViewerModes, updateModel, showToast } = useStore();
  const { currentUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(model.name);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const shareBtnRef = useRef<HTMLButtonElement>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishBtnState, setPublishBtnState] = useState<'idle' | 'publishing' | 'updating' | 'updated_success'>('idle');
  // What was last published from this editor, so Update all changes can skip a no-op.
  const lastPublishedKeyRef = useRef<string>('');
  const publishingRef = useRef(false);
  const latestPublishRevisionRef = useRef<number>(
    project.publishedRevision || (parseInt(project.publishedVersion || '0', 10) || 0)
  );
  const [showIconsBar, setShowIconsBar] = useState(true);
  const [lightMenuOpen, setLightMenuOpen] = useState(false);
  const lightDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!lightMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (lightDropdownRef.current && !lightDropdownRef.current.contains(e.target as Node)) {
        setLightMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [lightMenuOpen]);

  const [isShareToWeb, setIsShareToWeb] = useState<boolean>(() => {
    return Boolean(project.shareToWeb);
  });

  // Re-read on every project switch: a project that never turned sharing on has
  // no value, and must not inherit the toggle from the project shown before it.
  useEffect(() => {
    setIsShareToWeb(Boolean(project.shareToWeb));
  }, [project.id, project.shareToWeb]);

  const [isPrivateRestrictOn, setIsPrivateRestrictOn] = useState<boolean>(() => {
    return Boolean(project.isPrivateRestrictOn);
  });

  useEffect(() => {
    setIsPrivateRestrictOn(Boolean(project.isPrivateRestrictOn));
  }, [project.id, project.isPrivateRestrictOn]);

  // Which entries show on the published page. Any left unset count as on, so
  // a project that never touched this looks exactly as it always has.
  const readViewerModes = (p: typeof project) => ({
    viewer3d: p.viewerModes?.viewer3d !== false,
    arView: p.viewerModes?.arView !== false,
    virtualTryOn: p.viewerModes?.virtualTryOn !== false,
  });
  const [viewerModes, setViewerModesState] = useState(() => readViewerModes(project));
  useEffect(() => {
    setViewerModesState(readViewerModes(project));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.viewerModes]);

  const viewerModesRef = useRef(viewerModes);
  useEffect(() => {
    viewerModesRef.current = viewerModes;
  }, [viewerModes]);
  // What the Share to Web switch should be, and what has actually been applied.
  const desiredShareRef = useRef(isShareToWeb);
  const appliedShareRef = useRef(isShareToWeb);
  useEffect(() => {
    desiredShareRef.current = Boolean(project.shareToWeb);
    appliedShareRef.current = Boolean(project.shareToWeb);
    // Only when another project opens: a publish can set the flag itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  // Always the newest handlers, for work that runs after a render has passed.
  const latestRef = useRef<{ handlePublish: (...a: any[]) => Promise<boolean>; isProjectPublished: boolean }>({
    handlePublish: async () => false,
    isProjectPublished: false,
  });
  const shareQueueRef = useRef<Promise<void>>(Promise.resolve());
  const enqueueShareTask = (task: () => Promise<void>) => {
    shareQueueRef.current = shareQueueRef.current.then(task).catch((err) => {
      console.error('[EditorHeader] Share update failed:', err);
    });
  };
  const waitForPublishIdle = async () => {
    while (publishingRef.current) await new Promise((r) => setTimeout(r, 80));
    // Let the render after that publish land, so the latest handlers are in use.
    await new Promise((r) => setTimeout(r, 0));
  };

  const VIEWER_MODE_LABELS: Record<'viewer3d' | 'arView' | 'virtualTryOn', string> = {
    viewer3d: '3D Viewer',
    arView: 'AR View',
    virtualTryOn: 'Virtual Try On',
  };

  // The switches answer at once; saving them runs one step at a time, always
  // with the latest choice. Otherwise two quick clicks could finish out of
  // order, or a publish already running could overwrite the change.
  const handleToggleViewerMode = (key: 'viewer3d' | 'arView' | 'virtualTryOn', enabled: boolean) => {
    const next = { ...viewerModesRef.current, [key]: enabled };
    // Virtual Try On is hidden for now, so only these two count.
    if (!next.viewer3d && !next.arView) {
      showToast('At least one of 3D Viewer or AR View must stay on.');
      return;
    }
    viewerModesRef.current = next;
    setViewerModesState(next);
    setProjectViewerModes(project.id, next);
    showToast(`${VIEWER_MODE_LABELS[key]} ${enabled ? 'enabled' : 'disabled'}`);
    const projectId = project.id;
    enqueueShareTask(async () => {
      await waitForPublishIdle();
      const modes = viewerModesRef.current;
      // Already-live projects get this change straight away; otherwise it only
      // takes effect the next time the project is published. This is just a
      // display switch, so it patches the published project directly instead of
      // running a full publish that would re-bake and re-upload every model.
      if (!(desiredShareRef.current || latestRef.current.isProjectPublished)) return;
      const patched = await republishProjectMetadata(projectId, { viewerModes: modes }, currentUser || undefined).catch(
        (err) => {
          console.error('[EditorHeader] Could not save viewer settings:', err);
          return null;
        }
      );
      // Nothing published yet to patch: a normal publish is the correct fallback.
      if (!patched) await latestRef.current.handlePublish(false, { viewerModes: modes });
    });
  };

  const isProjectPublished = Boolean(
    project.status === 'published' || project.published === true || project.publishedVersion
  );

  const handleTargetClick = (target: SelectionTarget) => {
    onSelectTarget(target);
  };

  // Main menu (hamburger button)
  // The project is archived when it has left the project list for the archive.
  const isProjectArchived =
    !(storeProjects || []).some((p) => p.id === project.id) &&
    (archivedModels || []).some((m) => m.pid === project.id);
  const autosaveEnabled = useAutosaveEnabled();
  const [mainMenuOpen, setMainMenuOpen] = useState(false);
  const mainMenuBtnRef = useRef<HTMLButtonElement>(null);
  const selectedPartNames =
    selectedTarget && (selectedTarget.t === 'material' || selectedTarget.t === 'part') && selectedTarget.id
      ? [selectedTarget.id]
      : [];

  const handleExport = async (req: ExportRequest) => {
    try {
      const variant = config?.variants?.find((v) => v.id === config.activeVariant);
      const isDefaultVariant = !variant || variant.id === config?.variants?.[0]?.id;
      const res = variant && !isDefaultVariant && variant.src
        ? await resolveBinary(model.id, variant.id, variant.src)
        : await resolveBinary(model.id, null, model.src);
      const source = res.blob || (res.url ? await fetch(res.url).then((r) => (r.ok ? r.blob() : null)) : null);
      if (!source) throw new Error('The 3D file for this model could not be found.');
      const modelName = safeFileName(model.name || 'model');
      const files = await exportModel(
        { model: source, materials: config?.materials, variant },
        { ...req, selectedNames: selectedPartNames, hiddenParts: partsNotShown(config) },
        modelName
      );
      if (exportNeedsZip(req)) {
        // Extra options on: one ZIP named after the project and the model.
        const zipName = `${safeFileName(project?.name || 'Project', 'Project')} - ${modelName}.zip`;
        downloadBlob(await zipFiles(files), zipName);
        showToast(`Exported ${zipName}`);
      } else {
        downloadBlob(files[0].blob, files[0].path);
        showToast(`Exported ${files[0].path}`);
      }
    } catch (err: any) {
      console.error('[EditorHeader] Export failed:', err);
      showToast(err?.message || 'Export failed.');
    }
  };

  const handleAddLight = (type: 'point' | 'spot' | 'directional' | 'rectangle') => {
    const typeNames: Record<string, string> = {
      point: 'Point Light',
      spot: 'Spot Light',
      directional: 'Directional Light',
      rectangle: 'Area Light',
    };
    const count = (config?.lights || []).filter((l) => l.type === type).length + 1;
    const newId = `${type}_${Date.now()}`;
    const newLight: LightItem = {
      id: newId,
      name: `${typeNames[type]} ${count}`,
      type,
      on: true,
      color: '#ffffff',
      intensity: type === 'rectangle' ? 8 : type === 'directional' ? 2.5 : type === 'spot' ? 7 : 4,
      position: type === 'directional' ? [2, 4, 3] : type === 'spot' ? [0, 3, 2] : type === 'rectangle' ? [0, 2.5, 2] : [1, 2, 1],
      distance: 15,
      decay: 2,
      angle: 45,
      penumbra: 0.25,
      width: 1.5,
      height: 1.0,
      castShadow: true,
    };

    if (onUpdateConfig) {
      onUpdateConfig((c) => ({
        ...c,
        lights: [...(c.lights || []), newLight],
      }));
    }
    onSelectTarget({ t: 'light', id: newId });
    setLightMenuOpen(false);
    showToast(`${typeNames[type]} added`);
  };

  const handleResetToScene = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    onSelectTarget({ t: 'scene' });
  };

  useEffect(() => {
    if (!isEditingName) {
      setDraftName(model.name);
    }
  }, [model.name, isEditingName]);

  useEffect(() => {
    if (isEditingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [isEditingName]);

  const startEditingName = () => {
    if (isModelLive(model)) {
      showToast('This model is live, so its name can no longer be changed');
      return;
    }
    setDraftName(model.name);
    setIsEditingName(true);
  };

  const commitNameEdit = () => {
    const trimmed = draftName.trim();
    setIsEditingName(false);
    if (trimmed && trimmed !== model.name) {
      updateModel(model.id, (m) => ({
        ...m,
        name: trimmed,
        cfg: syncDefaultVariantLabel(m.cfg, trimmed),
      }));
      showToast('Model Renamed');
    } else {
      setDraftName(model.name);
    }
  };

  // Links name the model being edited once it has been published; until then
  // the project link opens the project's default model.
  const cleanPublicPath = project.ownerUsername && project.projectSlug
    ? getPublicPath(project.ownerUsername, project.projectSlug, model.publicSlug)
    : (project.publicUrl?.startsWith('/') ? project.publicUrl : `/e/${project.id}`);

  // When hosted, ensure we always use the current hosted origin (window.location.origin)
  const cleanPublicUrl = (() => {
    const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    if (project.ownerUsername && project.projectSlug) {
      return `${origin}${cleanPublicPath}`;
    }
    if (project.publicUrl?.startsWith('http://') || project.publicUrl?.startsWith('https://')) {
      try {
        const u = new URL(project.publicUrl);
        return `${origin}${u.pathname}${u.search}`;
      } catch {
        return `${origin}${cleanPublicPath}`;
      }
    }
    const path = project.publicUrl?.startsWith('/') ? project.publicUrl : cleanPublicPath;
    return `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
  })();

  const handleRetryPublish = async () => {
    showToast('Retrying upload for sharing…');
    updateProjectPublishStatus(project.id, 'uploading');
    try {
      const { result } = await retryPublishToS3(project.id, currentUser || undefined);
      if (result.revision && latestPublishRevisionRef.current > result.revision) {
        return;
      }
      publishProject(project.id, {
        ...result,
        publishStatus: 'published',
        revision: result.revision,
      });
      showToast('✓ Project is now live and shareable.');
    } catch (err: any) {
      console.error('[EditorHeader] Retry S3 upload failed:', err);
      updateProjectPublishStatus(project.id, 'failed');
      showToast('Sharing upload retry failed. You can try again.');
    }
  };

  const handlePublish = async (
    openNewTab: boolean = false,
    overrides: Partial<ProjectItem> = {},
    opts: { skipIfUnchanged?: boolean } = {}
  ): Promise<boolean> => {
    const isUpdate = isProjectPublished;
    // One publish at a time: a second click while one runs does nothing.
    if (publishingRef.current || isPublishing) return false;

    // Nothing changed since the last publish from this editor: answer instantly.
    const publishKey = (() => {
      try {
        return [
          configFingerprint(config),
          JSON.stringify(viewerModes),
          project.name,
          (project.models || []).map((m) => `${m.id}:${m.src ? 1 : 0}:${m.mb}:${m.name}`).join('|'),
        ].join('~');
      } catch {
        return '';
      }
    })();
    if (opts.skipIfUnchanged && isUpdate && publishKey && publishKey === lastPublishedKeyRef.current) {
      setPublishBtnState('updated_success');
      setTimeout(() => setPublishBtnState('idle'), 1500);
      showToast('Already up to date. Nothing new to publish');
      return true;
    }

    publishingRef.current = true;
    setIsPublishing(true);
    setPublishBtnState(isUpdate ? 'updating' : 'publishing');

    // Persist the editor's live config into the store. The active variant's
    // copy of the settings is refreshed too: the published page reads each
    // variant's own scene/lights/materials/camera, and the editor only writes
    // them back when switching variants.
    const publishCfg = config ? syncActiveVariantToConfig(config, config.camera) : undefined;
    if (publishCfg) {
      updateModel(model.id, (prev) => ({ ...prev, cfg: publishCfg, updated: new Date().toISOString() }));
    }

    const projectToPublish: ProjectItem = {
      ...project,
      shareToWeb: true,
      isPrivateRestrictOn: isPrivateRestrictOn,
      viewerModes,
      ...overrides,
      models: (project.models || [])
        .filter((m) => m.id === model.id || (m.src && m.src.trim() !== '') || m.mb > 0)
        .map((m) =>
          m.id === model.id ? { ...m, cfg: publishCfg || m.cfg } : m
        ),
    };

    let snapshot;
    try {
      // 1. Construct ONE complete immutable publication snapshot
      snapshot = await createPublishedSnapshot(projectToPublish, currentUser || undefined);
    } catch (snapErr: any) {
      console.error('[EditorHeader] Failed to create snapshot:', snapErr);
      showToast(snapErr?.message || 'Publishing failed. Check model assets.');
      publishingRef.current = false;
      setIsPublishing(false);
      setPublishBtnState('idle');
      return false;
    }

    const rev = snapshot.payload.revision || 1;
    latestPublishRevisionRef.current = rev;

    // 2. Phase 1 — Local-first publication: save snapshot to IndexedDB
    try {
      const localRes = await publishProjectLocally(snapshot, currentUser || undefined);

      // Update store state with local result
      publishProject(project.id, {
        ...localRes.result,
        publishStatus: 'uploading',
        revision: rev,
      });

      // Synchronize published cache in sessionStorage and localStorage for instant cross-tab access
      const keys = [
        `sm_published_cache_${project.id}`,
        `published_project::${project.id}`,
        project.projectSlug ? `sm_published_cache_${project.projectSlug}` : '',
        project.projectSlug ? `published_project::${project.projectSlug}` : '',
        project.ownerUsername && project.projectSlug ? `sm_published_cache_${project.ownerUsername}/${project.projectSlug}` : '',
        project.ownerUsername && project.projectSlug ? `published_project::${project.ownerUsername}/${project.projectSlug}` : '',
      ].filter(Boolean);

      keys.forEach((k) => {
        try {
          sessionStorage.setItem(k, JSON.stringify(localRes.payload));
          localStorage.setItem(k, JSON.stringify(localRes.payload));
        } catch { }
      });

      try {
        localStorage.setItem('published_project_last_updated', Date.now().toString());
      } catch { }

      if (openNewTab) {
        const canonicalPath = snapshot.payload.ownerUsername && snapshot.payload.projectSlug
          ? getPublicPath(
              snapshot.payload.ownerUsername,
              snapshot.payload.projectSlug,
              snapshot.payload.models.find((m) => m.id === model.id)?.slug
            )
          : `/e/${project.id}`;
        window.open(canonicalPath, '_blank');
      }

      setPublishBtnState('updated_success');
      setTimeout(() => {
        setPublishBtnState('idle');
      }, 2500);
      lastPublishedKeyRef.current = publishKey;
      publishingRef.current = false;
      setIsPublishing(false);
      showToast(isUpdate ? 'Changes Updated' : 'Project is now live.');

      // Every publish is recorded in Version History on its own, so the state that
      // went live can be found and restored later without saving by hand.
      if (publishCfg) {
        const label = isUpdate ? 'Updated on web' : 'Published to web';
        const author = [(currentUser as any)?.firstName, (currentUser as any)?.lastName].filter(Boolean).join(' ').trim() || 'You';
        updateModel(model.id, (prev) => {
          const base = prev.cfg || publishCfg;
          const existing = base.versions || [];
          const last = existing[0];
          // Publishing the very same settings again right after doesn't add a copy.
          if (last && last.name === label && configFingerprint(last.cfg) === configFingerprint(publishCfg)) return prev;
          const changes = computeConfigChangeSummary(last?.cfg, publishCfg);
          const entry = {
            id: 'ver_pub_' + Date.now(),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
            createdAt: Date.now(),
            user: author,
            name: label,
            note: label,
            description: changes.length ? changes.join(' · ') : label,
            type: 'manual' as const,
            changeSummary: changes.length ? changes : [label],
            cfg: snapshotCfg(publishCfg),
          };
          return { ...prev, cfg: { ...base, versions: [entry, ...existing].slice(0, MAX_VERSIONS + 1) } };
        });
      }
    } catch (localErr: any) {
      console.error('[EditorHeader] Local publication failed:', localErr);
      showToast('Publishing failed. The project could not be saved locally.');
      publishingRef.current = false;
      setIsPublishing(false);
      setPublishBtnState('idle');
      return false;
    }

    // 3. Phase 2 — Background S3 publication (non-blocking)
    publishProjectToS3(snapshot, currentUser || undefined)
      .then(({ result }) => {
        if (result.revision && latestPublishRevisionRef.current > result.revision) {
          return;
        }
        publishProject(project.id, {
          ...result,
          publishStatus: 'published',
          revision: rev,
        });
      })
      .catch((s3Err: any) => {
        console.error('[EditorHeader] Background S3 publication failed:', s3Err);
        updateProjectPublishStatus(project.id, 'failed');
        // The local copy is saved but the web upload failed: say so, otherwise
        // the link would keep serving the old content with no hint.
        lastPublishedKeyRef.current = '';
        showToast(`Upload to the web failed. ${s3Err?.message || 'Press Update all changes to retry.'}`);
      });
    return true;
  };

  // The switch moves at once, even while a publish is running; the work behind
  // it runs one step at a time and always ends at whatever was chosen last.
  const handleToggleShareToWeb = (enabled: boolean) => {
    desiredShareRef.current = enabled;
    setIsShareToWeb(enabled);
    setProjectShareToWeb(project.id, enabled);
    const projectId = project.id;
    enqueueShareTask(async () => {
      await waitForPublishIdle();
      while (appliedShareRef.current !== desiredShareRef.current) {
        if (desiredShareRef.current) {
          const ok = await latestRef.current.handlePublish(false);
          if (!ok) {
            // Publishing failed: nothing is live, so switch it back off.
            desiredShareRef.current = false;
            setIsShareToWeb(false);
            setProjectShareToWeb(projectId, false);
            break;
          }
          appliedShareRef.current = true;
        } else {
          if (latestRef.current.isProjectPublished) {
            await republishProjectMetadata(projectId, { shareToWeb: false }, currentUser || undefined).catch((err) => {
              console.error('[EditorHeader] Could not sync Share to Web off:', err);
            });
          }
          appliedShareRef.current = false;
          // A publish that finished in the meantime may have switched it back on.
          setIsShareToWeb(false);
          setProjectShareToWeb(projectId, false);
          showToast('Share to Web disabled');
        }
        await waitForPublishIdle();
      }
    });
  };

  const handleTogglePrivateRestrict = async (enabled: boolean) => {
    setIsPrivateRestrictOn(enabled);
    setProjectPrivateRestrict(project.id, enabled);
    // If the project has public sharing on or is published, update the published
    // snapshot so viewers see the restriction. Like the viewer-mode switches,
    // this only changes who can open the link — nothing about the 3D content —
    // so it patches the already-published project directly rather than running
    // a full publish. `enabled` is passed explicitly so this can never apply a
    // stale pre-toggle value.
    if (isShareToWeb || isProjectPublished) {
      const patched = await republishProjectMetadata(
        project.id,
        { isPrivateRestrictOn: enabled },
        currentUser || undefined
      ).catch((err) => {
        console.error('[EditorHeader] Could not save the private-link setting:', err);
        return null;
      });
      if (!patched) await handlePublish(false, { isPrivateRestrictOn: enabled });
    }
    showToast(
      enabled
        ? 'Private link enabled: Only workspace members can view'
        : 'Private link disabled: Anyone with link can view'
    );
  };

  const handleUpdateAllChanges = async () => {
    await handlePublish(false, {}, { skipIfUnchanged: true });
  };

  latestRef.current = { handlePublish, isProjectPublished };

  const renderValidationChip = () => {
    if (validationStatus.errs > 0) {
      return (
        <span className="chip" style={{ background: 'var(--red-bg)', color: 'var(--red)' }}>
          {validationStatus.errs} warning{validationStatus.errs > 1 ? 's' : ''}
        </span>
      );
    }
    if (validationStatus.warns > 0) {
      return (
        <span className="chip" style={{ background: 'var(--yellow-bg)', color: 'var(--yellow)' }}>
          {validationStatus.warns} warning{validationStatus.warns > 1 ? 's' : ''}
        </span>
      );
    }
    return (
      <span className="chip" style={{ background: 'var(--green-bg)', color: 'var(--green)' }}>
        Validated
      </span>
    );
  };

  return (
    <header className="edtop">
      {/* Left side: Menu hamburger + Left Panel Floating Section Icons */}
      <div className="hdr-left">
        <button
          ref={mainMenuBtnRef}
          className="ib ib-back-projects"
          aria-label="Menu"
          aria-haspopup="menu"
          aria-expanded={mainMenuOpen}
          onClick={() => setMainMenuOpen((open) => !open)}
          title="Menu"
          style={{
            background: "#C05621",
            color: "#FFFFFF",
            border: "none",
            borderRadius: "0px",
            width: "38px",
            height: "100%",
            alignSelf: "stretch",
            padding: "0",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <MenuIcon size={18} strokeWidth={1.8} />
        </button>

        {showIconsBar && (
          <div
            className={`hdr-icons-bar ${isPreviewMode ? 'disabled' : ''}`}
            onDoubleClick={isPreviewMode ? undefined : handleResetToScene}
            title={isPreviewMode ? "Editing disabled in Preview mode" : "Double-click to reset to Scene settings"}
            style={isPreviewMode ? { opacity: 0.45, pointerEvents: 'none', cursor: 'not-allowed' } : undefined}
          >
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'scene' ? 'active' : ''}`}
              title="Scene Settings"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                onSelectTarget({ t: 'scene' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <BoxIcon size={14} />
            </button>
            <div
              ref={lightDropdownRef}
              className={`hdr-icon-combo ${selectedTarget?.t === 'light' ? 'active' : ''}`}
            >
              <button
                type="button"
                className={`hdr-icon-btn ${selectedTarget?.t === 'light' ? 'active' : ''}`}
                title="Lighting"
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  handleTargetClick({ t: 'light', id: config?.lights?.[0]?.id || 'ibl' });
                }}
                onDoubleClick={handleResetToScene}
              >
                <SunIcon size={14} />
              </button>
              <button
                type="button"
                className={`hdr-icon-arrow-btn ${lightMenuOpen ? 'open' : ''} ${selectedTarget?.t === 'light' ? 'active' : ''}`}
                title="Light types"
                aria-label="Light types"
                aria-expanded={lightMenuOpen}
                disabled={isPreviewMode}
                onClick={(e) => {
                  if (isPreviewMode) return;
                  e.stopPropagation();
                  setLightMenuOpen((prev) => !prev);
                }}
              >
                <ChevronDownIcon size={9} />
              </button>

              {lightMenuOpen && !isPreviewMode && (
                <div
                  className="light-dropdown-menu"
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="light-dropdown-item"
                    role="menuitem"
                    onClick={() => handleAddLight('point')}
                  >
                    <span className="light-dropdown-item-ic">
                      <PointLightIcon size={16} />
                    </span>
                    <span className="light-dropdown-item-text">Point Light</span>
                  </button>

                  <button
                    type="button"
                    className="light-dropdown-item"
                    role="menuitem"
                    onClick={() => handleAddLight('spot')}
                  >
                    <span className="light-dropdown-item-ic">
                      <SpotLightIcon size={16} />
                    </span>
                    <span className="light-dropdown-item-text">Spot Light</span>
                  </button>

                  <button
                    type="button"
                    className="light-dropdown-item"
                    role="menuitem"
                    onClick={() => handleAddLight('directional')}
                  >
                    <span className="light-dropdown-item-ic">
                      <DirectionalLightIcon size={16} />
                    </span>
                    <span className="light-dropdown-item-text">Directional Light</span>
                  </button>

                  <button
                    type="button"
                    className="light-dropdown-item"
                    role="menuitem"
                    onClick={() => handleAddLight('rectangle')}
                  >
                    <span className="light-dropdown-item-ic">
                      <RectangleLightIcon size={16} />
                    </span>
                    <span className="light-dropdown-item-text">Area Light</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'view' ? 'active' : ''}`}
              title="Camera Views"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'view', id: config?.views?.[0]?.id || 'v1' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <VideoCameraIcon size={14} />
            </button>
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'variant' ? 'active' : ''}`}
              title="Color Variants"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'variant', id: config?.activeVariant || config?.variants?.[0]?.id || 'c1' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <Boxes size={14} />
            </button>
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'material' ? 'active' : ''}`}
              title="PBR Materials"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'material', id: config?.materials?.[0]?.name || 'Default' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <SlidersIcon size={14} />
            </button>
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'hotspot' ? 'active' : ''}`}
              title="Hotspots & Annotations "
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'hotspot', id: config?.hotspots?.[0]?.id || 'h1' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <PinIcon size={14} />
            </button>
            <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'anim' ? 'active' : ''}`}
              title="Animation"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'anim' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <PlayIcon size={14} />
            </button>
            {/* <button
              type="button"
              className={`hdr-icon-btn ${selectedTarget?.t === 'ar' ? 'active' : ''}`}
              title="AR: product type and placement"
              aria-label="AR"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'ar' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <span style={{ fontSize: '11px', fontWeight: 700, lineHeight: 1 }}>AR</span>
            </button> */}
            <button
              type="button"
              className={`hdr-icon-btn ${['version', 'share', 'inspect'].includes(selectedTarget?.t || '') ? 'active' : ''}`}
              title="Version History & Delivery "
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                handleTargetClick({ t: 'version' });
              }}
              onDoubleClick={handleResetToScene}
            >
              <HistoryIcon size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Center of Container: Model Name & Status Pill */}
      <div className="hdr-center">
        {isEditingName ? (
          <input
            ref={nameInputRef}
            type="text"
            className="namebtn namebtn--editing"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitNameEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitNameEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftName(model.name);
                setIsEditingName(false);
              }
            }}
            aria-label="Edit model name"
          />
        ) : (
          <button
            type="button"
            className="namebtn"
            onDoubleClick={startEditingName}
            title={`${model.name} — double-click to rename`}
            aria-label={`Model ${model.name}. Double-click to rename`}
          >
            <span className="namebtn__model">{model.name}</span>
          </button>
        )}

        {/* <span
          className={`chip ${isProjectPublished && project.publishStatus !== 'failed' ? 'live' : ''}`}
          style={
            project.publishStatus === 'failed'
              ? { background: 'rgba(231, 76, 60, 0.12)', color: '#e74c3c', borderColor: 'rgba(231, 76, 60, 0.3)' }
              : undefined
          }
        >
          <span className="dot" />
          {project.publishStatus === 'uploading'
            ? 'Uploading for sharing…'
            : project.publishStatus === 'failed'
              ? 'Preview only (Upload failed)'
              : isProjectPublished
                ? (model.status === 'draft' ? 'Draft' : 'Live')
                : 'Draft'}
        </span> */}

        {project.publishStatus === 'failed' && (
          <button
            type="button"
            className="btn btn-sec"
            style={{
              padding: '2px 8px',
              fontSize: '11px',
              height: '22px',
              color: '#e74c3c',
              borderColor: 'rgba(231, 76, 60, 0.3)',
            }}
            onClick={handleRetryPublish}
            title="Retry uploading to cloud storage for external sharing"
          >
            Retry Upload
          </button>
        )}
      </div>

      {/* Right side: Actions */}
      <div className="hdr-right">
        <button
          className="ib"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={onUndo}
          title={canUndo ? 'Undo (Ctrl+Z)' : 'Nothing to undo'}
          style={{ opacity: canUndo ? 1 : 0.45, cursor: canUndo ? 'pointer' : 'default' }}
        >
          <UndoIcon size={13} />
        </button>

        <button
          className="ib"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={onRedo}
          title={canRedo ? 'Redo (Ctrl+Y)' : 'Nothing to redo'}
          style={{ opacity: canRedo ? 1 : 0.45, cursor: canRedo ? 'pointer' : 'default' }}
        >
          <RedoIcon size={13} />
        </button>

        <HelpMenu />

        <NotificationBell
          projectId={project.id}
          modelId={model.id}
          modelName={model.name}
        />
        <UserBadge />
        <button
          className={`btn btn-sec ${isPreviewMode ? 'active' : ''}`}
          onClick={isPreviewMode ? (onExitPreview || onPreview) : onPreview}
          title={isPreviewMode ? 'Exit preview' : 'Preview 3D model'}
        >
          <span>{isPreviewMode ? 'Exit Preview' : 'Preview'}</span>
        </button>

        <button
          ref={shareBtnRef}
          className={`btn btn-share ${shareMenuOpen ? 'active' : ''}`}
          onClick={() => setShareMenuOpen((prev) => !prev)}
        >
          <span>Share</span>
        </button>
      </div>

      <EditorMainMenu
        isOpen={mainMenuOpen}
        anchorEl={mainMenuBtnRef.current}
        onClose={() => setMainMenuOpen(false)}
        onBackToWorkspace={onBack}
        onVersionHistory={() => handleTargetClick({ t: 'version' })}
        versionHistoryDisabled={isPreviewMode}
        editActions={[
          { text: 'Undo', hint: 'Ctrl Z', disabled: !canUndo, run: () => onUndo?.() },
          { text: 'Redo', hint: 'Ctrl Shift Z', disabled: !canRedo, run: () => onRedo?.() },
          { text: 'Rename', run: () => onOpenRename?.() },
          { text: 'Duplicate', run: () => duplicateModel(model.id) },
          {
            text: 'Archive',
            checked: isProjectArchived,
            run: () => (isProjectArchived ? restoreProject(project.id) : archiveProject(project.id)),
          },
        ]}
        settingsActions={[
          { text: 'Auto Save', checked: autosaveEnabled, run: () => setAutosaveEnabled(!autosaveEnabled) },
          {
            text: 'X-ray mode',
            checked: !!config?.scene.xray,
            run: () => onUpdateConfig?.((c) => ({ ...c, scene: { ...c.scene, xray: !c.scene.xray } })),
          },
          {
            text: 'Grid',
            checked: config?.scene.ground !== false,
            run: () => onUpdateConfig?.((c) => ({ ...c, scene: { ...c.scene, ground: !c.scene.ground } })),
          },
          { text: 'Import units', hasSubmenu: true, submenuKey: 'importUnits' },
          { text: 'Scene settings', disabled: isPreviewMode, run: () => handleTargetClick({ t: 'scene' }) },
          { text: showIconsBar ? 'Hide toolbar' : 'Show toolbar', run: () => setShowIconsBar((v) => !v) },
          ...(onOpenCategory ? [{ text: 'Category', run: () => onOpenCategory() }] : []),
        ]}
        onImport={() => fileInputRef.current?.click()}
        onExport={handleExport}
        hasSelection={selectedPartNames.length > 0}
        hasHiddenParts={(config?.hiddenParts || []).length > 0}
      />

      <SharePopover
        isOpen={shareMenuOpen}
        anchorEl={shareBtnRef.current}
        onClose={() => setShareMenuOpen(false)}
        project={project}
        cleanPublicUrl={cleanPublicUrl}
        isPublishing={isPublishing}
        publishBtnState={publishBtnState}
        onToggleShareToWeb={handleToggleShareToWeb}
        onTogglePrivateRestrict={handleTogglePrivateRestrict}
        onUpdateAllChanges={handleUpdateAllChanges}
        isShareToWeb={isShareToWeb}
        isPrivateRestrictOn={isPrivateRestrictOn}
        viewerModes={viewerModes}
        onToggleViewerMode={handleToggleViewerMode}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && onImportFile) {
            onImportFile(file);
          }
          e.target.value = '';
        }}
      />
    </header>
  );
};
