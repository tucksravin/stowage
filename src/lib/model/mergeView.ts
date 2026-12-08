// The merge screen's rules: which records to offer, and what a merge will do, in words, before anything is written.
// Pure. The merge itself is `mergePlan` in merge.ts; this shows its answer and makes the one change to send.

import { MAX_PHOTOS } from './edit';
import { r2, day, fin, lb, money } from './format';
import { kindLabel } from './kinds';
import { mergePlan, type MergeRefusal } from './merge';
import type { Pile } from './piles';
import { fullPath, isBoxy, NOT_PLACED, qtyOf, type Index } from './tree';
import type { Item, ItemPatch, Kind } from './types';
import { merge, type WriteOp } from './writes';

/** A record the editor can merge: a thing or a stock of parts. A box or a place is emptied and deleted instead. */
export const canMerge = (it: Item): boolean => !isBoxy(it);

const offered = (it: Item, i: Item): boolean => i.id !== it.id && canMerge(i) && i.status !== 'gone';

/**
 * Records that may be the same thing as `it`: other things and parts whose names share a word of four letters or more
 * with its name. The ones that share the most words come first.
 */
export function doubles(ix: Index, it: Item, limit = 6): Item[] {
  const words = [...new Set((it.name || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4))];
  if (!words.length) return [];
  const score = (i: Item): number => words.filter((w) => (i.name || '').toLowerCase().includes(w)).length;
  return ix.items
    .filter((i) => offered(it, i))
    .map((i) => ({ i, n: score(i) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, limit)
    .map((x) => x.i);
}

/** Records to offer for a merge with `it` whose names hold every word typed, in any order. */
export function mergeFind(ix: Index, it: Item, q: string, limit = 8): Item[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return ix.items.filter((i) => offered(it, i) && words.every((w) => (i.name || '').toLowerCase().includes(w))).slice(0, limit);
}

/** What he sets on the merge screen. */
export interface MergeAsk {
  /** The name for the record that stays, when he typed one. Left out or empty: its own, as it is now. */
  name?: string | null;
  /** The count for the record that stays, when he typed one. Counts are not added up. Left out or null: its own. */
  qty?: number | null;
  /** Photos he has unticked: they are left out. */
  off?: string[];
}

/** One field that the merge changes on the record that stays. */
export interface MergeChange {
  label: string;
  was: string;
  now: string;
  /** The name of the record it comes from. Empty when he set it himself. */
  from: string;
}

export interface MergeView {
  ok: true;
  /** The one change to send. Null while it cannot go: more photos are ticked than a record holds, or the count is not one. */
  op: Extract<WriteOp, { op: 'mergeItems' }> | null;
  /** The record that stays, as it will be. */
  after: Item;
  /** Every field that changes, in the editor's order and its words. */
  changes: MergeChange[];
  /** The records that will be deleted. */
  deleted: Item[];
  /** Every photo the records have, in the order they are kept, with the record each is from. */
  photos: { id: string; from: string; kept: boolean }[];
  /** How many more photos must be unticked before the merge can go. */
  untick: number;
  /** The photos left out, which end up on none of these records. */
  dropped: string[];
  /** Each record's count, the one that stays first. */
  counts: number[];
  /** The same, as he reads them: with the unit where a record has one. */
  countsText: string[];
  /** The counts added up, for the screen to offer. Null when they are not all in one unit. */
  sum: number | null;
  /** The count he typed is not a count: the merge waits. */
  badQty: boolean;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const yesNo = (v: boolean | null | undefined): string => (v == null ? '' : v ? 'Yes' : 'No');

/** The fields shown, in the editor's order, each with its label and how a record's value reads. */
function fields(ix: Index, kinds: Kind[], piles: Pile[]): [keyof Item, string, (r: Item) => string][] {
  return [
    ['name', 'What it is', (r) => r.name ?? ''],
    ['qty', 'How many', (r) => qtyOf(r) + (r.unit ? ' ' + r.unit : '')],
    ['in', 'Where it is', (r) => {
      const dest = r.in != null ? ix.byId.get(r.in) : undefined;
      return dest ? fullPath(ix, dest) : NOT_PLACED;
    }],
    ['spot', 'Whereabouts', (r) => r.spot ?? ''],
    ['category', 'Kind of thing', (r) => kindLabel(kinds, r.category) ?? r.category ?? ''],
    ['unitWeightLb', 'Lb each', (r) => (fin(r.unitWeightLb) ? lb(r.unitWeightLb) + (r.weightIs === 'guess' ? ' (a guess)' : r.weightIs === 'weighed' ? ' (weighed)' : '') : '')],
    ['resaleUsd', 'Would sell for', (r) => (fin(r.resaleUsd) ? money(r.resaleUsd) : '')],
    ['replaceUsd', 'Costs to replace', (r) => (fin(r.replaceUsd) ? money(r.replaceUsd) : '')],
    ['lastUsed', 'Last used', (r) => (!r.lastUsed ? '' : r.lastUsed === 'never' ? 'Never' : r.lastUsed.startsWith('<') ? `Before ${r.lastUsed.slice(1)}` : r.lastUsed)],
    ['rebuy', 'Buy it again?', (r) => yesNo(r.rebuy)],
    ['untilMove', 'Needed until the move', (r) => yesNo(r.untilMove)],
    ['sort', 'Pile', (r) => (r.sort?.pile ? (piles.find((p) => p.id === r.sort?.pile)?.long ?? r.sort.pile) : '')],
    ['notes', 'Notes', (r) => (typeof r.notes === 'string' ? r.notes : '')],
    ['createdAt', 'First listed', (r) => day(r.createdAt)],
  ];
}

/**
 * What merging `others` into `survivor` will do, as the screen shows it before he confirms: the record as it will be,
 * each field that changes and where it comes from, the photos, the records that go, and the one change to send.
 * `activeSort` is the sort that is running, or null. The answer is `mergePlan`'s, so it is what the write then saves.
 */
export function mergeView(ix: Index, kinds: Kind[], piles: Pile[], survivor: Item, others: Item[], ask: MergeAsk = {}, activeSort: string | null = null): MergeView | MergeRefusal {
  const records = [survivor, ...others];
  const all = [...new Set(records.flatMap((r) => (Array.isArray(r.photos) ? r.photos : [])))];
  const off = new Set((ask.off ?? []).filter((p) => all.includes(p)));
  const keep = all.filter((p) => !off.has(p));
  const untick = Math.max(0, keep.length - MAX_PHOTOS);

  const asked: ItemPatch = {};
  const name = (ask.name ?? '').trim();
  if (name && name !== survivor.name) asked.name = name;
  const badQty = ask.qty != null && !(fin(ask.qty) && ask.qty >= 0);
  if (fin(ask.qty) && ask.qty >= 0 && ask.qty !== qtyOf(survivor)) asked.qty = ask.qty;

  // While too many are ticked, the rest of the record is still shown, as it would be with the first that fit.
  const photos = untick ? keep.slice(0, MAX_PHOTOS) : off.size ? keep : undefined;
  const plan = mergePlan(ix, survivor, others, { patch: asked, photos }, activeSort);
  if (!plan.ok) return plan;

  const after = merge(survivor, plan.patch as Partial<Item>);
  const changes: MergeChange[] = [];
  for (const [key, label, read] of fields(ix, kinds, piles)) {
    const changed = key in plan.patch || (key === 'unitWeightLb' && 'weightIs' in plan.patch) || (key === 'qty' && 'unit' in plan.patch);
    if (!changed || read(survivor) === read(after)) continue;
    const src = key in asked ? [] : key === 'notes' ? others.filter((o) => typeof o.notes === 'string' && o.notes.trim() && read(after).includes(o.notes.trim())) : others.filter((o) => same(o[key], after[key])).slice(0, 1);
    changes.push({ label, was: read(survivor), now: read(after), from: src.map((o) => o.name).join(', ') });
  }

  const units = new Set(records.map((r) => r.unit ?? ''));
  const op: MergeView['op'] = untick || badQty
    ? null
    : {
        op: 'mergeItems',
        id: survivor.id,
        rev: survivor.rev ?? 0,
        from: others.map((o) => ({ id: o.id, rev: o.rev ?? 0 })),
        ...(Object.keys(asked).length ? { patch: asked } : {}),
        ...(off.size ? { photos: keep } : {}),
      };
  return {
    ok: true,
    op,
    after,
    changes,
    deleted: others,
    photos: all.map((id) => ({ id, from: records.find((r) => r.photos?.includes(id))?.name ?? '', kept: !off.has(id) })),
    untick,
    dropped: all.filter((p) => off.has(p)),
    counts: records.map(qtyOf),
    countsText: records.map((r) => qtyOf(r) + (r.unit ? ' ' + r.unit : '')),
    sum: units.size === 1 ? r2(records.reduce((n, r) => n + qtyOf(r), 0)) : null,
    badQty,
  };
}
