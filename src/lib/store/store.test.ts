import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { NewItem } from '../model/types';
import { deviceBacking, deviceStore } from './device';
import { memoryBlobs } from '../server/blobs';
import { localNetlifyBlobs, testSite } from '../server/testing';
import { LocalStore, memoryBacking, memoryStore } from './local';
import type { WriteOp } from '../model/writes';
import { ConflictError, isConflict, MergeError, NotFoundError, type Store } from './types';

const thing = (name: string, over: Partial<NewItem> = {}): NewItem => ({ v: 2, name, type: 'thing', in: null, status: 'have', ...over });

/** Every adapter has to behave the same way, so the same tests run against each. */
const adapters: [string, () => Store][] = [
  ['memory', () => memoryStore()],
  ['device', () => deviceStore('t' + Math.random(), new IDBFactory())],
  ['site', () => testSite(memoryBlobs()).store()],
  ['site, on Netlify’s local Blobs,', () => testSite(localNetlifyBlobs()).store()],
];

describe.each(adapters)('the %s store', (_name, make) => {
  it('starts empty', async () => {
    const s = make();
    await s.open();
    expect(s.snapshot()).toEqual({ items: [], sorts: [], settings: {} });
  });

  it('adds an item with an id, a first version and both dates', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    expect(a).toMatchObject({ name: 'Kettle', rev: 1, v: 2 });
    expect(a.id).toBeTruthy();
    expect(a.createdAt).toBe(a.updatedAt);
    expect(s.snapshot().items).toEqual([a]);
  });

  it('takes a chosen id, and refuses to add over a record that is there', async () => {
    const s = make();
    await s.open();
    await s.addItem(thing('Flat', { type: 'place' }), 'flat');
    await expect(s.addItem(thing('Other'), 'flat')).rejects.toBeInstanceOf(ConflictError);
    expect(s.snapshot().items).toHaveLength(1);
  });

  it('patches named fields and leaves the rest alone', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle', { notes: 'steel', qty: 2 }));
    const b = await s.patchItem(a.id, { qty: 3 });
    expect(b).toMatchObject({ name: 'Kettle', notes: 'steel', qty: 3, rev: 2 });
    expect(b.createdAt).toBe(a.createdAt);
  });

  it('clears a field with null, and skips undefined', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle', { notes: 'steel', qty: 2 }));
    const b = await s.patchItem(a.id, { notes: null, qty: undefined });
    expect(b.notes).toBeNull();
    expect(b.qty).toBe(2);
  });

  it('never lets a patch change the id, the version or the shape version', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    const b = await s.patchItem(a.id, { id: 'x', rev: 99, v: 1, name: 'Pot' } as never);
    expect(b).toMatchObject({ id: a.id, rev: 2, v: 2, name: 'Pot' });
  });

  it('refuses a write that is behind, changes nothing, and hands back what is there now', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    const b = await s.patchItem(a.id, { notes: 'from the phone' }, { rev: a.rev });
    const err = await s.patchItem(a.id, { notes: 'from the laptop' }, { rev: a.rev }).catch((e) => e);
    expect(isConflict(err)).toBe(true);
    expect((err as ConflictError).current).toEqual(b);
    expect(s.snapshot().items[0]!.notes).toBe('from the phone');
  });

  it('accepts a write pinned to the current version', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    const b = await s.patchItem(a.id, { qty: 2 }, { rev: 1 });
    expect((await s.patchItem(a.id, { qty: 3 }, { rev: b.rev })).rev).toBe(3);
  });

  it('settles two writes sent together one after the other: one wins, one is refused', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    const res = await Promise.allSettled([
      s.patchItem(a.id, { qty: 2 }, { rev: 1 }),
      s.patchItem(a.id, { qty: 5 }, { rev: 1 }),
    ]);
    expect(res.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(s.snapshot().items[0]).toMatchObject({ qty: 2, rev: 2 });
  });

  it('carries on after a refused write', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    await s.patchItem(a.id, {}, { rev: 7 }).catch(() => {});
    expect((await s.patchItem(a.id, { qty: 4 })).qty).toBe(4);
  });

  it('says a record is not there, and calls a pinned write to a deleted record a conflict', async () => {
    const s = make();
    await s.open();
    await expect(s.patchItem('nope', { qty: 1 })).rejects.toBeInstanceOf(NotFoundError);
    const err = await s.patchItem('nope', { qty: 1 }, { rev: 3 }).catch((e) => e);
    expect(isConflict(err) && err.current === null).toBe(true);
  });

  it('deletes, pinned or not, and deleting twice is not an error', async () => {
    const s = make();
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    await expect(s.deleteItem(a.id, { rev: 9 })).rejects.toBeInstanceOf(ConflictError);
    await s.deleteItem(a.id, { rev: 1 });
    await s.deleteItem(a.id);
    expect(s.snapshot().items).toEqual([]);
  });

  it('tells subscribers after each change, with a new snapshot each time, until they stop', async () => {
    const s = make();
    await s.open();
    const seen: number[] = [];
    const first = s.snapshot();
    const stop = s.subscribe((snap) => seen.push(snap.items.length));
    const a = await s.addItem(thing('Kettle'));
    await s.patchItem(a.id, { qty: 2 });
    expect(s.snapshot()).not.toBe(first);
    expect(first.items).toEqual([]);
    stop();
    await s.deleteItem(a.id);
    expect(seen).toEqual([1, 1]);
  });

  it('keeps sorts and settings with versions too', async () => {
    const s = make();
    await s.open();
    const sort = await s.addSort({ id: 's1', name: 'Spring clear-out', startedAt: '2026-03-01T00:00:00Z' });
    const set = await s.patchSettings({ activeSort: 's1' });
    expect(set).toEqual({ activeSort: 's1', rev: 1 });
    await expect(s.patchSettings({ activeSort: null }, { rev: 0 })).rejects.toBeInstanceOf(ConflictError);
    const set2 = await s.patchSettings({ kinds: [{ id: 'a', label: 'Art' }] }, { rev: 1 });
    expect(set2).toMatchObject({ activeSort: 's1', rev: 2 });
    const fin = await s.patchSort('s1', { finishedAt: '2026-03-09T00:00:00Z' }, { rev: sort.rev });
    expect(fin).toMatchObject({ name: 'Spring clear-out', finishedAt: '2026-03-09T00:00:00Z', rev: 2 });
    await expect(s.patchSort('s1', { name: 'x' }, { rev: 1 })).rejects.toBeInstanceOf(ConflictError);
    await expect(s.patchSort('nope', { name: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('appends to the log and reads it newest first, for one item or all', async () => {
    const s = make();
    await s.open();
    await s.appendLog({ itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat', at: '2026-03-01T10:00:00Z' });
    await s.appendLog({ itemId: 'b', name: 'Lamp', what: 'qty', from: '1', to: '2', at: '2026-03-02T10:00:00Z' });
    await s.appendLog({ itemId: 'a', name: 'Kettle', what: 'gone', at: '2026-03-03T10:00:00Z' });
    expect((await s.readLog()).map((l) => l.what)).toEqual(['gone', 'qty', 'moved']);
    expect((await s.readLog({ itemId: 'a' })).map((l) => l.what)).toEqual(['gone', 'moved']);
    expect(await s.readLog({ limit: 1 })).toHaveLength(1);
    expect(s.snapshot().items).toEqual([]);
  });

  const EARLY = '2025-06-01T08:00:00.000Z';
  const T1 = '2026-01-15T10:00:00.000Z';
  const T2 = '2026-02-15T10:00:00.000Z';
  const six = (p: string): string[] => Array.from({ length: 6 }, (_, n) => `${p}${n + 1}`);
  /** A kettle listed twice. */
  async function twice(s: Store, overA: Partial<NewItem> = {}, overB: Partial<NewItem> = {}) {
    await s.open();
    const a = await s.addItem(thing('Kettle', overA), 'a');
    const b = await s.addItem(thing('Blue kettle', { createdAt: EARLY, ...overB }), 'b');
    const merge: WriteOp = { op: 'mergeItems', id: 'a', rev: a.rev!, from: [{ id: 'b', rev: b.rev! }] };
    return { a, b, merge };
  }

  it('applies a batch of every kind of change, and shows the list as it now is', async () => {
    const s = make();
    await s.open();
    await s.addItem(thing('Kettle'), 'k');
    await s.addItem(thing('Lamp'), 'l');
    const seen: number[] = [];
    s.subscribe((snap) => seen.push(snap.items.length));
    const done = await s.batch([
      { op: 'addItem', id: 'r', body: thing('Rug') },
      { op: 'patchItem', id: 'k', patch: { qty: 2 }, rev: 1 },
      { op: 'deleteItem', id: 'l', rev: 1 },
      { op: 'addSort', sort: { id: 's1', name: 'Spring clear-out', startedAt: '2026-03-01T00:00:00Z' } },
      { op: 'patchSettings', patch: { activeSort: 's1' }, rev: 0 },
    ]);
    expect(done.records.map((r) => (r as { rev?: number } | null)?.rev ?? null)).toEqual([1, 2, null, 1, 1]);
    expect(done).toMatchObject({ log: [], unlogged: [] });
    expect(s.snapshot().items.map((i) => [i.id, i.qty ?? null])).toEqual([['k', 2], ['r', null]]);
    expect(s.snapshot().sorts).toHaveLength(1);
    expect(s.snapshot().settings).toEqual({ activeSort: 's1', rev: 1 });
    expect(seen).toEqual([2]);
  });

  it('merges two records as one change: the survivor keeps the earlier created date and the other goes', async () => {
    const s = make();
    const { a, merge } = await twice(s, {}, { replaceUsd: 30 });
    expect(a.createdAt > EARLY).toBe(true);
    const seen: number[] = [];
    s.subscribe((snap) => seen.push(snap.items.length));
    const done = await s.batch([merge]);
    expect(done.records[0]).toMatchObject({ id: 'a', name: 'Kettle', replaceUsd: 30, createdAt: EARLY, rev: 2 });
    expect(s.snapshot().items).toEqual([done.records[0]]);
    expect(seen).toEqual([1]);
    expect(done.log).toMatchObject([{ itemId: 'a', name: 'Kettle', what: 'merged', from: 'b', note: 'Blue kettle' }]);
    expect(done.unlogged).toEqual([]);
  });

  it('refuses the whole batch when a merged record changed since it was read: the list is as it was and no history is written', async () => {
    const s = make();
    const { merge } = await twice(s);
    const b2 = await s.patchItem('b', { notes: 'from the phone' });
    const before = s.snapshot().items;
    const err = await s.batch([{ op: 'addItem', id: 'lamp', body: thing('Lamp') }, merge], [{ itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat' }]).catch((e) => e);
    expect(isConflict(err)).toBe(true);
    expect((err as ConflictError).id).toBe('b');
    expect((err as ConflictError).current).toEqual(b2);
    expect(s.snapshot().items).toEqual(before);
    expect(await s.readLog()).toEqual([]);
    expect((await s.batch([{ ...merge, from: [{ id: 'b', rev: b2.rev! }] } as WriteOp])).records[0]).toMatchObject({ notes: 'Blue kettle: from the phone' });
  });

  it('says which photos will not fit and writes nothing, until it is told which to keep', async () => {
    const s = make();
    const { merge } = await twice(s, { photos: six('a') }, { photos: six('b') });
    const before = s.snapshot().items;
    const err = await s.batch([merge]).catch((e) => e);
    expect(err).toBeInstanceOf(MergeError);
    expect(err).toMatchObject({ why: 'photos', id: 'a', over: ['b5', 'b6'], photos: [...six('a'), ...six('b')] });
    expect((err as Error).message).toContain('2 photos will not fit');
    expect(s.snapshot().items).toEqual(before);
    expect(await s.readLog()).toEqual([]);
    const keep = [...six('a').slice(0, 5), ...six('b').slice(0, 5)];
    expect((await s.batch([{ ...merge, photos: keep } as WriteOp])).records[0]).toMatchObject({ photos: keep });
    expect(s.snapshot().items).toHaveLength(1);
  });

  it('keeps every photo when two records with three each are merged', async () => {
    const s = make();
    const { merge } = await twice(s, { photos: ['a1', 'a2', 'a3'] }, { photos: ['b1', 'b2', 'b3'] });
    expect((await s.batch([merge])).records[0]).toMatchObject({ photos: ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'] });
  });

  it('reads the survivor’s history with the merged record’s earlier rows as well', async () => {
    const s = make();
    const { merge } = await twice(s);
    await s.appendLog({ itemId: 'b', name: 'Blue kettle', what: 'moved', from: 'Flat', to: 'Boat', at: T1 });
    await s.appendLog({ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2', at: T2 });
    await s.appendLog({ itemId: 'zzz', name: 'Lamp', what: 'gone', at: T2 });
    await s.batch([merge]);
    expect((await s.readLog({ itemId: 'a' })).map((l) => [l.itemId, l.what])).toEqual([['a', 'merged'], ['a', 'qty'], ['b', 'moved']]);
    expect((await s.readLog({ itemId: 'a', limit: 1 })).map((l) => l.what)).toEqual(['merged']);
    expect((await s.readLog({ itemId: 'b' })).map((l) => l.what)).toEqual(['moved']);
    expect(await s.readLog()).toHaveLength(4);
  });

  it('writes history rows sent with a batch, and never writes a row with the same id twice', async () => {
    const s = make();
    await s.open();
    const done = await s.batch(
      [{ op: 'addItem', id: 'a', body: thing('Kettle') }],
      [{ id: 'row-1', itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat', at: T1 }, { itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }],
    );
    expect(done.log.map((l) => [l.what, !!l.id, !!l.at])).toEqual([['moved', true, true], ['qty', true, true]]);
    expect(done.log[0]).toMatchObject({ id: 'row-1', at: T1 });
    expect(done.unlogged).toEqual([]);
    // Sent again, as after a reply that never arrived: still one of each, and the first one written stays.
    expect((await s.appendLog({ ...done.log[0]!, note: 'sent again' })).id).toBe('row-1');
    await s.appendLog(done.log[1]!);
    const rows = await s.readLog();
    expect(rows.map((l) => l.what).sort()).toEqual(['moved', 'qty']);
    expect(rows.find((l) => l.id === 'row-1')!.note).toBeUndefined();
  });

  it('saves a batch whose history row is already in the log, and leaves that row as it was', async () => {
    const s = make();
    await s.open();
    await s.appendLog({ id: 'row-1', itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat', at: T1 });
    const done = await s.batch(
      [{ op: 'addItem', id: 'a', body: thing('Kettle') }, { op: 'patchSettings', patch: { activeSort: null } }],
      [{ id: 'row-1', itemId: 'a', name: 'Kettle', what: 'moved', note: 'sent again', at: T1 }, { itemId: 'a', name: 'Kettle', what: 'qty', at: T2 }],
    );
    expect(done.unlogged).toEqual([]);
    expect(s.snapshot().items).toHaveLength(1);
    expect(s.snapshot().settings).toEqual({ activeSort: null, rev: 1 });
    expect((await s.readLog()).map((l) => [l.what, l.note ?? null])).toEqual([['qty', null], ['moved', null]]);
  });

  it('keeps photos by id', async () => {
    const s = make();
    await s.open();
    const id = await s.putPhoto(new Blob(['not really a picture'], { type: 'image/jpeg' }));
    const back = await s.getPhoto(id);
    expect(back?.type).toBe('image/jpeg');
    expect(await back?.text()).toBe('not really a picture');
    await s.deletePhoto(id);
    expect(await s.getPhoto(id)).toBeNull();
    expect(await s.getPhoto('nope')).toBeNull();
  });
});

describe('the device store', () => {
  it('still has everything after the page is closed and opened again', async () => {
    const idb = new IDBFactory();
    const a = deviceStore('home', idb);
    await a.open();
    const kettle = await a.addItem(thing('Kettle'));
    await a.patchItem(kettle.id, { qty: 2 });
    await a.addSort({ id: 's1', name: 'Spring', startedAt: '2026-03-01T00:00:00Z' });
    await a.patchSettings({ activeSort: 's1' });
    await a.appendLog({ itemId: kettle.id, name: 'Kettle', what: 'qty', from: '1', to: '2' });

    const b = deviceStore('home', idb);
    await b.open();
    expect(b.snapshot().items).toEqual([expect.objectContaining({ name: 'Kettle', qty: 2, rev: 2 })]);
    expect(b.snapshot().sorts).toHaveLength(1);
    expect(b.snapshot().settings).toEqual({ activeSort: 's1', rev: 1 });
    expect(await b.readLog()).toHaveLength(1);
  });

  it('still has a merge and its history after the page is closed and opened again', async () => {
    const idb = new IDBFactory();
    const a = deviceStore('home', idb);
    await a.open();
    const one = await a.addItem(thing('Kettle'), 'a');
    const two = await a.addItem(thing('Blue kettle'), 'b');
    await a.batch(
      [{ op: 'mergeItems', id: 'a', rev: one.rev!, from: [{ id: 'b', rev: two.rev! }], patch: { qty: 2 } }, { op: 'patchSettings', patch: { activeSort: null } }],
      [{ itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat' }],
    );

    const b = deviceStore('home', idb);
    await b.open();
    expect(b.snapshot().items).toEqual([expect.objectContaining({ id: 'a', qty: 2, rev: 2 })]);
    expect(b.snapshot().settings).toEqual({ activeSort: null, rev: 1 });
    expect((await b.readLog()).map((l) => l.what).sort()).toEqual(['merged', 'moved', 'qty']);
  });

  it('keeps separate lists under separate names', async () => {
    const idb = new IDBFactory();
    const a = deviceStore('one', idb);
    await a.open();
    await a.addItem(thing('Kettle'));
    const b = deviceStore('two', idb);
    await b.open();
    expect(b.snapshot().items).toEqual([]);
  });
});

describe('a failed save', () => {
  it('changes nothing in memory and tells nobody', async () => {
    const backing = memoryBacking();
    const s = new LocalStore(backing);
    await s.open();
    const a = await s.addItem(thing('Kettle'));
    let told = 0;
    s.subscribe(() => (told += 1));
    backing.putItem = async () => {
      throw new Error('disk full');
    };
    await expect(s.patchItem(a.id, { qty: 9 })).rejects.toThrow('disk full');
    await expect(s.addItem(thing('Lamp'))).rejects.toThrow('disk full');
    expect(s.snapshot().items).toEqual([a]);
    expect(told).toBe(0);
  });

  it('of a batch changes nothing in memory, writes no history and tells nobody', async () => {
    const backing = memoryBacking();
    const s = new LocalStore(backing);
    await s.open();
    const a = await s.addItem(thing('Kettle'), 'a');
    const b = await s.addItem(thing('Blue kettle'), 'b');
    let told = 0;
    s.subscribe(() => (told += 1));
    backing.commit = async () => {
      throw new Error('disk full');
    };
    const merge: WriteOp = { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }] };
    await expect(s.batch([merge], [{ itemId: 'a', name: 'Kettle', what: 'moved' }])).rejects.toThrow('disk full');
    expect(s.snapshot().items).toEqual([a, b]);
    expect(await s.readLog()).toEqual([]);
    expect(told).toBe(0);
  });

  it('on the device saves none of a batch when one of its records cannot be stored', async () => {
    const idb = new IDBFactory();
    const s = deviceStore('home', idb);
    await s.open();
    await s.addItem(thing('Kettle'), 'a');
    // A function cannot be stored, so the second record stops the save after the first was queued.
    const bad = thing('Lamp', { notes: (() => 0) as never });
    await expect(s.batch([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }, { op: 'addItem', id: 'l', body: bad }], [{ itemId: 'a', name: 'Kettle', what: 'qty' }])).rejects.toThrow();
    const again = deviceStore('home', idb);
    await again.open();
    expect(again.snapshot().items).toEqual([expect.objectContaining({ id: 'a', rev: 1 })]);
    expect(await again.readLog()).toEqual([]);
  });
});

describe('two copies of the page', () => {
  it('picks up the other copy’s changes when told', async () => {
    const idb = new IDBFactory();
    const listeners: (() => void)[] = [];
    const linked = () => {
      const b = deviceBacking('shared', idb);
      b.announce = () => listeners.forEach((fn) => fn());
      b.onAnnounce = (fn) => void listeners.push(fn);
      return new LocalStore(b, 'device');
    };
    const one = linked();
    const two = linked();
    await one.open();
    await two.open();
    const a = await one.addItem(thing('Kettle'));
    await expect.poll(() => two.snapshot().items.length).toBe(1);
    // The second copy read version 1; the first then moves on, so a write pinned to 1 is refused once it has reloaded.
    await one.patchItem(a.id, { qty: 2 });
    await expect.poll(() => two.snapshot().items[0]?.rev).toBe(2);
    await expect(two.patchItem(a.id, { qty: 7 }, { rev: 1 })).rejects.toBeInstanceOf(ConflictError);
  });
});
