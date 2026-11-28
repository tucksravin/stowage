import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { NewItem } from '../model/types';
import { deviceBacking, deviceStore } from './device';
import { memoryBlobs } from '../server/blobs';
import { localNetlifyBlobs, testSite } from '../server/testing';
import { LocalStore, memoryBacking, memoryStore } from './local';
import { ConflictError, isConflict, NotFoundError, type Store } from './types';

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
