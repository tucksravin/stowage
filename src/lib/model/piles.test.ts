import { describe, expect, it } from 'vitest';
import { household, item, settings, sorts } from './fixtures';
import {
  activeSort, budgetOf, destinationAt, destinationsOf, inSortView, isDone, pileOf, pilesOf, pileTotals, setPile,
  sortCtx, toggleDone, UNDECIDED,
} from './piles';
import { buildIndex } from './tree';
import type { Item } from './types';

const ctx = sortCtx(sorts(), settings());
const NOW = new Date(2026, 2, 4, 15, 30);
const inPile = (id: string, pile: string, over: Partial<Item> = {}): Item =>
  item(id, { sort: { id: 's1', pile, doneAt: null }, ...over });

describe('piles', () => {
  it('lists the user’s destinations first, then the built-in piles', () => {
    expect(pilesOf(settings()).map((p) => p.id)).toEqual(['boat', 'storage', 'sell', 'give', 'toss', 'undecided']);
    expect(pilesOf({}).map((p) => p.id)).toEqual(['sell', 'give', 'toss', 'undecided']);
  });

  it('names the done button from what the destination does', () => {
    const [boat, storage] = pilesOf(settings());
    expect(boat!.done).toBe('Loaded');
    expect(storage!.done).toBe('Packed');
  });

  it('drops a destination that reuses a built-in id, repeats one, or has no name', () => {
    const d = destinationsOf({
      destinations: [
        { id: 'sell', name: 'Shop', done: 'packed' },
        { id: 'a', name: 'Attic', done: 'packed' },
        { id: 'a', name: 'Again', done: 'packed' },
        { id: 'b', name: '  ', done: 'packed' },
      ],
    });
    expect(d.map((x) => x.name)).toEqual(['Attic']);
  });

  it('finds the running sort, and none once it is finished', () => {
    expect(activeSort(sorts(), settings())?.id).toBe('s1');
    expect(activeSort([{ ...sorts()[0]!, finishedAt: '2026-02-01T00:00:00Z' }], settings())).toBeNull();
    expect(activeSort(sorts(), { activeSort: null })).toBeNull();
    expect(sortCtx(sorts(), {}).sortId).toBeNull();
  });

  it('works out a destination’s budget as limit less fixed load', () => {
    const [boat, storage] = destinationsOf(settings());
    expect(budgetOf(boat!)).toBe(250);
    expect(budgetOf(storage!)).toBeNull();
    expect(destinationAt(settings(), 'unit')?.id).toBe('storage');
    expect(destinationAt(settings(), 'flat')).toBeNull();
  });
});

describe('which pile a thing is in', () => {
  it('is not sorted until decided in this sort', () => {
    expect(pileOf(ctx, item('a'))).toBe(UNDECIDED);
    expect(pileOf(ctx, inPile('a', 'sell'))).toBe('sell');
  });

  it('ignores a decision from another sort', () => {
    const old = item('a', { sort: { id: 'old', pile: 'sell', doneAt: '2025-06-01T00:00:00Z' } });
    expect(pileOf(ctx, old)).toBe(UNDECIDED);
    expect(isDone(ctx, old)).toBe(false);
  });

  it('ignores a pile that no longer exists', () => {
    expect(pileOf(ctx, inPile('a', 'garage'))).toBe(UNDECIDED);
  });

  it('ignores every decision when no sort is running', () => {
    const none = sortCtx([], { ...settings(), activeSort: null });
    const it_ = inPile('a', 'sell', { sort: { id: 's1', pile: 'sell', doneAt: 'x' } });
    expect(pileOf(none, it_)).toBe(UNDECIDED);
    expect(isDone(none, it_)).toBe(false);
    expect(setPile(none, it_, 'give')).toBeNull();
    expect(toggleDone(none, buildIndex([it_]), it_, NOW)).toBeNull();
  });

  it('shows things and parts in the sort, not boxes, and not things gone before it', () => {
    const ix = buildIndex(household());
    const shown = ix.items.filter((i) => inSortView(ctx, i)).map((i) => i.id);
    expect(shown).not.toContain('box1');
    expect(shown).not.toContain('flat');
    expect(shown).not.toContain('chair');
    expect(shown).toContain('drill');
    expect(shown).toContain('fuses');
  });
});

describe('putting a thing in a pile', () => {
  it('records the decision and where it came from', () => {
    const c = setPile(ctx, item('a'), 'sell');
    expect(c?.patch).toEqual({ sort: { id: 's1', pile: 'sell', doneAt: null } });
    expect(c?.log).toEqual({ what: 'decided', from: 'undecided', to: 'sell' });
  });

  it('does nothing when the pile is the one it is in', () => {
    expect(setPile(ctx, inPile('a', 'sell'), 'sell')).toBeNull();
  });

  it('records "not sorted" as a decision the first time, so the thing joins this sort', () => {
    expect(setPile(ctx, item('a'), UNDECIDED)?.patch.sort?.id).toBe('s1');
  });

  it('refuses a pile that does not exist', () => {
    expect(setPile(ctx, item('a'), 'garage')).toBeNull();
  });

  it('brings back a thing this sort marked gone, and clears the done mark', () => {
    const sold = inPile('a', 'sell', {
      status: 'gone',
      gone: { how: 'sold', on: '2026-03-01', priceUsd: 20, to: null },
      sort: { id: 's1', pile: 'sell', doneAt: '2026-03-01T10:00:00Z' },
    });
    expect(setPile(ctx, sold, 'boat')?.patch).toEqual({
      sort: { id: 's1', pile: 'boat', doneAt: null },
      status: 'have',
      gone: null,
    });
  });
});

describe('marking done', () => {
  const ix = buildIndex([...household(), inPile('sofa', 'sell', { in: 'flat' }), inPile('mugs', 'toss', { in: 'flat' })]);

  it('has nothing to mark in the not-sorted pile', () => {
    expect(toggleDone(ctx, ix, item('a'), NOW)).toBeNull();
  });

  it('sold: sets gone, how and the local day, and asks for the price', () => {
    const c = toggleDone(ctx, ix, ix.byId.get('sofa')!, NOW)!;
    expect(c.patch).toEqual({
      sort: { id: 's1', pile: 'sell', doneAt: NOW.toISOString() },
      status: 'gone',
      gone: { how: 'sold', on: '2026-03-04', priceUsd: null, to: null },
    });
    expect(c.log).toEqual({ what: 'gone', from: 'have', to: 'sold' });
    expect(c.askPrice).toBe(true);
  });

  it('tossed: sets gone and does not ask for a price', () => {
    const c = toggleDone(ctx, ix, ix.byId.get('mugs')!, NOW)!;
    expect(c.patch.gone?.how).toBe('tossed');
    expect(c.askPrice).toBe(false);
  });

  it('loaded: moves the thing into the destination’s place', () => {
    const kettle = { ...ix.byId.get('kettle')!, sort: { id: 's1', pile: 'boat', doneAt: null } };
    const c = toggleDone(ctx, ix, kettle, NOW)!;
    expect(c.patch.in).toBe('boat');
    expect(c.patch.status).toBeUndefined();
    expect(c.log).toEqual({ what: 'moved', from: 'Flat', to: 'Boat' });
  });

  it('loaded: leaves a thing that is already there where it is', () => {
    const anchor = { ...ix.byId.get('anchor')!, sort: { id: 's1', pile: 'boat', doneAt: null } };
    const c = toggleDone(ctx, ix, anchor, NOW)!;
    expect('in' in c.patch).toBe(false);
    expect(c.log).toEqual({ what: 'done', to: 'loaded' });
  });

  it('loaded: only marks it when the destination’s place is not on the list', () => {
    const lone = buildIndex([inPile('a', 'boat')]);
    const c = toggleDone(ctx, lone, lone.byId.get('a')!, NOW)!;
    expect('in' in c.patch).toBe(false);
  });

  it('packed: only marks it; the thing moves when its box does', () => {
    const coat = { ...ix.byId.get('coat')!, sort: { id: 's1', pile: 'storage', doneAt: null } };
    const c = toggleDone(ctx, ix, coat, NOW)!;
    expect(c.patch).toEqual({ sort: { id: 's1', pile: 'storage', doneAt: NOW.toISOString() } });
    expect(c.log).toEqual({ what: 'done', to: 'packed' });
  });

  it('taking it back keeps the sort and the pile, and restores a thing that went', () => {
    const sold = inPile('a', 'sell', {
      status: 'gone',
      gone: { how: 'sold', on: '2026-03-01', priceUsd: 20, to: null },
      sort: { id: 's1', pile: 'sell', doneAt: '2026-03-01T10:00:00Z' },
    });
    const c = toggleDone(ctx, ix, sold, NOW)!;
    expect(c.patch).toEqual({ sort: { id: 's1', pile: 'sell', doneAt: null }, status: 'have', gone: null });
    expect(c.log).toEqual({ what: 'back' });
  });

  it('taking back a packed mark changes nothing else', () => {
    const packed = inPile('a', 'storage', { sort: { id: 's1', pile: 'storage', doneAt: 'x' } });
    const c = toggleDone(ctx, ix, packed, NOW)!;
    expect(c.patch).toEqual({ sort: { id: 's1', pile: 'storage', doneAt: null } });
    expect(c.log).toEqual({ what: 'undone' });
  });
});

describe('totals for each pile', () => {
  const rows: Item[] = [
    inPile('a', 'boat', { unitWeightLb: 100 }),
    inPile('b', 'boat', { unitWeightLb: 90, qty: 2 }),
    inPile('c', 'boat'),
    inPile('d', 'sell', { resaleUsd: 30, qty: 2 }),
    inPile('e', 'sell', {
      resaleUsd: 50,
      status: 'gone',
      gone: { how: 'sold', on: '2026-03-01', priceUsd: 40, to: null },
      sort: { id: 's1', pile: 'sell', doneAt: 'x' },
    }),
    item('f'),
    item('g', { status: 'gone', gone: { how: 'tossed', on: '2025-01-01', priceUsd: null, to: null } }),
    item('h', { type: 'box' }),
  ];
  const totals = Object.fromEntries(pileTotals(ctx, rows).map((t) => [t.pile.id, t]));

  it('counts, weighs and flags what is over the budget', () => {
    expect(totals.boat).toMatchObject({ count: 3, done: 0, lb: 280, unknown: 1, budgetLb: 250, overLb: 30 });
    expect(totals.storage).toMatchObject({ count: 0, budgetLb: null, overLb: 0 });
  });

  it('splits the sell pile into still to sell and received', () => {
    expect(totals.sell).toMatchObject({ count: 2, done: 1, toSellUsd: 60, receivedUsd: 40 });
  });

  it('puts everything undecided in not sorted, less boxes and things gone before', () => {
    expect(totals.undecided!.count).toBe(1);
  });
});
