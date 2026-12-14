import { WorkspaceSettingsRecord } from '../../types/aws';
import {
  saveWorkspaceSettingsToDynamo,
  getWorkspaceSettingsFromDynamo,
} from '../aws/dynamoService';
import { getAwsConfig } from '../aws/awsConfig';

const PUBLISH_API_URL = ((import.meta as any).env?.VITE_PUBLISH_API_URL || '/api').replace(/\/+$/, '');

export interface SaveSettingsResponse {
  success: boolean;
  settings: WorkspaceSettingsRecord;
  dynamoSuccess?: boolean;
  source?: 'dynamodb' | 'local_fallback' | 'local_storage';
  warning?: string;
  error?: string;
  /** The save didn't reach the shared copy; only this browser has it for now. */
  localOnly?: boolean;
  /** The server also wrote the shared 3D Spec Rules file. */
  specRulesShared?: boolean;
}

/**
 * Key of the one set of 3D Spec Rules (triangle budgets, max file size) that
 * admins and super admins set for every account.
 */
export const PLATFORM_SPEC_ID = 'platform';

// The shared copy of the 3D Spec Rules: one file in the published-files bucket,
// read through its public address, so every account on every device (with or
// without the publish server) gets the same rules.
const SPEC_RULES_KEY = 'projects/spec-rules.json';
type SpecRules = Pick<Partial<WorkspaceSettingsRecord>, 'budgets' | 'maxFileSize' | 'studioName' | 'updatedAt'>;

/** The studio name every account shows until an admin sets another. */
export const DEFAULT_STUDIO_NAME = 'Super Major Studio';

const pickSpecRules = (src: any): SpecRules => {
  const out: SpecRules = {};
  if (src?.budgets && typeof src.budgets === 'object' && Object.keys(src.budgets).length > 0) out.budgets = src.budgets;
  if (Number(src?.maxFileSize) > 0) out.maxFileSize = Number(src.maxFileSize);
  if (typeof src?.studioName === 'string' && src.studioName.trim()) out.studioName = src.studioName.trim().slice(0, 60);
  return out;
};

const readSharedSpecRules = async (): Promise<SpecRules | null> => {
  try {
    // Loaded on use: publishService imports the store, which imports this file.
    const base = (await import('../publishService')).getS3PublicBase();
    if (!base) return null;
    const res = await fetch(`${base}/${SPEC_RULES_KEY}?_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
};

/**
 * Writes the shared rules file straight from the browser (no publish server).
 * A save older than the one already there is dropped: the newest save wins.
 */
const writeSharedSpecRulesFromBrowser = async (patch: SpecRules, savedAt: string): Promise<boolean> => {
  const { accessKeyId, secretAccessKey, region, s3Bucket } = getAwsConfig();
  if (!accessKeyId || !secretAccessKey || !region || !s3Bucket) return false;
  try {
    // Loaded only when needed, so the AWS SDK isn't part of every page's start-up.
    const { S3Client, PutObjectCommand, GetObjectCommand } = await import('@aws-sdk/client-s3');
    const s3 = new S3Client({ region, credentials: { accessKeyId, secretAccessKey } });
    let current: SpecRules = {};
    try {
      const got = await s3.send(new GetObjectCommand({ Bucket: s3Bucket, Key: SPEC_RULES_KEY }));
      current = JSON.parse(await (got.Body as any).transformToString('utf-8')) || {};
    } catch {
      current = {};
    }
    if (current.updatedAt && current.updatedAt > savedAt) return true;
    const rules = pickSpecRules(patch);
    const next: SpecRules = {
      ...current,
      ...(rules.budgets ? { budgets: { ...(current.budgets || {}), ...rules.budgets } } : {}),
      ...(rules.maxFileSize ? { maxFileSize: rules.maxFileSize } : {}),
      ...(rules.studioName ? { studioName: rules.studioName } : {}),
      updatedAt: savedAt,
    };
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Bucket,
        Key: SPEC_RULES_KEY,
        Body: JSON.stringify(next),
        ContentType: 'application/json',
        CacheControl: 'no-cache',
      })
    );
    return true;
  } catch (err) {
    console.warn('[workspaceSettingsApi] shared spec rules save failed:', err);
    return false;
  }
};

/** Saves the shared rules through the server, or from the browser when the server can't. */
const pushSpecRules = async (patch: SpecRules, savedAt: string): Promise<SaveSettingsResponse | null> => {
  const rules = pickSpecRules(patch);
  const backend = await postToServer({ ...rules, updatedAt: savedAt }, PLATFORM_SPEC_ID);
  if (backend?.specRulesShared) return backend;
  const shared = await writeSharedSpecRulesFromBrowser(rules, savedAt);
  return shared ? { ...(backend || { success: true, settings: emptySettings(PLATFORM_SPEC_ID) }), specRulesShared: true } : null;
};

/** Settings belong to one account: its id (or email), the same key the store uses. */
export const workspaceIdFor = (user?: { id?: string; email?: string } | null): string =>
  user?.id || user?.email || 'guest_user';

const emptySettings = (workspaceId: string): WorkspaceSettingsRecord => ({
  workspaceId,
  workspaceName: '',
  workspaceSlug: '',
  watermark: true,
  publicShare: true,
  embedDomains: [],
  budgets: {},
  maxFileSize: 25,
  apiKeys: [],
  updatedAt: new Date().toISOString(),
  persistedInDynamo: false,
});

// Saves the server didn't take yet (it was down or unreachable), kept in this
// browser and sent again until it does, so every account gets them in the end.
const PENDING_KEY = (workspaceId: string) => `sm_pending_workspace_settings_${workspaceId}`;

const readPending = (workspaceId: string): Partial<WorkspaceSettingsRecord> | null => {
  try {
    if (workspaceId === PLATFORM_SPEC_ID) {
      // Spec Rules saves wait in their own slot (below). A leftover from the old
      // slot has no save time and may not be an admin's, so it is never sent.
      localStorage.removeItem(PENDING_KEY(workspaceId));
      return null;
    }
    const raw = localStorage.getItem(PENDING_KEY(workspaceId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writePending = (workspaceId: string, patch: Partial<WorkspaceSettingsRecord> | null) => {
  try {
    if (patch) localStorage.setItem(PENDING_KEY(workspaceId), JSON.stringify(patch));
    else localStorage.removeItem(PENDING_KEY(workspaceId));
  } catch {
    /* storage unavailable */
  }
};

/** POST to the server; the parsed reply when it accepted the save, else null. */
const postToServer = async (
  settings: Partial<WorkspaceSettingsRecord>,
  workspaceId: string
): Promise<SaveSettingsResponse | null> => {
  try {
    const res = await fetch(`${PUBLISH_API_URL}/workspace-settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settings, workspaceId }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.success ? data : null;
  } catch (err) {
    console.warn('[workspaceSettingsApi] backend save error:', err);
    return null;
  }
};

// An admin's Spec Rules save that hasn't reached the shared file yet, with the
// time Save was pressed. Only the Settings page (admins only) creates one.
const SPEC_PENDING_KEY = 'sm_pending_spec_rules_v2';
type PendingSpec = { rules: SpecRules; savedAt: string };

const readPendingSpec = (): PendingSpec | null => {
  try {
    const p = JSON.parse(localStorage.getItem(SPEC_PENDING_KEY) || 'null');
    return p && p.rules && typeof p.savedAt === 'string' ? p : null;
  } catch {
    return null;
  }
};

const writePendingSpec = (p: PendingSpec | null) => {
  try {
    if (p) localStorage.setItem(SPEC_PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(SPEC_PENDING_KEY);
  } catch {
    /* storage unavailable */
  }
};

/** Sends the waiting Spec Rules save, unless a newer one is already shared. True when none is left. */
const flushPendingSpec = async (): Promise<boolean> => {
  const pending = readPendingSpec();
  if (!pending) return true;
  const shared = await readSharedSpecRules();
  const ok =
    (shared?.updatedAt && shared.updatedAt >= pending.savedAt) || (await pushSpecRules(pending.rules, pending.savedAt));
  if (ok && JSON.stringify(readPendingSpec()) === JSON.stringify(pending)) writePendingSpec(null);
  return Boolean(ok);
};

/** Sends this workspace's waiting save, if any. True when nothing is left waiting. */
const flushPending = async (workspaceId: string): Promise<boolean> => {
  if (workspaceId === PLATFORM_SPEC_ID) return flushPendingSpec();
  const pending = readPending(workspaceId);
  if (!pending) return true;
  const ok = await postToServer(pending, workspaceId);
  // Only clear it if no newer save was queued while this one was in flight.
  if (ok && JSON.stringify(readPending(workspaceId)) === JSON.stringify(pending)) writePending(workspaceId, null);
  return Boolean(ok);
};

export const workspaceSettingsApi = {
  /** This workspace's settings: the backend first, then this browser's copy. */
  async getSettings(workspaceId: string): Promise<WorkspaceSettingsRecord> {
    if (workspaceId !== PLATFORM_SPEC_ID) return this.getOwnSettings(workspaceId);
    // 3D Spec Rules: the shared file decides, unless this browser holds an admin
    // save that is newer and hasn't reached it yet.
    const own = await this.getOwnSettings(workspaceId);
    const shared = await readSharedSpecRules();
    const pending = readPendingSpec();
    const pendingIsNewer = pending && !(shared?.updatedAt && shared.updatedAt >= pending.savedAt);
    return {
      ...own,
      ...pickSpecRules(shared),
      ...(pendingIsNewer ? pickSpecRules(pending.rules) : {}),
      workspaceId,
    };
  },

  async getOwnSettings(workspaceId: string): Promise<WorkspaceSettingsRecord> {
    // A save that didn't reach the server before is sent now.
    await flushPending(workspaceId);
    const pending = readPending(workspaceId);
    try {
      const res = await fetch(`${PUBLISH_API_URL}/workspace-settings?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object' && !data.error) {
          // A save still waiting for the server is newer than what the server has.
          return { ...emptySettings(workspaceId), ...data, ...(pending || {}), workspaceId } as WorkspaceSettingsRecord;
        }
      }
    } catch (err) {
      console.warn('[workspaceSettingsApi] backend fetch error, using the local copy:', err);
    }

    const fallback = await getWorkspaceSettingsFromDynamo(workspaceId);
    return fallback
      ? { ...emptySettings(workspaceId), ...fallback, ...(pending || {}), workspaceId }
      : { ...emptySettings(workspaceId), ...(pending || {}), workspaceId };
  },

  /** Saves this workspace's settings to the backend and to this browser's copy. */
  async updateSettings(
    settings: Partial<WorkspaceSettingsRecord>,
    workspaceId: string
  ): Promise<SaveSettingsResponse> {
    if (workspaceId === PLATFORM_SPEC_ID) {
      const savedAt = new Date().toISOString();
      const rules: SpecRules = { ...pickSpecRules(readPendingSpec()?.rules), ...pickSpecRules(settings) };
      const shared = await pushSpecRules(rules, savedAt);
      // Keeps this browser's copy too (used when nothing else can be reached).
      const clientResult = await saveWorkspaceSettingsToDynamo(settings, workspaceId);
      writePendingSpec(shared ? null : { rules, savedAt });
      return {
        success: true,
        settings: { ...clientResult.settings, ...rules },
        dynamoSuccess: Boolean(shared?.dynamoSuccess || clientResult.dynamoSuccess),
        specRulesShared: Boolean(shared),
        localOnly: !shared,
      };
    }

    // Anything still waiting goes along with this save.
    const pending = readPending(workspaceId);
    const toSend = pending ? { ...pending, ...settings } : settings;
    const backendResult = await postToServer(toSend, workspaceId);
    const clientResult = await saveWorkspaceSettingsToDynamo(settings, workspaceId);

    if (backendResult) {
      writePending(workspaceId, null);
      return {
        ...backendResult,
        dynamoSuccess: backendResult.dynamoSuccess || clientResult.dynamoSuccess,
      };
    }

    // The server didn't take it: keep it and send it again later.
    if (!clientResult.dynamoSuccess) writePending(workspaceId, toSend);
    return {
      success: true,
      settings: clientResult.settings,
      dynamoSuccess: clientResult.dynamoSuccess,
      warning: clientResult.error,
      localOnly: !clientResult.dynamoSuccess,
    };
  },

  /** Sends any save that is still waiting for the server. True when none is left. */
  flushPending,
};
