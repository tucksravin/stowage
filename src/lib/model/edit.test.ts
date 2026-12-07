import { describe, expect, it } from 'vitest';
import { bumpQty, clashes, diff, draftOf, lastUsedChoices, mayHold, newItemBody, similar, split, statusChoice, type AddForm } from './edit';
import { household, item } from './fixtures';
import { buildIndex } from './tree';

const ix = buildIndex(household());
const get = (id: string) => ix.byId.get(id)!;
const NOW = new Date(2026, 2, 4, 15, 30);

describe('the editor saves only what changed', () => {
  it('gives an empty patch when nothing was touched, for every record', () => {
    for (const it_ of ix.items) {
      const d = diff(ix, it_, draftOf(ix, it_), NOW);
      expect(d.patch, it_.id).toEqual({});
      expect(d.logs, it_.id).toEqual([]);
    }
  });

  it('does not write a weight mark onto a record that never had one', () => {
    const d = diff(ix, get('kettle'), draftOf(ix, get('kettle')), NOW);
    expect('weightIs' in d.patch).toBe(false);
  });

  it('patches one changed field and nothing else', () => {
    const d = diff(ix, get('coat'), { ...draftOf(ix, get('coat')), notes: ' moth hole in the cuff ' }, NOW);
    expect(d.patch).toEqual({ notes: 'moth hole in the cuff' });
  });

  it('keeps the old name when the name is emptied', () => {
    expect(diff(ix, get('coat'), { ...draftOf(ix, get('coat')), name: '  ' }, NOW).patch).toEqual({});
  });

  it('clears a field with null', () => {
    const d = diff(ix, get('coat'), { ...draftOf(ix, get('coat')), resaleUsd: null, category: '' }, NOW);
    expect(d.patch).toEqual({ resaleUsd: null, category: null });
  });

  it('logs a count change, and reads an emptied count as one', () => {
    const d = diff(ix, get('scarf'), { ...draftOf(ix, get('scarf')), qty: null }, NOW);
    expect(d.patch).toEqual({ qty: 1 });
    expect(d.logs).toEqual([{ what: 'qty', from: '3', to: '1' }]);
  });

  it('stores "each" as no unit', () => {
    const d = diff(ix, get('scarf'), { ...draftOf(ix, get('scarf')), unit: 'each' }, NOW);
    expect(d.patch).toEqual({});
    const m = diff(ix, get('scarf'), { ...draftOf(ix, get('scarf')), unit: 'pairs' }, NOW);
    expect(m.patch).toEqual({ unit: 'pairs' });
  });

  it('marks a new weight a guess unless it was weighed, and drops the mark with the weight', () => {
    const a = diff(ix, get('boots'), { ...draftOf(ix, get('boots')), unitWeightLb: 3 }, NOW);
    expect(a.patch).toEqual({ unitWeightLb: 3, weightIs: 'guess' });
    const b = diff(ix, get('boots'), { ...draftOf(ix, get('boots')), unitWeightLb: 3, weighed: true }, NOW);
    expect(b.patch).toEqual({ unitWeightLb: 3, weightIs: 'weighed' });
    const c = diff(ix, get('coat'), { ...draftOf(ix, get('coat')), unitWeightLb: null }, NOW);
    expect(c.patch).toEqual({ unitWeightLb: null, weightIs: null });
  });

  it('moves a thing and logs from where to where', () => {
    const d = diff(ix, get('kettle'), { ...draftOf(ix, get('kettle')), in: 'box1' }, NOW);
    expect(d.patch).toEqual({ in: 'box1' });
    expect(d.logs).toEqual([{ what: 'moved', from: 'Flat', to: 'Flat › Hall cupboard › B-01 · Winter clothes' }]);
    const out = diff(ix, get('kettle'), { ...draftOf(ix, get('kettle')), in: null }, NOW);
    expect(out.logs[0]).toMatchObject({ to: 'Not placed yet' });
  });

  it('will not put a place inside itself or inside what it holds', () => {
    expect(diff(ix, get('flat'), { ...draftOf(ix, get('flat')), in: 'box1' }, NOW).patch).toEqual({});
    expect(diff(ix, get('flat'), { ...draftOf(ix, get('flat')), in: 'flat' }, NOW).patch).toEqual({});
    expect(mayHold(ix, get('flat'), get('cupboard'))).toBe(false);
    expect(mayHold(ix, get('cupboard'), get('boat'))).toBe(true);
    expect(mayHold(ix, null, get('coat'))).toBe(false);
  });

  it('edits a box’s label, travel and packed weight', () => {
    const d = diff(ix, get('box1'), { ...draftOf(ix, get('box1')), label: 'B-09', goesBy: 'bag', packedWeightLb: 31 }, NOW);
    expect(d.patch).toEqual({ label: 'B-09', goesBy: 'bag', packedWeightLb: 31 });
  });

  it('never writes thing-only fields onto a box', () => {
    const d = diff(ix, get('box1'), { ...draftOf(ix, get('box1')), qty: 4, status: 'sold', category: 'clothes' }, NOW);
    expect(d.patch).toEqual({});
  });
});

describe('status in the editor', () => {
  it('shows how a gone thing went', () => {
    expect(statusChoice(get('chair'))).toBe('sold');
    expect(statusChoice(get('drill'))).toBe('lent');
    expect(statusChoice(get('coat'))).toBe('have');
  });

  it('sold: sets the day, the price and to whom', () => {
    const d = diff(ix, get('coat'), { ...draftOf(ix, get('coat')), status: 'sold', priceUsd: 45, to: 'a colleague' }, NOW);
    expect(d.patch).toEqual({ status: 'gone', gone: { how: 'sold', on: '2026-03-04', priceUsd: 45, to: 'a colleague' } });
    expect(d.logs).toEqual([{ what: 'gone', from: 'have', to: 'sold' }]);
  });

  it('lent: is its own status, with no price', () => {
    const d = diff(ix, get('coat'), { ...draftOf(ix, get('coat')), status: 'lent', priceUsd: 45, to: 'a friend' }, NOW);
    expect(d.patch).toEqual({ status: 'lent', gone: { how: 'lent', on: '2026-03-04', priceUsd: null, to: 'a friend' } });
    expect(d.logs[0]!.what).toBe('lent');
  });

  it('keeps the day when only the price is corrected, and logs nothing', () => {
    const d = diff(ix, get('chair'), { ...draftOf(ix, get('chair')), priceUsd: 20 }, NOW);
    expect(d.patch).toEqual({ status: 'gone', gone: { how: 'sold', on: '2025-12-20', priceUsd: 20, to: null } });
    expect(d.logs).toEqual([]);
  });

  it('back: clears how it went', () => {
    const d = diff(ix, get('drill'), { ...draftOf(ix, get('drill')), status: 'have' }, NOW);
    expect(d.patch).toEqual({ status: 'have', gone: null });
    expect(d.logs).toEqual([{ what: 'back', from: 'lent', to: 'have' }]);
  });
});

describe('photos in the editor', () => {
  const withPhotos = item('p', { photos: ['a', 'b', 'c'], stockPhotos: ['a'] });
  const px = buildIndex([withPhotos]);

  it('says which photos were dropped, and drops them from the product pictures too', () => {
    const d = diff(px, withPhotos, { ...draftOf(px, withPhotos), photos: ['b', 'c'] }, NOW);
    expect(d.patch).toEqual({ photos: ['b', 'c'], stockPhotos: [] });
    expect(d.removedPhotos).toEqual(['a']);
  });

  it('keeps at most ten', () => {
    const twelve = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];
    const d = diff(px, withPhotos, { ...draftOf(px, withPhotos), photos: twelve }, NOW);
    expect(d.patch.photos).toEqual(twelve.slice(0, 10));
  });
});

describe('counts', () => {
  it('goes up and down and stops at zero', () => {
    expect(bumpQty(get('fuses'), -1)).toEqual({ patch: { qty: 11 }, log: { what: 'qty', from: '12', to: '11' } });
    expect(bumpQty(item('a', { qty: 0.5 }), -1)?.patch).toEqual({ qty: 0 });
    expect(bumpQty(item('a', { qty: 0 }), -1)).toBeNull();
    expect(bumpQty(item('a', { qty: 0.1 }), 0.2)?.patch).toEqual({ qty: 0.3 });
  });
});

describe('splitting a count', () => {
  it('moves part of it to a new record and leaves the rest', () => {
    const s = split(ix, get('fuses'), 5, 'boat')!;
    expect(s.patch).toEqual({ qty: 7 });
    expect(s.copy).toMatchObject({ name: '10 A fuses', type: 'part', qty: 5, in: 'boat', category: 'hardware' });
    expect(s.log).toEqual({ what: 'split', from: '12', to: '7', note: '5 to Boat' });
  });

  it('does not carry the id, the version, the dates or the photos across', () => {
    const src = item('p', { qty: 4, rev: 9, photos: ['a'], stockPhotos: ['a'] });
    const s = split(buildIndex([src]), src, 1, null)!;
    for (const k of ['id', 'rev', 'photos', 'stockPhotos', 'createdAt', 'updatedAt']) expect(k in s.copy, k).toBe(false);
    expect(s.copy.in).toBeNull();
    expect(s.log.note).toBe('1 to Not placed yet');
  });

  it('refuses nothing, all of it, more than all of it, boxes and things that are gone', () => {
    expect(split(ix, get('fuses'), 0, null)).toBeNull();
    expect(split(ix, get('fuses'), 12, null)).toBeNull();
    expect(split(ix, get('fuses'), 13, null)).toBeNull();
    expect(split(ix, get('box1'), 1, null)).toBeNull();
    expect(split(ix, { ...get('chair'), qty: 4 }, 1, null)).toBeNull();
  });
});

describe('names that look alike', () => {
  it('matches on a shared word of four letters or more', () => {
    expect(similar(ix, 'wool socks').map((i) => i.id)).toEqual(['coat']);
    expect(similar(ix, 'USB lamp')).toHaveLength(1);
    expect(similar(ix, 'a pen')).toEqual([]);
  });

  it('leaves out boxes and things that are gone, and keeps lent ones', () => {
    expect(similar(ix, 'winter clothes')).toEqual([]);
    expect(similar(ix, 'folding table')).toEqual([]);
    expect(similar(ix, 'cordless driver').map((i) => i.id)).toEqual(['drill']);
  });
});

describe('a refused write', () => {
  const read = item('a', { qty: 2, notes: 'x', rev: 1 });
  it('can go again when someone else changed other fields', () => {
    expect(clashes(read, { ...read, notes: 'y', rev: 2 }, { qty: 3 })).toEqual([]);
  });
  it('cannot when they changed the same field', () => {
    expect(clashes(read, { ...read, qty: 5, rev: 2 }, { qty: 3, notes: 'z' })).toEqual(['qty']);
  });
  it('compares whole values, and treats absent and null alike', () => {
    const g = { how: 'sold' as const, on: '2026-01-01', priceUsd: 5, to: null };
    expect(clashes({ ...read, gone: g }, { ...read, gone: { ...g } }, { gone: null })).toEqual([]);
    expect(clashes(read, { ...read, spot: null }, { spot: 'top shelf' })).toEqual([]);
  });
});

describe('the add form', () => {
  const blank: AddForm = {
    type: 'thing', name: ' Road atlas ', where: 'flat', kind: '', label: '', goesBy: '', qty: null, unit: '', weightLb: null,
    weighed: false, resaleUsd: null, replaceUsd: null, lastUsed: '', rebuy: null, untilMove: false, notes: '',
  };

  it('writes only what was given, and one of it by default', () => {
    expect(newItemBody(ix, blank, 'B-02')).toEqual({ v: 2, name: 'Road atlas', type: 'thing', in: 'flat', status: 'have', qty: 1 });
  });

  it('writes the facts that were filled in', () => {
    const b = newItemBody(ix, { ...blank, kind: 'books', qty: 0, unit: 'each', weightLb: 1.2, resaleUsd: 0, rebuy: false, untilMove: true, lastUsed: '2026', notes: ' 2019 edition ' }, '');
    expect(b).toEqual({
      v: 2, name: 'Road atlas', type: 'thing', in: 'flat', status: 'have', category: 'books', qty: 0, unitWeightLb: 1.2,
      weightIs: 'guess', resaleUsd: 0, rebuy: false, untilMove: true, lastUsed: '2026', notes: '2019 edition',
    });
  });

  it('gives a box its label, typed or suggested, and no count', () => {
    expect(newItemBody(ix, { ...blank, type: 'box', name: 'Books', qty: 3, kind: 'books' }, 'B-02')).toEqual({
      v: 2, name: 'Books', type: 'box', in: 'flat', status: 'have', label: 'B-02',
    });
    expect(newItemBody(ix, { ...blank, type: 'box', label: ' K-1 ', goesBy: 'post' }, 'B-02')).toMatchObject({ label: 'K-1', goesBy: 'post' });
  });

  it('will not place anything inside a thing or a record that is not there', () => {
    expect(newItemBody(ix, { ...blank, where: 'kettle' }, '').in).toBeNull();
    expect(newItemBody(ix, { ...blank, where: 'nope' }, '').in).toBeNull();
  });

  it('joins the running sort when given a pile', () => {
    expect(newItemBody(ix, { ...blank, sortId: 's1', pile: 'sell' }, '').sort).toEqual({ id: 's1', pile: 'sell', doneAt: null });
    expect('sort' in newItemBody(ix, { ...blank, sortId: null, pile: 'sell' }, '')).toBe(false);
  });

  it('offers last-used choices for the year, and keeps an older saved value', () => {
    expect(lastUsedChoices(2026).map(([v]) => v)).toEqual(['', '2026', '2025', '2024', '<2024', 'never']);
    expect(lastUsedChoices(2028, '<2024').at(-1)).toEqual(['<2024', 'Before 2024']);
  });
});
