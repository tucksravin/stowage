// Edits: what changed between a record and the form, counts, splits, and names that look alike.

import { fin, r2, today } from './format';
import { fullPath, isBoxy, NOT_PLACED, pathText, present, qtyOf, under, type Index } from './tree';
import type { Gone, GoneHow, GoesBy, Item, ItemPatch, ItemType, LogNote, NewItem, WeightIs } from './types';

/** What the status picker offers: "have", or how the thing went. */
export type StatusChoice = 'have' | GoneHow;

export const STATUS_CHOICES: readonly [StatusChoice, string][] = [
  ['have', 'I have it'],
  ['lent', 'Lent out'],
  ['sold', 'Sold'],
  ['given', 'Given away'],
  ['tossed', 'Tossed'],
  ['lost', 'Lost'],
  ['broke', 'Broke'],
  ['stolen', 'Stolen'],
];

export const statusLabel = (how: string | null | undefined): string | null =>
  STATUS_CHOICES.find(([id]) => id === how)?.[1] ?? null;

/** The status a record shows in the picker. */
export const statusChoice = (it: Item): StatusChoice =>
  it.status === 'gone' ? (it.gone?.how ?? 'tossed') : it.status === 'lent' ? 'lent' : 'have';

/** The editor's fields, as a form holds them. Text is trimmed and "" means empty. */
export interface Draft {
  name: string;
  type: ItemType;
  in: string | null;
  spot: string;
  label: string;
  goesBy: GoesBy | '';
  category: string;
  qty: number | null;
  unit: string;
  low: boolean;
  unitWeightLb: number | null;
  weighed: boolean;
  packedWeightLb: number | null;
  resaleUsd: number | null;
  replaceUsd: number | null;
  lastUsed: string;
  rebuy: boolean | null;
  untilMove: boolean;
  notes: string;
  photos: string[];
  status: StatusChoice;
  priceUsd: number | null;
  to: string;
}

const text = (v: string | null | undefined): string => (v == null ? '' : String(v));
const numOr = (v: number | null | undefined): number | null => (fin(v) ? v : null);

/** A form filled in from a record. `draftOf` then `diff` with nothing touched gives an empty patch. */
export function draftOf(ix: Index, it: Item): Draft {
  return {
    name: text(it.name),
    type: it.type,
    in: it.in && it.in !== it.id && ix.byId.has(it.in) ? it.in : null,
    spot: text(it.spot),
    label: text(it.label),
    goesBy: it.goesBy ?? '',
    category: text(it.category),
    qty: isBoxy(it) ? null : qtyOf(it),
    unit: text(it.unit),
    low: !!it.low,
    unitWeightLb: numOr(it.unitWeightLb),
    weighed: it.weightIs === 'weighed',
    packedWeightLb: numOr(it.packedWeightLb),
    resaleUsd: numOr(it.resaleUsd),
    replaceUsd: numOr(it.replaceUsd),
    lastUsed: text(it.lastUsed),
    rebuy: it.rebuy == null ? null : !!it.rebuy,
    untilMove: !!it.untilMove,
    notes: text(it.notes),
    photos: Array.isArray(it.photos) ? [...it.photos] : [],
    status: statusChoice(it),
    priceUsd: it.gone ? numOr(it.gone.priceUsd) : null,
    to: text(it.gone?.to),
  };
}

export interface Diff {
  patch: ItemPatch;
  logs: LogNote[];
  /** Photos the record had that the form dropped. */
  removedPhotos: string[];
}

/**
 * The fields that differ between a record and the form, and nothing else, so that two people
 * editing different fields of one record do not undo each other.
 */
export function diff(ix: Index, it: Item, d: Draft, now: Date = new Date()): Diff {
  const o = draftOf(ix, it);
  const patch: ItemPatch = {};
  const logs: LogNote[] = [];
  const boxy = isBoxy(it);
  const clean = (s: string): string | null => s.trim() || null;

  const name = d.name.trim();
  if (name && name !== o.name) patch.name = name;
  if (clean(d.spot) !== clean(o.spot)) patch.spot = clean(d.spot);
  if (clean(d.notes) !== clean(o.notes)) patch.notes = clean(d.notes);
  if (numOr(d.unitWeightLb) !== o.unitWeightLb) patch.unitWeightLb = numOr(d.unitWeightLb);

  if (boxy) {
    if (it.type === 'box') {
      if (clean(d.label) !== clean(o.label)) patch.label = clean(d.label);
      if ((d.goesBy || null) !== (o.goesBy || null)) patch.goesBy = d.goesBy || null;
      if (numOr(d.packedWeightLb) !== o.packedWeightLb) patch.packedWeightLb = numOr(d.packedWeightLb);
    }
  } else {
    const type = d.type === 'part' ? 'part' : 'thing';
    if (type !== (it.type === 'part' ? 'part' : 'thing')) patch.type = type;
    if ((d.category || null) !== (o.category || null)) patch.category = d.category || null;
    const qty = fin(d.qty) && d.qty >= 0 ? d.qty : 1;
    if (qty !== o.qty) {
      patch.qty = qty;
      logs.push({ what: 'qty', from: String(o.qty), to: String(qty) });
    }
    const unit = (u: string): string | null => (u.trim() && u.trim() !== 'each' ? u.trim() : null);
    if (unit(d.unit) !== unit(o.unit)) patch.unit = unit(d.unit);
    if (d.low !== o.low) patch.low = d.low;
    if (numOr(d.unitWeightLb) !== o.unitWeightLb || d.weighed !== o.weighed) {
      const weightIs: WeightIs | null = fin(d.unitWeightLb) ? (d.weighed ? 'weighed' : 'guess') : null;
      if (weightIs !== (it.weightIs ?? null)) patch.weightIs = weightIs;
    }
    if (numOr(d.resaleUsd) !== o.resaleUsd) patch.resaleUsd = numOr(d.resaleUsd);
    if (numOr(d.replaceUsd) !== o.replaceUsd) patch.replaceUsd = numOr(d.replaceUsd);
    if ((d.lastUsed || null) !== (o.lastUsed || null)) patch.lastUsed = d.lastUsed || null;
    if (d.rebuy !== o.rebuy) patch.rebuy = d.rebuy;
    if (d.untilMove !== o.untilMove) patch.untilMove = d.untilMove;

    const was = o.status;
    if (d.status === 'have') {
      if (was !== 'have') {
        patch.status = 'have';
        patch.gone = null;
        logs.push({ what: 'back', from: was, to: 'have' });
      }
    } else {
      const g: Gone = {
        how: d.status,
        on: was === d.status && it.gone?.on ? it.gone.on : today(now),
        priceUsd: d.status === 'sold' ? numOr(d.priceUsd) : null,
        to: ['sold', 'given', 'lent'].includes(d.status) ? clean(d.to) : null,
      };
      const og = it.gone;
      if (was !== d.status || g.priceUsd !== numOr(og?.priceUsd) || g.to !== (og?.to || null)) {
        patch.status = d.status === 'lent' ? 'lent' : 'gone';
        patch.gone = g;
      }
      if (was !== d.status) logs.push({ what: d.status === 'lent' ? 'lent' : 'gone', from: was, to: d.status });
    }
  }

  // A place cannot go inside itself or inside something it holds; such a choice is left out of the patch.
  const wanted = d.in && ix.byId.has(d.in) ? d.in : null;
  const dest = wanted ? ix.byId.get(wanted)! : null;
  if (wanted !== o.in && (!dest || mayHold(ix, it, dest))) {
    patch.in = wanted;
    logs.push({ what: 'moved', from: pathText(ix, it), to: dest ? fullPath(ix, dest) : NOT_PLACED });
  }

  const before = Array.isArray(it.photos) ? it.photos : [];
  const keep = d.photos.slice(0, MAX_PHOTOS);
  if (keep.length !== before.length || keep.some((x, n) => x !== before[n])) {
    patch.photos = keep;
    const stock = (it.stockPhotos ?? []).filter((x) => keep.includes(x));
    if (stock.length !== (it.stockPhotos ?? []).length) patch.stockPhotos = stock;
  }
  return { patch, logs, removedPhotos: before.filter((x) => !keep.includes(x)) };
}

export const MAX_PHOTOS = 10;

/** The places a record may be put in: every box and place, less itself and what it holds. */
export const mayHold = (ix: Index, it: Item | null, c: Item): boolean =>
  isBoxy(c) && (!it || (c.id !== it.id && !under(ix, c, it.id)));

/** One more or fewer. Never below zero. Null when the count does not change. */
export function bumpQty(it: Item, by: number): { patch: ItemPatch; log: LogNote } | null {
  const was = qtyOf(it);
  const n = Math.max(0, r2(was + by));
  if (n === was) return null;
  return { patch: { qty: n }, log: { what: 'qty', from: String(was), to: String(n) } };
}

export interface Split {
  /** The new record: the part that moved. */
  copy: NewItem;
  /** What is left on the old one. */
  patch: ItemPatch;
  log: LogNote;
}

/**
 * Move part of a count somewhere else as a record of its own. The copy keeps what describes the thing
 * and drops its photos. Null unless `k` is more than nothing and less than all of it.
 */
export function split(ix: Index, it: Item, k: number, to: string | null): Split | null {
  const q = qtyOf(it);
  if (isBoxy(it) || !present(it) || !fin(k) || k <= 0 || k >= q) return null;
  const dest = to && ix.byId.has(to) ? ix.byId.get(to)! : null;
  const { id: _id, rev: _rev, photos: _photos, stockPhotos: _stock, createdAt: _c, updatedAt: _u, ...rest } = it;
  const left = r2(q - k);
  return {
    copy: { ...rest, qty: k, in: dest ? dest.id : null },
    patch: { qty: left },
    log: { what: 'split', from: String(q), to: String(left), note: `${k} to ${dest ? fullPath(ix, dest) : NOT_PLACED}` },
  };
}

/** Things already listed whose names share a word of four letters or more with `name`. */
export function similar(ix: Index, name: string, limit = 3): Item[] {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  if (!words.length) return [];
  return ix.items
    .filter((i) => !isBoxy(i) && i.status !== 'gone' && words.some((w) => (i.name || '').toLowerCase().includes(w)))
    .slice(0, limit);
}

/**
 * A write was refused because the record moved on. Which of the fields being written did someone else
 * change in the meantime? None: the same patch is safe to send again, pinned to the newer version.
 */
export function clashes(read: Item, current: Item, patch: ItemPatch): string[] {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(patch).filter((k) => !same(read[k as keyof Item], current[k as keyof Item]));
}

export const GOES_CHOICES: readonly [GoesBy | '', string][] = [
  ['', 'Not decided'],
  ['bag', 'Checked bag'],
  ['post', 'Posted box'],
  ['trailer', 'Trailer'],
  ['truck', 'In the vehicle'],
];

export const goesLabel = (g: string | null | undefined): string | null =>
  (g && GOES_CHOICES.find(([id]) => id === g)?.[1]) || null;

/** The choices for "last used", for the year it is now. */
export function lastUsedChoices(year: number, current?: string | null): [string, string][] {
  const out: [string, string][] = [
    ['', 'Not said'],
    [String(year), `This year (${year})`],
    [String(year - 1), `Last year (${year - 1})`],
    [String(year - 2), String(year - 2)],
    ['<' + (year - 2), `Before ${year - 2}`],
    ['never', 'Never'],
  ];
  if (current && !out.some(([v]) => v === current)) out.push([current, current.startsWith('<') ? `Before ${current.slice(1)}` : current]);
  return out;
}

/** The add form, as typed. */
export interface AddForm {
  type: ItemType;
  name: string;
  /** A container id, or null for not placed. */
  where: string | null;
  kind: string;
  label: string;
  goesBy: GoesBy | '';
  qty: number | null;
  unit: string;
  weightLb: number | null;
  weighed: boolean;
  resaleUsd: number | null;
  replaceUsd: number | null;
  lastUsed: string;
  rebuy: boolean | null;
  untilMove: boolean;
  notes: string;
  /** During a sort: the pile to put it in. */
  pile?: string;
  sortId?: string | null;
}

/** The record to save for a filled-in add form. Only what was given is written. `label` is the one to use for a box. */
export function newItemBody(ix: Index, f: AddForm, label: string): NewItem {
  const where = f.where && ix.byId.has(f.where) && isBoxy(ix.byId.get(f.where)!) ? f.where : null;
  const body: NewItem = { v: 2, name: f.name.trim(), type: f.type, in: where, status: 'have' };
  const notes = f.notes.trim();
  if (notes) body.notes = notes;
  if (f.type === 'box') {
    body.label = f.label.trim() || label;
    if (f.goesBy) body.goesBy = f.goesBy;
    return body;
  }
  if (f.type === 'place') return body;
  if (f.kind) body.category = f.kind;
  body.qty = fin(f.qty) && f.qty >= 0 ? f.qty : 1;
  const unit = f.unit.trim();
  if (unit && unit !== 'each') body.unit = unit;
  if (fin(f.weightLb) && f.weightLb >= 0) {
    body.unitWeightLb = f.weightLb;
    body.weightIs = f.weighed ? 'weighed' : 'guess';
  }
  if (fin(f.resaleUsd)) body.resaleUsd = f.resaleUsd;
  if (fin(f.replaceUsd)) body.replaceUsd = f.replaceUsd;
  if (f.lastUsed) body.lastUsed = f.lastUsed;
  if (f.rebuy != null) body.rebuy = f.rebuy;
  if (f.untilMove) body.untilMove = true;
  if (f.sortId && f.pile) body.sort = { id: f.sortId, pile: f.pile, doneAt: null };
  return body;
}
