// What may be written to the published-files bucket, and where.
import { createHash } from 'node:crypto';

// Asset keys live in the project's stable folder:
//   {username}/{projectSlug}/models/{modelSlug}/default.glb
//   {username}/{projectSlug}/models/{modelSlug}/variants/{variantId}.glb
//   {username}/{projectSlug}/images/{modelSlug}/{variants|materials|hotspots}/{name}.{ext}
//   {username}/{projectSlug}/images/{modelSlug}/thumbnail.{ext}
// The older {username}/pub_{...}/ folders are still accepted so queued retries finish.
const ASSET_KEY_RE =
  /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?\/(pub_[A-Za-z0-9_-]+|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/(models|images)\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(\/(default\.glb|(?:variants|materials|hotspots)\/[A-Za-z0-9_.-]+\.(?:glb|png|jpe?g|webp|gif|svg\+xml|svg)|[A-Za-z0-9_.-]+\.(?:glb|png|jpe?g|webp|gif)))$/;

const TYPE_BY_EXTENSION = {
  glb: 'model/gltf-binary',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  'svg+xml': 'image/svg+xml',
};

/** Whether `account` may publish into the bucket folder `username`. */
export const mayPublishTo = (account, username) => account.role === 'SUPER_ADMIN' || account.username === username;

/** Why this account can't write `key`, or null when it can. */
export function assetKeyProblem(account, key) {
  if (!ASSET_KEY_RE.test(key) || key.startsWith('projects/')) return { status: 400, error: 'Missing or invalid "key".' };
  if (!mayPublishTo(account, key.split('/')[0])) {
    return { status: 403, error: `Your account publishes to "${account.username}/", not "${key.split('/')[0]}/".` };
  }
  return null;
}

/** The type a file is served as: decided by its name, never by the sender. */
export const contentTypeForKey = (key) => TYPE_BY_EXTENSION[key.split('.').pop().toLowerCase()];

/** Reads what a file really is from its first bytes; null when it isn't one we publish. */
export function detectContentType(buffer) {
  const ascii = (from, to) => buffer.subarray(from, to).toString('latin1');
  if (ascii(0, 4) === 'glTF') return 'model/gltf-binary';
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  const start = buffer.subarray(0, 4096).toString('utf-8').replace(/^\uFEFF/, '').trimStart();
  if (/^(<\?xml|<!--|<!doctype svg|<svg)/i.test(start) && /<svg[\s>]/i.test(start)) return 'image/svg+xml';
  // A .gltf (JSON) model stored under a .glb name; 3D viewers read both.
  if (start.startsWith('{') && start.includes('"')) return 'model/gltf-binary';
  return null;
}

/** The type to store an uploaded file with, or null when the content doesn't fit its name. */
export function contentTypeForUpload(key, buffer) {
  const named = contentTypeForKey(key);
  const actual = detectContentType(buffer);
  if (!named || !actual) return null;
  if (named === actual) return actual;
  // Pictures saved under another picture's extension are fine; SVG can hold scripts, so it isn't.
  const isPhoto = (type) => type.startsWith('image/') && type !== 'image/svg+xml';
  return isPhoto(named) && isPhoto(actual) ? actual : null;
}

/** SVGs still show in <img>, but opening one directly downloads it instead of running it. */
export const dispositionFor = (contentType) => (contentType === 'image/svg+xml' ? 'attachment' : undefined);

export const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** Mirror of frontend/src/utils/safeLink.ts: true when a link can't run code. */
export function isSafeLink(link) {
  try {
    return LINK_PROTOCOLS.has(new URL(String(link).trim(), 'https://relative.invalid').protocol);
  } catch {
    return false;
  }
}

/** Empties every hotspot button link that could run code (changes `value` in place). */
export function removeUnsafeLinks(value) {
  if (!value || typeof value !== 'object') return value;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'buttonUrl') {
      if (child && !isSafeLink(child)) value[key] = '';
    } else {
      removeUnsafeLinks(child);
    }
  }
  return value;
}

const entryFolder = (entry) => {
  const pubKey = typeof entry === 'string' ? entry : entry?.pubKey;
  return typeof pubKey === 'string' && pubKey.includes('/') ? pubKey.split('/')[0] : null;
};

/**
 * Adds a published project to the index. Ids and short names another user's
 * project already holds are left alone, so nobody can take over a live link.
 */
export function addToIndex(index, { project, projectId, ownerUsername, projectSlug, pubKey, entry, email }) {
  const isOurs = (key) => !Object.hasOwn(index, key) || entryFolder(index[key]) === ownerUsername;
  const claim = (key) => {
    if (/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(key) && isOurs(key)) index[key] = entry;
  };
  const recorded = Object.hasOwn(index, projectId) && isOurs(projectId) ? index[projectId] : null;
  if ((project.revision || 1) >= (recorded?.revision || 0)) {
    claim(projectId);
    for (const m of project.models) if (m.id) claim(String(m.id));
    claim(projectSlug);
    // Both start with the owner's own folder.
    index[`${ownerUsername}/${projectSlug}`] = entry;
    index[pubKey] = entry;
  }
  if (email) {
    index.__owners__ = index.__owners__ || {};
    if (!Object.hasOwn(index.__owners__, email)) index.__owners__[email] = ownerUsername;
  }
  return index;
}
