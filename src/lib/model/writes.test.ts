import { describe, expect, it } from 'vitest';
import type { Item, NewItem } from './types';
import { applyWrite, applyWrites, checkLogRow, checkOp, emptyDoc, type Doc, type WriteOp } from './writes';

const NOW = '2026-03-01T10:00:00.000Z';
const LATER = '2026-03-02T10:00:00.000Z';
const thing = (name: string, over: Partial<NewItem> = {}): NewItem => ({ v: 2, name, type: 'thing', in: null, status: 'have', ...over });

function must(doc: Doc, op: WriteOp, now = NOW): { doc: Doc; record: unknown } {
  const r = applyWrite(doc, op, now);
  if (!r.ok) throw new Error('refused: ' + r.code);
  return r;
}

describe('applyWrite', () => {
  it('adds an item at version 1 with both dates, and leaves the old doc alone', () => {
    const before = emptyDoc();
    const { doc, record } = must(before, { op: 'addItem', id: 'a', body: thing('Kettle') });
    expect(record).toEqual({ v: 2, name: 'Kettle', type: 'thing', in: null, status: 'have', id: 'a', rev: 1, createdAt: NOW, updatedAt: NOW });
    expect(doc.items).toEqual([record]);
    expect(before).toEqual(emptyDoc());
  });

  it('keeps dates that came with a new item', () => {
    const { record } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle', { createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-02-01T00:00:00Z' }) });
    expect(record).toMatchObject({ createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-02-01T00:00:00Z' });
  });

  it('refuses to add over a record that is there', () => {
    const { doc } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle') });
    const r = applyWrite(doc, { op: 'addItem', id: 'a', body: thing('Other') }, NOW);
    expect(r).toMatchObject({ ok: false, code: 'conflict', collection: 'items', id: 'a', current: { name: 'Kettle' } });
  });

  it('patches named fields, raises the version and the changed date, and keeps the rest', () => {
    const { doc } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle', { notes: 'steel', qty: 2 }) });
    const { doc: next, record } = must(doc, { op: 'patchItem', id: 'a', patch: { qty: 3, notes: null } }, LATER);
    expect(record).toMatchObject({ name: 'Kettle', notes: null, qty: 3, rev: 2, createdAt: NOW, updatedAt: LATER });
    expect(next.items).toEqual([record]);
    expect(doc.items[0]!.qty).toBe(2);
  });

  it('skips undefined, and never lets a patch change the id, the version or the shape version', () => {
    const { doc } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle', { qty: 2 }) });
    const { record } = must(doc, { op: 'patchItem', id: 'a', patch: { id: 'x', rev: 99, v: 1, qty: undefined, name: 'Pot' } as never });
    expect(record).toMatchObject({ id: 'a', rev: 2, v: 2, qty: 2, name: 'Pot' });
  });

  it('refuses a pinned write that is behind and hands back what is there', () => {
    const { doc } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle') });
    const { doc: two } = must(doc, { op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 });
    const r = applyWrite(two, { op: 'patchItem', id: 'a', patch: { qty: 5 }, rev: 1 }, NOW);
    expect(r).toMatchObject({ ok: false, code: 'conflict', current: { qty: 2, rev: 2 } });
  });

  it('calls an unpinned patch to a missing record not found, and a pinned one a conflict with nothing there', () => {
    expect(applyWrite(emptyDoc(), { op: 'patchItem', id: 'nope', patch: { qty: 1 } }, NOW)).toMatchObject({ ok: false, code: 'not_found' });
    expect(applyWrite(emptyDoc(), { op: 'patchItem', id: 'nope', patch: { qty: 1 }, rev: 3 }, NOW)).toMatchObject({ ok: false, code: 'conflict', current: null });
  });

  it('deletes pinned or not; deleting what is not there is not an error', () => {
    const { doc } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle') });
    expect(applyWrite(doc, { op: 'deleteItem', id: 'a', rev: 9 }, NOW)).toMatchObject({ ok: false, code: 'conflict' });
    const { doc: gone } = must(doc, { op: 'deleteItem', id: 'a', rev: 1 });
    expect(gone.items).toEqual([]);
    expect(must(gone, { op: 'deleteItem', id: 'a' }).doc.items).toEqual([]);
  });

  it('keeps sorts with versions', () => {
    const { doc, record } = must(emptyDoc(), { op: 'addSort', sort: { id: 's1', name: 'Spring', startedAt: NOW } });
    expect(record).toEqual({ id: 's1', name: 'Spring', startedAt: NOW, rev: 1 });
    expect(applyWrite(doc, { op: 'addSort', sort: { id: 's1', name: 'x', startedAt: NOW } }, NOW)).toMatchObject({ ok: false, code: 'conflict' });
    expect(must(doc, { op: 'patchSort', id: 's1', patch: { finishedAt: LATER }, rev: 1 }).record).toMatchObject({ name: 'Spring', finishedAt: LATER, rev: 2 });
    expect(applyWrite(doc, { op: 'patchSort', id: 's1', patch: { name: 'x' }, rev: 4 }, NOW)).toMatchObject({ ok: false, code: 'conflict' });
    expect(applyWrite(doc, { op: 'patchSort', id: 'nope', patch: { name: 'x' } }, NOW)).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('keeps the settings with a version that starts at nothing', () => {
    const { doc, record } = must(emptyDoc(), { op: 'patchSettings', patch: { activeSort: 's1' } });
    expect(record).toEqual({ activeSort: 's1', rev: 1 });
    expect(applyWrite(doc, { op: 'patchSettings', patch: { activeSort: null }, rev: 0 }, NOW)).toMatchObject({ ok: false, code: 'conflict', collection: 'settings' });
    expect(must(doc, { op: 'patchSettings', patch: { kinds: [{ id: 'a', label: 'Art' }] }, rev: 1 }).record).toEqual({ activeSort: 's1', kinds: [{ id: 'a', label: 'Art' }], rev: 2 });
  });
});

describe('applyWrites', () => {
  it('applies several in order and hands back each record', () => {
    const r = applyWrites(emptyDoc(), [
      { op: 'addItem', id: 'a', body: thing('Kettle') },
      { op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 },
      { op: 'deleteItem', id: 'zzz' },
    ], NOW);
    if (!r.ok) throw new Error('refused');
    expect(r.records).toEqual([expect.objectContaining({ rev: 1 }), expect.objectContaining({ rev: 2, qty: 2 }), null]);
    expect(r.doc.items).toHaveLength(1);
  });

  it('is all or nothing: one refusal refuses the lot and says which', () => {
    const r = applyWrites(emptyDoc(), [
      { op: 'addItem', id: 'a', body: thing('Kettle') },
      { op: 'patchItem', id: 'b', patch: { qty: 2 } },
    ], NOW);
    expect(r).toMatchObject({ ok: false, code: 'not_found', at: 1 });
  });
});

describe('a merge in a batch', () => {
  const EARLY = '2025-06-01T08:00:00.000Z';
  const ids = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, k) => `${prefix}${k + 1}`);
  /** A shelf, a kettle on it listed twice, and a lamp. Every record is at version 1. */
  function home(over: Partial<NewItem> = {}, overB: Partial<NewItem> = {}): Doc {
    const r = applyWrites(emptyDoc(), [
      { op: 'addItem', id: 'shelf', body: thing('Shelf', { type: 'place' }) },
      { op: 'addItem', id: 'a', body: thing('Kettle', { in: 'shelf', ...over }) },
      { op: 'addItem', id: 'b', body: thing('Blue kettle', { createdAt: EARLY, ...overB }) },
      { op: 'addItem', id: 'lamp', body: thing('Lamp') },
    ], NOW);
    if (!r.ok) throw new Error('refused');
    return r.doc;
  }
  const mergeAB: WriteOp = { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }] };

  it('is one change: the survivor is patched, the others go, and the history rows come back with it', () => {
    const before = home({}, { replaceUsd: 30 });
    const r = applyWrite(before, mergeAB, LATER);
    if (!r.ok) throw new Error('refused');
    expect(r.record).toMatchObject({ id: 'a', name: 'Kettle', replaceUsd: 30, rev: 2, createdAt: EARLY, updatedAt: LATER });
    expect(r.doc.items.map((i) => i.id)).toEqual(['shelf', 'a', 'lamp']);
    expect(r.log).toEqual([{ itemId: 'a', name: 'Kettle', what: 'merged', from: 'b', note: 'Blue kettle' }]);
    expect(before.items).toHaveLength(4);
  });

  it('names the history rows after the survivor as it is afterwards', () => {
    const r = applyWrite(home(), { ...mergeAB, patch: { name: 'Blue kettle', qty: 2 } } as WriteOp, LATER);
    if (!r.ok) throw new Error('refused');
    expect(r.log).toEqual([
      { itemId: 'a', name: 'Blue kettle', what: 'merged', from: 'b', note: 'Blue kettle' },
      { itemId: 'a', name: 'Blue kettle', what: 'qty', from: '1', to: '2' },
    ]);
  });

  it('is refused when the survivor or any merged record has changed, or has gone', () => {
    const { doc } = must(home(), { op: 'patchItem', id: 'b', patch: { notes: 'from the phone' } });
    expect(applyWrite(doc, mergeAB, LATER)).toMatchObject({ ok: false, code: 'conflict', id: 'b', current: { rev: 2 } });
    const { doc: two } = must(home(), { op: 'patchItem', id: 'a', patch: { qty: 2 } });
    expect(applyWrite(two, mergeAB, LATER)).toMatchObject({ ok: false, code: 'conflict', id: 'a', current: { rev: 2 } });
    const { doc: gone } = must(home(), { op: 'deleteItem', id: 'b' });
    expect(applyWrite(gone, mergeAB, LATER)).toMatchObject({ ok: false, code: 'conflict', id: 'b', current: null });
  });

  it('is refused without a version for every record', () => {
    const bare = { op: 'mergeItems', id: 'a', from: [{ id: 'b' }] } as unknown as WriteOp;
    expect(applyWrite(home(), bare, LATER)).toMatchObject({ ok: false, code: 'conflict' });
  });

  it('refuses the whole batch when a merged record has changed, and hands back no history', () => {
    const { doc } = must(home(), { op: 'patchItem', id: 'b', patch: { notes: 'from the phone' } });
    const r = applyWrites(doc, [{ op: 'patchItem', id: 'lamp', patch: { qty: 2 }, rev: 1 }, mergeAB], LATER);
    expect(r).toMatchObject({ ok: false, code: 'conflict', id: 'b', at: 1 });
    expect('log' in r).toBe(false);
    expect(doc.items.find((i) => i.id === 'lamp')).toMatchObject({ rev: 1 });
  });

  it('says which photos will not fit and changes nothing, until it is told which to keep', () => {
    const doc = home({ photos: ids('a', 6) }, { photos: ids('b', 6) });
    const r = applyWrites(doc, [mergeAB], LATER);
    expect(r).toMatchObject({ ok: false, code: 'cannot_merge', collection: 'items', id: 'a', why: 'photos', over: ['b5', 'b6'], at: 0 });
    expect((r as { photos: string[] }).photos).toHaveLength(12);
    const keep = [...ids('a', 5), ...ids('b', 5)];
    const { record } = must(doc, { ...mergeAB, photos: keep } as WriteOp);
    expect(record).toMatchObject({ photos: keep });
    expect(applyWrite(doc, { ...mergeAB, photos: ['nope'] } as WriteOp, LATER)).toMatchObject({ ok: false, code: 'cannot_merge', why: 'pick' });
  });

  it('refuses to merge away a record that still holds things, and says which', () => {
    const { doc } = must(home(), { op: 'addItem', id: 'rack', body: thing('Rack', { type: 'place' }) });
    const { doc: two } = must(doc, { op: 'patchItem', id: 'lamp', patch: { in: 'rack' } });
    const merge: WriteOp = { op: 'mergeItems', id: 'shelf', rev: 1, from: [{ id: 'rack', rev: 1 }] };
    expect(applyWrite(two, merge, LATER)).toMatchObject({ ok: false, code: 'cannot_merge', id: 'rack', why: 'holds' });
    // Moved first, in the same batch, it goes through.
    const r = applyWrites(two, [{ op: 'patchItem', id: 'lamp', patch: { in: 'shelf' }, rev: 2 }, merge], LATER);
    expect(r.ok && r.doc.items.map((i) => i.id).sort()).toEqual(['a', 'b', 'lamp', 'shelf']);
  });

  it('refuses to leave the survivor inside a record that is going', () => {
    const merge: WriteOp = { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], patch: { in: 'b' } };
    expect(applyWrite(home(), merge, LATER)).toMatchObject({ ok: false, code: 'cannot_merge', id: 'b', why: 'holds' });
  });

  it('refuses to merge away the place that stands for somewhere things are going', () => {
    const { doc } = must(home(), { op: 'addItem', id: 'rack', body: thing('Rack', { type: 'place' }) });
    const { doc: two } = must(doc, { op: 'patchSettings', patch: { destinations: [{ id: 'd1', name: 'Rack', placeId: 'rack', done: 'loaded' }] } });
    const merge: WriteOp = { op: 'mergeItems', id: 'shelf', rev: 1, from: [{ id: 'rack', rev: 1 }] };
    expect(applyWrite(two, merge, LATER)).toMatchObject({ ok: false, code: 'cannot_merge', id: 'rack', why: 'destination' });
  });

  it('keeps a decision made in the running sort over one the survivor has left from an older sort', () => {
    const old = { id: 's0', pile: 'sell', doneAt: null };
    const cur = { id: 's1', pile: 'boat', doneAt: null };
    const { doc } = must(home({ sort: old }, { sort: cur }), { op: 'patchSettings', patch: { activeSort: 's1' } });
    expect(must(doc, mergeAB).record).toMatchObject({ sort: cur });
  });

  it('merges a record whose notes an earlier change left as something other than text', () => {
    const { doc } = must(home(), { op: 'patchItem', id: 'b', patch: { notes: 5 as never } });
    expect(must(doc, { ...mergeAB, from: [{ id: 'b', rev: 2 }] } as WriteOp).record).toMatchObject({ id: 'a', rev: 2 });
  });

  it('hands back the history rows of every merge in a batch, in order', () => {
    const r = applyWrites(home(), [mergeAB, { op: 'mergeItems', id: 'a', rev: 2, from: [{ id: 'lamp', rev: 1 }] }], LATER);
    if (!r.ok) throw new Error('refused');
    expect(r.log.map((l) => [l.itemId, l.what, l.from])).toEqual([['a', 'merged', 'b'], ['a', 'merged', 'lamp']]);
    expect(r.doc.items.map((i) => i.id)).toEqual(['shelf', 'a']);
  });
});

describe('checkOp', () => {
  const good: WriteOp[] = [
    { op: 'addItem', id: 'a_1-B', body: thing('Kettle') },
    { op: 'patchItem', id: 'a', patch: {}, rev: 2 },
    { op: 'deleteItem', id: 'a' },
    { op: 'addSort', sort: { id: 's', name: 'Spring', startedAt: NOW } },
    { op: 'patchSort', id: 's', patch: { name: 'x' } },
    { op: 'patchSettings', patch: {}, rev: 0 },
    { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 0 }], patch: { name: 'Kettle', qty: 2 }, photos: ['p1', 'p2'] },
  ];
  it.each(good)('passes a well-formed $op', (op) => expect(checkOp(op)).toBeNull());

  const bad: [string, unknown][] = [
    ['not an object', 'addItem'],
    ['an unknown op', { op: 'dropEverything' }],
    ['an id with a slash', { op: 'deleteItem', id: 'a/b' }],
    ['an empty id', { op: 'deleteItem', id: '' }],
    ['a very long id', { op: 'deleteItem', id: 'a'.repeat(65) }],
    ['a version that is not a whole number', { op: 'deleteItem', id: 'a', rev: 1.5 }],
    ['an item with no name', { op: 'addItem', id: 'a', body: { ...thing('x'), name: '' } }],
    ['an item of an unknown type', { op: 'addItem', id: 'a', body: { ...thing('x'), type: 'idea' } }],
    ['an item with an unknown status', { op: 'addItem', id: 'a', body: { ...thing('x'), status: 'maybe' } }],
    ['a patch that is a list', { op: 'patchItem', id: 'a', patch: [] }],
    ['a patch that empties the name', { op: 'patchItem', id: 'a', patch: { name: ' ' } }],
    ['a sort with no id', { op: 'addSort', sort: { name: 'Spring', startedAt: NOW } }],
    ['settings with no patch', { op: 'patchSettings' }],
    ['a merge with no version for the survivor', { op: 'mergeItems', id: 'a', from: [{ id: 'b', rev: 1 }] }],
    ['a merge with no version for a merged record', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b' }] }],
    ['a merge of nothing', { op: 'mergeItems', id: 'a', rev: 1, from: [] }],
    ['a merge of a record into itself', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'a', rev: 1 }] }],
    ['a merge that names a record twice', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }, { id: 'b', rev: 1 }] }],
    ['a merge whose patch carries photos', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], patch: { photos: ['p1'] } }],
    ['a merge whose patch sets the created date', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], patch: { createdAt: NOW } }],
    ['a merge whose patch empties the name', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], patch: { name: '' } }],
    ['a merge that keeps eleven photos', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], photos: Array.from({ length: 11 }, (_, n) => 'p' + n) }],
    ['a merge that keeps a photo twice', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], photos: ['p1', 'p1'] }],
    ['a merge whose photos are not ids', { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }], photos: ['../doc'] }],
  ];
  it.each(bad)('refuses %s', (_why, op) => expect(checkOp(op)).toBeTruthy());

  it('lets an item through the wire and back unchanged', () => {
    const { record } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle') });
    expect(JSON.parse(JSON.stringify(record)) as Item).toEqual(record);
  });
});

describe('checkLogRow', () => {
  it('passes a row with what it needs, with or without an id and a time', () => {
    expect(checkLogRow({ itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat' })).toBeNull();
    expect(checkLogRow({ id: 'l1', itemId: 'a', name: 'Kettle', what: 'qty', at: NOW, sortId: 's1', note: 'x' })).toBeNull();
  });

  const bad: [string, unknown][] = [
    ['a list', []],
    ['a row with no item', { name: 'Kettle', what: 'moved' }],
    ['a row with no name', { itemId: 'a', what: 'moved' }],
    ['a row that does not say what happened', { itemId: 'a', name: 'Kettle', what: '' }],
    ['an id with a slash', { id: '../doc', itemId: 'a', name: 'Kettle', what: 'moved' }],
    ['a time that is not text', { itemId: 'a', name: 'Kettle', what: 'moved', at: 5 }],
    ['a note that is not text', { itemId: 'a', name: 'Kettle', what: 'moved', note: { a: 1 } }],
  ];
  it.each(bad)('refuses %s', (_why, row) => expect(checkLogRow(row)).toBeTruthy());
});
