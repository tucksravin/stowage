// Merging: two or more records of one thing made into one. What the record that stays takes from the others,
// which photos it keeps, and what the history says. Pure: nothing is written here.

import { mayHold, MAX_PHOTOS } from './edit';
import { fullPath, NOT_PLACED, pathText, qtyOf, type Index } from './tree';
import type { Item, ItemPatch, LogNote } from './types';

export interface MergeChoices {
  /** Fields the caller sets on the record that stays, over what the merge would give it: the name, the count, the place. */
  patch?: ItemPatch;
  /** Which photos to keep, in order. Needed when the records have more between them than one record holds. */
  photos?: string[];
}

export interface MergePlan {
  ok: true;
  /** What changes on the record that stays. Changed fields only. */
  patch: ItemPatch;
  /** The records merged in, which go. Each is pinned to the version that was read. */
  deletes: { id: string; rev: number }[];
  /** What to write in the history of the record that stays. */
  notes: LogNote[];
  /** Photos that end up on none of these records. Empty unless the caller chose which to keep. */
  dropped: string[];
}

/**
 * Why a merge cannot go ahead. The first three come from `mergePlan`; the last two need the whole list, and come from the write.
 * `photos`: more photos than a record holds and no choice made; `photos` is all of them in order, `over` the ones that would not fit.
 * `pick`: the choice names a photo none of the records has, names one twice, or is too long; `over` says which.
 * `records`: no other record was named, one was named twice, or the record that stays is among them.
 * `holds`: a record that would go still has things in it.
 * `destination`: a record that would go is the place that stands for somewhere things are going.
 */
export type MergeWhy = 'photos' | 'pick' | 'records' | 'holds' | 'destination';

export type MergeRefusal = { ok: false; why: 'photos' | 'pick' | 'records'; photos?: string[]; over?: string[] };

const empty = (v: unknown): boolean => v == null || v === '';
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const list = (v: string[] | null | undefined): string[] => (Array.isArray(v) ? v : []);
const time = (iso: string): number => new Date(iso).getTime();
/** Trimmed text; nothing when a record holds something other than text there. */
const words = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Filled from the first merged record that has one, when the record that stays has none. */
const FILL = ['category', 'resaleUsd', 'replaceUsd', 'lastUsed', 'rebuy', 'untilMove'] as const;

/**
 * Plan a merge of `others` into `survivor`.
 *
 * The record that stays keeps its own fields. One it lacks is filled from the others in the order they are named;
 * a weight comes with how far to trust it, and a spot only from a record in the same place. Notes are joined.
 * The earliest created date is kept. Counts are not added up: the caller says the count in `choices.patch`.
 * Photos: the survivor's as they are, then each other record's in order, without repeats.
 *
 * `activeSort` is the sort that is running, or null for none. Given, a pile decided in that sort is the one kept,
 * over a mark left from an older sort. Left out, the survivor's own decision stays and any decided pile can fill a gap.
 */
export function mergePlan(ix: Index, survivor: Item, others: Item[], choices: MergeChoices = {}, activeSort?: string | null): MergePlan | MergeRefusal {
  const going = new Set(others.map((o) => o.id));
  if (!others.length || going.size !== others.length || going.has(survivor.id)) return { ok: false, why: 'records' };

  // Photos first: a merge that cannot keep them all plans nothing until it is told which to keep.
  const all = [...new Set([survivor, ...others].flatMap((r) => list(r.photos)))];
  let kept = all;
  if (choices.photos) {
    const pick = choices.photos;
    const bad = pick.filter((p, n) => !all.includes(p) || pick.indexOf(p) !== n);
    const over = bad.length ? [...new Set(bad)] : pick.slice(MAX_PHOTOS);
    if (over.length) return { ok: false, why: 'pick', photos: all, over };
    kept = pick;
  } else if (all.length > MAX_PHOTOS) {
    return { ok: false, why: 'photos', photos: all, over: all.slice(MAX_PHOTOS) };
  }

  const { id: _id, rev: _rev, v: _v, photos: _photos, stockPhotos: _stock, createdAt: _created, ...asked } = (choices.patch ?? {}) as Partial<Item>;
  const next: Item = { ...survivor };
  const set = (k: string, v: unknown): void => void ((next as unknown as Record<string, unknown>)[k] = v);

  for (const f of FILL) {
    if (!empty(next[f])) continue;
    const from = others.find((o) => !empty(o[f]));
    if (from) set(f, from[f]);
  }
  if (empty(next.unitWeightLb)) {
    const from = others.find((o) => !empty(o.unitWeightLb));
    if (from) {
      next.unitWeightLb = from.unitWeightLb;
      if (!empty(from.weightIs)) next.weightIs = from.weightIs;
    }
  }
  // A pile: only a decided one counts, and only in the running sort when the caller says which that is.
  const decided = (r: Item): boolean => !!r.sort?.pile && r.sort.pile !== 'undecided' && (activeSort === undefined || r.sort.id === activeSort);
  if (!decided(survivor)) {
    const from = others.find(decided);
    if (from) next.sort = from.sort;
  }

  // A place: the survivor's own, else the first the others have that will still be there and can hold it.
  if (asked.in === undefined && next.in == null) {
    const from = others.find((o) => {
      const dest = o.in != null && !going.has(o.in) ? ix.byId.get(o.in) : undefined;
      return !!dest && mayHold(ix, survivor, dest);
    });
    if (from) next.in = from.in;
  }
  const place = asked.in !== undefined ? asked.in : next.in;
  if (empty(next.spot)) {
    const from = others.find((o) => !empty(o.spot) && o.in === place);
    if (from) next.spot = from.spot;
  }

  const name = typeof asked.name === 'string' && asked.name.trim() ? asked.name : survivor.name;
  // Notes: each other record's are added under its name, unless every line of them is already there word for word.
  const own = words(survivor.notes);
  const notes = own ? [own] : [];
  const lines = (): string[] => notes.flatMap((x) => x.split('\n').map((l) => l.trim()));
  for (const o of others) {
    const n = words(o.notes);
    if (n && !n.split('\n').every((l) => lines().includes(l.trim()))) notes.push((words(o.name) && o.name !== name ? `${o.name}: ` : '') + n);
  }
  if (notes.length > (own ? 1 : 0)) next.notes = notes.join('\n');

  const dated = [survivor, ...others].filter((r) => !Number.isNaN(time(r.createdAt)));
  const first = dated.sort((a, b) => time(a.createdAt) - time(b.createdAt))[0];
  if (first) next.createdAt = first.createdAt;

  next.photos = kept;
  const stock = new Set([survivor, ...others].flatMap((r) => list(r.stockPhotos)));
  next.stockPhotos = kept.filter((p) => stock.has(p));

  for (const [k, v] of Object.entries(asked)) if (v !== undefined) set(k, v);

  const patch: ItemPatch = {};
  for (const k of Object.keys(next) as (keyof Item)[]) {
    const was = k === 'photos' || k === 'stockPhotos' ? list(survivor[k]) : survivor[k];
    if (!same(next[k], was)) (patch as Record<string, unknown>)[k] = next[k];
  }

  const log: LogNote[] = others.map((o) => ({ what: 'merged', from: o.id, note: o.name }));
  if ('in' in patch) {
    const dest = patch.in != null ? ix.byId.get(patch.in) : undefined;
    log.push({ what: 'moved', from: pathText(ix, survivor), to: dest ? fullPath(ix, dest) : NOT_PLACED });
  }
  if (qtyOf(next) !== qtyOf(survivor)) log.push({ what: 'qty', from: String(qtyOf(survivor)), to: String(qtyOf(next)) });

  return {
    ok: true,
    patch,
    deletes: others.map((o) => ({ id: o.id, rev: o.rev ?? 0 })),
    notes: log,
    dropped: all.filter((p) => !kept.includes(p)),
  };
}

/** Why a merge was refused, in words. */
export function mergeWhy(r: { why: MergeWhy; over?: string[] }): string {
  const n = r.over?.length ?? 0;
  switch (r.why) {
    case 'photos':
      return `${n} ${n === 1 ? 'photo' : 'photos'} will not fit: a record holds ${MAX_PHOTOS}. Say which ${MAX_PHOTOS} to keep.`;
    case 'pick':
      return `The photos to keep must come from the records being merged, each once, ${MAX_PHOTOS} at most.`;
    case 'records':
      return 'A merge needs the record that stays and at least one other, each named once.';
    case 'holds':
      return 'A record to merge in still has things in it. Move them first, in the same batch.';
    case 'destination':
      return 'A record to merge in is the place that stands for somewhere things are going. Point that at another place first.';
  }
}
