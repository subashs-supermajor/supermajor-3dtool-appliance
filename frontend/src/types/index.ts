export type ModelStatus = 'published' | 'draft' | 'processing';

export interface ModelItem {
  id: string;
  name: string;
  src: string;
  status: ModelStatus;
  mb: number;
  updated: string;
  cfg?: SceneConfig;
  pid?: string;
  pname?: string;
  thumbnail?: string;
  customImage?: string;
  /**
   * The model's name in its public link, /{username}/{projectSlug}/{publicSlug}.
   * Assigned on first publish and kept afterwards, so renaming a model does not
   * break links that were already shared.
   */
  publicSlug?: string;
}

/** Something deleted from the workspace, kept for 30 days so it can be restored. */
export interface RecycleBinEntry {
  id: string;
  kind: 'project' | 'model';
  /** Where it was deleted from, which is where Restore puts it back. */
  origin: 'projects' | 'archived';
  deletedAt: string;
  /** The project's details (for a model: the project it belonged to), without models. */
  project: Omit<ProjectItem, 'models'>;
  /** The project's models, or the one deleted model. */
  models: ModelItem[];
  /** Original position: the project in the project list, or the model in its project or the archive. */
  index: number;
}

export interface ProjectPublishHistoryEntry {
  version: string;
  date: string;
  notes: string;
}

export type PublishStatus = 'local' | 'uploading' | 'published' | 'failed';

export interface ProjectItem {
  id: string;
  name: string;
  desc: string;
  cat: string;
  created: string;
  tint: 'blue' | 'orange' | 'purple' | 'green';
  models: ModelItem[];
  /** Publish state — set by the whole-project publish flow. */
  status?: 'draft' | 'published';
  publishStatus?: PublishStatus;
  published?: boolean;
  publishedAt?: string;
  updatedAt?: string;
  publishedVersion?: string;
  publishedRevision?: number;
  publishedProjectId?: string;
  ownerUsername?: string;
  projectSlug?: string;
  publicUrl?: string;
  canonicalUrl?: string;
  shareToWeb?: boolean;
  isPrivateRestrictOn?: boolean;
  /**
   * Which entries show on the published page: the 3D viewer, the "View in your
   * room" AR button, and the wearable "Try it on" button. Any left unset count
   * as on, so a project published before this existed looks exactly as before.
   */
  viewerModes?: {
    viewer3d?: boolean;
    arView?: boolean;
    virtualTryOn?: boolean;
  };
  versionHistory?: ProjectPublishHistoryEntry[];
}

export interface OrgInfo {
  name: string;
  plan: string;
  models: { t: number };
  storage: { u: number; t: number };
  views: number;
  seats: { u: number; t: number };
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  email: string;
  initial: string;
  bg: string;
  status?: 'Active' | 'Invited';
  addedAt?: string;
}

export interface ActivityItem {
  id: string;
  type: 'published' | 'warn' | 'draft';
  title: string;
  user: string;
  timeAgo: string;
}

export type LightType = 'ibl' | 'shadow' | 'point' | 'spot' | 'directional' | 'rectangle';

export interface LightItem {
  id: string;
  name: string;
  type: LightType;
  on: boolean;
  color?: string;
  intensity?: number;
  position?: [number, number, number];
  distance?: number;
  decay?: number;
  angle?: number;
  penumbra?: number;
  target?: [number, number, number];
  width?: number;
  height?: number;
  castShadow?: boolean;
}

export interface SavedView {
  id: string;
  name: string;
  orbit: string;
}

export interface VariantCameraState {
  orbit?: string;
  target?: string;
  fov?: number;
}

export interface SceneSettings {
  envId: string;
  turntable: number;
  exposure: number;
  shadow: boolean;
  shadowIntensity?: number;
  shadowColor?: string;
  softness: number;
  bg: string;
  mode: 'light' | 'dark';
  fov: number;
  limits: 'free' | 'horizon' | 'front';
  autoRotate: boolean;
  ground: boolean;
  explode?: number;
  groundOffset?: number;
  wireframe?: boolean;
  xray?: boolean;
  depthOfField?: boolean;
  /** A floor look from constants/floorLooks (floor, backdrop and light behind the model). */
  floorId?: string;
  visible?: boolean;
  saturation?: number;
  bgType?: 'transparent' | 'environment' | 'solid' | 'linear' | 'radial' | 'texture';
  bgTexture?: string;
  modelPosition?: { x: number; y: number; z: number };
}

export interface VariantItem {
  id: string;
  label: string;
  hex: string;
  src?: string;
  mb?: number;
  fileName?: string;
  thumbnail?: string;
  customImage?: string;
  image?: string;
  /**
   * A look built into the 3D file (glTF KHR_materials_variants) shown while
   * this variant is active. Unset or null: the file's default look.
   */
  fileVariant?: string | null;
  // Isolated variant-specific configuration
  scene?: SceneSettings;
  sceneSettings?: SceneSettings;
  lights?: LightItem[];
  lightingSettings?: LightItem[];
  views?: SavedView[];
  viewSettings?: SavedView[];
  activeViewId?: string;
  materials?: MaterialOverride[];
  materialSettings?: MaterialOverride[];
  activeMaterial?: string;
  hiddenParts?: string[];
  animation?: SceneAnimationConfig;
  animationSettings?: SceneAnimationConfig;
  camera?: VariantCameraState;
}

export interface HotspotItem {
  id: string;
  variantId?: string;
  modelId?: string;
  position: string;
  normal: string;
  label: string;
  description?: string;
  imageUrl?: string;
  imageSize?: 'sm' | 'md' | 'lg';
  fontFamily?: string;
  /** Saved camera view: when set, selecting the hotspot flies the camera here. */
  cameraOrbit?: string;
  cameraTarget?: string;
  fontSize?: number;
  titleFontSize?: number;
  buttonText?: string;
  buttonUrl?: string;
  buttonSize?: 'sm' | 'md' | 'lg';
  cardWidth?: number;
  animationId?: string;
  animationAction?: 'play' | 'pause' | 'stop' | 'reverse';
  visible?: boolean;
}

export interface MaterialOverride {
  id: string;
  name: string;
  baseColor?: string;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  textureUrl?: string;
  presetName?: string;
  textureRotation?: number;
  textureScale?: number;
}

export interface ModelPartItem {
  id: string;
  name: string;
  visible: boolean;
  tris?: number;
  materialName?: string;
}

export interface VersionSnapshot {
  id: string;
  timestamp: string;
  createdAt?: number;
  user: string;
  name?: string;
  note: string; // backwards-compatible label
  description?: string;
  type?: 'manual' | 'auto' | 'restore';
  changeSummary?: string[];
  cfg: SceneConfig;
  thumbnail?: string;
}

export interface ReviewComment {
  id: string;
  modelId?: string;
  variantId?: string;
  position: string;
  normal: string;
  author: string;
  text: string;
  createdAt: string;
  resolved: boolean;
  status?: 'approved' | 'changes_requested' | 'comment';
  replies?: Array<{
    id: string;
    author: string;
    text: string;
    createdAt: string;
  }>;
}

/** Where a model goes in AR. */
export type ArPlacement = 'Floor' | 'Table' | 'Wall' | 'Ceiling';

export interface SceneConfig {
  scene: SceneSettings;
  lights: LightItem[];
  views: SavedView[];
  activeViewId?: string;
  variants: VariantItem[];
  activeVariant: string;
  hotspots: HotspotItem[];
  materials?: MaterialOverride[];
  activeMaterial?: string;
  parts?: ModelPartItem[];
  hiddenParts?: string[];
  /** Materials locked in the Materials list: not selectable on the model, editable, hidden or deleted. */
  lockedMaterials?: string[];
  /** Materials deleted from the Materials list: the parts using them are removed from the model. */
  deletedMaterials?: string[];
  versions?: VersionSnapshot[];
  animation: SceneAnimationConfig;
  camera?: VariantCameraState;
  ar: {
    /** Used only when the product type is "other" or unknown; see arPlacementOf. */
    placement: ArPlacement;
    /** Product type chosen in the AR panel (productTypes.ts); worked out from the names when unset. */
    productType?: string;
    /** Product type named by the parts inside the 3D file. */
    partsType?: string;
    dims: {
      x: number;
      y: number;
      z: number;
      minY: number;
      centerX?: number;
      centerY?: number;
      centerZ?: number;
    } | null;
  };
  embed: {
    domains: string[];
  };
}

export interface EnvPreset {
  id: string;
  n: string;
  /** `environment-image` value: 'neutral'/'legacy' for the built-in presets, or a real equirectangular HDRI URL. */
  img: string;
  ev: number;
  sh: number;
  /** CSS background (usually a gradient) used as the sphere preview when there is no real photo (`thumb`). */
  b: string;
  /** Category this preset is grouped under in the Environment library picker. */
  category: string;
  /** Real photo thumbnail URL (e.g. a Poly Haven CDN thumbnail) for presets backed by an actual HDRI. When set, this is used for the sphere preview instead of `b`. */
  thumb?: string;
  /** Attribution string shown for real, third-party-sourced HDRIs (e.g. "Poly Haven, CC0"). */
  credit?: string;
}

export type EasingType =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'easeAuto'
  | 'constant'
  | 'smooth'
  | 'cubic'
  | 'quartic'
  | 'quintic'
  | 'back'
  | 'elastic'
  | 'bounce';

export type AnimationTrackProperty =
  | 'position'
  | 'position.x'
  | 'position.y'
  | 'position.z'
  | 'rotation'
  | 'rotation.x'
  | 'rotation.y'
  | 'rotation.z'
  | 'scale'
  | 'scale.x'
  | 'scale.y'
  | 'scale.z'
  | 'visibility'
  | 'opacity'
  | 'camera.orbit'
  | 'camera.fov'
  | 'camera.target'
  | 'material.color'
  | 'material.roughness'
  | 'material.metalness'
  | 'scene.explode';

export interface AnimationKeyframe<T = any> {
  id: string;
  time: number; // In seconds (e.g. 0.0, 2.5)
  value: T;
  easing?: EasingType;
}

export interface AnimationTrack {
  id: string;
  targetType: 'model' | 'part' | 'camera' | 'material' | 'scene' | 'group';
  targetNodeId: string; // node name or identifier (e.g. 'root', 'Seat', 'Body', 'Camera')
  targetName?: string;
  property: AnimationTrackProperty;
  keyframes: AnimationKeyframe[];
  locked?: boolean;
  visible?: boolean;
}

export interface AnimationTrigger {
  id: string;
  event: 'page_load' | 'click' | 'dblclick' | 'hover' | 'hotspot_click' | 'variant_change' | 'scroll' | 'ar_start';
  targetId?: string; // hotspot ID or variant ID
  action: 'play' | 'pause' | 'stop' | 'restart' | 'reverse' | 'seek';
  animationId: string;
  seekTime?: number;
}

export interface CustomAnimationClip {
  id: string;
  name: string;
  type: 'custom' | 'turntable' | 'camera' | 'explode' | 'assemble' | 'part' | 'material' | 'reveal';
  duration: number; // in seconds
  fps: number; // 30, 60
  loop: boolean;
  reverse?: boolean;
  pingPong?: boolean;
  playbackType?: 'single' | 'loop' | 'pingpong';
  markIn?: number;
  markOut?: number;
  speed: number;
  tracks: AnimationTrack[];
  triggers?: AnimationTrigger[];
  createdAt?: string;
}

export interface SceneAnimationConfig {
  clip: string | null; // legacy imported clip name or active created clip id
  activeClipId?: string | null;
  activeClipType?: 'imported' | 'created';
  playing: boolean;
  time?: number;
  speed?: number;
  loop?: boolean;
  reverse?: boolean;
  pingPong?: boolean;
  playbackType?: 'single' | 'loop' | 'pingpong';
  markIn?: number;
  markOut?: number;
  timelineScale?: number;
  autoplay?: boolean;
  createdClips?: CustomAnimationClip[];
  triggers?: AnimationTrigger[];
  /** Names of imported (baked-in glTF) animations the user has "deleted" —
   *  since a baked animation can't actually be removed from the model file,
   *  this hides it from the Left Panel and Animation inspector instead. */
  deletedImportedClips?: string[];
}

/**
 * Ephemeral (non-persisted) state describing the direct-manipulation transform
 * gizmo used while the Animation inspector is open. When `mode` is not 'none',
 * dragging in the viewport transforms the Three.js object identified by
 * `nodeId` (instead of orbiting the camera), and the right-panel Position /
 * Rotation / Scale fields track the object live.
 */
export type AnimTransformMode = 'none' | 'translate' | 'rotate' | 'scale';

export interface AnimEditState {
  mode: AnimTransformMode;
  /** Target node id: 'root' for the whole model, or a mesh/group node id. */
  nodeId: string;
}

export type SelectionTarget =
  | { t: 'scene'; id?: string }
  | { t: 'light'; id: string }
  | { t: 'view'; id: string }
  | { t: 'variant'; id: string }
  | { t: 'hotspot'; id: string }
  // `ids`: every selected material when several are picked (Ctrl/Shift-click); `id` is the last one picked.
  | { t: 'material'; id: string; ids?: string[]; highlightDisabled?: boolean; nonce?: number }
  | { t: 'part'; id: string; ids?: string[]; highlightDisabled?: boolean; nonce?: number }
  | { t: 'anim'; id?: string; clipType?: 'imported' | 'created' }
  | { t: 'version'; id?: string }
  | { t: 'ai'; id?: string }
  | { t: 'ar'; id?: string }
  | { t: 'share'; id?: string }
  | { t: 'inspect'; id?: string }
  | { t: 'screenshot'; id?: string }
  | { t: 'video'; id?: string };

export interface ValidationRuleResult {
  title: string;
  value: string;
  status: 'pass' | 'warn' | 'fail';
  sub: string;
}

export interface MenuItem {
  i?: number | string;
  text?: string;
  icon?: React.ReactNode;
  key?: string;
  danger?: boolean;
  sep?: boolean;
  label?: string;
  run?: () => void;
  /** A custom row (e.g. a link with its own buttons) shown instead of a menu button. */
  content?: React.ReactNode;
}
