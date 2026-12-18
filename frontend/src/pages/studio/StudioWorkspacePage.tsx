import { detectProductType, detectProductTypeFromParts, productTypeOf } from '../../utils/productTypes';
import React, { useState, useEffect, useRef } from 'react';
import { useAutosaveEnabled } from '../../utils/autosavePreference';
import { isOldDefaultLook, inferCategoryFromModelName } from '../../utils/sceneDefaults';
import { snapshotCfg, configFingerprint, MAX_VERSIONS } from '../../utils/versionSnapshot';
import {
  Save,
  ChevronLeft,
  ChevronRight,
  Box,
  Sun,
  Camera,
  Palette,
  MapPin,
  Play,
  Layers,
  Image as ImageIcon,
  Video,
  Smartphone,
  Share2,
  Folder,
  LayoutGrid,
  Grid3x3,
  CircleDot,
  Waypoints,
  Scan,
  Droplet,
  Expand,
  Eye as EyeIcon,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { editorUrl, loadAliases, parseEditorSplat, rememberEditorNames, resolveEditorSlugs } from '../../utils/editorUrl';
import { ModelItem, ProjectItem, SelectionTarget, SceneConfig, HotspotItem, VersionSnapshot, AnimEditState, VariantItem, VariantCameraState } from '../../types';
import { useStore, getDefaultSceneConfig, DEFAULT_SAVED_VIEWS, RECOMMENDED_SCENE_LOOK } from '../../state/store';
import {
  ensureVariantSettings,
  cloneDefaultVariantSettings,
  syncActiveVariantToConfig,
  switchActiveVariantInConfig,
  syncDefaultVariantLabel,
} from '../../utils/variantIsolation';
import { useAuth } from '../../context/AuthContext';
import { addRecentModel } from '../../utils/recentModels';
import {
  WelcomeModal,
  TutorialsModal,
  hasSeenWelcome,
  markWelcomeSeen,
  OPEN_TUTORIALS_EVENT,
} from '../../components/onboarding/WelcomeTour';
import { Rail } from '../../components/shell/Rail';
import { Sidebar, MainView } from '../../components/shell/Sidebar';
import { AppSidebar } from '../../components/layout/AppSidebar';
import { Header } from '../../components/shell/Header';
import { HomeView } from '../../components/views/HomeView';
import { AllModelsView } from '../../components/views/AllModelsView';
import { ProjectDetailView } from '../../components/views/ProjectDetailView';
import { ArchivedView } from '../../components/views/ArchivedView';
import { RecycleBinView } from '../../components/views/RecycleBinView';
import { TeamView } from '../../components/views/TeamView';
import { SettingsPage } from '../common/SettingsPage';
import { ProfilePage } from '../common/ProfilePage';
import { UploadView } from '../../components/views/UploadView';
import { EditorHeader } from '../../components/editor/EditorHeader';
import { LeftPanel } from '../../components/editor/LeftPanel';
import { Stage } from '../../components/editor/Stage';
import { SceneInspector } from '../../components/editor/right/SceneInspector';
import { LightInspector } from '../../components/editor/right/LightInspector';
import { ViewInspector } from '../../components/editor/right/ViewInspector';
import { VariantInspector } from '../../components/editor/right/VariantInspector';
import { HotspotInspector } from '../../components/editor/right/HotspotInspector';
import { AnimationInspector } from '../../components/editor/right/AnimationInspector';
import { ArInspector } from '../../components/editor/right/ArInspector';
import { ShareInspector } from '../../components/editor/right/ShareInspector';
import { InspectInspector } from '../../components/editor/right/InspectInspector';
import { MaterialInspector } from '../../components/editor/right/MaterialInspector';
import { ScreenshotInspector } from '../../components/editor/right/ScreenshotInspector';
import { VideoExportInspector } from '../../components/editor/right/VideoExportInspector';
import { snapAspect, videoAspect, type SnapFormat, type SnapRatio, type VideoFormat, type VideoRatio } from '../../utils/exportSizes';
import type { GeometryStats } from '../../utils/meshStats';
import { linkViewModes } from '../../utils/viewModes';
import { VersionHistoryInspector } from '../../components/editor/right/VersionHistoryInspector';
import { BottomTimeline } from '../../components/editor/tools/BottomTimeline';
import { VideoExportModal } from '../../components/editor/tools/VideoExportModal';
import { PreviewInspector, SceneDetailedStats } from '../../components/editor/right/PreviewInspector';
import { NewProjectModal } from '../../components/modals/NewProjectModal';
import { RenameModal } from '../../components/modals/RenameModal';
import { ConfirmationModal } from '../../components/common/ConfirmationModal';
import { isProjectLive, isModelLive } from '../../utils/publishState';
import { CategoryModal } from '../../components/modals/CategoryModal';
import { VersionCompareModal } from '../../components/modals/VersionCompareModal';
import { computeConfigChangeSummary, listVersionDifferences, sceneKey, versionDisplayName } from '../../utils/versionDiff';
import { isHotspotInScope, getScopedHotspots } from '../../utils/hotspotScope';
import { deleteModelFile, saveModelFile, registerLiveBlob, getModelFile } from '../../services/db/modelStorage';
import { db } from '../../services/db/database';
import { writeProjectList, slimProjectList } from '../../services/db/projectList';
import { bytesToMb } from '../../utils/formatSize';
import { convertGltfPbrIfNeeded, turnGlb } from '../../utils/gltfPbrConverter';
import { turnHotspot } from '../../utils/turnHotspot';
import { RotateNotice } from '../../components/common/RotateNotice';
import { createDefaultVectaryClip } from '../../utils/animationEngine';
import { uploadTooLargeMessage } from '../../utils/uploadLimit';
import { restingCameraOrbit, restingCameraTarget } from '../../utils/explodeModel';
import { Modal } from '../../components/common/Modal';
import type { MaterialGroup } from '../../utils/materialGroups';

/**
 * The camera's orbit as saved with the scene. It keeps the real zoom distance:
 * saving it as a fixed percentage made the view jump back to the default zoom
 * whenever any setting (wireframe, X-ray...) changed.
 */
function liveOrbitString(mv: any, o: { theta: number; phi: number }): string {
  const live = mv?.getCameraOrbit?.();
  const radius = live && Number.isFinite(live.radius) && live.radius > 0 ? `${Number(live.radius.toFixed(4))}m` : '120%';
  return `${((o.theta * 180) / Math.PI).toFixed(1)}deg ${((o.phi * 180) / Math.PI).toFixed(1)}deg ${radius}`;
}

type AppMode = 'shell' | 'editor';

// Projects keep the name they were given; only a placeholder name is replaced
// by the first imported file's name.
/** Swatch colour of a variant with no model (the default variant's colour). */
const DEFAULT_VARIANT_SWATCH = '#E8E3D7';

const isUntitledProject = (project: { name?: string } | null | undefined) =>
  !project?.name || project.name.trim() === '' || project.name === 'Untitled Project';

export const StudioWorkspacePage: React.FC = () => {
  const {
    org,
    setOrg,
    projects,
    budgets,
    findModel,
    findProject,
    renameProject,
    updateProjectCategory,
    updateModel,
    addModelToProject,
    createProject,
    showToast,
    showUnsupportedModal,
    refreshProjects,
    archived,
    teamMembers,
    deleteModelPermanently,
    uploadLimitMb,
  } = useStore();

  const { role, currentUser } = useAuth();

  const [selectedKeyframeInfo, setSelectedKeyframeInfo] = useState<any>(null);

  const [searchParams] = useSearchParams();

  // /projects/editor/<project-name>/<model-name> names what to open; the older
  // ?projectId=…&modelId=… form still works.
  const editorRoute = parseEditorSplat(useParams()['*']);
  const pathIds = editorRoute ? resolveEditorSlugs(projects, editorRoute.projectSlug, editorRoute.modelSlug, loadAliases()) : null;
  const badEditorRoute = Boolean(editorRoute && !pathIds);
  const urlProjectId =
    pathIds?.projectId || searchParams.get('projectId') || searchParams.get('p') || searchParams.get('project');
  const urlModelId = pathIds?.modelId || searchParams.get('modelId') || searchParams.get('m') || searchParams.get('model');
  const routeMode = pathIds ? 'editor' : searchParams.get('mode');

  // Navigation State (Persisted across refreshes)
  const [appMode, setAppMode] = useState<AppMode>(() => {
    if (badEditorRoute) return 'shell';
    const urlMode = routeMode;
    if (urlMode === 'editor' || (urlProjectId && urlModelId && urlMode !== 'shell')) {
      return 'editor';
    }
    const urlView = searchParams.get('view') as MainView | null;
    if (urlView && ['home', 'all', 'archived', 'bin', 'team', 'settings', 'profile', 'upload', 'project'].includes(urlView)) {
      return 'shell';
    }
    const savedMode = (sessionStorage.getItem('sm_app_mode') as AppMode) || 'shell';
    if (urlProjectId && savedMode !== 'editor') return 'shell';
    return savedMode;
  });
  const [returnMode, setReturnMode] = useState<'shell' | 'editor'>('shell');
  const [currentView, setCurrentView] = useState<MainView>(() => {
    if (badEditorRoute) return 'home';
    const urlMode = routeMode;
    if (urlMode === 'editor') return 'home';
    if (urlProjectId) return 'project';
    const urlView = searchParams.get('view') as MainView | null;
    if (urlView && ['home', 'all', 'archived', 'bin', 'team', 'settings', 'profile', 'upload'].includes(urlView)) {
      return urlView;
    }
    return (sessionStorage.getItem('sm_current_view') as MainView) || 'home';
  });
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(() => {
    if (searchParams.get('new') === 'true' || badEditorRoute) return null;
    if (urlProjectId) return urlProjectId;
    return sessionStorage.getItem('sm_selected_project_id');
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('sm_sidebar_open');
      if (saved !== null) return saved === 'true';
      const legacySaved = localStorage.getItem('sm_studio_sidebar_open');
      return legacySaved !== null ? legacySaved === 'true' : true;
    } catch {
      return true;
    }
  });

  // Editor left & right sidebar collapse and resize state (with min/max bounds)
  // The left panel never gets narrower than its default width.
  const MIN_LEFT_WIDTH = 236;
  const MAX_LEFT_WIDTH = 400;
  const MIN_RIGHT_WIDTH = 240;
  const MAX_RIGHT_WIDTH = 440;
  // The panels never take more than this share of the window, so they shrink
  // with it on smaller screens and the 3D view keeps most of the space. A width
  // set by dragging is kept and comes back when the window is large enough.
  // Tablets (768–1023px): the left panel slides over the 3D view as a drawer
  // and the docked right panel may take a larger share of the narrower window.
  const TABLET_QUERY = '(max-width: 1023px)';
  const [isTabletLayout, setIsTabletLayout] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(TABLET_QUERY).matches
  );
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.(TABLET_QUERY);
    if (!mq) return;
    const onChange = () => {
      setIsTabletLayout(mq.matches);
      if (!mq.matches) setLeftDrawerOpen(false);
    };
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  // On tablets the workspace sidebar starts compact (icons only) so the
  // content keeps the room; the desktop open/closed preference is untouched.
  const [tabletSidebarOpen, setTabletSidebarOpen] = useState(false);
  const shellSidebarOpen = isTabletLayout ? tabletSidebarOpen : sidebarOpen;
  const LEFT_MAX_VW = 22;
  const RIGHT_MAX_VW = isTabletLayout ? 36 : 28;
  const leftPanelWrapRef = useRef<HTMLDivElement>(null);
  const rightPanelWrapRef = useRef<HTMLDivElement>(null);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sm_editor_right_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [leftPanelWidth, setLeftPanelWidth] = useState(() => {
    try {
      const n = Number(localStorage.getItem('sm_editor_left_width'));
      return Number.isFinite(n) && n >= MIN_LEFT_WIDTH && n <= MAX_LEFT_WIDTH ? n : 236;
    } catch {
      return 236;
    }
  });
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    try {
      const n = Number(localStorage.getItem('sm_editor_right_width'));
      return Number.isFinite(n) && n >= MIN_RIGHT_WIDTH && n <= MAX_RIGHT_WIDTH ? n : 288;
    } catch {
      return 288;
    }
  });
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const [leftPanelTab, setLeftPanelTab] = useState<'project' | 'workspaces'>('project');

  useEffect(() => {
    try {
      localStorage.setItem('sm_editor_right_collapsed', String(rightPanelCollapsed));
      localStorage.setItem('sm_editor_left_width', String(leftPanelWidth));
      localStorage.setItem('sm_editor_right_width', String(rightPanelWidth));
    } catch {}
  }, [rightPanelCollapsed, leftPanelWidth, rightPanelWidth]);

  const startPanelResize = (side: 'left' | 'right', e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    // Start from the width actually shown, which the window may be capping.
    const wrap = (side === 'left' ? leftPanelWrapRef : rightPanelWrapRef).current;
    const startWidth = wrap?.offsetWidth || (side === 'left' ? leftPanelWidth : rightPanelWidth);
    setResizingSide(side);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (side === 'left') {
        // Capped to what the window allows, so dragging back has no dead zone.
        const cap = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, (window.innerWidth * LEFT_MAX_VW) / 100));
        setLeftPanelWidth(Math.round(Math.min(cap, Math.max(MIN_LEFT_WIDTH, startWidth + dx))));
      } else {
        const cap = Math.min(MAX_RIGHT_WIDTH, Math.max(MIN_RIGHT_WIDTH, (window.innerWidth * RIGHT_MAX_VW) / 100));
        setRightPanelWidth(Math.round(Math.min(cap, Math.max(MIN_RIGHT_WIDTH, startWidth - dx))));
      }
    };

    const onUp = () => {
      setResizingSide(null);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  useEffect(() => {
    const isNew = searchParams.get('new') === 'true';
    if (isNew) {
      // One sign-in can deliver `new=true` twice within milliseconds (the login
      // page and the /login route guard both redirect; StrictMode re-runs
      // effects). Reuse the project made moments ago rather than a second blank one.
      let created: { projectId: string; modelId: string; at: number } | null = null;
      try {
        created = JSON.parse(sessionStorage.getItem('sm_new_project_created') || 'null');
      } catch {
        created = null;
      }
      if (!created || Date.now() - created.at > 4000) {
        created = { ...createProject('Untitled Project', '', ''), at: Date.now() };
        sessionStorage.setItem('sm_new_project_created', JSON.stringify(created));
      }
      const { projectId, modelId } = created;
      setSelectedProjectId(projectId);
      setActiveModelId(modelId);
      setAppMode('editor');
      sessionStorage.setItem('sm_app_mode', 'editor');
      sessionStorage.setItem('sm_selected_project_id', projectId);
      sessionStorage.setItem('sm_active_model_id', modelId);
      window.history.replaceState({}, '', `/projects?mode=editor&projectId=${projectId}&modelId=${modelId}`);
      return;
    }

    if (badEditorRoute) {
      showToast('That project or model was not found.');
      window.history.replaceState({}, '', '/projects?view=home');
      return;
    }
    const urlProj = urlProjectId;
    const urlMod = urlModelId;
    const urlMode = routeMode;
    if (urlProj) {
      setSelectedProjectId(urlProj);
      if (urlMod) {
        setActiveModelId(urlMod);
      }
      if (urlMode === 'editor' || (urlMod && urlMode !== 'shell')) {
        setAppMode('editor');
      } else if ((sessionStorage.getItem('sm_app_mode') as AppMode | null) !== 'editor' || searchParams.get('view') === 'project') {
        setCurrentView('project');
        setAppMode('shell');
      }
      return;
    }
    const v = searchParams.get('view') as MainView | null;
    if (v && ['home', 'all', 'archived', 'bin', 'team', 'settings', 'profile', 'upload'].includes(v)) {
      setCurrentView(v);
      setSelectedProjectId(null);
      setAppMode('shell');
    }
  }, [searchParams]);

  const toggleSidebar = () => {
    if (isTabletLayout) {
      setTabletSidebarOpen((v) => !v);
      return;
    }
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sm_sidebar_open', String(next));
      } catch { }
      return next;
    });
  };

  // Active Model & Editor State
  const [activeModelId, setActiveModelId] = useState<string | null>(() => {
    if (searchParams.get('new') === 'true' || badEditorRoute) return null;
    return urlModelId || sessionStorage.getItem('sm_active_model_id');
  });
  const [editorTarget, setEditorTarget] = useState<SelectionTarget>({ t: 'scene' });
  const [isPlacingHotspot, setIsPlacingHotspot] = useState(false);
  // Direct-manipulation gizmo state for the Animation editor (ephemeral).
  const [animEdit, setAnimEdit] = useState<AnimEditState>({ mode: 'none', nodeId: 'root' });
  const [availableAnimations, setAvailableAnimations] = useState<string[]>([]);
  const [availableMaterials, setAvailableMaterials] = useState<string[]>([]);
  // Model objects with the materials inside each, for the Materials tree.
  const [materialGroups, setMaterialGroups] = useState<MaterialGroup[]>([]);
  const [geometryStats, setGeometryStats] = useState<(GeometryStats & { textures: number; lines: number }) | undefined>(undefined);
  const [editorStats, setEditorStats] = useState<{ mb: number; tris: number; materials: number; drawCalls?: number }>({
    mb: 0,
    tris: 0,
    materials: 1,
  });

  // Screenshot Export state — the format/transparency choices and resolution
  // buttons live in the right panel (ScreenshotInspector), but the actual
  // capture must run inside Stage (it needs the live model-viewer/Three.js
  // pipeline). This is the shared channel between the two: the inspector
  // writes format/transparency directly, and "requests" a capture by bumping
  // `screenshotRequest`'s nonce; Stage watches that prop and performs the
  // render, then clears it via onScreenshotRequestHandled.
  const [screenshotFormat, setScreenshotFormat] = useState<SnapFormat>('png');
  const [transparentScreenshot, setTransparentScreenshot] = useState(false);
  const [snapRatio, setSnapRatio] = useState<SnapRatio>('original');
  const [videoRatio, setVideoRatio] = useState<VideoRatio>('16:9');
  const [isCapturingScreenshot, setIsCapturingScreenshot] = useState(false);
  const [capturingPresetName, setCapturingPresetName] = useState<string | null>(null);
  const [screenshotRequest, setScreenshotRequest] = useState<{ presetKey: string; ratio: SnapRatio; nonce: number } | null>(null);

  // 360° Video Export state — same channel pattern as the screenshot export
  // above: the right panel (VideoExportInspector) owns the resolution list
  // and start/stop UI, Stage performs the actual recording and reports its
  // live isRecording/label back up here so the panel can reflect it.
  const [isRecording, setIsRecording] = useState(false);
  const [recordingLabel, setRecordingLabel] = useState<string | null>(null);
  const [videoFormat, setVideoFormat] = useState<VideoFormat>('mp4');
  const [recordDuration, setRecordDuration] = useState(8);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [videoRecordRequest, setVideoRecordRequest] = useState<{
    action: 'start' | 'stop';
    presetKey?: string;
    ratio?: VideoRatio;
    nonce: number;
  } | null>(null);

  // Sync navigation, active model & URL so hard refresh stays on the same page
  React.useEffect(() => {
    sessionStorage.setItem('sm_app_mode', appMode);
    sessionStorage.setItem('sm_current_view', currentView);
    if (selectedProjectId) {
      sessionStorage.setItem('sm_selected_project_id', selectedProjectId);
    } else {
      sessionStorage.removeItem('sm_selected_project_id');
    }
    if (activeModelId) {
      sessionStorage.setItem('sm_active_model_id', activeModelId);
    } else {
      sessionStorage.removeItem('sm_active_model_id');
    }

    if (searchParams.get('new') === 'true') return;
    if (appMode === 'shell') {
      const nextUrl =
        currentView === 'project' && selectedProjectId
          ? `/projects?view=project&projectId=${encodeURIComponent(selectedProjectId)}`
          : `/projects?view=${encodeURIComponent(currentView)}`;
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState({}, '', nextUrl);
      }
    } else if (appMode === 'editor' && activeModelId) {
      const nextUrl = selectedProjectId
        ? editorUrl(projects, selectedProjectId, activeModelId)
        : `/projects?mode=editor&modelId=${encodeURIComponent(activeModelId)}`;
      // Compared as the browser writes it: non-Latin names are percent-encoded.
      const wanted = new URL(nextUrl, window.location.origin);
      if (window.location.pathname + window.location.search !== wanted.pathname + wanted.search) {
        window.history.replaceState({}, '', nextUrl);
      }
    }
  }, [appMode, currentView, selectedProjectId, activeModelId, searchParams, projects]);

  // Remember every project and model name, so an editor address saved under an
  // earlier name keeps opening it after a rename.
  React.useEffect(() => {
    rememberEditorNames(projects);
  }, [projects]);

  // Modal State
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const newProjectFileInputRef = useRef<HTMLInputElement>(null);
  // File picker opened straight away when a variant is added; the chosen file
  // becomes that new variant's 3D model.
  const newVariantFileInputRef = useRef<HTMLInputElement>(null);
  const newVariantIdRef = useRef<string | null>(null);
  const lastCreatedRef = useRef<{ projectId: string; modelId: string } | null>(null);
  const [isVideoExportModalOpen, setIsVideoExportModalOpen] = useState(false);
  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const [renameModalConfig, setRenameModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    label?: string;
    step?: string;
    submitLabel?: string;
    initialValue: string;
    onSave: (newName: string) => void;
  }>({
    isOpen: false,
    title: '',
    initialValue: '',
    onSave: () => { },
  });

  const handleNavigate = (view: MainView, projectId: string | null = null) => {
    setCurrentView(view);
    setSelectedProjectId(projectId);
    setAppMode('shell');
  };

  const handleOpenEditor = (modelId: string) => {
    setActiveModelId(modelId);
    setEditorTarget({ t: 'scene' });
    setIsPlacingHotspot(false);
    setIsPreviewMode(false);
    setAppMode('editor');
  };

  // Imports a file as one variant's own 3D model (used for every variant except
  // the first, which is the main model).
  const importFileIntoVariant = async (variantId: string, file: File, rawName: string) => {
    let fileForUpload: File | Blob = file;
    try {
      const { blob, converted } = await convertGltfPbrIfNeeded(file);
      if (converted) fileForUpload = blob;
    } catch (err) {
      console.warn('gltfPbrConverter: skipping conversion, using original file:', err);
    }
    const src = URL.createObjectURL(fileForUpload);
    const mb = bytesToMb(file.size);
    registerLiveBlob(variantId, src);
    registerLiveBlob(src, src);
    await saveModelFile(variantId, fileForUpload);
    handleUpdateActiveConfig((c) => ({
      ...c,
      activeVariant: variantId,
      variants: c.variants.map((item) =>
        item.id === variantId
          ? {
              ...item,
              src,
              fileName: file.name,
              mb,
              fileVariant: null,
              // A placeholder name ("Variant 2") takes the file's name.
              label: /^Variant \d+$/.test(item.label || '') || !item.label ? rawName : item.label,
              // A new preview image is made from the new model.
              thumbnail: undefined,
              image: undefined,
              customImage: undefined,
              camera: { orbit: '28deg 74deg 120%', fov: 29, target: undefined },
              materials: [],
              materialSettings: [],
              hiddenParts: [],
              activeMaterial: undefined,
            }
          : item
      ),
    }));
    setEditorTarget({ t: 'variant', id: variantId });
    showToast(`3D model added to the variant`);
  };

  // Turns the model on screen inside its file, so every view of it agrees.
  const turningRef = useRef(false);
  const handleTurnModel = async (degrees: number) => {
    const model = activeModel;
    if (!model?.src || turningRef.current) return;
    const rows = activeConfig.variants || [];
    const active = rows.find((v) => v.id === activeConfig.activeVariant);
    // A variant with its own file is turned on its own; otherwise the main model.
    const own = active && active.id !== rows[0]?.id && active.src ? active : null;
    const fileId = own ? own.id : model.id;
    turningRef.current = true;
    try {
      const stored = (await getModelFile(fileId)) || (await (await fetch(own?.src || model.src)).blob());
      const turned = await turnGlb(stored, degrees);
      if (!turned) {
        showToast('Only .glb files can be turned');
        return;
      }
      const src = URL.createObjectURL(turned);
      registerLiveBlob(fileId, src);
      registerLiveBlob(src, src);
      await saveModelFile(fileId, turned);
      const ownFiles = new Set(rows.slice(1).filter((v) => v.src).map((v) => v.id));
      // Hotspots sit on the model, so the ones on this file turn with it.
      const turns = (variantId?: string) => (own ? variantId === own.id : !ownFiles.has(variantId || ''));
      const stale = { thumbnail: undefined, image: undefined, customImage: undefined };
      updateModel(model.id, (m) => {
        const cfg = m.cfg && {
          ...m.cfg,
          hotspots: (m.cfg.hotspots || []).map((h) => (turns(h.variantId) ? turnHotspot(h, degrees) : h)),
          variants: (m.cfg.variants || []).map((v, i) => {
            if (own) return v.id === own.id ? { ...v, ...stale, src } : v;
            if (ownFiles.has(v.id)) return v;
            return { ...v, ...stale, ...(i === 0 && v.src ? { src } : {}) };
          }),
        };
        return own ? { ...m, cfg } : { ...m, src, thumbnail: undefined, customImage: undefined, cfg };
      });
    } catch (err) {
      console.error('Turning the model failed:', err);
      showToast('Could not turn the model');
    } finally {
      turningRef.current = false;
    }
  };

  const handleImportFile = async (file: File) => {
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      const projectColor = activeProject?.tint
        ? `var(--${activeProject.tint}, var(--accent, #C05621))`
        : 'var(--accent, #C05621)';
      showUnsupportedModal(file.name, projectColor);
      return;
    }
    const tooLarge = uploadTooLargeMessage(file, uploadLimitMb);
    if (tooLarge) {
      showToast(tooLarge);
      return;
    }
    const rawName = file.name.replace(/\.[^/.]+$/, '');
    addRecentModel(currentUser?.id || currentUser?.email || 'guest', file, file.name);

    // A variant other than the first one is selected: the file becomes that
    // variant's own 3D model (the main model is left as it is).
    const variantRows = activeConfig?.variants || [];
    const targetVariant = variantRows.find((v) => v.id === activeConfig?.activeVariant);
    if (activeModel && targetVariant && variantRows.length > 1 && targetVariant.id !== variantRows[0]?.id) {
      await importFileIntoVariant(targetVariant.id, file, rawName);
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    const mb = bytesToMb(file.size);

    const currentModelId = activeModel?.id || lastCreatedRef.current?.modelId;
    const currentProjectId = activeProject?.id || lastCreatedRef.current?.projectId;

    const existingModelFound = currentModelId ? findModel(currentModelId) : null;
    const existingProjectFound = currentProjectId
      ? findProject(currentProjectId)
      : (projects && projects.length > 0 ? projects[0] : null);

    if (existingModelFound) {
      registerLiveBlob(currentModelId, blobUrl);
      registerLiveBlob(blobUrl, blobUrl);
      await saveModelFile(currentModelId, file);
      updateModel(currentModelId, (m) => {
        const nextCfg = m.cfg ? { ...m.cfg } : getDefaultSceneConfig(blobUrl, rawName, mb);
        // The first model imported into an empty model slot starts with the
        // recommended studio look; re-importing keeps the look already chosen.
        const firstImport = !m.src;
        nextCfg.scene = {
          ...nextCfg.scene,
          ...(firstImport ? RECOMMENDED_SCENE_LOOK : {}),
          ground: true,
          turntable: 0,
          groundOffset: 0,
        };
        // Clear previous model dimensions so the newly imported model computes its true bounds & pivot
        if (nextCfg.ar) {
          delete (nextCfg.ar as any).dims;
          // Another product may go somewhere else; a name that says nothing
          // keeps the type chosen by hand.
          nextCfg.ar = { ...nextCfg.ar, partsType: undefined };
          if (firstImport || detectProductType(rawName)) nextCfg.ar.productType = undefined;
        }
        if (nextCfg.camera) {
          nextCfg.camera.target = undefined;
          nextCfg.camera.orbit = '28deg 74deg 120%';
          nextCfg.camera.fov = 29;
        }
        nextCfg.activeViewId = undefined;
        nextCfg.views = DEFAULT_SAVED_VIEWS.map((v) => ({ ...v }));
        nextCfg.hotspots = [];
        nextCfg.activeMaterial = undefined;
        nextCfg.materials = [];
        nextCfg.hiddenParts = [];

        if (nextCfg.variants && nextCfg.variants.length > 0) {
          nextCfg.variants = nextCfg.variants.map((v, idx) =>
            v.id === 'c1' || v.id === 'default' || idx === 0
              ? {
                  ...v,
                  ...(firstImport
                    ? {
                        scene: { ...(v.scene || nextCfg.scene), ...RECOMMENDED_SCENE_LOOK },
                        sceneSettings: { ...(v.sceneSettings || v.scene || nextCfg.scene), ...RECOMMENDED_SCENE_LOOK },
                      }
                    : {}),
                  label: isModelLive(m) ? m.name : rawName,
                  src: blobUrl,
                  fileName: file.name,
                  mb,
                  thumbnail: undefined,
                  image: undefined,
                  customImage: undefined,
                  camera: { orbit: '28deg 74deg 120%', fov: 29, target: undefined },
                  materials: [],
                  materialSettings: [],
                  hiddenParts: [],
                  activeMaterial: undefined,
                  activeViewId: undefined,
                  views: DEFAULT_SAVED_VIEWS.map((dv) => ({ ...dv })),
                  viewSettings: DEFAULT_SAVED_VIEWS.map((dv) => ({ ...dv })),
                }
              : v
          );
        }
        return {
          ...m,
          // A live model keeps the name its public link was made from.
          name: isModelLive(m) ? m.name : rawName,
          src: blobUrl,
          mb,
          thumbnail: undefined,
          customImage: undefined,
          cfg: nextCfg,
        };
      });

      // The project takes the imported model's name when it is still untitled
      // or holds only this model (it is renamed on the Home page otherwise).
      const ownerProject = currentProjectId ? findProject(currentProjectId) : null;
      if (
        ownerProject &&
        !isProjectLive(ownerProject) &&
        (isUntitledProject(ownerProject) || (ownerProject.models || []).length <= 1)
      ) {
        renameProject(ownerProject.id, rawName);
      }
      if (ownerProject && !ownerProject.cat) {
        updateProjectCategory(ownerProject.id, inferCategoryFromModelName(rawName, Object.keys(budgets)), true);
      }
    } else if (existingProjectFound) {
      const nextCfg = getDefaultSceneConfig(blobUrl, rawName, mb);
      nextCfg.scene = {
        ...nextCfg.scene,
        ground: true,
        turntable: 0,
        groundOffset: 0,
      };
      const newModelId = addModelToProject(existingProjectFound.id, {
        name: rawName,
        src: blobUrl,
        status: 'draft',
        mb,
        cfg: nextCfg,
      });
      registerLiveBlob(newModelId, blobUrl);
      registerLiveBlob(blobUrl, blobUrl);
      await saveModelFile(newModelId, file);
      setActiveModelId(newModelId);
      setSelectedProjectId(existingProjectFound.id);
      if (isUntitledProject(existingProjectFound)) {
        renameProject(existingProjectFound.id, rawName);
      }
      if (!existingProjectFound.cat) {
        updateProjectCategory(existingProjectFound.id, inferCategoryFromModelName(rawName, Object.keys(budgets)), true);
      }
      window.history.replaceState({}, '', `/projects?mode=editor&projectId=${existingProjectFound.id}&modelId=${newModelId}`);
    } else {
      const inferredCat = inferCategoryFromModelName(rawName, Object.keys(budgets));
      const { projectId: newProjId, modelId: newModelId } = createProject(rawName, '', inferredCat, blobUrl, mb);
      registerLiveBlob(newModelId, blobUrl);
      registerLiveBlob(blobUrl, blobUrl);
      await saveModelFile(newModelId, file);
      setSelectedProjectId(newProjId);
      setActiveModelId(newModelId);
      sessionStorage.setItem('sm_app_mode', 'editor');
      sessionStorage.setItem('sm_selected_project_id', newProjId);
      sessionStorage.setItem('sm_active_model_id', newModelId);
      window.history.replaceState({}, '', `/projects?mode=editor&projectId=${newProjId}&modelId=${newModelId}`);
    }

    showToast(detectProductType(rawName) ? `Loaded ${rawName}` : `Loaded ${rawName}. Check its product type in the AR panel.`);
  };

  // "Upload model" in a project opens the editor on a new empty model, where the
  // file is dropped or browsed. If the visitor leaves without importing one,
  // the empty model is removed again (see requestExit).
  const pendingUploadModelRef = useRef<string | null>(null);
  const handleUploadIntoEditor = (projectId: string) => {
    const modelId = addModelToProject(projectId, { name: 'Untitled Model', src: '', status: 'draft', mb: 0 });
    pendingUploadModelRef.current = modelId;
    setSelectedProjectId(projectId);
    handleOpenEditor(modelId);
  };

  const handleCreateNewProject = () => {
    const { projectId, modelId } = createProject('Untitled Project', '', '');
    lastCreatedRef.current = { projectId, modelId };
    window.open(`/projects?mode=editor&projectId=${projectId}&modelId=${modelId}`, '_blank');
  };

  // One confirmation dialog for every destructive action in the editor.
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', confirmLabel: 'Delete', onConfirm: () => {} });
  const askToConfirm = (title: string, message: string, confirmLabel: string, onConfirm: () => void) =>
    setConfirmDialog({ isOpen: true, title, message, confirmLabel, onConfirm });

  // Removes one variant row (and its own 3D file), selects the first variant
  // and keeps the Variants panel open.
  const deleteVariantRow = (varId: string) => {
    const rows = activeConfig?.variants || [];
    if (rows.length <= 1 || varId === rows[0]?.id) return;
    deleteModelFile(varId);
    const firstId = rows[0].id;
    handleUpdateActiveConfig((c) => {
      const remaining = c.variants.filter((v) => v.id !== varId);
      return {
        ...c,
        variants: remaining,
        activeVariant: c.activeVariant === varId ? remaining[0]?.id || firstId : c.activeVariant,
      };
    });
    setEditorTarget({ t: 'variant', id: firstId });
    showToast('Variant deleted');
  };
  const confirmDeleteVariant = (varId: string) => {
    const row = (activeConfig?.variants || []).find((v) => v.id === varId);
    askToConfirm(
      'Delete?',
      `"${row?.label || 'This variant'}" Variant will be permanently deleted. Are Your Sure ?`,
      'Delete',
      () => deleteVariantRow(varId)
    );
  };

  const handleDeleteCurrentModel = () => {
    if (!activeModel) return;
    deleteModelFile(activeModel.id);
    // Each variant's own model file goes too.
    (activeModel.cfg?.variants || []).slice(1).forEach((v) => {
      if (v.src) deleteModelFile(v.id);
    });
    updateModel(activeModel.id, (m) => ({
      ...m,
      src: '',
      mb: 0,
      name: 'Untitled Model',
      thumbnail: undefined,
      customImage: undefined,
      cfg: {
        ...m.cfg,
        // Material edits, hidden parts and the selected material belonged to the
        // deleted file: drop them so they don't carry over to the next import.
        materials: [],
        activeMaterial: undefined,
        hiddenParts: [],
        lockedMaterials: [],
        deletedMaterials: [],
        parts: [],
        variants: (m.cfg?.variants || []).map((v, idx) => ({
          ...v,
          src: '',
          fileName: undefined,
          mb: 0,
          fileVariant: null,
          // The model is gone, so its picture, name and swatch go too.
          label: idx === 0 ? 'Default' : `Variant ${idx + 1}`,
          hex: DEFAULT_VARIANT_SWATCH,
          thumbnail: undefined,
          image: undefined,
          customImage: undefined,
          materials: [],
          materialSettings: [],
          activeMaterial: undefined,
          hiddenParts: [],
        })),
      },
    }));
    // Nothing is loaded any more: clear the material and animation lists and
    // the stats, and send the side panels back to Scene settings.
    setAvailableMaterials([]);
    setMaterialGroups([]);
    setAvailableAnimations([]);
    setEditorStats({ mb: 0, tris: 0, materials: 1 });
    setGeometryStats(undefined);
    setSceneDetailedStats(undefined);
    setEditorTarget({ t: 'scene' });
    // The project was named after its only model, so it goes back to untitled too
    // (and takes the next imported file's name again).
    const owner = findModel(activeModel.id)?.project;
    if (owner && (owner.models || []).length <= 1 && !isUntitledProject(owner)) {
      renameProject(owner.id, 'Untitled Project');
    }
    showToast('Model deleted');
  };

  // Preview Mode is an in-editor state — keeps user in Editing Page with single Preview button toggle
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [sceneDetailedStats, setSceneDetailedStats] = useState<SceneDetailedStats | undefined>(undefined);

  // First visit to the editor: a welcome, then the tutorials. Help ▸ Tutorials
  // reopens the tutorials later.
  const tourUserKey = currentUser?.id || currentUser?.email || '';
  const [tourStep, setTourStep] = useState<'welcome' | 'tutorials' | null>(null);
  useEffect(() => {
    if (appMode === 'editor' && tourUserKey && !hasSeenWelcome(tourUserKey)) setTourStep('welcome');
  }, [appMode, tourUserKey]);
  useEffect(() => {
    const open = () => setTourStep('tutorials');
    window.addEventListener(OPEN_TUTORIALS_EVENT, open);
    return () => window.removeEventListener(OPEN_TUTORIALS_EVENT, open);
  }, []);
  const finishWelcome = (next: 'tutorials' | null) => {
    if (tourUserKey) markWelcomeSeen(tourUserKey);
    setTourStep(next);
  };

  const handlePreview = (modelId: string) => {
    handleOpenEditor(modelId);
    setIsPreviewMode(true);
  };

  // Undo & Redo History Stacks (isolated per variant)
  const [undoStacksByVariant, setUndoStacksByVariant] = useState<Record<string, SceneConfig[]>>({});
  const [redoStacksByVariant, setRedoStacksByVariant] = useState<Record<string, SceneConfig[]>>({});

  // Version History Preview & Compare States
  const [previewingVersion, setPreviewingVersion] = useState<VersionSnapshot | null>(null);
  const [compareVersion, setCompareVersion] = useState<VersionSnapshot | null>(null);

  // Clear undo/redo stacks & version previews when switching active models
  React.useEffect(() => {
    setUndoStacksByVariant({});
    setRedoStacksByVariant({});
    setPreviewingVersion(null);
    setCompareVersion(null);
  }, [activeModelId, appMode]);

  const activeModelFound = activeModelId ? findModel(activeModelId) : null;
  const urlModeParam = routeMode;
  const isNewParam = searchParams.get('new') === 'true';

  const activeProject: ProjectItem | null =
    activeModelFound?.project ||
    projects.find((p) => p.id === selectedProjectId) ||
    (selectedProjectId ? findProject(selectedProjectId) : null) ||
    (urlModeParam === 'editor' && selectedProjectId
      ? {
        id: selectedProjectId,
        name: 'Untitled Project',
        desc: '',
        cat: '',
        created: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tint: 'blue',
        models: activeModelFound?.model ? [activeModelFound.model] : [],
      }
      : null) ||
    (!isNewParam ? projects[0] : null) ||
    (appMode === 'editor' || urlModeParam === 'editor' || isNewParam
      ? {
        id: selectedProjectId || 'p_default',
        name: 'Untitled Project',
        desc: '',
        cat: '',
        created: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tint: 'blue',
        models: [],
      }
      : null);

  // When a specific model or project was asked for (e.g. a new project opened
  // in a new tab before its data arrived), never show another project's model
  // in its place: that loaded e.g. the first project's model with its progress
  // bar instead of the empty new project.
  const askedForSpecific = Boolean(activeModelId || selectedProjectId);
  const activeModel: ModelItem | null =
    activeModelFound?.model ||
    (!isNewParam && (!activeModelId || !selectedProjectId || activeProject?.id === selectedProjectId)
      ? activeProject?.models?.[0]
      : null) ||
    (!isNewParam && !askedForSpecific ? projects[0]?.models?.[0] : null) ||
    (appMode === 'editor' || urlModeParam === 'editor' || isNewParam
      ? {
        id: activeModelId || 'm_default',
        name: 'Untitled',
        src: '',
        status: 'draft',
        mb: 0,
        updated: new Date().toISOString(),
        cfg: getDefaultSceneConfig('', 'Untitled', 0),
      }
      : null);

  // Fallbacks only fill an empty selection. Functional updates matter: the
  // `new=true` effect sets the fresh project in the same commit, and these
  // closures still see null — a plain set would overwrite it with a placeholder.
  React.useEffect(() => {
    if (appMode === 'editor' && !activeModelId && activeModel?.id) {
      setActiveModelId((prev) => prev ?? activeModel.id);
    }
  }, [appMode, activeModelId, activeModel?.id]);

  React.useEffect(() => {
    if (appMode === 'editor' && !selectedProjectId && activeProject?.id) {
      setSelectedProjectId((prev) => prev ?? activeProject.id);
    }
  }, [appMode, selectedProjectId, activeProject?.id]);
  const activeConfig: SceneConfig = React.useMemo(() => {
    if (!activeModel?.cfg) return getDefaultSceneConfig();
    const cfg = ensureVariantSettings(activeModel.cfg);
    if (!activeModel.src && cfg.scene) {
      cfg.scene.ground = false;
    }
    if (activeModel.src && activeModel.name) {
      return syncDefaultVariantLabel(cfg, activeModel.name, true) || cfg;
    }
    return cfg;
  }, [activeModel?.cfg, activeModel?.src, activeModel?.name]);

  const activeVarKey = activeConfig.activeVariant || activeConfig.variants?.[0]?.id || 'c1';
  const currentUndoStack = undoStacksByVariant[activeVarKey] || [];
  const currentRedoStack = redoStacksByVariant[activeVarKey] || [];

  // Switching the active model/variant must not leave the right panel showing a
  // hotspot that belongs to a different model. Drop back to the Scene inspector
  // when the selected hotspot is no longer in scope for what's on stage.
  React.useEffect(() => {
    if (editorTarget.t !== 'hotspot') return;
    const h = activeConfig.hotspots.find((x) => x.id === editorTarget.id);
    if (!h || !isHotspotInScope(activeConfig, h, activeModel?.id)) {
      setEditorTarget({ t: 'scene' });
    }
  }, [activeConfig.activeVariant, activeModel?.id]);

  // User requested: "remove all except animation 1. remove in left panel also"
  // Keep only 'Animation 1' in activeModel's createdClips and prune all other clips
  React.useEffect(() => {
    if (!activeModelId || !activeModel) return;
    const currentCfg = activeModel.cfg;
    if (!currentCfg?.animation) return;
    const clips = currentCfg.animation.createdClips || [];
    const hasNonAnim1 = clips.some((c) => c.name !== 'Animation 1');
    if (hasNonAnim1) {
      const anim1 = clips.find((c) => c.name === 'Animation 1') || createDefaultVectaryClip('Animation 1', 4);
      handleUpdateActiveConfig((c) => ({
        ...c,
        animation: {
          ...c.animation,
          activeClipId: anim1.id,
          activeClipType: 'created',
          clip: anim1.name,
          playing: false,
          time: 0,
          createdClips: [anim1],
          markIn: 0,
          markOut: anim1.duration || 4,
          playbackType: 'single',
        },
      }));
    }
  }, [activeModelId, activeModel?.cfg?.animation?.createdClips]);

  // Scenes still on the previous untouched default ("Studio soft" with its
  // standard exposure and shadow) move to the current default look when opened.
  // Anything the user changed is left as it is.
  const lookMigratedRef = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (appMode !== 'editor' || !activeModelId || !activeModel?.cfg) return;
    if (lookMigratedRef.current.has(activeModelId)) return;
    lookMigratedRef.current.add(activeModelId);
    const isOldDefault = isOldDefaultLook;
    const cfg = activeModel.cfg;
    const variantsOld = (cfg.variants || []).some((v) => isOldDefault(v.scene || v.sceneSettings));
    if (!isOldDefault(cfg.scene) && !variantsOld) return;
    updateModel(activeModelId, (prev) => {
      if (!prev.cfg) return prev;
      const c = prev.cfg;
      return {
        ...prev,
        cfg: {
          ...c,
          scene: isOldDefault(c.scene) ? { ...c.scene, ...RECOMMENDED_SCENE_LOOK } : c.scene,
          variants: (c.variants || []).map((v) => {
            const vs = v.scene || v.sceneSettings;
            if (!isOldDefault(vs)) return v;
            const next = { ...vs!, ...RECOMMENDED_SCENE_LOOK };
            return { ...v, scene: next, sceneSettings: { ...next } };
          }),
        },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appMode, activeModelId, activeModel?.cfg]);

  // Auto-save: at most one automatic version every minute. The first edit
  // after a save starts the timer; later edits don't restart it, so steady
  // editing still gets a version every minute, holding the latest state then.
  // Unsaved edits are also saved straight away when you leave the editor,
  // switch model, or close the page.
  const AUTO_SAVE_INTERVAL_MS = 60 * 1000;
  const autoSaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoSavedConfigRef = React.useRef<string>('');
  const autosaveEnabled = useAutosaveEnabled();
  // Updated after each commit (not during render), so when the model switches
  // the flush below still sees the model that was being edited.
  const autoSaveLatestRef = React.useRef({ activeModelId, activeModel, previewing: !!previewingVersion });
  React.useEffect(() => {
    autoSaveLatestRef.current = { activeModelId, activeModel, previewing: !!previewingVersion };
  });

  const cancelAutoSaveTimer = React.useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  /** Adds an automatic version of the model last on stage, if it changed since the last version. */
  const saveAutoVersionNow = React.useCallback(() => {
    const latest = autoSaveLatestRef.current;
    if (latest.previewing || !latest.activeModelId || !latest.activeModel) return;
    const modelId = latest.activeModelId;
    const currentCfg = latest.activeModel.cfg || getDefaultSceneConfig();
    const currentKey = configFingerprint(currentCfg);
    const lastSavedVersion = (currentCfg.versions || [])[0];

    // Nothing new since the last saved version: don't save a duplicate.
    if (lastSavedVersion && configFingerprint(lastSavedVersion.cfg) === currentKey) {
      lastAutoSavedConfigRef.current = currentKey;
      return;
    }
    const changes = computeConfigChangeSummary(lastSavedVersion?.cfg, currentCfg);
    if (changes.length === 0 || (changes.length === 1 && changes[0] === 'Initial project snapshot')) {
      lastAutoSavedConfigRef.current = currentKey;
      return;
    }

    const autoSnapshot: VersionSnapshot = {
      id: 'ver_auto_' + Date.now(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
      createdAt: Date.now(),
      user: 'System Auto-save',
      name: `Auto-save: ${changes[0]}`,
      note: `Auto-save: ${changes[0]}`,
      description: changes.join(' · '),
      type: 'auto',
      changeSummary: changes,
      cfg: snapshotCfg(currentCfg),
    };
    updateModel(modelId, (prev) => ({
      ...prev,
      cfg: {
        ...(prev.cfg || currentCfg),
        versions: [autoSnapshot, ...((prev.cfg || currentCfg).versions || []).slice(0, MAX_VERSIONS)],
      },
    }));
    lastAutoSavedConfigRef.current = currentKey;
  }, [updateModel]);

  /** Saves pending edits now (leaving, switching model, closing the page). */
  const flushAutoSave = React.useCallback(() => {
    if (!autoSaveTimerRef.current) return; // nothing waiting to be saved
    cancelAutoSaveTimer();
    saveAutoVersionNow();
  }, [cancelAutoSaveTimer, saveAutoVersionNow]);
  const flushAutoSaveRef = React.useRef(flushAutoSave);
  flushAutoSaveRef.current = flushAutoSave;

  // Leaving the editor, switching model, or unmounting: save what's pending.
  React.useEffect(() => () => flushAutoSaveRef.current(), [activeModelId, appMode]);

  // Closing or reloading the page.
  React.useEffect(() => {
    const onLeave = () => flushAutoSaveRef.current();
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);

  React.useEffect(() => {
    if (appMode !== 'editor' || !activeModelId || !activeModel || !autosaveEnabled || previewingVersion) {
      cancelAutoSaveTimer();
      return;
    }
    if (lastAutoSavedConfigRef.current === configFingerprint(activeConfig)) return;
    if (autoSaveTimerRef.current) return; // already scheduled

    const modelIdAtStart = activeModelId;
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (autoSaveLatestRef.current.activeModelId !== modelIdAtStart) return;
      saveAutoVersionNow();
    }, AUTO_SAVE_INTERVAL_MS);
  }, [activeConfig, activeModelId, activeModel, appMode, previewingVersion, autosaveEnabled, cancelAutoSaveTimer, saveAutoVersionNow]);

  // Safety fallback: prevent blank screen if the current active model is
  // archived or removed. Debounced: right after a page refresh, `activeModel`
  // can briefly read as null for a render or two while the store's project
  // data is still settling (it's re-derived from `projects`/`activeModelId`
  // on every render, so it can lag them by a tick), even though `appMode` was
  // correctly resumed as 'editor' from sessionStorage. Firing on that first
  // transient null used to kick a perfectly resumable editor session straight
  // back out to the shell — with nothing to ever switch it back to 'editor'
  // once the data actually arrived. Waiting briefly lets a same-tick/same-
  // frame resolution win; only a model that's STILL missing after that is
  // treated as genuinely archived/removed.
  React.useEffect(() => {
    const isUrlEditor = routeMode === 'editor';
    if (appMode === 'shell' || activeModel || isUrlEditor) return;
    const timer = setTimeout(() => {
      setAppMode('shell');
    }, 800);
    return () => clearTimeout(timer);
  }, [appMode, activeModel, activeModelId, searchParams]);

  // Synchronous Project Flush & Save Engine (guarantees persistence when browser tab closes or navigating away)
  const saveCurrentProjectSync = React.useCallback(() => {
    if (!activeModelId || !activeModel || !activeProject) return;
    // An archived model is kept in the archive (its edits update it there via
    // updateModel); writing it into the project list would un-archive it.
    if ((archived || []).some((m) => m.id === activeModelId)) return;

    let finalCfg = activeConfig;
    const mv: any = document.querySelector('model-viewer#mv');
    if (mv) {
      try {
        const o = restingCameraOrbit(mv);
        const t = restingCameraTarget(mv);
        const fov = typeof mv.getFieldOfView === 'function' ? mv.getFieldOfView() : undefined;
        if (o) {
          const orbitStr = liveOrbitString(mv, o);
          const targetStr = t && Number.isFinite(t.y) && t.y !== 0 ? `${t.x}m ${t.y}m ${t.z}m` : undefined;
          finalCfg = {
            ...finalCfg,
            camera: {
              orbit: orbitStr,
              target: targetStr,
              fov: fov ? Math.round(fov) : finalCfg.camera?.fov || 29,
            },
          };
        }
      } catch { }
    }

    const now = new Date().toISOString();
    const updatedModel: ModelItem = {
      ...activeModel,
      updated: now,
      cfg: finalCfg,
    };

    const targetProjId = activeProject.id;
    const targetProjName = activeProject.name || activeModel.name || 'Untitled Project';

    const userKey = currentUser?.id || currentUser?.email || 'guest_user';
    const prefix = `supermajor_${userKey}_`;

    const rawDeleted = localStorage.getItem(prefix + 'deleted_projects');
    const deletedIds = new Set<string>(rawDeleted ? JSON.parse(rawDeleted) : []);
    if (deletedIds.has(targetProjId)) {
      return;
    }
    // A model moved to the Recycle bin must not be saved back into its project.
    try {
      const binned: string[] = JSON.parse(localStorage.getItem(prefix + 'binned_model_ids') || '[]');
      if (binned.includes(updatedModel.id)) return;
    } catch { }

    // The full list in memory (localStorage only has a slim quick-start copy,
    // which must never be saved back over the full list in IndexedDB).
    let projectList: ProjectItem[] = [...(projects || [])];

    if (deletedIds.size > 0) {
      projectList = projectList.filter((p) => !deletedIds.has(p.id));
    }

    const existingIdx = projectList.findIndex((p) => p.id === targetProjId);
    let updatedProj: ProjectItem;

    if (existingIdx >= 0) {
      const existing = projectList[existingIdx];
      const modelList = existing.models || [];
      const mIdx = modelList.findIndex((m) => m.id === updatedModel.id);
      const newModels = mIdx >= 0
        ? modelList.map((m) => (m.id === updatedModel.id ? updatedModel : m))
        : [updatedModel, ...modelList];

      updatedProj = {
        ...existing,
        name: existing.name || targetProjName,
        updatedAt: now,
        models: newModels,
      };
      projectList[existingIdx] = updatedProj;
    } else {
      updatedProj = {
        ...activeProject,
        name: targetProjName,
        updatedAt: now,
        models: [updatedModel],
      };
      projectList.push(updatedProj);
    }

    // Full list to IndexedDB, slim copy to localStorage; other tabs are told
    // once the full list is saved.
    void writeProjectList(prefix, projectList);
    try {
      localStorage.setItem(`sm_project_${targetProjId}`, JSON.stringify(slimProjectList([updatedProj])[0]));
    } catch { }

    try {
      window.dispatchEvent(new CustomEvent('sm_projects_updated', { detail: { projectId: targetProjId } }));
    } catch { }
  }, [activeModelId, activeModel, activeProject, activeConfig, currentUser, projects, archived]);

  // Leaving the editor: save, then go Home. With Autosave on there is nothing to
  // confirm, so it happens straight away; otherwise the visitor is asked first.
  // Set when the app itself is leaving (Back to Workspace): the work is already
  // saved, so the browser's "Leave site?" question is skipped. Closing the tab
  // or reloading it yourself still asks.
  const leavingOnPurposeRef = useRef(false);
  const saveAndExit = () => {
    saveCurrentProjectSync();
    refreshProjects();
    showToast('Project saved successfully');
    if (window.opener && window.history.length <= 1) {
      leavingOnPurposeRef.current = true;
      try {
        window.close();
      } catch { }
      // If the browser refused to close the tab, it stays and asks again later.
      window.setTimeout(() => {
        leavingOnPurposeRef.current = false;
      }, 1000);
    }
    handleNavigate('home', null);
  };
  const requestExit = () => {
    const pendingId = pendingUploadModelRef.current;
    pendingUploadModelRef.current = null;
    if (pendingId && activeModel?.id === pendingId && !activeModel.src) {
      deleteModelPermanently(pendingId, { silent: true });
      handleNavigate('project', activeProject?.id ?? null);
      return;
    }
    if (autosaveEnabled) saveAndExit();
    else setIsExitConfirmOpen(true);
  };

  // Tab Close Confirmation & Auto-Save Listener
  React.useEffect(() => {
    if (appMode !== 'editor' || !activeModelId) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Synchronously flush changes to ensure data is saved if user confirms exit
      saveCurrentProjectSync();

      // Back to Workspace already saved everything: no question.
      if (leavingOnPurposeRef.current) return;

      // Modern standard way to trigger browser leave confirmation modal
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    const handlePageHide = () => {
      saveCurrentProjectSync();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [appMode, activeModelId, saveCurrentProjectSync]);

  // When the last undo step was recorded (see handleUpdateActiveConfig).
  const undoGroupRef = useRef<{ variantId: string; at: number }>({ variantId: '', at: 0 });
  const lastEditNotifyRef = useRef<number>(0);

  const handleUpdateActiveConfig = (updater: (prev: SceneConfig) => SceneConfig) => {
    if (!activeModelId || !activeModel) return;
    const nowMs = Date.now();
    if (nowMs - lastEditNotifyRef.current > 15000) {
      lastEditNotifyRef.current = nowMs;
      const actorEmail = (currentUser?.email || '').toLowerCase().trim();
      const actorName =
        [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(' ').trim() ||
        currentUser?.username ||
        currentUser?.email ||
        'A collaborator';
      const recipients = new Set<string>();
      (teamMembers || []).forEach((m) => {
        if (m.status !== 'Invited' && m.email) recipients.add(m.email.toLowerCase().trim());
      });
      db.getInvitations()
        .filter((inv) => inv.status === 'ACCEPTED' && inv.inviterEmail)
        .forEach((inv) => recipients.add(inv.inviterEmail.toLowerCase().trim()));
      recipients.delete(actorEmail);
      if (recipients.size > 0) {
        db.notifyUsers(Array.from(recipients), {
          title: `${actorName} updated ${activeModel.name}`,
          message: `Made changes in the editor for ${activeProject?.name || 'workspace'}.`,
          type: 'EDITOR_CHANGE',
          actorName,
          actorEmail,
          projectId: activeProject?.id,
          modelId: activeModel.id,
        });
      }
    }
    const currentCfg = activeModel.cfg ? ensureVariantSettings(activeModel.cfg) : getDefaultSceneConfig();
    const currentActiveVarId = currentCfg.activeVariant || currentCfg.variants?.[0]?.id || 'c1';

    // Current camera snapshot from live <model-viewer> if available
    let liveCamera: VariantCameraState | undefined = undefined;
    const mv: any = document.querySelector('model-viewer#mv');
    if (mv) {
      try {
        const o = restingCameraOrbit(mv);
        const t = restingCameraTarget(mv);
        const fov = typeof mv.getFieldOfView === 'function' ? mv.getFieldOfView() : undefined;
        if (o) {
          liveCamera = {
            orbit: liveOrbitString(mv, o),
            target: t && Number.isFinite(t.y) && t.y !== 0 ? `${t.x}m ${t.y}m ${t.z}m` : undefined,
            fov: fov ? Math.round(fov) : undefined,
          };
        }
      } catch { }
    }

    const updatedRaw = updater(currentCfg);

    let finalConfig: SceneConfig;
    if (updatedRaw.activeVariant && updatedRaw.activeVariant !== currentActiveVarId) {
      // Variant switch flow:
      // Persist outgoing variant state -> switch activeVariantId -> load incoming variant's settings
      const baseWithNewVariants = {
        ...currentCfg,
        variants: updatedRaw.variants || currentCfg.variants,
      };
      finalConfig = switchActiveVariantInConfig(baseWithNewVariants, updatedRaw.activeVariant, liveCamera);
    } else {
      // Setting update flow:
      // Record undo step against the active variant. Updates that follow each
      // other within a moment (a slider drag, typing) share one step, so one
      // Undo takes back the whole drag.
      const nowMs = Date.now();
      const groupWithPrevious =
        undoGroupRef.current.variantId === currentActiveVarId && nowMs - undoGroupRef.current.at < 600;
      undoGroupRef.current = { variantId: currentActiveVarId, at: nowMs };
      if (!groupWithPrevious) {
        setUndoStacksByVariant((prev) => ({
          ...prev,
          [currentActiveVarId]: [...(prev[currentActiveVarId] || []).slice(-30), currentCfg],
        }));
      }
      setRedoStacksByVariant((prev) => ({
        ...prev,
        [currentActiveVarId]: [],
      }));

      // Update ONLY the active variant within variants array
      finalConfig = syncActiveVariantToConfig(linkViewModes(currentCfg, updatedRaw), liveCamera);
    }

    updateModel(activeModelId, (prev) => ({
      ...prev,
      cfg: finalConfig,
      status: prev.status === 'published' ? 'draft' : prev.status,
    }));
  };

  // Bumped to remount the 3D stage, so a restored version is fully re-applied
  // (materials, camera, hotspots), not only the settings the stage watches.
  const [stageReloadKey, setStageReloadKey] = useState(0);

  // The file's part names say what the product is when its name doesn't
  // ("model_01.glb" with a "Fridge_Door" in it), so AR knows where it goes.
  const handleMaterialGroups = (groups: MaterialGroup[]) => {
    setMaterialGroups(groups);
    if (!groups.length || !activeModel?.cfg?.ar || activeModel.cfg.ar.partsType) return;
    if (productTypeOf(activeModel.cfg, activeModel.name)) return;
    const partsType = detectProductTypeFromParts(groups.flatMap((g) => [g.name, ...g.materials]))?.id;
    if (partsType) handleUpdateActiveConfig((c) => ({ ...c, ar: { ...c.ar, partsType } }));
  };

  /**
   * Puts a saved version back on stage. The current scene is kept first as a
   * "Backup before restoring" entry, so the restore can itself be undone.
   * Applied directly (not through handleUpdateActiveConfig), which would
   * otherwise drop the restore when the version had another active variant and
   * replace the version's camera with the live one.
   */
  const restoreVersion = (snapshot: VersionSnapshot) => {
    if (!activeModelId || !activeModel) return;
    const currentCfg = activeModel.cfg ? ensureVariantSettings(activeModel.cfg) : getDefaultSceneConfig();
    const name = versionDisplayName(snapshot);

    if (sceneKey(snapshot.cfg) === sceneKey(currentCfg)) {
      setPreviewingVersion(null);
      showToast('Already the current version');
      return;
    }

    const userName = currentUser
      ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Admin User'
      : 'Author';
    const backup: VersionSnapshot = {
      id: 'ver_backup_' + Date.now(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
      createdAt: Date.now(),
      user: userName,
      name: `Backup before restoring "${name}"`,
      note: `Backup before restoring "${name}"`,
      description: 'Scene as it was before a restore',
      type: 'restore',
      changeSummary: ['Scene before restore'],
      cfg: snapshotCfg(currentCfg),
    };

    const restored = ensureVariantSettings({
      ...snapshotCfg(snapshot.cfg),
      versions: [backup, ...(currentCfg.versions || [])].slice(0, MAX_VERSIONS + 1),
    });

    // One Undo step takes the restore back.
    undoGroupRef.current = { variantId: '', at: 0 };
    setUndoStacksByVariant((prev) => ({
      ...prev,
      [activeVarKey]: [...(prev[activeVarKey] || []).slice(-30), currentCfg],
    }));
    setRedoStacksByVariant((prev) => ({ ...prev, [activeVarKey]: [] }));

    // The restored scene is already in the history; don't auto-save it again.
    cancelAutoSaveTimer();
    lastAutoSavedConfigRef.current = configFingerprint(restored);

    updateModel(activeModelId, (prev) => ({
      ...prev,
      cfg: restored,
      status: prev.status === 'published' ? 'draft' : prev.status,
    }));
    setPreviewingVersion(null);
    setCompareVersion(null);
    setStageReloadKey((k) => k + 1);
    showToast('Version restored');
  };

  const handleUndo = () => {
    if (currentUndoStack.length === 0 || !activeModelId || !activeModel) return;
    undoGroupRef.current = { variantId: '', at: 0 }; // the next edit starts a new step
    const previousConfig = currentUndoStack[currentUndoStack.length - 1];
    const newUndoStack = currentUndoStack.slice(0, -1);
    const currentCfg = activeModel.cfg ? ensureVariantSettings(activeModel.cfg) : getDefaultSceneConfig();

    setRedoStacksByVariant((prev) => ({
      ...prev,
      [activeVarKey]: [currentCfg, ...(prev[activeVarKey] || []).slice(0, 30)],
    }));
    setUndoStacksByVariant((prev) => ({
      ...prev,
      [activeVarKey]: newUndoStack,
    }));

    updateModel(activeModelId, (prev) => ({
      ...prev,
      cfg: previousConfig,
    }));
    showToast('Undo');
  };

  const handleRedo = () => {
    if (currentRedoStack.length === 0 || !activeModelId || !activeModel) return;
    undoGroupRef.current = { variantId: '', at: 0 };
    const nextConfig = currentRedoStack[0];
    const newRedoStack = currentRedoStack.slice(1);
    const currentCfg = activeModel.cfg ? ensureVariantSettings(activeModel.cfg) : getDefaultSceneConfig();

    setUndoStacksByVariant((prev) => ({
      ...prev,
      [activeVarKey]: [...(prev[activeVarKey] || []).slice(-30), currentCfg],
    }));
    setRedoStacksByVariant((prev) => ({
      ...prev,
      [activeVarKey]: newRedoStack,
    }));

    updateModel(activeModelId, (prev) => ({
      ...prev,
      cfg: nextConfig,
    }));
    showToast('Redo');
  };

  // Keyboard shortcut listener for Undo (Ctrl+Z) and Redo (Ctrl+Y / Ctrl+Shift+Z)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (appMode !== 'editor') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [appMode, currentUndoStack, currentRedoStack, activeModelId, activeVarKey]);

  const cat = activeProject?.cat || 'Eyewear';
  const budget = budgets[cat] || 60000;
  const tris = editorStats.tris;
  const mb = editorStats.mb;
  const valErrs = (tris > budget * 2 ? 1 : 0) + (mb > 20 ? 1 : 0);
  const valWarns = (tris > budget && tris <= budget * 2 ? 1 : 0) + (mb > 8 && mb <= 20 ? 1 : 0);

  const getDashboardPath = () => {
    if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
    if (role === 'ADMIN') return '/admin/dashboard';
    return '/projects';
  };

  const renderRightInspector = () => {
    if (!activeModel || !activeProject) return null;

    if (isPreviewMode) {
      return (
        <PreviewInspector
          model={activeModel}
          config={activeConfig}
          onUpdateConfig={handleUpdateActiveConfig}
          stats={editorStats}
          detailedStats={sceneDetailedStats}
          onExitPreview={() => setIsPreviewMode(false)}
        />
      );
    }

    switch (editorTarget.t) {
      case 'scene':
        return <SceneInspector config={activeConfig} onUpdateConfig={handleUpdateActiveConfig} onTurnModel={activeModel?.src ? handleTurnModel : undefined} />;
      case 'light':
        return (
          <LightInspector
            lightId={editorTarget.id}
            config={activeConfig}
            onUpdateConfig={handleUpdateActiveConfig}
            onDeleteLight={(lid) => {
              const light = activeConfig.lights.find((l) => l.id === lid);
              askToConfirm(
                'Remove light?',
                `"${light?.name || 'This light'}" will be removed from the scene. You can undo this with Ctrl+Z.`,
                'Remove light',
                () => {
                  handleUpdateActiveConfig((c) => ({
                    ...c,
                    lights: c.lights.filter((l) => l.id !== lid),
                  }));
                  setEditorTarget({ t: 'light', id: activeConfig.lights[0]?.id || 'l1' });
                  showToast('Light removed');
                }
              );
            }}
          />
        );
      case 'view':
        return (
          <ViewInspector
            viewId={editorTarget.id}
            config={activeConfig}
            onUpdateConfig={handleUpdateActiveConfig}
            onDeleteView={(vid) => {
              if (DEFAULT_SAVED_VIEWS.some((dv) => dv.id === vid)) {
                showToast('Fixed views cannot be deleted');
                return;
              }
              handleUpdateActiveConfig((c) => ({
                ...c,
                views: c.views.filter((v) => v.id !== vid),
              }));
              setEditorTarget({ t: 'scene' });
              showToast('View deleted');
            }}
          />
        );
      case 'variant':
        return (
          <VariantInspector
            variantId={editorTarget.id}
            modelId={activeModelId || ''}
            config={activeConfig}
            onUpdateConfig={handleUpdateActiveConfig}
            onDeleteMainModel={() =>
              askToConfirm(
                'Delete model?',
                'The 3D model file will be removed from this project.',
                'Delete model',
                handleDeleteCurrentModel
              )
            }
            onDeleteVariant={confirmDeleteVariant}
          />
        );
      case 'hotspot':
        return (
          <HotspotInspector
            key={editorTarget.id}
            hotspotId={editorTarget.id}
            config={activeConfig}
            onUpdateConfig={handleUpdateActiveConfig}
            onStartPlaceHotspot={() => {
              setIsPlacingHotspot(true);
              showToast('Click anywhere on the 3D model to place a hotspot');
            }}
            onDeleteHotspot={(hid) => {
              handleUpdateActiveConfig((c) => ({
                ...c,
                hotspots: c.hotspots.filter((h) => h.id !== hid),
              }));
              // Stay in hotspot settings: on the next hotspot, or the empty settings.
              const next = getScopedHotspots(activeConfig, activeModel.id).find((h) => h.id !== hid);
              setEditorTarget({ t: 'hotspot', id: next ? next.id : 'new' });
              showToast('Hotspot deleted');
            }}
          />
        );
      case 'anim':
        return (
          <AnimationInspector
            clipName={editorTarget.id || ''}
            config={activeConfig}
            availableAnimations={availableAnimations}
            onUpdateConfig={handleUpdateActiveConfig}
            selectedKeyframeInfo={selectedKeyframeInfo}
            onOpenExportVideo={() => setIsVideoExportModalOpen(true)}
            animEdit={animEdit}
            onChangeAnimEdit={setAnimEdit}
          />
        );
      case 'material':
      case 'part':
        return (
          <MaterialInspector
            materialId={editorTarget.id}
            config={activeConfig}
            availableMaterials={availableMaterials}
            onUpdateConfig={handleUpdateActiveConfig}
            onSelectMaterial={(matName) => {
              setEditorTarget({ t: 'material', id: matName, nonce: Date.now() });
              handleUpdateActiveConfig((c) => ({ ...c, activeMaterial: matName }));
            }}
          />
        );
      case 'version':
        return (
          <VersionHistoryInspector
            config={activeConfig}
            onUpdateConfig={handleUpdateActiveConfig}
            previewingVersion={previewingVersion}
            onTogglePreview={(ver) => setPreviewingVersion(ver)}
            onOpenCompare={(ver) => setCompareVersion(ver)}
            onRestore={restoreVersion}
          />
        );
      case 'screenshot':
        return (
          <ScreenshotInspector
            format={screenshotFormat}
            onFormatChange={setScreenshotFormat}
            transparent={transparentScreenshot}
            onTransparentChange={setTransparentScreenshot}
            isCapturing={isCapturingScreenshot}
            capturingPresetName={capturingPresetName}
            ratio={snapRatio}
            onRatioChange={setSnapRatio}
            onCapture={(presetKey, ratio) => setScreenshotRequest({ presetKey, ratio, nonce: Date.now() })}
          />
        );
      case 'video':
        return (
          <VideoExportInspector
            isRecording={isRecording}
            recordingLabel={recordingLabel}
            format={videoFormat}
            onFormatChange={setVideoFormat}
            duration={recordDuration}
            onDurationChange={setRecordDuration}
            countdownSeconds={countdownSeconds}
            ratio={videoRatio}
            onRatioChange={setVideoRatio}
            onStart={(presetKey, ratio) => setVideoRecordRequest({ action: 'start', presetKey, ratio, nonce: Date.now() })}
            onStop={() => setVideoRecordRequest({ action: 'stop', nonce: Date.now() })}
          />
        );
      case 'ar':
        return <ArInspector config={activeConfig} onUpdateConfig={handleUpdateActiveConfig} model={activeModel} project={activeProject} />;
      case 'share':
        return <ShareInspector model={activeModel} config={activeConfig} onUpdateConfig={handleUpdateActiveConfig} />;
      case 'inspect':
        return <InspectInspector model={activeModel} project={activeProject} stats={editorStats} geometry={geometryStats} />;
      default:
        return <SceneInspector config={activeConfig} onUpdateConfig={handleUpdateActiveConfig} onTurnModel={activeModel?.src ? handleTurnModel : undefined} />;
    }
  };

  return (
    <>
      <RotateNotice />

      <div className="app">
        {/* Workspaces Shell */}
        {appMode === 'shell' && (
          <div className="shell">
            {role === 'ADMIN' || role === 'SUPER_ADMIN' ? (
              <AppSidebar collapsed={!shellSidebarOpen} onToggle={toggleSidebar} />
            ) : (
              <>
                <Rail
                  currentOrg={org.name}
                  onSelectOrg={(name) => setOrg((prev) => ({ ...prev, name }))}
                  onOpenProfile={() => handleNavigate('profile', null)}
                  collapsed={!shellSidebarOpen}
                />

                <Sidebar
                  currentView={currentView}
                  selectedProjectId={selectedProjectId}
                  onNavigate={handleNavigate}
                  onOpenNewProject={handleCreateNewProject}
                  collapsed={!shellSidebarOpen}
                  onToggle={toggleSidebar}
                />
              </>
            )}

            <main className="content">
              <Header
                currentView={currentView}
                selectedProjectId={selectedProjectId}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onNavigate={handleNavigate}
                onOpenUpload={() => {
                  setCurrentView('upload');
                  if (!selectedProjectId && projects.length > 0) {
                    setSelectedProjectId(projects[0].id);
                  }
                }}
                onOpenNewProject={handleCreateNewProject}
                sidebarOpen={shellSidebarOpen}
                onToggleSidebar={toggleSidebar}
              />

              <div className="cbody">
                {currentView === 'home' && !selectedProjectId && (
                  <HomeView
                    searchQuery={searchQuery}
                    onOpenProject={(pid) => handleNavigate('project', pid)}
                    onOpenNewProject={handleCreateNewProject}
                    onOpenUpload={(pid) => {
                      const target = pid || projects[0]?.id;
                      if (target) {
                        handleUploadIntoEditor(target);
                      } else {
                        setCurrentView('upload');
                      }
                    }}
                    onOpenAllModels={() => handleNavigate('all', null)}
                    onOpenRenameProject={(proj) => {
                      if (isProjectLive(proj)) {
                        showToast('This project is live, so its name can no longer be changed');
                        return;
                      }
                      setRenameModalConfig({
                        isOpen: true,
                        title: 'Rename project',
                        label: 'Project name',
                        initialValue: proj.name,
                        onSave: (newName) => {
                          renameProject(proj.id, newName);
                          showToast('Project renamed');
                        },
                      });
                    }}
                    onOpenRenameModel={(model) => {
                      if (isModelLive(model)) {
                        showToast('This model is live, so its name can no longer be changed');
                        return;
                      }
                      setRenameModalConfig({
                        isOpen: true,
                        title: 'Rename Model',
                        label: 'Model name',
                        initialValue: model.name,
                        onSave: (newName) => {
                          updateModel(model.id, (m) => ({
                            ...m,
                            name: newName,
                            cfg: syncDefaultVariantLabel(m.cfg, newName),
                          }));
                          showToast('Model Renamed');
                        },
                      });
                    }}
                  />
                )}

                {currentView === 'all' && !selectedProjectId && (
                  <AllModelsView
                    searchQuery={searchQuery}
                    onOpenModel={handleOpenEditor}
                    onPreviewModel={handlePreview}
                  />
                )}

                {currentView === 'project' && selectedProjectId && (
                  <ProjectDetailView
                    projectId={selectedProjectId}
                    searchQuery={searchQuery}
                    onOpenModel={handleOpenEditor}
                    onPreviewModel={handlePreview}
                    onOpenUpload={handleUploadIntoEditor}
                    onOpenRenameProject={(p) => {
                      if (isProjectLive(p)) {
                        showToast('This project is live, so its name can no longer be changed');
                        return;
                      }
                      setRenameModalConfig({
                        isOpen: true,
                        title: 'Rename project',
                        initialValue: p.name,
                        onSave: (newName) => {
                          renameProject(p.id, newName);
                          showToast('Project renamed');
                        },
                      });
                    }}
                    onNavigateHome={() => handleNavigate('home', null)}
                  />
                )}

                {currentView === 'archived' && (
                  <ArchivedView onOpenModel={handleOpenEditor} onPreviewModel={handlePreview} />
                )}

                {currentView === 'bin' && <RecycleBinView />}

                {currentView === 'team' && <TeamView />}

                {currentView === 'settings' && <SettingsPage embedded />}

                {currentView === 'profile' && <ProfilePage embedded />}

                {currentView === 'upload' && (
                  <UploadView
                    targetProjectId={selectedProjectId}
                    onSavedDraft={() => handleNavigate('home', null)}
                    onOpenEditor={(mid) => handleOpenEditor(mid)}
                  />
                )}
              </div>
            </main>
          </div>
        )}

        {/* 3D Editor Studio */}
        {appMode === 'editor' && activeModel && activeProject && (
          <div className="ed">
            <EditorHeader
              model={activeModel}
              project={activeProject}
              config={activeConfig}
              validationStatus={{ errs: valErrs, warns: valWarns }}
              canUndo={currentUndoStack.length > 0}
              canRedo={currentRedoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onBack={requestExit}
              onOpenRename={() => {
                // Only the model is renamed here; projects are renamed on the Home page.
                const modelId = activeModel.id;
                if (isModelLive(activeModel)) {
                  showToast('This model is live, so its name can no longer be changed');
                  return;
                }
                setRenameModalConfig({
                  isOpen: true,
                  title: 'Rename model',
                  label: 'Model name',
                  submitLabel: 'Save',
                  initialValue: activeModel.name,
                  onSave: (newName) => {
                    updateModel(modelId, (m) => ({
                      ...m,
                      name: newName,
                      cfg: syncDefaultVariantLabel(m.cfg, newName),
                    }));
                    showToast('Model Renamed');
                  },
                });
              }}
              onOpenCategory={() => setIsCategoryModalOpen(true)}
              onImportFile={handleImportFile}
              onPreview={() => setIsPreviewMode((prev) => !prev)}
              isPreviewMode={isPreviewMode}
              onExitPreview={() => setIsPreviewMode(false)}
              selectedTarget={editorTarget}
              onSelectTarget={setEditorTarget}
              onUpdateConfig={handleUpdateActiveConfig}
            />

            <div className={`edmain${isTabletLayout ? ' edmain--tablet' : ''}`}>
              {isTabletLayout && (
                <>
                  <button
                    type="button"
                    className={`ed-drawer-toggle${leftDrawerOpen ? ' is-open' : ''}`}
                    aria-label={leftDrawerOpen ? 'Hide scene layers' : 'Show scene layers'}
                    aria-expanded={leftDrawerOpen}
                    title={leftDrawerOpen ? 'Hide layers' : 'Layers'}
                    onClick={() => setLeftDrawerOpen((v) => !v)}
                  >
                    <Layers size={16} />
                  </button>
                  {leftDrawerOpen && (
                    <div className="ed-drawer-backdrop" aria-hidden="true" onClick={() => setLeftDrawerOpen(false)} />
                  )}
                </>
              )}
              <div
                ref={leftPanelWrapRef}
                className={`ed-panel-wrap${resizingSide === 'left' ? ' is-resizing' : ''}${isTabletLayout ? ` ed-panel-wrap--drawer${leftDrawerOpen ? ' is-open' : ''}` : ''}`}
                aria-hidden={isTabletLayout && !leftDrawerOpen ? true : undefined}
                style={{
                  ...(isTabletLayout
                    ? {}
                    : {
                        width: `clamp(${MIN_LEFT_WIDTH}px, ${leftPanelWidth}px, ${LEFT_MAX_VW}vw)`,
                        flexBasis: `clamp(${MIN_LEFT_WIDTH}px, ${leftPanelWidth}px, ${LEFT_MAX_VW}vw)`,
                      }),
                  ...(isPreviewMode ? { opacity: 0.65, userSelect: 'none' } : {}),
                }}
              >
                <LeftPanel
                  config={activeConfig}
                  modelId={activeModel.id}
                  projectName={activeProject?.name}
                  activeTab={leftPanelTab}
                  onTabChange={setLeftPanelTab}
                  onNavigateToWorkspaces={requestExit}
                  onOpenModel={handleOpenEditor}
                  selectedTarget={editorTarget}
                  availableAnimations={availableAnimations}
                  availableMaterials={availableMaterials}
                  materialGroups={materialGroups}
                  disabled={isPreviewMode}
                  onSelectTarget={(t) => {
                    if (isPreviewMode) return;
                    setEditorTarget(t);
                    setIsPlacingHotspot(false);
                  }}
                  onUpdateConfig={handleUpdateActiveConfig}
                  onToggleLight={(lid) => {
                    if (isPreviewMode) return;
                    handleUpdateActiveConfig((c) => ({
                      ...c,
                      lights: c.lights.map((l) => (l.id === lid ? { ...l, on: !l.on } : l)),
                    }));
                  }}
                  onAddView={() => {
                    if (isPreviewMode) return;
                    const mv: any = document.querySelector('model-viewer#mv');
                    if (mv) {
                      const o = mv.getCameraOrbit();
                      const orbitStr = `${((o.theta * 180) / Math.PI).toFixed(0)}deg ${((o.phi * 180) / Math.PI).toFixed(0)}deg 105%`;
                      const newView = {
                        id: 'v' + Date.now(),
                        name: 'View ' + (activeConfig.views.length + 1),
                        orbit: orbitStr,
                      };
                      handleUpdateActiveConfig((c) => ({
                        ...c,
                        views: [...c.views, newView],
                      }));
                      showToast('View saved from current camera');
                    }
                  }}
                  onAddVariant={() => {
                    if (isPreviewMode) return;
                    const palette = ['#2C55E8', '#D2622F', '#3E8B45', '#C99A18', '#7A4DD6', '#E74C3C', '#34495E'];
                    const newId = 'c' + Date.now();
                    const defaultSettings = cloneDefaultVariantSettings();
                    const newVar: VariantItem = {
                      id: newId,
                      label: `Variant ${activeConfig.variants.length + 1}`,
                      hex: palette[activeConfig.variants.length % palette.length],
                      ...defaultSettings,
                    };
                    handleUpdateActiveConfig((c) => ({
                      ...c,
                      variants: [...c.variants, newVar],
                      activeVariant: newId,
                      activeViewId: undefined,
                    }));
                    setEditorTarget({ t: 'variant', id: newId });
                    showToast('New variant added');
                    // Open the system file picker now, while the click still
                    // counts as a user action (browsers block it later).
                    newVariantIdRef.current = newId;
                    newVariantFileInputRef.current?.click();
                  }}
                  onDeleteVariant={(varId) => {
                    if (isPreviewMode) return;
                    confirmDeleteVariant(varId);
                  }}
                  onStartPlaceHotspot={() => {
                    if (isPreviewMode) return;
                    setIsPlacingHotspot(true);
                    showToast('Click anywhere on the model to place a hotspot');
                  }}
                />
                {isPreviewMode && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      zIndex: 100,
                      cursor: 'not-allowed',
                      background: 'rgba(255, 255, 255, 0.1)',
                    }}
                    title="Left panel is disabled during Preview mode"
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                    }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                    }}
                  />
                )}
              </div>

              {!isTabletLayout && (
                <div
                  className={`ed-resizer ${resizingSide === 'left' ? 'is-active' : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize left sidebar"
                  title="Drag to resize left sidebar"
                  onPointerDown={(e) => startPanelResize('left', e)}
                />
              )}

              <div style={{ flex: 1, minWidth: 0, position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {/* Version preview bar: what is being previewed, how it differs, and Restore */}
                {previewingVersion && (() => {
                  const pvDiffs = listVersionDifferences(previewingVersion.cfg, activeConfig);
                  const pvSame = sceneKey(previewingVersion.cfg) === sceneKey(activeConfig);
                  return (
                    <div className="vprev" role="status">
                      <div className="vprev-top">
                        <EyeIcon size={14} />
                        <div className="vprev-text">
                          <div className="vprev-name">
                            Previewing <strong>{versionDisplayName(previewingVersion)}</strong>
                          </div>
                          <div className="vprev-meta">
                            {previewingVersion.timestamp}
                            {' · '}
                            {pvSame
                              ? 'No changes'
                              : pvDiffs.length
                              ? `${pvDiffs.length} change${pvDiffs.length === 1 ? '' : 's'}`
                              : 'Small changes'}
                          </div>
                        </div>
                        <div className="vprev-btns">
                          <button type="button" className="vprev-exit" onClick={() => setPreviewingVersion(null)}>
                            Exit
                          </button>
                          <button
                            type="button"
                            className="vprev-restore"
                            disabled={pvSame}
                            onClick={() => restoreVersion(previewingVersion)}
                          >
                            Restore
                          </button>
                        </div>
                      </div>
                      {pvDiffs.length > 0 && (
                        <ul className="vprev-list">
                          {pvDiffs.slice(0, 4).map((d, i) => (
                            <li key={i}>
                              <span className="k">{d.label}</span>
                              <span className="v">{d.before}</span>
                              <span className="was">(now {d.after})</span>
                            </li>
                          ))}
                          {pvDiffs.length > 4 && <li className="more">+{pvDiffs.length - 4} more</li>}
                        </ul>
                      )}
                    </div>
                  );
                })()}

                {/* 3D Stage Canvas Viewport */}
                <div style={{ flex: 1, position: 'relative', width: '100%', minHeight: 0, overflow: 'hidden', display: 'flex' }}>
                  <Stage
                    key={`stage-${stageReloadKey}-${previewingVersion?.id ?? 'live'}`}
                    model={activeModel}
                    projectName={activeProject?.name}
                    config={previewingVersion ? previewingVersion.cfg : activeConfig}
                    selectedTarget={editorTarget}
                    isPlacingHotspot={isPlacingHotspot}
                    animEdit={animEdit}
                    isPreviewMode={isPreviewMode}
                    onSelectTarget={(t) => {
                      setEditorTarget(t);
                      setIsPlacingHotspot(false);
                    }}
                    onUpdateConfig={handleUpdateActiveConfig}
                    onHotspotCreated={(newHs: HotspotItem) => {
                      const scopedHs: HotspotItem = {
                        ...newHs,
                        variantId: activeConfig.activeVariant,
                        modelId: activeModel?.id,
                      };
                      handleUpdateActiveConfig((c) => ({
                        ...c,
                        hotspots: [...c.hotspots, scopedHs],
                      }));
                      setIsPlacingHotspot(false);
                      setEditorTarget({ t: 'hotspot', id: newHs.id });
                    }}
                    onCancelPlacingHotspot={() => setIsPlacingHotspot(false)}
                    onModelLoaded={(loadedStats) => {
                      setEditorStats({
                        mb: loadedStats.mb,
                        tris: loadedStats.tris,
                        materials: loadedStats.materials,
                        drawCalls: loadedStats.drawCalls,
                      });
                      if (loadedStats.detailedStats) {
                        setSceneDetailedStats(loadedStats.detailedStats);
                      }
                    }}
                    onGeometryStats={setGeometryStats}
                    onAvailableAnimationsChange={setAvailableAnimations}
                    onAvailableMaterialsChange={setAvailableMaterials}
                    onMaterialGroupsChange={handleMaterialGroups}
                    onImportFile={handleImportFile}
                    onDeleteModel={() => {
                      const rows = activeConfig?.variants || [];
                      // The variant picked in the left panel wins over the viewer's
                      // active one, so only that variant is deleted.
                      const pickedId = editorTarget?.t === 'variant' ? editorTarget.id : undefined;
                      const active =
                        rows.find((v) => v.id === pickedId && v.id !== rows[0]?.id) ||
                        rows.find((v) => v.id === activeConfig?.activeVariant);
                      if (active && rows.length > 1 && active.id !== rows[0]?.id) {
                        // A variant other than the first is showing: delete that variant.
                        confirmDeleteVariant(active.id);
                        return;
                      }
                      askToConfirm(
                        'Delete model?',
                        'The 3D model file will be removed from this project. Variants, hotspots and settings stay.',
                        'Delete model',
                        handleDeleteCurrentModel
                      );
                    }}
                    screenshotFormat={screenshotFormat}
                    exportFrameAspect={
                      editorTarget.t === 'screenshot'
                        ? snapAspect(snapRatio)
                        : editorTarget.t === 'video'
                          ? videoAspect(videoRatio)
                          : null
                    }
                    transparentScreenshot={transparentScreenshot}
                    isCapturingScreenshot={isCapturingScreenshot}
                    onScreenshotCaptureStart={(presetName) => {
                      setIsCapturingScreenshot(true);
                      setCapturingPresetName(presetName);
                    }}
                    onScreenshotCaptureEnd={() => {
                      setIsCapturingScreenshot(false);
                      setCapturingPresetName(null);
                    }}
                    screenshotRequest={screenshotRequest}
                    onScreenshotRequestHandled={() => setScreenshotRequest(null)}
                    isRecording={isRecording}
                    recordingLabel={recordingLabel}
                    onRecordingStart={(label) => {
                      setIsRecording(true);
                      setRecordingLabel(label);
                    }}
                    onRecordingEnd={() => {
                      setIsRecording(false);
                      setRecordingLabel(null);
                    }}
                    videoRecordRequest={videoRecordRequest}
                    onVideoRecordRequestHandled={() => setVideoRecordRequest(null)}
                    videoFormat={videoFormat}
                    recordDuration={recordDuration}
                    countdownSeconds={countdownSeconds}
                    onCountdownTick={setCountdownSeconds}
                  />
                </div>

                {/* Bottom Animation Timeline Dock */}
                {editorTarget.t === 'anim' && (
                  <BottomTimeline
                    config={activeConfig}
                    availableAnimations={availableAnimations}
                    onUpdateConfig={handleUpdateActiveConfig}
                    selectedTarget={editorTarget}
                    onSelectTarget={setEditorTarget}
                    onClose={() => setEditorTarget({ t: 'scene' })}
                    onSelectKeyframe={(kf) => setSelectedKeyframeInfo(kf)}
                    onOpenExportVideo={() => setIsVideoExportModalOpen(true)}
                  />
                )}
              </div>

              {!rightPanelCollapsed && !isTabletLayout && (
                <div
                  className={`ed-resizer ${resizingSide === 'right' ? 'is-active' : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize right sidebar"
                  title="Drag to resize right sidebar"
                  onPointerDown={(e) => startPanelResize('right', e)}
                />
              )}

              <div
                ref={rightPanelWrapRef}
                className={`ed-panel-wrap ${rightPanelCollapsed ? 'is-collapsed' : ''} ${resizingSide === 'right' ? 'is-resizing' : ''}`}
                style={{
                  width: rightPanelCollapsed ? 44 : `clamp(${MIN_RIGHT_WIDTH}px, ${rightPanelWidth}px, ${RIGHT_MAX_VW}vw)`,
                  flexBasis: rightPanelCollapsed ? 44 : `clamp(${MIN_RIGHT_WIDTH}px, ${rightPanelWidth}px, ${RIGHT_MAX_VW}vw)`,
                }}
              >
                {rightPanelCollapsed ? (
                  <div className="ed-collapsed-rail ed-collapsed-rail--right" aria-label="Collapsed right sidebar">
                    <button
                      type="button"
                      className="ed-collapsed-rail__btn"
                      title="Expand right sidebar"
                      aria-label="Expand right sidebar"
                      onClick={() => setRightPanelCollapsed(false)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <div className="ed-collapsed-rail__sep" />
                    <button
                      type="button"
                      className="ed-collapsed-rail__btn"
                      title="Environment"
                      aria-label="Environment"
                      onClick={() => {
                        setEditorTarget({ t: 'scene' });
                        setRightPanelCollapsed(false);
                      }}
                    >
                      <Sun size={15} />
                    </button>
                    <button
                      type="button"
                      className="ed-collapsed-rail__btn"
                      title="Background"
                      aria-label="Background"
                      onClick={() => {
                        setEditorTarget({ t: 'scene' });
                        setRightPanelCollapsed(false);
                      }}
                    >
                      <Palette size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${activeConfig.scene.ground ? 'on' : ''}`}
                      title="Ground plane"
                      aria-label="Ground plane"
                      onClick={() =>
                        handleUpdateActiveConfig((c) => ({
                          ...c,
                          scene: { ...c.scene, ground: !c.scene.ground },
                        }))
                      }
                    >
                      <Grid3x3 size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${activeConfig.scene.shadow !== false ? 'on' : ''}`}
                      title="Contact shadow"
                      aria-label="Contact shadow"
                      onClick={() =>
                        handleUpdateActiveConfig((c) => ({
                          ...c,
                          scene: { ...c.scene, shadow: c.scene.shadow === false },
                        }))
                      }
                    >
                      <CircleDot size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${activeConfig.scene.wireframe ? 'on' : ''}`}
                      title="Wireframe"
                      aria-label="Wireframe"
                      onClick={() =>
                        handleUpdateActiveConfig((c) => ({
                          ...c,
                          scene: { ...c.scene, wireframe: !c.scene.wireframe },
                        }))
                      }
                    >
                      <Waypoints size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${activeConfig.scene.xray ? 'on' : ''}`}
                      title="X-Ray"
                      aria-label="X-Ray"
                      onClick={() =>
                        handleUpdateActiveConfig((c) => ({
                          ...c,
                          scene: { ...c.scene, xray: !c.scene.xray },
                        }))
                      }
                    >
                      <Scan size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${(activeConfig.scene.saturation ?? 1) !== 1 ? 'on' : ''}`}
                      title="Saturation"
                      aria-label="Saturation"
                      onClick={() => {
                        setEditorTarget({ t: 'scene' });
                        setRightPanelCollapsed(false);
                      }}
                    >
                      <Droplet size={15} />
                    </button>
                    <button
                      type="button"
                      className={`ed-collapsed-rail__btn ${(activeConfig.scene.explode ?? 0) > 0 ? 'on' : ''}`}
                      title="Explode"
                      aria-label="Explode"
                      onClick={() => {
                        setEditorTarget({ t: 'scene' });
                        setRightPanelCollapsed(false);
                      }}
                    >
                      <Expand size={15} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="rpanel-collapse-btn"
                      aria-label="Collapse right sidebar"
                      title="Collapse right sidebar"
                      onClick={() => setRightPanelCollapsed(true)}
                    >
                      <ChevronRight size={14} />
                    </button>
                    <aside className="rpanel">{renderRightInspector()}</aside>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Modals & Overlays */}
        <NewProjectModal
          isOpen={newProjectOpen}
          onClose={() => setNewProjectOpen(false)}
          onCreated={(newPid, newModelId) => {
            setSelectedProjectId(newPid);
            if (newModelId) {
              handleOpenEditor(newModelId);
            } else {
              const p = projects.find((proj) => proj.id === newPid);
              if (p && p.models.length > 0) {
                handleOpenEditor(p.models[0].id);
              } else {
                handleNavigate('project', newPid);
              }
            }
          }}
        />

        <ConfirmationModal
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          isDanger
          onConfirm={confirmDialog.onConfirm}
          onClose={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
        />

        <RenameModal
          key={renameModalConfig.title}
          isOpen={renameModalConfig.isOpen}
          title={renameModalConfig.title}
          label={renameModalConfig.label}
          step={renameModalConfig.step}
          submitLabel={renameModalConfig.submitLabel}
          initialValue={renameModalConfig.initialValue}
          onClose={() => setRenameModalConfig((prev) => ({ ...prev, isOpen: false }))}
          onSave={renameModalConfig.onSave}
        />

        <CategoryModal
          isOpen={isCategoryModalOpen}
          currentCategory={activeProject?.cat || ''}
          categories={Object.keys(budgets)}
          onClose={() => setIsCategoryModalOpen(false)}
          onSave={(newCat) => {
            if (activeProject) {
              updateProjectCategory(activeProject.id, newCat);
            }
          }}
        />

        <input
          ref={newProjectFileInputRef}
          type="file"
          accept=".glb,.gltf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              handleImportFile(file);
            }
            e.target.value = '';
          }}
        />

        <input
          ref={newVariantFileInputRef}
          type="file"
          accept=".glb,.gltf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            const variantId = newVariantIdRef.current;
            e.target.value = '';
            newVariantIdRef.current = null;
            if (!file || !variantId) return;
            if (!/\.(glb|gltf)$/i.test(file.name)) {
              const projectColor = activeProject?.tint
                ? `var(--${activeProject.tint}, var(--accent, #C05621))`
                : 'var(--accent, #C05621)';
              showUnsupportedModal(file.name, projectColor);
              return;
            }
            const tooLarge = uploadTooLargeMessage(file, uploadLimitMb);
            if (tooLarge) {
              showToast(tooLarge);
              return;
            }
            importFileIntoVariant(variantId, file, file.name.replace(/\.[^/.]+$/, ''));
          }}
        />


        {tourStep === 'welcome' && (
          <WelcomeModal
            firstName={currentUser?.firstName}
            onStart={() => finishWelcome('tutorials')}
            onClose={() => finishWelcome(null)}
          />
        )}
        {tourStep === 'tutorials' && <TutorialsModal onClose={() => setTourStep(null)} />}

        <VersionCompareModal
          isOpen={!!compareVersion}
          onClose={() => setCompareVersion(null)}
          currentConfig={activeConfig}
          compareSnapshot={compareVersion}
          onRestore={restoreVersion}
        />

        {/* Video Export Modal */}
        {activeModel && (
          <VideoExportModal
            isOpen={isVideoExportModalOpen}
            onClose={() => setIsVideoExportModalOpen(false)}
            model={activeModel}
            config={activeConfig}
          />
        )}

        {/* Exit & Save Confirmation Modal (only when Autosave is off) */}
        <Modal isOpen={isExitConfirmOpen} onClose={() => setIsExitConfirmOpen(false)} maxWidth={400}>
          <div className="exit-dlg" role="alertdialog" aria-labelledby="exit-dlg-title" aria-describedby="exit-dlg-text">
            <span className="exit-dlg__icon" aria-hidden="true">
              <Save size={18} strokeWidth={1.75} />
            </span>
            <h3 id="exit-dlg-title" className="exit-dlg__title">Exit & Save Project?</h3>
            <p id="exit-dlg-text" className="exit-dlg__text">Your changes will be saved before you return to Home.</p>
            <p className="exit-dlg__hint">Turn on Autosave in Settings to skip this step.</p>
            <div className="exit-dlg__actions">
              <button type="button" className="exit-dlg__btn exit-dlg__btn--secondary" onClick={() => setIsExitConfirmOpen(false)}>
                No, Continue
              </button>
              <button
                type="button"
                className="exit-dlg__btn exit-dlg__btn--primary"
                onClick={() => {
                  setIsExitConfirmOpen(false);
                  saveAndExit();
                }}
              >
                Save & Exit
              </button>
            </div>
          </div>
        </Modal>
      </div>
    </>
  );
};
