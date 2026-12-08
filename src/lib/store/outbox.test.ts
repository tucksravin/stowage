import { describe, expect, it } from 'vitest';
import type { LogEntry, NewItem } from '../model/types';
import { memoryBlobs, type Blobs } from '../server/blobs';
import { testSite } from '../server/testing';
import { memoryStore } from './local';
import { Outbox, type Kept } from './outbox';
import { ConflictError } from './types';

const thing = (name: string, over: Partial<NewItem> = {}): NewItem => ({ v: 2, name, type: 'thing', in: null, status: 'have', ...over });

/** A shared list whose history cannot be saved while `down` is more than nothing: each failed save takes one off. */
function site() {
  const inner = memoryBlobs();
  const state = { down: 0, logSaves: 0 };
  const blobs: Blobs = {
    ...inner,
    async set(key, text, was) {
      if (key.startsWith('log/')) {
        if (state.down-- > 0) throw new Error('the log store is down');
        state.logSaves += 1;
      }
      return inner.set(key, text, was);
    },
  };
  return { state, store: testSite(blobs).store() };
}

/** Somewhere to keep waiting rows that outlives the outbox, as the browser's own storage does. */
function shelf(): Kept & { rows: LogEntry[] } {
  const s = { rows: [] as LogEntry[], load: () => s.rows, save: (r: LogEntry[]) => void (s.rows = r) };
  return s;
}

describe('changes sent with their history', () => {
  it('saves a change and its row together', async () => {
    const store = memoryStore();
    await store.open();
    const a = await store.addItem(thing('Kettle'), 'a');
    const out = new Outbox(store);
    const done = await out.send([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: a.rev }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }]);
    expect(done.unlogged).toEqual([]);
    expect(out.waiting).toEqual([]);
    expect(await store.readLog()).toMatchObject([{ itemId: 'a', what: 'qty' }]);
  });

  it('writes no row when the change is refused', async () => {
    const { store } = site();
    await store.open();
    await store.addItem(thing('Kettle'), 'a');
    await store.patchItem('a', { notes: 'from the phone' });
    const out = new Outbox(store);
    await expect(out.send([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }])).rejects.toBeInstanceOf(ConflictError);
    expect(out.waiting).toEqual([]);
    expect(await store.readLog()).toEqual([]);
    expect(store.snapshot().items[0]).toMatchObject({ rev: 2, notes: 'from the phone' });
  });

  it('keeps a row the log would not take, sends it again, and writes it once', async () => {
    const { state, store } = site();
    await store.open();
    await store.addItem(thing('Kettle'), 'a');
    const kept = shelf();
    const out = new Outbox(store, kept);
    // The site's own tries and the store's second send both fail: the change is saved and its row is not.
    state.down = 2;
    const done = await out.send([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }]);
    expect(store.snapshot().items[0]).toMatchObject({ qty: 2, rev: 2 });
    expect(done.unlogged).toHaveLength(1);
    expect(out.waiting).toEqual(done.unlogged);
    expect(kept.rows).toEqual(done.unlogged);
    expect(await store.readLog()).toEqual([]);
    // Still down: the row stays waiting.
    state.down = 1;
    expect(await out.flush()).toEqual(done.unlogged);
    // The log takes rows again.
    expect(await out.flush()).toEqual([]);
    expect(kept.rows).toEqual([]);
    const saves = state.logSaves;
    expect(await out.flush()).toEqual([]);
    expect(state.logSaves).toBe(saves);
    expect(await store.readLog()).toEqual(done.unlogged);
  });

  it('sends waiting rows after the next change whose history is saved', async () => {
    const { state, store } = site();
    await store.open();
    await store.addItem(thing('Kettle'), 'a');
    const out = new Outbox(store, shelf());
    // A flush with nothing waiting, as when the page opens, must not stand in the way of a later one.
    expect(await out.flush()).toEqual([]);
    state.down = 2;
    await out.send([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }]);
    expect(out.waiting).toHaveLength(1);
    await out.send([{ op: 'patchItem', id: 'a', patch: { qty: 3 }, rev: 2 }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '2', to: '3' }]);
    expect(out.waiting).toEqual([]);
    expect((await store.readLog()).map((r) => r.to).sort()).toEqual(['2', '3']);
  });

  it('picks up rows left waiting by an earlier visit, and a row sent twice is written once', async () => {
    const { state, store } = site();
    await store.open();
    await store.addItem(thing('Kettle'), 'a');
    const kept = shelf();
    state.down = 2;
    const done = await new Outbox(store, kept).send([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], [{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }]);
    // The page is closed and opened: a new outbox over the same shelf.
    const later = new Outbox(store, kept);
    expect(later.waiting).toEqual(done.unlogged);
    // The row did get in, by another way, before this visit sends it.
    await store.appendLog(done.unlogged[0]!);
    expect(await later.flush()).toEqual([]);
    expect(await store.readLog()).toHaveLength(1);
  });

  it('carries on when what was kept cannot be read', async () => {
    const store = memoryStore();
    await store.open();
    const out = new Outbox(store, { load: () => { throw new Error('private window'); }, save: () => { throw new Error('private window'); } });
    expect(out.waiting).toEqual([]);
    await out.send([{ op: 'addItem', id: 'a', body: thing('Kettle') }]);
    expect(store.snapshot().items).toHaveLength(1);
  });

  it('keeps the rows another tab is holding: two outboxes over one shelf do not overwrite each other', async () => {
    const { state, store } = site();
    const kept = shelf();
    const a = new Outbox(store, kept);
    const b = new Outbox(store, kept);
    await store.addItem(thing('Kettle'), 'k');
    state.down = 100;
    await a.send([{ op: 'patchItem', id: 'k', patch: { qty: 2 } }], [{ id: 'r1', itemId: 'k', name: 'Kettle', what: 'qty', to: '2' }]);
    await b.send([{ op: 'patchItem', id: 'k', patch: { qty: 3 } }], [{ id: 'r2', itemId: 'k', name: 'Kettle', what: 'qty', to: '3' }]);
    expect(kept.rows.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(a.waiting.map((r) => r.id)).toEqual(['r1']);
    // The log comes back. One tab sends everything on the shelf, the other tab's row too; then neither holds any.
    state.down = 0;
    expect(await b.flush()).toEqual([]);
    expect(kept.rows).toEqual([]);
    expect(await a.flush()).toEqual([]);
    expect((await store.readLog()).map((r) => r.id).sort()).toEqual(['r1', 'r2']);
  });
});
