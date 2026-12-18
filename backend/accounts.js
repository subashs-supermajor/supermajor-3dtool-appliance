// Who may sign in. People create their own regular account on the sign-up page
// (see /api/auth/signup); administrators add the rest (npm run account, or the
// Users page).
//
// Stored in DATA_DIR/accounts.json. On hosts without a permanent disk (Vercel),
// set AUTH_ACCOUNTS to the output of `npm run account -- export`; accounts are
// then read-only at run time.
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from './env.js';
import { sanitizeUsername } from './slug.js';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

export const ROLES = ['SUPER_ADMIN', 'ADMIN', 'USER'];
export const MIN_PASSWORD_LENGTH = 8;

// Top-level bucket folders the app uses itself.
const RESERVED_FOLDERS = new Set(['projects', 'drafts', 'models', 'assets', 'users']);

const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || join(DATA_DIR, 'accounts.json');

/** An error whose message is safe to show to the person making the request. */
export class AccountError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

export const accountsAreReadOnly = () => Boolean(process.env.AUTH_ACCOUNTS);

export function listAccounts() {
  const raw = process.env.AUTH_ACCOUNTS || (existsSync(ACCOUNTS_FILE) ? readFileSync(ACCOUNTS_FILE, 'utf-8') : '[]');
  const accounts = JSON.parse(raw);
  if (!Array.isArray(accounts)) throw new Error('The accounts list is not a JSON array.');
  return accounts;
}

function saveAccounts(accounts) {
  if (accountsAreReadOnly()) {
    throw new AccountError(409, 'Accounts on this server come from the AUTH_ACCOUNTS setting. Change them with "npm run account", then update that setting.');
  }
  mkdirSync(dirname(ACCOUNTS_FILE), { recursive: true });
  // Written to the side and renamed, so a crash never leaves half a file.
  const temp = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(accounts, null, 2), { encoding: 'utf-8', mode: 0o600 });
  renameSync(temp, ACCOUNTS_FILE);
}

export const findAccountByEmail = (email) => listAccounts().find((a) => a.email === normalizeEmail(email));
export const findAccountById = (id) => listAccounts().find((a) => a.id === id);

/** What the browser may know about an account. */
export const publicAccount = ({ id, email, username, role, firstName, lastName, disabled, passwordHash, createdAt }) => ({
  id,
  email,
  username,
  role,
  firstName,
  lastName,
  disabled: Boolean(disabled),
  hasPassword: Boolean(passwordHash),
  createdAt,
});

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

// Checked when the account doesn't exist, so a wrong email takes as long as a
// wrong password and doesn't reveal who has an account.
const NO_ACCOUNT_HASH = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(KEY_LENGTH).toString('base64')}`;

export async function verifyPassword(password, storedHash) {
  const [scheme, salt, expected] = String(storedHash || NO_ACCOUNT_HASH).split('$');
  if (scheme !== 'scrypt' || !salt || !expected) return false;
  const expectedKey = Buffer.from(expected, 'base64');
  const key = await scryptAsync(String(password), Buffer.from(salt, 'base64'), KEY_LENGTH, SCRYPT);
  return Boolean(storedHash) && expectedKey.length === key.length && timingSafeEqual(expectedKey, key);
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AccountError(400, `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password.length > 200) throw new AccountError(400, 'The password is too long.');
}

function checkRole(role) {
  if (!ROLES.includes(role)) throw new AccountError(400, `The role must be one of ${ROLES.join(', ')}.`);
}

/**
 * The bucket folder a new account publishes into: the one its email already
 * owns, else one named after the email that nobody else uses.
 */
function pickUsername(email, requested, accounts, index) {
  const owners = index?.__owners__ || {};
  const usedInBucket = new Set(
    Object.values(index || {})
      .map((entry) => (typeof entry === 'string' ? entry : entry?.pubKey))
      .filter((key) => typeof key === 'string' && key.includes('/'))
      .map((key) => key.split('/')[0])
  );
  const isFree = (name) =>
    !RESERVED_FOLDERS.has(name) &&
    !accounts.some((a) => a.username === name) &&
    (owners[email] === name || (!Object.values(owners).includes(name) && !usedInBucket.has(name)));

  if (requested) {
    // Chosen on purpose by an administrator: an existing bucket folder is allowed.
    const name = sanitizeUsername(requested);
    if (RESERVED_FOLDERS.has(name)) throw new AccountError(400, `"${name}" can't be used as a username.`);
    if (accounts.some((a) => a.username === name)) throw new AccountError(409, `The username "${name}" is already used.`);
    return name;
  }
  if (owners[email] && isFree(owners[email])) return owners[email];
  const base = sanitizeUsername(email.split('@')[0]);
  let name = base;
  for (let n = 2; !isFree(name); n++) name = `${base}-${n}`;
  return name;
}

export async function createAccount(data, { index, createdBy } = {}) {
  const email = normalizeEmail(data.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AccountError(400, 'Enter a valid email address.');
  const role = data.role || 'USER';
  checkRole(role);
  // Without a password the account can only be used through Google sign-in.
  if (data.password) checkPassword(data.password);
  const passwordHash = data.password ? await hashPassword(data.password) : undefined;

  const accounts = listAccounts();
  if (accounts.some((a) => a.email === email)) throw new AccountError(409, 'An account with this email already exists.');
  const account = {
    id: `acc_${randomUUID()}`,
    email,
    username: pickUsername(email, data.username, accounts, index),
    role,
    firstName: String(data.firstName || '').trim().slice(0, 80),
    lastName: String(data.lastName || '').trim().slice(0, 80),
    passwordHash,
    disabled: false,
    createdBy,
    createdAt: new Date().toISOString(),
  };
  saveAccounts([...accounts, account]);
  return account;
}

const isActiveSuperAdmin = (a) => a.role === 'SUPER_ADMIN' && !a.disabled;

export async function updateAccount(id, changes) {
  if (changes.role !== undefined) checkRole(changes.role);
  if (changes.password !== undefined) checkPassword(changes.password);
  const passwordHash = changes.password !== undefined ? await hashPassword(changes.password) : undefined;

  const accounts = listAccounts();
  const index = accounts.findIndex((a) => a.id === id);
  if (index < 0) throw new AccountError(404, 'That account does not exist on the server.');
  const next = { ...accounts[index] };
  if (changes.role !== undefined) next.role = changes.role;
  if (changes.disabled !== undefined) next.disabled = Boolean(changes.disabled);
  if (changes.firstName !== undefined) next.firstName = String(changes.firstName).trim().slice(0, 80);
  if (changes.lastName !== undefined) next.lastName = String(changes.lastName).trim().slice(0, 80);
  if (passwordHash) next.passwordHash = passwordHash;

  const updated = accounts.with ? accounts.with(index, next) : accounts.map((a, i) => (i === index ? next : a));
  if (accounts.some(isActiveSuperAdmin) && !updated.some(isActiveSuperAdmin)) {
    throw new AccountError(409, 'This is the last active Super Admin, so it has to stay one.');
  }
  saveAccounts(updated);
  return next;
}

export function deleteAccount(id) {
  const accounts = listAccounts();
  const target = accounts.find((a) => a.id === id);
  if (!target) throw new AccountError(404, 'That account does not exist on the server.');
  const remaining = accounts.filter((a) => a.id !== id);
  if (isActiveSuperAdmin(target) && !remaining.some(isActiveSuperAdmin)) {
    throw new AccountError(409, 'The last active Super Admin cannot be deleted.');
  }
  saveAccounts(remaining);
}
