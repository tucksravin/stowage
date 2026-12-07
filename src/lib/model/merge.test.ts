import { describe, expect, it } from 'vitest';
import { MAX_PHOTOS } from './edit';
import { household, item } from './fixtures';
import { mergePlan, mergeWhy, type MergePlan } from './merge';
import { buildIndex } from './tree';
import type { Item } from './types';

const EARLY = '2025-06-01T08:00:00.000Z';
const LATE = '2026-02-01T08:00:00.000Z';
const ids = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, k) => `${prefix}${k + 1}`);

function plan(survivor: Item, others: Item[], choices = {}, extra: Item[] = []): MergePlan {
  const p = mergePlan(buildIndex([...household(), ...extra, survivor, ...others]), survivor, others, choices);
  if (!p.ok) throw new Error('refused: ' + p.why);
  return p;
}

describe('merging two records of one thing', () => {
  it('keeps the earlier of the two created dates', () => {
    const a = item('a', { createdAt: LATE, rev: 3 });
    const b = item('b', { createdAt: EARLY, rev: 1 });
    expect(plan(a, [b]).patch.createdAt).toBe(EARLY);
    expect('createdAt' in plan(b, [a]).patch).toBe(false);
  });

  it('deletes the records merged in, each pinned to the version read', () => {
    const p = plan(item('a', { rev: 3 }), [item('b', { rev: 7 }), item('c')]);
    expect(p.deletes).toEqual([{ id: 'b', rev: 7 }, { id: 'c', rev: 0 }]);
  });

  it('writes a history note for each record taken in, with its id and its name', () => {
    const p = plan(item('a', { name: 'Kettle' }), [item('b', { name: 'Blue kettle' }), item('c', { name: 'Kettle' })]);
    expect(p.notes).toEqual([
      { what: 'merged', from: 'b', note: 'Blue kettle' },
      { what: 'merged', from: 'c', note: 'Kettle' },
    ]);
  });

  it('lets the survivor keep its own fields, and fills the ones it lacks in the order the others are named', () => {
    const a = item('a', { name: 'Kettle', category: 'kitchen', resaleUsd: 10 });
    const b = item('b', { name: 'Blue kettle', category: 'tools-hand', resaleUsd: 4, replaceUsd: 30, lastUsed: '2026' });
    const c = item('c', { replaceUsd: 45, rebuy: false, untilMove: true });
    expect(plan(a, [b, c]).patch).toEqual({ replaceUsd: 30, lastUsed: '2026', rebuy: false, untilMove: true });
  });

  it('takes a weight together with how far to trust it', () => {
    const b = item('b', { unitWeightLb: 2.5, weightIs: 'weighed' });
    expect(plan(item('a', { weightIs: 'guess' }), [b]).patch).toEqual({ unitWeightLb: 2.5, weightIs: 'weighed' });
    expect(plan(item('a', { unitWeightLb: 3 }), [b]).patch).toEqual({});
  });

  it('does not add counts up by itself: the caller says the count', () => {
    const a = item('a', { qty: 2 });
    const b = item('b', { qty: 3 });
    expect(plan(a, [b]).patch).toEqual({});
    const p = plan(a, [b], { patch: { qty: 5 } });
    expect(p.patch).toEqual({ qty: 5 });
    expect(p.notes).toContainEqual({ what: 'qty', from: '2', to: '5' });
  });

  it('joins the notes, naming where each came from, and skips a note that is already there word for word', () => {
    const a = item('a', { name: 'Kettle', notes: 'Steel, 1.5 l\nBought used' });
    const b = item('b', { name: 'Blue kettle', notes: 'Lid is loose' });
    const c = item('c', { name: 'Kettle', notes: ' Bought used ' });
    const d = item('d', { name: 'Kettle', notes: 'Steel' });
    expect(plan(a, [b, c, d]).patch.notes).toBe('Steel, 1.5 l\nBought used\nBlue kettle: Lid is loose\nSteel');
    expect(plan(item('e'), [b]).patch.notes).toBe('Blue kettle: Lid is loose');
    expect('notes' in plan(a, [item('f'), c]).patch).toBe(false);
    expect(plan(b, [item('g', { name: 'Kettle', notes: 'Lid is loose\nBlue' })]).patch.notes).toBe('Lid is loose\nKettle: Lid is loose\nBlue');
  });

  it('copes with a record whose notes or name are not text', () => {
    const odd = item('b', { notes: 5 as never, name: 7 as never });
    expect(plan(item('a', { notes: 'Steel' }), [odd]).patch).toEqual({});
    expect(plan(item('a', { notes: { x: 1 } as never }), [item('b', { name: 'Blue kettle', notes: 'Lid is loose' })]).patch.notes).toBe('Blue kettle: Lid is loose');
  });

  it('gives a survivor with no place the first place the others have, and the spot that goes with it', () => {
    const a = item('a', { in: null });
    const b = item('b', { in: 'cupboard', spot: 'top shelf' });
    const p = plan(a, [item('z', { in: null, spot: 'somewhere' }), b]);
    expect(p.patch).toEqual({ in: 'cupboard', spot: 'top shelf' });
    expect(p.notes).toContainEqual({ what: 'moved', from: 'Not placed yet', to: 'Flat › Hall cupboard' });
  });

  it('leaves a placed survivor where it is, and takes a spot only from a record in the same place', () => {
    const a = item('a', { in: 'flat' });
    expect(plan(a, [item('b', { in: 'cupboard', spot: 'top shelf' })]).patch).toEqual({});
    expect(plan(a, [item('b', { in: 'flat', spot: 'by the door' })]).patch).toEqual({ spot: 'by the door' });
  });

  it('never files the survivor inside a record that is going, or inside itself', () => {
    const boxA = item('boxA', { type: 'box', in: null });
    const boxB = item('boxB', { type: 'box', in: 'boxA' });
    expect(plan(boxA, [boxB]).patch).toEqual({});
    const boxC = item('boxC', { type: 'box', in: 'boxB' });
    expect(plan(boxA, [boxB, boxC]).patch).toEqual({});
  });

  it('carries over a pile chosen on a merged record, but not an undecided one', () => {
    const decided = { id: 's1', pile: 'boat', doneAt: null };
    expect(plan(item('a'), [item('b', { sort: { id: 's1', pile: 'undecided', doneAt: null } }), item('c', { sort: decided })]).patch).toEqual({ sort: decided });
    expect(plan(item('a', { sort: { id: 's1', pile: 'sell', doneAt: null } }), [item('c', { sort: decided })]).patch).toEqual({});
    expect(plan(item('a', { sort: { id: 's1', pile: 'undecided', doneAt: null } }), [item('c', { sort: decided })]).patch).toEqual({ sort: decided });
  });

  it('told which sort is running, keeps a decision made in it over one left from an older sort', () => {
    const old = { id: 's0', pile: 'sell', doneAt: '2025-12-01T00:00:00Z' };
    const now = { id: 's1', pile: 'boat', doneAt: null };
    const ix = buildIndex(household());
    const run = (a: Item, b: Item, active?: string | null) => (mergePlan(ix, a, [b], {}, active) as MergePlan).patch;
    expect(run(item('a', { sort: old }), item('b', { sort: now }), 's1')).toEqual({ sort: now });
    expect(run(item('a', { sort: now }), item('b', { sort: old }), 's1')).toEqual({});
    expect(run(item('a'), item('b', { sort: old }), 's1')).toEqual({});
    expect(run(item('a', { sort: old }), item('b', { sort: now }), null)).toEqual({});
    // Not told: the survivor's own decision stays, as before.
    expect(run(item('a', { sort: old }), item('b', { sort: now }))).toEqual({});
  });

  it('puts the caller’s own changes on top, apart from the photos, the versions and the created date', () => {
    const a = item('a', { name: 'Kettle', createdAt: LATE });
    const b = item('b', { name: 'Blue kettle', notes: 'Lid is loose', createdAt: EARLY });
    const p = plan(a, [b], { patch: { name: 'Blue kettle', in: 'flat', id: 'x', rev: 9, v: 1, photos: ['zz'], stockPhotos: ['zz'], createdAt: LATE } as never });
    expect(p.patch).toEqual({ name: 'Blue kettle', in: 'flat', notes: 'Lid is loose', createdAt: EARLY });
    expect(p.notes).toContainEqual({ what: 'moved', from: 'Not placed yet', to: 'Flat' });
  });

  it('refuses a record merged into itself, or named twice', () => {
    const a = item('a');
    const b = item('b');
    const ix = buildIndex([a, b]);
    expect(mergePlan(ix, a, [a])).toMatchObject({ ok: false, why: 'records' });
    expect(mergePlan(ix, a, [b, b])).toMatchObject({ ok: false, why: 'records' });
    expect(mergePlan(ix, a, [])).toMatchObject({ ok: false, why: 'records' });
  });
});

describe('photos in a merge', () => {
  it('puts the survivor’s first, then each merged record’s in the order named, without repeats', () => {
    const a = item('a', { photos: ['a1', 'a2'], stockPhotos: ['a2'] });
    const b = item('b', { photos: ['b1', 'a1', 'b2'], stockPhotos: ['b2'] });
    const c = item('c', { photos: ['c1'] });
    const p = plan(a, [b, c]);
    expect(p.patch.photos).toEqual(['a1', 'a2', 'b1', 'b2', 'c1']);
    expect(p.patch.stockPhotos).toEqual(['a2', 'b2']);
    expect(p.dropped).toEqual([]);
  });

  it('keeps every photo of two records with three each', () => {
    const p = plan(item('a', { photos: ids('a', 3) }), [item('b', { photos: ids('b', 3) })]);
    expect(p.patch.photos).toEqual([...ids('a', 3), ...ids('b', 3)]);
  });

  it('leaves the photos out of the patch when nothing is added', () => {
    expect(plan(item('a', { photos: ['a1'], stockPhotos: ['a1'] }), [item('b', { photos: ['a1'] })]).patch).toEqual({});
    expect(plan(item('a'), [item('b')]).patch).toEqual({});
  });

  it('says which photos will not fit when there are more than a record holds, and plans nothing', () => {
    const a = item('a', { photos: ids('a', 6) });
    const b = item('b', { photos: ids('b', 6) });
    const r = mergePlan(buildIndex([a, b]), a, [b]);
    expect(MAX_PHOTOS).toBe(10);
    expect(r).toEqual({ ok: false, why: 'photos', photos: [...ids('a', 6), ...ids('b', 6)], over: ['b5', 'b6'] });
    expect(mergeWhy(r as never)).toBe('2 photos will not fit: a record holds 10. Say which 10 to keep.');
  });

  it('goes ahead once told which to keep, in the order given, and says which are left on no record', () => {
    const a = item('a', { photos: ids('a', 6), stockPhotos: ['a6'] });
    const b = item('b', { photos: ids('b', 6), stockPhotos: ['b1'] });
    const keep = ['b1', ...ids('a', 5), 'b2', 'b3', 'b4', 'b5'];
    const p = plan(a, [b], { photos: keep });
    expect(p.patch.photos).toEqual(keep);
    expect(p.patch.stockPhotos).toEqual(['b1']);
    expect(p.dropped).toEqual(['a6', 'b6']);
  });

  it('takes a choice of fewer photos even when all would fit', () => {
    const p = plan(item('a', { photos: ['a1', 'a2'] }), [item('b', { photos: ['b1'] })], { photos: ['b1'] });
    expect(p.patch.photos).toEqual(['b1']);
    expect(p.dropped).toEqual(['a1', 'a2']);
  });

  it('refuses a choice that names a photo none of them has, a photo twice, or too many', () => {
    const a = item('a', { photos: ids('a', 6) });
    const b = item('b', { photos: ids('b', 6) });
    const ix = buildIndex([a, b]);
    expect(mergePlan(ix, a, [b], { photos: ['a1', 'nope'] })).toMatchObject({ ok: false, why: 'pick', over: ['nope'] });
    expect(mergePlan(ix, a, [b], { photos: ['a1', 'a1'] })).toMatchObject({ ok: false, why: 'pick', over: ['a1'] });
    expect(mergePlan(ix, a, [b], { photos: [...ids('a', 6), ...ids('b', 5)] })).toMatchObject({ ok: false, why: 'pick', over: ['b5'] });
  });
});
