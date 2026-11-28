import { describe, expect, it } from 'vitest';
import { importPlan, type Incoming } from './import';
import { DEFAULT_KINDS } from './kinds';
import { applyWrites, checkOp, emptyDoc } from './writes';

const at = '2026-01-05T10:00:00.000Z';
const incoming = (): Incoming => ({
  items: [
    { id: 'p-flat', v: 2, name: 'Flat', type: 'place', in: null, status: 'have', createdAt: at, updatedAt: at },
    { id: 'p-boat', v: 2, name: 'Boat', type: 'place', in: null, status: 'have', createdAt: at, updatedAt: at },
    { id: 'k1', v: 2, name: 'Kettle', type: 'thing', in: 'p-flat', status: 'have', category: 'kitchen', photos: ['old1', 'old2'], stockPhotos: ['old2'], sort: { id: 's1', pile: 'boat', doneAt: null }, createdAt: at, updatedAt: '2026-02-01T10:00:00.000Z' },
    { id: 'r1', v: 2, name: 'Spare anchor', type: 'thing', in: 'p-boat', status: 'have', category: 'boat', photos: ['lost'], createdAt: at, updatedAt: at },
    { id: 'x1', v: 2, name: 'Rope', type: 'part', in: 'gone-box', status: 'have', qty: 30, unit: 'm', category: 'boat', createdAt: at, updatedAt: at },
  ],
  sorts: [{ id: 's1', name: 'Moving aboard', startedAt: at }],
  settings: { activeSort: 's1' },
  log: [{ id: 'l1', itemId: 'k1', name: 'Kettle', at, what: 'decided', to: 'boat', sortId: 's1' }],
});
const opts = {
  photoIds: new Map([['old1', 'new1'], ['old2', 'new2']]),
  destinations: [{ id: 'boat', name: 'Boat', placeId: 'p-boat', limitLb: 800, fixedLb: 300, labelPrefix: 'B-', done: 'loaded' as const }],
};

describe('importPlan', () => {
  it('gives changes that the records take as they are, in one batch', () => {
    const plan = importPlan(incoming(), opts);
    for (const op of plan.ops) expect(checkOp(op)).toBeNull();
    const r = applyWrites(emptyDoc(), plan.ops, '2026-06-01T00:00:00.000Z');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.items).toHaveLength(5);
    expect(r.doc.sorts).toEqual([{ id: 's1', name: 'Moving aboard', startedAt: at, rev: 1 }]);
  });

  it('keeps ids, dates and the pile each thing was put in', () => {
    const plan = importPlan(incoming(), opts);
    const r = applyWrites(emptyDoc(), plan.ops, '2026-06-01T00:00:00.000Z');
    if (!r.ok) throw new Error('refused');
    const kettle = r.doc.items.find((i) => i.id === 'k1')!;
    expect(kettle).toMatchObject({ in: 'p-flat', createdAt: at, updatedAt: '2026-02-01T10:00:00.000Z', sort: { id: 's1', pile: 'boat', doneAt: null }, rev: 1 });
  });

  it('points photos at their new ids, and drops and reports the ones that did not come across', () => {
    const plan = importPlan(incoming(), opts);
    const body = (id: string) => plan.ops.flatMap((o) => (o.op === 'addItem' && o.id === id ? [o.body] : []))[0]!;
    expect(body('k1')).toMatchObject({ photos: ['new1', 'new2'], stockPhotos: ['new2'] });
    expect(body('r1').photos).toBeUndefined();
    expect(plan.notes).toContain('"Spare anchor": 1 photo did not come across.');
  });

  it('unplaces a thing whose container is not in the list, and says so', () => {
    const plan = importPlan(incoming(), opts);
    expect(plan.ops.flatMap((o) => (o.op === 'addItem' && o.id === 'x1' ? [o.body.in] : []))).toEqual([null]);
    expect(plan.notes).toContain('"Rope" was inside something that is not in the list; it is now not placed.');
  });

  it('sets the destinations given, the running sort, and adds kinds the list uses that the starting list lacks', () => {
    const plan = importPlan(incoming(), opts);
    const set = plan.ops.find((o) => o.op === 'patchSettings')!;
    if (set.op !== 'patchSettings') throw new Error();
    expect(set.patch.activeSort).toBe('s1');
    expect(set.patch.destinations).toEqual(opts.destinations);
    expect(set.patch.kinds).toEqual([...DEFAULT_KINDS, { id: 'boat', label: 'Boat' }]);
    expect(set.rev).toBe(0);
  });

  it('leaves the kinds alone when every kind is already known', () => {
    const inc = incoming();
    inc.items = inc.items.filter((i) => i.category !== 'boat');
    const set = importPlan(inc, opts).ops.find((o) => o.op === 'patchSettings')!;
    if (set.op !== 'patchSettings') throw new Error();
    expect(set.patch.kinds).toBeUndefined();
  });

  it('drops a running sort that is not among the sorts', () => {
    const inc = incoming();
    inc.settings = { activeSort: 'nope' };
    const set = importPlan(inc, opts).ops.find((o) => o.op === 'patchSettings')!;
    if (set.op !== 'patchSettings') throw new Error();
    expect(set.patch.activeSort).toBeNull();
  });

  it('hands the log back to be appended, oldest first, with its times', () => {
    const inc = incoming();
    inc.log.unshift({ id: 'l0', itemId: 'k1', name: 'Kettle', at: '2026-03-01T00:00:00.000Z', what: 'moved' });
    expect(importPlan(inc, opts).log.map((l) => l.at)).toEqual([at, '2026-03-01T00:00:00.000Z']);
    expect(importPlan(inc, opts).log[0]).toEqual({ itemId: 'k1', name: 'Kettle', at, what: 'decided', to: 'boat', sortId: 's1' });
  });

  it('skips rows that are not items, and says how many', () => {
    const inc = incoming();
    inc.items.push({ id: 'bad', name: '', type: 'thing' } as never, { id: 'worse/id', v: 2, name: 'x', type: 'thing', in: null, status: 'have' } as never);
    const plan = importPlan(inc, opts);
    expect(plan.ops.filter((o) => o.op === 'addItem')).toHaveLength(5);
    expect(plan.notes).toContain('2 rows were not items the list can take and were left out.');
  });
});
