// The one interface the app talks to for saved data. Screens never know which adapter is behind it.

import { mergeWhy, type MergeWhy } from '../model/merge';
import type { Item, ItemPatch, LogEntry, NewItem, NewLogEntry, Settings, Sort } from '../model/types';
import type { WriteOp } from '../model/writes';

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

/** What a batch did. */
export interface BatchDone {
  /** One for each change, in order: the record as saved, or null after a delete. For a merge, the record that stays. */
  records: (Item | Sort | Settings | null)[];
  /** The history rows that are now in the log: the ones the changes call for, such as a merge's, then the caller's. */
  log: LogEntry[];
  /**
   * History rows that could not be written although the changes were saved. Give each to `appendLog` again later:
   * a row keeps its id, and a row whose id is already in the log is never written twice.
   */
  unlogged: LogEntry[];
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

  /**
   * Several changes and their history rows, all or nothing: if any change is refused, none is saved and no row is written.
   * A merge is one such change (`mergeItems`). The changes are in `model/writes.ts`.
   */
  batch(ops: WriteOp[], log?: NewLogEntry[]): Promise<BatchDone>;

  /** The log is append only. A row that brings an id already in the log is not written again. */
  appendLog(entry: NewLogEntry): Promise<LogEntry>;
  /** Newest first. For one item: its rows, and the rows of every record merged into it. */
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

/**
 * A merge that cannot go ahead as asked. `why` says which way (`MergeWhy` in `model/merge.ts`), and the message says it in words.
 * When there are too many photos to keep, `photos` is all of them in order and `over` the ones that would not fit.
 * `id` is the record that stays, or the record in the way.
 */
export class MergeError extends Error {
  readonly code = 'cannot_merge';
  constructor(
    readonly why: MergeWhy,
    readonly id: string,
    readonly photos: string[] = [],
    readonly over: string[] = [],
  ) {
    super(mergeWhy({ why, over }));
    this.name = 'MergeError';
  }
}

export const isConflict = (e: unknown): e is ConflictError => e instanceof ConflictError;
