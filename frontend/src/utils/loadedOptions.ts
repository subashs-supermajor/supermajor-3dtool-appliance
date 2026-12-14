/**
 * Remembers, per signed-in user, which library options (textures, colours,
 * environments, backgrounds) that user has already applied to a model.
 *
 * The first time a user picks an option, the pickers show a loading ring and
 * apply it when that finishes; once it has been applied, picking it again
 * applies it at once. Kept in localStorage, so it lasts across reloads and
 * sign-ins, and is separate for each user on the same browser.
 */

export type LoadedOptionKind = 'texture' | 'color' | 'env' | 'bg';

const STORAGE_PREFIX = 'sm_loaded_options:';
const MAX_ENTRIES = 500;

const currentUserKey = (): string => {
  try {
    const raw = localStorage.getItem('super_major_auth_user');
    if (raw) {
      const user = JSON.parse(raw);
      const key = user?.id || user?.email || user?.username;
      if (key) return String(key);
    }
  } catch {
    // Unreadable session: fall through to the guest key.
  }
  return 'guest_user';
};

let cacheUser: string | null = null;
let cache: Set<string> | null = null;

const loadSet = (): Set<string> => {
  const user = currentUserKey();
  if (cache && cacheUser === user) return cache;
  let entries: string[] = [];
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + user);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) entries = parsed.filter((e) => typeof e === 'string');
  } catch {
    entries = [];
  }
  cacheUser = user;
  cache = new Set(entries);
  return cache;
};

const entryKey = (kind: LoadedOptionKind, id: string) => `${kind}:${id}`;

export const isOptionLoaded = (kind: LoadedOptionKind, id: string): boolean =>
  !!id && loadSet().has(entryKey(kind, id));

export const markOptionLoaded = (kind: LoadedOptionKind, id: string): void => {
  if (!id) return;
  const set = loadSet();
  const key = entryKey(kind, id);
  if (set.has(key)) return;
  set.add(key);
  try {
    const list = Array.from(set).slice(-MAX_ENTRIES);
    localStorage.setItem(STORAGE_PREFIX + (cacheUser || currentUserKey()), JSON.stringify(list));
  } catch {
    // Storage full or blocked: the option still counts as loaded this session.
  }
};
