/**
 * Publish service.
 *
 * Publishing serializes the COMPLETE project (every model + each model's full
 * SceneConfig verbatim) and uploads it to S3 as one project.json plus the model
 * binaries that aren't already there (content-addressed by sha-256).
 * PublishedModelPage reads that project.json back as the sole source of truth.
 *
 * Uploads go through the server (backend/), which checks who is publishing and
 * holds the AWS keys. Large models are sent straight to the bucket with a one-time
 * link from the server.
 */
import { ProjectItem, SceneConfig, PublishStatus, ModelItem } from '../types';
import { DEFAULT_SAVED_VIEWS } from '../state/store';
import { getModelFile, saveJSONRecord, getJSONRecord, saveModelFile, getOrRestoreLiveBlobUrl } from './db/modelStorage';
import { db } from './db/database';
import { getAwsConfig } from './aws/awsConfig';
import { API_BASE, serverFetch } from './api/serverApi';
import { sha256Hex } from '../utils/sha256';
import { slugify, sanitizeUsername, resolveUniqueSlug, getPublicProjectUrl, getPublishedModelSlugs } from '../utils/slugify';

export { getPublishedModelSlugs };
import { bakeGlbWithConfig } from '../utils/glbBaker';
import { getEffectiveVariantSettings } from '../utils/variantIsolation';

export function isStaticS3Website(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname || '';
  return host.includes('.s3-website') || host.includes('.s3.amazonaws.com');
}

/** Public HTTPS base used to build / read published asset URLs. */
/**
 * A configured public base that can't serve this bucket's files: an S3 *website*
 * endpoint of a different bucket (e.g. the site's own bucket), or https on a
 * website endpoint (those are http-only). Using it would point every published
 * model, image and project.json at files that aren't there.
 */
function unusablePublicBase(base: string, bucket?: string): string | null {
  const m = /^(https?):\/\/([^./]+)\.s3-website[.-]/i.exec(base);
  if (!m) return null;
  if (bucket && m[2] !== bucket) return `it is the website address of bucket "${m[2]}", but files are uploaded to "${bucket}"`;
  if (m[1].toLowerCase() === 'https') return 'S3 website addresses only work over http';
  return null;
}

let warnedPublicBase = false;

/** Public address of the published-files bucket (used to recover published 3D files). */
export const getS3PublicBase = (): string => s3PublicBase();

function s3PublicBase(): string {
  const env = (import.meta as any).env || {};
  const cfg = getAwsConfig();
  if (env.VITE_S3_PUBLIC_BASE_URL) {
    const base = String(env.VITE_S3_PUBLIC_BASE_URL).replace(/\/+$/, '');
    const problem = unusablePublicBase(base, cfg.s3Bucket);
    if (!problem) return base;
    if (!warnedPublicBase) {
      warnedPublicBase = true;
      console.warn(`[publishService] Ignoring VITE_S3_PUBLIC_BASE_URL=${base}: ${problem}. Using the file bucket's own address instead.`);
    }
  }
  if (cfg.cloudFrontDomain) {
    return 'https://' + cfg.cloudFrontDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  }
  if (cfg.s3Bucket && cfg.region) {
    return `https://${cfg.s3Bucket}.s3.${cfg.region}.amazonaws.com`;
  }
  return '';
}

/** Old key scheme (projectId-scoped) — kept only to read back projects published before the
 *  username/project folder layout, and to resolve legacy index.json entries. */
const legacyPubPrefix = (projectId: string) => `projects/${projectId}/published`;
const INDEX_KEY = 'projects/index.json';

// ---------------------------------------------------------------------------
// Centralized S3 key builders — UPLOAD and RETRIEVAL must always use these.
// Each project has ONE stable folder named after its owner and project:
//
//   {username}/{projectSlug}/project.json
//   {username}/{projectSlug}/models/{modelSlug}/default.glb
//   {username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb
//   {username}/{projectSlug}/images/{modelSlug}/{variants|materials|hotspots}/...
//   {username}/{projectSlug}/images/{modelSlug}/thumbnail.{ext}
//
// Re-publishing overwrites files in place; asset URLs in project.json carry a
// content-hash `?v=` so browsers never serve a stale cached copy.
// ---------------------------------------------------------------------------

/** The project's root folder: `{username}/{projectSlug}` */
export const pubPrefix = (username: string, projectFolder: string) =>
  `${username}/${projectFolder}`;

/** `{username}/{projectSlug}/project.json` */
export const getProjectJsonKey = (username: string, projectFolder: string) =>
  `${username}/${projectFolder}/project.json`;

/** `{username}/{projectSlug}/models/{modelSlug}/default.glb` */
export const getDefaultModelKey = (username: string, projectFolder: string, modelSlug: string) =>
  `${username}/${projectFolder}/models/${modelSlug}/default.glb`;

/** `{username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb` */
export const getVariantModelKey = (
  username: string,
  projectFolder: string,
  modelSlug: string,
  variantId: string
) => `${username}/${projectFolder}/models/${modelSlug}/variants/${variantId}.glb`;

/** `{username}/{projectSlug}/models/{modelSlug}/default.ar.glb` (or `variants/{variantId}.ar.glb`): AR-sized copy */
export const getArModelKey = (username: string, projectFolder: string, modelSlug: string, variantId?: string) =>
  variantId
    ? `${username}/${projectFolder}/models/${modelSlug}/variants/${variantId}.ar.glb`
    : `${username}/${projectFolder}/models/${modelSlug}/default.ar.glb`;

/** `{username}/{projectSlug}/images/{modelSlug}/variants/{variantId}.{ext}` */
export const getVariantImageKey = (
  username: string,
  projectFolder: string,
  modelSlug: string,
  variantId: string,
  ext: string
) => `${username}/${projectFolder}/images/${modelSlug}/variants/${variantId}.${ext}`;

/** `{username}/{projectSlug}/images/{modelSlug}/materials/{matName}.{ext}` */
export const getMaterialTextureKey = (
  username: string,
  projectFolder: string,
  modelSlug: string,
  matName: string,
  ext: string
) => `${username}/${projectFolder}/images/${modelSlug}/materials/${slugify(matName) || 'mat'}.${ext}`;

/** `{username}/{projectSlug}/images/{modelSlug}/hotspots/{hotspotId}.{ext}` */
export const getHotspotImageKey = (
  username: string,
  projectFolder: string,
  modelSlug: string,
  hotspotId: string,
  ext: string
) => `${username}/${projectFolder}/images/${modelSlug}/hotspots/${slugify(hotspotId) || 'hs'}.${ext}`;

/** `{username}/{projectSlug}/images/{modelSlug}/thumbnail.{ext}` */
export const getModelThumbnailKey = (
  username: string,
  projectFolder: string,
  modelSlug: string,
  ext: string
) => `${username}/${projectFolder}/images/${modelSlug}/thumbnail.${ext}`;

/**
 * Files are overwritten in place when a project is re-published, so they are
 * served "revalidate every time" (S3 answers 304 when unchanged) rather than
 * cached for a year. The asset URL must stay a plain `.glb` / `.png` address:
 * AR viewers (Android Scene Viewer) mishandle query strings on the model URL.
 */
export const ASSET_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

/**
 * Remove the "?v=<hash>" cache-buster that an earlier version appended to asset
 * URLs, from every URL in a published project. Those URLs break AR launching.
 */
const VERSION_PARAM = /^(https?:\/\/[^?\s]+)\?v=[0-9a-f]{12}$/i;
export function stripAssetVersionParams<T>(value: T): T {
  if (typeof value === 'string') {
    const m = VERSION_PARAM.exec(value);
    return (m ? m[1] : value) as unknown as T;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = stripAssetVersionParams(value[i]);
  } else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const k of Object.keys(o)) o[k] = stripAssetVersionParams(o[k]);
  }
  return value;
}

/** Decode a `data:` URL (as produced by the variant image/snapshot editors) into a Blob. */
function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } | null {
  const match = /^data:([^;,]+)(;base64)?,/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1] || 'image/png';
  const ext = (mime.split('/')[1] || 'png').replace('+xml', '');
  const dataPart = dataUrl.slice(match[0].length);
  let bytes: Uint8Array;
  if (match[2]) {
    const bin = atob(dataPart);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(dataPart));
  }
  return { blob: new Blob([bytes as BlobPart], { type: mime }), ext };
}

/** Decode a `data:` or `blob:` URL into a Blob and extension. */
async function resolveImageToBlob(src: string): Promise<{ blob: Blob; ext: string } | null> {
  if (!src) return null;
  if (src.startsWith('data:')) {
    return dataUrlToBlob(src);
  }
  if (src.startsWith('blob:') || isOwnBucketUrl(src)) {
    try {
      const res = await fetch(src);
      const blob = await res.blob();
      if (blob && blob.size > 0) {
        const mime = blob.type || 'image/png';
        const ext = (mime.split('/')[1] || 'png').replace('+xml', '');
        return { blob, ext };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export const PUBLISHED_SCHEMA = 'supermajor.project.v1';

export interface PublishedAssetRef {
  url: string;
  hash: string | null;
}

export interface PublishedModel {
  id: string;
  name: string;
  mb: number;
  thumbnail?: string;
  customImage?: string;
  isDefault: boolean;
  /** Name of this model in the public link; missing in snapshots published before model links existed. */
  slug?: string;
  assets: {
    base: PublishedAssetRef;
    variants: Record<string, PublishedAssetRef>;
    /**
     * Lighter copies for Android's AR viewer (Scene Viewer), present only when
     * the full file exceeds its limits. The 3D viewer always uses base/variants.
     */
    ar?: PublishedAssetRef;
    arVariants?: Record<string, PublishedAssetRef>;
  };
  cfg: SceneConfig;
}

export interface PublishedProject {
  schema: typeof PUBLISHED_SCHEMA;
  projectId: string;
  publishId?: string;
  revision?: number;
  publishStatus?: PublishStatus;
  ownerUsername?: string;
  projectSlug?: string;
  name: string;
  desc: string;
  cat: string;
  publishedAt: string;
  updatedAt?: string;
  version: string;
  versionHistory: { version: string; date: string; notes: string }[];
  defaultModelId: string;
  models: PublishedModel[];
  publishedBy?: { id?: string; email?: string; name?: string };
  shareToWeb?: boolean;
  isPrivateRestrictOn?: boolean;
  /** Which entries show on the published page; unset entries count as on. */
  viewerModes?: {
    viewer3d?: boolean;
    arView?: boolean;
    virtualTryOn?: boolean;
  };
  workspaceOwnerKey?: string;
}

export interface PublishResult {
  publicUrl: string;
  /** Model id → its fixed name in the public link. */
  modelSlugs?: Record<string, string>;
  canonicalUrl?: string;
  ownerUsername?: string;
  projectSlug?: string;
  configUrl: string;
  version: string;
  revision?: number;
  publishId?: string;
  status?: PublishStatus;
  publishedAt: string;
  updatedAt?: string;
}

export interface PendingUpload {
  key: string;
  hash: string;
  blob: Blob;
  contentType: string;
  cacheControl: string;
}

export interface PublishedSnapshot {
  payload: PublishedProject;
  uploads: PendingUpload[];
}

export type PublishErrorCode =
  | 'BACKEND_UNAVAILABLE'
  | 'NOT_CONFIGURED'
  | 'MISSING_ASSET'
  | 'VALIDATION'
  | 'UPLOAD_FAILED';

export class PublishError extends Error {
  code: PublishErrorCode;
  constructor(code: PublishErrorCode, message: string) {
    super(message);
    this.name = 'PublishError';
    this.code = code;
  }
}

export type FetchPublishedErrorCode = 'NOT_FOUND' | 'UNAVAILABLE' | 'NETWORK';

export class FetchPublishedError extends Error {
  code: FetchPublishedErrorCode;
  constructor(code: FetchPublishedErrorCode, message: string) {
    super(message);
    this.name = 'FetchPublishedError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------

const isRemoteUrl = (s?: string) => !!s && /^https?:\/\//i.test(s) && !s.startsWith('blob:');

/** Download a remote file so it can be stored with the project; null if it can't be fetched. */
async function fetchRemoteBlob(url: string): Promise<Blob | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const res = await fetch(url, { mode: 'cors', signal: ctl.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null; // blocked by CORS, offline, or timed out
  } finally {
    clearTimeout(timer);
  }
}

/** A file in this app's own bucket, i.e. one an earlier publish already stored. */
const isOwnBucketUrl = (s?: string) => {
  const base = s3PublicBase();
  return isRemoteUrl(s) && !!base && s!.startsWith(base + '/');
};

/** Images worth copying into the project: local ones, and ones an earlier publish stored. */
const shouldStoreImage = (s?: string) => !!s && (!isRemoteUrl(s) || isOwnBucketUrl(s));

/**
 * Find the binary for a model / variant. Returns a remote URL to pass through
 * unchanged, or a Blob to hash + upload, or nothing (caller errors).
 */
export async function resolveBinary(
  modelId: string,
  variantId: string | null,
  srcHint?: string
): Promise<{ blob?: Blob; url?: string }> {
  if (isRemoteUrl(srcHint)) {
    // Already hosted somewhere (an earlier project's file, a sample model, a CDN).
    // Copy the bytes so THIS project stores its own files under its own folder,
    // instead of pointing at someone else's. If the file can't be downloaded
    // (e.g. blocked by CORS) fall back to referencing it.
    const blob = await fetchRemoteBlob(srcHint!);
    return blob ? { blob } : { url: srcHint };
  }

  const keys = variantId
    ? [`pub_${modelId}_${variantId}`, variantId, modelId]
    : [`pub_${modelId}_base`, modelId];

  for (const key of keys) {
    const blob = await getModelFile(key);
    if (blob && blob.size > 0) return { blob };
  }

  if (srcHint && srcHint.startsWith('blob:')) {
    try {
      const blob = await fetch(srcHint).then((r) => r.blob());
      if (blob && blob.size > 0) return { blob };
    } catch {
      /* fall through */
    }
  }

  return {};
}

export function nextVersion(prev?: string): string {
  if (!prev) return '1';
  const clean = String(prev).replace(/^v/i, '').trim();
  const n = parseInt(clean, 10);
  if (!isNaN(n)) {
    return String(n + 1);
  }
  const f = parseFloat(clean);
  if (!isNaN(f)) {
    return String(Math.floor(f) + 1);
  }
  return '2';
}

// ---------------------------------------------------------------------------

/**
 * The bucket folder a NEW project of this account is published to. The server
 * gives every account its own (see pickUsername in backend/accounts.js) and
 * refuses any other.
 */
export const resolveOwnerFolder = (currentUser?: { email?: string; username?: string }): string =>
  sanitizeUsername(currentUser?.username || currentUser?.email?.split('@')[0]);

/** Read existing projects/index.json from S3 or local storage */
export async function fetchPublishedIndex(): Promise<Record<string, string>> {
  const base = s3PublicBase();
  if (base) {
    try {
      const remote = await getJsonPublic(`${base}/${INDEX_KEY}?_t=${Date.now()}`);
      if (remote && typeof remote === 'object') return remote;
    } catch {}
  }
  const local = await getJSONRecord<Record<string, string>>('local_published_index');
  return local || {};
}

/** Make the AR-sized copies queued by serializeProject (adds them to the snapshot's uploads). Runs once. */
async function runDeferredArCopies(payload: PublishedProject): Promise<void> {
  const jobs: Array<() => Promise<void>> | undefined = (payload as any).__arJobs;
  if (!jobs) return;
  delete (payload as any).__arJobs;
  for (const job of jobs) {
    try {
      await job();
    } catch (err) {
      console.warn('[publishService] AR copy skipped:', err);
    }
  }
}

/** Queue a Scene-Viewer-sized copy of `glb` for upload when the full file is too heavy for it. */
async function queueArCopy(
  glb: Blob,
  key: string,
  uploads: PendingUpload[],
  urlSetters: Array<{ key: string; apply: (url: string) => void }>
): Promise<PublishedAssetRef | null> {
  const { makeArCopy } = await import('./ar/arOptimize');
  const copy = await makeArCopy(glb);
  if (!copy) return null;
  const hash = await sha256Hex(copy.blob);
  uploads.push({ key, hash, blob: copy.blob, contentType: 'model/gltf-binary', cacheControl: ASSET_CACHE_CONTROL });
  const ref: PublishedAssetRef = { url: '', hash };
  urlSetters.push({ key, apply: (url) => { ref.url = url; } });
  return ref;
}

/**
 * Build the project.json skeleton and collect the unique binaries to upload.
 * Asset URLs are filled in after upload.
 *
 * ALL S3 keys live in the project's stable folder (see the key builders above):
 *   {username}/{projectSlug}/models/{modelSlug}/default.glb
 *   {username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb
 *   {username}/{projectSlug}/images/{modelSlug}/variants/{variantId}.{ext}
 */
async function serializeProject(
  project: ProjectItem,
  currentUser?: { id?: string; email?: string; username?: string; firstName?: string; lastName?: string }
): Promise<{ payload: PublishedProject; uploads: PendingUpload[]; hashSlots: Array<() => void>; }> {
  const rawModels = project.models || [];
  if (rawModels.length === 0) {
    throw new PublishError('VALIDATION', 'This project has no models to publish.');
  }

  // Pre-resolve 3D binary for all models in the project
  const resolvedList: Array<{ m: ModelItem; base: { blob?: Blob; url?: string } }> = [];
  const missingList: ModelItem[] = [];

  for (const m of rawModels) {
    const base = await resolveBinary(m.id, null, m.src);
    if (base.blob || base.url) {
      resolvedList.push({ m, base });
    } else {
      missingList.push(m);
    }
  }

  // If there are valid models with 3D binaries, exclude phantom/empty placeholder models
  // (e.g. an initial "Untitled Model" that was never populated with a 3D file).
  // If NO models have a 3D binary, fail with a clear error on the missing model.
  if (resolvedList.length === 0) {
    const target = missingList[0] || rawModels[0];
    throw new PublishError(
      'MISSING_ASSET',
      target
        ? `3D model "${target.name}" is missing. Please import it.`
        : 'This project has no models to publish.'
    );
  }

  // Use the valid models that have resolved 3D binaries
  const models = resolvedList.map((r) => r.m);

  // Owner folder: a project keeps the folder it was first published to; a new
  // project goes into the folder this account already owns in the bucket (so
  // the same person never gets a second username folder), see resolveOwnerFolder.
  const needsIndex = !project.ownerUsername || !project.projectSlug;
  const existingIndex: Record<string, any> = needsIndex ? await fetchPublishedIndex().catch(() => ({})) : {};

  // Already published but the link name wasn't kept on the project (projects
  // published before it was saved): reuse the folder of its last publication,
  // so an update never moves the project to a new link.
  let previousFolder: { ownerUsername?: string; projectSlug?: string } | null = null;
  if (!project.projectSlug) {
    const prev =
      lastPublishSnapshotMap.get(project.id)?.payload ||
      (await getJSONRecord<PublishedProject>(`published_project::${project.id}`).catch(() => null));
    if (prev?.projectSlug && prev?.ownerUsername) {
      previousFolder = { ownerUsername: prev.ownerUsername, projectSlug: prev.projectSlug };
    } else {
      const entry = existingIndex[project.id];
      const pubKey = entry && typeof entry === 'object' ? entry.pubKey : null;
      const parts = typeof pubKey === 'string' ? pubKey.split('/') : [];
      if (parts.length === 2 && parts[0] && parts[1] && !pubKey.startsWith('projects/')) {
        previousFolder = { ownerUsername: parts[0], projectSlug: parts[1] };
      }
    }
  }

  const ownerUsername =
    project.ownerUsername || previousFolder?.ownerUsername || resolveOwnerFolder(currentUser);

  // If the project already has an assigned projectSlug, preserve it — never
  // re-run resolveUniqueSlug on updates (that's an initial-publish-only step).
  let projectSlug =
    project.projectSlug ||
    (previousFolder && previousFolder.ownerUsername === ownerUsername ? previousFolder.projectSlug : undefined);
  if (!projectSlug) {
    projectSlug = resolveUniqueSlug(
      slugify(project.name) || project.id,
      ownerUsername,
      existingIndex,
      project.id
    );
  }

  // Preserve onto the project instance so the caller retains them
  project.ownerUsername = ownerUsername;
  project.projectSlug = projectSlug;

  // publishId identifies THIS publication (revision) inside project.json and
  // index.json. Files themselves always go to the project's stable folder.
  const anyPublished = project.publishedVersion;
  const version = nextVersion(anyPublished);
  const revision = parseInt(version, 10) || 1;
  const publishId = `pub_${project.id}_r${revision}_${Date.now()}`;
  const now = new Date().toISOString();

  const uploads: PendingUpload[] = [];
  // Deferred setters that write the resolved URL into the payload once uploads finish.
  const urlSetters: Array<{ key: string; apply: (url: string) => void }> = [];
  // AR-sized copies are only needed in S3 (for Android's AR viewer), and making
  // them takes time, so they run in the background upload, not before the
  // instant local publish. See runDeferredArCopies().
  const arJobs: Array<() => Promise<void>> = [];
  const usedModelSlugs = new Set<string>();

  // A model keeps the link name it got on its first publish. Reserve those
  // first so a newly added model can never take an existing model's name.
  const keptModelSlugs = new Map<string, string>();
  for (const m of models) {
    if (m.publicSlug && !usedModelSlugs.has(m.publicSlug)) {
      usedModelSlugs.add(m.publicSlug);
      keptModelSlugs.set(m.id, m.publicSlug);
    }
  }

  const uniqueModelSlug = (name: string, id: string) => {
    const base = slugify(name) || slugify(id) || 'model';
    let candidate = base;
    let n = 2;
    while (usedModelSlugs.has(candidate)) candidate = `${base}-${n++}`;
    usedModelSlugs.add(candidate);
    return candidate;
  };

  const outModels: PublishedModel[] = [];

  for (const m of models) {
    const cfg: SceneConfig = m.cfg as SceneConfig;
    if (!cfg) {
      throw new PublishError('MISSING_ASSET', `Model "${m.name}" has no configuration to publish.`);
    }

    const isDefaultModel = m.id === models[0].id;
    const modelSlug = keptModelSlugs.get(m.id) || uniqueModelSlug(m.name, m.id);

    // Deep copy — every setting verbatim — minus `versions`, which is the
    // editor's local undo-history snapshots and has no meaning to the viewer
    // (and would bloat project.json many times over).
    const publishedCfg: SceneConfig = JSON.parse(JSON.stringify(cfg));
    delete (publishedCfg as any).versions;

    // --- base asset — stored at {username}/{projectSlug}/models/{modelSlug}/default.glb ---
    const base = await resolveBinary(m.id, null, m.src);
    const baseRef: PublishedAssetRef = { url: '', hash: null };
    let baseBlob = base.blob;
    if (base.url) {
      baseRef.url = base.url;
    } else if (baseBlob) {
      // Bake material overrides into base GLB so external AR viewers (Google Scene Viewer / Quick Look)
      // download a 3D binary that displays the exact customized PBR materials
      if (publishedCfg.materials && publishedCfg.materials.length > 0) {
        try {
          baseBlob = await bakeGlbWithConfig(baseBlob, publishedCfg.materials);
          // console.log(`%c[publishService] 🎨 Baked material overrides into default.glb for "${m.name}"`, 'color: #10b981;');
        } catch (bakeErr) {
          console.warn('[publishService] Could not bake materials into default.glb, using raw blob:', bakeErr);
          baseBlob = base.blob;
        }
      }
      const h = await sha256Hex(baseBlob);
      const key = getDefaultModelKey(ownerUsername, projectSlug, modelSlug);
      uploads.push({ key, hash: h, blob: baseBlob, contentType: 'model/gltf-binary', cacheControl: ASSET_CACHE_CONTROL });
      baseRef.hash = h;
      urlSetters.push({ key, apply: (url) => { baseRef.url = url; } });
      const arSource = baseBlob;
      const arKey = getArModelKey(ownerUsername, projectSlug, modelSlug);
      arJobs.push(async () => {
        const ref = await queueArCopy(arSource, arKey, uploads, urlSetters);
        if (ref) outModel.assets.ar = ref;
      });
    } else {
      throw new PublishError(
        'MISSING_ASSET',
        `3D model "${m.name}" is missing. Please import it.`
      );
    }

    // --- variant assets — {username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb ---
    // Every variant (whether a separate 3D file or a color/material swatch) gets its own baked GLB
    // so AR viewers display the exact variant settings and material settings on the model.
    const variantAssets: Record<string, PublishedAssetRef> = {};
    for (const v of publishedCfg.variants || []) {
      const isDefaultVariant =
        v.id === 'c1' || v.id === 'default' || v.id === publishedCfg.variants?.[0]?.id;

      let variantSourceBlob = base.blob;
      if (!isDefaultVariant && v.src) {
        const resolved = await resolveBinary(m.id, v.id, v.src);
        if (resolved.blob) {
          variantSourceBlob = resolved.blob;
        } else if (resolved.url) {
          variantAssets[v.id] = { url: resolved.url, hash: null };
        }
      }

      if (variantSourceBlob) {
        try {
          // This variant's own materials, as the 3D viewer resolves them.
          const bakedVariantBlob = await bakeGlbWithConfig(
            variantSourceBlob,
            getEffectiveVariantSettings(publishedCfg, v.id).materials,
            v
          );
          const h = await sha256Hex(bakedVariantBlob);
          const key = getVariantModelKey(ownerUsername, projectSlug, modelSlug, v.id);
          uploads.push({
            key,
            hash: h,
            blob: bakedVariantBlob,
            contentType: 'model/gltf-binary',
            cacheControl: ASSET_CACHE_CONTROL,
          });
          const ref: PublishedAssetRef = { url: '', hash: h };
          urlSetters.push({ key, apply: (url) => { ref.url = url; } });
          variantAssets[v.id] = ref;
          const variantId = v.id;
          const arKey = getArModelKey(ownerUsername, projectSlug, modelSlug, variantId);
          arJobs.push(async () => {
            const ref = await queueArCopy(bakedVariantBlob, arKey, uploads, urlSetters);
            if (ref) outModel.assets.arVariants = { ...(outModel.assets.arVariants || {}), [variantId]: ref };
          });
          // console.log(`%c[publishService] 🎨 Baked variant ${v.id} (${v.label}) with settings into ${key}`, 'color: #10b981;');
        } catch (bakeErr) {
          console.warn(`[publishService] Variant bake failed for ${v.id}, falling back:`, bakeErr);
        }
      }

      // --- variant preview image — {username}/{projectSlug}/images/{modelSlug}/variants/{variantId}.{ext} ---
      const imgSrc = v.customImage || v.thumbnail || v.image;
      if (shouldStoreImage(imgSrc)) {
        const converted = await resolveImageToBlob(imgSrc);
        if (converted) {
          const h = await sha256Hex(converted.blob);
          const key = getVariantImageKey(ownerUsername, projectSlug, modelSlug, v.id, converted.ext);
          uploads.push({ key, hash: h, blob: converted.blob, contentType: converted.blob.type || `image/${converted.ext}`, cacheControl: ASSET_CACHE_CONTROL });
          urlSetters.push({
            key,
            apply: (url) => { v.image = url; v.customImage = url; v.thumbnail = url; },
          });
        }
      }
    }

    // --- material textures — {username}/{projectSlug}/images/{modelSlug}/materials/{safeMatName}.{ext} ---
    if (publishedCfg.materials) {
      for (const mat of publishedCfg.materials) {
        if (shouldStoreImage(mat.textureUrl)) {
          const converted = await resolveImageToBlob(mat.textureUrl);
          if (converted) {
            const h = await sha256Hex(converted.blob);
            const key = getMaterialTextureKey(ownerUsername, projectSlug, modelSlug, mat.name || mat.id, converted.ext);
            uploads.push({
              key,
              hash: h,
              blob: converted.blob,
              contentType: converted.blob.type || `image/${converted.ext}`,
              cacheControl: ASSET_CACHE_CONTROL,
            });
            urlSetters.push({
              key,
              apply: (url) => { mat.textureUrl = url; },
            });
          }
        }
      }
    }

    // --- hotspot images — {username}/{projectSlug}/images/{modelSlug}/hotspots/{hotspotId}.{ext} ---
    if (publishedCfg.hotspots) {
      for (const hs of publishedCfg.hotspots) {
        if (shouldStoreImage(hs.imageUrl)) {
          const converted = await resolveImageToBlob(hs.imageUrl);
          if (converted) {
            const h = await sha256Hex(converted.blob);
            const key = getHotspotImageKey(ownerUsername, projectSlug, modelSlug, hs.id, converted.ext);
            uploads.push({
              key,
              hash: h,
              blob: converted.blob,
              contentType: converted.blob.type || `image/${converted.ext}`,
              cacheControl: ASSET_CACHE_CONTROL,
            });
            urlSetters.push({
              key,
              apply: (url) => { hs.imageUrl = url; },
            });
          }
        }
      }
    }

    const outModel: PublishedModel = {
      id: m.id,
      name: m.name,
      mb: m.mb,
      thumbnail: m.thumbnail,
      customImage: m.customImage,
      isDefault: isDefaultModel,
      slug: modelSlug,
      assets: { base: baseRef, variants: variantAssets },
      cfg: publishedCfg,
    };

    // --- model preview/thumbnail image ---
    const modelImg = m.customImage || m.thumbnail;
    if (shouldStoreImage(modelImg)) {
      const converted = await resolveImageToBlob(modelImg);
      if (converted) {
        const h = await sha256Hex(converted.blob);
        const key = getModelThumbnailKey(ownerUsername, projectSlug, modelSlug, converted.ext);
        uploads.push({
          key,
          hash: h,
          blob: converted.blob,
          contentType: converted.blob.type || `image/${converted.ext}`,
          cacheControl: ASSET_CACHE_CONTROL,
        });
        urlSetters.push({
          key,
          // Must update the published copy: its thumbnail was copied from `m` as a
          // data: URL, which would otherwise stay inline in project.json (megabytes
          // every viewer has to download before anything shows).
          apply: (url) => { outModel.thumbnail = url; outModel.customImage = url; m.thumbnail = url; m.customImage = url; },
        });
      }
    }

    outModels.push(outModel);
  }

  const priorHistory = project.versionHistory || [];

  const payload: PublishedProject = {
    schema: PUBLISHED_SCHEMA,
    projectId: project.id,
    publishId,
    revision,
    publishStatus: 'local',
    ownerUsername,
    projectSlug,
    name: project.name,
    desc: project.desc || '',
    cat: project.cat || '',
    publishedAt: project.publishedAt || now,
    updatedAt: now,
    version,
    versionHistory: [
      ...priorHistory,
      { version, date: now, notes: anyPublished ? 'Updated published configuration' : 'Initial publish' },
    ],
    defaultModelId: outModels[0].id,
    models: outModels,
    publishedBy: currentUser
      ? {
          id: currentUser.id,
          email: currentUser.email,
          name: `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || undefined,
        }
      : undefined,
    isPrivateRestrictOn: Boolean(project.isPrivateRestrictOn),
    viewerModes: project.viewerModes,
    workspaceOwnerKey: currentUser?.id || currentUser?.email || project.ownerUsername || 'guest_user',
  };

  // Return closures that stamp resolved URLs onto the payload refs.
  const applyUrls = (urls: Record<string, string>) => {
    for (const setter of urlSetters) {
      if (urls[setter.key]) setter.apply(urls[setter.key]);
    }
  };
  (payload as any).__applyUrls = applyUrls;
  (payload as any).__arJobs = arJobs;

  return { payload, uploads, hashSlots: [] };
}

/**
 * Create one immutable publication snapshot containing the complete viewer configuration
 * and all required pending uploads. This single snapshot is used for BOTH local (IndexedDB)
 * and background S3 publication.
 */
export async function createPublishedSnapshot(
  project: ProjectItem,
  currentUser?: { id?: string; email?: string; username?: string; firstName?: string; lastName?: string }
): Promise<PublishedSnapshot> {
  const { payload, uploads } = await serializeProject(project, currentUser);
  return { payload, uploads };
}

// ---------------------------------------------------------------------------

/** Fails with a clear reason when there is no server that can publish. */
async function requirePublishServer(): Promise<void> {
  let body: any = null;
  // On an S3 static website without a remote VITE_PUBLISH_API_URL there is no server to ask.
  if (!(isStaticS3Website() && API_BASE.startsWith('/'))) {
    try {
      const res = await serverFetch('/health');
      // A static host (no backend) often answers unknown paths with index.html and
      // a 200 — require a real JSON health body before trusting it.
      if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) body = await res.json();
    } catch {
      /* not reachable: reported below */
    }
  }
  if (body?.ok !== true) {
    throw new PublishError('BACKEND_UNAVAILABLE', "Can't reach the publish server. Your project is saved in this browser; try again in a moment.");
  }
  if (body.configured === false) {
    throw new PublishError('NOT_CONFIGURED', 'The publish server has no AWS keys yet (backend/.env).');
  }
}

/** The server's own explanation of a refused request, as a PublishError. */
async function refusedBy(res: Response, fallback: string): Promise<PublishError> {
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    return new PublishError('VALIDATION', 'Your sign-in has expired. Sign out, sign in again, then publish.');
  }
  return new PublishError(res.status === 503 ? 'NOT_CONFIGURED' : 'UPLOAD_FAILED', body.error || `${fallback} (${res.status}).`);
}

const lostConnection = () => new PublishError('BACKEND_UNAVAILABLE', 'Lost connection to the publish server during upload.');

// Hosts like Vercel refuse larger request bodies, so bigger files go to the bucket directly.
const MAX_THROUGH_SERVER_BYTES = 4 * 1024 * 1024;

/** Sends a large file straight to the bucket; null when the bucket can't be reached from this page. */
async function uploadWithLink(projectId: string, { key, hash, blob }: PendingUpload): Promise<string | null> {
  let res: Response;
  try {
    res = await serverFetch(`/publish/${encodeURIComponent(projectId)}/upload-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, hash, size: blob.size }),
    });
  } catch {
    throw lostConnection();
  }
  if (!res.ok) throw await refusedBy(res, 'Asset upload failed');
  const { url, skipped, upload } = await res.json();
  if (skipped) return url;
  try {
    const put = await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: blob });
    if (put.ok) return url;
    console.warn(`[publishService] Direct upload of ${key} was refused (${put.status}); sending it through the server.`);
  } catch (err) {
    console.warn(`[publishService] Direct upload of ${key} failed; sending it through the server:`, err);
  }
  return null;
}

async function uploadAsset(projectId: string, asset: PendingUpload): Promise<string> {
  const { key, hash, blob } = asset;
  const isLarge = blob.size > MAX_THROUGH_SERVER_BYTES;
  if (isLarge) {
    const url = await uploadWithLink(projectId, asset);
    if (url) return url;
  }
  const form = new FormData();
  form.append('key', key);
  form.append('hash', hash);
  form.append('file', blob, key.split('/').pop());
  let res: Response;
  try {
    res = await serverFetch(`/publish/${encodeURIComponent(projectId)}/asset`, { method: 'POST', body: form });
  } catch {
    throw lostConnection();
  }
  if (res.status === 413 && isLarge) {
    throw new PublishError(
      'UPLOAD_FAILED',
      `This host can't pass on a file of ${Math.round(blob.size / 1048576)} MB, and the bucket did not accept it directly. ` +
        `An administrator needs to allow uploads from this site: npm run s3:cors -- ${window.location.origin} --apply`
    );
  }
  if (!res.ok) throw await refusedBy(res, 'Asset upload failed');
  return (await res.json()).url;
}

async function publishThroughServer(
  projectId: string,
  payload: PublishedProject,
  uploads: PendingUpload[]
): Promise<PublishResult> {
  const urls: Record<string, string> = {};
  // project.json goes last, so it never points at files that aren't there yet.
  for (const asset of uploads) urls[asset.key] = await uploadAsset(projectId, asset);

  // Only a real serializeProject() snapshot carries this; a metadata-only
  // republish (nothing to upload) has nothing for it to apply.
  (payload as any).__applyUrls?.(urls);
  delete (payload as any).__applyUrls;

  let res: Response;
  try {
    res = await serverFetch(`/publish/${encodeURIComponent(projectId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw lostConnection();
  }
  if (!res.ok) throw await refusedBy(res, 'Publish failed');
  return res.json();
}

// ---------------------------------------------------------------------------

// Active publish revisions per project to prevent stale background S3 uploads from overwriting newer ones.
const activePublishRevisions = new Map<string, number>();

// In-memory cache of the latest publication snapshot per project for instant retry
const lastPublishSnapshotMap = new Map<string, PublishedSnapshot>();

/**
 * Stamp resolved asset URLs onto any copy of PublishedProject using the pending uploads map.
 */
function stampResolvedUrls(
  payload: PublishedProject,
  uploads: PendingUpload[],
  urls: Record<string, string>
) {
  for (const m of payload.models) {
    if (m.assets.base.hash) {
      const matchingUpload = uploads.find((u) => u.hash === m.assets.base.hash);
      if (matchingUpload && urls[matchingUpload.key]) {
        m.assets.base.url = urls[matchingUpload.key];
      }
    }
    if (m.assets.variants) {
      for (const [, vref] of Object.entries(m.assets.variants)) {
        if (vref.hash) {
          const matchingUpload = uploads.find((u) => u.hash === vref.hash);
          if (matchingUpload && urls[matchingUpload.key]) {
            vref.url = urls[matchingUpload.key];
          }
        }
      }
    }
    for (const ref of [m.assets.ar, ...Object.values(m.assets.arVariants || {})]) {
      const match = ref?.hash ? uploads.find((u) => u.hash === ref.hash) : undefined;
      if (ref && match && urls[match.key]) ref.url = urls[match.key];
    }
    if (m.cfg?.variants) {
      for (const v of m.cfg.variants) {
        for (const u of uploads) {
          if (
            u.contentType.startsWith('image/') &&
            urls[u.key] &&
            (u.key.includes(`/variants/${v.id}.`) || u.key.includes(`variant_${v.id}_`))
          ) {
            v.image = urls[u.key];
            v.customImage = urls[u.key];
            v.thumbnail = urls[u.key];
          }
        }
      }
    }
    if (m.cfg?.materials) {
      for (const mat of m.cfg.materials) {
        const safeMat = slugify(mat.name || mat.id) || 'mat';
        for (const u of uploads) {
          if (urls[u.key] && u.key.includes(`/materials/${safeMat}.`)) {
            mat.textureUrl = urls[u.key];
          }
        }
      }
    }
    if (m.cfg?.hotspots) {
      for (const hs of m.cfg.hotspots) {
        const safeHs = slugify(hs.id) || 'hs';
        for (const u of uploads) {
          if (urls[u.key] && u.key.includes(`/hotspots/${safeHs}.`)) {
            hs.imageUrl = urls[u.key];
          }
        }
      }
    }
    for (const u of uploads) {
      if (urls[u.key] && u.key.includes(`/images/`) && u.key.includes('/thumbnail.')) {
        m.thumbnail = urls[u.key];
        m.customImage = urls[u.key];
      }
    }
  }
}

/**
 * Publish the entire project to S3. Throws PublishError on any failure — the
 * caller must not mark anything published unless this resolves.
 * Accepts either a ProjectItem or a pre-computed PublishedSnapshot.
 */
export async function publishProjectToS3(
  projectOrSnapshot: ProjectItem | PublishedSnapshot,
  currentUser?: { id?: string; email?: string; firstName?: string; lastName?: string }
): Promise<{ result: PublishResult; payload: PublishedProject }> {
  let snapshot: PublishedSnapshot;
  if ('payload' in projectOrSnapshot && 'uploads' in projectOrSnapshot) {
    snapshot = projectOrSnapshot;
  } else {
    snapshot = await createPublishedSnapshot(projectOrSnapshot, currentUser);
  }

  const { payload, uploads } = snapshot;
  const projectId = payload.projectId;
  const revision = payload.revision || parseInt(payload.version, 10) || 1;

  // Track active revision to guard against older uploads overwriting newer ones
  const currentActiveRev = activePublishRevisions.get(projectId) || 0;
  if (revision < currentActiveRev) {
    console.warn(
      `[publishProjectToS3] Superseded revision ${revision} < active revision ${currentActiveRev}. Aborting upload.`
    );
    throw new PublishError('VALIDATION', `Superseded by newer publication (rev ${currentActiveRev})`);
  }
  activePublishRevisions.set(projectId, revision);

  await runDeferredArCopies(payload);
  await requirePublishServer();
  const rawResult = await publishThroughServer(projectId, payload, uploads);

  // Check again after upload finished before writing S3 payload to IndexedDB
  const latestRev = activePublishRevisions.get(projectId) || revision;
  if (revision < latestRev) {
    console.warn(
      `[publishProjectToS3] Revision ${revision} finished after newer revision ${latestRev} started. Ignoring stale result.`
    );
    throw new PublishError('VALIDATION', `Stale upload ignored (newer revision ${latestRev} is in progress)`);
  }

  payload.publishStatus = 'published';

  // Write-through offline copy so IndexedDB has the remote S3 URLs as well.
  try {
    await saveJSONRecord(`published_project::${projectId}`, payload);
    const pubKey = `${payload.ownerUsername || 'supermajor'}/${payload.projectSlug || projectId}`;
    if (pubKey) {
      await saveJSONRecord(`published_project::${pubKey}`, payload);
    }
  } catch {
    /* non-fatal */
  }

  const result: PublishResult = {
    ...rawResult,
    revision: payload.revision,
    publishId: payload.publishId,
    status: 'published',
  };

  return { result, payload };
}

/**
 * Publish the project locally (IndexedDB only).
 * Phase 1 of the local-first architecture: saves the complete published snapshot
 * into IndexedDB and prepares blob URLs for instant rendering without waiting for S3.
 * Accepts either a ProjectItem or a pre-computed PublishedSnapshot.
 */
export async function publishProjectLocally(
  projectOrSnapshot: ProjectItem | PublishedSnapshot,
  currentUser?: { id?: string; email?: string; firstName?: string; lastName?: string }
): Promise<{ result: PublishResult; payload: PublishedProject }> {
  let snapshot: PublishedSnapshot;
  if ('payload' in projectOrSnapshot && 'uploads' in projectOrSnapshot) {
    snapshot = projectOrSnapshot;
  } else {
    snapshot = await createPublishedSnapshot(projectOrSnapshot, currentUser);
  }

  const { payload: originalPayload, uploads } = snapshot;
  const projectId = originalPayload.projectId;

  // Deep-clone payload so local blob URLs do NOT mutate the original snapshot payload used for S3
  const payload: PublishedProject = JSON.parse(JSON.stringify(originalPayload));

  const urls: Record<string, string> = {};
  for (const { key, hash, blob } of uploads) {
    const liveUrl = URL.createObjectURL(blob);
    urls[key] = liveUrl;
    // Persist blob so it survives refreshes
    await saveModelFile(`pub_${hash}`, blob);
  }

  // Stamp blob URLs onto the local cloned payload
  stampResolvedUrls(payload, uploads, urls);

  // Ensure default base assets have valid URLs even if local blob lookup above was empty
  for (const m of payload.models) {
    if (!m.assets.base.url) {
      const live =
        (m.assets.base.hash ? await getOrRestoreLiveBlobUrl(`pub_${m.assets.base.hash}`) : null) ||
        (await getOrRestoreLiveBlobUrl(m.id));
      if (live) m.assets.base.url = live;
    }
  }

  payload.publishStatus = 'local';

  // Persist project payload locally in IndexedDB
  await saveJSONRecord(`published_project::${projectId}`, payload);
  const pubKey = `${payload.ownerUsername || 'supermajor'}/${payload.projectSlug || projectId}`;
  if (pubKey) {
    await saveJSONRecord(`published_project::${pubKey}`, payload);
  }

  // Maintain local index so modelId or projectId resolves
  try {
    let index: Record<string, string> = (await getJSONRecord<Record<string, string>>('local_published_index')) || {};
    index[projectId] = pubKey;
    index[pubKey] = projectId;
    for (const m of payload.models) {
      if (m.id) index[m.id] = pubKey;
    }
    if (payload.ownerUsername && payload.projectSlug) {
      index[payload.projectSlug] = pubKey;
    }
    await saveJSONRecord('local_published_index', index);
  } catch (err) {
    console.warn('[publishProjectLocally] index update skipped:', err);
  }

  // Store snapshot in memory and metadata in IndexedDB for retry capability
  lastPublishSnapshotMap.set(projectId, snapshot);
  try {
    await saveJSONRecord(`publish_snapshot_meta::${projectId}`, {
      payload: originalPayload,
      uploadsMeta: uploads.map((u) => ({
        key: u.key,
        hash: u.hash,
        contentType: u.contentType,
        cacheControl: u.cacheControl,
      })),
    });
  } catch {
    /* non-fatal */
  }

  const cleanPath = payload.ownerUsername && payload.projectSlug
    ? `/${payload.ownerUsername}/${payload.projectSlug}`
    : `/e/${projectId}`;
  const canonicalUrl = payload.ownerUsername && payload.projectSlug
    ? getPublicProjectUrl(payload.ownerUsername, payload.projectSlug)
    : `local://published_project::${projectId}`;

  const result: PublishResult = {
    publicUrl: cleanPath,
    canonicalUrl,
    ownerUsername: payload.ownerUsername,
    projectSlug: payload.projectSlug,
    modelSlugs: getPublishedModelSlugs(payload.models),
    configUrl: `local://published_project::${projectId}`,
    version: payload.version,
    revision: payload.revision,
    publishId: payload.publishId,
    status: 'local',
    publishedAt: payload.publishedAt,
    updatedAt: payload.updatedAt || new Date().toISOString(),
  };

  return { result, payload };
}

/**
 * Retry publishing the saved publication snapshot to S3.
 * Uses the exact saved publication snapshot rather than reconstructing it from live editor state.
 */
export async function retryPublishToS3(
  projectId: string,
  currentUser?: { id?: string; email?: string; firstName?: string; lastName?: string }
): Promise<{ result: PublishResult; payload: PublishedProject }> {
  // 1. Check in-memory snapshot map
  let snapshot = lastPublishSnapshotMap.get(projectId);

  // 2. If not in memory, reconstruct from IndexedDB snapshot metadata
  if (!snapshot) {
    const meta = await getJSONRecord<{
      payload: PublishedProject;
      uploadsMeta: Array<{ key: string; hash: string; contentType: string; cacheControl: string }>;
    }>(`publish_snapshot_meta::${projectId}`);

    if (meta && meta.payload && Array.isArray(meta.uploadsMeta)) {
      const uploads: PendingUpload[] = [];
      for (const u of meta.uploadsMeta) {
        const blob = await getModelFile(`pub_${u.hash}`);
        if (blob) {
          uploads.push({
            key: u.key,
            hash: u.hash,
            blob,
            contentType: u.contentType,
            cacheControl: u.cacheControl,
          });
        }
      }
      snapshot = { payload: meta.payload, uploads };
      lastPublishSnapshotMap.set(projectId, snapshot);
    }
  }

  if (!snapshot) {
    // Fallback: read existing offline publication
    const offline = await getOfflinePublishedProject(projectId);
    if (offline) {
      snapshot = { payload: offline, uploads: [] };
    } else {
      throw new PublishError('NOT_CONFIGURED', 'No saved publication snapshot found to retry.');
    }
  }

  return publishProjectToS3(snapshot, currentUser);
}

/**
 * Updates only top-level fields of an already-published project — e.g.
 * `viewerModes` (3D Viewer / AR View / Virtual Try On) or `isPrivateRestrictOn`
 * — without re-baking, re-hashing or re-uploading any 3D file or image.
 *
 * `createPublishedSnapshot` (used by a normal publish) rebuilds every model's
 * GLB from scratch and re-hashes it, which is the slow part of publishing and
 * is pointless for a toggle that changes nothing about the 3D content. This
 * instead reuses the already-published payload — which already has every
 * asset's real URL — and only replaces `patch`'s fields, so the only actual
 * work is writing the one small project.json file.
 *
 * Returns null when nothing has been published yet, so the caller can fall
 * back to a normal publish (the one case where there is nothing to patch).
 */
export async function republishProjectMetadata(
  projectId: string,
  patch: Partial<Pick<PublishedProject, 'viewerModes' | 'isPrivateRestrictOn' | 'shareToWeb'>>,
  currentUser?: { id?: string; email?: string; firstName?: string; lastName?: string }
): Promise<{ result: PublishResult; payload: PublishedProject } | null> {
  const existing = lastPublishSnapshotMap.get(projectId)?.payload
    ?? (await getJSONRecord<{ payload: PublishedProject }>(`publish_snapshot_meta::${projectId}`))?.payload
    ?? (await getOfflinePublishedProject(projectId));
  if (!existing) return null;

  const payload: PublishedProject = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  const snapshot: PublishedSnapshot = { payload, uploads: [] };

  // Kept in step with a real publish: the local copy updates first (instant),
  // then the live one in the background — same two phases, just nothing to upload.
  const local = await publishProjectLocally(snapshot, currentUser);
  publishProjectToS3(snapshot, currentUser).catch((err) => {
    console.warn('[republishProjectMetadata] Background publish failed:', err);
  });
  return local;
}

// ---------------------------------------------------------------------------

const isValidPub = (json: any): json is PublishedProject =>
  json && json.schema === PUBLISHED_SCHEMA && Array.isArray(json.models);

/**
 * Set when a public read failed because of the connection (offline, dropped,
 * timed out, or the server was overloaded) rather than because the file isn't
 * there. A slow phone network must not be mistaken for "not published".
 */
export interface RemoteFetchContext {
  networkTrouble: boolean;
}

async function getJsonPublic(url: string, ctx?: RemoteFetchContext): Promise<any | null> {
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) {
      // 403/404 mean "no such file" on S3; these mean "try again later".
      if (ctx && (res.status >= 500 || res.status === 408 || res.status === 429)) ctx.networkTrouble = true;
      return null;
    }
    return await res.json();
  } catch {
    // The request itself failed (no connection, dropped, or the body never
    // finished downloading).
    if (ctx) ctx.networkTrouble = true;
    return null;
  }
}

/**
 * Resolve a pubKey (the S3 folder prefix) from an index entry.
 * Index entries may be:
 *   - New format: { pubKey: "st-1/pub_ABC123", publishId: "pub_ABC123", revision: 8 }
 *   - Old format: plain string "st-1/nike-shoe" (pre-publishId scheme)
 */
function resolvePubKeyFromIndexEntry(entry: any): string | null {
  if (!entry) return null;
  if (typeof entry === 'object' && entry.pubKey) return String(entry.pubKey);
  if (typeof entry === 'string' && entry.includes('/')) return entry;
  return null;
}

/** Read a published project.json straight from public S3 (no backend, no creds).
 *
 * ALWAYS resolves through index.json so the canonical slug → publishId → project.json
 * chain is respected. Never directly attempts `{id}/project.json` because `id` is
 * now a slug ("st-1/nike-shoe") not the S3 folder ("st-1/pub_ABC123").
 */
async function directFetch(id: string, ctx?: RemoteFetchContext): Promise<PublishedProject | null> {
  const base = s3PublicBase();
  if (!base) return null;

  const t = Date.now();

  // Always resolve via index.json — slug → publishId → project.json
  const index = await getJsonPublic(`${base}/${INDEX_KEY}?_t=${t}`, ctx);
  const entry = index && index[id];
  const pubKey = resolvePubKeyFromIndexEntry(entry);
  if (pubKey) {
    const json = await getJsonPublic(`${base}/${pubKey}/project.json?_t=${t}`, ctx);
    if (isValidPub(json)) return stripAssetVersionParams(json);
  }

  // If id is a composite "username/slug", also try looking up just the slug part
  if (id.includes('/')) {
    const slug = id.split('/').pop();
    const slugEntry = slug && index && index[slug];
    const slugPubKey = resolvePubKeyFromIndexEntry(slugEntry);
    if (slugPubKey) {
      const json = await getJsonPublic(`${base}/${slugPubKey}/project.json?_t=${t}`, ctx);
      if (isValidPub(json)) return stripAssetVersionParams(json);
    }
  }

  // Legacy fallback: old plain-string pubKey entries point directly to the S3 folder
  // (e.g. "st-1/nike-shoe" before the publishId refactor, or legacy "projects/{id}/published")
  if (pubKey && !pubKey.includes('pub_')) {
    // Old-scheme pubKey "username/projectSlug" — try directly as S3 folder path
    const json = await getJsonPublic(`${base}/${pubKey}/project.json?_t=${t}`, ctx);
    if (isValidPub(json)) return stripAssetVersionParams(json);
  }

  // Last resort: legacy projectId-based path (pre-username scheme)
  if (!id.includes('/')) {
    const json = await getJsonPublic(`${base}/${legacyPubPrefix(id)}/project.json?_t=${t}`, ctx);
    if (isValidPub(json)) return stripAssetVersionParams(json);
  }

  return null;
}

function getFallbackModelSrc(category: string, name: string = ''): string {
  const n = (name + ' ' + category).toLowerCase();
  if (n.includes('shoe') || n.includes('footwear') || n.includes('pegasus') || n.includes('sneaker') || n.includes('product-3')) {
    return 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/MaterialsVariantsShoe/glTF-Binary/MaterialsVariantsShoe.glb';
  }
  if (n.includes('watch') || n.includes('chronograph') || n.includes('car')) {
    return 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/ToyCar/glTF-Binary/ToyCar.glb';
  }
  if (n.includes('chair') || n.includes('furniture')) {
    return 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/SheenChair/glTF-Binary/SheenChair.glb';
  }
  return 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb';
}

function getDefaultPublishedSceneConfig(modelSrc?: string, modelName?: string, mb?: number): SceneConfig {
  return {
    scene: {
      envId: 'studio-soft',
      turntable: 0,
      exposure: 1,
      shadow: true,
      shadowIntensity: 1.0,
      softness: 0.9,
      bg: '#f4f3ef',
      mode: 'light',
      fov: 29,
      limits: 'free',
      autoRotate: false,
      ground: true,
      explode: 0,
    },
    lights: [
      { id: 'l1', name: 'Environment', type: 'ibl', on: true },
      { id: 'l2', name: 'Contact shadow', type: 'shadow', on: true },
    ],
    views: JSON.parse(JSON.stringify(DEFAULT_SAVED_VIEWS)),
    variants: [
      {
        id: 'c1',
        label: 'Default',
        hex: '#E8E3D7',
        src: modelSrc,
        fileName: modelName ? `${modelName}.glb` : undefined,
        mb: mb,
      },
    ],
    activeVariant: 'c1',
    hotspots: [],
    animation: {
      clip: null,
      playing: false,
    },
    ar: {
      placement: 'Floor',
      dims: null,
    },
    embed: {
      domains: [],
    },
  };
}

/**
 * Fetch a published project solely from remote S3 or backend server.
 * Returns null if not found or unavailable.
 */
/**
 * Same as fetchRemotePublishedProject, but also says whether a missing result
 * may just be the connection (so the caller keeps waiting instead of showing
 * "not published").
 */
export async function fetchRemotePublishedProjectDetailed(
  id: string
): Promise<{ project: PublishedProject | null; networkTrouble: boolean }> {
  const ctx: RemoteFetchContext = { networkTrouble: false };
  const project = await fetchRemotePublishedProject(id, ctx);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return { project, networkTrouble: !project && (ctx.networkTrouble || offline) };
}

export async function fetchRemotePublishedProject(id: string, ctx?: RemoteFetchContext): Promise<PublishedProject | null> {
  const t = Date.now();
  // 1. via the backend — skipped on S3 static hosting with a same-site "/api" base:
  // there is no server there, so the request can only 404 (as resolvePublishMode does).
  const noBackend = isStaticS3Website() && API_BASE.startsWith('/');
  try {
    if (noBackend) throw new Error('no backend on static hosting');
    const res = await fetch(`${API_BASE}/published/${encodeURIComponent(id)}?_t=${t}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const json = await res.json().catch(() => null);
      if (isValidPub(json)) return stripAssetVersionParams(json);
    }
  } catch {
    /* try direct */
  }

  // 2. direct from public S3
  try {
    const direct = await directFetch(id, ctx);
    if (direct) return direct;
  } catch {
    /* not found */
  }

  return null;
}

/**
 * Fetch a published project.
 * Local-first resolution order:
 *   1. Offline/IndexedDB published project record (instant access for publisher)
 *   2. Remote S3 / Backend publication (used for external users and syncing updates)
 *   3. Revision comparison: If both local and remote exist, latest revision wins without downgrading
 *   4. Local workspace project scan & Live Projects registry (fallback for dev)
 */
export async function fetchPublishedProject(id: string): Promise<PublishedProject> {
  // 1. Check offline / local published record in IndexedDB
  let localData: PublishedProject | null = null;
  try {
    localData = await getOfflinePublishedProject(id);
  } catch {
    /* continue to remote */
  }

  // 2. Check remote from S3 or backend
  let remoteData: PublishedProject | null = null;
  try {
    remoteData = await fetchRemotePublishedProject(id);
  } catch {
    /* continue */
  }

  // 3. Resolve using revision comparison
  if (localData && remoteData) {
    const localRev = localData.revision ?? (parseInt(localData.version || '0', 10) || 0);
    const remoteRev = remoteData.revision ?? (parseInt(remoteData.version || '0', 10) || 0);

    // If remote has the same or newer revision, use remote
    if (remoteRev >= localRev) {
      return remoteData;
    }
    // Remote is older (e.g. background upload still in flight) — do NOT downgrade to older remote!
    return localData;
  }

  if (localData) {
    return localData;
  }

  if (remoteData) {
    return remoteData;
  }

  // 4. Resolve from localStorage projects or db.getLiveProjects()
  const localOrSeed = await resolveLocalOrSeedPublishedProject(id);
  if (localOrSeed) return localOrSeed;

  throw new FetchPublishedError(
    'NOT_FOUND',
    `No published project found for "${id}". It may not be published yet, or S3 is unreachable.`
  );
}

/**
 * Returns true if the cached PublishedProject payload contains stale legacy asset
 * URLs from the old `client/{username}/models/...` path scheme. These must be dropped
 * so the viewer does not attempt to load from paths that no longer exist in S3.
 */
function hasLegacyClientPaths(pub: PublishedProject): boolean {
  for (const m of pub.models || []) {
    const baseUrl = m.assets?.base?.url || '';
    if (baseUrl && /\/client\/[^/]+\/models\//.test(baseUrl)) return true;
    for (const [, vref] of Object.entries(m.assets?.variants || {})) {
      if (vref.url && /\/client\/[^/]+\/models\//.test(vref.url)) return true;
    }
  }
  return false;
}

/** Last successfully-published copy for this project, kept locally. */
export async function getOfflinePublishedProject(id: string): Promise<PublishedProject | null> {
  try {
    // 1. Direct record lookup
    let json = await getJSONRecord<PublishedProject>(`published_project::${id}`);
    if (isValidPub(json)) {
      // Drop stale legacy cache with old client/{username}/models/... S3 paths.
      // These would cause 404s; the publisher should re-publish to get fresh paths.
      if (hasLegacyClientPaths(json)) {
        console.warn('[publishService] Dropped stale legacy-path cache for:', id);
        json = null as any;
      } else {
        return await restoreProjectBlobs(json);
      }
    }

    // 2. Check local index mapping (may be richer object or legacy plain string)
    const index = (await getJSONRecord<Record<string, any>>('local_published_index')) || {};
    const indexEntry = index[id];
    // New format: { pubKey: "...", publishId: "...", revision: N }
    // Old format: plain string
    const mappedKey = typeof indexEntry === 'object' && indexEntry?.pubKey
      ? indexEntry.pubKey
      : (typeof indexEntry === 'string' ? indexEntry : null);

    if (mappedKey) {
      json = await getJSONRecord<PublishedProject>(`published_project::${mappedKey}`);
      if (isValidPub(json) && !hasLegacyClientPaths(json)) {
        return await restoreProjectBlobs(json);
      }
    }

    // 3. Check clean slug or composite username/slug
    const cleanId = id.replace(/^\/+/, '');
    const parts = cleanId.split('/');
    const slug = parts[parts.length - 1];

    if (slug && slug !== id) {
      json = await getJSONRecord<PublishedProject>(`published_project::${slug}`);
      if (isValidPub(json) && !hasLegacyClientPaths(json)) return await restoreProjectBlobs(json);
    }

    // 4. Search any indexed entry matching cleanId or slug
    for (const [k, v] of Object.entries(index)) {
      const vKey = typeof v === 'object' && v?.pubKey ? v.pubKey : (typeof v === 'string' ? v : null);
      if (k === cleanId || vKey === cleanId || k === slug || vKey === slug) {
        json = (await getJSONRecord<PublishedProject>(`published_project::${k}`)) ||
               (vKey ? await getJSONRecord<PublishedProject>(`published_project::${vKey}`) : null);
        if (isValidPub(json) && !hasLegacyClientPaths(json)) return await restoreProjectBlobs(json);
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function restoreProjectBlobs(json: PublishedProject): Promise<PublishedProject> {
  if (json && Array.isArray(json.models)) {
    for (const m of json.models) {
      if (!m.assets.base.url || m.assets.base.url.startsWith('blob:')) {
        const restored =
          (m.assets.base.hash ? await getOrRestoreLiveBlobUrl(`pub_${m.assets.base.hash}`) : null) ||
          (await getOrRestoreLiveBlobUrl(m.id));
        if (restored) {
          m.assets.base.url = restored;
        } else if (!m.assets.base.url) {
          m.assets.base.url = getFallbackModelSrc(json.cat || 'Other', m.name);
        }
      }
      if (m.assets.variants) {
        for (const [, vref] of Object.entries(m.assets.variants)) {
          if (!vref.url || vref.url.startsWith('blob:')) {
            const restored = vref.hash ? await getOrRestoreLiveBlobUrl(`pub_${vref.hash}`) : null;
            if (restored) {
              vref.url = restored;
            }
          }
        }
      }
    }
  }
  return json;
}

/**
 * Resolve project from localStorage user projects or db.getLiveProjects().
 * Guarantees that any project marked live (e.g. /client/new-product-3, /admin/ss26-eyewear)
 * always renders its 3D models seamlessly on localhost and hosted static environments.
 */
export async function resolveLocalOrSeedPublishedProject(id: string): Promise<PublishedProject | null> {
  const normId = id.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanId = id.replace(/^\/+/, '');
  const parts = cleanId.split('/');
  const username = parts.length > 1 ? parts[0] : '';
  const slug = parts[parts.length - 1];

  // 1. Scan cross-user localStorage projects
  let matchedProject: ProjectItem | null = null;
  let matchedOwner = username || 'client';

  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('supermajor_') && key.endsWith('_projects')) {
        try {
          const projs: ProjectItem[] = JSON.parse(localStorage.getItem(key) || '[]');
          if (Array.isArray(projs)) {
            const found = projs.find((p) => {
              const pNorm = (p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              const pSlug = (p.projectSlug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              return (
                p.id === id ||
                p.id === slug ||
                pNorm === normId ||
                pNorm === slug.replace(/[^a-z0-9]/g, '') ||
                pSlug === normId ||
                pSlug === slug.replace(/[^a-z0-9]/g, '') ||
                (p.publicUrl && p.publicUrl.toLowerCase().includes(slug.toLowerCase()))
              );
            });
            if (found) {
              matchedProject = found;
              const userKeyPart = key.replace(/^supermajor_/, '').replace(/_projects$/, '');
              matchedOwner = found.ownerUsername || userKeyPart;
              break;
            }
          }
        } catch {}
      }
    }
  }

  // 2. Check db.getLiveProjects()
  const liveList = db.getLiveProjects();
  const liveMatch = liveList.find((lp) => {
    const lpNorm = lp.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const lpUrl = (lp.publicUrl || '').toLowerCase();
    return (
      lp.id === id ||
      lp.id === slug ||
      lpUrl.endsWith('/' + cleanId.toLowerCase()) ||
      lpUrl.endsWith('/' + slug.toLowerCase()) ||
      lpUrl.includes(cleanId.toLowerCase()) ||
      lpUrl.includes(slug.toLowerCase()) ||
      lpNorm === normId ||
      lpNorm === slug.replace(/[^a-z0-9]/g, '')
    );
  });

  if (!matchedProject && !liveMatch) {
    return null;
  }

  const projName = matchedProject?.name || liveMatch?.name || '3D Experience';
  const projDesc = matchedProject?.desc || liveMatch?.desc || '';
  const projCat = matchedProject?.cat || liveMatch?.category || 'Eyewear';
  const ownerUsername = matchedProject?.ownerUsername || liveMatch?.ownerUsername || matchedOwner;
  const projectSlug = matchedProject?.projectSlug || slug;
  const projectId = matchedProject?.id || liveMatch?.id || `proj_${slug}`;
  const version = matchedProject?.publishedVersion || liveMatch?.version || 'v1.0.0';

  // Build PublishedModels
  const models: PublishedModel[] = [];

  if (matchedProject && matchedProject.models && matchedProject.models.length > 0) {
    for (let idx = 0; idx < matchedProject.models.length; idx++) {
      const m = matchedProject.models[idx];
      let resolvedSrc = m.src;
      if (!resolvedSrc || resolvedSrc.startsWith('blob:')) {
        const liveBlob = await getOrRestoreLiveBlobUrl(m.id);
        if (liveBlob) resolvedSrc = liveBlob;
      }
      if (!resolvedSrc) {
        resolvedSrc = getFallbackModelSrc(projCat, m.name);
      }

      models.push({
        id: m.id || `m_${idx + 1}`,
        name: m.name || `Model ${idx + 1}`,
        mb: m.mb || 2.7,
        thumbnail: m.thumbnail,
        customImage: m.customImage,
        isDefault: idx === 0,
        assets: {
          base: { url: resolvedSrc, hash: null },
          variants: {},
        },
        cfg: m.cfg || getDefaultPublishedSceneConfig(resolvedSrc, m.name, m.mb),
      });
    }
  } else {
    // Provide realistic 3D model (e.g. nike_air_zoom_pegasus_36 for prod-3 or category-appropriate model)
    const modelName = liveMatch?.id?.includes('prod3') || slug.includes('product-3')
      ? 'nike_air_zoom_pegasus_36'
      : (projCat === 'Footwear' || projName.toLowerCase().includes('shoe') ? 'pro_footwear_runner' : `${slug}_model`);
    const modelSrc = getFallbackModelSrc(projCat, modelName);

    models.push({
      id: `m_${projectId}`,
      name: modelName,
      mb: 5.8,
      isDefault: true,
      assets: {
        base: { url: modelSrc, hash: null },
        variants: {},
      },
      cfg: getDefaultPublishedSceneConfig(modelSrc, modelName, 5.8),
    });
  }

  const payload: PublishedProject = {
    schema: PUBLISHED_SCHEMA,
    projectId,
    ownerUsername,
    projectSlug,
    name: projName,
    desc: projDesc,
    cat: projCat,
    publishedAt: liveMatch?.publishedAt || new Date().toISOString(),
    updatedAt: liveMatch?.updatedAt || new Date().toISOString(),
    version,
    versionHistory: [
      {
        version,
        date: liveMatch?.publishedAt || new Date().toISOString(),
        notes: 'Initial publish',
      },
    ],
    defaultModelId: models[0]?.id || 'm1',
    models,
    publishedBy: {
      name: liveMatch?.ownerName || ownerUsername,
      email: liveMatch?.ownerEmail,
    },
    isPrivateRestrictOn: Boolean(matchedProject?.isPrivateRestrictOn),
    viewerModes: matchedProject?.viewerModes,
    workspaceOwnerKey: matchedOwner,
  };

  // Cache locally to IndexedDB so it's instantly available next time
  try {
    await saveJSONRecord(`published_project::${projectId}`, payload);
    await saveJSONRecord(`published_project::${cleanId}`, payload);
    let index: Record<string, string> = (await getJSONRecord<Record<string, string>>('local_published_index')) || {};
    index[projectId] = cleanId;
    index[cleanId] = projectId;
    index[slug] = projectId;
    await saveJSONRecord('local_published_index', index);
  } catch {}

  return payload;
}
