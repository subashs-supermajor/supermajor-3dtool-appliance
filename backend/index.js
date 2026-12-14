import './env.js'; // loads backend/.env — keep first
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import {
  s3,
  s3Config,
  putObject,
  getObjectText,
  getObjectMetadata,
  publicUrlForKey,
} from './s3.js';
import { slugify, sanitizeUsername } from './slug.js';
import {
  getWorkspaceSettings,
  saveWorkspaceSettings,
  testDynamoDb,
  DYNAMO_TABLE,
} from './dynamo.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = join(__dirname, '..', 'frontend', 'dist');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
// project.json can be large — hotspot images / material textures are inline base64.
app.use(express.json({ limit: '100mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });

// Old key scheme (projectId-scoped) — kept only to read back projects published
// before the username/project folder layout, and to resolve legacy index entries.
const legacyPublishedPrefix = (projectId) => `projects/${projectId}/published`;
const INDEX_KEY = 'projects/index.json';

// Asset keys live in the project's stable folder:
//   {username}/{projectSlug}/models/{modelSlug}/default.glb
//   {username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb
//   {username}/{projectSlug}/images/{modelSlug}/{variants|materials|hotspots}/{name}.{ext}
//   {username}/{projectSlug}/images/{modelSlug}/thumbnail.{ext}
// The older {username}/pub_{...}/ folders are still accepted so queued retries finish.
const ASSET_KEY_RE =
  /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?\/(pub_[A-Za-z0-9_-]+|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/(models|images)\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(\/(default\.glb|(?:variants|materials|hotspots)\/[A-Za-z0-9_.-]+\.(?:glb|png|jpe?g|webp|gif|svg\+xml|svg)|[A-Za-z0-9_.-]+\.(?:glb|png|jpe?g|webp|gif)))$/;

const requireS3 = (res) => {
  if (!s3) {
    res.status(503).json({
      code: 'NOT_CONFIGURED',
      error:
        'Publish backend has no AWS credentials. Copy backend/.env.example to backend/.env and fill AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / S3_BUCKET.',
    });
    return true;
  }
  return false;
};

// --- Health --------------------------------------------------------------
app.get('/api/health', async (_req, res) => {
  const dynamoHealth = await testDynamoDb();
  res.json({ ok: true, ...s3Config, dynamoDb: { table: DYNAMO_TABLE, ...dynamoHealth } });
});

// --- Workspace Settings (DynamoDB backed) --------------------------------
// Workspace ids are account ids (or emails); anything else is refused.
const WORKSPACE_ID_RE = /^[A-Za-z0-9_.@+-]{1,128}$/;

app.get('/api/workspace-settings', async (req, res) => {
  try {
    const workspaceId = String(req.query.workspaceId || 'default');
    if (!WORKSPACE_ID_RE.test(workspaceId)) return res.status(400).json({ error: 'Invalid workspace id.' });
    const settings = await getWorkspaceSettings(workspaceId);
    res.json(settings);
  } catch (err) {
    console.error('[workspace-settings get]', err);
    res.status(500).json({ error: err?.message || 'Failed to get workspace settings.' });
  }
});

// The 3D Spec Rules (triangle budgets, max file size) every account uses. Kept in
// the files bucket so every account on every device reads the same copy.
const PLATFORM_SPEC_ID = 'platform';
const SPEC_RULES_KEY = 'projects/spec-rules.json';

async function saveSharedSpecRules(settings) {
  if (!s3) return false;
  try {
    let current = {};
    try {
      current = JSON.parse((await getObjectText(SPEC_RULES_KEY)) || '{}') || {};
    } catch {
      current = {};
    }
    // The time the admin pressed Save; a save older than the shared one is dropped.
    const savedAt = Number.isFinite(Date.parse(settings.updatedAt))
      ? new Date(settings.updatedAt).toISOString()
      : new Date().toISOString();
    if (current.updatedAt && current.updatedAt > savedAt) return true;
    const next = { ...current, updatedAt: savedAt };
    if (settings.budgets && typeof settings.budgets === 'object') next.budgets = { ...(current.budgets || {}), ...settings.budgets };
    if (Number(settings.maxFileSize) > 0) next.maxFileSize = Number(settings.maxFileSize);
    // The studio name admins set for everybody.
    if (typeof settings.studioName === 'string' && settings.studioName.trim()) next.studioName = settings.studioName.trim().slice(0, 60);
    await putObject(SPEC_RULES_KEY, JSON.stringify(next), 'application/json', 'no-cache');
    return true;
  } catch (err) {
    console.warn('[spec rules] S3 save failed:', err?.message || err);
    return false;
  }
}

app.post('/api/workspace-settings', async (req, res) => {
  try {
    const { workspaceId = 'default', ...settings } = req.body || {};
    if (!WORKSPACE_ID_RE.test(String(workspaceId))) return res.status(400).json({ error: 'Invalid workspace id.' });
    const result = await saveWorkspaceSettings(settings, workspaceId);
    if (workspaceId === PLATFORM_SPEC_ID) result.specRulesShared = await saveSharedSpecRules(settings);
    res.json(result);
  } catch (err) {
    console.error('[workspace-settings save]', err);
    res.status(500).json({ error: err?.message || 'Failed to save workspace settings.' });
  }
});

// --- Upload one model/image asset at its human-readable, per-model path ---
app.post('/api/publish/:projectId/asset', upload.single('file'), async (req, res) => {
  if (requireS3(res)) return;
  try {
    const hash = String(req.body.hash || '').toLowerCase();
    const key = String(req.body.key || '');
    const contentType = req.body.contentType || req.file?.mimetype || 'application/octet-stream';

    if (!req.file) return res.status(400).json({ error: 'Missing "file".' });
    if (!/^[a-f0-9]{64}$/.test(hash)) return res.status(400).json({ error: 'Missing or invalid "hash" (sha-256 hex).' });
    if (!key || !ASSET_KEY_RE.test(key)) return res.status(400).json({ error: 'Missing or invalid "key".' });

    // Defense in depth: key must live under the correct owner.
    // Accept both publishId-based (pub_*) and legacy projectSlug-based paths.
    const ownerSanitized = sanitizeUsername(req.body.ownerUsername);
    if (!key.startsWith(`${ownerSanitized}/`)) {
      return res.status(400).json({ error: 'Asset key does not match the declared owner.' });
    }

    const existingMeta = await getObjectMetadata(key);
    if (existingMeta && existingMeta.sha256 === hash) {
      return res.json({ key, url: publicUrlForKey(key), skipped: true });
    }

    await putObject(key, req.file.buffer, contentType, 'public, max-age=0, must-revalidate', { sha256: hash });
    res.json({ key, url: publicUrlForKey(key), skipped: false });
  } catch (err) {
    console.error('[asset upload]', err);
    res.status(500).json({ error: err?.message || 'Asset upload failed.' });
  }
});

// --- Publish the complete project.json -----------------------------------
app.post('/api/publish/:projectId', async (req, res) => {
  if (requireS3(res)) return;
  try {
    const { projectId } = req.params;
    const project = req.body;

    if (!project || project.schema !== 'supermajor.project.v1') {
      return res.status(400).json({ error: 'Body is not a supermajor.project.v1 payload.' });
    }
    if (!Array.isArray(project.models) || project.models.length === 0) {
      return res.status(400).json({ error: 'Project has no models.' });
    }
    const missing = project.models.filter((m) => !m?.assets?.base?.url);
    if (missing.length) {
      return res.status(400).json({
        error: `Model(s) missing a base asset URL: ${missing.map((m) => m.id).join(', ')}`,
      });
    }

    const ownerUsername = sanitizeUsername(project.ownerUsername);
    const projectSlug = slugify(project.projectSlug || project.name);

    // project.json sits in the project's stable folder, next to its images/ and
    // models/. publishId (when present) still identifies the current revision.
    const publishId = project.publishId || projectSlug;
    const pubKey = `${ownerUsername}/${project.projectSlug ? projectSlug : publishId}`;
    const configKey = `${pubKey}/project.json`;
    await putObject(configKey, JSON.stringify(project), 'application/json', 'no-cache');

    // Build a richer index entry so resolvers can find the publishId-based path.
    const slugKey = `${ownerUsername}/${projectSlug}`;
    const indexEntry = {
      pubKey,
      publishId,
      revision: project.revision || 1,
      slug: projectSlug,
      updatedAt: project.updatedAt || new Date().toISOString(),
    };

    // Maintain a flat modelId/projectId → publishId index so legacy and new links resolve.
    try {
      const raw = await getObjectText(INDEX_KEY);
      const index = raw ? JSON.parse(raw) : {};

      // Guard: only update the index if this revision is newer than the recorded one.
      const existing = index[projectId];
      const existingRev = typeof existing === 'object' ? (existing.revision || 0) : 0;
      if ((project.revision || 1) >= existingRev) {
        index[projectId] = indexEntry;
        for (const m of project.models) if (m.id) index[m.id] = indexEntry;
        index[slugKey] = indexEntry;         // canonical slug → publishId entry
        index[projectSlug] = indexEntry;     // bare slug for convenience
        index[pubKey] = indexEntry;          // direct pubKey lookup
      }

      // Remember which account owns this username folder, so the same person's
      // next project reuses it instead of creating another top-level folder.
      const email = String(project.publishedBy?.email || '').trim().toLowerCase();
      if (email) {
        index.__owners__ = index.__owners__ || {};
        if (!index.__owners__[email]) index.__owners__[email] = ownerUsername;
      }

      await putObject(INDEX_KEY, JSON.stringify(index), 'application/json', 'no-cache');
    } catch (idxErr) {
      console.warn('[publish] index.json update skipped:', idxErr?.message || idxErr);
    }

    res.json({
      success: true,
      publicUrl: `/${ownerUsername}/${projectSlug}`,
      configUrl: publicUrlForKey(configKey),
      version: project.version,
      publishedAt: project.publishedAt,
    });
  } catch (err) {
    console.error('[publish]', err);
    res.status(500).json({ error: err?.message || 'Publish failed.' });
  }
});

// --- Fetch a published project (source of truth for the public viewer) ---
app.get('/api/published/:id', async (req, res) => {
  if (requireS3(res)) return;
  try {
    const { id } = req.params;

    let text = null;

    // Helper: resolve a pubKey from a richer index entry or a legacy plain-string entry.
    const resolvePubKey = (entry) => {
      if (!entry) return null;
      if (typeof entry === 'object' && entry.pubKey) return String(entry.pubKey);
      if (typeof entry === 'string' && entry.includes('/')) return entry;
      return null;
    };

    // Always resolve via index.json so slug → publishId → project.json chain is respected.
    // The id may be "username/projectSlug" (slug), a bare projectId, or a legacy modelId.
    const raw = await getObjectText(INDEX_KEY);
    const index = raw ? JSON.parse(raw) : {};
    const pubKey = resolvePubKey(index[id]);
    if (pubKey) {
      text = await getObjectText(`${pubKey}/project.json`);
    }

    // If id is "username/slug", also try looking up just the slug part
    if (!text && id.includes('/')) {
      const slug = id.split('/').pop();
      const slugPubKey = slug ? resolvePubKey(index[slug]) : null;
      if (slugPubKey) text = await getObjectText(`${slugPubKey}/project.json`);
    }

    // Legacy fallback: old plain-string pubKey "username/projectSlug" stored directly
    if (!text && pubKey && !pubKey.includes('pub_')) {
      text = await getObjectText(`${pubKey}/project.json`);
    }

    if (!text && !id.includes('/')) {
      // Last resort: id might itself be an old, pre-migration projectId.
      text = await getObjectText(`${legacyPublishedPrefix(id)}/project.json`);
    }

    if (!text) {
      return res.status(404).json({ code: 'NOT_FOUND', error: `No published project for "${id}".` });
    }

    res.set('Cache-Control', 'no-cache');
    res.type('application/json').send(text);
  } catch (err) {
    console.error('[published fetch]', err);
    res.status(500).json({ code: 'ERROR', error: err?.message || 'Failed to load published project.' });
  }
});

// --- Serve the built frontend (single-deployment mode) ------------------
// When `frontend/dist/` exists (i.e. `npm run build` was run), this one service hosts
// both the app and /api — no separate frontend host, no CORS, and
// VITE_PUBLISH_API_URL can stay "/api" (same origin). In `npm run dev:all`
// there is no dist/ and Vite serves the app instead.
if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(join(DIST_DIR, 'index.html'));
  });
}

if (!process.env.VERCEL) {
  const server = app.listen(PORT, () => {
    console.log(`[publish-api] listening on http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[publish-api] Port ${PORT} is already in use. Stop the existing process on port ${PORT} or set a different PORT in backend/.env.`);
      process.exit(1);
    }
    throw err;
  });
}

export default app;
