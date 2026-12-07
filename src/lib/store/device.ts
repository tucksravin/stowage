// Everything kept on this device, in the browser's IndexedDB. No account and no server.
// Other tabs of the same browser are told when something changes.

import type { Item, LogEntry, Settings, Sort } from '../model/types';
import { LocalStore, type Backing, type Saved } from './local';

const DB_VERSION = 1;
const STORES = ['items', 'sorts', 'settings', 'log', 'photos'] as const;
type StoreName = (typeof STORES)[number];

const done = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function openDb(name: string, idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idb.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The saved list is open in an older copy of this page. Close it and reload.'));
  });
}

export function deviceBacking(name = 'stowage', idb: IDBFactory = indexedDB): Backing {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> => (dbp ??= openDb(name, idb));
  const read = async <T>(store: StoreName, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    done(fn((await db()).transaction(store, 'readonly').objectStore(store)));
  /** One transaction over the named stores: everything `fn` asks for is saved, or none of it is. */
  const writeAll = async (stores: StoreName[], fn: (s: (name: StoreName) => IDBObjectStore) => void): Promise<void> => {
    const tx = (await db()).transaction(stores, 'readwrite');
    try {
      fn((name) => tx.objectStore(name));
    } catch (e) {
      // Something could not even be handed over. Whatever was handed over before it must not be saved without it.
      tx.abort();
      throw e;
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('The save was stopped.'));
    });
  };
  const write = (store: StoreName, fn: (s: IDBObjectStore) => void): Promise<void> => writeAll([store], (s) => fn(s(store)));
  /** Add a history row unless one with its id is there. The row already there is not an error, and does not stop the rest. */
  const addLog = (s: IDBObjectStore, e: LogEntry): void => {
    const req = s.add(e, e.id);
    req.onerror = (ev) => {
      if (req.error?.name !== 'ConstraintError') return;
      ev.preventDefault();
      ev.stopPropagation();
    };
  };
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`stowage:${name}`);

  return {
    async load(): Promise<Saved> {
      const [items, sorts, settings] = await Promise.all([
        read<Item[]>('items', (s) => s.getAll()),
        read<Sort[]>('sorts', (s) => s.getAll()),
        read<Settings | undefined>('settings', (s) => s.get('app')),
      ]);
      return { items, sorts, settings: settings ?? {} };
    },
    putItem: (i) => write('items', (s) => s.put(i, i.id)),
    deleteItem: (id) => write('items', (s) => s.delete(id)),
    putSort: (x) => write('sorts', (s) => s.put(x, x.id)),
    putSettings: (x) => write('settings', (s) => s.put(x, 'app')),
    commit: (c) =>
      writeAll(['items', 'sorts', 'settings', 'log'], (s) => {
        for (const i of c.items) s('items').put(i, i.id);
        for (const id of c.deletedItems) s('items').delete(id);
        for (const x of c.sorts) s('sorts').put(x, x.id);
        if (c.settings) s('settings').put(c.settings, 'app');
        for (const e of c.log) addLog(s('log'), e);
      }),
    addLog: (e) => write('log', (s) => addLog(s, e)),
    readLog: () => read<LogEntry[]>('log', (s) => s.getAll()),
    putPhoto: (id, blob) => write('photos', (s) => s.put(blob, id)),
    getPhoto: async (id) => (await read<Blob | undefined>('photos', (s) => s.get(id))) ?? null,
    deletePhoto: (id) => write('photos', (s) => s.delete(id)),
    announce: () => channel?.postMessage('changed'),
    onAnnounce: (fn) => channel?.addEventListener('message', fn),
  };
}

export const deviceStore = (name?: string, idb?: IDBFactory): LocalStore =>
  new LocalStore(deviceBacking(name, idb), 'device');

/**
 * Ask the browser not to clear this site's storage on its own. Browsers may say no,
 * and some clear it anyway after weeks unused, so a saved copy is still worth keeping.
 */
export async function askToPersist(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
