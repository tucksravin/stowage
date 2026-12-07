// Everything kept on the site this page came from, behind its passphrase, so a phone and a laptop share one list.
// The site checks versions where the records live; this adapter only asks, and keeps a copy to draw from.

import { newId } from '../model/format';
import type { MergeWhy } from '../model/merge';
import type { Item, ItemPatch, LogEntry, NewItem, NewLogEntry, Settings, Sort } from '../model/types';
import type { Doc, Rec, WriteOp } from '../model/writes';
import { ConflictError, MergeError, NotFoundError, type BatchDone, type Snapshot, type Store, type WriteOpts } from './types';

export class SignedOutError extends Error {
  readonly code = 'signed_out';
  constructor() {
    super('Sign in again to carry on.');
    this.name = 'SignedOutError';
  }
}

export interface SiteOpts {
  /** How to reach the site. Defaults to the page's own `fetch`. */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  /** How often to ask the site whether another device changed something, in milliseconds. 0: never. */
  pollMs?: number;
  /** Called when the site says the session is over. */
  onSignedOut?: () => void;
}

export class SiteStore implements Store {
  readonly kind = 'site' as const;
  private items = new Map<string, Item>();
  private sorts = new Map<string, Sort>();
  private settings: Settings = {};
  private snap: Snapshot = { items: [], sorts: [], settings: {} };
  private subs = new Set<(s: Snapshot) => void>();
  /** The site's tag for the copy held here. */
  private etag: string | null = null;
  private opened = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Writes and reloads run one after another, so the copy here never gets ahead of itself. */
  private queue: Promise<unknown> = Promise.resolve();
  private http: (input: string, init?: RequestInit) => Promise<Response>;
  private pollMs: number;

  constructor(private opts: SiteOpts = {}) {
    this.http = opts.fetch ?? ((input, init) => fetch(input, init));
    this.pollMs = opts.pollMs ?? 20_000;
  }

  async open(): Promise<void> {
    if (this.opened) return;
    await this.refresh();
    this.opened = true;
    if (this.pollMs > 0) {
      const visible = (): boolean => typeof document === 'undefined' || document.visibilityState === 'visible';
      // Asking is cheap when nothing changed: the site answers "same as you have" with no body.
      this.timer = setInterval(() => visible() && void this.refresh().catch(() => {}), this.pollMs);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => visible() && void this.refresh().catch(() => {}));
      }
    }
  }

  /** Stop asking the site for changes. */
  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Ask the site for the list as it is now. Does nothing more when it has not changed. */
  refresh(): Promise<void> {
    return this.serial(() => this.load());
  }

  private async load(): Promise<void> {
    const res = await this.call('/api/data', { headers: this.etag ? { 'if-none-match': this.etag } : {} });
    if (res.status === 304) return;
    if (!res.ok) throw new Error('The list could not be read from the site.');
    const doc = (await res.json()) as Doc;
    this.items = new Map(doc.items.map((i) => [i.id, i]));
    this.sorts = new Map(doc.sorts.map((s) => [s.id, s]));
    this.settings = doc.settings ?? {};
    this.etag = res.headers.get('etag');
    this.publish();
  }

  snapshot(): Snapshot {
    return this.snap;
  }

  subscribe(fn: (s: Snapshot) => void): () => void {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  }

  private publish(): void {
    this.snap = { items: [...this.items.values()], sorts: [...this.sorts.values()], settings: this.settings };
    for (const fn of this.subs) fn(this.snap);
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.http(path, { credentials: 'same-origin', ...init, headers: { 'x-stowage': '1', ...(init.headers as Record<string, string>) } });
    if (res.status === 401) {
      this.opts.onSignedOut?.();
      throw new SignedOutError();
    }
    return res;
  }

  /** Put one saved change into the copy held here. False when it changed nothing. */
  private take(w: WriteOp, rec: Rec | null): boolean {
    switch (w.op) {
      case 'addItem':
      case 'patchItem':
        return !!this.items.set(w.id, rec as Item);
      case 'deleteItem':
        return this.items.delete(w.id);
      case 'mergeItems':
        for (const f of w.from) this.items.delete(f.id);
        return !!this.items.set(w.id, rec as Item);
      case 'addSort':
        return !!this.sorts.set(w.sort.id, rec as Sort);
      case 'patchSort':
        return !!this.sorts.set(w.id, rec as Sort);
      case 'patchSettings':
        this.settings = rec as Settings;
        return true;
    }
  }

  /**
   * Send changes and their history rows in one request. The site applies the rules and answers with each record
   * as saved, or says why not; refused, nothing is saved and no row is written.
   */
  batch(ops: WriteOp[], log: NewLogEntry[] = []): Promise<BatchDone> {
    return this.serial(async () => {
      const res = await this.call('/api/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(log.length ? { ops, log } : { ops }) });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 409) throw new ConflictError(body.collection as 'items', String(body.id), (body.current as Item | null) ?? null);
      if (res.status === 404) throw new NotFoundError(String(body.collection), String(body.id));
      if (res.status === 422 && body.code === 'cannot_merge') throw new MergeError(body.why as MergeWhy, String(body.id), (body.photos as string[]) ?? [], (body.over as string[]) ?? []);
      if (!res.ok) throw new Error(typeof body.message === 'string' ? body.message : 'The site did not save that.');
      const records = body.records as (Rec | null)[];
      const upToDate = body.was === this.etag;
      if (ops.map((w, n) => this.take(w, records[n] ?? null)).some(Boolean)) this.publish();
      // If someone else saved between our last read and this write, the copy here is missing their change: fetch it.
      if (upToDate) this.etag = String(body.etag);
      else await this.load().catch(() => {});
      const done: BatchDone = { records, log: (body.log as LogEntry[]) ?? [], unlogged: (body.unlogged as LogEntry[]) ?? [] };
      // The list is saved but some history is not: send those rows once more. Their ids keep any row from going in twice.
      if (done.unlogged.length) {
        const again = await this.call('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows: done.unlogged }) })
          .then(async (r) => (r.ok ? ((await r.json()) as Pick<BatchDone, 'log' | 'unlogged'>) : null))
          .catch(() => null);
        if (again) {
          done.log = [...done.log, ...again.log];
          done.unlogged = again.unlogged;
        }
      }
      return done;
    });
  }

  private async write(w: WriteOp): Promise<Rec | null> {
    return (await this.batch([w])).records[0] ?? null;
  }

  async addItem(body: NewItem, id: string = newId('i')): Promise<Item> {
    return (await this.write({ op: 'addItem', id, body })) as Item;
  }

  async patchItem(id: string, patch: ItemPatch, opts: WriteOpts = {}): Promise<Item> {
    return (await this.write({ op: 'patchItem', id, patch, rev: opts.rev })) as Item;
  }

  async deleteItem(id: string, opts: WriteOpts = {}): Promise<void> {
    await this.write({ op: 'deleteItem', id, rev: opts.rev });
  }

  async addSort(sort: Omit<Sort, 'rev'>): Promise<Sort> {
    return (await this.write({ op: 'addSort', sort })) as Sort;
  }

  async patchSort(id: string, patch: Partial<Omit<Sort, 'id' | 'rev'>>, opts: WriteOpts = {}): Promise<Sort> {
    return (await this.write({ op: 'patchSort', id, patch, rev: opts.rev })) as Sort;
  }

  async patchSettings(patch: Partial<Omit<Settings, 'rev'>>, opts: WriteOpts = {}): Promise<Settings> {
    return (await this.write({ op: 'patchSettings', patch, rev: opts.rev })) as Settings;
  }

  async appendLog(entry: NewLogEntry): Promise<LogEntry> {
    const res = await this.call('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry) });
    if (!res.ok) throw new Error('The site did not save that.');
    return (await res.json()) as LogEntry;
  }

  async readLog(opts: { itemId?: string; limit?: number } = {}): Promise<LogEntry[]> {
    const q = new URLSearchParams();
    if (opts.itemId) q.set('itemId', opts.itemId);
    if (opts.limit != null) q.set('limit', String(opts.limit));
    const res = await this.call('/api/log' + (q.size ? '?' + q.toString() : ''));
    if (!res.ok) throw new Error('The history could not be read from the site.');
    return (await res.json()) as LogEntry[];
  }

  async putPhoto(blob: Blob): Promise<string> {
    const res = await this.call('/api/photos', { method: 'POST', headers: { 'content-type': blob.type || 'application/octet-stream' }, body: blob });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !body.id) throw new Error(body.message ?? 'The site did not save that picture.');
    return body.id;
  }

  async getPhoto(id: string): Promise<Blob | null> {
    const res = await this.call('/api/photos/' + encodeURIComponent(id));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('The picture could not be read from the site.');
    return res.blob();
  }

  async deletePhoto(id: string): Promise<void> {
    await this.call('/api/photos/' + encodeURIComponent(id), { method: 'DELETE' });
  }
}

export const siteStore = (opts?: SiteOpts): SiteStore => new SiteStore(opts);
