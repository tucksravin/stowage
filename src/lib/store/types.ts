// The one interface the app talks to for saved data. Screens never know which adapter is behind it.

import type { Item, ItemPatch, LogEntry, NewItem, NewLogEntry, Settings, Sort } from '../model/types';

/** Everything the screens draw from. Replaced, never changed in place. */
export interface Snapshot {
  items: Item[];
  sorts: Sort[];
  settings: Settings;
}

/** Pin a write to the version last read. Left out, the write goes through whatever the record now holds. */
export interface WriteOpts {
  rev?: number;
}

export interface Store {
  /** Where the data lives, for telling the user. */
  readonly kind: 'device' | 'memory' | 'site';

  /** Load what is saved. Resolves once the first snapshot is in. */
  open(): Promise<void>;
  /** The latest known state. Empty before `open` resolves. */
  snapshot(): Snapshot;
  /** Called with a new snapshot after every change, from here or from elsewhere. Returns how to stop. */
  subscribe(fn: (s: Snapshot) => void): () => void;

  addItem(body: NewItem, id?: string): Promise<Item>;
  /** Merge changed fields into a record. Fields not named are left as they are. */
  patchItem(id: string, patch: ItemPatch, opts?: WriteOpts): Promise<Item>;
  deleteItem(id: string, opts?: WriteOpts): Promise<void>;

  addSort(sort: Omit<Sort, 'rev'>): Promise<Sort>;
  patchSort(id: string, patch: Partial<Omit<Sort, 'id' | 'rev'>>, opts?: WriteOpts): Promise<Sort>;

  patchSettings(patch: Partial<Omit<Settings, 'rev'>>, opts?: WriteOpts): Promise<Settings>;

  /** The log is append only. */
  appendLog(entry: NewLogEntry): Promise<LogEntry>;
  /** Newest first. */
  readLog(opts?: { itemId?: string; limit?: number }): Promise<LogEntry[]>;

  /** Save a photo and get its id, to put in an item's `photos`. */
  putPhoto(blob: Blob): Promise<string>;
  getPhoto(id: string): Promise<Blob | null>;
  deletePhoto(id: string): Promise<void>;
}

/** The record changed since it was read. `current` is what it holds now; null means it was deleted. */
export class ConflictError extends Error {
  readonly code = 'conflict';
  constructor(
    readonly collection: 'items' | 'sorts' | 'settings',
    readonly id: string,
    readonly current: Item | Sort | Settings | null,
  ) {
    super(`${collection}/${id} changed since it was read`);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  readonly code = 'not_found';
  constructor(readonly collection: string, readonly id: string) {
    super(`${collection}/${id} is not there`);
    this.name = 'NotFoundError';
  }
}

export const isConflict = (e: unknown): e is ConflictError => e instanceof ConflictError;
