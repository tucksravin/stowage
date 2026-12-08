import { describe, expect, it } from 'vitest';
import { MAX_PHOTOS } from './edit';
import { household, item, settings } from './fixtures';
import { day } from './format';
import { kindsOf } from './kinds';
import { doubles, mergeFind, mergeView, type MergeView } from './mergeView';
import { pilesOf } from './piles';
import { buildIndex } from './tree';
import type { Item } from './types';
import { applyWrite } from './writes';

const EARLY = '2025-06-01T08:00:00.000Z';
const ids = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, k) => `${prefix}${k + 1}`);
const kinds = kindsOf({});
const piles = pilesOf(settings());

function view(survivor: Item, others: Item[], ask = {}, activeSort: string | null = null): MergeView {
  const v = mergeView(buildIndex([...household(), survivor, ...others]), kinds, piles, survivor, others, ask, activeSort);
  if (!v.ok) throw new Error('refused: ' + v.why);
  return v;
}

describe('records that may be the same thing', () => {
  const list = [
    ...household(),
    item('k2', { name: 'Blue kettle, 2 l', in: 'cupboard' }),
    item('k3', { name: 'Kettle descaler', type: 'part' }),
    item('k4', { name: 'Electric kettle, blue', status: 'gone' }),
    item('kb', { name: 'Kettle box', type: 'box' }),
    item('b1', { name: 'Blue enamel mug' }),
    item('k5', { name: 'Kettle, blue enamel' }),
  ];
  const ix = buildIndex(list);
  const kettle = ix.byId.get('kettle')!;

  it('are other things and parts whose names share a word of four letters or more, never the record itself or a box', () => {
    expect(doubles(ix, kettle).map((i) => i.id)).toEqual(['k2', 'k3', 'k5']);
  });

  it('come with the most shared words first', () => {
    expect(doubles(ix, ix.byId.get('k2')!).map((i) => i.id)).toEqual(['k5', 'kettle', 'k3', 'b1']);
    expect(doubles(ix, ix.byId.get('b1')!).map((i) => i.id)).toEqual(['k5', 'k2']);
  });

  it('are none for a name with no word long enough, and stop at the limit', () => {
    expect(doubles(buildIndex([...list, item('x', { name: 'A 2 l jug' })]), item('x', { name: 'A 2 l jug' }))).toEqual([]);
    expect(doubles(ix, ix.byId.get('k2')!, 2)).toHaveLength(2);
  });

  it('can be looked for by any words in the name, in any order, among things and parts that are not gone', () => {
    expect(mergeFind(ix, kettle, 'blue kettle').map((i) => i.id)).toEqual(['k2', 'k5']);
    expect(mergeFind(ix, kettle, 'KETTLE').map((i) => i.id)).toEqual(['k2', 'k3', 'k5']);
    expect(mergeFind(ix, kettle, '  ')).toEqual([]);
    expect(mergeFind(ix, kettle, 'mug', 1).map((i) => i.id)).toEqual(['b1']);
    expect(mergeFind(ix, kettle, 'box')).toEqual([]);
  });
});

describe('what a merge will do, before it is asked for', () => {
  it('shows the record as it will be, and the one change that makes it so', () => {
    const a = item('a', { name: 'Kettle', in: 'flat', rev: 3, qty: 1 });
    const b = item('b', { name: 'Blue kettle', in: 'flat', rev: 7, category: 'kitchen', resaleUsd: 12, notes: 'Dented lid', createdAt: EARLY });
    const v = view(a, [b]);
    expect(v.op).toEqual({ op: 'mergeItems', id: 'a', rev: 3, from: [{ id: 'b', rev: 7 }] });
    expect(v.after).toMatchObject({ id: 'a', name: 'Kettle', category: 'kitchen', resaleUsd: 12, notes: 'Blue kettle: Dented lid', createdAt: EARLY });
    expect(v.deleted).toEqual([b]);
    expect(v.untick).toBe(0);
  });

  it('gives exactly what the write then saves', () => {
    const a = item('a', { name: 'Kettle', in: 'flat', rev: 3, qty: 1, photos: ['p1'] });
    const b = item('b', { name: 'Blue kettle', rev: 7, category: 'kitchen', unitWeightLb: 2, weightIs: 'guess', notes: 'Dented lid', createdAt: EARLY, photos: ['p2'], stockPhotos: ['p2'] });
    const all = [...household(), a, b];
    const v = view(a, [b], { name: 'Kettle, blue', qty: 2 });
    const r = applyWrite({ items: all, sorts: [], settings: {} }, v.op!, '2026-03-01T00:00:00.000Z');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { rev: _r, updatedAt: _u, ...saved } = r.record as Item;
    const { rev: _r2, updatedAt: _u2, ...shown } = v.after;
    expect(saved).toEqual(shown);
  });

  it('lists every field that changes, in words, and the record each comes from', () => {
    const a = item('a', { name: 'Kettle', rev: 1 });
    const b = item('b', { name: 'Blue kettle', in: 'cupboard', spot: 'Top shelf', category: 'kitchen', unitWeightLb: 2, weightIs: 'guess', resaleUsd: 12, replaceUsd: 30, lastUsed: '<2024', rebuy: false, untilMove: true, notes: 'Dented lid', createdAt: EARLY, sort: { id: 's1', pile: 'boat', doneAt: null } });
    const v = view(a, [b], {}, 's1');
    expect(v.changes).toEqual([
      { label: 'Where it is', was: 'Not placed yet', now: 'Flat › Hall cupboard', from: 'Blue kettle' },
      { label: 'Whereabouts', was: '', now: 'Top shelf', from: 'Blue kettle' },
      { label: 'Kind of thing', was: '', now: 'Kitchen', from: 'Blue kettle' },
      { label: 'Lb each', was: '', now: '2 lb (a guess)', from: 'Blue kettle' },
      { label: 'Would sell for', was: '', now: '$12', from: 'Blue kettle' },
      { label: 'Costs to replace', was: '', now: '$30', from: 'Blue kettle' },
      { label: 'Last used', was: '', now: 'Before 2024', from: 'Blue kettle' },
      { label: 'Buy it again?', was: '', now: 'No', from: 'Blue kettle' },
      { label: 'Needed until the move', was: '', now: 'Yes', from: 'Blue kettle' },
      { label: 'Pile', was: '', now: 'Boat', from: 'Blue kettle' },
      { label: 'Notes', was: '', now: 'Blue kettle: Dented lid', from: 'Blue kettle' },
      { label: 'First listed', was: day('2026-01-10T09:00:00.000Z'), now: day(EARLY), from: 'Blue kettle' },
    ]);
  });

  it('shows nothing as changing when the other record has nothing to add', () => {
    const v = view(item('a', { name: 'Kettle', in: 'flat' }), [item('b', { name: 'Kettle', in: 'flat' })]);
    expect(v.changes).toEqual([]);
  });

  it('takes the name and the count as he sets them, and says they are his', () => {
    const a = item('a', { name: 'Red sock', rev: 1, qty: 1, unit: 'pair' });
    const b = item('b', { name: 'Green sock', rev: 1, qty: 2, unit: 'pair' });
    const v = view(a, [b], { name: '  Socks, assorted ', qty: 3 });
    expect(v.op).toEqual({ op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], patch: { name: 'Socks, assorted', qty: 3 } });
    expect(v.changes).toEqual([
      { label: 'What it is', was: 'Red sock', now: 'Socks, assorted', from: '' },
      { label: 'How many', was: '1 pair', now: '3 pair', from: '' },
    ]);
    expect(v.counts).toEqual([1, 2]);
  });

  it('does not add counts up, and sends no patch for a name or count left as it was', () => {
    const a = item('a', { name: 'Red sock', qty: 1 });
    const v = view(a, [item('b', { qty: 2 })], { name: 'Red sock', qty: 1 });
    expect(v.after.qty).toBe(1);
    expect('patch' in v.op!).toBe(false);
    expect(view(a, [item('b', { qty: 2 })], { name: '   ', qty: null }).op).toEqual(v.op);
  });

  it('counts a record with no count as one', () => {
    expect(view(item('a'), [item('b', { qty: 4 }), item('c', { qty: 0 })]).counts).toEqual([1, 4, 0]);
  });

  it('keeps every photo when they fit, in order, and says which record each is from', () => {
    const a = item('a', { name: 'Kettle', photos: ['a1', 'a2'] });
    const b = item('b', { name: 'Blue kettle', photos: ['b1', 'a2'] });
    const v = view(a, [b]);
    expect(v.photos).toEqual([
      { id: 'a1', from: 'Kettle', kept: true },
      { id: 'a2', from: 'Kettle', kept: true },
      { id: 'b1', from: 'Blue kettle', kept: true },
    ]);
    expect(v.dropped).toEqual([]);
    expect('photos' in v.op!).toBe(false);
    expect(v.after.photos).toEqual(['a1', 'a2', 'b1']);
  });

  it('cannot go while more photos are ticked than a record holds, and says how many must go', () => {
    const a = item('a', { photos: ids('a', 6) });
    const b = item('b', { photos: ids('b', 6) });
    const v = view(a, [b]);
    expect(v.op).toBeNull();
    expect(v.untick).toBe(2);
    expect(v.photos).toHaveLength(12);
    expect(v.photos.every((p) => p.kept)).toBe(true);
    // Nothing is left out for him: with one unticked, one more still has to go.
    expect(view(a, [b], { off: ['b6'] })).toMatchObject({ op: null, untick: 1 });
  });

  it('goes once he has unticked enough, keeping the ticked ones in order and naming the ones left out', () => {
    const a = item('a', { rev: 2, photos: ids('a', 6) });
    const b = item('b', { rev: 1, photos: ids('b', 6), stockPhotos: ['b1'] });
    const v = view(a, [b], { off: ['a2', 'b6'] });
    const kept = ['a1', 'a3', 'a4', 'a5', 'a6', 'b1', 'b2', 'b3', 'b4', 'b5'];
    expect(kept).toHaveLength(MAX_PHOTOS);
    expect(v.untick).toBe(0);
    expect(v.op).toEqual({ op: 'mergeItems', id: 'a', rev: 2, from: [{ id: 'b', rev: 1 }], photos: kept });
    expect(v.dropped).toEqual(['a2', 'b6']);
    expect(v.after.photos).toEqual(kept);
    expect(v.after.stockPhotos).toEqual(['b1']);
    expect(v.photos.filter((p) => !p.kept).map((p) => p.id)).toEqual(['a2', 'b6']);
  });

  it('lets him leave a photo out even when they would all fit', () => {
    const v = view(item('a', { photos: ['a1'] }), [item('b', { photos: ['b1'] })], { off: ['b1', 'not-one-of-these'] });
    expect(v.op).toMatchObject({ photos: ['a1'] });
    expect(v.dropped).toEqual(['b1']);
  });

  it('is refused with no other record, the same record twice, or the record itself', () => {
    const ix = buildIndex([...household()]);
    const a = item('a');
    expect(mergeView(ix, kinds, piles, a, [], {}, null)).toEqual({ ok: false, why: 'records' });
    expect(mergeView(ix, kinds, piles, a, [a], {}, null)).toEqual({ ok: false, why: 'records' });
    const b = item('b');
    expect(mergeView(ix, kinds, piles, a, [b, b], {}, null)).toEqual({ ok: false, why: 'records' });
  });

  it('offers the sum only when every count is in the same unit, and says each count with its unit', () => {
    const v = view(item('a', { qty: 1, unit: 'pair' }), [item('b', { qty: 2, unit: 'pair' })]);
    expect(v.countsText).toEqual(['1 pair', '2 pair']);
    expect(v.sum).toBe(3);
    const mixed = view(item('a', { qty: 3, unit: 'm' }), [item('b', { qty: 2 })]);
    expect(mixed.countsText).toEqual(['3 m', '2']);
    expect(mixed.sum).toBeNull();
    expect(view(item('a', { qty: 0.1 }), [item('b', { qty: 0.2 })]).sum).toBe(0.3);
  });

  it('does not go while the count he typed is not a count', () => {
    const a = item('a', { qty: 1 });
    for (const qty of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const v = view(a, [item('b')], { qty });
      expect(v.badQty).toBe(true);
      expect(v.op).toBeNull();
    }
    const fine = view(a, [item('b')], { qty: 0 });
    expect(fine.badQty).toBe(false);
    expect(fine.op).toMatchObject({ patch: { qty: 0 } });
    expect(view(a, [item('b')], { qty: null }).badQty).toBe(false);
  });

  it('leaves the name and the count alone when he set neither, whatever they are now', () => {
    // The screen holds no copy of them: a record changed somewhere else while the screen is open is merged as it is.
    const a = item('a', { name: 'Kettle, renamed elsewhere', qty: 5, rev: 9 });
    const v = view(a, [item('b', { rev: 2 })]);
    expect(v.op).toEqual({ op: 'mergeItems', id: 'a', rev: 9, from: [{ id: 'b', rev: 2 }] });
    expect(v.after).toMatchObject({ name: 'Kettle, renamed elsewhere', qty: 5 });
  });
});
