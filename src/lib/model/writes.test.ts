import { describe, expect, it } from 'vitest';
import type { Item, NewItem } from './types';
import { applyWrite, applyWrites, checkOp, emptyDoc, type Doc, type WriteOp } from './writes';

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

describe('checkOp', () => {
  const good: WriteOp[] = [
    { op: 'addItem', id: 'a_1-B', body: thing('Kettle') },
    { op: 'patchItem', id: 'a', patch: {}, rev: 2 },
    { op: 'deleteItem', id: 'a' },
    { op: 'addSort', sort: { id: 's', name: 'Spring', startedAt: NOW } },
    { op: 'patchSort', id: 's', patch: { name: 'x' } },
    { op: 'patchSettings', patch: {}, rev: 0 },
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
  ];
  it.each(bad)('refuses %s', (_why, op) => expect(checkOp(op)).toBeTruthy());

  it('lets an item through the wire and back unchanged', () => {
    const { record } = must(emptyDoc(), { op: 'addItem', id: 'a', body: thing('Kettle') });
    expect(JSON.parse(JSON.stringify(record)) as Item).toEqual(record);
  });
});
