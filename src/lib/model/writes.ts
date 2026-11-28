// What a write does to the saved records: versions, merging, and when a write is refused.
// Pure: the same rules run wherever the records are kept, in the browser or on the site.

import type { Item, ItemPatch, NewItem, Settings, Sort } from './types';

/** The saved records, apart from the log and the photos. */
export interface Doc {
  items: Item[];
  sorts: Sort[];
  settings: Settings;
}

export const emptyDoc = (): Doc => ({ items: [], sorts: [], settings: {} });

/** One change. `rev` pins it to the version that was read; left out, it goes through whatever is there. */
export type WriteOp =
  | { op: 'addItem'; id: string; body: NewItem }
  | { op: 'patchItem'; id: string; patch: ItemPatch; rev?: number }
  | { op: 'deleteItem'; id: string; rev?: number }
  | { op: 'addSort'; sort: Omit<Sort, 'rev'> }
  | { op: 'patchSort'; id: string; patch: Partial<Omit<Sort, 'id' | 'rev'>>; rev?: number }
  | { op: 'patchSettings'; patch: Partial<Omit<Settings, 'rev'>>; rev?: number };

export type Collection = 'items' | 'sorts' | 'settings';
export type Rec = Item | Sort | Settings;

export type Refusal =
  /** The record moved on since it was read, or is already there. `current` is what it holds now; null means deleted. */
  | { ok: false; code: 'conflict'; collection: Collection; id: string; current: Rec | null }
  | { ok: false; code: 'not_found'; collection: Collection; id: string };

/** `record` is what was written; null after a delete. */
export type WriteResult = { ok: true; doc: Doc; record: Rec | null } | Refusal;

/** Merge a patch: named fields replace, null included; `undefined` is skipped. */
export function merge<T extends object>(rec: T, patch: Partial<T>): T {
  const out = { ...rec };
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

const behind = (rev: number | undefined, cur: { rev?: number }): boolean => rev != null && rev !== (cur.rev ?? 0);
const swap = <T extends { id: string }>(list: T[], next: T): T[] => list.map((x) => (x.id === next.id ? next : x));

/** Apply one change. The doc passed in is never altered. `now` is an ISO timestamp. */
export function applyWrite(doc: Doc, w: WriteOp, now: string): WriteResult {
  switch (w.op) {
    case 'addItem': {
      const cur = doc.items.find((i) => i.id === w.id);
      if (cur) return { ok: false, code: 'conflict', collection: 'items', id: w.id, current: cur };
      const item: Item = { ...w.body, id: w.id, rev: 1, createdAt: w.body.createdAt ?? now, updatedAt: w.body.updatedAt ?? now };
      return { ok: true, doc: { ...doc, items: [...doc.items, item] }, record: item };
    }
    case 'patchItem': {
      const cur = doc.items.find((i) => i.id === w.id);
      if (!cur) {
        return w.rev != null
          ? { ok: false, code: 'conflict', collection: 'items', id: w.id, current: null }
          : { ok: false, code: 'not_found', collection: 'items', id: w.id };
      }
      if (behind(w.rev, cur)) return { ok: false, code: 'conflict', collection: 'items', id: w.id, current: cur };
      const { id: _id, rev: _rev, v: _v, ...fields } = w.patch as Partial<Item>;
      const next: Item = { ...merge(cur, fields), id: cur.id, rev: (cur.rev ?? 0) + 1, updatedAt: fields.updatedAt ?? now };
      return { ok: true, doc: { ...doc, items: swap(doc.items, next) }, record: next };
    }
    case 'deleteItem': {
      const cur = doc.items.find((i) => i.id === w.id);
      if (!cur) return { ok: true, doc, record: null };
      if (behind(w.rev, cur)) return { ok: false, code: 'conflict', collection: 'items', id: w.id, current: cur };
      return { ok: true, doc: { ...doc, items: doc.items.filter((i) => i.id !== w.id) }, record: null };
    }
    case 'addSort': {
      const cur = doc.sorts.find((s) => s.id === w.sort.id);
      if (cur) return { ok: false, code: 'conflict', collection: 'sorts', id: w.sort.id, current: cur };
      const next: Sort = { ...w.sort, rev: 1 };
      return { ok: true, doc: { ...doc, sorts: [...doc.sorts, next] }, record: next };
    }
    case 'patchSort': {
      const cur = doc.sorts.find((s) => s.id === w.id);
      if (!cur) return { ok: false, code: 'not_found', collection: 'sorts', id: w.id };
      if (behind(w.rev, cur)) return { ok: false, code: 'conflict', collection: 'sorts', id: w.id, current: cur };
      const { id: _id, rev: _rev, ...fields } = w.patch as Partial<Sort>;
      const next: Sort = { ...merge(cur, fields), id: cur.id, rev: (cur.rev ?? 0) + 1 };
      return { ok: true, doc: { ...doc, sorts: swap(doc.sorts, next) }, record: next };
    }
    case 'patchSettings': {
      const cur = doc.settings;
      if (behind(w.rev, cur)) return { ok: false, code: 'conflict', collection: 'settings', id: 'app', current: cur };
      const { rev: _rev, ...fields } = w.patch as Settings;
      const next: Settings = { ...merge(cur, fields), rev: (cur.rev ?? 0) + 1 };
      return { ok: true, doc: { ...doc, settings: next }, record: next };
    }
  }
}

export type BatchResult = { ok: true; doc: Doc; records: (Rec | null)[] } | (Refusal & { at: number });

/** Apply several changes in order. All or nothing: the first refusal refuses the lot, and `at` says which it was. */
export function applyWrites(doc: Doc, ops: WriteOp[], now: string): BatchResult {
  const records: (Rec | null)[] = [];
  let cur = doc;
  for (const [at, w] of ops.entries()) {
    const r = applyWrite(cur, w, now);
    if (!r.ok) return { ...r, at };
    cur = r.doc;
    records.push(r.record);
  }
  return { ok: true, doc: cur, records };
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const TYPES = ['thing', 'part', 'box', 'place'];
const STATUSES = ['have', 'lent', 'gone'];
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Is this a change the records can take? Null when it is; otherwise why not, in words.
 * For changes that arrive from outside, where the types have not been checked.
 */
export function checkOp(w: unknown): string | null {
  if (!obj(w)) return 'A change must be an object.';
  const idOk = (v: unknown): boolean => typeof v === 'string' && ID.test(v);
  if ('rev' in w && w.rev != null && !(Number.isInteger(w.rev) && (w.rev as number) >= 0)) return 'rev must be a whole number.';
  switch (w.op) {
    case 'addItem': {
      if (!idOk(w.id)) return 'An id is 1 to 64 letters, digits, - or _.';
      const b = w.body;
      if (!obj(b)) return 'An item needs a body.';
      if (!text(b.name)) return 'An item needs a name.';
      if (!TYPES.includes(b.type as string)) return 'An item is a thing, part, box or place.';
      if (!STATUSES.includes(b.status as string)) return 'An item is had, lent or gone.';
      if (b.in != null && !idOk(b.in)) return '"in" is an item id or null.';
      return null;
    }
    case 'patchItem': {
      if (!idOk(w.id)) return 'An id is 1 to 64 letters, digits, - or _.';
      const p = w.patch;
      if (!obj(p)) return 'A patch must be an object.';
      if ('name' in p && p.name !== undefined && !text(p.name)) return 'An item needs a name.';
      if ('type' in p && p.type !== undefined && !TYPES.includes(p.type as string)) return 'An item is a thing, part, box or place.';
      if ('status' in p && p.status !== undefined && !STATUSES.includes(p.status as string)) return 'An item is had, lent or gone.';
      if ('in' in p && p.in != null && !idOk(p.in)) return '"in" is an item id or null.';
      return null;
    }
    case 'deleteItem':
      return idOk(w.id) ? null : 'An id is 1 to 64 letters, digits, - or _.';
    case 'addSort': {
      const s = w.sort;
      if (!obj(s) || !idOk(s.id)) return 'A sort needs an id.';
      if (!text(s.name) || !text(s.startedAt)) return 'A sort needs a name and a start.';
      return null;
    }
    case 'patchSort':
      if (!idOk(w.id)) return 'An id is 1 to 64 letters, digits, - or _.';
      return obj(w.patch) ? null : 'A patch must be an object.';
    case 'patchSettings':
      return obj(w.patch) ? null : 'A patch must be an object.';
    default:
      return 'Unknown change.';
  }
}
