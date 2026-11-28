// Sorting: the piles, which pile a thing is in, and what marking it done does.
// Destinations are the user's own. Sell, give away, toss and not sorted are built in.

import { fin, today } from './format';
import { cname, isBoxy, pathText, qtyOf, sumLoose, under, type Index } from './tree';
import type { Destination, GoneHow, Item, ItemPatch, LogNote, Settings, Sort } from './types';

export interface Pile {
  id: string;
  label: string;
  long: string;
  /** The word on the done button. Null: this pile has nothing to mark done. */
  done: string | null;
  /** Marking done means the thing is gone, this way. */
  gone?: GoneHow;
  /** Set on a pile that is one of the user's destinations. */
  destination?: Destination;
}

export const UNDECIDED = 'undecided';

const BUILT_IN: Pile[] = [
  { id: 'sell', label: 'Sell', long: 'Sell', done: 'Sold', gone: 'sold' },
  { id: 'give', label: 'Give away', long: 'Give away', done: 'Given', gone: 'given' },
  { id: 'toss', label: 'Toss', long: 'Toss or recycle', done: 'Tossed', gone: 'tossed' },
  { id: UNDECIDED, label: 'Not sorted', long: 'Not sorted yet', done: null },
];

export const RESERVED_PILE_IDS: readonly string[] = BUILT_IN.map((p) => p.id);

/** The user's destinations, with anything unusable left out. */
export function destinationsOf(settings: Settings): Destination[] {
  const seen = new Set<string>(RESERVED_PILE_IDS);
  const out: Destination[] = [];
  for (const d of settings.destinations ?? []) {
    if (!d || typeof d.id !== 'string' || !d.id || seen.has(d.id)) continue;
    if (typeof d.name !== 'string' || !d.name.trim()) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out;
}

/** Every pile in order: the destinations first, then the built-in ones. */
export function pilesOf(settings: Settings): Pile[] {
  const mine: Pile[] = destinationsOf(settings).map((d) => ({
    id: d.id,
    label: d.name,
    long: d.name,
    done: d.done === 'loaded' ? 'Loaded' : 'Packed',
    destination: d,
  }));
  return [...mine, ...BUILT_IN];
}

/** The sort that is running, if one is. */
export const activeSort = (sorts: Sort[], settings: Settings): Sort | null =>
  sorts.find((s) => s.id === settings.activeSort && !s.finishedAt) ?? null;

/** What the sort rules need to know. `sortId` is null when no sort is running. */
export interface SortCtx {
  sortId: string | null;
  piles: Pile[];
}

export const sortCtx = (sorts: Sort[], settings: Settings): SortCtx => ({
  sortId: activeSort(sorts, settings)?.id ?? null,
  piles: pilesOf(settings),
});

const pileById = (ctx: SortCtx, id: string): Pile | undefined => ctx.piles.find((p) => p.id === id);

export const inThisSort = (ctx: SortCtx, it: Item): boolean =>
  !!ctx.sortId && !!it.sort && it.sort.id === ctx.sortId;

/** The pile a thing is in. A decision from another sort, or for a pile that no longer exists, does not count. */
export const pileOf = (ctx: SortCtx, it: Item): string =>
  inThisSort(ctx, it) && it.sort && pileById(ctx, it.sort.pile) ? it.sort.pile : UNDECIDED;

export const isDone = (ctx: SortCtx, it: Item): boolean => inThisSort(ctx, it) && !!it.sort?.doneAt;

/** Does it belong in the sort view? Not boxes or places, and not things that went before this sort did it. */
export const inSortView = (ctx: SortCtx, it: Item): boolean =>
  !isBoxy(it) && (it.status !== 'gone' || isDone(ctx, it));

export interface Change {
  patch: ItemPatch;
  log: LogNote | null;
  /** Marked sold: ask what it sold for. */
  askPrice?: boolean;
}

/**
 * Put a thing in a pile. Null when that changes nothing or no sort is running.
 * Moving a thing that this sort marked gone to another pile brings it back.
 */
export function setPile(ctx: SortCtx, it: Item, pile: string): Change | null {
  if (!ctx.sortId || !pileById(ctx, pile)) return null;
  if (inThisSort(ctx, it) && pile === pileOf(ctx, it)) return null;
  const patch: ItemPatch = { sort: { id: ctx.sortId, pile, doneAt: null } };
  if (it.status === 'gone' && isDone(ctx, it)) {
    patch.status = 'have';
    patch.gone = null;
  }
  return { patch, log: { what: 'decided', from: pileOf(ctx, it), to: pile } };
}

/**
 * Mark a thing done, or take the mark back. It takes effect at once:
 * sold, given and tossed set the status and the day; "loaded" moves the thing into the destination's place;
 * "packed" only marks it. Taking the mark back restores a thing this sort marked gone; it does not move a loaded thing back.
 */
export function toggleDone(ctx: SortCtx, ix: Index, it: Item, now: Date = new Date()): Change | null {
  if (!ctx.sortId) return null;
  const p = pileById(ctx, pileOf(ctx, it));
  if (!p || !p.done) return null;
  if (isDone(ctx, it)) {
    const patch: ItemPatch = { sort: { id: ctx.sortId, pile: p.id, doneAt: null } };
    const wasGone = it.status === 'gone';
    if (wasGone) {
      patch.status = 'have';
      patch.gone = null;
    }
    return { patch, log: { what: wasGone ? 'back' : 'undone' } };
  }
  const patch: ItemPatch = { sort: { id: ctx.sortId, pile: p.id, doneAt: now.toISOString() } };
  if (p.gone) {
    patch.status = 'gone';
    patch.gone = { how: p.gone, on: today(now), priceUsd: null, to: null };
    return { patch, log: { what: 'gone', from: 'have', to: p.gone }, askPrice: p.gone === 'sold' };
  }
  const place = p.destination?.done === 'loaded' && p.destination.placeId ? ix.byId.get(p.destination.placeId) : undefined;
  if (place && it.id !== place.id && !under(ix, it, place.id)) {
    patch.in = place.id;
    return { patch, log: { what: 'moved', from: pathText(ix, it), to: cname(place) } };
  }
  return { patch, log: { what: 'done', to: p.done.toLowerCase() } };
}

export interface PileTotal {
  pile: Pile;
  count: number;
  done: number;
  /** Known pounds and unweighed count, of everything in the pile. */
  lb: number;
  unknown: number;
  /** Sell pile: what the things not yet sold would fetch. */
  toSellUsd: number;
  /** Sell pile: what the sold things brought in. */
  receivedUsd: number;
  /** A destination with a limit: what it has for things on the list, limit less fixed load. */
  budgetLb: number | null;
  /** Pounds over that budget, or 0. */
  overLb: number;
}

/** Totals for each pile, for the things that belong in the sort view. */
export function pileTotals(ctx: SortCtx, items: Item[]): PileTotal[] {
  const rows = items.filter((i) => inSortView(ctx, i));
  return ctx.piles.map((pile) => {
    const mine = rows.filter((i) => pileOf(ctx, i) === pile.id);
    const done = mine.filter((i) => isDone(ctx, i));
    const w = sumLoose(mine);
    const budgetLb = pile.destination ? budgetOf(pile.destination) : null;
    return {
      pile,
      count: mine.length,
      done: done.length,
      lb: w.lb,
      unknown: w.unknown,
      toSellUsd: mine.filter((i) => !isDone(ctx, i)).reduce((s, i) => s + (fin(i.resaleUsd) ? i.resaleUsd : 0) * qtyOf(i), 0),
      receivedUsd: done.reduce((s, i) => s + (i.gone && fin(i.gone.priceUsd) ? i.gone.priceUsd : 0), 0),
      budgetLb,
      overLb: budgetLb != null && w.lb > budgetLb ? w.lb - budgetLb : 0,
    };
  });
}

/** What a destination has for things on the list: its limit less its fixed load. Null when it has no limit. */
export const budgetOf = (d: Destination): number | null =>
  fin(d.limitLb) ? d.limitLb - (fin(d.fixedLb) ? d.fixedLb : 0) : null;

/** The destination a place stands for, if any. */
export const destinationAt = (settings: Settings, placeId: string): Destination | null =>
  destinationsOf(settings).find((d) => d.placeId === placeId) ?? null;
