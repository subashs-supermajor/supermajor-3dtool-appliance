import { hotspotLinkProps, safeLink } from '../../utils/safeLink';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { ModelItem, SceneConfig, SelectionTarget, HotspotItem, AnimEditState } from '../../types';
import { ENVS, useStore } from '../../state/store';
import {
  DimsToolIcon,
  AxisToolIcon,
  FullscreenIcon,
  HandIcon,
  VideoCameraIcon,
  ScreenshotIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeOffIcon,
  UploadIcon,
  BoxIcon,
} from '../icons';
import { RecentModels } from '../common/RecentModels';
import { applyModelExplode, assembledModelBox, getThreeScene, materialAtPoint, partAtPoint, reapplyExplodeTilt } from '../../utils/explodeModel';
import { highlightMaterialInScene, removeMaterialHighlight, focusCameraOnMaterial, focusCameraOnObject } from '../../utils/materialHighlight';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { AiStudioModal } from './tools/AiStudioModal';
import { applyAnimationEvaluations, resolveAnimTargetObject, queueModelViewerRender, refreshModelViewerShadow, getModelScene, resetModelTransforms } from '../../utils/animationEngine';
import { CameraSnapshot } from '../../utils/cameraState';
import { getScopedHotspots } from '../../utils/hotspotScope';
import { hotspotLabel } from '../../utils/hotspotLabel';
import { SHARED_ORBIT_CONFIG, applySharedOrbitControls, beginSmoothGlide, shortestOrbit } from '../../constants/orbitConfig';
import { normalizeModelMaterials, applyPbrMaterialsToViewer, resetModelMaterialsToInitial, initialMaterialKey } from '../../utils/materialApply';
import { isNonModelMesh } from '../../utils/sceneMeshFilter';
import { analyzeGeometries, countLineSegments, countTextures, type GeometryInput, type GeometryStats } from '../../utils/meshStats';
import { applyShadowColor, applyPartVisibility, partsNotShown } from '../../utils/sceneDisplay';
import { buildMaterialGroups, MaterialGroup, readableName } from '../../utils/materialGroups';
import { selectedMaterialNames, extendMaterialSelection } from '../../utils/materialSelection';
import fixWebmDuration from 'fix-webm-duration';
import { encodeTurntable, pickTurntableEncoding } from '../../services/animation/turntableEncoder';
import { SceneDetailedStats } from './right/PreviewInspector';
import { captureCleanModelSnapshot, forceSceneRender, renderModelThumbnail } from '../../utils/modelSnapshot';
import { resolveBinary } from '../../services/publishService';
import { Focus } from 'lucide-react';
import { AxisGizmo } from './AxisGizmo';
import { isDefaultSceneBg, STUDIO_BACKDROP, DEFAULT_EXPOSURE } from '../../utils/sceneDefaults';
import { computeAutoExposureScale } from '../../utils/autoExposure';
import { isTimelineDrivingPlayback } from '../../utils/timelinePlayback';
import { isGradientDark } from '../../utils/color';

/**
 * model-viewer only draws up to about twice the camera distance (its far plane
 * ignores objects we add), which cut the grid's far edges off when zoomed out.
 * Its camera controls set that limit through updateNearFar(); this raises it to
 * always cover the camera distance plus the grid's reach (0 = no grid).
 */
const keepGridInsideFarPlane = (mv: any, gridReach: () => number) => {
  if (!mv) return;
  const controls = Object.getOwnPropertySymbols(mv)
    .map((sym) => mv[sym])
    .find((v) => v && typeof v.updateNearFar === 'function');
  if (!controls) return;
  if (!controls.__gridFarPatched) {
    const original = controls.updateNearFar.bind(controls);
    controls.updateNearFar = (near: number, far: number) => {
      const radius = mv.getCameraOrbit?.()?.radius || 0;
      const reach = gridReach();
      original(near, reach > 0 ? Math.max(far, (radius + reach) * 1.1) : far);
    };
    controls.__gridFarPatched = true;
  }
  // Apply now, not only on the next zoom.
  if (controls.camera) controls.updateNearFar(0, controls.camera.far);
};
import { applyCustomLightsToScene, removeCustomLightsFromScene } from '../../utils/customLights';
import { ModelViewerLoader, ModelLoadingStage } from '../common/ModelViewerLoader';
import { FloorStage } from '../common/FloorStage';
import { findFloorLook } from '../../constants/floorLooks';
import { createOriginAxisGizmo, OriginAxisGizmoInstance, GizmoAxis } from '../../utils/originAxisGizmo';
import { snapSize, videoSize, frameInViewport, SNAP_SIZES, type SnapFormat, type SnapRatio, type SnapSize, type VideoFormat, type VideoRatio } from '../../utils/exportSizes';

// Backgrounds never changed from the project default show as white in the
// editor; colours the user chose show as set.
const sceneSolidBg = (scene?: { bg?: string; bgType?: string; mode?: string }) =>
  !isDefaultSceneBg(scene?.bg, scene?.bgType) ? (scene!.bg as string) : scene?.mode === 'dark' ? '#1A1A1A' : '#FFFFFF';

export interface ScreenshotPreset {
  key: string;
  name: string;
  badge: string;
  desc: string;
  calcSize: (vw: number, vh: number) => { width: number; height: number };
}

// Shared with ScreenshotInspector (the right-panel UI that lists these) so
// both always show the exact same set of presets with no risk of drift.
export const SCREENSHOT_PRESETS: ScreenshotPreset[] = [
  {
    key: '2x',
    name: 'HD',
    badge: '1920 x 1080',
    desc: 'High Definition',
    calcSize: (w, h) => {
      const aspect = w && h ? w / h : 16 / 9;
      return { width: 1920, height: Math.round(1920 / aspect) };
    },
  },
  {
    key: 'uhd',
    name: 'Ultra HD (UHD)',
    badge: '3840 × 2160',
    desc: 'Standard 4K UHD',
    calcSize: (w, h) => {
      const aspect = w && h ? w / h : 16 / 9;
      return { width: 3840, height: Math.round(3840 / aspect) };
    },
  },
  {
    key: '4k',
    name: '4K',
    badge: '4096 × 2160',
    desc: '4K Resolution',
    calcSize: (w, h) => {
      const aspect = w && h ? w / h : 16 / 9;
      return { width: 4096, height: Math.round(4096 / aspect) };
    },
  },
  {
    key: '8k',
    name: '8K',
    badge: '7680 × 4320',
    desc: '8K Resolution',
    calcSize: (w, h) => {
      const aspect = w && h ? w / h : 16 / 9;
      return { width: 7680, height: Math.round(7680 / aspect) };
    },
  },
  {
    key: 'standard',
    name: 'Standard (1×)',
    badge: '1× Viewport',
    desc: 'Current viewport size',
    calcSize: (w, h) => ({
      width: Math.round(w || 1280),
      height: Math.round(h || 720),
    }),
  },
];

export interface VideoPreset {
  key: string;
  label: string;
  width: number;
  height: number;
}

// Standard YouTube-convention pixel dimensions for each named resolution
// (16:9). Recording at these exact dimensions — rather than deriving them
// from the current viewport's own aspect ratio — is what makes "1080p" etc.
// mean the same thing here as everywhere else a video is labelled that way.
// Shared with VideoExportInspector (the right-panel UI that lists these) so
// both always show the exact same set of presets with no risk of drift.
export const VIDEO_PRESETS: VideoPreset[] = [
  { key: '144p', label: '144p', width: 256, height: 144 },
  { key: '240p', label: '240p', width: 426, height: 240 },
  { key: '360p', label: '360p', width: 640, height: 360 },
  { key: '480p', label: '480p', width: 854, height: 480 },
  { key: '720p', label: '720p HD', width: 1280, height: 720 },
  { key: '1080p', label: '1080p Full HD', width: 1920, height: 1080 },
  { key: '1440p', label: '1440p QHD', width: 2560, height: 1440 },
  { key: '2160p', label: '2160p 4K', width: 3840, height: 2160 },
];

/**
 * Point the export camera at the SAME area the on-screen capture frame shows.
 * A narrower output keeps the viewport's height (sides trimmed); a wider one
 * keeps its width, so the vertical field of view is narrowed to trim the top
 * and bottom instead of revealing extra scene at the sides.
 */
function setCaptureAspect(camera: any, aspect: number) {
  if (!camera) return;
  if (camera.__captureBase === undefined) {
    camera.__captureBase = { fov: camera.fov, aspect: camera.aspect };
  }
  const base = camera.__captureBase;
  camera.aspect = aspect;
  if (typeof base.fov === 'number' && Number.isFinite(base.aspect) && base.aspect > 0) {
    camera.fov =
      aspect > base.aspect
        ? (2 * Math.atan(Math.tan((base.fov * Math.PI) / 360) * (base.aspect / aspect)) * 180) / Math.PI
        : base.fov;
  }
}

function restoreCaptureAspect(camera: any, aspect: number) {
  if (!camera) return;
  const base = camera.__captureBase;
  if (base && typeof base.fov === 'number') camera.fov = base.fov;
  delete camera.__captureBase;
  camera.aspect = aspect;
}

/** Dims everything outside the area a Snap / Video export will capture. */
const ExportFrameOverlay: React.FC<{ aspect: number; hostRef: React.RefObject<HTMLDivElement> }> = ({ aspect, hostRef }) => {
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hostRef]);
  if (!size.w || !size.h) return null;
  const f = frameInViewport(aspect, size.w, size.h);
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        left: (size.w - f.width) / 2,
        top: (size.h - f.height) / 2,
        width: f.width,
        height: f.height,
        boxShadow: '0 0 0 9999px rgba(15, 15, 12, 0.38)',
        outline: '1.5px dashed rgba(255, 255, 255, 0.9)',
        outlineOffset: '-1px',
        pointerEvents: 'none',
        zIndex: 14,
      }}
    />
  );
};

interface StageProps {
  model: ModelItem;
  /** Name of the project this model belongs to — used (with the model name) to name downloaded screenshots. */
  projectName?: string;
  config: SceneConfig;
  selectedTarget: SelectionTarget;
  isPlacingHotspot: boolean;
  /** Animation-editor direct-manipulation gizmo state (drives viewport drag). */
  animEdit?: AnimEditState;
  onSelectTarget: (target: SelectionTarget) => void;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  onHotspotCreated: (hotspot: HotspotItem) => void;
  onCancelPlacingHotspot: () => void;
  onModelLoaded: (stats: {
    mb: number;
    tris: number;
    materials: number;
    /** Real draw calls: one per mesh per material group. */
    drawCalls?: number;
    dims: { x: number; y: number; z: number; minY: number; centerX?: number; centerY?: number; centerZ?: number };
    detailedStats?: SceneDetailedStats;
  }) => void;
  onAvailableAnimationsChange: (animations: string[]) => void;
  /** Vertices, edges, textures, lines and face shapes, worked out a moment after the model loads. */
  onGeometryStats?: (stats: GeometryStats & { textures: number; lines: number }) => void;
  onAvailableMaterialsChange?: (materials: string[]) => void;
  /** Model objects and the materials inside each, built when the model loads. */
  onMaterialGroupsChange?: (groups: MaterialGroup[]) => void;
  onImportFile?: (file: File) => void;
  onDeleteModel?: () => void;
  isPreviewMode?: boolean;
  /** Output format for the screenshot export feature — chosen in the right panel's ScreenshotInspector. */
  screenshotFormat: SnapFormat;
  transparentScreenshot: boolean;
  isCapturingScreenshot: boolean;
  onScreenshotCaptureStart: (presetName: string) => void;
  onScreenshotCaptureEnd: () => void;
  /** Bumped (new nonce) by ScreenshotInspector to request a capture at the given preset key. */
  screenshotRequest: { presetKey: string; ratio?: SnapRatio; nonce: number } | null;
  onScreenshotRequestHandled: () => void;
  /** 360° video recording state, controlled from the right panel's VideoExportInspector. */
  isRecording: boolean;
  recordingLabel: string | null;
  onRecordingStart: (label: string) => void;
  onRecordingEnd: () => void;
  /** Bumped (new nonce) by VideoExportInspector to request starting/stopping a recording. */
  videoRecordRequest: { action: 'start' | 'stop'; presetKey?: string; ratio?: VideoRatio; nonce: number } | null;
  onVideoRecordRequestHandled: () => void;
  /** Output container format for the video export feature — chosen in the right panel's VideoExportInspector. */
  videoFormat: VideoFormat;
  /** Recording duration in seconds (5-20), chosen in the right panel's VideoExportInspector. */
  recordDuration: number;
  /** 3-2-1 "get ready" countdown before a recording actually starts (null when not counting down). */
  countdownSeconds: number | null;
  onCountdownTick: (seconds: number | null) => void;
  /** Width ÷ height of the Snap / Video output. Shows the capture frame on the viewport (null = none). */
  exportFrameAspect?: number | null;
}

/**
 * Camera orbit limits for the Orbit limits setting. With the ground plane on,
 * the camera stops at the horizon (90°) so it can't look up through the floor.
 */
function orbitLimitsFor(limits: string | undefined, _groundOn: boolean): { min: string; max: string } {
  switch (limits) {
    case 'horizon':
      return { min: '-Infinity 25deg 5%', max: 'Infinity 90deg Infinity' };
    case 'front':
      return { min: '-45deg 25deg 5%', max: '45deg 90deg Infinity' };
    default:
      return { min: '-Infinity -Infinity 5%', max: 'Infinity Infinity Infinity' };
  }
}

export const Stage: React.FC<StageProps> = ({
  model,
  projectName,
  config,
  selectedTarget,
  isPlacingHotspot,
  animEdit,
  onSelectTarget,
  onUpdateConfig,
  onHotspotCreated,
  onCancelPlacingHotspot,
  onModelLoaded,
  onGeometryStats,
  onAvailableAnimationsChange,
  onAvailableMaterialsChange,
  onMaterialGroupsChange,
  onImportFile,
  onDeleteModel,
  screenshotFormat,
  transparentScreenshot,
  isCapturingScreenshot,
  onScreenshotCaptureStart,
  onScreenshotCaptureEnd,
  screenshotRequest,
  onScreenshotRequestHandled,
  isRecording,
  recordingLabel,
  onRecordingStart,
  onRecordingEnd,
  videoRecordRequest,
  onVideoRecordRequestHandled,
  videoFormat,
  recordDuration,
  countdownSeconds,
  onCountdownTick,
  exportFrameAspect = null,
  isPreviewMode = false,
}) => {
  const { showToast, showUnsupportedModal, projects, updateModel } = useStore();
  const wellRef = useRef<HTMLDivElement>(null);
  const onGeometryStatsRef = useRef(onGeometryStats);
  onGeometryStatsRef.current = onGeometryStats;
  const stageFileInputRef = useRef<HTMLInputElement>(null);
  const mvRef = useRef<any>(null);
  const ovlRef = useRef<SVGSVGElement>(null);
  const gridRef = useRef<THREE.LineSegments | null>(null);
  // How far the grid reaches from the model centre (m), for the camera's far plane.
  const gridReachRef = useRef(0);
  const gizmoInstanceRef = useRef<OriginAxisGizmoInstance | null>(null);
  const gizmoOffsetRef = useRef<{ x: number; y: number; z: number }>({
    x: config.scene.modelPosition?.x || 0,
    y: config.scene.modelPosition?.y || 0,
    z: config.scene.modelPosition?.z || 0,
  });
  const autoCapturedModelRef = useRef<string | null>(null);

  useEffect(() => {
    if (config.scene.modelPosition) {
      gizmoOffsetRef.current = {
        x: config.scene.modelPosition.x || 0,
        y: config.scene.modelPosition.y || 0,
        z: config.scene.modelPosition.z || 0,
      };
    }
  }, [config.scene.modelPosition]);

  const [overlayToggles, setOverlayToggles] = useState({
    grid: false,
    dims: false,
    axis: false,
  });

  // "Show selected material" also hides the hotspot pins until Show All
  // (or until every part is shown again).
  const [hotspotsHiddenForSelection, setHotspotsHiddenForSelection] = useState(false);
  useEffect(() => {
    if (!(config.hiddenParts || []).length) setHotspotsHiddenForSelection(false);
  }, [config.hiddenParts]);
  useEffect(() => {
    setHotspotsHiddenForSelection(false);
  }, [model.id]);

  const [isPanMode, setIsPanMode] = useState(false);
  const [isPanDragging, setIsPanDragging] = useState(false);
  const [isCtrlPanActive, setIsCtrlPanActive] = useState(false);
  const panPointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const panCurrentTargetRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const [isToolsOpen, setIsToolsOpen] = useState(true);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [availableAnimations, setAvailableAnimations] = useState<string[]>([]);
  const [availableMaterials, setAvailableMaterials] = useState<string[]>([]);
  const isHighlightDisabled =
    (selectedTarget.t === 'material' || selectedTarget.t === 'part') &&
    (selectedTarget as any).highlightDisabled === true;

  const selectedMaterialName =
    (selectedTarget.t === 'material' || selectedTarget.t === 'part') && !isHighlightDisabled
      ? selectedTarget.id || config.activeMaterial || null
      : null;
  const [isHotspotFocused, setIsHotspotFocused] = useState(false);
  // Tracks which hotspot the camera is currently framed on, so editing a
  // hotspot's position (by clicking the model) doesn't re-jump the camera.
  const focusedHotspotIdRef = useRef<string | null>(null);
  const raycasterRef = useRef<THREE.Raycaster | null>(null);
  const ndcVecRef = useRef<THREE.Vector2 | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingRafRef = useRef<number | null>(null);
  const recordCancelRef = useRef(false);
  // Pure display tick (updates the on-screen countdown) and the actual
  // stop timer (independently scheduled — see handleRecordWithPreset for why
  // they're kept separate) for an in-progress recording.
  const recordTickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The 3-2-1 "get ready" countdown that runs before a recording actually
  // starts.
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Exact camera pose captured the moment the current model / variant finished
  // loading. The Reset button restores precisely this — orbit, target, zoom
  // distance and field of view — never a hard-coded viewpoint.
  const originalCameraRef = useRef<CameraSnapshot | null>(null);

  // Fixed pivot point (bounding box center) of the currently loaded 3D model
  const modelPivotRef = useRef<{ x: number; y: number; z: number } | null>(
    config.ar?.dims?.centerX !== undefined && config.ar?.dims?.centerY !== undefined && config.ar?.dims?.centerY !== 0
      ? {
          x: config.ar.dims.centerX,
          y: config.ar.dims.centerY,
          z: config.ar.dims.centerZ ?? 0,
        }
      : null
  );

  // Base transform and local pivot of the model at 0° turntable pose,
  // used to apply turntable rotations strictly around the model's exact geometric pivot point.
  const turntableBaseTransformRef = useRef<{
    modelRoot: any;
    initialPos: THREE.Vector3;
    initialQuat: THREE.Quaternion;
    pivotLocal: THREE.Vector3;
    initialOffset: THREE.Vector3;
  } | null>(null);


  if (config.ar?.dims?.centerX !== undefined && config.ar?.dims?.centerY !== undefined && config.ar?.dims?.centerY !== 0) {
    if (!modelPivotRef.current) {
      modelPivotRef.current = {
        x: config.ar.dims.centerX,
        y: config.ar.dims.centerY,
        z: config.ar.dims.centerZ ?? 0,
      };
    }
  }

  // Always-fresh view of the config for use inside stable (stale-closure) event
  // handlers such as the model-viewer "load" / "camera-change" listeners.
  const configRef = useRef(config);
  configRef.current = config;

  // Always-fresh view of the animation gizmo state for the stable drawOverlay
  // callback and pointer handlers.
  const animEditRef = useRef(animEdit);
  animEditRef.current = animEdit;

  // In-progress gizmo drag: last pointer position, or null when not dragging.
  const gizmoDragRef = useRef<{ x: number; y: number } | null>(null);

  // The browser switches to or from fullscreen in one step. Starting the whole
  // stage slightly smaller and see-through, then easing it to full size, turns
  // that step into a soft transition.
  const fadeViewerIn = useCallback(() => {
    const well = wellRef.current;
    if (!well) return;
    well.style.transition = 'none';
    well.style.opacity = '0';
    well.style.transform = 'scale(0.97)';
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        well.style.transition = 'opacity 0.5s ease, transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)';
        well.style.opacity = '1';
        well.style.transform = 'scale(1)';
        window.setTimeout(() => {
          well.style.transition = '';
          well.style.opacity = '';
          well.style.transform = '';
        }, 600);
      })
    );
  }, []);

  // Listen to browser-level fullscreen changes (including Esc key exit)
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!(document.fullscreenElement || (document as any).webkitFullscreenElement));
      fadeViewerIn();
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const handleToggleFullscreen = () => {
    if (document.fullscreenElement || (document as any).webkitFullscreenElement || isPseudoFullscreen) {
      if (isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
        setIsFullscreen(false);
        fadeViewerIn();
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch((err) => console.warn(err));
      } else if ((document as any).webkitExitFullscreen) {
        (document as any).webkitExitFullscreen();
      } else if ((document as any).mozCancelFullScreen) {
        (document as any).mozCancelFullScreen();
      } else if ((document as any).msExitFullscreen) {
        (document as any).msExitFullscreen();
      }
    } else {
      const targetEl = wellRef.current || document.documentElement;
      if (targetEl.requestFullscreen) {
        targetEl.requestFullscreen().catch((err) => console.warn(err));
      } else if ((targetEl as any).webkitRequestFullscreen) {
        (targetEl as any).webkitRequestFullscreen();
      } else if ((targetEl as any).mozRequestFullScreen) {
        (targetEl as any).mozRequestFullScreen();
      } else if ((targetEl as any).msRequestFullscreen) {
        (targetEl as any).msRequestFullscreen();
      } else {
        // iPhone Safari has no element fullscreen: fill the screen with CSS instead.
        setIsPseudoFullscreen(true);
        setIsFullscreen(true);
        fadeViewerIn();
      }
    }
  };

  const activeVariantObj = config.variants.find((v) => v.id === config.activeVariant);
  const activeModelSrc = activeVariantObj?.src || model.src;
  // A variant added with + has no 3D model of its own until one is imported for
  // it: the editor shows the import box instead of borrowing the main model.
  // (A variant that uses a look built into the main file does use that file.)
  const isEmptyVariant = !!(
    activeVariantObj &&
    activeVariantObj.id !== config.variants[0]?.id &&
    !(typeof activeVariantObj.src === 'string' && activeVariantObj.src.trim() !== '') &&
    !activeVariantObj.fileVariant
  );


  const [loadError, setLoadError] = useState<string | null>(null);
  // A file is being dragged over the empty stage (drop zone lights up).
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [isModelLoading, setIsModelLoading] = useState<boolean>(true);
  const [isVariantSwitch, setIsVariantSwitch] = useState<boolean>(false);
  const prevLoaderVariantRef = useRef<string | undefined>(config.activeVariant);
  const [loadingProgress, setLoadingProgress] = useState<number>(0);
  const [loadingStage, setLoadingStage] = useState<ModelLoadingStage>('loading_model');
  const loadStartTimeRef = useRef<number>(Date.now());

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    const raw = isEmptyVariant ? '' : activeVariantObj?.src || model?.src || '';
    if (!raw) return '';
    if (!raw.startsWith('blob:')) return raw;
    if (isLiveBlobUrl(raw)) return raw;
    return '';
  });
  // Built-in looks of the 3D file (glTF material variants): show the one the
  // active variant uses, and apply it again whenever the model reloads.
  const activeFileVariant = activeVariantObj?.fileVariant || null;
  useEffect(() => {
    const mv: any = mvRef.current;
    if (!mv) return;
    const apply = () => {
      const names: string[] = mv.availableVariants || [];
      const wanted = activeFileVariant && names.includes(activeFileVariant) ? activeFileVariant : null;
      if ((mv.variantName || null) !== wanted) mv.variantName = wanted;
    };
    apply();
    mv.addEventListener('load', apply);
    return () => mv.removeEventListener('load', apply);
  }, [activeFileVariant, resolvedSrc]);

  const prevModelIdRef = useRef<string | null>(model?.id || null);
  const prevResolvedSrcRef = useRef<string | null>(resolvedSrc || null);

  // Saved thumbnail (project/model cards): rendered from a fixed, centred view of
  // the whole model, not screenshotted from this viewport, which may be zoomed,
  // panned or not yet painted. Debounced so camera moves and slider drags don't
  // re-render it repeatedly; reads the latest inputs when it fires.
  //
  // The card image is rendered by loading the model a second time into a hidden
  // model-viewer. Doing that while this editor is on screen disturbs the visible
  // view (it re-renders at a different quality for a moment: a flash after every
  // edit), so it is only done when the editor isn't showing: when leaving it,
  // switching to another model, or when the browser tab is hidden. The cards are
  // only seen at those times anyway.
  // Per-model exposure calibration so bright/high-albedo models do not bleach at 1.00.
  const [autoExposureScale, setAutoExposureScale] = useState(1);

  const thumbEnv = ENVS.find((e) => e.id === config.scene?.envId) || ENVS[0];
  type ThumbInputs = { modelId: string; src: string; materials: any[]; hiddenParts: string[]; envImage: string; exposure: number };
  const thumbInputsRef = useRef<ThumbInputs>({ modelId: '', src: '', materials: [], hiddenParts: [], envImage: '', exposure: 1 });
  thumbInputsRef.current = {
    modelId: model?.id || '',
    src: resolvedSrc,
    materials: config.materials || [],
    hiddenParts: partsNotShown(config),
    envImage: thumbEnv.img || '',
    exposure: (config.scene?.exposure || DEFAULT_EXPOSURE) * (thumbEnv.ev || 1) * autoExposureScale,
  };
  // The inputs as of the last finished render: still the previous model's
  // while switching models (effect clean-ups run before this is updated).
  const committedThumbInputsRef = useRef<ThumbInputs>(thumbInputsRef.current);
  useEffect(() => {
    committedThumbInputsRef.current = thumbInputsRef.current;
  });
  // True from an edit until its card image has been rendered.
  const thumbDirtyRef = useRef(false);
  const runThumbnail = useRef(async (inputs: ThumbInputs) => {
    const { modelId, src, materials, hiddenParts, envImage, exposure } = inputs;
    if (!modelId || !src) return;
    const url = await renderModelThumbnail(src, { materials, hiddenParts, envImage, exposure });
    if (url) updateModel(modelId, (prev) => ({ ...prev, thumbnail: url, customImage: url }));
  }).current;
  const flushThumbnail = useRef(() => {
    if (!thumbDirtyRef.current) return;
    thumbDirtyRef.current = false;
    void runThumbnail({ ...committedThumbInputsRef.current });
  }).current;
  // Called after edits: only notes that the card image is out of date.
  const queueThumbnail = useRef(() => {
    thumbDirtyRef.current = true;
  }).current;
  // Leaving the editor: render the card image now.
  useEffect(() => () => flushThumbnail(), []);
  // Switching to another model: render the previous one's card image.
  useEffect(() => () => flushThumbnail(), [model?.id]);
  // Tab hidden (switched tab or minimised): nothing is on screen to disturb.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushThumbnail();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Preview image for every variant that has none yet (the default model and
  // each variant, e.g. right after import): rendered off-screen on white with
  // that variant's own file, materials and hidden parts. Never replaces an image
  // already there, so Upload / Snap in the variant panel always win.
  const variantImageTriedRef = useRef(new Set<string>());
  const variantImageQueueRef = useRef<Promise<void>>(Promise.resolve());
  const variantsMissingImage = (config.variants || [])
    .filter((v) => !v.customImage && !v.thumbnail && !v.image)
    .map((v) => v.id)
    .join(',');
  useEffect(() => {
    if (isPreviewMode || isModelLoading || !model?.id || !resolvedSrc || !variantsMissingImage) return;
    const modelId = model.id;
    for (const variantId of variantsMissingImage.split(',')) {
      const key = `${modelId}:${variantId}:${resolvedSrc}`;
      if (variantImageTriedRef.current.has(key)) continue;
      variantImageTriedRef.current.add(key);
      variantImageQueueRef.current = variantImageQueueRef.current.then(async () => {
        const cfg = configRef.current;
        const v = cfg.variants?.find((x) => x.id === variantId);
        if (!v || v.customImage || v.thumbnail || v.image || thumbInputsRef.current.modelId !== modelId) return;
        const isDefault = v.id === cfg.variants[0]?.id;
        // No model of its own yet: no preview image (it would show the main model).
        if (!isDefault && !v.src && !v.fileVariant) {
          variantImageTriedRef.current.delete(key);
          return;
        }
        // The active variant's settings live at the top level while it is being edited.
        const isActive = v.id === (cfg.activeVariant || cfg.variants[0]?.id);
        const materials = isActive ? cfg.materials || [] : v.materials || v.materialSettings || [];
        const hiddenParts = isActive ? cfg.hiddenParts || [] : v.hiddenParts || [];
        let src = thumbInputsRef.current.src;
        let objectUrl: string | null = null;
        if (!isDefault && v.src) {
          const file = await resolveBinary(modelId, v.id, v.src).catch(() => ({} as { blob?: Blob; url?: string }));
          if (file.blob) src = objectUrl = URL.createObjectURL(file.blob);
          else if (file.url) src = file.url;
        }
        const url = await renderModelThumbnail(src, { materials, hiddenParts }).finally(() => {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        });
        if (!url || thumbInputsRef.current.modelId !== modelId) return;
        onUpdateConfig((c) => ({
          ...c,
          variants: c.variants.map((item) =>
            item.id === variantId && !item.customImage && !item.thumbnail && !item.image
              ? { ...item, thumbnail: url, image: url }
              : item
          ),
        }));
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantsMissingImage, model?.id, resolvedSrc, isModelLoading, isPreviewMode]);

  useEffect(() => {
    const modelChanged = prevModelIdRef.current !== model?.id;
    const srcChanged = prevResolvedSrcRef.current !== resolvedSrc;
    const variantChanged = prevLoaderVariantRef.current !== config.activeVariant;

    if (modelChanged || srcChanged) {
      prevModelIdRef.current = model?.id;
      prevResolvedSrcRef.current = resolvedSrc;
      prevLoaderVariantRef.current = config.activeVariant;
      setIsVariantSwitch(!modelChanged && variantChanged);
      loadStartTimeRef.current = Date.now();
      modelPivotRef.current = null;
      turntableBaseTransformRef.current = null;
      panCurrentTargetRef.current = null;
      originalCameraRef.current = null;

      if (resolvedSrc || model?.id) {
        setIsModelLoading(true);
        setLoadingStage('loading_model');
        setLoadingProgress(0);
      } else {
        setIsModelLoading(false);
      }
    } else if (variantChanged) {
      prevLoaderVariantRef.current = config.activeVariant;
    }
  }, [model?.id, resolvedSrc, config.activeVariant]);

  // Debounced live capture of the model to update thumbnail and live preview in leftpanel
  useEffect(() => {
    if (isPreviewMode || isModelLoading || !model?.id || !resolvedSrc) return;

    // An edit happened: leaving the editor before the debounce fires still saves the card image.
    thumbDirtyRef.current = true;
    const timer = setTimeout(async () => {
      try {
        const mv = mvRef.current;
        if (!mv || !mv.loaded) return;

        forceSceneRender(mv);
        const snapshotUrl = await captureCleanModelSnapshot(mv);
        if (snapshotUrl) {
          window.dispatchEvent(
            new CustomEvent('sm_live_model_snapshot', {
              detail: { modelId: model.id, snapshotUrl },
            })
          );
          queueThumbnail();
        }
      } catch (err) {
        // silent
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [
    isModelLoading,
    model?.id,
    resolvedSrc,
    config.activeVariant,
    config.variants,
    config.materials,
    config.scene,
    config.lights,
    config.hiddenParts,
    config.deletedMaterials,
  ]);

  useEffect(() => {
    let isCancelled = false;
    const resolve = async () => {
      if (!model) {
        if (!isCancelled) {
          setResolvedSrc('');
          setLoadError(null);
        }
        return;
      }

      const isDefault =
        !config.activeVariant ||
        config.activeVariant === 'c1' ||
        config.activeVariant === 'default' ||
        config.activeVariant === model.id ||
        (activeVariantObj && !activeVariantObj.src && activeVariantObj.id === config.variants?.[0]?.id);

      const hasCustomVariantModel = Boolean(
        !isDefault &&
        activeVariantObj?.src &&
        typeof activeVariantObj.src === 'string' &&
        activeVariantObj.src.trim() !== ''
      );

      const targetSrc = hasCustomVariantModel ? activeVariantObj!.src : isEmptyVariant ? '' : (model.src || '');

      // If no model src exists (e.g. newly created project), do not display predefined model; show import screen
      if (!targetSrc) {
        if (!isCancelled) {
          setResolvedSrc((prev) => (prev === '' ? prev : ''));
          setLoadError(null);
        }
        return;
      }

      // 1. If it's a standard web URL (http, https, relative path), use directly
      if (targetSrc && !targetSrc.startsWith('blob:')) {
        if (!isCancelled) {
          setResolvedSrc((prev) => (prev === targetSrc ? prev : targetSrc));
          setLoadError(null);
        }
        return;
      }

      // 2. If it's a live blob URL in active browser session memory, use directly
      if (targetSrc && isLiveBlobUrl(targetSrc)) {
        if (!isCancelled) {
          setResolvedSrc((prev) => (prev === targetSrc ? prev : targetSrc));
          setLoadError(null);
        }
        return;
      }

      // 3. If it's an unverified/restored blob, check live cache or restore from IndexedDB
      const targetId = hasCustomVariantModel ? (activeVariantObj?.id || model.id) : model.id;
      if (targetId) {
        const liveBlob = await getOrRestoreLiveBlobUrl(targetId);
        if (liveBlob && !isCancelled) {
          setResolvedSrc((prev) => (prev === liveBlob ? prev : liveBlob));
          setLoadError(null);
          return;
        }
      }

      // Fallback: if custom variant file couldn't be restored, fall back to base model
      if (hasCustomVariantModel && model.id) {
        const fallbackBlob = await getOrRestoreLiveBlobUrl(model.id);
        if (fallbackBlob && !isCancelled) {
          setResolvedSrc((prev) => (prev === fallbackBlob ? prev : fallbackBlob));
          setLoadError(null);
          return;
        }
      }

      // 4. If targetSrc is a non-blob URL, use it; otherwise the blob is missing/failed — show error on screen
      if (!isCancelled) {
        if (targetSrc && !targetSrc.startsWith('blob:')) {
          setResolvedSrc((prev) => (prev === targetSrc ? prev : targetSrc));
          setLoadError(null);
        } else if (model.src && !model.src.startsWith('blob:')) {
          setResolvedSrc((prev) => (prev === model.src ? prev : model.src));
          setLoadError(null);
        } else {
          setResolvedSrc((prev) => (prev === '' ? prev : ''));
          setLoadError('3D model file is not available. Please import your 3D model.');
        }
      }
    };

    resolve();
    return () => {
      isCancelled = true;
    };
  }, [config.activeVariant, activeVariantObj?.id, activeVariantObj?.src, isEmptyVariant, model?.id, model?.src, config.variants, projectName, model?.name]);

  const [stats, setStats] = useState({
    mb: activeVariantObj?.mb || model?.mb || 0,
    tris: Math.round(((activeVariantObj?.mb || model?.mb || 0) * 1048576) / 34),
  });

  // Projection math helpers
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const norm = (v: number[]) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  // Parse a model-viewer "Xm Ym Zm" coordinate string into a numeric triple.
  // parseFloat stops at the trailing "m", so "1.25m" -> 1.25.
  const parseCoordString = (s?: string): [number, number, number] => {
    const parts = (s || '').trim().split(/\s+/).map((v) => parseFloat(v) || 0);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  };

  // Hotspots are STORED at the true surface point the user clicked. For rendering
  // only, we nudge the pin a hair along the surface normal so model-viewer's
  // occlusion test doesn't flicker it against the mesh it sits on (z-fighting).
  // The stored coordinate on the hotspot is never changed by this.
  const getHotspotRenderPosition = useCallback(
    (h: HotspotItem): string => {
      const [px, py, pz] = parseCoordString(h.position);
      const [nx, ny, nz] = parseCoordString(h.normal);
      const nl = Math.hypot(nx, ny, nz) || 1;
      const dims = config.ar.dims;
      const modelScale = dims ? Math.max(dims.x, dims.y, dims.z) : 1;
      const offset = Math.max(modelScale * 0.004, 0.0005);
      return `${px + (nx / nl) * offset}m ${py + (ny / nl) * offset}m ${pz + (nz / nl) * offset}m`;
    },
    [config.ar.dims]
  );

  // Resolve the exact 3D surface point under a viewport pixel, returned in the
  // model's local coordinate space (ready to drop straight into a hotspot
  // data-position / data-normal). Works for any GLB/GLTF regardless of the
  // model's scale or rotation.
  const resolveSurfaceHit = useCallback(
    (clientX: number, clientY: number): { position: string; normal: string } | null => {
      const mv = mvRef.current;
      if (!mv) return null;

      const scene = getThreeScene(mv);
      if (!scene) return null;

      const modelScene = getModelScene(mv);
      // Hotspots in @google/model-viewer are attached directly to scene.target ("Target" Object3D),
      // NOT to the modelRoot child. Therefore, data-position coordinates must be in Target's local space.
      let targetNode: any =
        (modelScene as any)?.target ||
        scene.getObjectByName('Target') ||
        null;

      if (!targetNode) {
        scene.traverse?.((o: any) => {
          if (!targetNode && o.name === 'Target') targetNode = o;
        });
      }
      if (!targetNode) targetNode = scene;

      // 1. Primary: Raycast the Three.js scene against visible, non-helper model meshes
      try {
        let activeCam: any =
          (mv as any).camera ||
          (modelScene as any)?.getCamera?.() ||
          (mv as any)[Object.getOwnPropertySymbols(mv).find((s) => s.description === 'currentCamera') || ''];
        if (!activeCam) {
          scene.traverse?.((o: any) => {
            if (o.isCamera && !activeCam) activeCam = o;
          });
        }

        if (activeCam) {
          const rect = mv.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            if (!ndcVecRef.current) ndcVecRef.current = new THREE.Vector2();
            if (!raycasterRef.current) raycasterRef.current = new THREE.Raycaster();
            const ndc = ndcVecRef.current;
            ndc.set(
              ((clientX - rect.left) / rect.width) * 2 - 1,
              -((clientY - rect.top) / rect.height) * 2 + 1
            );
            const raycaster = raycasterRef.current;
            raycaster.setFromCamera(ndc, activeCam);

            const hits = raycaster.intersectObjects(scene.children, true);
            const valid = hits.find((h: any) => h.object?.isMesh && h.object.visible && !isNonModelMesh(h.object));

            if (valid && valid.point) {
              targetNode.updateWorldMatrix?.(true, false);
              const localPoint = valid.point.clone();
              targetNode.worldToLocal(localPoint);

              const normalVec = valid.face?.normal
                ? valid.face.normal.clone()
                : new THREE.Vector3(0, 1, 0);
              if (valid.object?.matrixWorld) {
                normalVec.transformDirection(valid.object.matrixWorld);
              }
              const worldToTarget = new THREE.Matrix4().copy(targetNode.matrixWorld).invert();
              normalVec.transformDirection(worldToTarget);
              normalVec.normalize();

              return {
                position: `${localPoint.x}m ${localPoint.y}m ${localPoint.z}m`,
                normal: `${normalVec.x}m ${normalVec.y}m ${normalVec.z}m`,
              };
            }
          }
        }
      } catch (err) {
        console.warn('Three.js raycast failed, attempting fallback:', err);
      }

      // 2. Fallback: model-viewer's positionAndNormalFromPoint, converting from model space to Target space
      try {
        if (typeof mv.positionAndNormalFromPoint === 'function') {
          const hit = mv.positionAndNormalFromPoint(clientX, clientY);
          if (hit && hit.position) {
            const p = hit.position;
            const n = hit.normal;
            const ptInModel = new THREE.Vector3(p.x, p.y, p.z);
            const normInModel = n ? new THREE.Vector3(n.x, n.y, n.z) : new THREE.Vector3(0, 1, 0);

            const modelRoot = resolveAnimTargetObject(mv, 'root');
            if (modelRoot && targetNode) {
              modelRoot.updateWorldMatrix?.(true, false);
              targetNode.updateWorldMatrix?.(true, false);

              const worldPt = ptInModel.clone();
              modelRoot.localToWorld(worldPt);
              targetNode.worldToLocal(worldPt);

              const worldNorm = normInModel.clone();
              worldNorm.transformDirection(modelRoot.matrixWorld);
              const worldToTarget = new THREE.Matrix4().copy(targetNode.matrixWorld).invert();
              worldNorm.transformDirection(worldToTarget).normalize();

              return {
                position: `${worldPt.x}m ${worldPt.y}m ${worldPt.z}m`,
                normal: `${worldNorm.x}m ${worldNorm.y}m ${worldNorm.z}m`,
              };
            }

            return {
              position: `${p.x}m ${p.y}m ${p.z}m`,
              normal: n ? `${n.x}m ${n.y}m ${n.z}m` : '0m 1m 0m',
            };
          }
        }
      } catch (err) {
        console.warn('positionAndNormalFromPoint failed:', err);
      }

      return null;
    },
    []
  );

  // Snapshot the *actual* initial camera pose exactly once per model load, so
  // Reset has something precise to return to. Safe to call repeatedly — it
  // no-ops until the ref has been cleared by a fresh load.
  const ensureOriginalCaptured = useCallback(() => {
    if (originalCameraRef.current && originalCameraRef.current.target !== '0m 0m 0m') return;
    const mv = mvRef.current;
    if (!mv) return;
    const c = mv.getBoundingBoxCenter?.();
    const p = modelPivotRef.current;
    const targetStr = (c && Number.isFinite(c.y) && c.y !== 0)
      ? `${c.x}m ${c.y}m ${c.z}m`
      : ((p && Number.isFinite(p.y) && p.y !== 0) ? `${p.x}m ${p.y}m ${p.z}m` : 'auto auto auto');

    const snap: CameraSnapshot = {
      orbit: '28deg 74deg 120%',
      target: targetStr,
      fov: 29,
    };
    originalCameraRef.current = snap;
    (mv as any).__originalCameraState = snap;
  }, []);

  // Helper to extract Three.js rendering pipeline, scene, camera, and renderer from model-viewer
  const getModelViewerThreePipeline = useCallback((mv: any) => {
    if (!mv) return null;

    let scene: any = null;
    let renderer: any = null;
    let threeRenderer: THREE.WebGLRenderer | null = null;
    let canvas3D: HTMLCanvasElement | null = null;

    // Search symbols across the full prototype hierarchy
    let curr = mv;
    while (curr && curr !== Object.prototype) {
      const symbols = Object.getOwnPropertySymbols(curr);
      for (const sym of symbols) {
        const desc = (sym.description || '').toLowerCase();
        try {
          const val = (mv as any)[sym];
          if (!val) continue;

          if (!scene && (desc.includes('scene') || val.isScene || val.name === 'ModelScene' || typeof val.queueRender === 'function')) {
            scene = val;
          }
          if (!renderer && (desc.includes('renderer') || val.threeRenderer != null)) {
            renderer = val;
            if (val.threeRenderer) threeRenderer = val.threeRenderer;
            if (val.canvas3D) canvas3D = val.canvas3D;
          }
        } catch {}
      }
      curr = Object.getPrototypeOf(curr);
    }

    if (!scene) {
      scene = getModelScene(mv) || getThreeScene(mv);
    }

    if (!threeRenderer && renderer?.threeRenderer) {
      threeRenderer = renderer.threeRenderer;
    }

    if (!canvas3D) {
      canvas3D = renderer?.canvas3D || mv.shadowRoot?.querySelector('canvas') || mv.querySelector('canvas') || null;
    }

    if (!scene) return null;

    return { scene, renderer, threeRenderer, canvas3D };
  }, []);

  const getCamera = useCallback(() => {
    const well = wellRef.current;
    const mv = mvRef.current;
    if (!well || !mv) return null;
    const W = well.clientWidth;
    const H = well.clientHeight;
    const oc = mv.getCameraOrbit?.();
    if (!oc) return null;

    const pipeline = getModelViewerThreePipeline(mv);
    const scene = pipeline?.scene || getModelScene(mv) || getThreeScene(mv);
    const camera = scene ? (typeof scene.getCamera === 'function' ? scene.getCamera() : scene.camera) : null;

    const th = oc.theta || 0.49;
    const ph = oc.phi || 1.29;
    const r = oc.radius || 1.2;

    const p = modelPivotRef.current;
    const tg = mv.getCameraTarget?.();
    const target = tg && Number.isFinite(tg.x) ? [tg.x, tg.y, tg.z] : [p?.x || 0, p?.y || 0, p?.z || 0];

    const eye = [
      target[0] + r * Math.sin(ph) * Math.sin(th),
      target[1] + r * Math.cos(ph),
      target[2] + r * Math.sin(ph) * Math.cos(th),
    ];
    const fwd = norm(sub(target, eye));
    let upRef = [0, 1, 0];
    if (Math.abs(dot(fwd, [0, 1, 0])) > 0.99) {
      upRef = [0, 0, -1];
    }
    const right = norm(cross(fwd, upRef));
    const up = cross(right, fwd);
    const liveFov = (typeof mv.getFieldOfView === 'function' ? mv.getFieldOfView() : null) || config.scene.fov || 29;
    const fov = (liveFov * Math.PI) / 180;
    const f = H / 2 / Math.tan(fov / 2);

    return { eye, fwd, right, up, W, H, f, camera };
  }, [config.scene.fov, getModelViewerThreePipeline]);

  const project = useCallback((p: number[], c: any) => {
    if (!c) return null;
    if (c.camera && c.W > 0 && c.H > 0) {
      try {
        c.camera.updateMatrixWorld?.(true);
        const v = new THREE.Vector3(p[0], p[1], p[2]);
        v.project(c.camera);
        if (v.z > 1) return null;
        return [((v.x + 1) / 2) * c.W, ((-v.y + 1) / 2) * c.H];
      } catch {}
    }
    const v = sub(p, c.eye);
    const z = dot(v, c.fwd);
    if (z <= 0.01) return null;
    const x = dot(v, c.right);
    const y = dot(v, c.up);
    return [c.W / 2 + (x * c.f) / z, c.H / 2 - (y * c.f) / z];
  }, []);

  const seg = useCallback((p0: number[], p1: number[], c: any, attr: string) => {
    const N = 12;
    let d = '';
    let pen = false;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
      const q = project(p, c);
      if (!q) {
        pen = false;
        continue;
      }
      d += (pen ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
      pen = true;
    }
    return d ? `<path d="${d}" fill="none" ${attr}/>` : '';
  }, [project]);

  // The contact shadow's strength; changes ease in rather than jumping.
  const shadowIntensityValue = (() => {
    if (!config.scene.shadow || config.lights.find((l) => l.type === 'shadow')?.on === false) return '0';
    const env = ENVS.find((e) => e.id === config.scene.envId) || ENVS[0];
    const baseIntensity = config.scene.shadowIntensity ?? 1.0;
    const raw = env.sh ? env.sh * 0.72 * baseIntensity : 0.72 * baseIntensity;
    return Math.min(Math.max(raw, 0), 2.0).toFixed(2);
  })();
  const shownShadowRef = useRef<number | null>(null);
  const shadowRafRef = useRef<number | null>(null);
  useEffect(() => {
    const mv = mvRef.current as any;
    const target = parseFloat(shadowIntensityValue);
    const from = shownShadowRef.current;
    shownShadowRef.current = target;
    if (shadowRafRef.current !== null) { cancelAnimationFrame(shadowRafRef.current); shadowRafRef.current = null; }
    if (!mv || from === null || from === target || !Number.isFinite(from)) return;
    // React has just set the new value; start again from the old one and ease across.
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 400);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      mv.setAttribute('shadow-intensity', (from + (target - from) * e).toFixed(3));
      if (k < 1) shadowRafRef.current = requestAnimationFrame(step);
      else shadowRafRef.current = null;
    };
    mv.setAttribute('shadow-intensity', from.toFixed(3));
    shadowRafRef.current = requestAnimationFrame(step);
  }, [shadowIntensityValue]);

  // Wireframe swaps how every surface is drawn, which can't be blended, so the
  // model eases in from a soft dip instead of snapping.
  const prevWireframeRef = useRef<boolean | null>(null);
  useEffect(() => {
    const mv = mvRef.current as HTMLElement | null;
    const now = !!config.scene.wireframe;
    const before = prevWireframeRef.current;
    prevWireframeRef.current = now;
    if (!mv || before === null || before === now) return;
    mv.animate?.([{ opacity: 0.3 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
  }, [config.scene.wireframe]);

  const isModelImported = !!resolvedSrc;
  // The grid stays during pan: pan moves the camera, so model and grid stay put.
  // A floor look is a floor of its own, so the grid is not drawn over it.
  const isGridVisible = !isPreviewMode && !findFloorLook(config.scene.floorId) && isModelImported && (config.scene.ground !== undefined ? config.scene.ground : overlayToggles.grid);

  // Manual drag-to-pan while the Pan tool is active. model-viewer's own built-in
  // pan gesture only triggers on a SECONDARY interaction (right-click-drag, or
  // Shift/Ctrl/Cmd + left-drag) — a plain left-drag always orbits regardless of


  // Normalizes all materials: enforces solid opacity, depthWrite, and proper X-ray / Wireframe states
  const enforceModelMaterials = useCallback(() => {
    const mv = mvRef.current;
    if (!mv) return;
    normalizeModelMaterials(mv, config, initialMaterialsRef.current);
  }, [config.scene.xray, config.scene.wireframe, config.materials]);

  // Compute the true bounding box and ground level of the loaded model in scene coordinates
  const getModelSceneBounds = useCallback((mv: any): {
    minY: number;
    maxY: number;
    centerX: number;
    centerY: number;
    centerZ: number;
    sizeX: number;
    sizeY: number;
    sizeZ: number;
  } | null => {
    if (!mv) return null;
    const scene = getThreeScene(mv);
    if (!scene) return null;

    try {
      scene.updateMatrixWorld?.(true);
    } catch {}

    const combinedBox = new THREE.Box3();
    const tempBox = new THREE.Box3();
    let found = false;

    // While exploded, the model's own size, not the spread-out parts.
    const assembled = assembledModelBox(mv);
    if (assembled) {
      combinedBox.copy(assembled.world);
      found = true;
    }

    try {
      if (!found) scene.traverse?.((obj: any) => {
        if (obj.isMesh && !isNonModelMesh(obj)) {
          tempBox.setFromObject(obj);
          if (!tempBox.isEmpty() && isFinite(tempBox.min.y) && !isNaN(tempBox.min.y)) {
            combinedBox.union(tempBox);
            found = true;
          }
        }
      });
    } catch {}

    if (found && !combinedBox.isEmpty()) {
      const center = combinedBox.getCenter(new THREE.Vector3());
      const size = combinedBox.getSize(new THREE.Vector3());
      return {
        minY: combinedBox.min.y,
        maxY: combinedBox.max.y,
        centerX: center.x,
        centerY: center.y,
        centerZ: center.z,
        sizeX: size.x,
        sizeY: size.y,
        sizeZ: size.z,
      };
    }

    // Fallback 1: model-viewer's built-in contact shadow position
    if (scene.shadow && typeof scene.shadow.position?.y === 'number') {
      const sy = scene.shadow.position.y;
      const d = mv.getDimensions?.() || { x: 0.3, y: 0.1, z: 0.3 };
      const c = mv.getBoundingBoxCenter?.() || { x: 0, y: 0, z: 0 };
      return {
        minY: sy,
        maxY: sy + (d.y || 0.1),
        centerX: c.x || 0,
        centerY: sy + (d.y || 0.1) / 2,
        centerZ: c.z || 0,
        sizeX: d.x || 0.3,
        sizeY: d.y || 0.1,
        sizeZ: d.z || 0.3,
      };
    }

    // Fallback 2: model-viewer's scene.boundingBox
    if (scene.boundingBox && typeof scene.boundingBox.min?.y === 'number' && !scene.boundingBox.isEmpty?.()) {
      const bb = scene.boundingBox;
      return {
        minY: bb.min.y,
        maxY: bb.max.y,
        centerX: (bb.min.x + bb.max.x) / 2,
        centerY: (bb.min.y + bb.max.y) / 2,
        centerZ: (bb.min.z + bb.max.z) / 2,
        sizeX: bb.max.x - bb.min.x,
        sizeY: bb.max.y - bb.min.y,
        sizeZ: bb.max.z - bb.min.z,
      };
    }

    return null;
  }, []);

  // Detect and preserve the model's authored pivot/origin (Requirement 4 & 5).
  // Prioritizes authored root origin or designated pivot markers inside the hierarchy
  // over an arbitrary bounding-box center, and normalizes external offsets without
  // destroying internal transforms.
  const detectModelPivot = useCallback((mv: any, bounds: any, fallbackCenter: any): { x: number; y: number; z: number; isAuthored: boolean } => {
    if (!mv) {
      return {
        x: fallbackCenter?.x ?? bounds?.centerX ?? 0,
        y: fallbackCenter?.y ?? bounds?.centerY ?? 0,
        z: fallbackCenter?.z ?? bounds?.centerZ ?? 0,
        isAuthored: false,
      };
    }

    try {
      const modelRoot = resolveAnimTargetObject(mv, 'root');
      if (modelRoot) {
        modelRoot.updateMatrixWorld?.(true);

        // 1. Explicit authored pivot dummy or node in model hierarchy
        let authoredPivotNode: any = null;
        modelRoot.traverse?.((node: any) => {
          if (!authoredPivotNode && node !== modelRoot) {
            const name = (node.name || '').toLowerCase();
            if (name === 'pivot' || name === '__pivot__' || name === 'origin' || name === 'root_pivot' || name === 'center_pivot') {
              authoredPivotNode = node;
            }
          }
        });

        if (authoredPivotNode) {
          const wp = new THREE.Vector3();
          authoredPivotNode.getWorldPosition(wp);
          modelRoot.worldToLocal(wp);
          if (Number.isFinite(wp.x) && Number.isFinite(wp.y) && Number.isFinite(wp.z)) {
            return { x: wp.x, y: wp.y, z: wp.z, isAuthored: true };
          }
        }
      }
    } catch (err) {
      console.warn('[detectModelPivot] Warning:', err);
    }

    const cx = (fallbackCenter && Number.isFinite(fallbackCenter.x)) ? fallbackCenter.x : (bounds?.centerX ?? 0);
    const cy = (fallbackCenter && Number.isFinite(fallbackCenter.y)) ? fallbackCenter.y : (bounds?.centerY ?? 0);
    const cz = (fallbackCenter && Number.isFinite(fallbackCenter.z)) ? fallbackCenter.z : (bounds?.centerZ ?? 0);
    return { x: cx, y: cy, z: cz, isAuthored: false };
  }, []);

  // 3D Ground Grid rendered directly in the Three.js scene with depthTest=true.
  // Positioned at the base of the product model so the model is always above the grid.
  const gridRetryRef = useRef(0);
  const gridShownRef = useRef(false);
  /** Eases a three.js material's opacity to `to`, repainting as it goes. */
  const fadeGridMaterial = useCallback((mv: any, material: any, to: number, ms: number, done?: () => void) => {
    if (!material) { done?.(); return; }
    if (material.__smFade) cancelAnimationFrame(material.__smFade);
    const from = material.opacity;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      material.opacity = from + (to - from) * e;
      queueModelViewerRender(mv);
      if (k < 1) material.__smFade = requestAnimationFrame(step);
      else { material.__smFade = 0; done?.(); }
    };
    material.__smFade = requestAnimationFrame(step);
  }, []);
  const updateSceneGridRef = useRef<(() => void) | null>(null);
  const updateSceneGrid = useCallback(() => {
    const mv = mvRef.current;
    if (!mv) return;
    const scene = getModelScene(mv) || getThreeScene(mv);
    if (!scene) return;

    let existingGrid: any = null;
    scene.traverse?.((obj: any) => {
      if (obj.name === '__supermajor_3d_grid__') {
        existingGrid = obj;
      }
    });

    const b = config.ar.dims;
    if (!isGridVisible) {
      gridRef.current = null;
      gridReachRef.current = 0;
      const wasShown = gridShownRef.current;
      gridShownRef.current = false;
      if (existingGrid) {
        const removeGrid = () => {
          if (existingGrid.parent) {
            existingGrid.parent.remove(existingGrid);
          }
          try {
            existingGrid.geometry?.dispose?.();
            existingGrid.material?.dispose?.();
          } catch {}
          queueModelViewerRender(mv);
        };
        // Fades out when the ground plane is switched off; goes at once otherwise.
        if (wasShown && existingGrid.material && !existingGrid.material.__smLeaving) {
          existingGrid.material.__smLeaving = true;
          fadeGridMaterial(mv, existingGrid.material, 0, 300, removeGrid);
        } else if (!existingGrid.material?.__smLeaving) {
          removeGrid();
        }
      }
      return;
    }

    const bounds = getModelSceneBounds(mv);
    if (!bounds && !b) {
      if (existingGrid && existingGrid.parent) {
        existingGrid.parent.remove(existingGrid);
        try {
          existingGrid.geometry?.dispose?.();
          existingGrid.material?.dispose?.();
        } catch {}
        gridRef.current = null;
        queueModelViewerRender(mv);
      }
      return;
    }

    if (existingGrid) {
      if (existingGrid.parent) {
        existingGrid.parent.remove(existingGrid);
      }
      try {
        existingGrid.geometry?.dispose?.();
        existingGrid.material?.dispose?.();
      } catch {}
    }

    const groundY = bounds != null ? bounds.minY : (b ? b.minY : 0);
    const sizeX = bounds != null ? bounds.sizeX : (b ? b.x : 0.3);
    const sizeZ = bounds != null ? bounds.sizeZ : (b ? b.z : 0.3);
    const maxModelDim = Math.max(sizeX, sizeZ);
    const step = maxModelDim > 0 ? Math.max(0.05, Math.round((maxModelDim / 4) * 20) / 20) : 0.2;
    const halfDivisions = 8;
    const half = halfDivisions * step;
    const yOffset = (config.scene.groundOffset || 0) * 0.005;
    // Ground plane placed at or slightly beneath the model base so the model is always strictly above grid
    // model-viewer moves the model's group (scene.target) to set the camera target,
    // so the grid lives in that group: panning then moves model and grid together,
    // exactly like moving the camera. Bounds are in world space; convert them.
    const holder = scene.target && typeof scene.target.add === 'function' ? scene.target : scene;
    holder.updateWorldMatrix?.(true, true);
    // Measure the model's base directly in the holder's own space. The model
    // sits inside the holder, so this doesn't depend on where the camera target
    // has moved the holder. (Converting world bounds back could use a stale
    // holder position right after a reload with a saved camera, which put the
    // grid through the middle of the model.)
    const localBox = new THREE.Box3();
    // While exploded the grid stays sized and placed for the assembled model.
    const assembled = holder !== scene ? assembledModelBox(mv) : null;
    if (assembled) {
      localBox.copy(assembled.local);
    } else if (holder !== scene) {
      const toHolder = new THREE.Matrix4().copy(holder.matrixWorld).invert();
      const rel = new THREE.Matrix4();
      const tmp = new THREE.Box3();
      holder.traverse?.((obj: any) => {
        if (!obj.isMesh || obj === existingGrid || obj.name === '__supermajor_3d_grid__' || isNonModelMesh(obj)) return;
        const geo = obj.geometry;
        if (!geo) return;
        if (!geo.boundingBox) geo.computeBoundingBox?.();
        if (!geo.boundingBox || geo.boundingBox.isEmpty()) return;
        rel.multiplyMatrices(toHolder, obj.matrixWorld);
        tmp.copy(geo.boundingBox).applyMatrix4(rel);
        if (Number.isFinite(tmp.min.y)) localBox.union(tmp);
      });
    }
    // Right after load the model may not be inside the holder yet; the grid
    // would then be placed from stale world bounds (through the model's middle).
    // Try again shortly; nothing else rebuilds the grid after a reload with a
    // saved camera, such as a version preview.
    if (holder !== scene && localBox.isEmpty() && gridRetryRef.current < 20) {
      gridRetryRef.current += 1;
      window.setTimeout(() => updateSceneGridRef.current?.(), 100);
    } else if (!localBox.isEmpty()) {
      gridRetryRef.current = 0;
    }
    const base = !localBox.isEmpty()
      ? { x: (localBox.min.x + localBox.max.x) / 2, y: localBox.min.y, z: (localBox.min.z + localBox.max.z) / 2 }
      : bounds != null && holder !== scene
      ? holder.worldToLocal(new THREE.Vector3(bounds.centerX, groundY, bounds.centerZ))
      : { x: bounds != null ? bounds.centerX : ((b as any)?.centerX ?? 0), y: groundY, z: bounds != null ? bounds.centerZ : ((b as any)?.centerZ ?? 0) };
    // The gap below the model must scale with it: a fixed 0.5mm gap is invisible
    // (and so z-fights/flickers against the shadow plane) on a building- or
    // stadium-sized environment model, while staying the same tiny 0.5mm it
    // always was for ordinary small product models.
    const gridEpsilon = Math.max(maxModelDim * 0.001, 0.0005);
    const y = base.y - gridEpsilon + yOffset;
    // The pivot is in model coordinates, the same as the holder's.
    const p = holder !== scene ? modelPivotRef.current : null;
    const cx = (p && Number.isFinite(p.x)) ? p.x : base.x;
    const cz = (p && Number.isFinite(p.z)) ? p.z : base.z;

    const positions: number[] = [];
    for (let i = -halfDivisions; i <= halfDivisions; i++) {
      const k = i * step;
      positions.push(cx + k, y, cz - half, cx + k, y, cz + half);
      positions.push(cx - half, y, cz + k, cx + half, y, cz + k);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

    const isDark = config.scene.mode === 'dark';
    const mat = new THREE.LineBasicMaterial({
      color: isDark ? 0xffffff : 0x555555,
      transparent: true,
      opacity: isDark ? 0.35 : 0.52,
      depthTest: true,
      depthWrite: false,
    });

    const grid = new THREE.LineSegments(geom, mat);
    // Fades in when the ground plane is switched on; rebuilds of a visible grid don't flicker.
    const fadeIn = !gridShownRef.current;
    gridShownRef.current = true;
    if (fadeIn) {
      const targetOpacity = mat.opacity;
      mat.opacity = 0;
      fadeGridMaterial(mv, mat, targetOpacity, 350);
    }
    grid.name = '__supermajor_3d_grid__';
    (grid as any).__supermajor_3d_grid__ = true;
    grid.userData.noHit = true;
    grid.renderOrder = -1;
    gridRef.current = grid;
    (mv as any).__supermajor_3d_grid = grid;
    (mv as any).__setGridTemporarilyHidden = (hidden: boolean) => {
      if (gridRef.current) {
        gridRef.current.visible = !hidden;
      }
    };
    holder.add(grid);
    gridReachRef.current = half * Math.SQRT2 + maxModelDim;
    // A panned camera target sits away from the grid centre, so add that offset.
    keepGridInsideFarPlane(mv, () => {
      const reach = gridReachRef.current;
      const t = panCurrentTargetRef.current;
      const c = modelPivotRef.current;
      if (reach <= 0 || !t || !c) return reach;
      return reach + Math.hypot(t.x - c.x, t.y - c.y, t.z - c.z);
    });

    queueModelViewerRender(mv);
  }, [config.ar.dims, config.scene.groundOffset, config.scene.mode, isGridVisible, getModelSceneBounds, fadeGridMaterial]);

  updateSceneGridRef.current = updateSceneGrid;
  useEffect(() => {
    updateSceneGrid();
  }, [updateSceneGrid]);

  const drawOverlayRafRef = useRef<number | null>(null);
  const dimsGroupRef = useRef<THREE.Group | null>(null);

  const performDrawOverlay = useCallback(() => {
    const ovl = ovlRef.current;
    if (!ovl) return;
    if (isPreviewMode) {
      if (dimsGroupRef.current) dimsGroupRef.current.visible = false;
      ovl.innerHTML = '';
      return;
    }
    const c = getCamera();
    if (!c || c.W <= 0 || c.H <= 0) return;

    ovl.setAttribute('viewBox', `0 0 ${c.W} ${c.H}`);
    const isDark = config.scene.mode === 'dark';
    const ink = isDark ? '#FFFFFF' : '#333333';
    const b = config.ar.dims;
    const bounds = getModelSceneBounds(mvRef.current);

    // Read the exact ground grid plane Y from the Three.js scene if present,
    // ensuring the overlay dimensions and origin axes align flush with the grid level.
    let gridLevel: number | null = null;
    const mv = mvRef.current;
    const scene = mv ? (getModelScene(mv) || getThreeScene(mv)) : null;
    if (scene) {
      scene.traverse?.((obj: any) => {
        if (obj.name === '__supermajor_3d_grid__' && obj.geometry?.attributes?.position) {
          // The grid sits in the model's group; the overlay works in world space.
          obj.updateMatrixWorld?.(true);
          const pos = obj.geometry.attributes.position;
          gridLevel = obj.localToWorld(new THREE.Vector3(pos.getX(0), pos.getY(0), pos.getZ(0))).y;
        }
      });
    }

    const yOffset = (config.scene.groundOffset || 0) * 0.005;
    const baseGroundY = (bounds != null ? bounds.minY : (b ? b.minY : 0)) + yOffset;
    const effectiveGroundY = gridLevel !== null ? gridLevel : baseGroundY;

    const p = modelPivotRef.current;
    const cx = bounds != null ? bounds.centerX : ((p && Number.isFinite(p.x)) ? p.x : ((b as any)?.centerX ?? 0));
    const cz = bounds != null ? bounds.centerZ : ((p && Number.isFinite(p.z)) ? p.z : ((b as any)?.centerZ ?? 0));
    const sizeX = bounds != null ? bounds.sizeX : (b ? b.x : 0.3);
    const sizeY = bounds != null ? bounds.sizeY : (b ? b.y : 0.1);
    const sizeZ = bounds != null ? bounds.sizeZ : (b ? b.z : 0.3);
    let svgContent = '';

    // Note: The ground grid is rendered natively in 3D (updateSceneGrid) with depthTest=true
    // so it is properly occluded by solid models and never paints over the product.

    // 3D Interactive Origin Axis Gizmo (Matching Image 2)
    if (scene) {
      if (overlayToggles.axis && (b || bounds)) {
        const L = Math.max(0.12, Math.min(0.28, Math.max(sizeX, sizeY, sizeZ) * 0.22));
        if (!gizmoInstanceRef.current || Math.abs(gizmoInstanceRef.current.size - L) > 0.02) {
          if (gizmoInstanceRef.current) {
            gizmoInstanceRef.current.dispose();
          }
          gizmoInstanceRef.current = createOriginAxisGizmo(L);
        }
        const gizmo = gizmoInstanceRef.current;
        if (gizmo.group.parent !== scene) {
          scene.add(gizmo.group);
        }
        gizmo.group.visible = true;
        const posX = cx + gizmoOffsetRef.current.x;
        const posY = effectiveGroundY + gizmoOffsetRef.current.y;
        const posZ = cz + gizmoOffsetRef.current.z;
        gizmo.updatePosition({ x: posX, y: posY, z: posZ });
      } else if (gizmoInstanceRef.current) {
        gizmoInstanceRef.current.group.visible = false;
      }
    }

    if (overlayToggles.dims && (b || bounds)) {
      const pad = Math.max(sizeX, sizeY, sizeZ) * 0.16;
      const x0 = cx - sizeX / 2;
      const x1 = cx + sizeX / 2;
      const y0 = effectiveGroundY;
      const y1 = effectiveGroundY + sizeY;
      const z0 = cz - sizeZ / 2;
      const z1 = cz + sizeZ / 2;
      const mm = (v: number) => Math.round(v * 1000) + ' mm';

      // Fixed 3D dimension lines rendered in Three.js with depthTest=true inside
      // scene.target (the model's pan group) so panning moves them with the model.
      if (scene) {
        const holder = (scene as any).target && typeof (scene as any).target.add === 'function' ? (scene as any).target : scene;
        holder.updateMatrixWorld?.(true);
        const localCenter =
          holder !== scene
            ? holder.worldToLocal(new THREE.Vector3(cx, y0, cz))
            : new THREE.Vector3(cx, y0, cz);
        const lx0 = localCenter.x - sizeX / 2;
        const lx1 = localCenter.x + sizeX / 2;
        const ly0 = localCenter.y;
        const ly1 = localCenter.y + sizeY;
        const lz0 = localCenter.z - sizeZ / 2;
        const lz1 = localCenter.z + sizeZ / 2;

        if (!dimsGroupRef.current) {
          const grp = new THREE.Group();
          grp.name = '__supermajor_3d_dims_helper__';
          grp.userData.noHit = true;
          dimsGroupRef.current = grp;
        }
        const grp = dimsGroupRef.current;
        if (grp.parent !== holder) {
          holder.add(grp);
        }
        while (grp.children.length > 0) {
          const child: any = grp.children[0];
          grp.remove(child);
          child.geometry?.dispose?.();
          child.material?.dispose?.();
        }

        const mainPositions = [
          lx0, ly0, lz0 - pad * 0.7, lx1, ly0, lz0 - pad * 0.7,
          lx1 + pad * 0.7, ly0, lz1, lx1 + pad * 0.7, ly1, lz1,
          lx0 - pad * 0.7, ly0, lz0, lx0 - pad * 0.7, ly0, lz1,
        ];
        const extPositions = [
          lx0, ly0, lz0, lx0, ly0, lz0 - pad,
          lx1, ly0, lz0, lx1, ly0, lz0 - pad,
          lx1, ly0, lz1, lx1 + pad, ly0, lz1,
          lx1, ly1, lz1, lx1 + pad, ly1, lz1,
          lx0, ly0, lz0, lx0 - pad, ly0, lz0,
          lx0, ly0, lz1, lx0 - pad, ly0, lz1,
        ];

        const lineColor = isDark ? 0xffffff : 0x333333;
        const mainGeom = new THREE.BufferGeometry();
        mainGeom.setAttribute('position', new THREE.Float32BufferAttribute(mainPositions, 3));
        const mainMat = new THREE.LineBasicMaterial({
          color: lineColor,
          transparent: true,
          opacity: 0.75,
          depthTest: true,
          depthWrite: false,
        });
        const mainLines = new THREE.LineSegments(mainGeom, mainMat);
        mainLines.name = '__supermajor_3d_dims_helper__';
        mainLines.userData.noHit = true;

        const extGeom = new THREE.BufferGeometry();
        extGeom.setAttribute('position', new THREE.Float32BufferAttribute(extPositions, 3));
        const extMat = new THREE.LineDashedMaterial({
          color: lineColor,
          transparent: true,
          opacity: 0.35,
          dashSize: Math.max(0.01, pad * 0.12),
          gapSize: Math.max(0.01, pad * 0.12),
          depthTest: true,
          depthWrite: false,
        });
        const extLines = new THREE.LineSegments(extGeom, extMat);
        extLines.computeLineDistances();
        extLines.name = '__supermajor_3d_dims_helper__';
        extLines.userData.noHit = true;

        grp.add(mainLines, extLines);
        grp.visible = true;
        if (mv) queueModelViewerRender(mv);
      }

      const isOccludedByModel = (pt: number[]): boolean => {
        if (!scene || !c.eye) return false;
        const origin = new THREE.Vector3(c.eye[0], c.eye[1], c.eye[2]);
        const targetPt = new THREE.Vector3(pt[0], pt[1], pt[2]);
        const dir = targetPt.clone().sub(origin);
        const dist = dir.length();
        if (dist <= 1e-4) return false;
        dir.normalize();
        const raycaster = new THREE.Raycaster(origin, dir, 0.01, dist - 0.01);
        const hits = raycaster.intersectObjects(scene.children, true);
        return hits.some((h) => {
          const o: any = h.object;
          if (!o || !o.visible || !o.isMesh) return false;
          const n = (o.name || '').toLowerCase();
          if (n.includes('grid') || n.includes('helper') || o.__supermajor_3d_grid__ || o.__isMaterialHighlight) {
            return false;
          }
          return true;
        });
      };

      const put = (pt: number[], text: string) => {
        if (isOccludedByModel(pt)) return '';
        const q = project(pt, c);
        if (!q) return '';
        return `<rect x="${q[0] - 38}" y="${q[1] - 10}" width="76" height="20" rx="4" fill="${
          isDark ? '#1A1A1A' : '#EDEDED'
        }" opacity=".92"/>
        <text x="${q[0]}" y="${q[1] + 4}" text-anchor="middle" fill="${ink}" font-family="Space Mono, monospace" font-size="12">${text}</text>`;
      };

      svgContent +=
        put([cx, y0, z0 - pad * 0.7], mm(sizeX)) +
        put([x1 + pad * 0.7, (y0 + y1) / 2, z1], mm(sizeY)) +
        put([x0 - pad * 0.7, y0, cz], mm(sizeZ));
    } else if (dimsGroupRef.current) {
      if (dimsGroupRef.current.visible) {
        dimsGroupRef.current.visible = false;
        if (mv) queueModelViewerRender(mv);
      }
    }

    // Animation gizmo: colored axis triad at the target object's world origin
    // so the user can see what "Move / Rotate / Scale" is acting on.
    const gizmo = animEditRef.current;
    if (gizmo && gizmo.mode !== 'none') {
      const mv = mvRef.current;
      const obj = mv ? resolveAnimTargetObject(mv, gizmo.nodeId) : null;
      if (obj) {
        obj.updateWorldMatrix?.(true, false);
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        const L = b ? Math.max(b.x, b.y, b.z) * 0.6 : 0.5;
        const g = [wp.x, wp.y, wp.z];
        svgContent +=
          seg(g, [g[0] + L, g[1], g[2]], c, `stroke="#C33C2C" stroke-width="2.5" opacity="0.95"`) +
          seg(g, [g[0], g[1] + L, g[2]], c, `stroke="#3E8B45" stroke-width="2.5" opacity="0.95"`) +
          seg(g, [g[0], g[1], g[2] + L], c, `stroke="#2C55E8" stroke-width="2.5" opacity="0.95"`);
      }
    }

    ovl.innerHTML = svgContent;
  }, [isPreviewMode, config.scene.mode, config.scene.groundOffset, config.ar.dims, isGridVisible, overlayToggles.axis, overlayToggles.dims, getCamera, project, seg]);

  const drawOverlay = useCallback(() => {
    if (drawOverlayRafRef.current !== null) return;
    drawOverlayRafRef.current = requestAnimationFrame(() => {
      drawOverlayRafRef.current = null;
      performDrawOverlay();
    });
  }, [performDrawOverlay]);

  useEffect(() => {
    return () => {
      if (drawOverlayRafRef.current !== null) {
        cancelAnimationFrame(drawOverlayRafRef.current);
        drawOverlayRafRef.current = null;
      }
    };
  }, []);

  // Manual drag-to-pan while the Pan tool is active. model-viewer's own built-in
  // pan gesture only triggers on a SECONDARY interaction (right-click-drag, or


  // Restore the view to the fixed default camera state:
  // position (28deg 74deg 120%), centered target, 29deg FOV, 0deg turntable.
  // Nothing else in the scene is touched, and the model is not reloaded.
  const fitCameraRafRef = useRef<number | null>(null);
  const fitEndRef = useRef<{ src: string; orbit: { theta: number; phi: number; radius: number }; target: { x: number; y: number; z: number } } | null>(null);
  const handleResetCamera = useCallback((animate: boolean = false) => {
    const mv = mvRef.current;
    if (!mv) return;
    if (fitCameraRafRef.current !== null) {
      cancelAnimationFrame(fitCameraRafRef.current);
      fitCameraRafRef.current = null;
    }
    // Where the camera is now, to glide from it.
    const startOrbit = animate ? mv.getCameraOrbit?.() : null;
    const startTarget = animate ? mv.getCameraTarget?.() : null;
    const startFov = animate ? mv.getFieldOfView?.() : null;

    // Reset pan state so pan is deactivated both in behavior and display
    setIsPanMode(false);
    setIsCtrlPanActive(false);
    setIsPanDragging(false);
    panCurrentTargetRef.current = null;

    mv.setAttribute('orientation', '0deg 0deg 0deg');
    mv.orientation = '0deg 0deg 0deg';
    const c = mv.getBoundingBoxCenter?.();
    const p = modelPivotRef.current;
    const targetStr = (c && Number.isFinite(c.y) && c.y !== 0)
      ? `${c.x}m ${c.y}m ${c.z}m`
      : ((p && Number.isFinite(p.y) && p.y !== 0)
        ? `${p.x}m ${p.y}m ${p.z}m`
        : 'auto auto auto');

    if (c && Number.isFinite(c.y) && c.y !== 0) {
      modelPivotRef.current = { x: c.x, y: c.y, z: c.z };
    }

    mv.setAttribute('camera-target', targetStr);
    mv.cameraTarget = targetStr;
    mv.setAttribute('camera-orbit', '28deg 74deg 120%');
    mv.cameraOrbit = '28deg 74deg 120%';
    mv.setAttribute('min-field-of-view', '10deg');
    mv.setAttribute('max-field-of-view', '90deg');
    mv.setAttribute('field-of-view', '29deg');
    mv.fieldOfView = '29deg';
    // When gliding, the goal is set above but not jumped to; the glide below does it.
    if (!animate && typeof mv.jumpCameraToGoal === 'function') {
      mv.jumpCameraToGoal();
    }

    const defaultSnap: CameraSnapshot = {
      orbit: '28deg 74deg 120%',
      target: targetStr,
      fov: 29,
    };
    originalCameraRef.current = defaultSnap;
    (mv as any).__originalCameraState = defaultSnap;

    // Bring the FOV slider + readout back with the camera, and reset turntable to 0 degrees.
    // Saving a setting also records the viewer's live camera, which only reaches
    // the reset view once the camera has jumped there (next frames); saved any
    // earlier, the old view would be stored and re-applied. The saved camera is
    // set to the reset view as well, since it drives the viewer's camera-orbit.
    const commit = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          onUpdateConfig((c) => ({
            ...c,
            activeViewId: undefined,
            camera: { ...(c.camera || {}), orbit: defaultSnap.orbit, target: targetStr, fov: 29 },
            scene: {
              ...c.scene,
              fov: 29,
              turntable: 0,
            },
          }))
        )
      );

    if (!animate || !startOrbit || !startTarget || typeof startFov !== 'number') {
      if (animate && typeof mv.jumpCameraToGoal === 'function') mv.jumpCameraToGoal();
      commit();
      return;
    }

    const so = { theta: startOrbit.theta, phi: startOrbit.phi, radius: startOrbit.radius };
    const st = { x: startTarget.x, y: startTarget.y, z: startTarget.z };
    const sf = startFov as number;

    const glide = (end: { orbit: { theta: number; phi: number; radius: number }; target: { x: number; y: number; z: number } }) => {
      const eo = end.orbit, et = end.target, ef = 29;
      const dTheta = Math.atan2(Math.sin(eo.theta - so.theta), Math.cos(eo.theta - so.theta)); // the short way round
      const frame = (k: number) => {
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // ease in and out
        mv.cameraOrbit = `${so.theta + dTheta * e}rad ${so.phi + (eo.phi - so.phi) * e}rad ${so.radius + (eo.radius - so.radius) * e}m`;
        mv.cameraTarget = `${st.x + (et.x - st.x) * e}m ${st.y + (et.y - st.y) * e}m ${st.z + (et.z - st.z) * e}m`;
        mv.fieldOfView = `${sf + (ef - sf) * e}deg`;
        mv.jumpCameraToGoal?.();
        queueModelViewerRender(mv);
      };
      const finish = () => {
        fitCameraRafRef.current = null;
        mv.removeEventListener('pointerdown', stop);
        mv.cameraOrbit = '28deg 74deg 120%';
        mv.cameraTarget = targetStr;
        mv.fieldOfView = '29deg';
        mv.jumpCameraToGoal?.();
        commit();
        // Remember the fitted view; the next glide needs to know where it ends.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const o = mv.getCameraOrbit?.();
          const t = mv.getCameraTarget?.();
          if (o && t) fitEndRef.current = { src: mv.src, orbit: { theta: o.theta, phi: o.phi, radius: o.radius }, target: { x: t.x, y: t.y, z: t.z } };
        }));
      };
      const stop = () => {
        if (fitCameraRafRef.current !== null) cancelAnimationFrame(fitCameraRafRef.current);
        finish();
      };
      frame(0);
      mv.addEventListener('pointerdown', stop, { once: true });
      const t0 = performance.now();
      const DURATION = 1600;
      const step = (now: number) => {
        const k = Math.min(1, Math.max(0, (now - t0) / DURATION));
        if (k < 1) {
          frame(k);
          fitCameraRafRef.current = requestAnimationFrame(step);
        } else finish();
      };
      fitCameraRafRef.current = requestAnimationFrame(step);
    };

    const known = fitEndRef.current;
    if (known && known.src === mv.src) {
      glide(known);
      return;
    }
    // First time for this model: the end view is only known after the camera has
    // been there for a frame, so go there unseen, read it, and come back.
    mv.jumpCameraToGoal?.();
    mv.style.visibility = 'hidden';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const o = mv.getCameraOrbit?.();
      const t = mv.getCameraTarget?.();
      if (!o || !t) { mv.style.visibility = ''; commit(); return; }
      const end = { src: mv.src, orbit: { theta: o.theta, phi: o.phi, radius: o.radius }, target: { x: t.x, y: t.y, z: t.z } };
      fitEndRef.current = end;
      glide(end);
      requestAnimationFrame(() => requestAnimationFrame(() => { mv.style.visibility = ''; }));
    }));
    focusedHotspotIdRef.current = null;
    setIsHotspotFocused(false);
    requestAnimationFrame(() => drawOverlay());
  }, [onUpdateConfig, drawOverlay]);

  // Field of View — dedicated effect so dragging the slider moves ONLY the
  // camera FOV, smoothly and immediately, without re-running the heavy environment / material /
  // overlay pass. The clamp is widened to 10–90° to support both telephoto and wide-angle lenses.
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    const fov = config.scene.fov || 29;
    mv.setAttribute('min-field-of-view', '10deg');
    mv.setAttribute('max-field-of-view', '90deg');
    mv.setAttribute('field-of-view', `${fov}deg`);
    mv.fieldOfView = `${fov}deg`;
    if (typeof mv.jumpCameraToGoal === 'function') {
      mv.jumpCameraToGoal();
    }
  }, [config.scene.fov]);

  // Active View camera alignment when toggled via eye icon or inspector
  useEffect(() => {
    if (!config.activeViewId) return;
    const v = config.views.find((item) => item.id === config.activeViewId);
    const mv = mvRef.current as any;
    if (mv && v?.orbit) {
      const snap = originalCameraRef.current || mv.__originalCameraState;
      if (snap?.target) {
        mv.cameraTarget = snap.target;
      }
      mv.cameraOrbit = v.orbit;
      if (typeof mv.jumpCameraToGoal === 'function') {
        mv.jumpCameraToGoal();
      }
    }
  }, [config.activeViewId, config.views]);

  // Fall back to the built-in studio light if a downloaded environment fails to load.
  const envFallbackTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (envFallbackTimerRef.current) window.clearTimeout(envFallbackTimerRef.current);
  }, []);

  // Environment Lighting & Color-Accurate Tone Mapping
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const env = ENVS.find((e) => e.id === config.scene.envId) || ENVS[0];
    const ibl = config.lights.find((l) => l.type === 'ibl');

    mv.setAttribute('tone-mapping', 'neutral');
    (mv as any).toneMapping = 'neutral';

    
    const isIblOn = ibl ? ibl.on : true;
    if (isIblOn) {
      const img = env.img && env.img !== '' ? env.img : 'neutral';
      // A photographed environment is downloaded (Poly Haven): fall back to
      // the built-in studio light if it can't be loaded.
      if (/^https?:/i.test(img) && mv.getAttribute('environment-image') !== img) {
        if (envFallbackTimerRef.current) window.clearTimeout(envFallbackTimerRef.current);
        const onEnvReady = () => {
          if (envFallbackTimerRef.current) window.clearTimeout(envFallbackTimerRef.current);
        };
        mv.addEventListener('environment-change', onEnvReady, { once: true });
        envFallbackTimerRef.current = window.setTimeout(() => {
          mv.removeEventListener('environment-change', onEnvReady);
          if (mv.getAttribute('environment-image') !== img) return;
          mv.setAttribute('environment-image', 'neutral');
          mv.environmentImage = 'neutral';
          showToast(`Couldn't load "${env.n}". Using the built-in studio light for now.`);
        }, 20000);
      }
      mv.setAttribute('environment-image', img);
      const effectiveExp = (config.scene.exposure || DEFAULT_EXPOSURE) * (env.ev || 1) * autoExposureScale;
      mv.setAttribute('exposure', effectiveExp.toString());
      mv.environmentImage = img;
      mv.exposure = effectiveExp;
    } else {
      // Light turned OFF via eye icon: remove environment HDR and minimize exposure
      mv.removeAttribute('environment-image');
      mv.setAttribute('exposure', '0.04');
      mv.environmentImage = null;
      mv.exposure = 0.04;
    }
  }, [config.scene.envId, config.scene.exposure, config.lights, autoExposureScale]);

  // Shadow & Ground Offset adjustment
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const env = ENVS.find((e) => e.id === config.scene.envId) || ENVS[0];
    const sh = config.lights.find((l) => l.type === 'shadow');
    const isShadowOn = sh ? sh.on : true;
    const shadowColorHex = sh?.color || config.scene.shadowColor || '#000000';

    const baseIntensity = config.scene.shadowIntensity ?? 1.0;
    const rawIntensity = config.scene.shadow && isShadowOn
      ? (env.sh ? env.sh * 0.72 * baseIntensity : 0.72 * baseIntensity)
      : 0;
    const nextIntensity = Number(Math.min(Math.max(rawIntensity, 0), 2.0).toFixed(2));
    const nextSoftness = Number((config.scene.softness ?? 0.9).toFixed(2));

    if (mv.shadowIntensity !== nextIntensity) {
      mv.shadowIntensity = nextIntensity;
    }
    if (mv.shadowSoftness !== nextSoftness) {
      mv.shadowSoftness = nextSoftness;
    }

    const applyColor = () => applyShadowColor(mv, shadowColorHex);
    applyColor();
    const rafId = requestAnimationFrame(applyColor);
    mv.addEventListener('load', applyColor);

    return () => {
      cancelAnimationFrame(rafId);
      mv.removeEventListener('load', applyColor);
    };
  }, [
    config.scene.shadow,
    config.scene.shadowIntensity,
    config.scene.softness,
    config.scene.shadowColor,
    config.scene.envId,
    config.lights,
    getModelViewerThreePipeline,
  ]);

  // Synchronize custom Three.js lights (Point, Spot, Directional, Rectangle)
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const selectedLightId = selectedTarget.t === 'light' ? selectedTarget.id : undefined;

    const syncLights = () => {
      applyCustomLightsToScene(mv, config.lights, selectedLightId);
    };

    if (mv.modelIsVisible || mv.loaded) {
      syncLights();
    } else {
      mv.addEventListener('load', syncLights, { once: true });
    }

    return () => {
      mv.removeEventListener('load', syncLights);
    };
  }, [config.lights, selectedTarget]);

  useEffect(() => {
    return () => {
      if (mvRef.current) {
        removeCustomLightsFromScene(mvRef.current);
      }
      if (gizmoInstanceRef.current) {
        gizmoInstanceRef.current.dispose();
        gizmoInstanceRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (gizmoInstanceRef.current) {
      gizmoInstanceRef.current.dispose();
      gizmoInstanceRef.current = null;
    }
  }, [resolvedSrc, model?.id]);

  // Apply turntable rotation strictly around the model's exact geometric pivot point.
  // The pivot point remains stationary in world space, preventing any translation, swing, or wobble.
  const applyModelTurntable = useCallback((turntableAngle: number) => {
    const mv = mvRef.current;
    if (!mv) return;

    const modelRoot = resolveAnimTargetObject(mv, 'root');
    if (!modelRoot) return;

    let base = turntableBaseTransformRef.current;
    if (!base || base.modelRoot !== modelRoot || modelRoot.parent == null) {
      modelRoot.updateMatrixWorld?.(true);
      const currPos = modelRoot.position.clone();
      const currQuat = modelRoot.quaternion.clone();

      const box = new THREE.Box3().setFromObject(modelRoot);
      const centerWorld = box.getCenter(new THREE.Vector3());
      const parent = modelRoot.parent;
      const pivotLocal = parent ? parent.worldToLocal(centerWorld.clone()) : centerWorld.clone();

      // If capturing while turntableAngle is already non-zero, invert the rotation to reconstruct the true 0° base
      const thetaCurr = ((turntableAngle || 0) * Math.PI) / 180;
      const invYAxis = new THREE.Vector3(0, 1, 0);
      const invQuat = new THREE.Quaternion().setFromAxisAngle(invYAxis, -thetaCurr);

      const currOffset = new THREE.Vector3().subVectors(currPos, pivotLocal);
      const initialOffset = currOffset.clone().applyAxisAngle(invYAxis, -thetaCurr);
      const initialPos = new THREE.Vector3().addVectors(pivotLocal, initialOffset);
      const initialQuat = invQuat.multiply(currQuat);

      base = {
        modelRoot,
        initialPos,
        initialQuat,
        pivotLocal,
        initialOffset,
      };
      turntableBaseTransformRef.current = base;
    }

    const { initialPos, initialQuat, pivotLocal, initialOffset } = base;
    const theta = ((turntableAngle || 0) * Math.PI) / 180;
    const yAxis = new THREE.Vector3(0, 1, 0);

    const rotatedOffset = initialOffset.clone().applyAxisAngle(yAxis, theta);
    modelRoot.position.addVectors(pivotLocal, rotatedOffset);
    modelRoot.position.x += gizmoOffsetRef.current.x;
    modelRoot.position.y += gizmoOffsetRef.current.y;
    modelRoot.position.z += gizmoOffsetRef.current.z;

    const rotQuat = new THREE.Quaternion().setFromAxisAngle(yAxis, theta);
    modelRoot.quaternion.copy(rotQuat).multiply(initialQuat);
    modelRoot.updateMatrixWorld?.(true);

    // Update dynamic contact shadow so it re-renders in sync with turntable rotation
    const pipeline = getModelViewerThreePipeline(mv);
    const scene = pipeline?.scene || getModelScene(mv) || getThreeScene(mv);
    const threeRenderer = pipeline?.threeRenderer;
    if (scene) {
      if (scene.shadow) {
        scene.shadow.needsUpdate = true;
      }
      if (typeof scene.queueShadowRender === 'function') {
        try {
          scene.queueShadowRender();
        } catch {}
      }
      if (typeof scene.renderShadow === 'function' && threeRenderer) {
        try {
          scene.renderShadow(threeRenderer);
        } catch {}
      } else if (scene.shadow && typeof scene.shadow.render === 'function' && threeRenderer) {
        try {
          scene.shadow.render(threeRenderer, scene);
        } catch {}
      }
    }

    queueModelViewerRender(mv);
    drawOverlay();
  }, [drawOverlay, getModelViewerThreePipeline]);

  // Camera Turntable orientation - applied strictly around model's fixed pivot point
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    // Keep model-viewer's orientation attribute neutral so it does not rotate off-center around (0,0,0)
    if (mv.getAttribute('orientation') !== '0deg 0deg 0deg') {
      mv.setAttribute('orientation', '0deg 0deg 0deg');
      mv.orientation = '0deg 0deg 0deg';
    }
    applyModelTurntable(config.scene.turntable || 0);
  }, [config.scene.turntable, applyModelTurntable]);

  // Auto-rotate
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    if (config.scene.autoRotate) {
      mv.setAttribute('auto-rotate', '');
      mv.setAttribute('auto-rotate-delay', '0');
      mv.setAttribute('rotation-per-second', '30deg');
      mv.autoRotate = true;
      mv.autoRotateDelay = 0;
    } else {
      mv.removeAttribute('auto-rotate');
      mv.autoRotate = false;
    }
  }, [config.scene.autoRotate]);

  // Orbit Limits. The camera never goes below the floor while the ground plane
  // is shown (looking up through the grid); with the ground off, Free orbit can
  // go all the way round.
  const orbitLimits = orbitLimitsFor(config.scene.limits, config.scene.ground !== false);
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;
    mv.setAttribute('max-camera-orbit', orbitLimits.max);
    mv.setAttribute('min-camera-orbit', orbitLimits.min);
    mv.maxCameraOrbit = orbitLimits.max;
    mv.minCameraOrbit = orbitLimits.min;
  }, [orbitLimits.max, orbitLimits.min]);

  // Overlay sync
  useEffect(() => {
    drawOverlay();
  }, [drawOverlay, overlayToggles, isGridVisible, config.scene.mode, config.scene.groundOffset, config.ar.dims]);

  // Preview mode deactivates pan, 3D dimensions and origin axis, and hides the
  // grid (isGridVisible is false while previewing, so the scene's own grid
  // setting is left as it is). Exiting Preview brings the overlays back as
  // they were, so the grid shows again with the model.
  const prevIsPreviewModeRef = useRef(false);
  const togglesBeforePreviewRef = useRef<typeof overlayToggles | null>(null);

  useEffect(() => {
    if (isPreviewMode && !prevIsPreviewModeRef.current) {
      prevIsPreviewModeRef.current = true;
      setIsPanMode(false);
      setIsCtrlPanActive(false);
      setIsPanDragging(false);
      panCurrentTargetRef.current = null;

      setOverlayToggles((prev) => {
        togglesBeforePreviewRef.current = prev;
        return { grid: false, dims: false, axis: false };
      });
    } else if (!isPreviewMode && prevIsPreviewModeRef.current) {
      prevIsPreviewModeRef.current = false;
      const before = togglesBeforePreviewRef.current;
      togglesBeforePreviewRef.current = null;
      if (before) setOverlayToggles(before);
    }
  }, [isPreviewMode]);

  // Synchronize hotspot positions with model-viewer's internal Hotspot objects whenever hotspots change
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv || typeof (mv as any).updateHotspot !== 'function') return;
    const visibleHotspots = getScopedHotspots(config, model.id, { includeHidden: false });
    visibleHotspots.forEach((h) => {
      try {
        (mv as any).updateHotspot({
          name: `hotspot-${h.id}`,
          position: getHotspotRenderPosition(h),
          normal: h.normal || '0m 1m 0m',
        });
      } catch {}
    });
  }, [config.hotspots, getHotspotRenderPosition, model.id]);

  const initialMaterialsRef = useRef<Map<string, { baseColorFactor: number[]; metallicFactor: number; roughnessFactor: number; alphaMode: string; texture: any }>>(new Map());

  // Apply custom PBR material modifications strictly when user has set overrides
  const applyPbrMaterials = useCallback(() => {
    const mv = mvRef.current;
    if (!mv || !mv.model?.materials) return;

    applyPbrMaterialsToViewer(mv, config.materials || [], initialMaterialsRef.current);
    normalizeModelMaterials(mv, config, initialMaterialsRef.current);
  }, [config.materials, config.scene.xray, config.scene.wireframe]);

  const activeMaterialOverride = (config.materials || []).find(
    (m) => m.name === selectedMaterialName || m.id === selectedMaterialName
  );
  const isMaterialCustomized = !!(
    activeMaterialOverride && (
      activeMaterialOverride.baseColor !== undefined ||
      activeMaterialOverride.presetName !== undefined ||
      activeMaterialOverride.textureUrl !== undefined ||
      activeMaterialOverride.roughness !== undefined ||
      activeMaterialOverride.metalness !== undefined ||
      (activeMaterialOverride.opacity !== undefined && activeMaterialOverride.opacity < 0.99) ||
      activeMaterialOverride.textureRotation !== undefined
    )
  );

  useEffect(() => {
    applyPbrMaterials();
    const mv = mvRef.current;
    if (mv && isMaterialCustomized) {
      removeMaterialHighlight(mv);
    }
  }, [applyPbrMaterials, isMaterialCustomized]);

  // Handle variant switching: reset transforms, reset materials, apply visibility, restore variant camera & animation
  const prevActiveVariantRef = useRef<string>(config.activeVariant);
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    if (prevActiveVariantRef.current !== config.activeVariant) {
      prevActiveVariantRef.current = config.activeVariant;

      // 1. Reset Three.js node transforms from previous variant animations/gizmo
      resetModelTransforms(mv);

      // 2. Pause model-viewer animation if the incoming variant is not currently playing
      if (!config.animation?.playing && mv.pause) {
        try {
          mv.pause();
        } catch {}
      }

      // 3. Reset materials cleanly back to pristine initial state, then apply incoming variant's overrides
      if (initialMaterialsRef.current && initialMaterialsRef.current.size > 0) {
        resetModelMaterialsToInitial(mv, initialMaterialsRef.current);
      }
      applyPbrMaterials();
      applyVisibility();

      // 4. Keep 3D model fixed at its pivot point across variants
      panCurrentTargetRef.current = null;
      setIsPanDragging(false);
      const p = modelPivotRef.current;
      if (p && Number.isFinite(p.y) && p.y !== 0) {
        const targetStr = `${p.x}m ${p.y}m ${p.z}m`;
        mv.setAttribute('camera-target', targetStr);
        mv.cameraTarget = targetStr;
      }
      applyModelTurntable(configRef.current.scene.turntable || 0);
      updateSceneGrid();

      queueModelViewerRender(mv);
      drawOverlay();
    }
  }, [config.activeVariant, config.variants, config.activeViewId, config.animation?.playing, applyPbrMaterials, drawOverlay, applyModelTurntable, updateSceneGrid]);

  // Focus Camera onto Selected Hotspot Point & Restore on Deselect
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    if (selectedTarget.t === 'hotspot' && selectedTarget.id) {
      // Only re-frame the camera when a *different* hotspot becomes selected —
      // not when the currently selected hotspot is repositioned by clicking.
      if (focusedHotspotIdRef.current === selectedTarget.id) return;
      const targetHotspot = config.hotspots.find((h) => h.id === selectedTarget.id);
      if (targetHotspot && targetHotspot.position) {
        focusedHotspotIdRef.current = selectedTarget.id;
        beginSmoothGlide(mv);
        const snap = originalCameraRef.current || (mv as any)?.__originalCameraState;
        if (snap?.target && snap.target !== '0m 0m 0m') {
          mv.cameraTarget = snap.target;
        } else {
          const c = mv.getBoundingBoxCenter?.();
          const p = modelPivotRef.current;
          if (c && Number.isFinite(c.y) && c.y !== 0) {
            mv.cameraTarget = `${c.x}m ${c.y}m ${c.z}m`;
          } else if (p && Number.isFinite(p.y) && p.y !== 0) {
            mv.cameraTarget = `${p.x}m ${p.y}m ${p.z}m`;
          } else {
            mv.cameraTarget = 'auto auto auto';
          }
        }

        if (targetHotspot.cameraOrbit) {
          // The author saved a custom camera view for this hotspot — use it.
          if (targetHotspot.cameraTarget) mv.cameraTarget = targetHotspot.cameraTarget;
          mv.cameraOrbit = shortestOrbit(mv, targetHotspot.cameraOrbit);
          setIsHotspotFocused(true);
          return;
        }

        // Rotate the orbit so the camera looks at the hotspot's side. Prefer
        // the outward surface normal; fall back to the position vector for
        // models exported without normals.
        const [hx, hy, hz] = parseCoordString(targetHotspot.position);
        const [nx, ny, nz] = parseCoordString(targetHotspot.normal);
        const hasNormal = nx !== 0 || ny !== 0 || nz !== 0;
        const dx = hasNormal ? nx : hx;
        const dy = hasNormal ? ny : hy;
        const dz = hasNormal ? nz : hz;

        if (dx === 0 && dy === 0 && dz === 0) {
          mv.cameraOrbit = shortestOrbit(mv, '28deg 74deg 115%');
        } else {
          const theta = Math.atan2(dx, dz) * (180 / Math.PI);
          const horiz = Math.hypot(dx, dz) || 1e-6;
          let phi = 90 - Math.atan2(dy, horiz) * (180 / Math.PI);
          phi = Math.min(Math.max(phi, 15), 90);
          mv.cameraOrbit = shortestOrbit(mv, `${theta.toFixed(1)}deg ${phi.toFixed(1)}deg 115%`);
        }
        setIsHotspotFocused(true);
        // Let model-viewer interpolate to the new pose for a smooth glide —
        // deliberately not calling jumpCameraToGoal() here.
      }
    } else if (isHotspotFocused) {
      focusedHotspotIdRef.current = null;
      beginSmoothGlide(mv);
      setIsHotspotFocused(false);
      const snap = originalCameraRef.current || (mv as any)?.__originalCameraState;
      if (snap?.target && snap.target !== '0m 0m 0m') {
        mv.cameraTarget = snap.target;
      } else {
        const c = mv.getBoundingBoxCenter?.();
        const p = modelPivotRef.current;
        if (c && Number.isFinite(c.y) && c.y !== 0) {
          mv.cameraTarget = `${c.x}m ${c.y}m ${c.z}m`;
        } else if (p && Number.isFinite(p.y) && p.y !== 0) {
          mv.cameraTarget = `${p.x}m ${p.y}m ${p.z}m`;
        } else {
          mv.cameraTarget = 'auto auto auto';
        }
      }
      mv.cameraOrbit = shortestOrbit(mv, '28deg 74deg 120%');
      // Smoothly ease back to the default framing (no jumpCameraToGoal()).
    }
  }, [selectedTarget, config.hotspots, isHotspotFocused]);



  // Handle Model Loading & Extract Sub-Meshes / Materials
  const lastHandledLoadSrcRef = useRef<string | null>(null);

  useEffect(() => {
    lastHandledLoadSrcRef.current = null;
    setAutoExposureScale(1);
    modelPivotRef.current = null;
    turntableBaseTransformRef.current = null;
    panCurrentTargetRef.current = null;
    originalCameraRef.current = null;

    const mv = mvRef.current;
    if (mv) {
      mv.setAttribute('camera-target', 'auto auto auto');
      mv.cameraTarget = 'auto auto auto';
      mv.setAttribute('camera-orbit', '28deg 74deg 120%');
      mv.cameraOrbit = '28deg 74deg 120%';
      const scene = getModelScene(mv) || getThreeScene(mv);
      if (scene) {
        let existingGrid: any = null;
        scene.traverse?.((obj: any) => {
          if (obj.name === '__supermajor_3d_grid__') {
            existingGrid = obj;
          }
        });
        if (existingGrid && existingGrid.parent) {
          existingGrid.parent.remove(existingGrid);
          try {
            existingGrid.geometry?.dispose?.();
            existingGrid.material?.dispose?.();
          } catch {}
          gridRef.current = null;
          queueModelViewerRender(mv);
        }
      }
    }
  }, [resolvedSrc, model?.id]);

  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const handleLoad = () => {
      try {
        lastHandledLoadSrcRef.current = resolvedSrc || 'loaded';
        setLoadError(null);
        setAutoExposureScale(computeAutoExposureScale(mv));
        turntableBaseTransformRef.current = null;
        panCurrentTargetRef.current = null;

        // Restore previously saved custom model position if applicable
        if (configRef.current.scene?.modelPosition) {
          gizmoOffsetRef.current = {
            x: configRef.current.scene.modelPosition.x || 0,
            y: configRef.current.scene.modelPosition.y || 0,
            z: configRef.current.scene.modelPosition.z || 0,
          };
          const modelRoot = resolveAnimTargetObject(mv, 'root');
          if (modelRoot) {
            modelRoot.position.set(
              configRef.current.scene.modelPosition.x,
              configRef.current.scene.modelPosition.y,
              configRef.current.scene.modelPosition.z
            );
            modelRoot.updateMatrixWorld?.(true);
          }
        } else {
          gizmoOffsetRef.current = { x: 0, y: 0, z: 0 };
        }

        const d = mv.getDimensions?.() || { x: 1, y: 1, z: 1 };
      const c = mv.getBoundingBoxCenter?.();
      const bounds = getModelSceneBounds(mv);
      const pivotInfo = detectModelPivot(mv, bounds, c);

      // Prioritize detected model pivot point over simple bounding box center
      const centerX = (pivotInfo && Number.isFinite(pivotInfo.x))
        ? pivotInfo.x
        : ((c && Number.isFinite(c.x)) ? c.x : 0);
      const centerY = (pivotInfo && Number.isFinite(pivotInfo.y) && pivotInfo.y !== 0)
        ? pivotInfo.y
        : ((c && Number.isFinite(c.y) && c.y !== 0) ? c.y : (bounds?.centerY ?? (d.y / 2)));
      const centerZ = (pivotInfo && Number.isFinite(pivotInfo.z))
        ? pivotInfo.z
        : ((c && Number.isFinite(c.z)) ? c.z : 0);

      const dims = {
        x: bounds?.sizeX ?? d.x,
        y: bounds?.sizeY ?? d.y,
        z: bounds?.sizeZ ?? d.z,
        minY: bounds?.minY ?? (centerY - (bounds?.sizeY ?? d.y) / 2),
        centerX: centerX,
        centerY: centerY,
        centerZ: centerZ,
      };
      modelPivotRef.current = { x: centerX, y: centerY, z: centerZ };
      const tris = Math.round((model.mb * 1048576) / 34);
      const matNames = (mv.model?.materials || []).map((m: any, idx: number) => m.name || `Material_${idx + 1}`);
      setAvailableMaterials(matNames);

      // Auto center camera target on detected fixed pivot point of the imported model/variant,
      // and apply the intended initial field of view and fixed default 28deg 74deg 120% position.
      const initFov = 29;
      mv.setAttribute('min-field-of-view', '10deg');
      mv.setAttribute('max-field-of-view', '90deg');
      mv.setAttribute('field-of-view', `${initFov}deg`);
      mv.fieldOfView = `${initFov}deg`;
      const targetStr = `${centerX}m ${centerY}m ${centerZ}m`;
      mv.setAttribute('camera-target', targetStr);
      mv.cameraTarget = targetStr;
      mv.setAttribute('camera-orbit', '28deg 74deg 120%');
      mv.cameraOrbit = '28deg 74deg 120%';
      mv.setAttribute('orientation', '0deg 0deg 0deg');
      mv.orientation = '0deg 0deg 0deg';
      if (typeof mv.updateFraming === 'function') {
        mv.updateFraming();
      }
      if (typeof mv.jumpCameraToGoal === 'function') {
        mv.jumpCameraToGoal();
      }
      // A project saved exploded opens looking down on the parts again.
      reapplyExplodeTilt(mv);

      // Note where Fit view ends for this model, so its glide can start at once.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const o = mv.getCameraOrbit?.();
        const t = mv.getCameraTarget?.();
        if (o && t && Math.abs(o.theta - (28 * Math.PI) / 180) < 1e-3 && Math.abs(o.phi - (74 * Math.PI) / 180) < 1e-3) {
          fitEndRef.current = { src: mv.src, orbit: { theta: o.theta, phi: o.phi, radius: o.radius }, target: { x: t.x, y: t.y, z: t.z } };
        }
      }));

      // Fixed default original camera pose
      const defaultSnap: CameraSnapshot = {
        orbit: '28deg 74deg 120%',
        target: targetStr,
        fov: initFov,
      };
      originalCameraRef.current = defaultSnap;
      (mv as any).__originalCameraState = defaultSnap;
      ensureOriginalCaptured();
      applyModelTurntable(configRef.current.scene.turntable || 0);

      // Snapshot initial material values for clean resets without mutating model materials
      const initialMap = new Map<string, { baseColorFactor: number[] | null; metallicFactor: number; roughnessFactor: number; alphaMode: string; texture: any }>();
      (mv.model?.materials || []).forEach((mat: any, idx: number) => {
        if (!mat || mat.isLoaded === false) return;
        try {
          // Keyed by position: several materials in one file can share a name.
          if (mat.pbrMetallicRoughness) {
            initialMap.set(initialMaterialKey(idx), {
              baseColorFactor: mat.pbrMetallicRoughness.baseColorFactor ? [...mat.pbrMetallicRoughness.baseColorFactor] : null,
              metallicFactor: mat.pbrMetallicRoughness.metallicFactor ?? 0,
              roughnessFactor: mat.pbrMetallicRoughness.roughnessFactor ?? 0.5,
              alphaMode: mat.getAlphaMode?.() || mat.alphaMode || 'OPAQUE',
              texture: mat.pbrMetallicRoughness.baseColorTexture?.texture || null,
            });
          }
        } catch {
          // Ignore unloaded variant materials safely
        }
      });
      initialMaterialsRef.current = initialMap;
      // The Materials panel reads the model's own values from here.
      (mv as any).__initialMaterials = initialMap;

      if (onAvailableMaterialsChange) {
        onAvailableMaterialsChange(matNames);
      }
      if (onMaterialGroupsChange) {
        // Model objects with the materials they use, for the Materials tree.
        // The scene graph can lag the load event, so try again briefly if empty.
        const reportGroups = (triesLeft: number) => {
          if (mvRef.current !== mv) return;
          let groups: MaterialGroup[] = [];
          try {
            groups = buildMaterialGroups(mv, matNames);
          } catch {
            groups = [];
          }
          if (!groups.length && triesLeft > 0) {
            window.setTimeout(() => reportGroups(triesLeft - 1), 400);
            return;
          }
          onMaterialGroupsChange(groups);
        };
        onMaterialGroupsChange([]);
        reportGroups(5);
      }

      setStats({ mb: model.mb, tris });

      setOverlayToggles((prev) => ({ ...prev, grid: true }));
      onUpdateConfig((prev) => ({
        ...prev,
        scene: {
          ...prev.scene,
          ground: true,
        },
        ar: { ...prev.ar, dims },
      }));

      // Extract detailed stats for the Preview Inspector (Image 3)
      let totalObjects = 0;
      let sourceGeometries = 0;
      let totalPolygons = 0;
      let texturesCount = 0;
      let drawCalls = 0;
      const seenGeometries = new Set<number>();
      const seenTextures = new Set<string>();

      const modelRoot = resolveAnimTargetObject(mv, 'root');
      if (modelRoot) {
        modelRoot.traverse?.((obj: any) => {
          totalObjects++;
          if (obj.isMesh && obj.geometry) {
            // Every mesh instance is drawn, once per material group.
            drawCalls += Math.max(obj.geometry.groups?.length || 0, 1);
            if (!seenGeometries.has(obj.geometry.id)) {
              seenGeometries.add(obj.geometry.id);
              sourceGeometries++;
              if (obj.geometry.index) {
                totalPolygons += Math.round(obj.geometry.index.count / 3);
              } else if (obj.geometry.attributes?.position) {
                totalPolygons += Math.round(obj.geometry.attributes.position.count / 3);
              }
            }
          }
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m: any) => {
              if (m.map?.id && !seenTextures.has(m.map.id)) { seenTextures.add(m.map.id); texturesCount++; }
              if (m.normalMap?.id && !seenTextures.has(m.normalMap.id)) { seenTextures.add(m.normalMap.id); texturesCount++; }
              if (m.roughnessMap?.id && !seenTextures.has(m.roughnessMap.id)) { seenTextures.add(m.roughnessMap.id); texturesCount++; }
              if (m.metalnessMap?.id && !seenTextures.has(m.metalnessMap.id)) { seenTextures.add(m.metalnessMap.id); texturesCount++; }
            });
          }
        });
      }

      const detailedStats: SceneDetailedStats = {
        totalObjects: Math.max(totalObjects, 1),
        sourceGeometries: Math.max(sourceGeometries, 1),
        polygons: totalPolygons > 0 ? totalPolygons : tris,
        textures: texturesCount,
        shadowPlaneResolution: configRef.current.scene?.shadow ? '1024 x 1024' : '512 x 512',
        textureResolution: texturesCount > 0 ? '2048 x 2048' : '1024 x 1024',
        interactions: configRef.current.hotspots?.length || 0,
        animations: mv.availableAnimations?.length || 0,
        empty: 0,
        unreferenced: 0,
      };

      // Real counts from the loaded scene (the same count the viewport shows).
      // At 'load' the scene graph can still be empty, so retry briefly; the
      // file-size estimate is only used if the scene never becomes readable.
      const loadedMaterialCount = (mv.model?.materials || []).filter((m: any) => m && m.isLoaded !== false).length;
      const countSceneGeometry = () => {
        const scene = getThreeScene(mv);
        let triangles = 0;
        let calls = 0;
        scene?.traverse?.((o: any) => {
          if (!o.isMesh || isNonModelMesh(o) || !o.geometry?.attributes?.position) return;
          const pos = o.geometry.attributes.position.count;
          triangles += Math.floor((o.geometry.index ? o.geometry.index.count : pos) / 3);
          calls += Math.max(o.geometry.groups?.length || 0, 1);
        });
        return { triangles, calls };
      };
      const reportStats = (triangles: number, calls: number) => {
        const realTris = triangles > 0 ? triangles : tris;
        setStats({ mb: model.mb, tris: realTris });
        onModelLoaded({
          mb: model.mb,
          tris: realTris,
          materials: loadedMaterialCount || matNames.length || 1,
          drawCalls: calls || drawCalls || undefined,
          dims,
          detailedStats: { ...detailedStats, polygons: triangles > 0 ? triangles : detailedStats.polygons },
        });
      };
      // Vertices, edges, textures, lines and face shapes. Heavier than the counts
      // above, so it runs a moment after the model shows.
      const readGeometry = () => {
        const scene = getThreeScene(mv);
        if (!scene) return null;
        const byGeometry = new Map<number, { input: GeometryInput }>();
        const materials = new Set<any>();
        const lines: any[] = [];
        scene.traverse?.((o: any) => {
          if (!o.isMesh || isNonModelMesh(o) || !o.geometry?.attributes?.position) return;
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => m && materials.add(m));
          const known = byGeometry.get(o.geometry.id);
          if (known) {
            known.input.instances = (known.input.instances || 1) + 1;
            return;
          }
          const attr = o.geometry.attributes.position;
          let positions: ArrayLike<number>;
          if (!attr.isInterleavedBufferAttribute && !attr.normalized && attr.itemSize === 3 && attr.array instanceof Float32Array) {
            positions = attr.array;
          } else {
            const flat = new Float32Array(attr.count * 3);
            for (let i = 0; i < attr.count; i++) {
              flat[i * 3] = attr.getX(i);
              flat[i * 3 + 1] = attr.getY(i);
              flat[i * 3 + 2] = attr.getZ(i);
            }
            positions = flat;
          }
          byGeometry.set(o.geometry.id, { input: { positions, index: o.geometry.index?.array ?? null, instances: 1 } });
        });
        // Lines of the model itself, not the grid or measuring guides around it.
        resolveAnimTargetObject(mv, 'root')?.traverse?.((o: any) => {
          if (o.isLine && o.visible !== false && o.geometry?.attributes?.position) lines.push(o);
        });
        if (byGeometry.size === 0) return null;
        const shapes = analyzeGeometries([...byGeometry.values()].map((g) => g.input));
        return { ...shapes, textures: countTextures([...materials]), lines: countLineSegments(lines) };
      };
      {
        let tries = 0;
        const run = () => {
          if (mvRef.current !== mv) return;
          let readout: ReturnType<typeof readGeometry> = null;
          try {
            readout = readGeometry();
          } catch (err) {
            console.warn('Geometry readout failed:', err);
            return;
          }
          if (readout) onGeometryStatsRef.current?.(readout);
          else if (++tries < 8) window.setTimeout(run, 400);
        };
        window.setTimeout(run, 400);
      }

      const firstCount = countSceneGeometry();
      reportStats(firstCount.triangles || totalPolygons, firstCount.calls);
      if (firstCount.triangles === 0) {
        let attempts = 0;
        const retry = () => {
          if (mvRef.current !== mv) return; // another model has loaded since
          const next = countSceneGeometry();
          if (next.triangles > 0) reportStats(next.triangles, next.calls);
          else if (++attempts < 15) window.setTimeout(retry, 200);
        };
        window.setTimeout(retry, 200);
      }

      if (mv.availableAnimations) {
        setAvailableAnimations(mv.availableAnimations);
        onAvailableAnimationsChange(mv.availableAnimations);
      }

      normalizeModelMaterials(mv, configRef.current, initialMap);
      applyPbrMaterials();
      applyVisibility();
      updateSceneGrid();
      applySharedOrbitControls(mv);
      highlightMaterialInScene(mv, selectedMaterialName);
      drawOverlay();

      // Automatically capture snapshot of model and set it to preview without grid
      // Smoothly complete the loading transition
      const elapsed = Date.now() - loadStartTimeRef.current;
      const minDisplay = 300;
      const delay = Math.max(0, minDisplay - elapsed);

      setTimeout(() => {
        setLoadingProgress(100);
        setLoadingStage('ready');
        setIsModelLoading(false);
      }, delay);

      // Automatically capture clean snapshot of loaded model and update preview lively in leftpanel
      setTimeout(async () => {
        try {
          const currentMv = mvRef.current;
          if (!currentMv || !currentMv.loaded) return;
          forceSceneRender(currentMv);
          const snapshotUrl = await captureCleanModelSnapshot(currentMv);
          if (snapshotUrl) {
            window.dispatchEvent(
              new CustomEvent('sm_live_model_snapshot', {
                detail: { modelId: model.id, snapshotUrl },
              })
            );
            if (model?.id) {
              queueThumbnail();
            }
          }
        } catch (err) {
          console.warn('[Stage] Auto-capture preview error:', err);
        }
      }, Math.max(delay + 80, 350));
    } catch (err) {
      console.warn('[Stage] Error during model load initialization:', err);
    }
  };

    let rafId: number | null = null;
    let cameraSnapshotTimer: any = null;
    const handleCameraChange = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        drawOverlay();
        if (mv.loaded) {
          ensureOriginalCaptured();
        }
      });

      clearTimeout(cameraSnapshotTimer);
      cameraSnapshotTimer = setTimeout(async () => {
        if (!mv || !mv.loaded || !model?.id) return;
        try {
          const snapshotUrl = await captureCleanModelSnapshot(mv);
          if (snapshotUrl) {
            window.dispatchEvent(
              new CustomEvent('sm_live_model_snapshot', {
                detail: { modelId: model.id, snapshotUrl },
              })
            );
            // Camera framing does not affect the saved thumbnail, so no re-render here.
          }
        } catch {}
      }, 500);
    };

    const handleProgress = (e: any) => {
      const p = Math.round((e.detail?.totalProgress || 0) * 100);
      if (Number.isFinite(p) && p >= 0) {
        setLoadingProgress(p);
        if (p >= 85) {
          setLoadingStage('preparing_scene');
        } else if (p > 0) {
          setLoadingStage('loading_model');
        }
      }
    };

    const handleError = (e: any) => {
      console.warn('3D Model load event:', e);
      const detail = e?.detail?.type ? `Failed to load 3D model (${e.detail.type})` : 'Failed to load 3D model';
      setLoadError(detail);
      setLoadingStage('error');
      setIsModelLoading(false);
    };

    mv.addEventListener('load', handleLoad);
    mv.addEventListener('progress', handleProgress);
    const currentMvSrc = (mv as any).src;
    if (mv.loaded && currentMvSrc === resolvedSrc && lastHandledLoadSrcRef.current !== (resolvedSrc || 'loaded')) {
      handleLoad();
    }
    mv.addEventListener('error', handleError);
    mv.addEventListener('camera-change', handleCameraChange);

    const resizeObserver = new ResizeObserver(() => {
      drawOverlay();
    });
    if (wellRef.current) {
      resizeObserver.observe(wellRef.current);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearTimeout(cameraSnapshotTimer);
      mv.removeEventListener('load', handleLoad);
      mv.removeEventListener('progress', handleProgress);
      mv.removeEventListener('error', handleError);
      mv.removeEventListener('camera-change', handleCameraChange);
      resizeObserver.disconnect();
    };
  }, [resolvedSrc, model.mb, model.id, onModelLoaded, onAvailableAnimationsChange, onUpdateConfig, drawOverlay, selectedMaterialName, ensureOriginalCaptured, updateModel]);

  // Apply mesh part visibility based strictly on config.hiddenParts and scene visibility (without altering materials or colors)
  const applyVisibility = useCallback(() => {
    const mv = mvRef.current;
    if (!mv) return;
    applyPartVisibility(mv, partsNotShown(config), config.scene?.visible === false);
  }, [config.hiddenParts, config.deletedMaterials, config.scene?.visible]);

  useEffect(() => {
    applyVisibility();
  }, [applyVisibility]);

  // Apply explode parts displacement
  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const hasAnimatedExplode = Boolean(
      (config.animation?.playing || selectedTarget.t === 'anim') &&
      stageActiveClipRef.current?.tracks?.some((t: any) => t.property === 'scene.explode')
    );

    const handleExplode = () => {
      if (!hasAnimatedExplode) {
        applyModelExplode(mv, config.scene.explode ?? 0);
      }
      applyVisibility();
      removeMaterialHighlight(mv);
    };

    mv.addEventListener('load', handleExplode);
    if (!hasAnimatedExplode) {
      applyModelExplode(mv, config.scene.explode ?? 0);
    }

    return () => {
      mv.removeEventListener('load', handleExplode);
    };
  }, [config.scene.explode, resolvedSrc, applyVisibility, config.animation?.playing, selectedTarget.t]);

  // When a particular material is clicked / selected in material settings:
  // 1. Move camera smoothly to that material's 3D position
  // 2. Highlight that particular part of the material for 3 seconds (clean surface glow, no borders)
  const lastMaterialSelectionNonceRef = useRef<any>(null);
  // Set when a click on the model picks a material (and moves the camera to that part).
  const clickFocusRef = useRef<{ name: string; at: number } | null>(null);

  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    if (!selectedMaterialName) {
      lastMaterialSelectionNonceRef.current = null;
      removeMaterialHighlight(mv);
      return;
    }

    const currentNonce = (selectedTarget as any)?.nonce || selectedMaterialName;
    lastMaterialSelectionNonceRef.current = currentNonce;

    const snap = originalCameraRef.current || (mv as any)?.__originalCameraState;
    const origTarget = snap?.target || (modelPivotRef.current ? `${modelPivotRef.current.x}m ${modelPivotRef.current.y}m ${modelPivotRef.current.z}m` : null);

    // Picked by clicking the part: the camera is already gliding to it. (Not
    // cleared here: the effect can run twice for one click.)
    const clicked = clickFocusRef.current;
    if (clicked && clicked.name === selectedMaterialName && performance.now() - clicked.at < 1500) {
      highlightMaterialInScene(mv, selectedMaterialName, 1500);
      return () => {
        removeMaterialHighlight(mv);
      };
    }

    // Smoothly and steadily rotate model view to face the material position, then highlight that part upon arrival
    focusCameraOnMaterial(mv, selectedMaterialName, modelPivotRef.current, origTarget, () => {
      highlightMaterialInScene(mv, selectedMaterialName, 1500);
    });

    return () => {
      removeMaterialHighlight(mv);
    };
  }, [selectedMaterialName, (selectedTarget as any)?.nonce, resolvedSrc]);

  // Universal 3D Keyframe Animation Runtime Playback Loop
  const animationRafRef = useRef<number | null>(null);
  const animTimeRef = useRef<number>(config.animation?.time || 0);
  const isPlayingRef = useRef<boolean>(config.animation?.playing || false);
  const pingPongDirectionRef = useRef<1 | -1>(1);

  // Store the active clip in a ref updated each render so the RAF loop always reads the latest
  // without putting createdClips (a new array reference on every state update) in the effect deps
  const stageActiveClipRef = useRef<any>(null);
  const stagePlaybackParamsRef = useRef<{
    markIn: number; markOut: number; speed: number; playbackType: string;
  }>({ markIn: 0, markOut: 4, speed: 1, playbackType: 'single' });

  // Run on every render (no dep array) — cheaply keeps refs in sync without triggering re-runs
  stageActiveClipRef.current = (() => {
    const animConfig = config.animation;
    if (!animConfig) return null;
    const clips = animConfig.createdClips || [];
    return clips.find(
      (c: any) => c.id === animConfig.activeClipId || c.name === animConfig.clip || c.id === animConfig.clip
    ) || clips[0] || null;
  })();

  stagePlaybackParamsRef.current = (() => {
    const animConfig = config.animation;
    const clip = stageActiveClipRef.current;
    if (!animConfig || !clip) return { markIn: 0, markOut: 4, speed: 1, playbackType: 'single' };
    const duration = clip.duration || 4;
    return {
      markIn: clip.markIn ?? animConfig.markIn ?? 0,
      markOut: clip.markOut ?? animConfig.markOut ?? duration,
      speed: animConfig.speed || clip.speed || 1,
      playbackType: clip.playbackType || animConfig.playbackType || (clip.pingPong ? 'pingpong' : clip.loop ? 'loop' : 'single'),
    };
  })();

  useEffect(() => {
    animTimeRef.current = config.animation?.time || 0;
    isPlayingRef.current = config.animation?.playing || false;
  }, [config.animation?.time, config.animation?.playing]);

  useEffect(() => {
    const mv = mvRef.current;
    if (!mv) return;

    const animConfig = config.animation;
    if (!animConfig || (!animConfig.clip && !animConfig.activeClipId)) {
      resetModelTransforms(mv);
      if (mv.pause) mv.pause();
      return;
    }

    // Imported baked animation handling
    if (animConfig.activeClipType === 'imported' && animConfig.clip) {
      if (mv.availableAnimations?.includes(animConfig.clip)) {
        mv.animationName = animConfig.clip;
        if (animConfig.playing) {
          mv.play({ repetitions: Infinity });
        } else {
          mv.pause();
        }
      }
      return;
    }

    let lastTimestamp = performance.now();
    let lastThrottledUpdate = performance.now();

    const animateLoop = (now: number) => {
      // The open timeline plays the clip itself; running a second loop here
      // would fight it over the time.
      if (isTimelineDrivingPlayback()) {
        if (isPlayingRef.current) animationRafRef.current = requestAnimationFrame(animateLoop);
        lastTimestamp = now;
        return;
      }
      const clip = stageActiveClipRef.current;
      if (!clip) {
        if (isPlayingRef.current) {
          animationRafRef.current = requestAnimationFrame(animateLoop);
        }
        return;
      }

      const { markIn, markOut, speed, playbackType } = stagePlaybackParamsRef.current;
      const deltaSec = (now - lastTimestamp) / 1000;
      lastTimestamp = now;

      if (isPlayingRef.current) {
        let nextTime = animTimeRef.current + deltaSec * speed * pingPongDirectionRef.current;

        if (pingPongDirectionRef.current === 1 && nextTime >= markOut) {
          if (playbackType === 'pingpong') {
            nextTime = markOut;
            pingPongDirectionRef.current = -1;
          } else if (playbackType === 'loop') {
            nextTime = markIn;
          } else {
            nextTime = markOut;
            isPlayingRef.current = false;
            onUpdateConfig((c) => ({
              ...c,
              animation: { ...c.animation, playing: false, time: markOut },
            }));
          }
        } else if (pingPongDirectionRef.current === -1 && nextTime <= markIn) {
          if (playbackType === 'pingpong') {
            nextTime = markIn;
            pingPongDirectionRef.current = 1;
          } else {
            nextTime = markIn;
          }
        }

        animTimeRef.current = nextTime;
        applyAnimationEvaluations(mv, clip, nextTime);

        // Throttle state update to avoid choking React scheduler \u2014 BottomTimeline owns the playhead display
        if (now - lastThrottledUpdate > 100) {
          lastThrottledUpdate = now;
          onUpdateConfig((c) => ({
            ...c,
            animation: { ...c.animation, time: Number(nextTime.toFixed(2)) },
          }));
        }

        if (isPlayingRef.current) {
          animationRafRef.current = requestAnimationFrame(animateLoop);
        }
      } else {
        applyAnimationEvaluations(mv, clip, animTimeRef.current);
      }
    };

    if (animConfig.playing) {
      lastTimestamp = performance.now();
      animationRafRef.current = requestAnimationFrame(animateLoop);
    } else {
      const clip = stageActiveClipRef.current;
      // A paused clip's pose is only shown while the Animation panel is open;
      // everywhere else (and in screenshots and exports) the model is at rest.
      if (clip && selectedTarget.t === 'anim') {
        applyAnimationEvaluations(mv, clip, animConfig.time || 0);
      } else {
        resetModelTransforms(mv);
      }
    }

    return () => {
      if (animationRafRef.current) {
        cancelAnimationFrame(animationRafRef.current);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedTarget.t,
    config.animation?.playing,
    config.animation?.activeClipId,
    config.animation?.clip,
    config.animation?.activeClipType,
    resolvedSrc,
  ]);

  // Handle ESC key to cancel hotspot placement
  useEffect(() => {
    if (!isPlacingHotspot) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancelPlacingHotspot();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlacingHotspot, onCancelPlacingHotspot]);

  // Handle 'F' key to toggle fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Handle 'H' key to toggle Pan mode and 'Escape' to exit Pan mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const next = !isPanMode;
        setIsPanMode(next);
        showToast(next ? 'Pan On' : 'Pan Off');
      } else if (e.key === 'Escape' && isPanMode) {
        setIsPanMode(false);
        showToast('Pan Off');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPanMode, showToast]);


  // 360° Video Recording Feature — Multi-Resolution. Presets, recording
  // state, and the resolution buttons themselves are owned by the parent
  // (StudioWorkspacePage) and rendered in the right panel's
  // VideoExportInspector — this component only performs the actual capture
  // when asked to via `videoRecordRequest`.

  // Stop any in-flight timers/loops if the component unmounts mid-recording.
  useEffect(() => {
    return () => {
      recordCancelRef.current = true;
      if (recordingRafRef.current !== null) {
        cancelAnimationFrame(recordingRafRef.current);
        recordingRafRef.current = null;
      }
      if (recordTickTimerRef.current !== null) clearInterval(recordTickTimerRef.current);
      if (recordStopTimerRef.current !== null) clearTimeout(recordStopTimerRef.current);
      if (countdownTimerRef.current !== null) clearInterval(countdownTimerRef.current);
    };
  }, []);



  const handleStopRecording = () => {
    if (countdownTimerRef.current !== null) {
      // Nothing has actually started recording yet — just cancel the
      // "get ready" countdown.
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
      onCountdownTick(null);
      return;
    }
    if (recordTickTimerRef.current !== null) {
      clearInterval(recordTickTimerRef.current);
      recordTickTimerRef.current = null;
    }
    if (recordStopTimerRef.current !== null) {
      clearTimeout(recordStopTimerRef.current);
      recordStopTimerRef.current = null;
    }
    recordCancelRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    onRecordingEnd();
  };

  // Draws a recorded frame onto the viewport's recording preview, fitted
  // inside it (letterboxed in the scene's background colour).
  const recordPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const drawRecordPreview = (frame: HTMLCanvasElement, bg: string) => {
    const canvas = recordPreviewRef.current;
    const well = wellRef.current;
    if (!canvas || !well || !frame.width || !frame.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(well.clientWidth * dpr));
    const h = Math.max(1, Math.round(well.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const scale = Math.min(w / frame.width, h / frame.height);
    const dw = frame.width * scale;
    const dh = frame.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(frame, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };

  const handleRecordWithPreset = async (preset: VideoPreset) => {
    const mv = mvRef.current;
    if (!mv || isRecording) return;

    const durationSeconds = Math.max(5, Math.min(20, recordDuration || 8));
    const exportFps = 30;
    const totalFrames = Math.max(1, Math.round(durationSeconds * exportFps));
    let restoreModelTransformOnFailure: (() => void) | null = null;
    let restoreRendererOnFailure: (() => void) | null = null;
    let restoreGridOnFailure: (() => void) | null = null;

    try {
      const liveCanvas: HTMLCanvasElement | null =
        mv.shadowRoot?.querySelector('canvas') || mv.querySelector('canvas');
      if (!liveCanvas) {
        showToast('Canvas stream not available for recording');
        return;
      }

      // Checking which codec this browser can encode can take a moment, so
      // it runs before the live canvas is resized for recording (the
      // viewport would show a blank or stretched frame meanwhile).
      const encoding = await pickTurntableEncoding(videoFormat, preset.width, preset.height);

      // Background fill color matching stage scene
      const getBgColor = () => {
        const c = configRef.current;
        return sceneSolidBg(c?.scene);
      };

      // Relay canvas fixed at preset resolution
      const relayCanvas = document.createElement('canvas');
      relayCanvas.width = preset.width;
      relayCanvas.height = preset.height;
      const relayCtx = relayCanvas.getContext('2d');
      if (!relayCtx) {
        showToast('Unable to prepare video canvas');
        return;
      }

      // Setup Three.js pipeline for true native resolution rendering
      const pipeline = getModelViewerThreePipeline(mv);
      let restoreRendererState = () => {};
      let camera: any = null;
      let scene: any = null;
      let threeRenderer: THREE.WebGLRenderer | null = null;
      let canvas3D: HTMLCanvasElement | null = null;

      if (pipeline && pipeline.threeRenderer && pipeline.scene) {
        scene = pipeline.scene;
        threeRenderer = pipeline.threeRenderer;
        canvas3D = pipeline.canvas3D || liveCanvas;
        camera = typeof scene.getCamera === 'function' ? scene.getCamera() : scene.camera;

        if (canvas3D && camera) {
          const origCanvasW = canvas3D.width;
          const origCanvasH = canvas3D.height;
          const origAspect = camera.aspect;
          const origSize = new THREE.Vector2();
          threeRenderer.getSize(origSize);
          const origPixelRatio = threeRenderer.getPixelRatio();
          const origToneMapping = threeRenderer.toneMapping;
          const origToneMappingExposure = threeRenderer.toneMappingExposure;
          const origAutoClear = threeRenderer.autoClear;

          restoreRendererState = () => {
            try {
              if (canvas3D) {
                canvas3D.width = origCanvasW;
                canvas3D.height = origCanvasH;
              }
              if (threeRenderer) {
                threeRenderer.setPixelRatio(origPixelRatio);
                threeRenderer.setSize(origSize.x, origSize.y, false);
                threeRenderer.setViewport(0, 0, origSize.x, origSize.y);
                threeRenderer.setScissor(0, 0, origSize.x, origSize.y);
                threeRenderer.setScissorTest(false);
                threeRenderer.toneMapping = origToneMapping;
                threeRenderer.toneMappingExposure = origToneMappingExposure;
                threeRenderer.autoClear = origAutoClear;
              }
              if (camera) {
                restoreCaptureAspect(camera, origAspect);
                camera.updateProjectionMatrix();
              }
              queueModelViewerRender(mv);
            } catch {}
          };
          restoreRendererOnFailure = restoreRendererState;

          // Configure renderer and camera for full native preset resolution
          canvas3D.width = preset.width;
          canvas3D.height = preset.height;
          threeRenderer.setSize(preset.width, preset.height, false);
          threeRenderer.setViewport(0, 0, preset.width, preset.height);
          threeRenderer.setScissor(0, 0, preset.width, preset.height);
          threeRenderer.setScissorTest(false);
          threeRenderer.setPixelRatio(1);
          threeRenderer.setRenderTarget(null);
          threeRenderer.autoClear = true;
          threeRenderer.toneMapping = scene.toneMapping ?? THREE.NeutralToneMapping;
          const exposure = typeof scene.exposure === 'number' && !Number.isNaN(scene.exposure) ? scene.exposure : DEFAULT_EXPOSURE;
          threeRenderer.toneMappingExposure = exposure * 1.3;
          setCaptureAspect(camera, preset.width / preset.height);
          camera.updateProjectionMatrix();

          // Render shadow map once up-front so it stays perfectly stable on the floor
          if (typeof scene.renderShadow === 'function') {
            try {
              scene.renderShadow(threeRenderer);
            } catch {}
          }
        }
      }

      // Hide grid and temporary highlight objects during recording
      const hiddenGridObjects: Array<{ obj: any; wasVisible: boolean }> = [];
      const threeScene = getThreeScene(mv) || scene;
      if (threeScene) {
        threeScene.traverse?.((obj: any) => {
          const name = (obj.name || '').toLowerCase();
          if (
            name === '__supermajor_3d_grid__' ||
            (obj as any).__supermajor_3d_grid__ ||
            name.includes('grid') ||
            name === '__material_highlight__' ||
            (obj as any).__isMaterialHighlight ||
            (obj as any).__isLightHelper ||
            name === '__custom_light_helper__'
          ) {
            if (obj.visible !== false) {
              hiddenGridObjects.push({ obj, wasVisible: obj.visible });
              obj.visible = false;
            }
          }
        });
      }
      const restoreGridObjects = () => {
        hiddenGridObjects.forEach(({ obj, wasVisible }) => {
          try { obj.visible = wasVisible; } catch {}
        });
      };
      restoreGridOnFailure = restoreGridObjects;

      // Snapshot model transform and calculate its exact geometric center (pivot point)
      const modelRoot = resolveAnimTargetObject(mv, 'root');
      const initialPos = modelRoot ? modelRoot.position.clone() : new THREE.Vector3();
      const initialQuat = modelRoot ? modelRoot.quaternion.clone() : new THREE.Quaternion();

      let pivotLocal = new THREE.Vector3();
      let initialOffset = new THREE.Vector3();

      if (modelRoot) {
        modelRoot.updateMatrixWorld?.(true);
        const box = new THREE.Box3().setFromObject(modelRoot);
        const centerWorld = box.getCenter(new THREE.Vector3());
        const parent = modelRoot.parent;
        pivotLocal = parent ? parent.worldToLocal(centerWorld.clone()) : centerWorld.clone();
        initialOffset.subVectors(initialPos, pivotLocal);
      }

      // Contact shadow for a turning model. model-viewer sizes the shadow to the
      // model's bounding box at its starting angle; a long model (a scooter)
      // sweeps out of that box as it turns, so the shadow gets cut off in a
      // hard-edged rectangle. model-viewer already has the fix for moving
      // models: a square shadow area as big as the model's longest side,
      // re-rendered every frame. Switch to that for the recording, and put the
      // normal shadow back afterwards.
      const shadowScene: any = [scene, threeScene, getThreeScene(mv)].find(
        (sc: any) => sc && sc.shadow && typeof sc.updateShadow === 'function' && sc.boundingBox && sc.size
      ) || null;
      if (shadowScene) {
        try {
          shadowScene.boundsAndShadowDirty = false;
          shadowScene.shadow.setScene(
            { animationNames: ['turntable'], boundingBox: shadowScene.boundingBox, size: shadowScene.size },
            shadowScene.shadowSoftness,
            'bottom'
          );
          shadowScene.shadow.needsUpdate = true;
        } catch {}
      }
      const restoreShadow = () => {
        if (!shadowScene) return;
        try {
          shadowScene.updateShadow();
          shadowScene.queueShadowRender?.();
        } catch {}
      };

      const restoreModelTransform = () => {
        restoreShadow();
        if (modelRoot) {
          modelRoot.position.copy(initialPos);
          modelRoot.quaternion.copy(initialQuat);
          modelRoot.updateMatrixWorld?.(true);
        }
        queueModelViewerRender(mv);
      };
      restoreModelTransformOnFailure = restoreModelTransform;

      // Rotate model smoothly 360° in place around its exact pivot center.
      // Model center stays completely stationary, and camera remains properly framed.
      const applyTurntableProgress = (progress: number) => {
        if (!modelRoot) return;
        const theta = progress * (2 * Math.PI);
        const yAxis = new THREE.Vector3(0, 1, 0);

        const rotatedOffset = initialOffset.clone().applyAxisAngle(yAxis, theta);
        modelRoot.position.addVectors(pivotLocal, rotatedOffset);

        const rotQuat = new THREE.Quaternion().setFromAxisAngle(yAxis, theta);
        modelRoot.quaternion.copy(rotQuat).multiply(initialQuat);
        modelRoot.updateMatrixWorld?.(true);
      };

      // Native 1:1 frame capture at preset resolution
      const captureFrame = () => {
        relayCtx.fillStyle = getBgColor();
        relayCtx.fillRect(0, 0, preset.width, preset.height);

        if (threeRenderer && scene && canvas3D && camera) {
          // Re-render contact shadow dynamically so it rotates in sync with model pose
          if (scene.shadow) {
            scene.shadow.needsUpdate = true;
          }
          if (typeof scene.queueShadowRender === 'function') {
            try {
              scene.queueShadowRender();
            } catch {}
          }
          if (typeof scene.renderShadow === 'function') {
            try {
              scene.renderShadow(threeRenderer);
            } catch {}
          } else if (scene.shadow && typeof scene.shadow.render === 'function') {
            try {
              scene.shadow.render(threeRenderer, scene);
            } catch {}
          }

          threeRenderer.setRenderTarget(null);
          threeRenderer.setViewport(0, 0, preset.width, preset.height);
          threeRenderer.setScissor(0, 0, preset.width, preset.height);
          threeRenderer.setScissorTest(false);
          setCaptureAspect(camera, preset.width / preset.height);
          camera.updateProjectionMatrix();
          threeRenderer.render(scene, camera);
          relayCtx.drawImage(canvas3D, 0, 0, preset.width, preset.height);
        } else {
          // Fallback: draw from live viewport canvas
          const sw = liveCanvas.width;
          const sh = liveCanvas.height;
          if (sw > 0 && sh > 0) {
            const srcAspect = sw / sh;
            const dstAspect = preset.width / preset.height;
            let sx = 0, sy = 0, sSW = sw, sSH = sh;
            if (srcAspect > dstAspect) {
              sSW = sh * dstAspect;
              sx = (sw - sSW) / 2;
            } else if (srcAspect < dstAspect) {
              sSH = sw / dstAspect;
              sy = (sh - sSH) / 2;
            }
            relayCtx.drawImage(liveCanvas, sx, sy, sSW, sSH, 0, 0, preset.width, preset.height);
          }
        }
        drawRecordPreview(relayCanvas, getBgColor());
      };
      // No leftover frame from an earlier recording.
      if (recordPreviewRef.current) recordPreviewRef.current.width = 0;

      const saveVideo = (blob: Blob, ext: string) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        const cleanModelName = slugify(model.name || 'model') || 'model';
        const cleanProjectName = slugify(projectName || model.pname || '');
        const baseName =
          cleanProjectName && cleanProjectName !== cleanModelName
            ? `${cleanProjectName}_${cleanModelName}`
            : cleanModelName;
        a.download = `${baseName}_${preset.key}_360_turntable.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast(`${preset.label} turntable video saved!`);
      };

      // Frame-by-frame encoding (WebCodecs) where the browser has it: every
      // frame of the turn is encoded, however long each takes to render.
      // MediaRecorder (below) records in real time and drops frames whenever
      // the encoder can't keep up, which left high-resolution videos frozen
      // or jumping; it remains the fallback for browsers without WebCodecs.
      if (encoding) {
        if (encoding.ext !== videoFormat) {
          showToast(`${videoFormat.toUpperCase()} recording isn't supported in this browser — saved as ${encoding.ext.toUpperCase()} instead.`);
        }
        recordCancelRef.current = false;
        mediaRecorderRef.current = null;
        // The preview shows the first frame as soon as recording starts.
        applyTurntableProgress(0);
        captureFrame();
        onRecordingStart(preset.label);
        setRecordingSeconds(0);
        showToast(`Recording ${durationSeconds}s 360° turntable at ${preset.label}...`);
        let result: Awaited<ReturnType<typeof encodeTurntable>>;
        try {
          result = await encodeTurntable(encoding, {
            canvas: relayCanvas,
            fps: exportFps,
            totalFrames,
            drawFrame: (i) => {
              applyTurntableProgress(i / totalFrames);
              captureFrame();
            },
            isCancelled: () => recordCancelRef.current,
            onProgress: (done) => setRecordingSeconds(Math.min(durationSeconds, Math.floor(done / exportFps))),
          });
        } finally {
          restoreModelTransform();
          restoreRendererState();
          restoreGridObjects();
        }
        // Null: stopped from the panel, which already ended the recording.
        if (result) {
          saveVideo(result.blob, result.ext);
          onRecordingEnd();
        }
        return;
      }

      // Format & codec negotiation
      const formatMimeCandidates: Record<'webm' | 'mp4', string[]> = {
        webm: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'],
        mp4: ['video/mp4;codecs=h264', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'],
      };
      const isTypeSupported = (m: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m);
      // MediaRecorder can't write MOV, so a MOV request falls back to MP4 here.
      const recorderFormat: 'webm' | 'mp4' = videoFormat === 'webm' ? 'webm' : 'mp4';
      let supportedMime = formatMimeCandidates[recorderFormat]?.find(isTypeSupported);
      let actualFormat: 'webm' | 'mp4' = recorderFormat;
      if (!supportedMime) {
        supportedMime = formatMimeCandidates.webm.find(isTypeSupported) || 'video/webm';
        actualFormat = 'webm';
      }
      if (actualFormat !== videoFormat) {
        showToast(`${videoFormat.toUpperCase()} recording isn't supported in this browser — saved as ${actualFormat.toUpperCase()} instead.`);
      }

      const captureStreamFn = relayCanvas.captureStream || (relayCanvas as any).mozCaptureStream;
      if (!captureStreamFn) {
        showToast('Canvas video capture is not supported in this browser');
        return;
      }
      const stream = captureStreamFn.call(relayCanvas, exportFps);
      const streamTrack = stream.getVideoTracks?.()[0];

      // Bitrate tailored to resolution preset for maximum fidelity
      const bitratesByPreset: Record<string, number> = {
        '144p': 1_200_000,
        '240p': 2_000_000,
        '360p': 3_000_000,
        '480p': 5_000_000,
        '720p': 10_000_000,
        '1080p': 18_000_000,
        '1440p': 24_000_000,
        '2160p': 25_000_000,
      };
      const videoBitsPerSecond =
        bitratesByPreset[preset.key] ||
        Math.min(25_000_000, Math.max(1_500_000, preset.width * preset.height * 4));

      let recorder: MediaRecorder;
      try {
        const options: MediaRecorderOptions = {};
        if (supportedMime) options.mimeType = supportedMime;
        options.videoBitsPerSecond = videoBitsPerSecond;
        recorder = new MediaRecorder(stream, options);
      } catch {
        try {
          recorder = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : undefined);
        } catch {
          recorder = new MediaRecorder(stream);
        }
      }

      recordedChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (recordingRafRef.current !== null) {
          cancelAnimationFrame(recordingRafRef.current);
          recordingRafRef.current = null;
        }
        if (recordTickTimerRef.current !== null) {
          clearInterval(recordTickTimerRef.current);
          recordTickTimerRef.current = null;
        }
        if (recordStopTimerRef.current !== null) {
          clearTimeout(recordStopTimerRef.current);
          recordStopTimerRef.current = null;
        }

        // Restore model transform, renderer, and grid state
        restoreModelTransform();
        restoreRendererState();
        restoreGridObjects();

        if (recordedChunksRef.current.length > 0) {
          const rawBlob = new Blob(recordedChunksRef.current, {
            type: actualFormat === 'mp4' ? 'video/mp4' : 'video/webm',
          });

          let finalBlob = rawBlob;
          if (actualFormat === 'webm') {
            try {
              const fixFn = typeof fixWebmDuration === 'function' ? fixWebmDuration : (fixWebmDuration as any)?.default;
              if (typeof fixFn === 'function') {
                const durationMs = Math.round(durationSeconds * 1000);
                finalBlob = await fixFn(rawBlob, durationMs, { logger: false });
              }
            } catch (err) {
              console.warn('Could not inject WebM duration metadata:', err);
              finalBlob = rawBlob;
            }
          }

          saveVideo(finalBlob, actualFormat);
        } else {
          showToast('No video frames recorded');
        }
        onRecordingEnd();
      };

      // Draw initial frame at progress 0 before starting recorder
      applyTurntableProgress(0);
      captureFrame();
      (streamTrack as any)?.requestFrame?.();

      recordCancelRef.current = false;
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      onRecordingStart(preset.label);
      setRecordingSeconds(0);

      const recordStartTime = performance.now();
      const frameIntervalMs = 1000 / exportFps;

      recordTickTimerRef.current = setInterval(() => {
        const elapsedSec = Math.floor((performance.now() - recordStartTime) / 1000);
        setRecordingSeconds(Math.min(elapsedSec, durationSeconds));
      }, 250);

      showToast(`Recording ${durationSeconds}s 360° turntable at ${preset.label}...`);

      const isDev = !!(import.meta as any).env?.DEV;
      const shouldStopLoop = () =>
        recordCancelRef.current || mediaRecorderRef.current !== recorder || (recorder.state as string) === 'inactive';

      // Clock-paced deterministic turntable frame capture loop
      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        if (shouldStopLoop()) {
          break;
        }

        const progress = frameIdx / totalFrames;
        const elapsed = progress * durationSeconds;
        const angleDeg = progress * 360;

        // Rotate model smoothly in place around its exact geometric center (pivot point)
        applyTurntableProgress(progress);

        captureFrame();
        (streamTrack as any)?.requestFrame?.();

        // Maintain precise wall-clock synchronization for exact 30 fps,
        // yielding to browser compositor and encoder thread so 4K never freezes the system.
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            const nextTargetTime = recordStartTime + (frameIdx + 1) * frameIntervalMs;
            const remainingWait = nextTargetTime - performance.now();
            setTimeout(resolve, Math.max(1, remainingWait > 0 ? remainingWait : 1));
          });
        });
      }

      if (!shouldStopLoop()) {
        const finalTargetTime = recordStartTime + durationSeconds * 1000;
        const remainingEndWait = Math.max(0, finalTargetTime - performance.now());
        if (remainingEndWait > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, remainingEndWait));
        }
        recorder.stop();
      }
    } catch (err) {
      console.warn('Record video error:', err);
      showToast('Failed to start video recording');
      restoreModelTransformOnFailure?.();
      restoreRendererOnFailure?.();
      restoreGridOnFailure?.();
      if (recordTickTimerRef.current !== null) {
        clearInterval(recordTickTimerRef.current);
        recordTickTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        onRecordingEnd();
      }
    }
  };

  // Watches for a start/stop request coming from the right panel's
  // VideoExportInspector (a sibling component that can't call into Stage
  // directly) and performs it here, where the live model-viewer canvas and
  // MediaRecorder actually live. A "start" request first runs a 3-2-1
  // countdown (so there's a moment to get the viewport framed before it's
  // recorded) and only then actually begins capturing.
  useEffect(() => {
    if (!videoRecordRequest) return;
    const req = videoRecordRequest;
    onVideoRecordRequestHandled();

    if (req.action === 'stop') {
      handleStopRecording();
      return;
    }

    if (req.action === 'start' && req.presetKey && !isRecording && countdownTimerRef.current === null) {
      const well = wellRef.current;
      const dims = videoSize(req.presetKey, req.ratio || '16:9', well?.clientWidth, well?.clientHeight);
      const preset: VideoPreset = { key: `${req.presetKey}_${(req.ratio || '16:9').replace(':', 'x')}`, label: dims.label, width: dims.width, height: dims.height };

      let secondsLeft = 3;
      onCountdownTick(secondsLeft);
      countdownTimerRef.current = setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          if (countdownTimerRef.current !== null) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          onCountdownTick(null);
          handleRecordWithPreset(preset);
        } else {
          onCountdownTick(secondsLeft);
        }
      }, 1000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRecordRequest]);

  // High-Resolution Multi-Preset 3D Viewport Screenshot Feature. Format,
  // transparency, capture-in-progress state, and the resolution buttons
  // themselves are now owned by the parent (StudioWorkspacePage) and
  // rendered in the right panel's ScreenshotInspector — this component only
  // performs the actual GPU capture when asked to via `screenshotRequest`.


  // Set at once (a state update only lands on the next render), so a second
  // click during a long capture can't start another export.
  const captureInFlightRef = useRef(false);
  const handleTakeScreenshotWithPreset = async (preset: ScreenshotPreset) => {
    const mv = mvRef.current;
    if (!mv || isCapturingScreenshot || captureInFlightRef.current) return;
    captureInFlightRef.current = true;

    onScreenshotCaptureStart(preset.name);
    // Let the "Saving…" state paint before the heavy render starts.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

    try {
      const wellEl = wellRef.current;
      const vWidth = wellEl ? wellEl.clientWidth : window.innerWidth;
      const vHeight = wellEl ? wellEl.clientHeight : window.innerHeight;
      const { width: outW, height: outH } = preset.calcSize(vWidth, vHeight);
      // Supersampling: render at up to 2× the saved size, then scale down with
      // high-quality filtering. Edges come out smooth (no jaggies) and fine
      // detail and textures stay crisp, at every size. Capped so the render
      // never goes past 8192 px on its long side.
      const SUPERSAMPLE_MAX_EDGE = 8192;
      // Small outputs get a bigger boost (up to 4×) because they are cheap to
      // render and are the ones that otherwise look jagged and soft: the aim
      // is to always render the long side at roughly 2400 px or more.
      const wantedSupersample = Math.min(4, Math.max(2, 2400 / Math.max(outW, outH)));
      const supersample = Math.max(1, Math.min(wantedSupersample, SUPERSAMPLE_MAX_EDGE / Math.max(outW, outH)));
      const targetW = Math.round(outW * supersample);
      const targetH = Math.round(outH * supersample);

      showToast(`Rendering ${preset.name} (${outW} × ${outH})...`);

      // Temporarily remove material selection highlight so it doesn't appear in the screenshot
      const highlightedMaterial =
        (selectedTarget.t === 'material' || selectedTarget.t === 'part') && selectedTarget.id
          ? selectedTarget.id
          : null;

      if (highlightedMaterial) {
        removeMaterialHighlight(mv);
      }

      // Hide grid and temporary highlight objects before taking snap
      const hiddenGridObjects: Array<{ obj: any; wasVisible: boolean }> = [];
      const threeScene = getThreeScene(mv);
      if (threeScene) {
        threeScene.traverse?.((obj: any) => {
          const name = (obj.name || '').toLowerCase();
          if (
            name === '__supermajor_3d_grid__' ||
            (obj as any).__supermajor_3d_grid__ ||
            name.includes('grid') ||
            name === '__material_highlight__' ||
            (obj as any).__isMaterialHighlight ||
            (obj as any).__isLightHelper ||
            name === '__custom_light_helper__'
          ) {
            if (obj.visible !== false) {
              hiddenGridObjects.push({ obj, wasVisible: obj.visible });
              obj.visible = false;
            }
          }
        });
      }

      let blob: Blob | null = null;
      // True once a render path has painted genuine, full-resolution pixels for
      // EVERY pixel of targetW x targetH — i.e. the file we save is honestly
      // that resolution, not a smaller render stretched up to look like it.
      let renderedAtFullResolution = false;
      // The resolution we actually end up saving. Starts at the preset's
      // target; only changed if every render path had to settle for less —
      // in that case we save (and label) the real achieved size rather than
      // silently stretching a smaller capture up to fake the requested one.
      let actualW = targetW;
      let actualH = targetH;

      const paintBackground = (bgCtx: CanvasRenderingContext2D, w: number, h: number) => {
        if (transparentScreenshot) return;
        bgCtx.fillStyle = sceneSolidBg(config.scene);
        bgCtx.fillRect(0, 0, w, h);
      };

      // The canvas we ultimately save. Sized to the full target up front; the
      // tiled/single-shot primary path paints directly onto it 1:1, so there
      // is never a stretch step in the common case.
      let finalCanvas = document.createElement('canvas');
      finalCanvas.width = targetW;
      finalCanvas.height = targetH;
      let finalCtx = finalCanvas.getContext('2d');
      if (finalCtx) paintBackground(finalCtx, targetW, targetH);

      const pipeline = getModelViewerThreePipeline(mv);

      if (finalCtx && pipeline && pipeline.threeRenderer && pipeline.scene) {
        const { scene, threeRenderer } = pipeline;
        const canvas3D = pipeline.canvas3D || mv.shadowRoot?.querySelector('canvas') || mv.querySelector('canvas');
        const camera = typeof scene.getCamera === 'function' ? scene.getCamera() : scene.camera;

        // Query GPU hardware limits for maximum render buffer size
        let maxRenderSize = 8192;
        try {
          const gl = threeRenderer.getContext();
          if (gl) {
            const maxRB = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 8192;
            const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 8192;
            const maxView = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
            const maxV = Array.isArray(maxView) ? Math.min(maxView[0], maxView[1]) : 8192;
            maxRenderSize = Math.min(maxRB, maxTex, maxV || 8192, 8192);
          }
        } catch {}
        // Once tiling is actually needed, keep each tile comfortably under the
        // hardware ceiling — some GPUs report a texture-size cap they can't
        // actually back with a full framebuffer + depth/stencil at that size.
        // (This is only the tile size, not the threshold for whether to tile
        // at all — most devices report ≥8192 and can do every preset,
        // including 8K, in a single pass with no tiling involved.)
        const tileMax = Math.max(512, Math.min(maxRenderSize, 4096));

        let renderW = targetW;
        let renderH = targetH;
        if (renderW > maxRenderSize || renderH > maxRenderSize) {
          const scale = Math.min(maxRenderSize / renderW, maxRenderSize / renderH);
          renderW = Math.round(renderW * scale);
          renderH = Math.round(renderH * scale);
        }

        // Primary: native Three.js GPU render, tiled when the requested
        // resolution exceeds a single render pass's safe size. Every preset
        // (2×, UHD, 4K, 8K, …) is rendered pixel-for-pixel at its OWN true
        // resolution — never captured smaller and stretched up — so each one
        // is genuinely, visibly sharper than the one below it, and the file
        // you get is exactly the resolution its name and the toast promise.
        if (canvas3D && camera) {
          const origCanvasW = canvas3D.width;
          const origCanvasH = canvas3D.height;
          const origAspect = camera.aspect;
          const origSize = new THREE.Vector2();
          threeRenderer.getSize(origSize);
          const origPixelRatio = threeRenderer.getPixelRatio();
          const origToneMapping = threeRenderer.toneMapping;
          const origToneMappingExposure = threeRenderer.toneMappingExposure;
          const origAutoClear = threeRenderer.autoClear;
          const hasViewOffsetApi = typeof camera.setViewOffset === 'function' && typeof camera.clearViewOffset === 'function';
          // Most devices report a limit comfortably above every preset, so
          // this is normally true and nothing below ever tiles.
          const fitsInSinglePass = targetW <= maxRenderSize && targetH <= maxRenderSize;
          // Only tile when the target genuinely exceeds what this device can
          // render in one pass AND the camera supports the off-axis
          // (setViewOffset) technique tiling relies on.
          const needsTiling = !fitsInSinglePass && hasViewOffsetApi;

          const tilesX = needsTiling ? Math.max(1, Math.ceil(targetW / tileMax)) : 1;
          const tilesY = needsTiling ? Math.max(1, Math.ceil(targetH / tileMax)) : 1;
          // When the target fits in one pass, render it at its exact size. When
          // it doesn't AND we can't tile, fall back to the hardware-safe
          // clamped size (renderW/H) — never the untiled, too-large target.
          const singleShotW = fitsInSinglePass ? targetW : renderW;
          const singleShotH = fitsInSinglePass ? targetH : renderH;

          try {
            setCaptureAspect(camera, targetW / targetH);
            threeRenderer.setPixelRatio(1);
            threeRenderer.setRenderTarget(null);
            threeRenderer.autoClear = true;
            threeRenderer.toneMapping = scene.toneMapping ?? THREE.NeutralToneMapping;
            const exposure = typeof scene.exposure === 'number' && !Number.isNaN(scene.exposure) ? scene.exposure : DEFAULT_EXPOSURE;
            threeRenderer.toneMappingExposure = exposure * 1.3;

            // Shadow maps depend on the light's own view, not the tile being
            // rendered, so a single pass up front covers every tile.
            if (typeof scene.renderShadow === 'function') {
              try {
                scene.renderShadow(threeRenderer);
              } catch {}
            }

            if (tilesX > 1 || tilesY > 1) {
              // Tiled path: one full-size render per tile, each reprojected
              // with an off-axis frustum (THREE's standard multi-tile
              // technique) so it represents exactly its slice of the full
              // targetW x targetH frame, then copied 1:1 onto finalCanvas —
              // no tile is ever scaled.
              for (let ty = 0; ty < tilesY; ty++) {
                for (let tx = 0; tx < tilesX; tx++) {
                  const tileX = tx * tileMax;
                  const tileY = ty * tileMax;
                  const tileW = Math.min(tileMax, targetW - tileX);
                  const tileH = Math.min(tileMax, targetH - tileY);

                  canvas3D.width = tileW;
                  canvas3D.height = tileH;
                  threeRenderer.setSize(tileW, tileH, false);
                  threeRenderer.setViewport(0, 0, tileW, tileH);
                  threeRenderer.setScissor(0, 0, tileW, tileH);
                  threeRenderer.setScissorTest(false);

                  camera.setViewOffset(targetW, targetH, tileX, tileY, tileW, tileH);
                  camera.updateProjectionMatrix();

                  threeRenderer.render(scene, camera);
                  finalCtx.drawImage(canvas3D, tileX, tileY);
                }
              }
              camera.clearViewOffset();
              renderedAtFullResolution = true;
            } else {
              // Single-shot path: the common case (target fits one render pass).
              canvas3D.width = singleShotW;
              canvas3D.height = singleShotH;
              threeRenderer.setSize(singleShotW, singleShotH, false);
              threeRenderer.setViewport(0, 0, singleShotW, singleShotH);
              threeRenderer.setScissor(0, 0, singleShotW, singleShotH);
              threeRenderer.setScissorTest(false);
              camera.updateProjectionMatrix();

              threeRenderer.render(scene, camera);

              if (singleShotW === targetW && singleShotH === targetH) {
                finalCtx.drawImage(canvas3D, 0, 0);
                renderedAtFullResolution = true;
              } else {
                finalCanvas = document.createElement('canvas');
                finalCanvas.width = singleShotW;
                finalCanvas.height = singleShotH;
                const newCtx = finalCanvas.getContext('2d');
                if (newCtx) {
                  paintBackground(newCtx, singleShotW, singleShotH);
                  newCtx.drawImage(canvas3D, 0, 0);
                  finalCtx = newCtx;
                }
                actualW = singleShotW;
                actualH = singleShotH;
                renderedAtFullResolution = true;
              }
            }
          } catch (renderErr) {
            console.warn('High-resolution render error, falling back:', renderErr);
          } finally {
            // Restore original canvas and camera state immediately
            canvas3D.width = origCanvasW;
            canvas3D.height = origCanvasH;
            threeRenderer.setPixelRatio(origPixelRatio);
            threeRenderer.setSize(origSize.x, origSize.y, false);
            threeRenderer.toneMapping = origToneMapping;
            threeRenderer.toneMappingExposure = origToneMappingExposure;
            threeRenderer.autoClear = origAutoClear;
            restoreCaptureAspect(camera, origAspect);
            camera.updateProjectionMatrix();
          }
        }

        // Secondary fallback: Offscreen WebGLRenderTarget render (only if the
        // primary path above didn't already paint a full-resolution result).
        if (!renderedAtFullResolution && !blob && camera) {
          let renderTarget: THREE.WebGLRenderTarget | null = null;
          const origAspect = camera.aspect;
          try {
            renderTarget = new THREE.WebGLRenderTarget(renderW, renderH, {
              type: THREE.UnsignedByteType,
              format: THREE.RGBAFormat,
              samples: 4,
            });

            setCaptureAspect(camera, renderW / renderH);
            camera.updateProjectionMatrix();

            threeRenderer.setRenderTarget(renderTarget);
            threeRenderer.setViewport(0, 0, renderW, renderH);
            threeRenderer.clear();
            threeRenderer.toneMapping = scene.toneMapping ?? THREE.NeutralToneMapping;
            const exposure = typeof scene.exposure === 'number' && !Number.isNaN(scene.exposure) ? scene.exposure : DEFAULT_EXPOSURE;
            threeRenderer.toneMappingExposure = exposure * 1.3;

            if (typeof scene.renderShadow === 'function') {
              try { scene.renderShadow(threeRenderer); } catch {}
            }

            threeRenderer.render(scene, camera);

            const pixelBuffer = new Uint8Array(renderW * renderH * 4);
            threeRenderer.readRenderTargetPixels(renderTarget, 0, 0, renderW, renderH, pixelBuffer);

            const offCanvas = document.createElement('canvas');
            offCanvas.width = renderW;
            offCanvas.height = renderH;
            const offCtx = offCanvas.getContext('2d');
            if (offCtx) {
              const imgData = offCtx.createImageData(renderW, renderH);
              const rowBytes = renderW * 4;
              for (let y = 0; y < renderH; y++) {
                const srcY = renderH - 1 - y;
                const srcOffset = srcY * rowBytes;
                const destOffset = y * rowBytes;
                imgData.data.set(pixelBuffer.subarray(srcOffset, srcOffset + rowBytes), destOffset);
              }
              offCtx.putImageData(imgData, 0, 0);
              blob = await new Promise<Blob | null>((resolve) => offCanvas.toBlob(resolve, 'image/png'));
              if (blob) {
                actualW = renderW;
                actualH = renderH;
              }
            }
          } catch (rtErr) {
            console.warn('WebGLRenderTarget render error:', rtErr);
          } finally {
            threeRenderer.setRenderTarget(null);
            restoreCaptureAspect(camera, origAspect);
            camera.updateProjectionMatrix();
            if (renderTarget) renderTarget.dispose();
          }
        }
      }

      // Tertiary fallback: model-viewer's built-in toBlob (only reached if the
      // primary path never got a chance — no direct pipeline access at all).
      if (!renderedAtFullResolution && !blob && typeof mv.toBlob === 'function') {
        try {
          blob = await mv.toBlob({ mimeType: 'image/png', idealAspect: false });
        } catch {}
      }

      // Restore grid and material highlight if suppressed
      hiddenGridObjects.forEach(({ obj, wasVisible }) => {
        obj.visible = wasVisible;
      });
      if (highlightedMaterial) {
        highlightMaterialInScene(mv, highlightedMaterial);
      }
      queueModelViewerRender(mv);

      if (!renderedAtFullResolution) {
        if (!blob) {
          showToast('Unable to capture screenshot from 3D viewport');
          return;
        }

        // A fallback path produced a capture that may be smaller than the
        // requested preset. Decode it and rebuild finalCanvas at its REAL
        // pixel size — never stretched up to fake the requested resolution —
        // so the saved file is always exactly what it claims to be.
        try {
          const img = new Image();
          const rawUrl = URL.createObjectURL(blob);
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = reject;
            img.src = rawUrl;
          });

          actualW = img.naturalWidth || actualW;
          actualH = img.naturalHeight || actualH;

          finalCanvas = document.createElement('canvas');
          finalCanvas.width = actualW;
          finalCanvas.height = actualH;
          finalCtx = finalCanvas.getContext('2d');
          if (finalCtx) {
            paintBackground(finalCtx, actualW, actualH);
            finalCtx.drawImage(img, 0, 0);
          }
          URL.revokeObjectURL(rawUrl);
        } catch (compErr) {
          console.warn('Compositing error:', compErr);
        }
      }

      if (!finalCtx) {
        showToast('Unable to process the captured screenshot');
        return;
      }

      // Scale the supersampled render down to the saved size. Halving in steps
      // (then one last exact step) keeps the downscale sharp and alias-free.
      if (supersample > 1) {
        const atFullRender = finalCanvas.width === targetW && finalCanvas.height === targetH;
        const destW = atFullRender ? outW : Math.max(1, Math.round(finalCanvas.width / supersample));
        const destH = atFullRender ? outH : Math.max(1, Math.round(finalCanvas.height / supersample));
        let src: HTMLCanvasElement = finalCanvas;
        while (src.width / 2 >= destW * 1.0001 && src.height / 2 >= destH * 1.0001) {
          const half = document.createElement('canvas');
          half.width = Math.round(src.width / 2);
          half.height = Math.round(src.height / 2);
          const hctx = half.getContext('2d');
          if (!hctx) break;
          hctx.imageSmoothingEnabled = true;
          hctx.imageSmoothingQuality = 'high';
          hctx.drawImage(src, 0, 0, half.width, half.height);
          src = half;
        }
        if (src.width !== destW || src.height !== destH) {
          const last = document.createElement('canvas');
          last.width = destW;
          last.height = destH;
          const lctx = last.getContext('2d');
          if (lctx) {
            lctx.imageSmoothingEnabled = true;
            lctx.imageSmoothingQuality = 'high';
            lctx.drawImage(src, 0, 0, destW, destH);
            src = last;
          }
        }
        finalCanvas = src;
      }

      // Encode into the user-selected output format. Every render path above
      // always produces a lossless finalCanvas first — format conversion is a
      // pure last-mile step, so it's identical across every resolution preset.
      const isJpegFormat = screenshotFormat === 'jpg';
      let outputCanvas: HTMLCanvasElement = finalCanvas;
      if (isJpegFormat && transparentScreenshot) {
        // JPEG has no alpha channel — encoding a transparent canvas straight
        // to JPEG silently turns the "transparent" pixels black. Flatten onto
        // the scene's own background color first instead, matching what an
        // opaque capture in this format would show.
        const compCanvas = document.createElement('canvas');
        compCanvas.width = finalCanvas.width;
        compCanvas.height = finalCanvas.height;
        const compCtx = compCanvas.getContext('2d');
        if (compCtx) {
          compCtx.fillStyle = sceneSolidBg(config.scene);
          compCtx.fillRect(0, 0, compCanvas.width, compCanvas.height);
          compCtx.drawImage(finalCanvas, 0, 0);
          outputCanvas = compCanvas;
        }
      }

      let finalBlob: Blob | null = null;
      let fileExt: string = screenshotFormat;
      let fellBackToPng = false;

      if (screenshotFormat === 'svg') {
        const pngDataUrl = outputCanvas.toDataURL('image/png');
        const w = outputCanvas.width;
        const h = outputCanvas.height;
        // Standalone SVG that desktop apps (Illustrator, Inkscape, Figma, file
        // previews) can open: XML declaration, and the image referenced with
        // xlink:href as well as href, since many non-browser apps only read
        // the older xlink form.
        const svgMarkup =
          `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n` +
          `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ` +
          `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n` +
          `<image x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" ` +
          `xlink:href="${pngDataUrl}" href="${pngDataUrl}"/>\n` +
          `</svg>\n`;
        finalBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      } else {
        const mimeType =
          screenshotFormat === 'webp' ? 'image/webp'
          : screenshotFormat === 'avif' ? 'image/avif'
          : isJpegFormat ? 'image/jpeg'
          : 'image/png';
        // Maximum quality for every lossy format (JPG, WEBP, AVIF). Nothing is
        // compressed harder to save space, so large snaps keep every detail and
        // the file is as big as it needs to be (often several MB). PNG is
        // lossless by nature.
        const quality = (screenshotFormat === 'webp' || screenshotFormat === 'avif' || isJpegFormat)
          ? 1
          : undefined;
        finalBlob = await new Promise<Blob | null>((resolve) => outputCanvas.toBlob(resolve, mimeType, quality));
        if (finalBlob && finalBlob.type === 'image/png' && mimeType !== 'image/png') {
          // The browser can't encode this format (e.g. AVIF in most browsers).
          fileExt = 'png';
          fellBackToPng = true;
        }
      }

      if (!finalBlob) {
        showToast('Unable to save screenshot');
        return;
      }
      blob = finalBlob;

      if (finalCanvas.width < outW - 1 || finalCanvas.height < outH - 1) {
        showToast(
          `This device couldn't render the full ${outW}×${outH} — saved at the largest size it could manage (${finalCanvas.width}×${finalCanvas.height}) instead.`
        );
      }

      const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const cleanModelName = slugify(model.name || 'model') || 'model';
      // Name the file after the project AND the model, e.g. "chair-project_dining-chair_...",
      // so screenshots of same-named models from different projects don't collide or get confused.
      const cleanProjectName = slugify(projectName || model.pname || '');
      const baseName = cleanProjectName && cleanProjectName !== cleanModelName ? `${cleanProjectName}_${cleanModelName}` : cleanModelName;
      // "<project>_<model>_screenshot.<ext>" — no resolution key, pixel
      // dimensions, or timestamp in the filename; extension matches the
      // user-selected output format.
      const filename = `${baseName}_screenshot.${fileExt}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 3000);

      showToast(
        fellBackToPng
          ? `${screenshotFormat.toUpperCase()} isn't supported in this browser — saved as PNG instead.`
          : `${preset.name} screenshot saved!`
      );
    } catch (err) {
      console.error('Screenshot capture error:', err);
      showToast('Failed to take screenshot');
    } finally {
      captureInFlightRef.current = false;
      onScreenshotCaptureEnd();
    }
  };

  // Watches for a capture request coming from the right panel's
  // ScreenshotInspector (a sibling component that can't call into Stage
  // directly) and performs it here, where the live model-viewer/Three.js
  // pipeline actually lives.
  useEffect(() => {
    if (!screenshotRequest) return;
    const sizeKey = screenshotRequest.presetKey as SnapSize;
    const ratio = screenshotRequest.ratio || 'original';
    const sizeLabel = SNAP_SIZES.find((s) => s.id === sizeKey)?.label || sizeKey;
    const preset: ScreenshotPreset = {
      key: sizeKey,
      name: ratio === 'original' ? sizeLabel : `${sizeLabel} ${ratio}`,
      badge: '',
      desc: '',
      calcSize: (vw, vh) => snapSize(sizeKey, ratio, vw, vh),
    };
    handleTakeScreenshotWithPreset(preset);
    onScreenshotRequestHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenshotRequest]);

  const handleTakeScreenshot = () => {
    // Toggle: 1st click opens the Screenshot Export panel, 2nd click (while
    // it's already showing) closes it back to the default Scene panel.
    onSelectTarget(selectedTarget.t === 'screenshot' ? { t: 'scene' } : { t: 'screenshot' });
  };

  // Right-click Context Menu State & Actions
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  // The hotspot marker the menu was opened on, if any.
  const [menuHotspotId, setMenuHotspotId] = useState<string | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [isModelHidden, setIsModelHidden] = useState(false);
  const rightClickStartPos = useRef<{ x: number; y: number } | null>(null);

  const handleDeleteModel = useCallback(() => {
    setContextMenuPos(null);
    if (onDeleteModel) {
      onDeleteModel(); // shows its own "Model deleted" message
    } else if (resolvedSrc) {
      setResolvedSrc('');
      showToast('Model deleted');
    }
  }, [resolvedSrc, onDeleteModel]);

  // A right-button press is a pan drag until released; the context menu opens
  // only for a right click that didn't move. (Some systems fire 'contextmenu'
  // on press, before any drag, so it may have to wait for the release.)
  const rightDragRef = useRef<{ x: number; y: number; moved: boolean; pending: { x: number; y: number } | null } | null>(null);
  const openContextMenuAt = useCallback((clientX: number, clientY: number) => {
    const menuWidth = 220;
    const menuHeight = 190;
    const x = Math.min(clientX, window.innerWidth - menuWidth - 16);
    const y = Math.min(clientY, window.innerHeight - menuHeight - 16);
    setContextMenuPos({ x: Math.max(12, x), y: Math.max(12, y) });
  }, []);

  const handleContextMenu = useCallback((e: React.MouseEvent | MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Right-clicked on a hotspot marker: the menu offers to delete that hotspot.
    const marker = (e.target as Element | null)?.closest?.('[slot^="hotspot-"]');
    setMenuHotspotId(marker ? marker.getAttribute('slot')!.slice('hotspot-'.length) : null);

    // Right button still held: decide on release.
    if (rightDragRef.current) {
      if (!rightDragRef.current.moved) rightDragRef.current.pending = { x: e.clientX, y: e.clientY };
      return;
    }

    // If user dragged more than 15px with right mouse button, don't open context menu
    if (rightClickStartPos.current) {
      const dist = Math.hypot(
        e.clientX - rightClickStartPos.current.x,
        e.clientY - rightClickStartPos.current.y
      );
      rightClickStartPos.current = null;
      if (dist > 15) return;
    }

    openContextMenuAt(e.clientX, e.clientY);
  }, [openContextMenuAt]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenuPos(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape') {
        setContextMenuPos(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!contextMenuPos) return;
        setContextMenuPos(null);
        // The menu has no model Delete while hotspot settings are open.
        if (selectedTarget.t === 'hotspot') return;
        handleDeleteModel();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        setIsModelHidden((prev) => !prev);
        showToast(isModelHidden ? 'All objects visible' : 'Model hidden');
      } else if (e.key === 'a' || e.key === 'A') {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        handleResetCamera(true);
        showToast('Fit to view');
      }
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenuPos, handleDeleteModel, handleResetCamera, isModelHidden, selectedTarget.t]);

  useEffect(() => {
    const well = wellRef.current;
    const mv = mvRef.current;

    const onPointerDown = (e: MouseEvent) => {
      if (e.button === 2) {
        rightClickStartPos.current = { x: e.clientX, y: e.clientY };
      }
    };

    const onContextMenuCapture = (e: MouseEvent) => {
      if (well && (well === e.target || well.contains(e.target as Node))) {
        handleContextMenu(e);
      }
    };

    well?.addEventListener('mousedown', onPointerDown, { capture: true });
    mv?.addEventListener('mousedown', onPointerDown, { capture: true });
    window.addEventListener('contextmenu', onContextMenuCapture, { capture: true });

    return () => {
      well?.removeEventListener('mousedown', onPointerDown, { capture: true } as any);
      mv?.removeEventListener('mousedown', onPointerDown, { capture: true } as any);
      window.removeEventListener('contextmenu', onContextMenuCapture, { capture: true } as any);
    };
  }, [handleContextMenu]);

  // Materials selected in the list or on the model (one, or several with Ctrl/Shift).
  const selectedMaterialsForMenu = selectedMaterialNames(selectedTarget).filter(
    (n) => n && n !== 'Default' && n !== 'Default Material'
  );

  // The hotspot the menu can delete: the marker right-clicked, else the hotspot
  // whose settings are open.
  const menuHotspotIndex = config.hotspots.findIndex(
    (h) => h.id === (menuHotspotId || (selectedTarget.t === 'hotspot' ? selectedTarget.id : ''))
  );
  const menuHotspot = menuHotspotIndex >= 0 ? config.hotspots[menuHotspotIndex] : null;
  const menuHotspotName = menuHotspot
    ? hotspotLabel(
        menuHotspot.label,
        getScopedHotspots(config, model.id, { includeHidden: true }).findIndex((h) => h.id === menuHotspot.id)
      )
    : '';

  const contextMenuItems = [
    ...(menuHotspot
      ? [
          {
            label: 'Delete hotspot',
            danger: true,
            action: () => {
              if (!window.confirm(`Delete ${menuHotspotName}?`)) return;
              onUpdateConfig((c) => ({
                ...c,
                hotspots: c.hotspots.filter((h) => h.id !== menuHotspot.id),
              }));
              if (selectedTarget.t === 'hotspot') {
                // Stay in hotspot settings: on the next hotspot, or the empty settings.
                const next = getScopedHotspots(config, model.id, { includeHidden: true }).find(
                  (h) => h.id !== menuHotspot.id
                );
                onSelectTarget({ t: 'hotspot', id: next ? next.id : 'new' });
              }
              showToast('Hotspot deleted');
            },
          },
        ]
      : []),
    // Deleting the model is not offered while hotspot settings are open.
    ...(selectedTarget.t !== 'hotspot'
      ? [
          {
            label: 'Delete',
            shortcut: 'Delete',
            danger: true,
            action: () => {
              handleDeleteModel();
            },
          },
        ]
      : []),
    { type: 'separator' as const },
    ...(selectedMaterialsForMenu.length > 0
      ? [
          {
            label: selectedMaterialsForMenu.length > 1 ? 'Show selected materials' : 'Show selected material',
            action: () => {
              // Hide every other material; Show All brings the whole model back.
              const keep = new Set(selectedMaterialsForMenu);
              const allMaterials = Array.from(
                new Set([...availableMaterials, ...(config.materials || []).map((m) => m.name)])
              );
              const others = allMaterials.filter((n) => n && !keep.has(n));
              setIsModelHidden(false);
              setHotspotsHiddenForSelection(true);
              onUpdateConfig((c) => ({
                ...c,
                hiddenParts: others,
                scene: { ...c.scene, visible: true },
              }));
              showToast(
                selectedMaterialsForMenu.length > 1
                  ? `Showing ${selectedMaterialsForMenu.length} selected materials`
                  : `Showing ${selectedMaterialsForMenu[0]} only`
              );
            },
          },
        ]
      : []),
    // Hide, Show All and Reset material are not offered while hotspot settings are open.
    ...(selectedTarget.t !== 'hotspot'
      ? [
          {
            label: 'Hide',
            shortcut: 'Ctrl + Shift + H',
            action: () => {
              setIsModelHidden(true);
              showToast('Model hidden');
            },
          },
          {
            label: 'Show All',
            action: () => {
              setIsModelHidden(false);
              setHotspotsHiddenForSelection(false);
              onUpdateConfig((c) => ({
                ...c,
                hiddenParts: [],
                scene: { ...c.scene, visible: true },
              }));
              showToast('All objects visible');
            },
          },
        ]
      : []),
    {
      label: 'Fit view',
      shortcut: 'A',
      action: () => {
        handleResetCamera(true);
        showToast('Fit to view');
      },
    },
    ...(selectedTarget.t !== 'hotspot'
      ? [
          { type: 'separator' as const },
          {
            label: 'Reset material',
            action: () => {
              try {
                if (mvRef.current) resetModelMaterialsToInitial(mvRef.current);
                onUpdateConfig((c) => ({
                  ...c,
                  activeMaterial: undefined,
                  materials: [],
                  materialSettings: [],
                }));
                showToast('Materials reset');
              } catch {}
            },
          },
        ]
      : []),
  ];

  const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const handleMouseDown = (e: React.MouseEvent) => {
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleStageClick = (e: React.MouseEvent) => {
    if (mouseDownPosRef.current) {
      const dist = Math.hypot(e.clientX - mouseDownPosRef.current.x, e.clientY - mouseDownPosRef.current.y);
      if (dist > 6) return; // Ignore drag/orbit gestures
    }

    const mv = mvRef.current;
    if (!mv) return;

    // --- Placement mode: each click drops a NEW hotspot on the clicked surface ---
    if (isPlacingHotspot) {
      const hit = resolveSurfaceHit(e.clientX, e.clientY);
      if (!hit) {
        showToast('Click directly on any surface of the 3D model');
        return;
      }

      const newHotspot: HotspotItem = {
        id: 'h_' + Date.now(),
        variantId: config.activeVariant || config.variants?.[0]?.id || 'c1',
        modelId: model.id,
        position: hit.position,
        normal: hit.normal,
        label: `Hotspot ${config.hotspots.length + 1}`,
      };

      onHotspotCreated(newHotspot);
      showToast('Hotspot placed successfully');
      return;
    }

    // A placed hotspot is locked in position: clicking the model never moves it.
    // To change a position, delete the hotspot and place a new one.

    // In hotspot settings a click on the model does not switch to material settings.
    if (selectedTarget.t === 'hotspot') return;

    // Direct mesh surface clicked -> select / toggle material
    if (!isPanMode && typeof mv.materialFromPoint === 'function') {
      try {
        const mat = materialAtPoint(mv, e.clientX, e.clientY);
        if (mat && mat.name) {
          // A locked material can't be picked on the model until it is unlocked.
          if ((config.lockedMaterials || []).includes(mat.name)) {
            showToast(`${readableName(mat.name)} is locked. Unlock it in the Materials list to select it.`);
            return;
          }
          // Glide the camera to the part that was clicked; the selection below
          // then highlights it without moving the camera again.
          const part = partAtPoint(mv, e.clientX, e.clientY);
          if (part) {
            clickFocusRef.current = { name: mat.name, at: performance.now() };
            focusCameraOnObject(mv, part);
          }
          // Ctrl/Cmd/Shift-click adds the part's material to the selection (or removes it).
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && selectedTarget.t === 'material' && selectedTarget.id) {
            const next = extendMaterialSelection(selectedTarget, mat.name, 'toggle', availableMaterials);
            if (next) {
              onSelectTarget(next);
              onUpdateConfig((c) => ({ ...c, activeMaterial: (next as any).id }));
            } else {
              onSelectTarget({ t: 'scene' });
              onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
            }
            return;
          }
          const isCurrentlyActive =
            (selectedTarget.t === 'material' || selectedTarget.t === 'part') &&
            (selectedTarget.id === mat.name || config.activeMaterial === mat.name);

          if (isCurrentlyActive) {
            const isHighlightOff = (selectedTarget as any).highlightDisabled === true;
            if (!isHighlightOff) {
              // 2nd click on same active material: turn highlight OFF!
              onSelectTarget({ t: 'material', id: mat.name, highlightDisabled: true });
            } else {
              // 3rd click: turn highlight back ON!
              onSelectTarget({ t: 'material', id: mat.name, highlightDisabled: false });
            }
          } else {
            // First click on this material: turn highlight ON!
            onSelectTarget({ t: 'material', id: mat.name, highlightDisabled: false });
            onUpdateConfig((c) => ({ ...c, activeMaterial: mat.name }));
          }
        }
      } catch {}
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    // Double-clicking on stage or model turns off material selection
    // (not in hotspot settings, which stay open).
    if (!isPlacingHotspot && !isPanMode && selectedTarget.t !== 'hotspot') {
      onSelectTarget({ t: 'scene' });
      onUpdateConfig((c) => ({ ...c, activeMaterial: undefined }));
    }
  };

  const getGizmoViewer = useCallback(() => mvRef.current, []);

  const handleSetOrbitPreset = (orbit: string) => {
    const mv = mvRef.current;
    if (mv) {
      const snap = originalCameraRef.current || (mv as any)?.__originalCameraState;
      if (snap?.target && snap.target !== '0m 0m 0m') {
        mv.cameraTarget = snap.target;
      } else {
        const c = mv.getBoundingBoxCenter?.();
        const p = modelPivotRef.current;
        if (c && Number.isFinite(c.y) && c.y !== 0) {
          mv.cameraTarget = `${c.x}m ${c.y}m ${c.z}m`;
        } else if (p && Number.isFinite(p.y) && p.y !== 0) {
          mv.cameraTarget = `${p.x}m ${p.y}m ${p.z}m`;
        } else {
          mv.cameraTarget = 'auto auto auto';
        }
      }
      mv.cameraOrbit = orbit;
      setIsHotspotFocused(false);
    }
  };

  // model-viewer only repaints when its camera / model changes. After we mutate
  // an Object3D directly (gizmo drag) we must flag its ModelScene dirty, or the
  // change never reaches the screen.
  const nudgeViewportRender = useCallback(() => {
    if (mvRef.current) refreshModelViewerShadow(mvRef.current);
  }, []);

  // Apply one pointer-drag delta (in screen pixels) to the gizmo target object.
  const applyGizmoDelta = useCallback(
    (dx: number, dy: number) => {
      const mv = mvRef.current;
      const gizmo = animEditRef.current;
      if (!mv || !gizmo || gizmo.mode === 'none') return;
      const obj = resolveAnimTargetObject(mv, gizmo.nodeId);
      if (!obj) return;

      if (gizmo.mode === 'rotate') {
        obj.rotation.y += dx * 0.0075;
        obj.rotation.x += dy * 0.0075;
      } else if (gizmo.mode === 'scale') {
        const factor = Math.exp(-dy * 0.005);
        const ns = Math.min(1000, Math.max(0.01, (obj.scale.x || 1) * factor));
        obj.scale.set(ns, ns, ns);
      } else {
        // translate — slide the object across the camera's screen plane
        const cam = getCamera();
        const orbit = mv.getCameraOrbit?.();
        const radius = orbit?.radius || 1;
        const k = cam && cam.f ? radius / cam.f : 0.002;
        if (cam) {
          obj.position.x += (cam.right[0] * dx - cam.up[0] * dy) * k;
          obj.position.y += (cam.right[1] * dx - cam.up[1] * dy) * k;
          obj.position.z += (cam.right[2] * dx - cam.up[2] * dy) * k;
        }
      }

      obj.updateMatrixWorld?.(true);
      nudgeViewportRender();
      drawOverlay();
    },
    [getCamera, nudgeViewportRender, drawOverlay]
  );

  const handleGizmoPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    gizmoDragRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleGizmoPointerMove = (e: React.PointerEvent) => {
    if (!gizmoDragRef.current) return;
    e.preventDefault();
    const dx = e.clientX - gizmoDragRef.current.x;
    const dy = e.clientY - gizmoDragRef.current.y;
    gizmoDragRef.current = { x: e.clientX, y: e.clientY };
    applyGizmoDelta(dx, dy);
  };

  const handleGizmoPointerUp = (e: React.PointerEvent) => {
    gizmoDragRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  // Repaint the axis triad when the gizmo mode / target changes.
  useEffect(() => {
    drawOverlay();
  }, [animEdit?.mode, animEdit?.nodeId, drawOverlay]);

  // Apply smooth viewport pan delta by shifting cameraTarget without rotating view
  const applyPanDelta = useCallback((dx: number, dy: number) => {
    const mv = mvRef.current;
    if (!mv) return;

    const cam = getCamera();
    const oc = mv.getCameraOrbit?.();
    const radius = oc?.radius || 1.2;
    const k = cam && cam.f && cam.f > 0 ? radius / cam.f : 0.002;

    if (!panCurrentTargetRef.current) {
      const tg = mv.getCameraTarget?.();
      const p = modelPivotRef.current;
      panCurrentTargetRef.current = {
        x: tg && Number.isFinite(tg.x) ? tg.x : p?.x || 0,
        y: tg && Number.isFinite(tg.y) ? tg.y : p?.y || 0,
        z: tg && Number.isFinite(tg.z) ? tg.z : p?.z || 0,
      };
    }

    if (cam) {
      // Direct viewport pan:
      // Dragging mouse to the right shifts camera to the left, so the model tracks the mouse rightwards.
      // Dragging mouse upwards shifts camera downwards, so the model tracks the mouse upwards.
      const deltaX = (cam.right[0] * dx - cam.up[0] * dy) * k;
      const deltaY = (cam.right[1] * dx - cam.up[1] * dy) * k;
      const deltaZ = (cam.right[2] * dx - cam.up[2] * dy) * k;

      panCurrentTargetRef.current.x -= deltaX;
      panCurrentTargetRef.current.y -= deltaY;
      panCurrentTargetRef.current.z -= deltaZ;

      const targetStr = `${panCurrentTargetRef.current.x.toFixed(4)}m ${panCurrentTargetRef.current.y.toFixed(4)}m ${panCurrentTargetRef.current.z.toFixed(4)}m`;
      mv.setAttribute('camera-target', targetStr);
      mv.cameraTarget = targetStr;
      if (typeof mv.jumpCameraToGoal === 'function') {
        mv.jumpCameraToGoal();
      }
      drawOverlay();
    }
  }, [getCamera, drawOverlay]);

  // Unified Pan Controller:
  // Handles all pan inputs (matching modelviewer.dev & Blender):
  // 1. Pan tool button active (isPanMode) -> Drag to pan
  // 2. Ctrl or Shift + drag (any button)
  // 3. Middle Mouse Button (MMB) + Drag
  // 4. Right Mouse Button (RMB) + Drag (a plain right click still opens the context menu)
  useEffect(() => {
    const well = wellRef.current;
    if (!well) return;

    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let isOverWell = false;

    const handlePointerEnter = () => {
      isOverWell = true;
    };

    const handlePointerLeave = () => {
      isOverWell = false;
      if (!isDragging) {
        setIsCtrlPanActive(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'Control' && isOverWell) {
        setIsCtrlPanActive(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        setIsCtrlPanActive(false);
      }
    };

    const handleWindowBlur = () => {
      setIsCtrlPanActive(false);
    };

    // Helper to project a 3D point to 2D screen coordinates
    const project3DToScreen = (p: THREE.Vector3, cam: THREE.Camera, width: number, height: number): THREE.Vector2 => {
      const v = p.clone().project(cam);
      return new THREE.Vector2(((v.x + 1) / 2) * width, ((-v.y + 1) / 2) * height);
    };

    const handlePointerDownCapture = (e: PointerEvent | MouseEvent) => {
      if (isPreviewMode) return;
      mouseDownPosRef.current = { x: e.clientX, y: e.clientY };

      // --- 1. Origin Axis Gizmo Drag ---
      if (overlayToggles.axis && gizmoInstanceRef.current && gizmoInstanceRef.current.group.visible) {
        const mv = mvRef.current;
        const pipeline = getModelViewerThreePipeline(mv);
        const scene = pipeline?.scene || getModelScene(mv) || getThreeScene(mv);
        const camera = scene ? (typeof scene.getCamera === 'function' ? scene.getCamera() : scene.camera) : null;

        if (mv && camera) {
          const rect = well.getBoundingClientRect();
          const mouseNdc = new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -(((e.clientY - rect.top) / rect.height) * 2 - 1)
          );
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(mouseNdc, camera);
          let hitAxis = gizmoInstanceRef.current.pickAxis(raycaster);

          // 2D screen distance fallback for 100% reliable click detection on arrows and cubes
          if (!hitAxis && camera) {
            camera.updateMatrixWorld?.(true);
            const clickPos = new THREE.Vector2(e.clientX - rect.left, e.clientY - rect.top);
            const W = rect.width;
            const H = rect.height;
            const checkAxes: GizmoAxis[] = ['y', 'x', 'z'];
            let bestDist = 32;
            let bestAxis: GizmoAxis | null = null;
            for (const ax of checkAxes) {
              const tip2d = project3DToScreen(gizmoInstanceRef.current.getAxisTipWorldPosition(ax), camera, W, H);
              const dTip = clickPos.distanceTo(tip2d);
              if (dTip < bestDist) {
                bestDist = dTip;
                bestAxis = ax;
              }
              const cube2d = project3DToScreen(gizmoInstanceRef.current.getAxisCubeWorldPosition(ax), camera, W, H);
              const dCube = clickPos.distanceTo(cube2d);
              if (dCube < bestDist) {
                bestDist = dCube;
                bestAxis = ax;
              }
            }
            if (bestAxis) {
              hitAxis = bestAxis;
            }
          }

          if (hitAxis) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            const modelRoot = resolveAnimTargetObject(mv, 'root');
            if (modelRoot) {
              const startModelPos = modelRoot.position.clone();
              const startGizmoPos = gizmoInstanceRef.current.group.position.clone();
              const startGizmoOffset = { ...gizmoOffsetRef.current };
              const startPivot = modelPivotRef.current
                ? { ...modelPivotRef.current }
                : { x: startGizmoPos.x, y: startGizmoPos.y, z: startGizmoPos.z };
              const startX = e.clientX;
              const startY = e.clientY;
              const W = rect.width;
              const H = rect.height;
              let hasMoved = false;

              gizmoInstanceRef.current.setHoveredAxis(hitAxis);

              const axisDir =
                hitAxis === 'x'
                  ? new THREE.Vector3(1, 0, 0)
                  : hitAxis === 'y'
                  ? new THREE.Vector3(0, 1, 0)
                  : new THREE.Vector3(0, 0, 1);

              const handleAxisMove = (ev: PointerEvent | MouseEvent) => {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();

                camera.updateMatrixWorld?.(true);
                const p0_2d = project3DToScreen(startGizmoPos, camera, W, H);
                const p1_2d = project3DToScreen(startGizmoPos.clone().add(axisDir), camera, W, H);
                const screenDir = new THREE.Vector2(p1_2d.x - p0_2d.x, p1_2d.y - p0_2d.y);
                const screenLen = screenDir.length();

                let deltaUnits = 0;
                if (screenLen > 10) {
                  const u = screenDir.normalize();
                  const projPx = (ev.clientX - startX) * u.x + (ev.clientY - startY) * u.y;
                  deltaUnits = projPx / screenLen;
                } else {
                  if (hitAxis === 'y') {
                    deltaUnits = -(ev.clientY - startY) * 0.005;
                  } else if (hitAxis === 'x') {
                    deltaUnits = (ev.clientX - startX) * 0.005;
                  } else {
                    deltaUnits = (ev.clientY - startY) * 0.005;
                  }
                }

                if (Math.abs(deltaUnits) > 0.0001) {
                  hasMoved = true;
                }

                modelRoot.position.copy(startModelPos);
                modelRoot.position[hitAxis] += deltaUnits;
                modelRoot.updateMatrixWorld?.(true);

                gizmoOffsetRef.current = {
                  x: startGizmoOffset.x + (hitAxis === 'x' ? deltaUnits : 0),
                  y: startGizmoOffset.y + (hitAxis === 'y' ? deltaUnits : 0),
                  z: startGizmoOffset.z + (hitAxis === 'z' ? deltaUnits : 0),
                };

                gizmoInstanceRef.current?.updatePosition({
                  x: startGizmoPos.x + (hitAxis === 'x' ? deltaUnits : 0),
                  y: startGizmoPos.y + (hitAxis === 'y' ? deltaUnits : 0),
                  z: startGizmoPos.z + (hitAxis === 'z' ? deltaUnits : 0),
                });

                if (!modelPivotRef.current) {
                  modelPivotRef.current = { ...startPivot };
                }
                modelPivotRef.current[hitAxis] = startPivot[hitAxis] + deltaUnits;

                if (scene?.shadow) {
                  scene.shadow.needsUpdate = true;
                }
                queueModelViewerRender(mv);
                drawOverlay();
              };

              const handleAxisUp = (ev: PointerEvent | MouseEvent) => {
                ev.preventDefault();
                ev.stopPropagation();
                gizmoInstanceRef.current?.setHoveredAxis(null);
                window.removeEventListener('pointermove', handleAxisMove as any, true);
                window.removeEventListener('pointerup', handleAxisUp as any, true);
                window.removeEventListener('pointercancel', handleAxisUp as any, true);
                window.removeEventListener('mousemove', handleAxisMove as any, true);
                window.removeEventListener('mouseup', handleAxisUp as any, true);

                const dragDist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
                if (!hasMoved && dragDist < 4) {
                  // Single click: nudge in respective axis direction
                  const step = 0.04;
                  modelRoot.position[hitAxis] += step;
                  modelRoot.updateMatrixWorld?.(true);
                  gizmoOffsetRef.current[hitAxis] += step;
                  if (!modelPivotRef.current) {
                    modelPivotRef.current = { ...startPivot };
                  }
                  modelPivotRef.current[hitAxis] += step;
                  gizmoInstanceRef.current?.updatePosition({
                    x: startGizmoPos.x + (hitAxis === 'x' ? step : 0),
                    y: startGizmoPos.y + (hitAxis === 'y' ? step : 0),
                    z: startGizmoPos.z + (hitAxis === 'z' ? step : 0),
                  });
                  if (scene?.shadow) {
                    scene.shadow.needsUpdate = true;
                  }
                  queueModelViewerRender(mv);
                  drawOverlay();
                }

                turntableBaseTransformRef.current = null;

                onUpdateConfig((c) => ({
                  ...c,
                  scene: {
                    ...c.scene,
                    modelPosition: {
                      x: gizmoOffsetRef.current.x,
                      y: gizmoOffsetRef.current.y,
                      z: gizmoOffsetRef.current.z,
                    },
                  },
                }));
              };

              window.addEventListener('pointermove', handleAxisMove as any, true);
              window.addEventListener('pointerup', handleAxisUp as any, true);
              window.addEventListener('pointercancel', handleAxisUp as any, true);
              window.addEventListener('mousemove', handleAxisMove as any, true);
              window.addEventListener('mouseup', handleAxisUp as any, true);
              return;
            }
          }
        }
      }

      // --- 2. Pan Drag ---
      // Pan tool, Ctrl or Shift + drag, middle-button drag, right-button drag.
      // A plain left drag orbits (model-viewer).
      if (e.button === 2) {
        rightClickStartPos.current = { x: e.clientX, y: e.clientY };
        rightDragRef.current = { x: e.clientX, y: e.clientY, moved: false, pending: null };
      }
      const isPan = isPanMode || e.ctrlKey || e.shiftKey || e.button === 1 || e.button === 2;

      if (!isPan) return;

      if (e.ctrlKey) {
        setIsCtrlPanActive(true);
      }

      // Intercept and prevent <model-viewer> from orbiting
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const mv = mvRef.current;
      if (mv) {
        const tg = mv.getCameraTarget?.();
        const p = modelPivotRef.current;
        panCurrentTargetRef.current = {
          x: tg && Number.isFinite(tg.x) ? tg.x : p?.x || 0,
          y: tg && Number.isFinite(tg.y) ? tg.y : p?.y || 0,
          z: tg && Number.isFinite(tg.z) ? tg.z : p?.z || 0,
        };
      }

      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      setIsPanDragging(true);

      const handlePointerMoveCapture = (ev: PointerEvent) => {
        if (!isDragging) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();

        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        startX = ev.clientX;
        startY = ev.clientY;
        const rd = rightDragRef.current;
        if (rd && !rd.moved && Math.hypot(ev.clientX - rd.x, ev.clientY - rd.y) > 6) rd.moved = true;
        applyPanDelta(dx, dy);
      };

      const handlePointerUpCapture = (ev: PointerEvent) => {
        const rd = rightDragRef.current;
        rightDragRef.current = null;
        if (rd && !rd.moved && rd.pending) openContextMenuAt(rd.pending.x, rd.pending.y);
        if (isDragging) {
          isDragging = false;
          setIsPanDragging(false);
          setIsCtrlPanActive(false);
          ev.preventDefault();
          ev.stopPropagation();
        }
        window.removeEventListener('pointermove', handlePointerMoveCapture, true);
        window.removeEventListener('pointerup', handlePointerUpCapture, true);
        window.removeEventListener('pointercancel', handlePointerUpCapture, true);
      };

      window.addEventListener('pointermove', handlePointerMoveCapture, true);
      window.addEventListener('pointerup', handlePointerUpCapture, true);
      window.addEventListener('pointercancel', handlePointerUpCapture, true);
    };

    const handlePointerHoverCheck = (e: PointerEvent) => {
      if (!overlayToggles.axis || !gizmoInstanceRef.current || !gizmoInstanceRef.current.group.visible) return;
      const mv = mvRef.current;
      const pipeline = getModelViewerThreePipeline(mv);
      const scene = pipeline?.scene || getModelScene(mv) || getThreeScene(mv);
      const camera = scene ? (typeof scene.getCamera === 'function' ? scene.getCamera() : scene.camera) : null;
      if (!mv || !camera) return;
      const rect = well.getBoundingClientRect();
      const mouseNdc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -(((e.clientY - rect.top) / rect.height) * 2 - 1)
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouseNdc, camera);
      let hitAxis = gizmoInstanceRef.current.pickAxis(raycaster);

      if (!hitAxis && camera) {
        camera.updateMatrixWorld?.(true);
        const clickPos = new THREE.Vector2(e.clientX - rect.left, e.clientY - rect.top);
        const W = rect.width;
        const H = rect.height;
        const checkAxes: GizmoAxis[] = ['y', 'x', 'z'];
        let bestDist = 28;
        let bestAxis: GizmoAxis | null = null;
        for (const ax of checkAxes) {
          const tip2d = project3DToScreen(gizmoInstanceRef.current.getAxisTipWorldPosition(ax), camera, W, H);
          const dTip = clickPos.distanceTo(tip2d);
          if (dTip < bestDist) {
            bestDist = dTip;
            bestAxis = ax;
          }
          const cube2d = project3DToScreen(gizmoInstanceRef.current.getAxisCubeWorldPosition(ax), camera, W, H);
          const dCube = clickPos.distanceTo(cube2d);
          if (dCube < bestDist) {
            bestDist = dCube;
            bestAxis = ax;
          }
        }
        if (bestAxis) hitAxis = bestAxis;
      }

      gizmoInstanceRef.current.setHoveredAxis(hitAxis);
      if (hitAxis) {
        well.style.cursor = 'grab';
        queueModelViewerRender(mv);
      } else if (!isPanDragging && !isPanMode && !isCtrlPanActive) {
        well.style.cursor = isPlacingHotspot ? 'crosshair' : 'default';
      }
    };

    well.addEventListener('pointerenter', handlePointerEnter);
    well.addEventListener('pointerleave', handlePointerLeave);
    well.addEventListener('pointermove', handlePointerHoverCheck);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    well.addEventListener('pointerdown', handlePointerDownCapture as any, true);
    well.addEventListener('mousedown', handlePointerDownCapture as any, true);

    return () => {
      well.removeEventListener('pointerdown', handlePointerDownCapture as any, true);
      well.removeEventListener('mousedown', handlePointerDownCapture as any, true);
      well.removeEventListener('pointerenter', handlePointerEnter);
      well.removeEventListener('pointerleave', handlePointerLeave);
      well.removeEventListener('pointermove', handlePointerHoverCheck);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [isPanMode, applyPanDelta, isModelImported, isPreviewMode, onUpdateConfig, overlayToggles.axis, getModelViewerThreePipeline, isPanDragging, isCtrlPanActive, isPlacingHotspot, drawOverlay, openContextMenuAt]);

  const toggleTool = (toolKey: 'grid' | 'dims' | 'axis' | 'wireframe' | 'xray') => {
    if (isPreviewMode) return;
    if (toolKey === 'grid') {
      if (!isModelImported) return;
      const nextGrid = !isGridVisible;
      setOverlayToggles((prev) => ({ ...prev, grid: nextGrid }));
      onUpdateConfig((c) => ({ ...c, scene: { ...c.scene, ground: nextGrid } }));
    } else if (toolKey === 'wireframe') {
      onUpdateConfig((c) => ({ ...c, scene: { ...c.scene, wireframe: !c.scene.wireframe } }));
      showToast(config.scene.wireframe ? 'Wireframe disabled' : 'Wireframe mode enabled');
    } else if (toolKey === 'xray') {
      onUpdateConfig((c) => ({ ...c, scene: { ...c.scene, xray: !c.scene.xray } }));
      showToast(config.scene.xray ? 'X-Ray disabled' : 'X-Ray mode enabled');
    } else {
      setOverlayToggles((prev) => ({ ...prev, [toolKey]: !prev[toolKey as 'dims' | 'axis'] }));
    }
  };

  // Light or dark viewport chrome (toolbar icons etc.). A gradient is judged by
  // its own colours, so a light gradient gets dark icons whatever mode was
  // left over from an earlier background.
  const isGradientBg = /gradient\(/.test(config.scene.bg || '');
  const floorLook = findFloorLook(config.scene.floorId);
  const wellIsDark = floorLook
    ? floorLook.dark
    : isGradientBg ? isGradientDark(config.scene.bg || '') : config.scene.mode === 'dark';

  return (
    <div className="stage">
      <div
        ref={wellRef}
        className={`well ${wellIsDark ? 'dark' : ''} ${isGradientBg && !wellIsDark ? 'grad' : ''} ${
          isPlacingHotspot ? 'placing' : ''
        } ${isPanMode || isCtrlPanActive ? 'panning' : ''}`}
        style={{
          ...(isPseudoFullscreen
            ? { position: 'fixed', inset: 0, zIndex: 10000, width: '100vw', height: '100dvh', borderRadius: 0 } as React.CSSProperties
            : null),
          background: config.scene.bg === 'transparent'
            ? 'repeating-conic-gradient(#f0f0f0 0% 25%, #ffffff 0% 50%) 50% / 16px 16px'
            : config.scene.bg === 'environment'
            ? (ENVS.find((e) => e.id === config.scene.envId) || ENVS[0]).b
            : isDefaultSceneBg(config.scene.bg, config.scene.bgType) && config.scene.mode !== 'dark'
            ? STUDIO_BACKDROP
            : sceneSolidBg(config.scene),
          cursor: isPanDragging ? 'grabbing' : (isPanMode || isCtrlPanActive) ? 'grab' : isPlacingHotspot ? 'crosshair' : 'default',
        }}
        onMouseDown={handleMouseDown}
        onContextMenu={handleContextMenu}
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!resolvedSrc && !isFileDragOver && Array.from(e.dataTransfer.types || []).includes('Files')) {
            setIsFileDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          // Only when the pointer leaves the stage, not when it moves between children.
          const next = e.relatedTarget as Node | null;
          if (!next || !e.currentTarget.contains(next)) setIsFileDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsFileDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (!file) return;
          if (!/\.(glb|gltf)$/i.test(file.name)) {
            const proj = projects?.find((p) => p.id === model?.pid || (projectName && p.name === projectName));
            const projectColor = proj?.tint ? ('var(--' + proj.tint + ', var(--accent, #C05621))') : 'var(--accent, #C05621)';
            showUnsupportedModal(file.name, projectColor);
            return;
          }
          if (onImportFile) {
            onImportFile(file);
          }
        }}
      >
        {resolvedSrc && <FloorStage lookId={config.scene.floorId} viewerId="mv" />}
        {!resolvedSrc && (
          <div className={`stage-empty ${isFileDragOver ? 'is-drag' : ''}`}>
            {/* A floor and soft light so the empty view reads as a 3D stage. */}
            <div className="se-glow" aria-hidden="true" />
            <div className="se-floor" aria-hidden="true">
              <div className="se-floor-grid" />
            </div>
            <div className="se-shadow" aria-hidden="true" />
            {loadError && (
              <div
                style={{
                  background: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: '#dc2626',
                  padding: '8px 16px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 500,
                  maxWidth: '420px',
                  textAlign: 'center',
                }}
              >
                {loadError}
              </div>
            )}
            {/* The whole box is the drop target and opens the file browser on click. */}
            <div
              className="se-zone"
              role="button"
              tabIndex={0}
              aria-label="Import a 3D model: drop a .glb or .gltf file, or press to browse"
              onClick={(e) => {
                e.stopPropagation();
                stageFileInputRef.current?.click();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  stageFileInputRef.current?.click();
                }
              }}
            >
              <div className="se-cube-wrap" aria-hidden="true">
                <div className="se-cube">
                  <span className="f1" /><span className="f2" /><span className="f3" />
                  <span className="f4" /><span className="f5" /><span className="f6" />
                </div>
              </div>
              <div className="se-title">
                {isFileDragOver
                  ? 'Drop to import'
                  : isEmptyVariant
                  ? `Import 3D Model for ${activeVariantObj?.label || 'this variant'}`
                  : 'Import 3D Model'}
              </div>
              <div className="se-sub">
                {isFileDragOver ? 'Release to add the model to this scene' : 'Drag & drop a .GLB or .GLTF file here (or) Click Browse'}
              </div>
              <span className="btn btn-pri se-btn">Browse</span>
            </div>
            {onImportFile && <RecentModels onPick={onImportFile} />}
            <input
              ref={stageFileInputRef}
              type="file"
              accept=".glb,.gltf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  if (!/\.(glb|gltf)$/i.test(file.name)) {
                    const proj = projects?.find((p) => p.id === model?.pid || (projectName && p.name === projectName));
                    const projectColor = proj?.tint ? ('var(--' + proj.tint + ', var(--accent, #C05621))') : 'var(--accent, #C05621)';
                    showUnsupportedModal(file.name, projectColor);
                    return;
                  }
                  if (onImportFile) {
                    onImportFile(file);
                  }
                }
                e.target.value = '';
              }}
            />
          </div>
        )}
        {loadError && resolvedSrc && (
          <div
            style={{
              position: 'absolute',
              top: '20px',
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(239, 68, 68, 0.95)',
              color: '#fff',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 500,
              zIndex: 30,
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>⚠️ {loadError}</span>
            <button
              onClick={() => setLoadError(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 'bold',
                padding: '0 4px',
                fontSize: '14px',
              }}
            >
              ✕
            </button>
          </div>
        )}
        {/* Model Viewer Center Loading Overlay */}
        {isModelLoading && resolvedSrc && (
          <ModelViewerLoader
            loadingStage={loadingStage}
            progress={loadingProgress}
            isVariant={isVariantSwitch}
            modelName={(() => {
              const trimmedProj = (projectName || '').trim();
              const trimmedModel = (model?.name || '').trim();
              const isUntitledModel =
                !trimmedModel || trimmedModel === 'Untitled' || trimmedModel === 'Untitled Model';
              const isUntitledProject = !trimmedProj || trimmedProj === 'Untitled Project';

              if (isVariantSwitch) {
                return (
                  activeVariantObj?.label ||
                  (activeVariantObj?.fileName
                    ? activeVariantObj.fileName.replace(/\.(glb|gltf)$/i, '')
                    : '') ||
                  (!isUntitledModel ? trimmedModel : '') ||
                  ''
                );
              }

              if (!model?.src || isUntitledModel || isUntitledProject) {
                return '';
              }

              return trimmedProj === trimmedModel
                ? trimmedModel
                : `${trimmedProj} · ${trimmedModel}`;
            })()}
            error={loadError}
            onRetry={() => {
              setLoadError(null);
              setIsModelLoading(true);
              setLoadingStage('loading_model');
              if (mvRef.current && resolvedSrc) {
                mvRef.current.src = resolvedSrc;
              }
            }}
            appearance="editor"
          />
        )}
        <model-viewer
          key={resolvedSrc || model?.id || 'mv'}
          ref={mvRef}
          id="mv"
          src={resolvedSrc || undefined}
          loading="eager"
          reveal="auto"
          alt={model?.name || '3D Model'}
          camera-controls
          disable-pan
          touch-action={SHARED_ORBIT_CONFIG.touchAction}
          orbit-sensitivity={SHARED_ORBIT_CONFIG.orbitSensitivity.toString()}
          interpolation-decay={SHARED_ORBIT_CONFIG.interpolationDecay.toString()}
          zoom-sensitivity={SHARED_ORBIT_CONFIG.zoomSensitivity.toString()}
          pan-sensitivity={SHARED_ORBIT_CONFIG.panSensitivity.toString()}
          // A panned view keeps its target until Fit view or another model clears it.
          camera-target={
            panCurrentTargetRef.current
              ? `${panCurrentTargetRef.current.x.toFixed(4)}m ${panCurrentTargetRef.current.y.toFixed(4)}m ${panCurrentTargetRef.current.z.toFixed(4)}m`
              : modelPivotRef.current
              ? `${modelPivotRef.current.x}m ${modelPivotRef.current.y}m ${modelPivotRef.current.z}m`
              : 'auto auto auto'
          }
          min-camera-orbit={
            isRecording
              // A 360° turntable recording needs the full azimuthal sweep —
              // don't let a 'front'/'horizon' orbit limit clip it to a
              // partial spin while capturing.
              ? '-Infinity -Infinity 5%'
              : orbitLimits.min
          }
          max-camera-orbit={
            isRecording
              ? 'Infinity Infinity Infinity'
              : orbitLimits.max
          }
          shadow-intensity={shadowIntensityValue}
          shadow-softness={Number((config.scene.softness ?? 0.9).toFixed(2)).toString()}
          tone-mapping="neutral"
          exposure={
            config.lights.find((l) => l.type === 'ibl')?.on !== false
              ? ((config.scene.exposure || DEFAULT_EXPOSURE) * ((ENVS.find((e) => e.id === config.scene.envId) || ENVS[0]).ev || 1) * autoExposureScale).toString()
              : '0.04'
          }
          environment-image={
            config.lights.find((l) => l.type === 'ibl')?.on !== false
              ? ((ENVS.find((e) => e.id === config.scene.envId) || ENVS[0]).img || 'neutral')
              : undefined
          }
          camera-orbit={
            config.activeViewId
              ? config.views.find((v) => v.id === config.activeViewId)?.orbit || '28deg 74deg 120%'
              : config.camera?.orbit || '28deg 74deg 120%'
          }
          field-of-view={`${config.scene.fov || 29}deg`}
          min-field-of-view="10deg"
          max-field-of-view="90deg"
          interaction-prompt="none"
          ar
          ar-modes="webxr scene-viewer quick-look"
          style={{
            opacity: !isModelLoading && config.scene?.visible !== false && !isModelHidden ? 1 : 0,
            pointerEvents: !isModelLoading && config.scene?.visible !== false && !isModelHidden ? 'auto' : 'none',
            transition: 'opacity 0.25s ease',
            filter: config.scene.saturation !== undefined ? `saturate(${config.scene.saturation})` : undefined,
          }}
        >
          {/* No built-in loading bar: the model has its own loader overlay, and
              environment pictures show their loading in the environment picker. */}
          <div slot="progress-bar" hidden />
          {/* Dynamic 3D Hotspot Pins & Interactive Onclick Info (scoped to active variant) */}
          {(() => {
            if (hotspotsHiddenForSelection) return null;
            const visibleHotspots = getScopedHotspots(config, model.id, { includeHidden: false });

            return visibleHotspots.map((h, i) => {
              const isSelected = selectedTarget.t === 'hotspot' && selectedTarget.id === h.id;
              return (
                <div
                  key={`${h.id}-${h.position}`}
                  slot={`hotspot-${h.id}`}
                  data-position={getHotspotRenderPosition(h)}
                  data-normal={h.normal || '0m 1m 0m'}
                  style={{
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: isPlacingHotspot ? 'none' : 'auto',
                  }}
                >
                <button
                  type="button"
                  className={`hs ${isSelected ? 'sel' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isSelected) {
                      onSelectTarget({ t: 'scene' });
                    } else {
                      onSelectTarget({ t: 'hotspot', id: h.id });
                    }
                  }}
                  title={isSelected ? 'Click to close info' : hotspotLabel(h.label, i)}
                >
                  {i + 1}
                  {!isSelected && (
                    <span className="hs-preview-pill">
                      {hotspotLabel(h.label, i)}
                    </span>
                  )}
                </button>

                {/* Hotspot Onclick Interactive Card */}
                {isSelected && (
                  <div
                    className="hs-card"
                    style={{
                      width: h.cardWidth ? `${h.cardWidth}px` : '230px',
                      fontFamily: "'Inter', sans-serif",
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Optional Hotspot Image */}
                    {h.imageUrl && (
                      <div
                        style={{
                          width: '100%',
                          height: h.imageSize === 'sm' ? '75px' : h.imageSize === 'lg' ? '140px' : '100px',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          marginBottom: '8px',
                          background: '#f0f0f0',
                        }}
                      >
                        <img
                          src={h.imageUrl}
                          alt={h.label || 'Hotspot'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                    )}

                    <div className="hs-card-head">
                      <span
                        className="hs-card-title"
                        style={{
                          fontSize: h.titleFontSize ? `${h.titleFontSize}px` : '12px',
                          fontFamily: "'Inter', sans-serif",
                        }}
                      >
                        {hotspotLabel(h.label, i)}
                      </span>
                      <button
                        type="button"
                        className="hs-card-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTarget({ t: 'scene' });
                        }}
                        title="Close info"
                      >
                        ×
                      </button>
                    </div>

                    {h.description ? (
                      <div
                        className="hs-card-body"
                        style={{
                          fontSize: h.fontSize ? `${h.fontSize}px` : '11px',
                          fontFamily: "'Inter', sans-serif",
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {h.description}
                      </div>
                    ) : null}

                    {/* Optional Interactive CTA Button */}
                    {h.buttonText && (
                      <a
                        {...hotspotLinkProps(h.buttonUrl)}
                        className="hs-card-btn"
                        style={{
                          display: 'block',
                          textAlign: 'center',
                          marginTop: '8px',
                          padding: h.buttonSize === 'sm' ? '4px 8px' : h.buttonSize === 'lg' ? '8px 14px' : '6px 10px',
                          fontSize: h.buttonSize === 'sm' ? '10.5px' : h.buttonSize === 'lg' ? '12.5px' : '11.5px',
                          background: 'var(--orange, #e55b2a)',
                          color: '#ffffff',
                          borderRadius: '6px',
                          fontWeight: 600,
                          textDecoration: 'none',
                          boxShadow: '0 2px 6px rgba(229, 91, 42, 0.3)',
                          transition: 'opacity 0.15s ease',
                        }}
                        onClick={(e) => {
                          if (!safeLink(h.buttonUrl)) {
                            e.preventDefault();
                            showToast(`Action clicked: ${h.buttonText}`);
                          }
                        }}
                      >
                        {h.buttonText}
                      </a>
                    )}
                  </div>
                )}
              </div>
              );
            });
          })()}
        </model-viewer>

        {/* Depth of Field lens blur overlay */}
        {config.scene.depthOfField && (
          <div
            className="depth-of-field-overlay"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 8,
              backdropFilter: 'blur(3.5px)',
              WebkitBackdropFilter: 'blur(3.5px)',
              maskImage: 'radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0, 0, 0, 0.4) 65%, black 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0, 0, 0, 0.4) 65%, black 100%)',
            }}
          />
        )}

        {/* 3D Model Hidden indicator with quick toggle */}
        {config.scene?.visible === false && (() => {
          const isDark = config.scene.mode === 'dark';
          return (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '12px',
                padding: '24px 32px',
                borderRadius: '12px',
                background: isDark ? 'rgba(28, 27, 24, 0.95)' : 'rgba(255, 255, 255, 0.96)',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid var(--line, #E5E0D6)',
                backdropFilter: 'blur(16px)',
                color: isDark ? '#EDEDED' : 'var(--ink, #16150F)',
                pointerEvents: 'auto',
                zIndex: 25,
                boxShadow: isDark
                  ? '0 16px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.3)'
                  : '0 16px 40px rgba(22, 21, 15, 0.10), 0 2px 8px rgba(22, 21, 15, 0.04)',
                userSelect: 'none',
                minWidth: '280px',
                textAlign: 'center',
                animation: 'hsCardIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  background: isDark ? 'rgba(255, 255, 255, 0.08)' : 'var(--accent-bg, #FBEEE5)',
                  color: isDark ? '#EDEDED' : 'var(--orange, #C05621)',
                  display: 'grid',
                  placeItems: 'center',
                  marginBottom: '2px',
                }}
              >
                <EyeOffIcon size={22} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 600,
                    color: isDark ? '#EDEDED' : 'var(--ink, #16150F)',
                    letterSpacing: '-0.01em',
                  }}
                >
                  3D Model Hidden
                </div>
                <div
                  style={{
                    fontSize: '12px',
                    color: isDark ? '#A8A29E' : 'var(--ink-3, #8B857A)',
                    marginTop: '3px',
                    lineHeight: 1.45,
                  }}
                >
                  Enable the eye icon in Scene Settings to make the object visible.
                </div>
              </div>
            </div>
          );
        })()}

        {/* Animation gizmo drag surface — intercepts pointer drags so
            model-viewer never orbits while Move / Rotate / Scale is active. */}
        {animEdit && animEdit.mode !== 'none' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 15,
              touchAction: 'none',
              cursor:
                animEdit.mode === 'rotate'
                  ? 'grab'
                  : animEdit.mode === 'scale'
                  ? 'ns-resize'
                  : 'move',
            }}
            onPointerDown={handleGizmoPointerDown}
            onPointerMove={handleGizmoPointerMove}
            onPointerUp={handleGizmoPointerUp}
            onPointerCancel={handleGizmoPointerUp}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div
              style={{
                position: 'absolute',
                top: '12px',
                left: '50%',
                transform: 'translateX(-50%)',
                background: 'rgba(28,27,24,0.92)',
                color: '#fff',
                padding: '5px 12px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
              }}
            >
              {animEdit.mode === 'translate' ? 'Move' : animEdit.mode === 'rotate' ? 'Rotate' : 'Scale'} mode — drag the model · camera orbit paused
            </div>
          </div>
        )}


        {/* Real-time SVG 3D Projection Overlay */}
        <svg ref={ovlRef} className="ovl" />

        {/* While a 360° video records, the live canvas is resized to the
            video's resolution and looks stretched; this shows each recorded
            frame over it instead, scaled to fit. */}
        <canvas
          ref={recordPreviewRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: 15,
            display: isRecording ? 'block' : 'none',
          }}
        />

        {exportFrameAspect && !isRecording ? <ExportFrameOverlay aspect={exportFrameAspect} hostRef={wellRef} /> : null}

        {/* Viewport Quick Tools (Top Right - Collapsible) */}
        <div
          className={`tools ${isToolsOpen ? 'open' : 'closed'} ${isPreviewMode ? 'disabled' : ''}`}
          style={isPreviewMode ? { opacity: 0.45, pointerEvents: 'none', cursor: 'not-allowed' } : undefined}
          // A click on a tool is not a click on the 3D area (which deselects and
          // would re-apply the saved camera right after "Fit view").
          onClick={(e) => e.stopPropagation()}
        >
          {isToolsOpen ? (
            <>
              {/* Record 360° Video */}
              <button
                className={`tool ${selectedTarget.t === 'video' || isRecording ? 'on' : ''}`}
                aria-pressed={isRecording}
                aria-label="Open video export panel"
                title={isRecording ? 'Recording...' : 'Record 360°'}
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  onSelectTarget(selectedTarget.t === 'video' ? { t: 'scene' } : { t: 'video' });
                }}
                style={isRecording ? { background: '#C33C2C', color: '#fff' } : undefined}
              >
                <VideoCameraIcon size={16} />
              </button>

              {/* Take Screenshot */}
              <button
                className={`tool ${selectedTarget.t === 'screenshot' || isCapturingScreenshot ? 'on' : ''}`}
                aria-label="Open screenshot export panel"
                title="Snap"
                onClick={() => {
                  if (isPreviewMode) return;
                  handleTakeScreenshot();
                }}
                disabled={isPreviewMode || isCapturingScreenshot}
              >
                <ScreenshotIcon size={16} />
              </button>

              {/* Pan Tool */}
              {(() => {
                const isPanDisplayActive =
                  !isPreviewMode && (isPanMode || isCtrlPanActive);
                return (
                  <button
                    className={`tool ${isPanDisplayActive ? 'on' : ''}`}
                    aria-pressed={isPanDisplayActive}
                    aria-label="Pan view"
                    title={isPanDisplayActive ? 'Pan' : 'Pan'}
                    disabled={isPreviewMode}
                    style={
                      isPanDisplayActive
                        ? {
                            backgroundColor: '#1c1b18',
                            background: '#1c1b18',
                            color: '#ffffff',
                            borderRadius: '8px',
                          }
                        : undefined
                    }
                    onClick={() => {
                      if (isPreviewMode) return;
                      const next = !isPanMode;
                      setIsPanMode(next);
                      showToast(next ? 'Pan On' : 'Pan Off');
                    }}
                  >
                    <HandIcon
                      size={16}
                      style={
                        isPanDisplayActive
                          ? { stroke: '#ffffff', color: '#ffffff' }
                          : undefined
                      }
                    />
                  </button>
                );
              })()}

              {/* Dimensions */}
              <button
                className={`tool ${!isPreviewMode && overlayToggles.dims ? 'on' : ''}`}
                aria-pressed={!isPreviewMode && overlayToggles.dims}
                aria-label="Dimensions"
                title="3D Dimensions"
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  toggleTool('dims');
                }}
              >
                <DimsToolIcon size={16} />
              </button>

              {/* Fit view: restore the original camera view of this model (A) */}
              <button
                className="tool"
                aria-label="Fit view"
                title="Fit view"
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  handleResetCamera(true);
                }}
              >
                <Focus size={16} strokeWidth={1.75} />
              </button>

              {/* Fullscreen Toggle (Enter / Exit) */}
              <button
                className={`tool ${isFullscreen ? 'on' : ''}`}
                aria-pressed={isFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                disabled={isPreviewMode}
                onClick={() => {
                  if (isPreviewMode) return;
                  handleToggleFullscreen();
                }}
              >
                <FullscreenIcon size={16} />
              </button>
            </>
          ) : (
            /* Expand Toolbar Button (Left Arrow) */
            <button
              className="tool expand-tool-btn"
              aria-label="Expand tools"
              title="Expand toolbar"
              disabled={isPreviewMode}
              onClick={() => {
                if (isPreviewMode) return;
                setIsToolsOpen(true);
              }}
            >
              <ChevronLeftIcon size={14} />
            </button>
          )}
        </div>

        {/* "Get Ready" Countdown Pill — shown for the 3-2-1 before recording actually starts */}
        {countdownSeconds !== null && (
          <div
            style={{
              position: 'absolute',
              top: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(28, 27, 24, 0.92)',
              color: '#fff',
              padding: '10px 22px',
              borderRadius: '24px',
              fontSize: '15px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
              zIndex: 30,
              letterSpacing: '.02em',
            }}
          >
            Starting in {countdownSeconds}…
          </div>
        )}

        {/* Recording Status Pill */}
        {isRecording && (
          <div
            style={{
              position: 'absolute',
              top: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              background: '#C33C2C',
              color: '#fff',
              padding: '6px 14px',
              borderRadius: '20px',
              fontSize: '12px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 16px rgba(195, 60, 44, 0.4)',
              zIndex: 30,
            }}
          >
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#fff', animation: 'pulse 1s infinite' }} />
            Recording {recordingLabel ? `${recordingLabel} ` : ''}Turntable ({Math.max(0, recordDuration - recordingSeconds)}s remaining)
          </div>
        )}



        {/* Camera Presets & Readout Bar */}
        <div className="vbar">
          <div className="vbar-group">
            <AxisGizmo getViewer={getGizmoViewer} onSnap={handleSetOrbitPreset} />
          </div>
        </div>
      </div>

      {/* 3D Viewport Right-Click Context Menu */}
      {contextMenuPos && (
        <div
          ref={contextMenuRef}
          style={{
            position: 'fixed',
            top: `${contextMenuPos.y}px`,
            left: `${contextMenuPos.x}px`,
            zIndex: 99999,
            background: config.scene.mode === 'dark' ? '#1e1e1e' : '#ffffff',
            borderRadius: '8px',
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.08)',
            border: config.scene.mode === 'dark' ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid rgba(0, 0, 0, 0.1)',
            minWidth: '220px',
            padding: '4px 0',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            fontSize: '13px',
            userSelect: 'none',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenuItems.map((item, idx) => {
            if ((item as any).type === 'separator') {
              return (
                <div
                  key={`sep-${idx}`}
                  style={{
                    height: '1px',
                    background: config.scene.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)',
                    margin: '4px 0',
                  }}
                />
              );
            }
            return (
              <button
                key={item.label}
                type="button"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  padding: '7px 16px',
                  background: 'transparent',
                  border: 'none',
                  textAlign: 'left',
                  fontSize: '13px',
                  color: (item as any).danger
                    ? '#e03131'
                    : config.scene.mode === 'dark'
                    ? '#e5e7eb'
                    : '#222222',
                  cursor: 'pointer',
                  transition: 'background 0.12s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background =
                    config.scene.mode === 'dark'
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'rgba(0, 0, 0, 0.04)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                }}
                onClick={() => {
                  setContextMenuPos(null);
                  item.action?.();
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && (
                  <span
                    style={{
                      fontSize: '12px',
                      color: config.scene.mode === 'dark' ? '#9ca3af' : '#888888',
                      fontWeight: 400,
                      marginLeft: '16px',
                    }}
                  >
                    {item.shortcut}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* AI Studio Assistant Modal */}
      <AiStudioModal
        isOpen={isAiModalOpen}
        config={config}
        availableMaterials={availableMaterials}
        onClose={() => setIsAiModalOpen(false)}
        onUpdateConfig={onUpdateConfig}
      />
    </div>
  );
};
