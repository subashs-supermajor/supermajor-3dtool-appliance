/**
 * The last few 3D files a user imported, kept in this browser so the empty
 * import screen can offer them again. It has its own copy of each file, so a
 * recent entry still opens after the model or project it went into is deleted.
 */
export const MAX_RECENT_MODELS = 4;

export interface RecentModel {
  /** Who imported it, plus the file name: importing a file again replaces its entry. */
  key: string;
  userId: string;
  fileName: string;
  file: Blob;
  addedAt: number;
  /** Preview picture, made the first time the entry is shown. */
  thumbnail?: string;
}

/** Newest first; whatever falls past the limit is to be removed. */
export function splitRecent<T extends { addedAt: number }>(entries: T[], max = MAX_RECENT_MODELS) {
  const sorted = [...entries].sort((a, b) => b.addedAt - a.addedAt);
  return { keep: sorted.slice(0, max), drop: sorted.slice(max) };
}

const DB_NAME = 'supermajor_recent_models';
const STORE = 'files';

const openDB = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const entriesOf = async (userId: string) =>
  ((await run('readonly', (s) => s.getAll())) as RecentModel[]).filter((e) => e.userId === userId);

export async function listRecentModels(userId: string): Promise<RecentModel[]> {
  try {
    return splitRecent(await entriesOf(userId)).keep;
  } catch (err) {
    console.warn('Recent models could not be read:', err);
    return [];
  }
}

/** Never throws: a full or blocked storage must not get in the way of an import. */
export async function addRecentModel(userId: string, file: Blob, fileName: string): Promise<void> {
  try {
    const entry: RecentModel = { key: `${userId}::${fileName}`, userId, fileName, file, addedAt: Date.now() };
    await run('readwrite', (s) => s.put(entry));
    for (const old of splitRecent(await entriesOf(userId)).drop) {
      await run('readwrite', (s) => s.delete(old.key));
    }
  } catch (err) {
    console.warn('Recent model could not be saved:', err);
  }
}

export async function saveRecentThumbnail(key: string, thumbnail: string): Promise<void> {
  try {
    const entry = (await run('readonly', (s) => s.get(key))) as RecentModel | undefined;
    if (entry) await run('readwrite', (s) => s.put({ ...entry, thumbnail }));
  } catch { /* drawn again next time */ }
}
