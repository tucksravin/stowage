// A store that keeps everything in one place it can reach directly: memory, or this device.
// The rules for versions and merging are the model's (`writes.ts`); a backing only loads and saves.

import { newId } from '../model/format';
import { historyOf } from '../model/history';
import { applyWrite, applyWrites, type Doc, type Rec, type Refusal, type WriteOp } from '../model/writes';
import type { Item, ItemPatch, LogEntry, NewItem, NewLogEntry, Settings, Sort } from '../model/types';
import { ConflictError, MergeError, NotFoundError, type BatchDone, type Snapshot, type Store, type WriteOpts } from './types';

export interface Saved {
  items: Item[];
  sorts: Sort[];
  settings: Settings;
}

/** What a batch changes, for a backing to save as one write. */
export interface Commit {
  /** Records added or changed. */
  items: Item[];
  /** Ids of records that go. */
  deletedItems: string[];
  sorts: Sort[];
  /** Null: the settings are not changed. */
  settings: Settings | null;
  /** History rows to add. */
  log: LogEntry[];
}

/** Where a LocalStore puts things. Every call is one whole write; a failed one must change nothing. */
export interface Backing {
  load(): Promise<Saved>;
  putItem(item: Item): Promise<void>;
  deleteItem(id: string): Promise<void>;
  putSort(sort: Sort): Promise<void>;
  putSettings(settings: Settings): Promise<void>;
  /** Everything in a batch, history rows included, as one write: all of it is saved or none of it is. */
  commit(c: Commit): Promise<void>;
  /** A row whose id is already in the log is left as it is. */
  addLog(entry: LogEntry): Promise<void>;
  readLog(): Promise<LogEntry[]>;
  putPhoto(id: string, blob: Blob): Promise<void>;
  getPhoto(id: string): Promise<Blob | null>;
  deletePhoto(id: string): Promise<void>;
  /** Tell other open copies that something changed, and hear when they say so. */
  announce?(): void;
  onAnnounce?(fn: () => void): void;
}

export class LocalStore implements Store {
  private items = new Map<string, Item>();
  private sorts = new Map<string, Sort>();
  private settings: Settings = {};
  private snap: Snapshot = { items: [], sorts: [], settings: {} };
  private subs = new Set<(s: Snapshot) => void>();
  private opened = false;
  /** Writes run one after another, so a version check and its write cannot be split by another write. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private backing: Backing,
    readonly kind: 'device' | 'memory' = 'memory',
    private clock: () => Date = () => new Date(),
  ) {}

  async open(): Promise<void> {
    if (this.opened) return;
    await this.reload();
    this.opened = true;
    this.backing.onAnnounce?.(() => void this.serial(() => this.reload()));
  }

  private async reload(): Promise<void> {
    const saved = await this.backing.load();
    this.items = new Map(saved.items.map((i) => [i.id, i]));
    this.sorts = new Map(saved.sorts.map((s) => [s.id, s]));
    this.settings = saved.settings ?? {};
    this.publish(false);
  }

  snapshot(): Snapshot {
    return this.snap;
  }

  subscribe(fn: (s: Snapshot) => void): () => void {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }

  private publish(announce = true): void {
    this.snap = { items: [...this.items.values()], sorts: [...this.sorts.values()], settings: this.settings };
    for (const fn of this.subs) fn(this.snap);
    if (announce) this.backing.announce?.();
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private now(): string {
    return this.clock().toISOString();
  }

  /** The records as the rules see them. */
  private doc(): Doc {
    return { items: [...this.items.values()], sorts: [...this.sorts.values()], settings: this.settings };
  }

  /** Run one change through the shared rules; a refusal becomes the error the screens know. */
  private rule(w: WriteOp): Rec | null {
    const r = applyWrite(this.doc(), w, this.now());
    if (r.ok) return r.record;
    throw refused(r);
  }

  batch(ops: WriteOp[], log: NewLogEntry[] = []): Promise<BatchDone> {
    return this.serial(async () => {
      const now = this.now();
      const r = applyWrites(this.doc(), ops, now);
      if (!r.ok) throw refused(r);
      // The rules hand back untouched records as they were, so what changed is what is not the same object.
      const next = new Map(r.doc.items.map((i) => [i.id, i]));
      const rows: LogEntry[] = [...r.log, ...log].map((e) => ({ ...e, id: e.id || newId('l'), at: e.at ?? now }));
      const c: Commit = {
        items: r.doc.items.filter((i) => this.items.get(i.id) !== i),
        deletedItems: [...this.items.keys()].filter((id) => !next.has(id)),
        sorts: r.doc.sorts.filter((x) => this.sorts.get(x.id) !== x),
        settings: r.doc.settings !== this.settings ? r.doc.settings : null,
        log: rows,
      };
      await this.backing.commit(c);
      this.items = next;
      this.sorts = new Map(r.doc.sorts.map((x) => [x.id, x]));
      this.settings = r.doc.settings;
      if (c.items.length || c.deletedItems.length || c.sorts.length || c.settings) this.publish();
      return { records: r.records, log: rows, unlogged: [] };
    });
  }

  addItem(body: NewItem, id: string = newId('i')): Promise<Item> {
    return this.serial(async () => {
      const item = this.rule({ op: 'addItem', id, body }) as Item;
      await this.backing.putItem(item);
      this.items.set(id, item);
      this.publish();
      return item;
    });
  }

  patchItem(id: string, patch: ItemPatch, opts: WriteOpts = {}): Promise<Item> {
    return this.serial(async () => {
      const next = this.rule({ op: 'patchItem', id, patch, rev: opts.rev }) as Item;
      await this.backing.putItem(next);
      this.items.set(id, next);
      this.publish();
      return next;
    });
  }

  deleteItem(id: string, opts: WriteOpts = {}): Promise<void> {
    return this.serial(async () => {
      if (!this.items.has(id)) return;
      this.rule({ op: 'deleteItem', id, rev: opts.rev });
      await this.backing.deleteItem(id);
      this.items.delete(id);
      this.publish();
    });
  }

  addSort(sort: Omit<Sort, 'rev'>): Promise<Sort> {
    return this.serial(async () => {
      const next = this.rule({ op: 'addSort', sort }) as Sort;
      await this.backing.putSort(next);
      this.sorts.set(next.id, next);
      this.publish();
      return next;
    });
  }

  patchSort(id: string, patch: Partial<Omit<Sort, 'id' | 'rev'>>, opts: WriteOpts = {}): Promise<Sort> {
    return this.serial(async () => {
      const next = this.rule({ op: 'patchSort', id, patch, rev: opts.rev }) as Sort;
      await this.backing.putSort(next);
      this.sorts.set(id, next);
      this.publish();
      return next;
    });
  }

  patchSettings(patch: Partial<Omit<Settings, 'rev'>>, opts: WriteOpts = {}): Promise<Settings> {
    return this.serial(async () => {
      const next = this.rule({ op: 'patchSettings', patch, rev: opts.rev }) as Settings;
      await this.backing.putSettings(next);
      this.settings = next;
      this.publish();
      return next;
    });
  }

  async appendLog(entry: NewLogEntry): Promise<LogEntry> {
    const full: LogEntry = { ...entry, id: entry.id || newId('l'), at: entry.at ?? this.now() };
    await this.backing.addLog(full);
    return full;
  }

  async readLog(opts: { itemId?: string; limit?: number } = {}): Promise<LogEntry[]> {
    let rows = await this.backing.readLog();
    if (opts.itemId) rows = historyOf(rows, opts.itemId);
    rows = rows.slice().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return opts.limit != null ? rows.slice(0, opts.limit) : rows;
  }

  async putPhoto(blob: Blob): Promise<string> {
    const id = newId('p');
    await this.backing.putPhoto(id, blob);
    return id;
  }

  getPhoto(id: string): Promise<Blob | null> {
    return this.backing.getPhoto(id);
  }

  deletePhoto(id: string): Promise<void> {
    return this.backing.deletePhoto(id);
  }
}

/** A refusal from the rules, as the error the screens know. */
function refused(r: Refusal): Error {
  if (r.code === 'conflict') return new ConflictError(r.collection, r.id, r.current);
  if (r.code === 'cannot_merge') return new MergeError(r.why, r.id, r.photos, r.over);
  return new NotFoundError(r.collection, r.id);
}

/** Nothing is kept past the page. For tests and for looking around. */
export function memoryBacking(seed: Partial<Saved> = {}): Backing {
  const items = new Map((seed.items ?? []).map((i) => [i.id, i]));
  const sorts = new Map((seed.sorts ?? []).map((s) => [s.id, s]));
  let settings: Settings = seed.settings ?? {};
  const log: LogEntry[] = [];
  const photos = new Map<string, Blob>();
  const addLog = (e: LogEntry): void => void (log.some((x) => x.id === e.id) || log.push(e));
  return {
    load: async () => ({ items: [...items.values()], sorts: [...sorts.values()], settings }),
    putItem: async (i) => void items.set(i.id, i),
    deleteItem: async (id) => void items.delete(id),
    putSort: async (s) => void sorts.set(s.id, s),
    putSettings: async (s) => void (settings = s),
    commit: async (c) => {
      for (const i of c.items) items.set(i.id, i);
      for (const id of c.deletedItems) items.delete(id);
      for (const s of c.sorts) sorts.set(s.id, s);
      if (c.settings) settings = c.settings;
      c.log.forEach(addLog);
    },
    addLog: async (e) => addLog(e),
    readLog: async () => [...log],
    putPhoto: async (id, blob) => void photos.set(id, blob),
    getPhoto: async (id) => photos.get(id) ?? null,
    deletePhoto: async (id) => void photos.delete(id),
  };
}

export const memoryStore = (seed: Partial<Saved> = {}, clock?: () => Date): LocalStore =>
  new LocalStore(memoryBacking(seed), 'memory', clock);
