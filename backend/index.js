import './env.js'; // loads backend/.env — keep first
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import {
  s3,
  BUCKET,
  putObject,
  createUploadLink,
  updateJson,
  testS3,
  getObjectText,
  getObjectMetadata,
  publicUrlForKey,
} from './s3.js';
import { slugify, sanitizeUsername } from './slug.js';
import { getWorkspaceSettings, saveWorkspaceSettings, testDynamoDb } from './dynamo.js';
import {
  AccountError,
  accountsAreReadOnly,
  createAccount,
  deleteAccount,
  findAccountByEmail,
  findAccountById,
  listAccounts,
  publicAccount,
  updateAccount,
  verifyPassword,
} from './accounts.js';
import {
  ALLOWED_ORIGINS,
  authConfigured,
  checkPasswordLogin,
  endSession,
  googleEmail,
  requireAccount,
  requireAppRequest,
  startSession,
} from './auth.js';
import {
  addToIndex,
  assetKeyProblem,
  contentTypeForKey,
  contentTypeForUpload,
  dispositionFor,
  mayPublishTo,
  removeUnsafeLinks,
  sha256Hex,
} from './publishRules.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = join(__dirname, '..', 'frontend', 'dist');

const app = express();
const PORT = process.env.PORT || 4000;
const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_MB) || 200) * 1024 * 1024;
const ASSET_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

app.disable('x-powered-by');
// How many proxies sit in front of this server; needed to tell visitors apart.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || (process.env.VERCEL ? 1 : false));

app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});

// Published products are public and may be read from any site. Everything else is
// limited to this site and ALLOWED_ORIGINS.
app.use('/api/published', cors());
if (ALLOWED_ORIGINS.length) app.use('/api', cors({ origin: ALLOWED_ORIGINS, credentials: true }));
app.use('/api', requireAppRequest);

const limit = (max, minutes, options = {}) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', error: 'Too many attempts. Please wait a few minutes and try again.' },
    ...options,
  });
const signInLimit = limit(10, 15, { skipSuccessfulRequests: true });
app.use('/api', limit(600, 1));

const smallJson = express.json({ limit: '1mb' });
// project.json can be large: hotspot images / material textures may be inline base64.
const projectJson = express.json({ limit: '100mb' });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

// Old key scheme (projectId-scoped) — kept only to read back projects published
// before the username/project folder layout, and to resolve legacy index entries.
const legacyPublishedPrefix = (projectId) => `projects/${projectId}/published`;
const INDEX_KEY = 'projects/index.json';

const requireS3 = (_req, res, next) => {
  if (!s3) {
    return res.status(503).json({
      code: 'NOT_CONFIGURED',
      error:
        'Publish backend has no AWS credentials. Copy backend/.env.example to backend/.env and fill AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / S3_BUCKET.',
    });
  }
  next();
};

// Runs a route and turns anything it throws into an answer. The details of
// unexpected errors go to the server log only.
const route = (name, message, handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (err) {
    if (err instanceof AccountError) return res.status(err.status).json({ error: err.message });
    console.error(`[${name}]`, err);
    res.status(500).json({ code: 'ERROR', error: message });
  }
};

// --- Health --------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, configured: Boolean(s3) });
});

app.get('/api/diagnostics', requireAccount('SUPER_ADMIN'), route('diagnostics', 'The check failed.', async (_req, res) => {
  const [storage, dynamoDb] = await Promise.all([testS3(), testDynamoDb()]);
  res.json({ s3: { ...storage, bucket: BUCKET }, dynamoDb });
}));

// --- Sign-in -------------------------------------------------------------
const requireAuthConfigured = (_req, res, next) =>
  authConfigured()
    ? next()
    : res.status(503).json({ code: 'NOT_CONFIGURED', error: 'Sign-in is not set up on the server: AUTH_SECRET is missing.' });

const noAccount = (email) => ({
  code: 'NO_ACCOUNT',
  error: `No account exists for ${String(email).trim().slice(0, 120)}. Create the account first, then sign in.`,
});

app.post('/api/auth/login', requireAuthConfigured, signInLimit, smallJson, route('login', 'Sign-in failed.', async (req, res) => {
  const { email, password, remember } = req.body || {};
  const account = await checkPasswordLogin(email, String(password || '').slice(0, 200));
  if (!account) {
    // Saying which addresses have no account is deliberate: the person is told
    // one has to be created. The sign-in limit slows anyone trying addresses.
    if (email && !findAccountByEmail(email)) return res.status(403).json(noAccount(email));
    return res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Email or password is incorrect.' });
  }
  startSession(req, res, account, Boolean(remember));
  res.json({ account: publicAccount(account) });
}));

// New people create their own account, always as a regular user. Set
// ALLOW_SIGNUP=false to leave that to administrators.
const signUpLimit = limit(5, 60, { skipFailedRequests: true });

app.post('/api/auth/signup', requireAuthConfigured, signUpLimit, smallJson, route('signup', 'The account was not created.', async (req, res) => {
  if (process.env.ALLOW_SIGNUP === 'false' || accountsAreReadOnly()) {
    return res.status(403).json({ code: 'SIGNUP_OFF', error: 'New accounts are created by your administrator. Ask them to add you.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!password) return res.status(400).json({ error: 'Enter a password.' });
  const index = s3 ? JSON.parse((await getObjectText(INDEX_KEY)) || '{}') : {};
  // The address isn't proven here, so it must not open files already published under it.
  if (index.__owners__?.[email]) {
    return res.status(403).json({ code: 'ADMIN_REQUIRED', error: 'This email already has published work. Ask your administrator to create the account.' });
  }
  await createAccount({ email, password, role: 'USER' }, { index, createdBy: 'signup' });
  res.status(201).json({ success: true });
}));

app.post('/api/auth/google', requireAuthConfigured, signInLimit, smallJson, route('google login', 'Google sign-in failed.', async (req, res) => {
  const { accessToken } = req.body || {};
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).json({ code: 'NOT_CONFIGURED', error: 'Google sign-in is not set up on the server: GOOGLE_CLIENT_ID is missing.' });
  }
  const email = accessToken ? await googleEmail(String(accessToken)) : null;
  if (!email) return res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Google could not confirm this account.' });
  const account = findAccountByEmail(email);
  if (!account) return res.status(403).json(noAccount(email));
  if (account.disabled) {
    return res.status(403).json({ code: 'ACCOUNT_DISABLED', error: 'This account is turned off. Ask your administrator to turn it on.' });
  }
  startSession(req, res, account, true);
  res.json({ account: publicAccount(account) });
}));

app.get('/api/auth/me', requireAccount(), (req, res) => {
  res.set('Cache-Control', 'no-store').json({ account: publicAccount(req.account) });
});

app.post('/api/auth/logout', (req, res) => {
  endSession(req, res);
  res.json({ success: true });
});

app.post('/api/auth/password', requireAccount(), signInLimit, smallJson, route('password', 'The password was not changed.', async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  // Google-only accounts have no password yet, so there is none to ask for.
  if (req.account.passwordHash && !(await verifyPassword(currentPassword, req.account.passwordHash))) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  const account = await updateAccount(req.account.id, { password: newPassword ?? '' });
  // Every older session ended with the old password; this one carries on.
  startSession(req, res, account, true);
  res.json({ account: publicAccount(account) });
}));

// --- Accounts --------------------------------------------------------------
// Super Admins manage everyone. Admins manage the regular users they created.
const manages = (caller, target) =>
  caller.role === 'SUPER_ADMIN' || (target.role === 'USER' && target.createdBy === caller.id);

const requireManaged = (req, res, next) => {
  const target = findAccountById(req.params.id);
  if (!target || !manages(req.account, target)) {
    return res.status(404).json({ error: 'That account does not exist on the server, or you do not manage it.' });
  }
  next();
};

app.get('/api/accounts', requireAccount('SUPER_ADMIN', 'ADMIN'), (req, res) => {
  const accounts = listAccounts().filter((a) => a.id === req.account.id || manages(req.account, a));
  res.json({ accounts: accounts.map(publicAccount) });
});

app.post('/api/accounts', requireAccount('SUPER_ADMIN', 'ADMIN'), smallJson, route('create account', 'The account was not created.', async (req, res) => {
  const data = req.body || {};
  if (req.account.role !== 'SUPER_ADMIN' && (data.role || 'USER') !== 'USER') {
    return res.status(403).json({ error: 'Admins can only add regular users.' });
  }
  const index = s3 ? JSON.parse((await getObjectText(INDEX_KEY)) || '{}') : {};
  const { email, password, role, firstName, lastName } = data;
  const account = await createAccount({ email, password, role, firstName, lastName }, { index, createdBy: req.account.id });
  res.status(201).json({ account: publicAccount(account) });
}));

app.patch('/api/accounts/:id', requireAccount('SUPER_ADMIN', 'ADMIN'), requireManaged, smallJson, route('update account', 'The account was not changed.', async (req, res) => {
  const { role, disabled, password, firstName, lastName } = req.body || {};
  if (role !== undefined && req.account.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ error: 'Only a Super Admin can change roles.' });
  }
  if (req.params.id === req.account.id && (disabled || (role !== undefined && role !== req.account.role))) {
    return res.status(409).json({ error: 'You cannot suspend yourself or change your own role.' });
  }
  const account = await updateAccount(req.params.id, { role, disabled, password, firstName, lastName });
  res.json({ account: publicAccount(account) });
}));

app.delete('/api/accounts/:id', requireAccount('SUPER_ADMIN', 'ADMIN'), requireManaged, route('delete account', 'The account was not deleted.', async (req, res) => {
  if (req.params.id === req.account.id) return res.status(409).json({ error: 'You cannot delete your own account.' });
  deleteAccount(req.params.id);
  res.json({ success: true });
}));

// --- Workspace Settings (DynamoDB backed) --------------------------------
// The 3D Spec Rules (triangle budgets, max file size) every account uses. Kept in
// the files bucket so every account on every device reads the same copy.
const PLATFORM_SPEC_ID = 'platform';
const SPEC_RULES_KEY = 'projects/spec-rules.json';

async function saveSharedSpecRules(settings) {
  if (!s3) return false;
  try {
    await updateJson(SPEC_RULES_KEY, (current) => {
      // The time the admin pressed Save; a save older than the shared one is dropped.
      const savedAt = Number.isFinite(Date.parse(settings.updatedAt))
        ? new Date(settings.updatedAt).toISOString()
        : new Date().toISOString();
      if (current.updatedAt && current.updatedAt > savedAt) return current;
      const next = { ...current, updatedAt: savedAt };
      if (settings.budgets && typeof settings.budgets === 'object') next.budgets = { ...(current.budgets || {}), ...settings.budgets };
      if (Number(settings.maxFileSize) > 0) next.maxFileSize = Number(settings.maxFileSize);
      // The studio name admins set for everybody.
      if (typeof settings.studioName === 'string' && settings.studioName.trim()) next.studioName = settings.studioName.trim().slice(0, 60);
      return next;
    });
    return true;
  } catch (err) {
    console.warn('[spec rules] S3 save failed:', err?.message || err);
    return false;
  }
}

// The shared rules are public (the published page reads them too) and only
// admins change them. Any other settings are always the signed-in account's own,
// whatever workspace id the browser sends.
const isPlatform = (id) => id === PLATFORM_SPEC_ID;

app.get(
  '/api/workspace-settings',
  (req, res, next) => (isPlatform(req.query.workspaceId) ? next() : requireAccount()(req, res, next)),
  route('workspace-settings get', 'Failed to get workspace settings.', async (req, res) => {
    if (!isPlatform(req.query.workspaceId)) return res.json(await getWorkspaceSettings(req.account.id));
    const { budgets, maxFileSize, studioName, updatedAt } = await getWorkspaceSettings(PLATFORM_SPEC_ID);
    res.json({ workspaceId: PLATFORM_SPEC_ID, budgets, maxFileSize, studioName, updatedAt });
  })
);

app.post('/api/workspace-settings', requireAccount(), smallJson, route('workspace-settings save', 'Failed to save workspace settings.', async (req, res) => {
  const { workspaceId, ...settings } = req.body || {};
  if (!isPlatform(workspaceId)) return res.json(await saveWorkspaceSettings(settings, req.account.id));
  if (req.account.role === 'USER') return res.status(403).json({ error: 'Only admins can change the 3D Spec Rules.' });
  const result = await saveWorkspaceSettings(settings, PLATFORM_SPEC_ID);
  result.specRulesShared = await saveSharedSpecRules(settings);
  res.json(result);
}));

// --- Upload one model/image asset at its human-readable, per-model path ---
app.post('/api/publish/:projectId/asset', requireAccount(), requireS3, upload.single('file'), route('asset upload', 'Asset upload failed.', async (req, res) => {
  const key = String(req.body.key || '');
  if (!req.file) return res.status(400).json({ error: 'Missing "file".' });
  const problem = assetKeyProblem(req.account, key);
  if (problem) return res.status(problem.status).json({ error: problem.error });

  const hash = sha256Hex(req.file.buffer);
  if (String(req.body.hash || '').toLowerCase() !== hash) {
    return res.status(400).json({ error: 'The file was damaged on the way ("hash" does not match). Try again.' });
  }
  const contentType = contentTypeForUpload(key, req.file.buffer);
  if (!contentType) return res.status(415).json({ error: `"${key.split('/').pop()}" is not a valid 3D model or image file.` });

  const existingMeta = await getObjectMetadata(key);
  if (existingMeta?.sha256 === hash) return res.json({ key, url: publicUrlForKey(key), skipped: true });

  const disposition = dispositionFor(contentType);
  await putObject(key, req.file.buffer, contentType, ASSET_CACHE_CONTROL, { sha256: hash }, disposition ? { ContentDisposition: disposition } : {});
  res.json({ key, url: publicUrlForKey(key), skipped: false });
}));

// --- Or: a link to upload one large file straight to the bucket ------------
// Hosts like Vercel refuse request bodies over ~4.5 MB, so big models skip this server.
app.post('/api/publish/:projectId/upload-link', requireAccount(), requireS3, smallJson, route('upload link', 'Asset upload failed.', async (req, res) => {
  const { key: rawKey, hash: rawHash, size } = req.body || {};
  const key = String(rawKey || '');
  const hash = String(rawHash || '').toLowerCase();
  const problem = assetKeyProblem(req.account, key);
  if (problem) return res.status(problem.status).json({ error: problem.error });
  if (!/^[a-f0-9]{64}$/.test(hash)) return res.status(400).json({ error: 'Missing or invalid "hash" (sha-256 hex).' });
  if (!Number.isInteger(size) || size <= 0) return res.status(400).json({ error: 'Missing or invalid "size".' });
  if (size > MAX_UPLOAD_BYTES) {
    return res.status(413).json({ error: `The file is larger than the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.` });
  }
  const contentType = contentTypeForKey(key);
  // The server never sees this file, so the one type that can hold scripts is refused.
  if (contentType === 'image/svg+xml') return res.status(415).json({ error: 'SVG images this large are not supported.' });

  const url = publicUrlForKey(key);
  const existingMeta = await getObjectMetadata(key);
  if (existingMeta?.sha256 === hash) return res.json({ key, url, skipped: true });
  res.json({ key, url, skipped: false, upload: await createUploadLink(key, { hash, size, contentType, cacheControl: ASSET_CACHE_CONTROL }) });
}));

// --- Publish the complete project.json -----------------------------------
app.post('/api/publish/:projectId', requireAccount(), requireS3, projectJson, route('publish', 'Publish failed.', async (req, res) => {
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
      error: `Model(s) missing a base asset URL: ${missing.map((m) => m?.id).join(', ')}`,
    });
  }

  const ownerUsername = sanitizeUsername(project.ownerUsername);
  if (!mayPublishTo(req.account, ownerUsername) || ownerUsername === 'projects') {
    return res.status(403).json({ error: `Your account publishes to "${req.account.username}/", not "${ownerUsername}/".` });
  }
  removeUnsafeLinks(project);
  const projectSlug = slugify(project.projectSlug || project.name);

  // project.json sits in the project's stable folder, next to its images/ and
  // models/. publishId (when present) still identifies the current revision.
  const publishId = /^pub_[A-Za-z0-9_-]{1,200}$/.test(project.publishId || '') ? project.publishId : projectSlug;
  const pubKey = `${ownerUsername}/${project.projectSlug ? projectSlug : publishId}`;
  const configKey = `${pubKey}/project.json`;
  await putObject(configKey, JSON.stringify(project), 'application/json', 'no-cache');

  const entry = {
    pubKey,
    publishId,
    revision: project.revision || 1,
    slug: projectSlug,
    updatedAt: project.updatedAt || new Date().toISOString(),
  };
  try {
    await updateJson(INDEX_KEY, (index) =>
      addToIndex(index, {
        project,
        projectId,
        ownerUsername,
        projectSlug,
        pubKey,
        entry,
        // Remembers which account owns this folder. A Super Admin helping out
        // in someone else's folder doesn't become its owner.
        email: req.account.username === ownerUsername ? req.account.email : null,
      })
    );
  } catch (err) {
    console.error('[publish] index.json update failed:', err);
    return res.status(502).json({ error: 'The files were uploaded, but the link could not be registered. Publish again to finish.' });
  }

  res.json({
    success: true,
    publicUrl: `/${ownerUsername}/${projectSlug}`,
    configUrl: publicUrlForKey(configKey),
    version: project.version,
    publishedAt: project.publishedAt,
  });
}));

// --- Fetch a published project (source of truth for the public viewer) ---
app.get('/api/published/:id', requireS3, async (req, res) => {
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
    res.status(500).json({ code: 'ERROR', error: 'Failed to load published project.' });
  }
});

// Unknown API paths, and bodies that are too large or can't be read.
app.use('/api', (_req, res) => res.status(404).json({ code: 'NOT_FOUND', error: 'Unknown API address.' }));
app.use('/api', (err, _req, res, _next) => {
  const tooLarge = err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE';
  const status = tooLarge ? 413 : err?.status >= 400 && err?.status < 500 ? err.status : err?.name === 'MulterError' ? 400 : 500;
  if (status === 500) console.error('[api]', err);
  res.status(status).json({ error: tooLarge ? 'The file is too large.' : status === 500 ? 'Something went wrong.' : 'The request could not be read.' });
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
