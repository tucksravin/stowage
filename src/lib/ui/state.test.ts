import { describe, expect, it } from 'vitest';
import { kindsOf, mergeView, pilesOf, split, type Item, type LogEntry, type MergeView, type NewItem } from '../model';
import { memoryBlobs, type Blobs } from '../server/blobs';
import { testSite } from '../server/testing';
import { memoryStore, type Kept, type Store } from '../store';
import { AppState } from './state.svelte';

const thing = (name: string, over: Partial<NewItem> = {}): NewItem => ({ v: 2, name, type: 'thing', in: null, status: 'have', ...over });
const shelf = (): Kept & { rows: LogEntry[] } => {
  const s = { rows: [] as LogEntry[], load: () => s.rows, save: (r: LogEntry[]) => void (s.rows = r) };
  return s;
};

/** A shared list whose history cannot be saved while `down` is more than nothing. */
function site() {
  const inner = memoryBlobs();
  const state = { down: 0 };
  const blobs: Blobs = { ...inner, set: async (key, text, was) => (key.startsWith('log/') && state.down-- > 0 ? Promise.reject(new Error('down')) : inner.set(key, text, was)) };
  return { state, store: testSite(blobs).store() };
}

async function started(store: Store, kept = shelf()): Promise<AppState> {
  const app = new AppState(store, {}, kept);
  await app.start();
  return app;
}

describe('a change made on a screen', () => {
  it('is saved with its history row in one batch', async () => {
    const store = memoryStore();
    const app = await started(store);
    const a = await app.add(thing('Kettle'), 'a');
    const batches: number[] = [];
    const batch = store.batch.bind(store);
    store.batch = (ops, log = []) => (batches.push(log.length), batch(ops, log));
    expect(await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }])).toBe(true);
    expect(batches).toEqual([1]);
    expect(await store.readLog()).toMatchObject([{ itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2' }]);
  });

  it('writes no history row when the change is refused', async () => {
    const { store } = site();
    const app = await started(store);
    const a = await app.add(thing('Kettle', { qty: 1 }), 'a');
    // Somebody else changes the count; this screen then tries to change it too, from the version it read.
    await store.patchItem('a', { qty: 5 });
    expect(await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }])).toBe(false);
    expect(app.notice.err).toBe(true);
    expect(store.snapshot().items[0]).toMatchObject({ qty: 5, rev: 2 });
    expect(await store.readLog()).toEqual([]);
  });

  it('goes again on the newer version when nobody touched the same fields, and writes its row once', async () => {
    const { store } = site();
    const app = await started(store);
    const a = await app.add(thing('Kettle'), 'a');
    await store.patchItem('a', { notes: 'from the phone' });
    expect(await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }])).toBe(true);
    expect(store.snapshot().items[0]).toMatchObject({ qty: 2, notes: 'from the phone', rev: 3 });
    expect(await store.readLog()).toHaveLength(1);
  });

  it('sends a history row again when the log would not take it, and it is written once', async () => {
    const { state, store } = site();
    const kept = shelf();
    const app = await started(store, kept);
    const a = await app.add(thing('Kettle'), 'a');
    state.down = 2;
    expect(await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }])).toBe(true);
    expect(store.snapshot().items[0]).toMatchObject({ qty: 2 });
    expect(await store.readLog()).toEqual([]);
    expect(kept.rows).toHaveLength(1);
    expect(app.notice).toMatchObject({ err: false });
    expect(app.notice.text).toMatch(/history/i);
    // The next change's history is saved, and the waiting row goes with it.
    expect(await app.patch(store.snapshot().items[0]!, { qty: 3 }, [{ what: 'qty', from: '2', to: '3' }])).toBe(true);
    expect(kept.rows).toEqual([]);
    expect((await store.readLog()).map((r) => r.to).sort()).toEqual(['2', '3']);
    expect(app.notice.text).toBe('');
  });

  it('sends rows left waiting by an earlier visit when the page opens', async () => {
    const { state, store } = site();
    const kept = shelf();
    const app = await started(store, kept);
    const a = await app.add(thing('Kettle'), 'a');
    state.down = 2;
    await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }]);
    expect(kept.rows).toHaveLength(1);
    await started(store, kept);
    await expect.poll(() => kept.rows.length).toBe(0);
    expect(await store.readLog()).toHaveLength(1);
  });

  it('deletes a record and writes the row with it', async () => {
    const store = memoryStore();
    const app = await started(store);
    const a = await app.add(thing('Kettle'), 'a');
    expect(await app.remove(a)).toBe(true);
    expect(store.snapshot().items).toEqual([]);
    expect(await store.readLog()).toMatchObject([{ itemId: 'a', name: 'Kettle', what: 'deleted' }]);
  });

  it('writes no deleted row when the delete is refused', async () => {
    const store = memoryStore();
    const app = await started(store);
    const a = await app.add(thing('Kettle'), 'a');
    await store.patchItem('a', { qty: 4 });
    expect(await app.remove(a)).toBe(false);
    expect(store.snapshot().items).toHaveLength(1);
    expect(await store.readLog()).toEqual([]);
  });

  it('splits a count as one change: the old record, the new one and the row, or none of them', async () => {
    const store = memoryStore();
    const app = await started(store);
    const a = await app.add(thing('Screws', { qty: 10 }), 'a');
    const s = split(app.ix, a, 4, null)!;
    expect(await app.splitOff(a, s)).toBe(true);
    expect(store.snapshot().items.map((i) => i.qty).sort()).toEqual([4, 6]);
    expect(await store.readLog()).toMatchObject([{ itemId: 'a', what: 'split' }]);
    // The count moved on somewhere else: nothing of a second split is saved, not even the new record.
    await store.patchItem('a', { qty: 2 });
    expect(await app.splitOff(a, s)).toBe(false);
    expect(store.snapshot().items).toHaveLength(2);
    expect(await store.readLog()).toHaveLength(1);
  });

  it('records the running sort on a row', async () => {
    const store = memoryStore();
    const app = await started(store);
    await app.startSort('Spring clear-out');
    const a = await app.add(thing('Kettle'), 'a');
    await app.patch(a, { qty: 2 }, [{ what: 'qty', from: '1', to: '2' }]);
    expect((await store.readLog())[0]!.sortId).toBe(app.sort!.id);
  });

  describe('a merge', () => {
    const photo = (): Blob => new Blob(['x'], { type: 'image/jpeg' });
    const preview = (app: AppState, stays: string, goes: string[], ask = {}): MergeView => {
      const rec = (id: string): Item => app.ix.byId.get(id)!;
      const v = mergeView(app.ix, kindsOf(app.settings), pilesOf(app.settings), rec(stays), goes.map(rec), ask, app.settings.activeSort ?? null);
      if (!v.ok) throw new Error(v.why);
      return v;
    };

    it('is one change: the record that stays, the others gone, and the history the merge writes', async () => {
      const store = memoryStore();
      const app = await started(store);
      await app.add(thing('Kettle', { qty: 1 }), 'a');
      await app.add(thing('Blue kettle', { notes: 'Dented lid' }), 'b');
      const batches: number[] = [];
      const batch = store.batch.bind(store);
      store.batch = (ops, log = []) => (batches.push(ops.length), batch(ops, log));
      expect(await app.merge(preview(app, 'a', ['b'], { qty: 2 }))).toBe(true);
      expect(batches).toEqual([1]);
      expect(store.snapshot().items).toMatchObject([{ id: 'a', qty: 2, notes: 'Blue kettle: Dented lid', rev: 2 }]);
      expect((await store.readLog()).map((r) => [r.itemId, r.what, r.from]).sort()).toEqual([['a', 'merged', 'b'], ['a', 'qty', '1']]);
      expect(app.notice).toEqual({ text: 'Merged 1 record into "Kettle".', err: false });
    });

    it('deletes a photo left out, unless another record still shows it', async () => {
      const store = memoryStore();
      const app = await started(store);
      const [p1, p2, p3] = [await store.putPhoto(photo()), await store.putPhoto(photo()), await store.putPhoto(photo())];
      await app.add(thing('Kettle', { photos: [p1] }), 'a');
      await app.add(thing('Blue kettle', { photos: [p2, p3] }), 'b');
      await app.add(thing('Kettle box', { photos: [p3] }), 'c');
      expect(await app.merge(preview(app, 'a', ['b'], { off: [p2, p3] }))).toBe(true);
      expect(store.snapshot().items.find((i) => i.id === 'a')!.photos).toEqual([p1]);
      await expect.poll(() => store.getPhoto(p2)).toBeNull();
      expect(await store.getPhoto(p1)).not.toBeNull();
      expect(await store.getPhoto(p3)).not.toBeNull();
    });

    it('saves nothing, deletes no photo and says so when a record changed after the preview was made', async () => {
      const store = memoryStore();
      const app = await started(store);
      const [p1, p2] = [await store.putPhoto(photo()), await store.putPhoto(photo())];
      await app.add(thing('Kettle', { photos: [p1] }), 'a');
      await app.add(thing('Blue kettle', { photos: [p2] }), 'b');
      const v = preview(app, 'a', ['b'], { off: [p2] });
      await store.patchItem('b', { notes: 'from the phone' });
      expect(await app.merge(v)).toBe(false);
      expect(app.notice.err).toBe(true);
      expect(store.snapshot().items.map((i) => i.rev)).toEqual([1, 2]);
      expect(await store.readLog()).toEqual([]);
      expect(await store.getPhoto(p2)).not.toBeNull();
    });

    it('does not go while more photos are ticked than a record holds', async () => {
      const store = memoryStore();
      const app = await started(store);
      await app.add(thing('Kettle', { photos: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] }), 'a');
      await app.add(thing('Blue kettle', { photos: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'] }), 'b');
      const v = preview(app, 'a', ['b']);
      expect(v.op).toBeNull();
      expect(await app.merge(v)).toBe(false);
      expect(store.snapshot().items).toHaveLength(2);
    });
  });
});
