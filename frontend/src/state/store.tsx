import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ProjectItem, ModelItem, RecycleBinEntry, OrgInfo, TeamMember, ActivityItem, EnvPreset, SceneConfig, PublishStatus, LightItem, SavedView, SceneAnimationConfig } from '../types';
import { useAuth } from '../context/AuthContext';
import { getModelFile, deleteModelFile, registerLiveBlob, isLiveBlobUrl, saveJSONRecord, getJSONRecord } from '../services/db/modelStorage';
import { bytesToMb } from '../utils/formatSize';
import {
  writeProjectList,
  readFullProjectList,
  readQuickProjectList,
  markProjectListHydrated,
  isProjectListHydrated,
  mergeNewerProjects,
} from '../services/db/projectList';
import { db } from '../services/db/database';
import { workspaceSettingsApi, PLATFORM_SPEC_ID, DEFAULT_STUDIO_NAME } from '../services/api/workspaceSettingsApi';
import { modelFileKeys, ensureModelFiles } from '../services/db/recycleFiles';
import { createDefaultVectaryClip } from '../utils/defaultAnimationClip';
import { deepClone, ensureVariantSettings, cloneDefaultVariantSettings } from '../utils/variantIsolation';
import { isProjectLive } from '../utils/publishState';
import { compactVersionHistory } from '../utils/versionSnapshot';
import { DEFAULT_EXPOSURE, inferCategoryFromModelName } from '../utils/sceneDefaults';
import { UnsupportedFormatModal } from '../components/modals/UnsupportedFormatModal';

export const GLTF_MODELS_BASE = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/';

export const INITIAL_BUDGETS: Record<string, number> = {
  Eyewear: 45000,
  Watches: 40000,
  Jewelry: 30000,
  Handbags: 60000,
  Footwear: 50000,
  Other: 120000,
};

// The 8 original lighting-mood presets: exposure/shadow variations on
// model-viewer's built-in 'neutral'/'legacy' environments, no real photographed
// scenery behind them. The three studio ones share the "Studio" category with
// the photographed studios below.
const BASIC_ENVS: EnvPreset[] = [
  { id: 'studio-soft', n: 'Studio soft', img: 'neutral', ev: 1.05, sh: 1, b: 'radial-gradient(circle at 34% 26%,#fff,#e6e6e6 48%,#bcbcbc)', category: 'Studio' },
  { id: 'studio-hard', n: 'Studio hard', img: 'neutral', ev: 1.35, sh: 1.2, b: 'radial-gradient(circle at 26% 20%,#fff,#cfcfcf 46%,#8f8f8f)', category: 'Studio' },
  { id: 'softbox', n: 'Softbox', img: 'legacy', ev: 1.0, sh: 0.85, b: 'radial-gradient(circle at 50% 18%,#fff,#dcdcdc 56%,#a6a6a6)', category: 'Studio' },
  { id: 'low-key', n: 'Low key', img: 'neutral', ev: 0.62, sh: 1.3, b: 'radial-gradient(circle at 30% 24%,#c2c2c2,#4f4f4f 48%,#1c1c1c)', category: 'Mood' },
  { id: 'high-key', n: 'High key', img: 'neutral', ev: 1.62, sh: 0.5, b: 'radial-gradient(circle at 40% 22%,#fff,#f2f2f2 60%,#d8d8d8)', category: 'Mood' },
  { id: 'contrast', n: 'Contrast', img: 'legacy', ev: 1.2, sh: 1.4, b: 'radial-gradient(circle at 24% 18%,#fff,#9a9a9a 50%,#3a3a3a)', category: 'Mood' },
  { id: 'warm-room', n: 'Warm room', img: 'legacy', ev: 1.1, sh: 0.9, b: 'radial-gradient(circle at 34% 26%,#fff6ea,#e3cfb4 50%,#a98d69)', category: 'Room' },
  { id: 'cool-daylight', n: 'Cool daylight', img: 'neutral', ev: 1.25, sh: 0.95, b: 'radial-gradient(circle at 34% 24%,#f4f9ff,#cfdcea 50%,#93a6b8)', category: 'Room' },
];

/**
 * Real, photographed HDRI environments sourced from Poly Haven (CC0 —
 * https://polyhaven.com/license, attribution appreciated but not required).
 * Every id, category and thumbnail here was verified against Poly Haven's
 * public API (api.polyhaven.com) rather than guessed, per the same "never
 * guess an asset URL" rule this project already applies to its own S3 assets.
 * `img` points at the real 1k equirectangular .hdr file so model-viewer
 * produces genuine image-based lighting, not just a skybox photo; `thumb` is
 * Poly Haven's small 256x256 CDN preview used for the picker's sphere.
 */
const hdriUrl = (id: string) => `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/${id}_1k.hdr`;
const hdriThumb = (id: string, v: string) => `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256&v=${v}`;
const POLY_HAVEN_CREDIT = 'Poly Haven, CC0';

interface RealHdriDef {
  id: string;
  n: string;
  v: string; // Poly Haven img_version, used to build the thumbnail URL
  category: string;
}

const REAL_HDRI_DEFS: RealHdriDef[] = [
  // Studio
  { id: 'studio_small_08', n: 'Small Studio', v: '7e0dab4f', category: 'Studio' },
  { id: 'photo_studio_01', n: 'Photo Studio', v: '9fbcddff', category: 'Studio' },
  { id: 'studio_small_09', n: 'Studio', v: '54291356', category: 'Studio' },
  // Abandoned & Ruins
  { id: 'abandoned_church', n: 'Old Church', v: 'b8d6990e', category: 'Abandoned & Ruins' },
  { id: 'abandoned_factory_canteen_01', n: 'Canteen', v: 'f0b18b58', category: 'Abandoned & Ruins' },
  { id: 'abandoned_garage', n: 'Garage', v: 'b8a779e1', category: 'Abandoned & Ruins' },
  { id: 'abandoned_hopper_terminal_04', n: 'Terminal', v: 'd722a12a', category: 'Abandoned & Ruins' },
  { id: 'abandoned_waterworks', n: 'Waterworks', v: 'e2f5361d', category: 'Abandoned & Ruins' },
  { id: 'abandoned_slipway', n: 'Slipway', v: '9535f028', category: 'Abandoned & Ruins' },
  { id: 'old_bus_depot', n: 'Bus Depot', v: 'ebe7acc4', category: 'Abandoned & Ruins' },
  // Coast & Water
  { id: 'arboretum', n: 'Lakeshore', v: '58cdd258', category: 'Coast & Water' },
  { id: 'venice_sunset', n: 'Venice', v: '665fbec1', category: 'Coast & Water' },
  { id: 'small_harbor_02', n: 'Harbor', v: '7551f5c3', category: 'Coast & Water' },
  // Desert & Arid
  { id: 'goegap', n: 'Goegap', v: 'fc1866ea', category: 'Desert & Arid' },
  { id: 'aarfontein_dirt_road', n: 'Dirt Road', v: 'd1d5631e', category: 'Desert & Arid' },
  { id: 'quarry_01', n: 'Quarry', v: 'ed1406f4', category: 'Desert & Arid' },
  // Fields & Countryside
  { id: 'autumn_field', n: 'Autumn', v: '6d475ccf', category: 'Fields & Countryside' },
  { id: 'aloe_farm_shade_house', n: 'Aloe Farm', v: '8584fb85', category: 'Fields & Countryside' },
  { id: 'moonless_golf', n: 'Night Golf', v: '20dd8fed', category: 'Fields & Countryside' },
  { id: 'noon_grass', n: 'Grass', v: 'edf3eb07', category: 'Fields & Countryside' },
  { id: 'industrial_sunset_02', n: 'Sunset', v: '14d08fec', category: 'Fields & Countryside' },
  { id: 'sunflowers', n: 'Sunflowers', v: '466e6ef7', category: 'Fields & Countryside' },
  { id: 'dry_orchard_meadow', n: 'Meadow', v: '9f229fe4', category: 'Fields & Countryside' },
  // Forest & Woodland
  { id: 'forest_slope', n: 'Forest', v: '913d8ad9', category: 'Forest & Woodland' },
  { id: 'rainforest_trail', n: 'Rainforest', v: '34faeb62', category: 'Forest & Woodland' },
  // Industrial
  { id: 'industrial_pipe_and_valve_02', n: 'Pipe Yard', v: 'c9f0ce58', category: 'Industrial' },
  // Interiors
  { id: 'aircraft_workshop_01', n: 'Workshop', v: '75df447a', category: 'Interiors' },
  { id: 'art_studio', n: 'Art Studio', v: '8c8d8ea4', category: 'Interiors' },
  { id: 'auto_service', n: 'Auto Shop', v: '72da390a', category: 'Interiors' },
  { id: 'afrikaans_church_interior', n: 'Chapel', v: 'f808b17b', category: 'Interiors' },
  { id: 'aft_lounge', n: 'Lounge', v: '6d48d677', category: 'Interiors' },
  { id: 'anniversary_lounge', n: 'Party Hall', v: 'b452ac5f', category: 'Interiors' },
  { id: 'alte_veste_station', n: 'Station', v: '454d5d6c', category: 'Interiors' },
  // Mountains & Hills
  { id: 'alps_field', n: 'Alps', v: '3b022a62', category: 'Mountains & Hills' },
  { id: 'kiara_1_dawn', n: 'Dawn', v: '53299e21', category: 'Mountains & Hills' },
  { id: 'kloofendal_48d_partly_cloudy', n: 'Hilltop', v: 'ecb05ad7', category: 'Mountains & Hills' },
  { id: 'syferfontein_18d_clear', n: 'Summit', v: '93852009', category: 'Mountains & Hills' },
  { id: 'qwantani_dusk_2', n: 'Dusk', v: 'f2a4d78a', category: 'Mountains & Hills' },
  // Parks & Gardens
  { id: 'acoustical_shell', n: 'Bandstand', v: 'dd536cb5', category: 'Parks & Gardens' },
  { id: 'altanka', n: 'Pavilion', v: '7de6a809', category: 'Parks & Gardens' },
  { id: 'approaching_storm', n: 'Storm', v: '43ef4368', category: 'Parks & Gardens' },
  { id: 'air_museum_playground', n: 'Playground', v: '9770e8ce', category: 'Parks & Gardens' },
  { id: 'rooitou_park', n: 'Park', v: '29c33b38', category: 'Parks & Gardens' },
  { id: 'studio_garden', n: 'Garden', v: '5c5dd20c', category: 'Parks & Gardens' },
  // Pure Skies
  { id: 'syferfontein_0d_clear_puresky', n: 'Clear Sky', v: '9bb18f3d', category: 'Pure Skies' },
  { id: 'kloppenheim_02_puresky', n: 'Cloudy Sky', v: '20dda87b', category: 'Pure Skies' },
  // Streets & Town
  { id: 'amphitheatre_zanzibar_fort', n: 'Fort', v: '3c305e2b', category: 'Streets & Town' },
  { id: 'pretville_street', n: 'Street', v: '1131f760', category: 'Streets & Town' },
  { id: 'urban_street_04', n: 'City Street', v: '4aee8536', category: 'Streets & Town' },
];

const REAL_ENVS: EnvPreset[] = REAL_HDRI_DEFS.map((d) => ({
  id: d.id,
  n: d.n,
  img: hdriUrl(d.id),
  ev: 1,
  sh: 1,
  b: 'radial-gradient(circle at 34% 26%,#fff,#e6e6e6 48%,#bcbcbc)',
  category: d.category,
  thumb: hdriThumb(d.id, d.v),
  credit: POLY_HAVEN_CREDIT,
}));

// The default environment (RECOMMENDED_SCENE_LOOK.envId, "Studio") comes first:
// it leads the picker, and ENVS[0] is the fallback for an unknown environment id.
const DEFAULT_ENV_ID = 'studio_small_09';
const ALL_ENVS: EnvPreset[] = [...BASIC_ENVS, ...REAL_ENVS];
export const ENVS: EnvPreset[] = [
  ...ALL_ENVS.filter((e) => e.id === DEFAULT_ENV_ID),
  ...ALL_ENVS.filter((e) => e.id !== DEFAULT_ENV_ID),
];

/**
 * The look every newly imported model starts with: a real photographed studio
 * (soft boxes, natural reflections on any material) with a soft contact shadow,
 * shown on the editor's white studio backdrop. Suits furniture, appliances and
 * products alike; the Scene panel can apply it again at any time.
 */
export const RECOMMENDED_SCENE_LOOK = {
  envId: DEFAULT_ENV_ID,
  exposure: DEFAULT_EXPOSURE, // 2.00 real, shown as 1.00 in the panels
  shadow: true,
  shadowIntensity: 0.85,
  softness: 0.8,
} as const;

export interface EnvCategory {
  id: string;
  label: string;
  count: number;
}

/** Category list for the Environment library picker, derived from ENVS so counts never drift out of sync. */
export const ENV_CATEGORIES: EnvCategory[] = (() => {
  const order = [
    'Studio',
    'Mood',
    'Room',
    'Abandoned & Ruins',
    'Coast & Water',
    'Desert & Arid',
    'Fields & Countryside',
    'Forest & Woodland',
    'Industrial',
    'Interiors',
    'Mountains & Hills',
    'Parks & Gardens',
    'Pure Skies',
    'Streets & Town',
  ];
  const counts = new Map<string, number>();
  ENVS.forEach((e) => counts.set(e.category, (counts.get(e.category) || 0) + 1));
  return order.filter((c) => counts.has(c)).map((c) => ({ id: c, label: c, count: counts.get(c) as number }));
})();

export const DEFAULT_SAVED_VIEWS: SavedView[] = [
  { id: 'v_front', name: 'Front', orbit: '0deg 90deg 105%' },
  { id: 'v_back', name: 'Back', orbit: '180deg 90deg 105%' },
  { id: 'v_top', name: 'Top', orbit: '0deg 8deg 105%' },
  { id: 'v_bottom', name: 'Bottom', orbit: '0deg 172deg 105%' },
  { id: 'v_left', name: 'Left', orbit: '-90deg 90deg 105%' },
  { id: 'v_right', name: 'Right', orbit: '90deg 90deg 105%' },
  { id: 'v_isometric', name: 'Isometric', orbit: '45deg 55deg 105%' },
  { id: 'v_three_quarter', name: 'Three-quarter', orbit: '35deg 70deg 105%' },
];

export function getDefaultSceneConfig(modelSrc?: string, modelName?: string, mb?: number): SceneConfig {
  const defaultScene = {
    ...RECOMMENDED_SCENE_LOOK,
    turntable: 0,
    bg: '#f4f3ef',
    mode: 'light' as const,
    fov: 29,
    limits: 'free' as const,
    autoRotate: false,
    ground: !!modelSrc,
    // No contact shadow until a model is imported (importing turns it on).
    shadow: !!modelSrc,
    explode: 0,
  };
  const defaultLights: LightItem[] = [
    { id: 'l1', name: 'Environment', type: 'ibl', on: true },
    { id: 'l2', name: 'Contact shadow', type: 'shadow', on: true },
  ];
  const defaultViews: SavedView[] = deepClone(DEFAULT_SAVED_VIEWS);
  const defaultAnimation: SceneAnimationConfig = {
    clip: null,
    playing: false,
  };

  const defaultVariantSettings = {
    scene: deepClone(defaultScene),
    sceneSettings: deepClone(defaultScene),
    lights: deepClone(defaultLights),
    lightingSettings: deepClone(defaultLights),
    views: deepClone(defaultViews),
    viewSettings: deepClone(defaultViews),
    activeViewId: undefined,
    materials: [],
    materialSettings: [],
    activeMaterial: undefined,
    hiddenParts: [],
    animation: deepClone(defaultAnimation),
    animationSettings: deepClone(defaultAnimation),
    camera: { orbit: '28deg 74deg 120%', fov: 29 },
  };

  return {
    scene: defaultScene,
    lights: defaultLights,
    views: defaultViews,
    camera: { orbit: '28deg 74deg 120%', fov: 29 },
    variants: [
      {
        id: 'c1',
        label:
          modelSrc && modelName && modelName !== 'Untitled' && modelName !== 'Untitled Model'
            ? modelName
            : 'Default',
        hex: '#E8E3D7',
        src: modelSrc,
        fileName: modelName ? `${modelName}.glb` : undefined,
        mb: mb,
        ...defaultVariantSettings,
      },
    ],
    activeVariant: 'c1',
    hotspots: [],
    animation: defaultAnimation,
    ar: {
      placement: 'Floor',
      dims: null,
    },
    embed: {
      domains: [],
    },
  };
}

const normalizeTimestamp = (val?: string | null): string => {
  if (!val || val === 'Today' || val === 'just now') {
    return new Date().toISOString();
  }
  return val;
};

const isPredefinedProject = (p: ProjectItem) =>
  p.id === 'p1' && (p.name === 'SS26 eyewear' || (p.desc && p.desc.includes('Spring clip-on')));

// Clean initial starter projects without pre-populated dummy models
const createDefaultProjects = (): ProjectItem[] => {
  return [];
};

const sanitizeModelConfig = (cfg?: SceneConfig): SceneConfig | undefined => {
  if (!cfg) return cfg;
  // Repair history saved by older builds (snapshots nested inside snapshots).
  let nextCfg = ensureVariantSettings(compactVersionHistory(cfg));
  if (!nextCfg.scene?.limits || nextCfg.scene.limits === 'horizon') {
    nextCfg.scene = { ...nextCfg.scene, limits: 'free' as const };
  }
  if (nextCfg.animation) {
    const clips = nextCfg.animation.createdClips || [];
    // User requested: "remove all except animation 1. remove in left panel also"
    let anim1Clip = clips.find(
      (c) => c.name === 'Animation 1' || c.id === 'Animation 1'
    );
    if (!anim1Clip) {
      anim1Clip = createDefaultVectaryClip('Animation 1', 4);
    }
    nextCfg.animation = {
      ...nextCfg.animation,
      activeClipId: anim1Clip.id,
      activeClipType: 'created',
      clip: anim1Clip.name,
      playing: false,
      time: 0,
      createdClips: [anim1Clip],
      markIn: 0,
      markOut: anim1Clip.duration || 4,
    };
  }
  return ensureVariantSettings(nextCfg);
};

const DEFAULT_ACTIVITY: ActivityItem[] = [];

interface StoreContextType {
  org: OrgInfo;
  setOrg: React.Dispatch<React.SetStateAction<OrgInfo>>;
  projects: ProjectItem[];
  archived: ModelItem[];
  activity: ActivityItem[];
  budgets: Record<string, number>;
  maxUploadMb: number;
  /** The size limit for this account's uploads: the admins' setting, or 0 (none) for admins themselves. */
  uploadLimitMb: number;
  setMaxUploadMb: (mb: number) => void;
  /** The studio name every account shows; set by admins (also available as org.name). */
  studioName: string;
  /** Shows a new studio name on this account straight away (the Settings page saves it for everyone). */
  setStudioName: (name: string) => void;
  teamMembers: TeamMember[];
  inviteTeamMember: (name: string, email: string, role: string) => void;
  removeTeamMember: (id: string) => void;
  refreshTeamMembers: () => void;
  cancelTeamInvitation: (id: string) => void;
  notificationsEnabled: boolean;
  requestNotificationPermission: () => Promise<boolean>;
  notificationPromptOpen: boolean;
  setNotificationPromptOpen: (open: boolean) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  unsupportedModalFile: string | null;
  showUnsupportedModal: (fileName: string, projectColor?: string) => void;
  closeUnsupportedModal: () => void;
  importUnit: string;
  setImportUnit: (unit: string) => void;
  addBudget: (cat: string, limit: number) => void;
  createProject: (name?: string, desc?: string, cat?: string, src?: string, mb?: number) => { projectId: string; modelId: string };
  renameProject: (projectId: string, newName: string) => void;
  updateProjectCategory: (projectId: string, cat: string, silent?: boolean) => void;
  deleteProject: (projectId: string) => void;
  deleteProjects: (projectIds: string[]) => void;
  recycleBin: RecycleBinEntry[];
  moveModelToBin: (modelId: string) => void;
  restoreFromBin: (entryId: string, options?: { withProject?: boolean }) => Promise<void>;
  deleteFromBinForever: (entryIds: string[]) => void;
  archiveProject: (projectId: string) => void;
  /** Bring an archived project back with all its models and settings. */
  restoreProject: (projectId: string) => void;
  refreshProjects: () => ProjectItem[];
  findModel: (modelId: string) => { project: ProjectItem; model: ModelItem } | null;
  findProject: (projectId: string) => ProjectItem | null;
  getAllModels: () => (ModelItem & { pid: string; pname: string })[];
  models: (ModelItem & { pid: string; pname: string })[];
  addModelToProject: (projectId: string, model: Omit<ModelItem, 'id' | 'updated'>) => string;
  updateModel: (modelId: string, updater: (prev: ModelItem) => ModelItem) => void;
  duplicateModel: (modelId: string) => void;
  archiveModel: (modelId: string) => void;
  restoreModel: (modelId: string, targetProjectId?: string) => void;
  restoreModels: (modelIds: string[]) => void;
  deleteModelPermanently: (modelId: string, options?: { silent?: boolean }) => void;
  publishModel: (modelId: string) => void;
  publishProject: (
    projectId: string,
    meta: {
      version: string;
      revision?: number;
      publishId?: string;
      publishStatus?: PublishStatus;
      publishedAt: string;
      updatedAt?: string;
      publicUrl: string;
      canonicalUrl?: string;
      ownerUsername?: string;
      projectSlug?: string;
    },
  ) => void;
  updateProjectPublishStatus: (projectId: string, status: PublishStatus) => void;
  setProjectShareToWeb: (projectId: string, enabled: boolean) => void;
  setProjectPrivateRestrict: (projectId: string, enabled: boolean) => void;
  setProjectViewerModes: (
    projectId: string,
    modes: { viewer3d?: boolean; arView?: boolean; virtualTryOn?: boolean }
  ) => void;
}

const DEFAULT_TEAM_MEMBERS: TeamMember[] = [];

const MEMBER_COLORS = ['#2C55E8', '#7A4DD6', '#27AE60', '#D2622F', '#C99A18', '#E74C3C', '#008080'];

/** Days a deleted project or model stays in the Recycle bin before it is removed for good. */
export const RECYCLE_BIN_DAYS = 30;

/** Upload size limit until a workspace sets its own in Settings. */
export const DEFAULT_MAX_UPLOAD_MB = 25;

const StoreContext = createContext<StoreContextType | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const userKey = currentUser?.id || currentUser?.email || 'guest_user';
  const prefix = `supermajor_${userKey}_`;

  const [org, setOrg] = useState<OrgInfo>(() => {
    try {
      const saved = localStorage.getItem(prefix + 'org');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.name === 'Aerobar') {
          parsed.name = currentUser?.firstName
            ? `${currentUser.firstName}'s Studio`
            : currentUser?.username
              ? `${currentUser.username}'s Studio`
              : 'Studio Workspace';
        }
        return parsed;
      }
    } catch { }
    return {
      name: currentUser?.firstName
        ? `${currentUser.firstName}'s Studio`
        : currentUser?.username
          ? `${currentUser.username}'s Studio`
          : 'Studio Workspace',
      plan: 'Studio',
      models: { t: 50 },
      storage: { u: 0, t: 25 },
      views: 0,
      seats: { u: 1, t: 10 },
    };
  });

  const [projects, setProjects] = useState<ProjectItem[]>(() => {
    try {
      const rawDeleted = localStorage.getItem(prefix + 'deleted_projects');
      const deletedIds = new Set<string>(rawDeleted ? JSON.parse(rawDeleted) : []);

      const saved = localStorage.getItem(prefix + 'projects');
      if (saved) {
        const parsed: ProjectItem[] = JSON.parse(saved);
        const filtered = parsed.filter((p) => !isPredefinedProject(p) && !deletedIds.has(p.id));
        const sanitized = filtered.map((p) => ({
          ...p,
          created: normalizeTimestamp(p.created),
          updatedAt: normalizeTimestamp(p.updatedAt || p.created),
          models: (p.models || []).map((m) => ({
            ...m,
            updated: normalizeTimestamp(m.updated),
            cfg: sanitizeModelConfig(m.cfg),
          })),
        }));
        // This is the quick-start copy; the full list is loaded from IndexedDB
        // right after (see restoreBlobs) and saved from there on.
        return sanitized;
      }
    } catch { }
    return createDefaultProjects();
  });

  const [archived, setArchived] = useState<ModelItem[]>(() => {
    try {
      const saved = localStorage.getItem(prefix + 'archived');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch { }
    return [];
  });

  const [activity, setActivity] = useState<ActivityItem[]>(() => {
    try {
      const saved = localStorage.getItem(prefix + 'activity');
      if (saved) return JSON.parse(saved);
    } catch { }
    return DEFAULT_ACTIVITY;
  });

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    try {
      const saved = localStorage.getItem(prefix + 'team_members');
      if (saved) return JSON.parse(saved);
    } catch { }
    return DEFAULT_TEAM_MEMBERS;
  });

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sm_notifications_allowed') === 'true' || (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
    } catch {
      return false;
    }
  });

  const [notificationPromptOpen, setNotificationPromptOpen] = useState<boolean>(false);

  // Triangle budgets and the upload size limit come from Settings, kept per
  // account in this browser and loaded from the saved workspace settings.
  const readSavedBudgets = (): Record<string, number> => {
    try {
      const saved = JSON.parse(localStorage.getItem(prefix + 'budgets') || 'null');
      return saved && typeof saved === 'object' ? { ...INITIAL_BUDGETS, ...saved } : INITIAL_BUDGETS;
    } catch {
      return INITIAL_BUDGETS;
    }
  };
  const readSavedMaxUpload = (): number => {
    const n = Number(localStorage.getItem(prefix + 'max_upload_mb'));
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_UPLOAD_MB;
  };
  const [budgets, setBudgets] = useState<Record<string, number>>(readSavedBudgets);

  // Backfill missing category on existing projects that already contain a model.
  useEffect(() => {
    const budgetKeys = Object.keys(budgets);
    setProjects((prev) => {
      if (!prev || prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((p) => {
        if (p.cat && p.cat.trim() !== '') return p;
        const primaryModel = (p.models || []).find(
          (m) => m.src || (m.name && m.name !== 'Untitled' && m.name !== 'Untitled Model')
        );
        if (!primaryModel) return p;
        const inferred = inferCategoryFromModelName(primaryModel.name || p.name, budgetKeys);
        if (!inferred) return p;
        changed = true;
        return { ...p, cat: inferred };
      });
      return changed ? next : prev;
    });
  }, [projects, budgets]);
  const [maxUploadMb, setMaxUploadMbState] = useState<number>(readSavedMaxUpload);
  // Admins set the limit for everybody else and aren't held to it themselves.
  const isAdminAccount = currentUser?.roleType === 'ADMIN' || currentUser?.roleType === 'SUPER_ADMIN';
  const uploadLimitMb = isAdminAccount ? 0 : maxUploadMb;
  const setMaxUploadMb = (mb: number) => {
    if (!Number.isFinite(mb) || mb <= 0) return;
    setMaxUploadMbState(mb);
    try {
      localStorage.setItem(prefix + 'max_upload_mb', String(mb));
    } catch { }
  };

  // One studio name for every account, set by admins and kept with the 3D Spec Rules.
  const STUDIO_NAME_KEY = 'sm_studio_name';
  const [studioName, setStudioNameState] = useState<string>(() => {
    try {
      return localStorage.getItem(STUDIO_NAME_KEY)?.trim() || DEFAULT_STUDIO_NAME;
    } catch {
      return DEFAULT_STUDIO_NAME;
    }
  });
  const setStudioName = useCallback((name: string) => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    setStudioNameState(clean);
    try {
      localStorage.setItem(STUDIO_NAME_KEY, clean);
    } catch { }
  }, []);

  useEffect(() => {
    setBudgets(readSavedBudgets());
    setMaxUploadMbState(readSavedMaxUpload());
    let cancelled = false;
    // Triangle budgets and the max file size are one set for everybody, set by
    // admins (Settings → 3D Spec Rules), so every account loads the shared rules.
    const loadSpecRules = () => {
      workspaceSettingsApi
        .getSettings(PLATFORM_SPEC_ID)
        .then((s) => {
          if (cancelled || !s) return;
          if (s.budgets && Object.keys(s.budgets).length > 0) {
            const next = { ...readSavedBudgets(), ...s.budgets };
            setBudgets(next);
            try {
              localStorage.setItem(prefix + 'budgets', JSON.stringify(next));
            } catch { }
          }
          if (s.maxFileSize > 0) {
            setMaxUploadMbState(s.maxFileSize);
            try {
              localStorage.setItem(prefix + 'max_upload_mb', String(s.maxFileSize));
            } catch { }
          }
          if (s.studioName && s.studioName.trim()) setStudioName(s.studioName);
        })
        .catch(() => { });
    };
    loadSpecRules();
    // Pick up an admin's change when the tab is used again, without signing out.
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadSpecRules();
    };
    window.addEventListener('focus', loadSpecRules);
    document.addEventListener('visibilitychange', onVisible);
    // A rules save the server didn't take (it was down) is sent again until it
    // does. Nothing is sent when nothing is waiting.
    const retryPending = window.setInterval(() => {
      void workspaceSettingsApi.flushPending(PLATFORM_SPEC_ID);
    }, 15000);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', loadSpecRules);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(retryPending);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [unsupportedModalFile, setUnsupportedModalFile] = useState<string | null>(null);
  const [unsupportedModalColor, setUnsupportedModalColor] = useState<string | undefined>(undefined);
  const [importUnit, setImportUnitState] = useState<string>(() => {
    try {
      return localStorage.getItem('sm_import_unit') || 'Centimeters';
    } catch {
      return 'Centimeters';
    }
  });

  const setImportUnit = useCallback((unit: string) => {
    setImportUnitState(unit);
    try {
      localStorage.setItem('sm_import_unit', unit);
    } catch { }
  }, []);
  const toastTimerRef = useRef<any>(null);
  const isInitialUserLoad = useRef(true);

  // When user switches, load their dedicated dataset
  useEffect(() => {
    if (isInitialUserLoad.current) {
      isInitialUserLoad.current = false;
      return;
    }

    try {
      const rawDeleted = localStorage.getItem(prefix + 'deleted_projects');
      const deletedIds = new Set<string>(rawDeleted ? JSON.parse(rawDeleted) : []);

      const savedProjects = localStorage.getItem(prefix + 'projects');
      if (savedProjects) {
        const parsed: ProjectItem[] = JSON.parse(savedProjects);
        const filtered = parsed.filter((p) => !isPredefinedProject(p) && !deletedIds.has(p.id));
        setProjects(
          filtered.map((p) => ({
            ...p,
            created: normalizeTimestamp(p.created),
            updatedAt: normalizeTimestamp(p.updatedAt || p.created),
            models: (p.models || []).map((m) => ({
              ...m,
              updated: normalizeTimestamp(m.updated),
              cfg: sanitizeModelConfig(m.cfg),
            })),
          }))
        );
      } else {
        setProjects(createDefaultProjects());
      }

      const savedArchived = localStorage.getItem(prefix + 'archived');
      setArchived(savedArchived ? JSON.parse(savedArchived) : []);

      const savedActivity = localStorage.getItem(prefix + 'activity');
      setActivity(savedActivity ? JSON.parse(savedActivity) : DEFAULT_ACTIVITY);

      const savedOrg = localStorage.getItem(prefix + 'org');
      if (savedOrg) setOrg(JSON.parse(savedOrg));

      const savedMembers = localStorage.getItem(prefix + 'team_members');
      setTeamMembers(savedMembers ? JSON.parse(savedMembers) : DEFAULT_TEAM_MEMBERS);
    } catch (err) {
      console.warn('Error loading user-scoped state:', err);
    }
  }, [userKey, prefix]);

  // Persist team members
  useEffect(() => {
    try {
      localStorage.setItem(prefix + 'team_members', JSON.stringify(teamMembers));
    } catch { }
  }, [teamMembers, prefix]);

  const refreshTeamMembers = useCallback(() => {
    try {
      const savedMembers = localStorage.getItem(prefix + 'team_members');
      if (savedMembers) {
        setTeamMembers(JSON.parse(savedMembers));
      }
    } catch { }
  }, [prefix]);

  // Listen for team members updates from other tabs or invitation acceptance
  useEffect(() => {
    const handleTeamUpdate = () => {
      refreshTeamMembers();
    };

    window.addEventListener('sm_team_members_updated', handleTeamUpdate);
    window.addEventListener('storage', handleTeamUpdate);
    return () => {
      window.removeEventListener('sm_team_members_updated', handleTeamUpdate);
      window.removeEventListener('storage', handleTeamUpdate);
    };
  }, [refreshTeamMembers]);

  // Reloads the full project list from IndexedDB (e.g. after another tab or the
  // editor saved it). Returns the list currently shown; the reload lands a moment later.
  const refreshProjects = useCallback((): ProjectItem[] => {
    // Before the first full load, the quick-start list is all there is; the
    // first load (restoreBlobs) brings in the rest.
    if (!isProjectListHydrated(prefix)) return projects;
    readFullProjectList(prefix)
      .then((full) => {
        if (!full) return;
        let deletedIds = new Set<string>();
        try {
          deletedIds = new Set<string>(JSON.parse(localStorage.getItem(prefix + 'deleted_projects') || '[]'));
        } catch { }
        const prevById = new Map((projectsRef.current || []).map((p) => [p.id, p]));
        const reloaded = full
            .filter((p) => !isPredefinedProject(p) && !deletedIds.has(p.id))
            .map((p) => {
              const prev = prevById.get(p.id);
              return {
                ...p,
                created: normalizeTimestamp(p.created),
                updatedAt: normalizeTimestamp(p.updatedAt || p.created),
                models: (p.models || []).map((m) => {
                  // Keep the live file URLs this tab already restored.
                  const prevModel = prev?.models?.find((x) => x.id === m.id);
                  const liveVariantSrc = new Map(
                    (prevModel?.cfg?.variants || [])
                      .filter((v) => v.src && isLiveBlobUrl(v.src))
                      .map((v) => [v.id, v.src as string])
                  );
                  let cfg = sanitizeModelConfig(compactVersionHistory(m.cfg));
                  if (cfg?.variants && liveVariantSrc.size) {
                    cfg = {
                      ...cfg,
                      variants: cfg.variants.map((v) =>
                        liveVariantSrc.has(v.id) ? { ...v, src: liveVariantSrc.get(v.id) } : v
                      ),
                    };
                  }
                  return {
                    ...m,
                    src: prevModel?.src && isLiveBlobUrl(prevModel.src) ? prevModel.src : m.src,
                    updated: normalizeTimestamp(m.updated),
                    cfg,
                  };
                }),
              };
            });
        // A change made here since the other tab saved is newer: it stays.
        setProjects((prev) => mergeNewerProjects(reloaded, prev || []));
      })
      .catch((err) => console.warn('Error refreshing projects:', err));
    return projects;
  }, [prefix, projects]);

  // Listen for project updates from other tabs
  useEffect(() => {
    const handleProjectsStorageUpdate = (e: any) => {
      if (e instanceof StorageEvent) {
        // Not the quick-start copy's own key: it is written before the full list
        // reaches IndexedDB. 'sm_projects_updated_time' follows that save.
        if (
          e.key === prefix + 'deleted_projects' ||
          e.key === 'sm_projects_updated_time' ||
          (e.key && e.key.startsWith('sm_project_'))
        ) {
          refreshProjects();
        }
      } else {
        // This store's own delete / archive / restore already set the new list.
        // Reloading it here would read localStorage, which is stale when the
        // list is too big for it, and would bring the project straight back.
        const d = (e as CustomEvent)?.detail;
        if (d && ('deleted' in d || 'archived' in d || 'restored' in d)) return;
        refreshProjects();
      }
    };

    window.addEventListener('storage', handleProjectsStorageUpdate);
    window.addEventListener('sm_projects_updated', handleProjectsStorageUpdate);
    return () => {
      window.removeEventListener('storage', handleProjectsStorageUpdate);
      window.removeEventListener('sm_projects_updated', handleProjectsStorageUpdate);
    };
  }, [prefix, refreshProjects]);

  // Watch for incoming user notifications (invite accepted, invite declined, invite received)
  useEffect(() => {
    if (!currentUser?.email) return;

    const notifiedIds = new Set<string>();

    const checkIncomingNotifications = () => {
      const userNotifs = db.getNotificationsForUser(currentUser.email);
      const unread = userNotifs.filter((n) => !n.read && !notifiedIds.has(n.id));

      if (unread.length > 0) {
        unread.forEach((n) => {
          notifiedIds.add(n.id);
          if (n.type === 'INVITE_ACCEPTED') {
            showToast(`🎉 ${n.message}`);
            refreshTeamMembers();
          } else if (n.type === 'INVITE_DECLINED') {
            showToast(`ℹ️ ${n.message}`);
          } else if (n.type === 'INVITE_RECEIVED') {
            showToast(`📩 ${n.title}: ${n.message}`);
          }
          db.markNotificationRead(n.id);
        });
      }
    };

    // Initial check
    checkIncomingNotifications();

    const handleNotifUpdate = () => {
      checkIncomingNotifications();
    };

    window.addEventListener('sm_notifications_updated', handleNotifUpdate);
    window.addEventListener('storage', handleNotifUpdate);
    return () => {
      window.removeEventListener('sm_notifications_updated', handleNotifUpdate);
      window.removeEventListener('storage', handleNotifUpdate);
    };
  }, [currentUser?.email, refreshTeamMembers]);

  // Cleanup toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Restore live binary Blob URLs from IndexedDB for models & variants uploaded by user
  useEffect(() => {
    let isCancelled = false;

    const restoreBlobs = async () => {
      let needsUpdate = false;

      // The full list lives in IndexedDB; the list shown so far is the slim
      // quick-start copy from localStorage (no version history, no inline
      // pictures). Read for this account directly: on an account switch the
      // `projects` in this closure still belong to the previous account.
      // A project deleted after a saved copy was written must not come back.
      let deletedIds = new Set<string>();
      try {
        deletedIds = new Set<string>(JSON.parse(localStorage.getItem(prefix + 'deleted_projects') || '[]'));
      } catch { }
      let baseProjects = (readQuickProjectList(prefix) || projects).filter(
        (p) => !isPredefinedProject(p) && !deletedIds.has(p.id)
      );
      try {
        const idbSnapshot = await readFullProjectList(prefix);
        if (idbSnapshot && Array.isArray(idbSnapshot) && !isCancelled) {
          const filteredIdb = idbSnapshot
            .filter((p) => !isPredefinedProject(p) && !deletedIds.has(p.id))
            .map((p) => ({
              ...p,
              models: (p.models || []).map((m) => ({ ...m, cfg: compactVersionHistory(m.cfg) })),
            }));
          // Preserve in-memory projects that aren't yet in the older IndexedDB snapshot
          const merged: ProjectItem[] = [...filteredIdb];
          for (const cur of baseProjects) {
            if (!merged.some((p) => p.id === cur.id)) {
              merged.push(cur);
            }
          }
          baseProjects = merged;
          needsUpdate = true;
        }
      } catch { }

      const updatedProjects = await Promise.all(
        (baseProjects || []).map(async (p) => {
          const updatedModels = await Promise.all(
            (p.models || []).map(async (m) => {
              let updatedSrc = m.src;
              let updatedMb = m.mb;
              if (m.src && (m.src.startsWith('blob:') || !m.src.startsWith('/models/'))) {
                const storedBlob = await getModelFile(m.id);
                if (storedBlob) {
                  updatedSrc = URL.createObjectURL(storedBlob);
                  registerLiveBlob(m.id, updatedSrc);
                  registerLiveBlob(updatedSrc, updatedSrc);
                  needsUpdate = true;
                  // The size shown is the saved file's own, so a lost or zero
                  // size is filled in again.
                  const realMb = bytesToMb(storedBlob.size);
                  if (realMb > 0 && (!m.mb || Math.abs(m.mb - realMb) > 0.01)) updatedMb = realMb;
                }
              }

              // Also restore variant 3D model blobs if uploaded
              let updatedCfg = m.cfg;
              if (m.cfg && m.cfg.variants) {
                const updatedVariants = await Promise.all(
                  m.cfg!.variants.map(async (v) => {
                    // The default variant ("c1") is NOT a separate asset — it
                    // mirrors the base model. It must never be looked up by its
                    // own id: that id is a hard-coded literal shared by every
                    // model, so a per-id lookup returns another model's file.
                    // Always re-point it at this model's restored base URL.
                    const isDefaultVariant =
                      v.id === 'c1' || v.id === 'default' || v.id === m.cfg!.variants![0]?.id;
                    if (isDefaultVariant) {
                      if (updatedSrc && updatedSrc !== v.src) {
                        needsUpdate = true;
                        return { ...v, src: updatedSrc };
                      }
                      return v;
                    }

                    if (v.src && (v.src.startsWith('blob:') || !v.src.startsWith('/models/'))) {
                      const vBlob = await getModelFile(v.id);
                      if (vBlob) {
                        needsUpdate = true;
                        const newVUrl = URL.createObjectURL(vBlob);
                        registerLiveBlob(v.id, newVUrl);
                        registerLiveBlob(newVUrl, newVUrl);
                        return { ...v, src: newVUrl, mb: bytesToMb(vBlob.size) || v.mb };
                      }
                    }
                    return v;
                  })
                );
                updatedCfg = { ...m.cfg, variants: updatedVariants };
              }

              if (updatedCfg && (!updatedCfg.scene?.limits || updatedCfg.scene.limits === 'horizon')) {
                updatedCfg = {
                  ...updatedCfg,
                  scene: {
                    ...updatedCfg.scene,
                    limits: 'free' as const,
                  },
                };
                needsUpdate = true;
              }

              // A model that kept a placeholder name takes its file's name.
              let updatedName = m.name;
              const v0: any = updatedCfg?.variants?.[0];
              const fileName: string | undefined =
                v0?.fileName || (v0?.name && !/^(variant|default)\b/i.test(v0.name) ? v0.name : undefined);
              if (updatedSrc && fileName && /^untitled( project| model)?$/i.test((m.name || '').trim())) {
                const fromFile = fileName.replace(/\.[^/.]+$/, '').trim();
                if (fromFile) {
                  updatedName = fromFile;
                  needsUpdate = true;
                }
              }

              return { ...m, name: updatedName, src: updatedSrc, mb: updatedMb, cfg: updatedCfg };
            })
          );
          const populatedModels = updatedModels.filter(
            (m) => (m.src && m.src.trim() !== '') || m.mb > 0
          );
          const finalModels = populatedModels.length > 0 ? populatedModels : updatedModels;
          if (finalModels.length !== updatedModels.length) {
            needsUpdate = true;
          }
          // A project that is still "Untitled Project" with a single named model
          // takes that model's name (live projects keep theirs: it is in the link).
          const only = finalModels.length === 1 ? finalModels[0] : null;
          const projectName =
            only &&
            (!p.name || /^untitled project$/i.test(p.name.trim())) &&
            !/^untitled( project| model)?$/i.test((only.name || '').trim()) &&
            !isProjectLive(p)
              ? only.name
              : p.name;
          if (projectName !== p.name) needsUpdate = true;
          return { ...p, name: projectName, models: finalModels };
        })
      );

      if (isCancelled) return;
      // From here on this tab saves the full list (see writeProjectList).
      markProjectListHydrated(prefix);
      // Always set it, so the full list (and, the first time, the move from
      // localStorage) gets saved. Projects created while this was loading stay.
      setProjects((prev) => {
        const current = prev || [];
        const loaded = new Set(updatedProjects.map((p) => p.id));
        const createdMeanwhile = current.filter(
          (p) => !loaded.has(p.id) && !deletedIds.has(p.id) && !isPredefinedProject(p)
        );
        // A change made while this loaded is newer than what was read: it stays.
        return [...mergeNewerProjects(updatedProjects, current), ...createdMeanwhile.filter((p) => !updatedProjects.some((u) => u.id === p.id))];
      });
    };

    // On failure the full list is not marked loaded, so the slim copy can never
    // be saved over it; changes still reach the quick-start copy.
    restoreBlobs().catch((err) => console.warn('Loading the saved projects failed:', err));

    return () => {
      isCancelled = true;
    };
  }, [userKey]);

  // Persist user-specific state whenever archived, activity, or org change.
  useEffect(() => {
    const writeLS = (key: string, value: unknown) => {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch { }
    };
    writeLS('archived', archived);
    writeLS('activity', activity);
    writeLS('org', org);
  }, [archived, activity, org, prefix]);

  // Debounced persistence for projects (prevents freezing the UI during rapid slider changes)
  // Nothing is saved before the full list has been loaded from IndexedDB, so
  // the slim quick-start copy shown first can never replace it.
  useEffect(() => {
    if (!isProjectListHydrated(prefix)) return;
    const flush = () => {
      void writeProjectList(prefix, projects);
    };

    const t = setTimeout(flush, 300);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);

    return () => {
      clearTimeout(t);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, [projects, prefix]);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    // Defer state update so calling showToast from child event handlers or hooks
    // never conflicts with React's active component render cycles.
    setTimeout(() => {
      setToastMessage(msg);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
      }, 3500);
    }, 0);
  }, []);

  const showUnsupportedModal = useCallback((fileName: string, projectColor?: string) => {
    setUnsupportedModalFile(fileName);
    setUnsupportedModalColor(projectColor);
  }, []);

  const closeUnsupportedModal = useCallback(() => {
    setUnsupportedModalFile(null);
    setUnsupportedModalColor(undefined);
  }, []);


  const addBudget = (cat: string, limit: number) => {
    setBudgets(prev => {
      const next = { ...prev, [cat]: limit };
      try {
        localStorage.setItem(prefix + 'budgets', JSON.stringify(next));
      } catch { }
      return next;
    });
  };

  const createProject = (
    name?: string,
    desc?: string,
    cat?: string,
    src?: string,
    mb?: number
  ): { projectId: string; modelId: string } => {
    const id = 'p' + Date.now();
    const modelId = 'm' + Date.now();
    const tints: ('blue' | 'orange' | 'purple' | 'green')[] = ['blue', 'orange', 'purple', 'green'];
    const tint = tints[projects.length % tints.length];
    const now = new Date().toISOString();

    const projName = (name && name.trim()) || 'Untitled Project';
    const modelName = (name && name.trim()) || 'Untitled Model';
    const modelSrc = src || '';

    const initialModelCfg = getDefaultSceneConfig(modelSrc, modelName, mb || 0);
    initialModelCfg.scene = {
      ...initialModelCfg.scene,
      ground: !!modelSrc,
      // Off in an empty project; importing the first model turns it on.
      shadow: !!modelSrc,
      shadowIntensity: 1,
      limits: 'free',
    };
    initialModelCfg.camera = { orbit: '28deg 74deg 120%', fov: 29 };
    initialModelCfg.hotspots = [];

    const initialModel: ModelItem = {
      id: modelId,
      name: modelName,
      src: modelSrc,
      status: 'draft',
      mb: mb || 0,
      updated: now,
      cfg: initialModelCfg,
    };

    const newP: ProjectItem = {
      id,
      name: projName,
      desc: (desc && desc.trim()) || '',
      cat: cat && cat !== 'Choose category' && cat !== 'Choose Category' ? cat : '',
      created: now,
      updatedAt: now,
      tint,
      models: [initialModel],
      ownerUsername: currentUser?.username || currentUser?.email?.split('@')[0] || 'user',
      // A new project is private until the owner turns on Share to web.
      shareToWeb: false,
      isPrivateRestrictOn: false,
    };

    // Save straight away (quick-start copy at once, full list to IndexedDB) so a
    // newly opened window/tab sees it on first tick. Built from the full list in
    // memory, never from the slim localStorage copy.
    void writeProjectList(prefix, [...(projectsRef.current || projects || []).filter((p) => p.id !== id), newP]);

    try {
      const rawDeleted = localStorage.getItem(prefix + 'deleted_projects');
      if (rawDeleted) {
        const deletedList: string[] = JSON.parse(rawDeleted);
        if (deletedList.includes(id)) {
          const nextDeleted = deletedList.filter((d) => d !== id);
          localStorage.setItem(prefix + 'deleted_projects', JSON.stringify(nextDeleted));
          saveJSONRecord(prefix + 'deleted_projects', nextDeleted).catch(() => { });
        }
      }
      localStorage.setItem(`sm_project_${id}`, JSON.stringify(newP));
    } catch { }

    setProjects(prev => {
      const next = [...(prev || []).filter((p) => p.id !== id), newP];
      return next;
    });
    showToast(`${newP.name} created`);
    return { projectId: id, modelId };
  };

  const renameProject = (projectId: string, newName: string) => {
    // A live project's name is part of its public link, so it stays as published.
    if (isProjectLive((projects || []).find((p) => p.id === projectId))) {
      showToast('This project is live, so its name can no longer be changed');
      return;
    }
    const now = new Date().toISOString();
    setProjects(prev =>
      (prev || []).map(p => (p.id === projectId ? { ...p, name: newName, updatedAt: now } : p))
    );
    showToast('Project renamed');
  };

  const updateProjectCategory = (projectId: string, cat: string, silent = false) => {
    const now = new Date().toISOString();
    setProjects(prev =>
      (prev || []).map(p => (p.id === projectId ? { ...p, cat, updatedAt: now } : p))
    );
    if (!silent) {
      showToast(`Category updated to ${cat}`);
    }
  };

  const setProjectShareToWeb = (projectId: string, enabled: boolean) => {
    const now = new Date().toISOString();
    setProjects((prev) =>
      (prev || []).map((p) =>
        p.id === projectId
          ? {
            ...p,
            shareToWeb: enabled,
            updatedAt: now,
          }
          : p
      )
    );
  };

  const setProjectPrivateRestrict = (projectId: string, enabled: boolean) => {
    const now = new Date().toISOString();
    setProjects((prev) =>
      (prev || []).map((p) =>
        p.id === projectId
          ? {
            ...p,
            isPrivateRestrictOn: enabled,
            updatedAt: now,
          }
          : p
      )
    );
  };

  // Which entries (3D viewer, AR view, virtual try-on) show on the published
  // page. Unset entries default to on, so a project untouched by this keeps
  // looking exactly as it did before.
  const setProjectViewerModes = (
    projectId: string,
    modes: { viewer3d?: boolean; arView?: boolean; virtualTryOn?: boolean }
  ) => {
    const now = new Date().toISOString();
    setProjects((prev) =>
      (prev || []).map((p) =>
        p.id === projectId
          ? {
            ...p,
            viewerModes: { ...(p.viewerModes || {}), ...modes },
            updatedAt: now,
          }
          : p
      )
    );
  };

  // Moves projects to the Recycle bin in one update (a loop of single moves would
  // each start from the same list and undo one another). Their 3D files stay in
  // the browser until the bin entry is deleted for good.
  const deleteProjects = (projectIds: string[]) => {
    const ids = new Set(projectIds.filter(Boolean));
    if (ids.size === 0) return;
    const list = projects || [];
    const removed = list.map((p, index) => ({ p, index })).filter(({ p }) => ids.has(p.id));
    if (removed.length === 0) return;

    const nextList = list.filter(p => !ids.has(p.id));
    setProjects(nextList);

    // The deleted list keeps these projects from being re-saved by an editor
    // still open in another tab, or read back from an older saved copy;
    // restoring takes them off it. It is small, so it is written first and on
    // its own: the full project list often doesn't fit in localStorage, and a
    // failed write there must not stop the delete from being recorded.
    try {
      const rawDeleted = localStorage.getItem(prefix + 'deleted_projects');
      const deletedList: string[] = rawDeleted ? JSON.parse(rawDeleted) : [];
      let changed = false;
      ids.forEach(id => {
        if (!deletedList.includes(id)) {
          deletedList.push(id);
          changed = true;
        }
      });
      if (changed) {
        try {
          localStorage.setItem(prefix + 'deleted_projects', JSON.stringify(deletedList));
        } catch (err) {
          console.warn('Could not record deleted projects in localStorage:', err);
        }
        saveJSONRecord(prefix + 'deleted_projects', deletedList).catch(() => { });
      }
    } catch (err) {
      console.warn('Failed to read the deleted projects list:', err);
    }
    void writeProjectList(prefix, nextList);
    ids.forEach(id => {
      try {
        localStorage.removeItem(`sm_project_${id}`);
      } catch { }
    });

    const now = new Date().toISOString();
    setRecycleBin(prev => [
      ...removed.map(({ p, index }): RecycleBinEntry => {
        const { models, ...meta } = p;
        return {
          id: `bin_${p.id}_${Date.now()}`,
          kind: 'project',
          origin: 'projects',
          deletedAt: now,
          project: meta,
          models: models || [],
          index,
        };
      }),
      ...prev,
    ]);

    try {
      localStorage.setItem('sm_projects_updated_time', String(Date.now()));
      ids.forEach(id => {
        window.dispatchEvent(new CustomEvent('sm_projects_updated', { detail: { projectId: id, deleted: true } }));
      });
    } catch { }

    showToast(
      removed.length === 1
        ? `"${removed[0].p.name || 'Project'}" moved to Recycle bin`
        : `${removed.length} projects moved to Recycle bin`
    );
  };

  const deleteProject = (projectId: string) => deleteProjects([projectId]);

  // Project details (name, category, publish info...) of archived projects, so
  // restoring brings the project back exactly as it was.
  const readArchivedProjectMeta = (): Record<string, Omit<ProjectItem, 'models'>> => {
    try {
      return JSON.parse(localStorage.getItem(prefix + 'archived_project_meta') || '{}') || {};
    } catch {
      return {};
    }
  };
  const writeArchivedProjectMeta = (meta: Record<string, Omit<ProjectItem, 'models'>>) => {
    try {
      localStorage.setItem(prefix + 'archived_project_meta', JSON.stringify(meta));
    } catch { }
  };

  const archiveProject = (projectId: string) => {
    const f = projects.find(p => p.id === projectId);
    if (!f) return;
    const { models: _models, ...projectMeta } = f;
    writeArchivedProjectMeta({ ...readArchivedProjectMeta(), [projectId]: projectMeta });
    if (f.models && f.models.length > 0) {
      const archivedItems: ModelItem[] = f.models.map(m => ({
        ...m,
        pid: f.id,
        pname: f.name,
      }));
      setArchived(prev => [...archivedItems, ...(prev || [])]);
      try {
        localStorage.setItem(prefix + 'archived', JSON.stringify([...archivedItems, ...(archived || [])]));
      } catch { }
    }
    const nextList = (projects || []).filter(p => p.id !== projectId);
    setProjects(nextList);
    void writeProjectList(prefix, nextList);
    try {
      localStorage.removeItem(`sm_project_${projectId}`);
      localStorage.setItem('sm_projects_updated_time', String(Date.now()));
      window.dispatchEvent(new CustomEvent('sm_projects_updated', { detail: { projectId, archived: true } }));
    } catch { }
    showToast(`Project "${f.name}" moved to archive`);
  };

  const restoreProject = (projectId: string) => {
    if (projects.some(p => p.id === projectId)) return;
    const items = (archived || []).filter(m => m.pid === projectId);
    if (items.length === 0) return;
    const meta = readArchivedProjectMeta();
    const now = new Date().toISOString();
    const restored: ProjectItem = {
      id: projectId,
      name: items[0].pname || 'Untitled Project',
      desc: '',
      cat: '',
      created: now,
      tint: 'blue',
      ...(meta[projectId] || {}),
      updatedAt: now,
      models: items.map(({ pid: _pid, pname: _pname, ...m }) => ({ ...m, updated: now })),
    };
    const nextArchived = (archived || []).filter(m => m.pid !== projectId);
    const nextList = [restored, ...(projects || [])];
    setArchived(nextArchived);
    setProjects(nextList);
    const { [projectId]: _done, ...restMeta } = meta;
    writeArchivedProjectMeta(restMeta);
    void writeProjectList(prefix, nextList);
    try {
      localStorage.setItem(prefix + 'archived', JSON.stringify(nextArchived));
      localStorage.setItem('sm_projects_updated_time', String(Date.now()));
      window.dispatchEvent(new CustomEvent('sm_projects_updated', { detail: { projectId, archived: false } }));
    } catch { }
    showToast(`Project "${restored.name}" restored from archive`);
  };

  const findModel = useCallback((id: string) => {
    if (!id) return null;
    // 1. Direct model ID match
    for (const p of projects || []) {
      const m = (p.models || []).find(x => x.id === id);
      if (m) return { project: p, model: m };
    }
    // 2. Project ID or sanitized project name match
    const normId = id.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const p of projects || []) {
      const pNorm = p.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (p.id === id || pNorm === normId || p.id.toLowerCase() === id.toLowerCase()) {
        if (p.models && p.models.length > 0) {
          return { project: p, model: p.models[0] };
        }
      }
    }
    // 3. Check localStorage directly if state hasn't hydrated yet (e.g. freshly opened tab)
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = localStorage.getItem(prefix + 'projects');
        if (raw) {
          const list: ProjectItem[] = JSON.parse(raw);
          for (const p of list || []) {
            const m = (p.models || []).find((x) => x.id === id);
            if (m) return { project: p, model: m };
          }
        }
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('sm_project_')) {
            const p: ProjectItem = JSON.parse(localStorage.getItem(k) || '{}');
            const m = (p.models || []).find((x) => x.id === id);
            if (m) return { project: p, model: m };
          }
        }
      } catch { }
    }
    const arch = (archived || []).find(x => x.id === id);
    if (arch) {
      const pid = (arch as any).pid;
      const meta = pid ? readArchivedProjectMeta()[pid] : undefined;
      const archProj: ProjectItem = (pid && (projects || []).find(p => p.id === pid)) || {
        id: pid || 'p1',
        name: (arch as any).pname || 'General',
        desc: '',
        cat: '',
        created: '',
        tint: 'blue',
        ...(meta || {}),
        models: (archived || []).filter(x => (x as any).pid === pid),
      };
      return { project: archProj, model: arch };
    }
    return null;
  }, [projects, archived, prefix]);

  const findProject = useCallback((id: string): ProjectItem | null => {
    if (!id) return null;
    // 1. Direct project ID match
    const exact = (projects || []).find((p) => p.id === id);
    if (exact) return exact;

    // Check localStorage direct project if not in state yet
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const direct = localStorage.getItem(`sm_project_${id}`);
        if (direct) {
          const parsed: ProjectItem = JSON.parse(direct);
          if (parsed && parsed.id === id) return parsed;
        }
        const raw = localStorage.getItem(prefix + 'projects');
        if (raw) {
          const list: ProjectItem[] = JSON.parse(raw);
          const f = list.find((p) => p.id === id);
          if (f) return f;
        }
      } catch { }
    }

    // 2. Normalized name or slug match in current projects
    const normId = id.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const p of projects || []) {
      const pNorm = (p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const pSlug = (p.projectSlug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (p.id === id || pNorm === normId || pSlug === normId) {
        return p;
      }
    }

    // 3. Fast in-memory check in db.getLiveProjects()
    const liveList = db.getLiveProjects();
    const lp = liveList.find((p) => {
      const lpNorm = p.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const lpUrl = (p.publicUrl || '').toLowerCase();
      return (
        p.id === id ||
        lpNorm === normId ||
        lpUrl.includes(normId) ||
        (p.publicUrl && p.publicUrl.endsWith('/' + id))
      );
    });

    if (lp) {
      const isProd3 = lp.id.includes('prod3') || lp.name.toLowerCase().includes('product-3');
      const modelName = isProd3 ? 'nike_air_zoom_pegasus_36' : (lp.category === 'Footwear' ? 'pro_footwear_runner' : `${lp.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_model`);
      const modelSrc = isProd3 || lp.category === 'Footwear'
        ? 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/MaterialsVariantsShoe/glTF-Binary/MaterialsVariantsShoe.glb'
        : (lp.category === 'Watches'
          ? 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/ToyCar/glTF-Binary/ToyCar.glb'
          : 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb');

      return {
        id: lp.id,
        name: lp.name.replace(/ Collection$/i, '').trim() || lp.name,
        desc: lp.desc || `${lp.modelsCount} interactive 3D assets configured`,
        cat: lp.category || 'Other',
        created: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tint: 'blue',
        models: [
          {
            id: `m_${lp.id}`,
            name: modelName,
            src: modelSrc,
            status: 'draft',
            mb: 5.8,
            updated: new Date().toISOString(),
            cfg: getDefaultSceneConfig(modelSrc, modelName, 5.8),
          },
        ],
        ownerUsername: lp.ownerUsername,
        publicUrl: lp.publicUrl,
      };
    }

    // 4. Fallback: Scan cross-user localStorage projects only if needed
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('supermajor_') && key.endsWith('_projects')) {
          try {
            const list: ProjectItem[] = JSON.parse(localStorage.getItem(key) || '[]');
            if (Array.isArray(list)) {
              const match = list.find((p) => {
                const pNorm = (p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const pSlug = (p.projectSlug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                return p.id === id || pNorm === normId || pSlug === normId;
              });
              if (match) return match;
            }
          } catch { }
        }
      }
    }

    return null;
  }, [projects]);

  const getAllModels = useCallback(() => {
    return (projects || []).flatMap(p =>
      (p.models || []).map(m => ({
        ...m,
        pid: p.id,
        pname: p.name,
      }))
    );
  }, [projects]);

  const models = useMemo(() => getAllModels(), [getAllModels]);

  const addModelToProject = (projectId: string, modelData: Omit<ModelItem, 'id' | 'updated'>): string => {
    const newId = 'm' + Date.now();
    const baseCfg = modelData.cfg || getDefaultSceneConfig();
    const existingDefaultVariant = baseCfg.variants?.find((v) => v.id === 'c1' || v.id === 'default');
    const defaultVariantLabel =
      existingDefaultVariant?.label && existingDefaultVariant.label !== 'Default'
        ? existingDefaultVariant.label
        : modelData.src && modelData.name && modelData.name !== 'Untitled' && modelData.name !== 'Untitled Model'
          ? modelData.name
          : 'Default';
    const configWithDefaultVariant: SceneConfig = {
      ...baseCfg,
      variants: [
        {
          id: 'c1',
          label: defaultVariantLabel,
          hex: '#E8E3D7',
          src: modelData.src,
          fileName: `${modelData.name}.glb`,
          mb: modelData.mb,
          thumbnail: modelData.thumbnail,
          customImage: modelData.customImage,
        },
        ...(baseCfg.variants ? baseCfg.variants.filter((v) => v.id !== 'c1') : []),
      ],
      activeVariant: 'c1',
    };

    const now = new Date().toISOString();
    const newModel: ModelItem = {
      ...modelData,
      id: newId,
      updated: now,
      cfg: ensureVariantSettings(configWithDefaultVariant),
      thumbnail: modelData.thumbnail,
      customImage: modelData.customImage,
    };

    setProjects(prev =>
      (prev || []).map(p => {
        if (p.id === projectId) {
          // Prune any unpopulated placeholder models with no file/src
          const existingModels = (p.models || []).filter(
            (m) => (m.src && m.src.trim() !== '') || m.mb > 0
          );
          return {
            ...p,
            updatedAt: now,
            models: [newModel, ...existingModels],
          };
        }
        return p;
      })
    );

    setActivity(prev => [
      {
        id: 'a' + Date.now(),
        type: 'draft',
        title: `${newModel.name} uploaded`,
        user: currentUser?.firstName || 'User',
        timeAgo: 'just now',
      },
      ...(prev || []),
    ]);

    return newId;
  };

  const updateModel = (modelId: string, updater: (prev: ModelItem) => ModelItem) => {
    const now = new Date().toISOString();
    const isArchivedModel =
      (archived || []).some(m => m.id === modelId) &&
      !(projects || []).some(p => (p.models || []).some(m => m.id === modelId));
    if (isArchivedModel) {
      setArchived(prev => (prev || []).map(m => (m.id === modelId ? { ...updater(m), updated: now } : m)));
      return;
    }
    setProjects(prev => {
      const list = prev || [];
      const hasAnywhere = list.some(p => (p.models || []).some(m => m.id === modelId));
      if (!hasAnywhere) {
        return list;
      }

      return list.map(p => {
        const hasModel = (p.models || []).some(m => m.id === modelId);
        if (!hasModel) return p;
        return {
          ...p,
          updatedAt: now,
          models: (p.models || []).map(m => {
            if (m.id !== modelId) return m;
            const updated = updater(m);
            return {
              ...updated,
              updated: updated.updated && updated.updated !== 'just now' && updated.updated !== m.updated
                ? updated.updated
                : now,
            };
          }),
        };
      });
    });
  };

  const duplicateModel = (modelId: string) => {
    const f = findModel(modelId);
    if (!f) return;
    const now = new Date().toISOString();
    const dupe: ModelItem = {
      ...f.model,
      id: 'm' + Date.now(),
      name: f.model.name + ' copy',
      status: 'draft',
      updated: now,
      // The copy gets its own link name when it is first published.
      publicSlug: undefined,
      // Deep-clone the config so the copy owns its own scene, variants, hotspots
      // and materials — a shared reference means editing one model silently
      // rewrites the other's settings.
      cfg: f.model.cfg ? JSON.parse(JSON.stringify(f.model.cfg)) : f.model.cfg,
    };
    setProjects(prev =>
      (prev || []).map(p => (p.id === f.project.id ? { ...p, updatedAt: now, models: [...(p.models || []), dupe] } : p))
    );
    showToast('Duplicated');
  };

  const archiveModel = (modelId: string) => {
    const f = findModel(modelId);
    if (!f) return;
    setProjects(prev =>
      (prev || []).map(p =>
        p.id === f.project.id ? { ...p, models: (p.models || []).filter(m => m.id !== modelId) } : p
      )
    );
    const archivedItem: ModelItem = {
      ...f.model,
      pid: f.project.id,
      pname: f.project.name,
    };
    setArchived(prev => [archivedItem, ...(prev || [])]);
    showToast('Model moved to archive');
  };

  const restoreModel = (modelId: string, targetProjectId?: string) => {
    const item = (archived || []).find(x => x.id === modelId);
    if (!item) return;

    const pid = targetProjectId || item.pid || (projects && projects[0]?.id) || 'p1';
    const now = new Date().toISOString();

    const restoredItem: ModelItem = {
      id: item.id,
      name: item.name,
      src: item.src,
      status: item.status || 'draft',
      mb: item.mb,
      updated: now,
      cfg: item.cfg,
      publicSlug: item.publicSlug,
    };

    setArchived(prev => (prev || []).filter(x => x.id !== modelId));

    setProjects(prev => {
      const list = prev || [];
      const targetExists = list.some(p => p.id === pid);

      if (targetExists) {
        return list.map(p => {
          if (p.id === pid) {
            return {
              ...p,
              updatedAt: now,
              models: [restoredItem, ...(p.models || []).filter(m => m.id !== modelId)],
            };
          }
          return p;
        });
      }

      if (list.length > 0) {
        return list.map((p, idx) => {
          if (idx === 0) {
            return {
              ...p,
              updatedAt: now,
              models: [restoredItem, ...(p.models || []).filter(m => m.id !== modelId)],
            };
          }
          return p;
        });
      }

      return [
        {
          id: pid,
          name: item.pname || 'General',
          desc: 'Restored project',
          cat: 'Eyewear',
          created: now,
          updatedAt: now,
          tint: 'blue',
          models: [restoredItem],
        },
      ];
    });

    showToast('Model restored from archive');
  };

  const restoreModels = (modelIds: string[]) => {
    const idSet = new Set(modelIds);
    const items = (archived || []).filter((x) => idSet.has(x.id));
    if (items.length === 0) return;

    const now = new Date().toISOString();
    setArchived((prev) => (prev || []).filter((x) => !idSet.has(x.id)));

    setProjects((prev) => {
      let next = [...(prev || [])];
      for (const item of items) {
        const pid = item.pid || next[0]?.id || 'p1';
        const restoredItem: ModelItem = {
          id: item.id,
          name: item.name,
          src: item.src,
          status: item.status || 'draft',
          mb: item.mb,
          updated: now,
          cfg: item.cfg,
          publicSlug: item.publicSlug,
        };
        if (next.some((p) => p.id === pid)) {
          next = next.map((p) =>
            p.id === pid
              ? { ...p, updatedAt: now, models: [restoredItem, ...(p.models || []).filter((m) => m.id !== item.id)] }
              : p
          );
        } else if (next.length > 0) {
          next = next.map((p, idx) =>
            idx === 0
              ? { ...p, updatedAt: now, models: [restoredItem, ...(p.models || []).filter((m) => m.id !== item.id)] }
              : p
          );
        } else {
          next = [
            {
              id: pid,
              name: item.pname || 'General',
              desc: 'Restored project',
              cat: 'Eyewear',
              created: now,
              updatedAt: now,
              tint: 'blue',
              models: [restoredItem],
            },
          ];
        }
      }
      return next;
    });

    showToast(items.length === 1 ? 'Model restored from archive' : `${items.length} models unarchived`);
  };

  // ---- Recycle bin -------------------------------------------------------
  // Kept in IndexedDB (entries hold whole model settings, too big for
  // localStorage). The ids of binned models are mirrored to localStorage so an
  // editor tab still open on one does not save it back into its project.
  const [recycleBin, setRecycleBin] = useState<RecycleBinEntry[]>([]);
  const [binReadyFor, setBinReadyFor] = useState<string | null>(null);
  const recycleBinRef = useRef(recycleBin);
  recycleBinRef.current = recycleBin;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const archivedRef = useRef(archived);
  archivedRef.current = archived;

  useEffect(() => {
    let cancelled = false;
    setBinReadyFor(null);
    // Ask the browser not to clear stored 3D files when space runs low.
    try {
      (navigator as any).storage?.persist?.();
    } catch { }
    getJSONRecord<RecycleBinEntry[]>(prefix + 'recycle_bin').then((saved) => {
      if (cancelled) return;
      if (Array.isArray(saved)) {
        setRecycleBin(saved);
        setBinReadyFor(prefix);
        return;
      }
      // Nothing read back. If models are known to be in the bin, the read
      // failed: leave saving off so the stored bin is not overwritten.
      let knownIds: string[] = [];
      try {
        knownIds = JSON.parse(localStorage.getItem(prefix + 'binned_model_ids') || '[]');
      } catch { }
      setRecycleBin([]);
      if (!Array.isArray(knownIds) || knownIds.length === 0) setBinReadyFor(prefix);
      else console.warn('[store] Recycle bin could not be read; changes to it will not be saved this session.');
    });
    return () => {
      cancelled = true;
    };
  }, [prefix]);

  useEffect(() => {
    if (binReadyFor !== prefix) return;
    saveJSONRecord(prefix + 'recycle_bin', recycleBin).catch(() => { });
    try {
      localStorage.setItem(prefix + 'binned_model_ids', JSON.stringify(recycleBin.flatMap(e => e.models.map(m => m.id))));
    } catch { }
  }, [recycleBin, binReadyFor, prefix]);

  const removeFromDeletedProjects = (projectId: string) => {
    try {
      const raw = localStorage.getItem(prefix + 'deleted_projects');
      const list: string[] = raw ? JSON.parse(raw) : [];
      if (!list.includes(projectId)) return;
      const next = list.filter(id => id !== projectId);
      localStorage.setItem(prefix + 'deleted_projects', JSON.stringify(next));
      saveJSONRecord(prefix + 'deleted_projects', next).catch(() => { });
    } catch { }
  };

  const insertAt = <T,>(list: T[], index: number, items: T[]): T[] => {
    const next = [...list];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, ...items);
    return next;
  };

  /** Moves one model (from a project or from the archive) to the Recycle bin. */
  const moveModelToBin = (modelId: string) => {
    const now = new Date().toISOString();
    const owner = (projects || []).find(p => (p.models || []).some(m => m.id === modelId));
    if (owner) {
      const index = owner.models.findIndex(m => m.id === modelId);
      const model = owner.models[index];
      const { models: _models, ...meta } = owner;
      setProjects(prev =>
        (prev || []).map(p =>
          p.id === owner.id ? { ...p, updatedAt: now, models: (p.models || []).filter(m => m.id !== modelId) } : p
        )
      );
      setRecycleBin(prev => [
        { id: `bin_${modelId}_${Date.now()}`, kind: 'model', origin: 'projects', deletedAt: now, project: meta, models: [model], index },
        ...prev,
      ]);
      showToast(`"${model.name}" moved to Recycle bin`);
      return;
    }

    const aIndex = (archived || []).findIndex(m => m.id === modelId);
    if (aIndex < 0) return;
    const item = archived[aIndex];
    const pid = item.pid || `p_${modelId}`;
    const meta: Omit<ProjectItem, 'models'> = readArchivedProjectMeta()[pid] || {
      id: pid,
      name: item.pname || 'Untitled Project',
      desc: '',
      cat: '',
      created: now,
      tint: 'blue',
    };
    setArchived(prev => (prev || []).filter(m => m.id !== modelId));
    setRecycleBin(prev => [
      { id: `bin_${modelId}_${Date.now()}`, kind: 'model', origin: 'archived', deletedAt: now, project: { ...meta, id: pid }, models: [item], index: aIndex },
      ...prev,
    ]);
    showToast(`"${item.name}" moved to Recycle bin`);
  };

  /**
   * Puts a bin entry back where it was deleted from, with its 3D files.
   * `withProject` restores a model's project too when that is also in the bin.
   */
  const restoreFromBin = async (entryId: string, options?: { withProject?: boolean }) => {
    const entry = recycleBinRef.current.find(e => e.id === entryId);
    if (!entry) return;
    const pid = entry.project.id;
    const parentEntry =
      entry.kind === 'model' && entry.origin === 'projects' && options?.withProject
        ? recycleBinRef.current.find(e => e.kind === 'project' && e.origin === 'projects' && e.project.id === pid) || null
        : null;

    // 3D files first, so the restored models open with their files.
    const toCheck = [...entry.models, ...(parentEntry?.models || [])];
    const missing: string[] = [];
    for (const m of toCheck) {
      if (!(await ensureModelFiles(entry.project, m))) missing.push(m.name);
    }

    const now = new Date().toISOString();
    const stripArchive = ({ pid: _pid, pname: _pname, ...m }: ModelItem) => m;
    const toArchived = (models: ModelItem[]) => models.map(m => ({ ...m, pid, pname: entry.project.name }));

    if (entry.origin === 'archived') {
      const items = toArchived(entry.models);
      setArchived(prev => insertAt((prev || []).filter(m => !items.some(i => i.id === m.id)), entry.index, items));
      const meta = readArchivedProjectMeta();
      if (!meta[pid]) writeArchivedProjectMeta({ ...meta, [pid]: entry.project });
    } else if (entry.kind === 'project') {
      removeFromDeletedProjects(pid);
      setProjects(prev => {
        const list = prev || [];
        const existing = list.find(p => p.id === pid);
        if (existing) {
          return list.map(p =>
            p.id === pid ? { ...p, models: [...p.models, ...entry.models.filter(m => !p.models.some(x => x.id === m.id))] } : p
          );
        }
        return insertAt(list, entry.index, [{ ...entry.project, updatedAt: now, models: entry.models }]);
      });
    } else {
      const model = stripArchive(entry.models[0]);
      const projectLive = (projectsRef.current || []).some(p => p.id === pid);
      const projectArchived = (archivedRef.current || []).some(m => m.pid === pid);
      if (projectLive) {
        setProjects(prev =>
          (prev || []).map(p =>
            p.id === pid
              ? { ...p, updatedAt: now, models: insertAt((p.models || []).filter(m => m.id !== model.id), entry.index, [model]) }
              : p
          )
        );
      } else if (projectArchived) {
        setArchived(prev => [...toArchived([model]), ...(prev || []).filter(m => m.id !== model.id)]);
      } else if (parentEntry) {
        removeFromDeletedProjects(pid);
        const models = insertAt(parentEntry.models.filter(m => m.id !== model.id), entry.index, [model]);
        setProjects(prev => insertAt(prev || [], parentEntry.index, [{ ...parentEntry.project, updatedAt: now, models }]));
      } else {
        // Its project is gone: bring the project back with this model in it.
        removeFromDeletedProjects(pid);
        setProjects(prev => [{ ...entry.project, updatedAt: now, models: [model] }, ...(prev || [])]);
      }
    }

    setRecycleBin(prev => prev.filter(e => e.id !== entry.id && e.id !== parentEntry?.id));
    try {
      localStorage.setItem('sm_projects_updated_time', String(Date.now()));
      window.dispatchEvent(new CustomEvent('sm_projects_updated', { detail: { projectId: pid, restored: true } }));
    } catch { }

    const name = entry.kind === 'project' ? entry.project.name : entry.models[0]?.name;
    const where = entry.origin === 'archived' ? 'Archived' : entry.kind === 'project' ? 'Home' : `"${entry.project.name}"`;
    showToast(
      missing.length > 0
        ? `"${name}" restored, but the 3D file for ${missing.join(', ')} could not be found. Import it again in the editor.`
        : `"${name}" restored to ${where}`
    );
  };

  /**
   * Removes bin entries for good, with their 3D files. A file is kept while any
   * other model still uses it (a duplicated model shares its variants' files).
   */
  const deleteFromBinForever = (entryIds: string[]) => {
    const ids = new Set(entryIds);
    const doomed = recycleBinRef.current.filter(e => ids.has(e.id));
    if (doomed.length === 0) return;
    const remaining = recycleBinRef.current.filter(e => !ids.has(e.id));

    const inUse = new Set<string>();
    const markUsed = (m: ModelItem) => modelFileKeys(m).forEach(k => inUse.add(k));
    (projectsRef.current || []).forEach(p => (p.models || []).forEach(markUsed));
    (archivedRef.current || []).forEach(markUsed);
    remaining.forEach(e => e.models.forEach(markUsed));
    try {
      const saved: ProjectItem[] = JSON.parse(localStorage.getItem(prefix + 'projects') || '[]');
      saved.forEach(p => (p.models || []).forEach(markUsed));
    } catch { }

    doomed.forEach(e =>
      e.models.forEach(m =>
        modelFileKeys(m).forEach(k => {
          if (inUse.has(k)) return;
          inUse.add(k);
          deleteModelFile(k);
        })
      )
    );

    doomed
      .filter(e => e.kind === 'project')
      .forEach(e => {
        const stillThere =
          (projectsRef.current || []).some(p => p.id === e.project.id) || remaining.some(r => r.project.id === e.project.id);
        if (!stillThere) {
          try {
            db.deleteLiveProject(e.project.id);
          } catch { }
        }
      });

    setRecycleBin(remaining);
  };

  // Entries older than RECYCLE_BIN_DAYS are removed when the app opens and
  // hourly while it stays open (a browser cannot run jobs while it is closed).
  const deleteFromBinForeverRef = useRef(deleteFromBinForever);
  deleteFromBinForeverRef.current = deleteFromBinForever;
  useEffect(() => {
    if (binReadyFor !== prefix) return;
    const purgeExpired = () => {
      const cutoff = Date.now() - RECYCLE_BIN_DAYS * 24 * 60 * 60 * 1000;
      const expired = recycleBinRef.current.filter(e => Date.parse(e.deletedAt) < cutoff).map(e => e.id);
      if (expired.length > 0) deleteFromBinForeverRef.current(expired);
    };
    const first = setTimeout(purgeExpired, 5000);
    const hourly = setInterval(purgeExpired, 60 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(hourly);
    };
  }, [binReadyFor, prefix]);

  const deleteModelPermanently = (modelId: string, options?: { silent?: boolean }) => {
    deleteModelFile(modelId);
    setProjects(prev =>
      (prev || []).map(p => ({
        ...p,
        models: (p.models || []).filter(m => m.id !== modelId),
      }))
    );
    setArchived(prev => (prev || []).filter(m => m.id !== modelId));
    if (!options?.silent) showToast('Model deleted permanently');
  };

  const publishModel = (modelId: string) => {
    const f = findModel(modelId);
    if (!f) return;

    updateModel(modelId, (prev) => ({
      ...prev,
      status: 'published',
      updated: 'just now',
    }));

    const proj = f.project;
    const ownerUsername = proj.ownerUsername || currentUser?.username || currentUser?.email?.split('@')[0] || 'user';
    const liveUrl = `/v/${modelId}`;

    setProjects((prev) =>
      (prev || []).map((p) =>
        p.id === proj.id
          ? {
            ...p,
            status: 'published',
            published: true,
            publicUrl: p.publicUrl || liveUrl,
            ownerUsername,
          }
          : p
      )
    );

    db.saveLiveProject({
      id: proj.id,
      name: proj.name,
      desc: proj.desc,
      category: proj.cat || 'Eyewear',
      ownerUsername,
      ownerName: `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() || (ownerUsername === 'client' ? 'Sasikumar Raman (userclient)' : ownerUsername),
      ownerEmail: currentUser?.email || `${ownerUsername}@supermajor.io`,
      ownerRole: currentUser?.roleType || 'USER',
      status: 'Live',
      publicUrl: liveUrl,
      modelsCount: proj.models?.length || 1,
      trianglesBudget: budgets[proj.cat || 'Eyewear'] || 60000,
      publishedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 'v1.0.0',
    });

    setActivity(prev => [
      {
        id: 'a' + Date.now(),
        type: 'published',
        title: `${f.model.name} published`,
        user: currentUser?.firstName || 'User',
        timeAgo: 'just now',
      },
      ...(prev || []),
    ]);

    showToast(`Published — live at /v/${modelId}`);
  };

  // Whole-project publish — called for local-first publication and updated when S3 completes.
  const publishProject = (
    projectId: string,
    meta: {
      version: string;
      revision?: number;
      publishId?: string;
      publishStatus?: PublishStatus;
      publishedAt: string;
      updatedAt?: string;
      publicUrl: string;
      canonicalUrl?: string;
      ownerUsername?: string;
      projectSlug?: string;
      modelSlugs?: Record<string, string>;
    },
  ) => {
    const proj = (projects || []).find((p) => p.id === projectId);
    if (!proj) return;

    const now = new Date().toISOString();
    const effectiveRevision = meta.revision ?? (parseInt(meta.version, 10) || 1);
    setProjects((prev) =>
      (prev || []).map((p) =>
        p.id === projectId
          ? {
            ...p,
            status: 'published',
            publishStatus: meta.publishStatus || 'published',
            published: true,
            // Publishing puts the project on the web (the live link shows from now).
            shareToWeb: true,
            publishedAt: p.publishedAt || meta.publishedAt || now,
            updatedAt: meta.updatedAt || now,
            publishedVersion: meta.version,
            publishedRevision: effectiveRevision,
            publishedProjectId: projectId,
            ownerUsername: p.ownerUsername || meta.ownerUsername,
            // The link name is fixed on the first publish; every update reuses it.
            projectSlug: p.projectSlug || meta.projectSlug,
            publicUrl: meta.publicUrl,
            canonicalUrl: meta.canonicalUrl || meta.publicUrl,
            versionHistory: [
              ...(p.versionHistory || []),
              {
                version: meta.version,
                date: now,
                notes: p.publishedVersion ? 'Updated published configuration' : 'Initial publish',
              },
            ],
            // Every model in the project is now marked published.
            models: (p.models || []).map((m) => ({
              ...m,
              status: 'published',
              updated: now,
              publicSlug: m.publicSlug || meta.modelSlugs?.[m.id],
            })),
          }
          : p,
      ),
    );

    // Record globally to live projects database so Super Admin & Admin can view the live URL
    const finalOwnerUsername = proj.ownerUsername || meta.ownerUsername || currentUser?.username || currentUser?.email?.split('@')[0] || 'user';
    const finalOwnerName = `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() || finalOwnerUsername;
    db.saveLiveProject({
      id: projectId,
      name: proj.name,
      desc: proj.desc,
      category: proj.cat || 'Eyewear',
      ownerUsername: finalOwnerUsername,
      ownerName: finalOwnerName,
      ownerEmail: currentUser?.email,
      ownerRole: currentUser?.roleType,
      status: 'Live',
      publicUrl: meta.publicUrl,
      canonicalUrl: meta.canonicalUrl || meta.publicUrl,
      modelsCount: proj.models?.length || 1,
      trianglesBudget: budgets[proj.cat || 'Eyewear'] || 60000,
      publishedAt: meta.publishedAt || now,
      updatedAt: meta.updatedAt || now,
      version: meta.version,
    });

    setActivity((prev) => [
      {
        id: 'a' + Date.now(),
        type: 'published',
        title: `${proj.name} published (${meta.version})`,
        user: currentUser?.firstName || 'User',
        timeAgo: 'just now',
      },
      ...(prev || []),
    ]);
  };

  const updateProjectPublishStatus = useCallback(
    (projectId: string, status: PublishStatus) => {
      setProjects((prev) =>
        (prev || []).map((p) =>
          p.id === projectId ? { ...p, publishStatus: status } : p
        )
      );
    },
    [],
  );

  const cancelTeamInvitation = useCallback(
    (invitationId: string) => {
      const changed = db.cancelInvitation(invitationId);
      if (changed) {
        showToast('Invitation cancelled');
      }
    },
    [showToast]
  );

  const inviteTeamMember = (name: string, email: string, role: string) => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedRole = role.trim() || '3D Artist';

    const userDisplayName = currentUser
      ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() ||
      currentUser.username ||
      currentUser.email ||
      'Admin'
      : 'Admin';

    // Create persistent invitation record
    db.createInvitation({
      workspaceName: studioName,
      workspaceOwnerKey: userKey,
      inviterId: currentUser?.id || 'usr_current',
      inviterName: userDisplayName,
      inviterEmail: currentUser?.email || 'admin@supermajor.io',
      inviteeName: trimmedName,
      inviteeEmail: trimmedEmail,
      role: trimmedRole,
    });

    // Add activity entry
    setActivity((prev) => [
      {
        id: 'a' + Date.now(),
        type: 'published',
        title: `Invited ${trimmedName} (${trimmedEmail}) as ${trimmedRole}`,
        user: userDisplayName,
        timeAgo: 'just now',
      },
      ...(prev || []),
    ]);

    // Dispatch native notification if allowed
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(`Super Major Workspace: ${studioName}`, {
          body: `Invitation sent to ${trimmedName} (${trimmedRole}). Awaiting acceptance.`,
          icon: '/fav-icon.webp',
        });
      } catch { }
    }

    showToast(`Invitation sent to ${trimmedName}! They will be added once they accept.`);
  };

  const removeTeamMember = (id: string) => {
    const member = teamMembers.find((m) => m.id === id);
    const nextMembers = teamMembers.filter((m) => m.id !== id);
    setTeamMembers(nextMembers);

    setOrg((prev) => ({
      ...prev,
      seats: {
        ...prev.seats,
        u: Math.max(1, nextMembers.length),
      },
    }));

    if (member) {
      showToast(`${member.name} removed from workspace`);
    }
  };

  const requestNotificationPermission = async (): Promise<boolean> => {
    try {
      localStorage.setItem('sm_notifications_prompted', 'true');
      setNotificationPromptOpen(false);

      if (typeof window !== 'undefined' && 'Notification' in window) {
        const permission = await Notification.requestPermission();
        const isGranted = permission === 'granted';
        setNotificationsEnabled(isGranted);
        localStorage.setItem('sm_notifications_allowed', isGranted ? 'true' : 'false');
        if (isGranted) {
          showToast(`🔔 Workspace notifications enabled for ${studioName}`);
        }
        return isGranted;
      }
    } catch {
      localStorage.setItem('sm_notifications_allowed', 'true');
      setNotificationsEnabled(true);
    }
    return false;
  };

  // Everywhere the app shows org.name it shows the admins' studio name.
  const orgView = useMemo(() => (org.name === studioName ? org : { ...org, name: studioName }), [org, studioName]);

  const storeValue = useMemo(() => ({
    org: orgView,
    setOrg,
    studioName,
    setStudioName,
    projects,
    archived,
    activity,
    budgets,
    maxUploadMb,
    uploadLimitMb,
    setMaxUploadMb,
    teamMembers,
    inviteTeamMember,
    removeTeamMember,
    refreshTeamMembers,
    cancelTeamInvitation,
    notificationsEnabled,
    requestNotificationPermission,
    notificationPromptOpen,
    setNotificationPromptOpen,
    toastMessage,
    showToast,
    unsupportedModalFile,
    showUnsupportedModal,
    closeUnsupportedModal,
    importUnit,
    setImportUnit,
    addBudget,
    createProject,
    renameProject,
    updateProjectCategory,
    deleteProject,
    deleteProjects,
    recycleBin,
    moveModelToBin,
    restoreFromBin,
    deleteFromBinForever,
    archiveProject,
    restoreProject,
    refreshProjects,
    findModel,
    findProject,
    getAllModels,
    models,
    addModelToProject,
    updateModel,
    duplicateModel,
    archiveModel,
    restoreModel,
    restoreModels,
    deleteModelPermanently,
    publishModel,
    publishProject,
    updateProjectPublishStatus,
    setProjectShareToWeb,
    setProjectPrivateRestrict,
    setProjectViewerModes,
  }), [
    orgView,
    studioName,
    setStudioName,
    projects,
    archived,
    activity,
    budgets,
    maxUploadMb,
    uploadLimitMb,
    setMaxUploadMb,
    teamMembers,
    inviteTeamMember,
    removeTeamMember,
    refreshTeamMembers,
    cancelTeamInvitation,
    notificationsEnabled,
    requestNotificationPermission,
    notificationPromptOpen,
    toastMessage,
    showToast,
    unsupportedModalFile,
    showUnsupportedModal,
    closeUnsupportedModal,
    importUnit,
    setImportUnit,
    addBudget,
    createProject,
    renameProject,
    updateProjectCategory,
    deleteProject,
    deleteProjects,
    recycleBin,
    moveModelToBin,
    restoreFromBin,
    deleteFromBinForever,
    archiveProject,
    restoreProject,
    refreshProjects,
    findModel,
    findProject,
    getAllModels,
    models,
    addModelToProject,
    updateModel,
    duplicateModel,
    archiveModel,
    restoreModel,
    restoreModels,
    deleteModelPermanently,
    publishModel,
    publishProject,
    updateProjectPublishStatus,
    setProjectShareToWeb,
    setProjectPrivateRestrict,
    setProjectViewerModes,
  ]);

  return (
    <StoreContext.Provider value={storeValue}>
      {children}
      {toastMessage && (
        <div
          className="toast show on"
          onClick={() => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            setToastMessage(null);
          }}
          style={{
            position: 'fixed',
            bottom: '28px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'linear-gradient(135deg, rgba(20, 21, 24, 0.95) 0%, rgba(30, 32, 36, 0.95) 100%)',
            backdropFilter: 'blur(16px)',
            color: '#fff',
            padding: '10px 14px 10px 18px',
            borderRadius: '999px',
            fontSize: '13px',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            boxShadow: '0 10px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.14)',
            zIndex: 99999,
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <span
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              background: 'rgba(46, 204, 113, 0.15)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '11px',
              color: '#2ecc71',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            ✓
          </span>
          <span style={{ userSelect: 'none' }}>{toastMessage}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              setToastMessage(null);
            }}
            style={{
              background: 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              borderRadius: '50%',
              width: '20px',
              height: '20px',
              display: 'grid',
              placeItems: 'center',
              color: 'rgba(255,255,255,0.7)',
              fontSize: '14px',
              cursor: 'pointer',
              marginLeft: '4px',
              padding: 0,
              lineHeight: 1,
              flexShrink: 0,
              transition: 'background var(--fast), color var(--fast)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.25)';
              e.currentTarget.style.color = '#ffffff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
              e.currentTarget.style.color = 'rgba(255,255,255,0.7)';
            }}
            title="Dismiss notification"
          >
            &times;
          </button>
        </div>
      )}
      {unsupportedModalFile && (
        <UnsupportedFormatModal
          isOpen={!!unsupportedModalFile}
          fileName={unsupportedModalFile}
          onClose={closeUnsupportedModal}
          projectColor={unsupportedModalColor || 'var(--accent, #C05621)'}
        />
      )}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
};
