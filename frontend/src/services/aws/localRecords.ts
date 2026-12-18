// This browser's own copies of upload records and workspace settings. The shared
// copies are written by the server; no AWS keys ever reach the browser.
import { ExperienceAssetRecord, ExperienceRecord, WorkspaceSettingsRecord } from '../../types/aws';
import { getAwsConfig } from './awsConfig';

const LOCAL_STORAGE_PREFIX = 'aws_dynamo_cache_';

const saveRecord = (table: string, key: string, item: any) => {
  try {
    localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${table}_${key}`, JSON.stringify(item));
    const catalogKey = `${LOCAL_STORAGE_PREFIX}${table}_catalog`;
    const catalog: any[] = listRecords(table);
    const existingIndex = catalog.findIndex((i: any) => i.id === key || i.assetId === key || i.experienceId === key);
    if (existingIndex >= 0) {
      catalog[existingIndex] = item;
    } else {
      catalog.unshift(item);
    }
    localStorage.setItem(catalogKey, JSON.stringify(catalog));
  } catch (err) {
    console.warn('Saving the local record failed:', err);
  }
};

const readRecord = (table: string, key: string): any | null => {
  try {
    return JSON.parse(localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${table}_${key}`) || 'null');
  } catch {
    return null;
  }
};

const listRecords = (table: string): any[] => {
  try {
    return JSON.parse(localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${table}_catalog`) || '[]');
  } catch {
    return [];
  }
};

export const saveAssetMetadata = (asset: ExperienceAssetRecord): void =>
  saveRecord(getAwsConfig().dynamoAssetsTable, asset.assetId, asset);

export const listAllCachedExperiences = (): ExperienceRecord[] => listRecords(getAwsConfig().dynamoExperiencesTable);

export const listAllCachedAssets = (): ExperienceAssetRecord[] => listRecords(getAwsConfig().dynamoAssetsTable);

const settingsKey = (workspaceId: string) => `workspace_settings_${workspaceId}`;

export const getLocalWorkspaceSettings = (workspaceId: string): WorkspaceSettingsRecord | null =>
  readRecord(getAwsConfig().dynamoExperiencesTable, settingsKey(workspaceId));

export const saveLocalWorkspaceSettings = (
  settings: Partial<WorkspaceSettingsRecord>,
  workspaceId: string
): WorkspaceSettingsRecord => {
  const fullSettings: WorkspaceSettingsRecord = {
    workspaceName: '',
    workspaceSlug: '',
    watermark: true,
    publicShare: true,
    embedDomains: [],
    budgets: {},
    maxFileSize: 25,
    apiKeys: [],
    ...(getLocalWorkspaceSettings(workspaceId) || {}),
    ...settings,
    workspaceId,
    updatedAt: new Date().toISOString(),
    persistedInDynamo: false,
  };
  saveRecord(getAwsConfig().dynamoExperiencesTable, settingsKey(workspaceId), fullSettings);
  return fullSettings;
};
