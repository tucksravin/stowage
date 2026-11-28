import { describe, expect, it } from 'vitest';
import { household, item } from './fixtures';
import {
  buildIndex, chain, cname, containers, fullPath, loadOf, nearestBox, NOT_PLACED, pathText, present, qtyOf, rootId,
  sumLoose, tally, under, weightOf, weightText,
} from './tree';

const ix = buildIndex(household());
const get = (id: string) => ix.byId.get(id)!;

describe('the chain', () => {
  it('follows `in` upward, outermost first', () => {
    expect(chain(ix, get('coat')).map((i) => i.id)).toEqual(['flat', 'cupboard', 'box1']);
    expect(chain(ix, get('flat'))).toEqual([]);
  });

  it('writes a path with box labels in front of box names', () => {
    expect(pathText(ix, get('coat'))).toBe('Flat › Hall cupboard › B-01 · Winter clothes');
    expect(fullPath(ix, get('box1'))).toBe('Flat › Hall cupboard › B-01 · Winter clothes');
    expect(cname(item('b', { type: 'box', name: 'Odds' }))).toBe('Odds');
  });

  it('says a thing with no place is not placed', () => {
    expect(pathText(ix, get('lamp'))).toBe(NOT_PLACED);
  });

  it('treats a parent that is not on the list as no place', () => {
    const x = buildIndex([item('a', { in: 'missing' })]);
    expect(pathText(x, x.byId.get('a')!)).toBe(NOT_PLACED);
    expect(x.kids.get('')?.map((i) => i.id)).toEqual(['a']);
  });

  it('stops at a loop instead of running for ever', () => {
    const x = buildIndex([
      item('a', { type: 'place', in: 'b' }),
      item('b', { type: 'place', in: 'a' }),
      item('t', { in: 'a' }),
      item('self', { type: 'place', in: 'self' }),
    ]);
    expect(chain(x, x.byId.get('t')!).map((i) => i.id)).toEqual(['b', 'a']);
    expect(chain(x, x.byId.get('a')!).map((i) => i.id)).toEqual(['b']);
    expect(chain(x, x.byId.get('self')!)).toEqual([]);
    expect(tally(x, 'a').things).toBe(1);
    expect(tally(x, 'self').things).toBe(0);
  });

  it('knows what is under what', () => {
    expect(under(ix, get('coat'), 'flat')).toBe(true);
    expect(under(ix, get('coat'), 'box1')).toBe(true);
    expect(under(ix, get('coat'), 'boat')).toBe(false);
    expect(under(ix, get('flat'), 'flat')).toBe(false);
    expect(rootId(ix, get('coat'))).toBe('flat');
    expect(rootId(ix, get('flat'))).toBe('flat');
    expect(nearestBox(ix, get('coat'))?.id).toBe('box1');
    expect(nearestBox(ix, get('kettle'))).toBeNull();
  });

  it('lists boxes and places in path order', () => {
    expect(containers(ix).map((c) => c.id)).toEqual(['boat', 'flat', 'cupboard', 'box1', 'unit', 'box2']);
  });
});

describe('counts', () => {
  it('reads an absent or bad count as one, and keeps zero', () => {
    expect(qtyOf(item('a'))).toBe(1);
    expect(qtyOf(item('a', { qty: 0 }))).toBe(0);
    expect(qtyOf(item('a', { qty: -2 }))).toBe(1);
    expect(qtyOf(item('a', { qty: 2.5 }))).toBe(2.5);
    expect(qtyOf(item('a', { qty: NaN }))).toBe(1);
  });

  it('counts lent and gone things as not here', () => {
    expect(present(get('drill'))).toBe(false);
    expect(present(get('chair'))).toBe(false);
    expect(present(get('coat'))).toBe(true);
  });
});

describe('weight', () => {
  it('is weight of one times how many, and null when unknown', () => {
    expect(loadOf(get('scarf'))).toBe(1.5);
    expect(loadOf(get('boots'))).toBeNull();
    expect(loadOf(item('a', { qty: 0, unitWeightLb: 3 }))).toBe(0);
  });

  it('adds up a box: known pounds, and unweighed things counted apart', () => {
    expect(tally(ix, 'box1')).toEqual({ lb: 5.5, unknown: 1, things: 3 });
  });

  it('adds the empty box when the box sits inside something', () => {
    const t = tally(ix, 'cupboard');
    expect(t.lb).toBeCloseTo(7.62, 5);
    expect(t).toMatchObject({ unknown: 1, things: 4 });
  });

  it('leaves out lent and gone things', () => {
    const t = tally(ix, 'flat');
    expect(t.lb).toBeCloseTo(10.12, 5);
    expect(t).toMatchObject({ unknown: 1, things: 5 });
  });

  it('uses a packed weight in place of the contents, and does not call them unweighed', () => {
    expect(tally(ix, 'box2')).toEqual({ lb: 1.2, unknown: 1, things: 2 });
    expect(tally(ix, 'unit')).toEqual({ lb: 18, unknown: 0, things: 2 });
  });

  it('gives a container and its contents as one figure', () => {
    expect(weightOf(ix, get('box1'))).toEqual({ lb: 7.5, unknown: 1, things: 3 });
    expect(weightOf(ix, get('box2'))).toEqual({ lb: 18, unknown: 0, things: 2 });
    expect(weightOf(ix, get('boat'))).toEqual({ lb: 22, unknown: 0, things: 1 });
  });

  it('never shows an unweighed thing as zero', () => {
    expect(sumLoose([get('boots'), get('hub')])).toEqual({ lb: 0, unknown: 2 });
    expect(weightText({ lb: 0, unknown: 2 })).toBe('no weights yet');
    expect(weightText({ lb: 5.5, unknown: 1 })).toBe('5.5 lb, 1 unweighed');
    expect(weightText({ lb: 0, unknown: 0 })).toBe('0 lb');
    expect(weightText({ lb: 0.12, unknown: 0 })).toBe('0.12 lb');
  });

  it('does not count the same box twice when asked twice with one memo', () => {
    const memo = new Map();
    expect(tally(ix, 'flat', memo)).toBe(tally(ix, 'flat', memo));
  });
});
