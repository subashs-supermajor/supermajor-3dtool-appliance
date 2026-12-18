import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DynamoDBClient,
  PutItemCommand,
  GetItemCommand,
  DescribeTableCommand,
} from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { DATA_DIR } from './env.js';

const SETTINGS_FILE = join(DATA_DIR, 'workspace-settings.json');

const region = process.env.AWS_REGION || 'eu-north-1';
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
export const DYNAMO_TABLE =
  process.env.DYNAMODB_SETTINGS_TABLE ||
  'supermajor-ModelTracking';

const hasCreds = Boolean(accessKeyId && secretAccessKey);

export const dynamo = hasCreds
  ? new DynamoDBClient({
      region,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    })
  : null;

// A new workspace starts empty: no example name, domains or keys.
const defaultSettings = (workspaceId) => ({
  workspaceId,
  workspaceName: '',
  embedDomains: [],
  budgets: {},
  maxFileSize: 25,
  apiKeys: [],
  updatedAt: new Date().toISOString(),
  persistedInDynamo: false,
});

// Local file cache: { workspaces: { [workspaceId]: settings } }. A file from
// before per-workspace settings (one flat record) is read as workspace "default".
function readAllFromFile() {
  try {
    if (existsSync(SETTINGS_FILE)) {
      const raw = JSON.parse(readFileSync(SETTINGS_FILE, 'utf-8'));
      if (raw && raw.workspaces && typeof raw.workspaces === 'object') return raw.workspaces;
      if (raw && typeof raw === 'object') return { default: raw };
    }
  } catch (err) {
    console.warn('[dynamo local cache] read failed:', err?.message || err);
  }
  return {};
}

function readFromFile(workspaceId) {
  return { ...defaultSettings(workspaceId), ...(readAllFromFile()[workspaceId] || {}) };
}

function writeToFile(workspaceId, data) {
  try {
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    const all = readAllFromFile();
    all[workspaceId] = data;
    writeFileSync(SETTINGS_FILE, JSON.stringify({ workspaces: all }, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[dynamo local cache] write failed:', err?.message || err);
  }
}

/**
 * Fetch workspace settings: checks DynamoDB first, falls back to local cache.
 */
export async function getWorkspaceSettings(workspaceId = 'default') {
  const localData = readFromFile(workspaceId);

  if (!dynamo) {
    return { ...localData, persistedInDynamo: false, source: 'local_storage' };
  }

  // Try candidate partition keys in case of various schema definitions
  const candidateKeys = [
    { workspaceId },
    { id: `workspace_${workspaceId}` },
    { pk: `WORKSPACE#${workspaceId}` },
    { experienceId: `workspace_${workspaceId}` },
  ];

  for (const key of candidateKeys) {
    try {
      const res = await dynamo.send(
        new GetItemCommand({
          TableName: DYNAMO_TABLE,
          Key: marshall(key),
        })
      );

      if (res.Item) {
        const item = unmarshall(res.Item);
        const merged = { ...localData, ...item, persistedInDynamo: true, source: 'dynamodb' };
        writeToFile(workspaceId, merged);
        return merged;
      }
    } catch (err) {
      // IAM permission error or key mismatch — try next candidate or proceed to fallback
      if (err.name === 'ValidationException') continue;
      // Not authorized or networking issue
      break;
    }
  }

  return { ...localData, persistedInDynamo: false, source: 'local_fallback' };
}

/**
 * Save workspace settings to DynamoDB (and local backup cache).
 */
export async function saveWorkspaceSettings(settings, workspaceId = 'default') {
  const now = new Date().toISOString();
  const merged = {
    ...readFromFile(workspaceId),
    ...settings,
    workspaceId,
    // Universal keys for DynamoDB schema compatibility
    id: `workspace_${workspaceId}`,
    pk: `WORKSPACE#${workspaceId}`,
    sk: 'SETTINGS',
    experienceId: `workspace_${workspaceId}`,
    updatedAt: now,
  };

  // 1. Always save to local cache
  writeToFile(workspaceId, merged);

  // 2. Persist to DynamoDB if client is available
  if (dynamo) {
    try {
      const marshalled = marshall(merged, {
        removeUndefinedValues: true,
        convertClassInstanceToMap: true,
      });

      await dynamo.send(
        new PutItemCommand({
          TableName: DYNAMO_TABLE,
          Item: marshalled,
        })
      );

      // console.log(`[DynamoDB] Workspace settings saved successfully to '${DYNAMO_TABLE}'`);
      merged.persistedInDynamo = true;
      merged.source = 'dynamodb';
      writeToFile(workspaceId, merged);
      return { success: true, settings: merged, dynamoSuccess: true };
    } catch (err) {
      console.warn(`[DynamoDB] Save to '${DYNAMO_TABLE}' failed:`, err?.message || err);
      return {
        success: true,
        settings: { ...merged, persistedInDynamo: false },
        dynamoSuccess: false,
        warning: `Saved locally. DynamoDB sync notice: ${err?.message || 'Access Denied'}`,
      };
    }
  }

  return {
    success: true,
    settings: { ...merged, persistedInDynamo: false },
    dynamoSuccess: false,
    warning: 'Saved locally. DynamoDB client is not configured with AWS credentials.',
  };
}

/**
 * Test connection to DynamoDB
 */
export async function testDynamoDb() {
  if (!dynamo) {
    return { ok: false, error: 'No AWS credentials configured for DynamoDB' };
  }
  try {
    await dynamo.send(new DescribeTableCommand({ TableName: DYNAMO_TABLE }));
    return { ok: true, table: DYNAMO_TABLE, region };
  } catch (err) {
    return { ok: false, table: DYNAMO_TABLE, region, error: err?.message || String(err) };
  }
}
