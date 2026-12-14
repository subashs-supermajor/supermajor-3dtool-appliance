import { SceneConfig } from './index';

export type AssetStatus = 'uploaded' | 'processing' | 'ready' | 'failed';
export type ExperienceStatus = 'draft' | 'published';

export interface ExperienceFeatureFlags {
  '3d': boolean;
  ar: boolean;
  vr: boolean;
  [key: string]: boolean;
}

export interface ExperienceAssetRecord {
  assetId: string;
  userId: string;
  experienceId: string;
  fileName: string;
  s3Key: string;
  s3Url: string;
  cdnUrl?: string;
  contentType: string;
  fileSizeBytes: number;
  status: AssetStatus;
  createdAt: string;
  updatedAt: string;
  metadata?: {
    tris?: number;
    dimensions?: { x: number; y: number; z: number };
    variantsCount?: number;
    originalName?: string;
    [key: string]: any;
  };
}

export interface ExperienceRecord {
  experienceId: string;
  userId: string;
  name: string;
  status: ExperienceStatus;
  featureFlags: ExperienceFeatureFlags;
  thumbnailUrl?: string;
  modelAssetId?: string;
  settings: SceneConfig | Record<string, any>;
  s3Folder?: string;
  s3ConfigKey?: string;
  s3ConfigUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AwsConfig {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  s3Bucket: string;
  dynamoExperiencesTable: string;
  dynamoAssetsTable: string;
  cloudFrontDomain: string;
  maxUploadSizeMb: number;
}

export interface AwsTestResult {
  s3Success: boolean;
  s3LatencyMs?: number;
  s3Message?: string;
  dynamoSuccess: boolean;
  dynamoLatencyMs?: number;
  dynamoMessage?: string;
}

export interface S3PublishResult {
  success: boolean;
  bucket: string;
  key: string;
  folderName: string;
  configUrl: string;
  modelUrl: string;
  cdnUrl?: string;
  assetId: string;
  experienceId: string;
  publishedAt: string;
  error?: string;
}

export interface WorkspaceSettingsRecord {
  workspaceId: string;
  workspaceName: string;
  /** The studio name admins set for every account (kept with the 3D Spec Rules). */
  studioName?: string;
  workspaceSlug: string;
  watermark: boolean;
  publicShare: boolean;
  embedDomains: string[];
  budgets: Record<string, number>;
  maxFileSize: number;
  brandTheme?: string;
  apiKeys: Array<{ id: string; name: string; key: string; created: string }>;
  updatedAt: string;
  persistedInDynamo?: boolean;
}
