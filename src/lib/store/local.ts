// A store that keeps everything in one place it can reach directly: memory, or this device.
// The rules (versions, merging, the log) live here; a backing only loads and saves.

import { newId } from '../model/format';
import type { Item, ItemPatch, LogEntry, NewItem, NewLogEntry, Settings, Sort } from '../model/types';
import { ConflictError, NotFoundError, type Snapshot, type Store, type WriteOpts } from './types';

export interface Saved {
  items: Item[];
  sorts: Sort[];
  settings: Settings;
}

/** Where a LocalStore puts things. Every call is one whole write; a failed one must change nothing. */
export interface Backing {
  load(): Promise<Saved>;
  putItem(item: Item): Promise<void>;
  deleteItem(id: string): Promise<void>;
  putSort(sort: Sort): Promise<void>;
  putSettings(settings: Settings): Promise<void>;
  addLog(entry: LogEntry): Promise<void>;
  readLog(): Promise<LogEntry[]>;
  putPhoto(id: string, blob: Blob): Promise<void>;
  getPhoto(id: string): Promise<Blob | null>;
  deletePhoto(id: string): Promise<void>;
  /** Tell other open copies that something changed, and hear when they say so. */
  announce?(): void;
  onAnnounce?(fn: () => void): void;
}

/** Merge a patch: named fields replace, null included; `undefined` is skipped. */
function merge<T extends object>(rec: T, patch: Partial<T>): T {
  const out = { ...rec };
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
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

  addItem(body: NewItem, id: string = newId('i')): Promise<Item> {
    return this.serial(async () => {
      if (this.items.has(id)) throw new ConflictError('items', id, this.items.get(id)!);
      const now = this.now();
      const item: Item = { ...body, id, rev: 1, createdAt: body.createdAt ?? now, updatedAt: body.updatedAt ?? now };
      await this.backing.putItem(item);
      this.items.set(id, item);
      this.publish();
      return item;
    });
  }

  patchItem(id: string, patch: ItemPatch, opts: WriteOpts = {}): Promise<Item> {
    return this.serial(async () => {
      const cur = this.items.get(id);
      if (!cur) {
        if (opts.rev != null) throw new ConflictError('items', id, null);
        throw new NotFoundError('items', id);
      }
      if (opts.rev != null && opts.rev !== (cur.rev ?? 0)) throw new ConflictError('items', id, cur);
      const { id: _id, rev: _rev, v: _v, ...fields } = patch as Partial<Item>;
      const next: Item = { ...merge(cur, fields), id, rev: (cur.rev ?? 0) + 1, updatedAt: fields.updatedAt ?? this.now() };
      await this.backing.putItem(next);
      this.items.set(id, next);
      this.publish();
      return next;
    });
  }

  deleteItem(id: string, opts: WriteOpts = {}): Promise<void> {
    return this.serial(async () => {
      const cur = this.items.get(id);
      if (!cur) return;
      if (opts.rev != null && opts.rev !== (cur.rev ?? 0)) throw new ConflictError('items', id, cur);
      await this.backing.deleteItem(id);
      this.items.delete(id);
      this.publish();
    });
  }

  addSort(sort: Omit<Sort, 'rev'>): Promise<Sort> {
    return this.serial(async () => {
      if (this.sorts.has(sort.id)) throw new ConflictError('sorts', sort.id, this.sorts.get(sort.id)!);
      const next: Sort = { ...sort, rev: 1 };
      await this.backing.putSort(next);
      this.sorts.set(next.id, next);
      this.publish();
      return next;
    });
  }

  patchSort(id: string, patch: Partial<Omit<Sort, 'id' | 'rev'>>, opts: WriteOpts = {}): Promise<Sort> {
    return this.serial(async () => {
      const cur = this.sorts.get(id);
      if (!cur) throw new NotFoundError('sorts', id);
      if (opts.rev != null && opts.rev !== (cur.rev ?? 0)) throw new ConflictError('sorts', id, cur);
      const next: Sort = { ...merge(cur, patch), id, rev: (cur.rev ?? 0) + 1 };
      await this.backing.putSort(next);
      this.sorts.set(id, next);
      this.publish();
      return next;
    });
  }

  patchSettings(patch: Partial<Omit<Settings, 'rev'>>, opts: WriteOpts = {}): Promise<Settings> {
    return this.serial(async () => {
      const cur = this.settings;
      if (opts.rev != null && opts.rev !== (cur.rev ?? 0)) throw new ConflictError('settings', 'app', cur);
      const { rev: _rev, ...fields } = patch as Settings;
      const next: Settings = { ...merge(cur, fields), rev: (cur.rev ?? 0) + 1 };
      await this.backing.putSettings(next);
      this.settings = next;
      this.publish();
      return next;
    });
  }

  async appendLog(entry: NewLogEntry): Promise<LogEntry> {
    const full: LogEntry = { ...entry, id: newId('l'), at: entry.at ?? this.now() };
    await this.backing.addLog(full);
    return full;
  }

  async readLog(opts: { itemId?: string; limit?: number } = {}): Promise<LogEntry[]> {
    let rows = await this.backing.readLog();
    if (opts.itemId) rows = rows.filter((r) => r.itemId === opts.itemId);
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

/** Nothing is kept past the page. For tests and for looking around. */
export function memoryBacking(seed: Partial<Saved> = {}): Backing {
  const items = new Map((seed.items ?? []).map((i) => [i.id, i]));
  const sorts = new Map((seed.sorts ?? []).map((s) => [s.id, s]));
  let settings: Settings = seed.settings ?? {};
  const log: LogEntry[] = [];
  const photos = new Map<string, Blob>();
  return {
    load: async () => ({ items: [...items.values()], sorts: [...sorts.values()], settings }),
    putItem: async (i) => void items.set(i.id, i),
    deleteItem: async (id) => void items.delete(id),
    putSort: async (s) => void sorts.set(s.id, s),
    putSettings: async (s) => void (settings = s),
    addLog: async (e) => void log.push(e),
    readLog: async () => [...log],
    putPhoto: async (id, blob) => void photos.set(id, blob),
    getPhoto: async (id) => photos.get(id) ?? null,
    deletePhoto: async (id) => void photos.delete(id),
  };
}

export const memoryStore = (seed: Partial<Saved> = {}, clock?: () => Date): LocalStore =>
  new LocalStore(memoryBacking(seed), 'memory', clock);
