import { describe, expect, it } from 'vitest';
import type { NewItem } from '../model/types';
import { ConflictError } from '../store/types';
import { createApi, MAX_PHOTO_BYTES } from './api';
import { checkSession, same, signSession } from './auth';
import { memoryBlobs, type Blobs } from './blobs';
import { storeNameFor } from './netlify';
import { ScanError, type Ask } from './scan';
import { browser, localNetlifyBlobs, PASS, testSite } from './testing';

const thing = (name: string, over: Partial<NewItem> = {}): NewItem => ({ v: 2, name, type: 'thing', in: null, status: 'have', ...over });
const at = (path: string, init: RequestInit = {}): Request => new Request('https://site.test' + path, init);
const add = (id: string, name: string) => JSON.stringify({ ops: [{ op: 'addItem', id, body: thing(name) }] });

describe('sessions', () => {
  it('signs and checks, and runs out', async () => {
    const t = await signSession(PASS, 2000);
    expect(await checkSession(PASS, t, 1000)).toBe(true);
    expect(await checkSession(PASS, t, 2000)).toBe(false);
    expect(await checkSession('another passphrase', t, 1000)).toBe(false);
    expect(await checkSession(PASS, '9999999999999.' + t.split('.')[1], 1000)).toBe(false);
    expect(await checkSession(PASS, 'nonsense', 1000)).toBe(false);
  });

  it('compares secrets', async () => {
    expect(await same('abc', 'abc')).toBe(true);
    expect(await same('abc', 'abd')).toBe(false);
    expect(await same('abc', 'abcd')).toBe(false);
  });
});

describe('the site with no passphrase set', () => {
  const handle = createApi({ blobs: memoryBlobs(), env: () => ({ token: 'a-token-that-is-set' }) });

  it('says so, and serves nothing, token or not', async () => {
    expect(await (await handle(at('/api/session'))).json()).toEqual({ configured: false, signedIn: false, scan: false });
    expect((await handle(at('/api/data'))).status).toBe(503);
    expect((await handle(at('/api/data', { headers: { authorization: 'Bearer a-token-that-is-set' } }))).status).toBe(503);
    expect((await handle(at('/api/session', { method: 'POST', body: JSON.stringify({ passphrase: '' }) }))).status).toBe(503);
    expect((await handle(at('/api/session', { method: 'POST', body: JSON.stringify({}) }))).status).toBe(503);
  });
});

describe('the site behind its passphrase', () => {
  it('refuses everything until signed in', async () => {
    const { handle } = testSite(memoryBlobs());
    for (const [path, method] of [['/api/data', 'GET'], ['/api/data', 'POST'], ['/api/log', 'GET'], ['/api/photos', 'POST'], ['/api/photos/p1', 'GET'], ['/api/anything', 'GET']] as const) {
      expect((await handle(at(path, { method }))).status, `${method} ${path}`).toBe(401);
    }
    expect(await (await handle(at('/api/session'))).json()).toEqual({ configured: true, signedIn: false, scan: false });
  });

  it('refuses a wrong passphrase and a made-up cookie', async () => {
    const { handle } = testSite(memoryBlobs());
    const res = await handle(at('/api/session', { method: 'POST', body: JSON.stringify({ passphrase: 'guess' }) }));
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await handle(at('/api/data', { headers: { cookie: 'stowage_session=9999999999999.AAAA' } }))).status).toBe(401);
  });

  it('gives a session cookie that scripts cannot read and other sites cannot send', async () => {
    const { handle } = testSite(memoryBlobs());
    const res = await handle(at('/api/session', { method: 'POST', body: JSON.stringify({ passphrase: PASS }) }));
    expect(res.status).toBe(204);
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const mine = cookie.split(';')[0]!;
    expect(await (await handle(at('/api/session', { headers: { cookie: mine } }))).json()).toEqual({ configured: true, signedIn: true, scan: false });
    expect((await handle(at('/api/data', { headers: { cookie: mine } }))).status).toBe(200);
  });

  it('refuses a change that carries the cookie but not the app’s own header', async () => {
    const { handle } = testSite(memoryBlobs());
    const web = browser(handle);
    expect((await web('/api/data', { method: 'POST', body: add('a', 'Kettle') })).status).toBe(403);
    expect((await web('/api/data', { method: 'POST', body: add('a', 'Kettle'), headers: { 'x-stowage': '1' } })).status).toBe(200);
  });

  it('ends every session when the passphrase changes', async () => {
    const env = { passphrase: PASS };
    const handle = createApi({ blobs: memoryBlobs(), env: () => env });
    const web = browser(handle);
    expect((await web('/api/data')).status).toBe(200);
    env.passphrase = 'a new one';
    expect((await web('/api/data')).status).toBe(401);
  });

  it('lets a script in with the token, and only the right one', async () => {
    const { handle } = testSite(memoryBlobs(), { passphrase: PASS, token: 'long-random-token' });
    const auth = (t: string) => ({ authorization: 'Bearer ' + t });
    expect((await handle(at('/api/data', { method: 'POST', body: add('a', 'Kettle'), headers: auth('long-random-token') }))).status).toBe(200);
    expect((await handle(at('/api/data', { headers: auth('wrong') }))).status).toBe(401);
    const none = testSite(memoryBlobs()).handle;
    expect((await none(at('/api/data', { headers: auth('undefined') }))).status).toBe(401);
    expect((await none(at('/api/data', { headers: auth('') }))).status).toBe(401);
  });

  it('answers "same as you have" when nothing changed', async () => {
    const { handle } = testSite(memoryBlobs());
    const web = browser(handle);
    const first = await web('/api/data');
    const tag = first.headers.get('etag')!;
    expect((await web('/api/data', { headers: { 'if-none-match': tag } })).status).toBe(304);
    await web('/api/data', { method: 'POST', body: add('a', 'Kettle'), headers: { 'x-stowage': '1' } });
    const next = await web('/api/data', { headers: { 'if-none-match': tag } });
    expect(next.status).toBe(200);
    expect(next.headers.get('etag')).not.toBe(tag);
  });

  it('refuses malformed changes and says which', async () => {
    const web = browser(testSite(memoryBlobs()).handle);
    const post = (body: string) => web('/api/data', { method: 'POST', body, headers: { 'x-stowage': '1' } });
    expect((await post('not json')).status).toBe(400);
    expect((await post('{"ops":[]}')).status).toBe(400);
    const res = await post(JSON.stringify({ ops: [{ op: 'deleteItem', id: 'a' }, { op: 'deleteItem', id: '../doc' }] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ at: 1 });
  });

  it('takes only pictures, and none over the size limit', async () => {
    const web = browser(testSite(memoryBlobs()).handle);
    const post = (body: BodyInit, type: string) => web('/api/photos', { method: 'POST', body, headers: { 'x-stowage': '1', 'content-type': type } });
    expect((await post('<svg/>', 'image/svg+xml')).status).toBe(415);
    expect((await post('<html>', 'text/html')).status).toBe(415);
    expect((await post(new Uint8Array(MAX_PHOTO_BYTES + 1), 'image/jpeg')).status).toBe(413);
    const ok = await post(new Uint8Array([1, 2, 3]), 'image/jpeg');
    expect(ok.status).toBe(201);
    const back = await web('/api/photos/' + ((await ok.json()) as { id: string }).id);
    expect(back.headers.get('cache-control')).toMatch(/private/);
    expect(back.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await web('/api/photos/..%2Fdoc.json')).status).toBe(404);
  });

  it('files log rows by month and reads them back newest first across months', async () => {
    const blobs = memoryBlobs();
    const s = testSite(blobs).store();
    await s.open();
    await s.appendLog({ itemId: 'a', name: 'Kettle', what: 'moved', at: '2026-01-31T10:00:00Z' });
    await s.appendLog({ itemId: 'a', name: 'Kettle', what: 'qty', at: '2026-02-01T10:00:00Z' });
    await s.appendLog({ itemId: 'b', name: 'Lamp', what: 'gone', at: '2026-02-02T10:00:00Z' });
    expect(await blobs.keys('log/')).toEqual(['log/2026-01.json', 'log/2026-02.json']);
    expect((await s.readLog()).map((l) => l.what)).toEqual(['gone', 'qty', 'moved']);
    expect((await s.readLog({ limit: 2 })).map((l) => l.what)).toEqual(['gone', 'qty']);
    expect((await s.readLog({ itemId: 'a' })).map((l) => l.what)).toEqual(['qty', 'moved']);
  });

  it('keeps every log row when many arrive at once', async () => {
    const s = testSite(memoryBlobs()).store();
    await s.open();
    await Promise.all([1, 2, 3, 4, 5].map((n) => s.appendLog({ itemId: 'a', name: 'Kettle', what: 'qty', to: String(n), at: '2026-02-01T10:00:00Z' })));
    expect(await s.readLog()).toHaveLength(5);
  });
});

describe('history rows sent with a batch', () => {
  const T1 = '2026-01-15T10:00:00Z';
  const T2 = '2026-02-15T10:00:00Z';
  type Row = { id: string; itemId: string; what: string; at: string; from?: string };
  type Done = { records: unknown[]; log: Row[]; unlogged: Row[] };

  /** A site with a kettle listed twice, and a way to make every save of the log fail. */
  async function site() {
    const inner = memoryBlobs();
    const state = { logDown: false, logSaves: 0 };
    const blobs: Blobs = {
      ...inner,
      async set(key, text, was) {
        if (key.startsWith('log/')) {
          if (state.logDown) throw new Error('the log store is down');
          state.logSaves += 1;
        }
        return inner.set(key, text, was);
      },
    };
    const web = browser(testSite(blobs).handle);
    const post = (path: string, body: unknown) => web(path, { method: 'POST', body: JSON.stringify(body), headers: { 'x-stowage': '1' } });
    const get = async <T>(path: string): Promise<T> => (await (await web(path)).json()) as T;
    await post('/api/data', { ops: [{ op: 'addItem', id: 'a', body: thing('Kettle') }, { op: 'addItem', id: 'b', body: thing('Blue kettle') }] });
    return { state, post, get };
  }
  const merge = { op: 'mergeItems', id: 'a', rev: 1, from: [{ id: 'b', rev: 1 }] };
  const moved = { itemId: 'a', name: 'Kettle', what: 'moved', from: 'Flat', to: 'Boat' };

  it('writes them once the list is saved, each with an id and a time, and says so', async () => {
    const { post, get } = await site();
    const res = await post('/api/data', { ops: [{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], log: [{ ...moved, at: T1 }, { itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2', id: 'mine-1' }] });
    expect(res.status).toBe(200);
    const done = (await res.json()) as Done;
    expect(done.unlogged).toEqual([]);
    expect(done.log.map((r) => [r.what, r.at === T1, !!r.id])).toEqual([['moved', true, true], ['qty', false, true]]);
    expect(done.log[1]!.id).toBe('mine-1');
    expect((await get<Row[]>('/api/log')).map((r) => r.id).sort()).toEqual(done.log.map((r) => r.id).sort());
  });

  it('writes none when the batch is refused, and leaves the list as it was', async () => {
    const { post, get } = await site();
    await post('/api/data', { ops: [{ op: 'patchItem', id: 'b', patch: { notes: 'from the phone' } }] });
    const before = await get<{ items: unknown[] }>('/api/data');
    const res = await post('/api/data', { ops: [{ op: 'addItem', id: 'lamp', body: thing('Lamp') }, merge], log: [moved] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'conflict', id: 'b', at: 1 });
    expect(await get('/api/data')).toEqual(before);
    expect(await get('/api/log')).toEqual([]);
  });

  it('refuses a malformed row before anything is written, and says which', async () => {
    const { post, get } = await site();
    const res = await post('/api/data', { ops: [{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], log: [moved, { itemId: 'a', what: 'moved' }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ at: 1, in: 'log' });
    expect((await post('/api/data', { ops: [merge], log: 'rows' })).status).toBe(400);
    expect((await get<{ items: { rev: number }[] }>('/api/data')).items.map((i) => i.rev)).toEqual([1, 1]);
    expect(await get('/api/log')).toEqual([]);
  });

  it('writes a merge’s own history row, and reading the survivor’s history returns the merged record’s earlier rows as well', async () => {
    const { post, get } = await site();
    await post('/api/log', { itemId: 'b', name: 'Blue kettle', what: 'moved', from: 'Flat', to: 'Boat', at: T1 });
    await post('/api/log', { itemId: 'a', name: 'Kettle', what: 'qty', from: '1', to: '2', at: T1 });
    await post('/api/log', { itemId: 'zzz', name: 'Lamp', what: 'gone', at: T1 });
    const res = await post('/api/data', { ops: [merge] });
    expect(res.status).toBe(200);
    const done = (await res.json()) as Done;
    expect(done.log).toMatchObject([{ itemId: 'a', name: 'Kettle', what: 'merged', from: 'b', note: 'Blue kettle' }]);
    expect((await get<{ items: { id: string }[] }>('/api/data')).items.map((i) => i.id)).toEqual(['a']);
    const mine = await get<Row[]>('/api/log?itemId=a');
    expect(mine.map((r) => [r.itemId, r.what])).toEqual([['a', 'merged'], ['b', 'moved'], ['a', 'qty']]);
    expect(mine.filter((r) => r.itemId === 'b')).toHaveLength(1);
    expect(await get<Row[]>('/api/log?itemId=a&limit=1')).toMatchObject([{ what: 'merged' }]);
    expect(await get<Row[]>('/api/log?itemId=b')).toMatchObject([{ what: 'moved' }]);
  });

  it('says which photos will not fit, and writes nothing', async () => {
    const { post, get } = await site();
    const six = (p: string) => Array.from({ length: 6 }, (_, n) => `${p}${n + 1}`);
    await post('/api/data', { ops: [{ op: 'patchItem', id: 'a', patch: { photos: six('a') } }, { op: 'patchItem', id: 'b', patch: { photos: six('b') } }] });
    const full = { ...merge, rev: 2, from: [{ id: 'b', rev: 2 }] };
    const res = await post('/api/data', { ops: [full] });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'cannot_merge', why: 'photos', id: 'a', over: ['b5', 'b6'], at: 0, message: expect.stringContaining('2 photos will not fit') });
    expect((await get<{ items: unknown[] }>('/api/data')).items).toHaveLength(2);
    expect(await get('/api/log')).toEqual([]);
    const ok = await post('/api/data', { ops: [{ ...full, photos: [...six('a').slice(0, 5), ...six('b').slice(0, 5)] }] });
    expect(ok.status).toBe(200);
    expect((await get<{ items: { photos: string[] }[] }>('/api/data')).items[0]!.photos).toHaveLength(10);
  });

  it('when the list saves and the log does not: says which rows were not written, and sending them again writes each once', async () => {
    const { state, post, get } = await site();
    state.logDown = true;
    const res = await post('/api/data', { ops: [merge], log: [{ ...moved, at: T1 }, { ...moved, what: 'qty', at: T2 }] });
    expect(res.status).toBe(200);
    const done = (await res.json()) as Done;
    // The list did save.
    expect((await get<{ items: { id: string; rev: number }[] }>('/api/data')).items).toMatchObject([{ id: 'a', rev: 2 }]);
    // All three rows are handed back whole: the merge's own and the caller's two.
    expect(done.log).toEqual([]);
    expect(done.unlogged.map((r) => r.what).sort()).toEqual(['merged', 'moved', 'qty']);
    expect(done.unlogged.every((r) => r.id && r.at && r.itemId === 'a')).toBe(true);
    expect(await get('/api/log')).toEqual([]);

    state.logDown = false;
    const again = await post('/api/log', { rows: done.unlogged });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ log: done.unlogged, unlogged: [] });
    const saves = state.logSaves;
    // A second send of the same rows, as after a reply that never arrived, writes nothing.
    expect(await (await post('/api/log', { rows: done.unlogged })).json()).toMatchObject({ unlogged: [] });
    expect(state.logSaves).toBe(saves);
    const rows = await get<Row[]>('/api/log');
    expect(rows.map((r) => r.id).sort()).toEqual(done.unlogged.map((r) => r.id).sort());
  });

  it('the store sends rows the site could not write once more itself, and hands back what is still unwritten', async () => {
    const inner = memoryBlobs();
    let failures = 0;
    const blobs: Blobs = { ...inner, set: async (key, text, was) => (key.startsWith('log/') && failures-- > 0 ? Promise.reject(new Error('down')) : inner.set(key, text, was)) };
    const s = testSite(blobs).store();
    await s.open();
    const row = { itemId: 'a', name: 'Kettle', what: 'moved' as const, from: 'Flat', to: 'Boat', at: T1 };
    // The log fails once: the store's second send gets the row in, and the caller has nothing to do.
    failures = 1;
    const first = await s.batch([{ op: 'addItem', id: 'a', body: thing('Kettle') }], [row]);
    expect(first.unlogged).toEqual([]);
    expect(first.log).toMatchObject([{ what: 'moved', at: T1 }]);
    expect(await s.readLog()).toHaveLength(1);
    // The log fails twice: the list is saved, and the row comes back to be sent later.
    failures = 2;
    const second = await s.batch([{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], [{ ...row, what: 'qty', at: T2 }]);
    expect(s.snapshot().items).toMatchObject([{ qty: 2, rev: 2 }]);
    expect(second.log).toEqual([]);
    expect(second.unlogged).toMatchObject([{ what: 'qty', at: T2 }]);
    expect(await s.readLog()).toHaveLength(1);
    await s.appendLog(second.unlogged[0]!);
    await s.appendLog(second.unlogged[0]!);
    expect((await s.readLog()).map((l) => l.what)).toEqual(['qty', 'moved']);
  });

  it('writes a row named twice in one request once, whatever times its copies carry', async () => {
    const { post, get } = await site();
    const res = await post('/api/data', { ops: [{ op: 'patchItem', id: 'a', patch: { qty: 2 }, rev: 1 }], log: [{ ...moved, id: 'dup', at: T1 }, { ...moved, id: 'dup', at: T2 }, { ...moved, id: 'dup', at: T2 }] });
    const done = (await res.json()) as Done;
    expect(done.log).toMatchObject([{ id: 'dup', at: T1 }]);
    expect(await get('/api/log')).toMatchObject([{ id: 'dup', at: T1 }]);
  });

  it('hands back only the rows of the month that did not save', async () => {
    const inner = memoryBlobs();
    const blobs: Blobs = { ...inner, set: async (key, text, was) => (key === 'log/2026-02.json' ? Promise.reject(new Error('down')) : inner.set(key, text, was)) };
    const web = browser(testSite(blobs).handle);
    const res = await web('/api/data', { method: 'POST', headers: { 'x-stowage': '1' }, body: JSON.stringify({ ops: [{ op: 'addItem', id: 'a', body: thing('Kettle') }], log: [{ ...moved, at: T1 }, { ...moved, at: T2 }] }) });
    const done = (await res.json()) as Done;
    expect(done.log.map((r) => r.at)).toEqual([T1]);
    expect(done.unlogged.map((r) => r.at)).toEqual([T2]);
  });

  it('writes a single row sent twice with the same id once, and tells a failed row apart from a saved one', async () => {
    const { state, post, get } = await site();
    const first = await post('/api/log', { ...moved, id: 'row-1', at: T1 });
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ id: 'row-1', at: T1 });
    expect((await post('/api/log', { ...moved, id: 'row-1', at: T1 })).status).toBe(200);
    expect(await get('/api/log')).toHaveLength(1);
    state.logDown = true;
    const failed = await post('/api/log', { ...moved, id: 'row-2', at: T1 });
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: 'busy', unlogged: [{ id: 'row-2' }] });
    expect((await post('/api/log', { rows: [{ itemId: 'a' }] })).status).toBe(400);
  });
});

describe.each([['memory', memoryBlobs], ['Netlify’s local Blobs', localNetlifyBlobs]] as [string, () => Blobs][])('two devices on one site, kept in %s', (name, make) => {
  // Netlify's local stand-in checks and then writes in two steps, so two writes at one moment can both pass there.
  // The real service is checked on a test deploy (see docs/site.md); here the two-at-once tests run on the memory copy.
  const atOnce = it.skipIf(name !== 'memory');

  atOnce('lets exactly one of two writes pinned to the same version through', async () => {
    const site = testSite(make());
    const phone = site.store();
    const laptop = site.store();
    await phone.open();
    const a = await phone.addItem(thing('Kettle'));
    await laptop.open();
    const res = await Promise.allSettled([phone.patchItem(a.id, { notes: 'phone' }, { rev: 1 }), laptop.patchItem(a.id, { notes: 'laptop' }, { rev: 1 })]);
    expect(res.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lost = res.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(ConflictError);
    await phone.refresh();
    await laptop.refresh();
    expect(phone.snapshot().items).toEqual(laptop.snapshot().items);
    expect(phone.snapshot().items[0]).toMatchObject({ rev: 2 });
    expect((lost.reason as ConflictError).current).toEqual(phone.snapshot().items[0]);
  });

  atOnce('keeps both of two changes to different records made at the same moment', async () => {
    const site = testSite(make());
    const phone = site.store();
    const laptop = site.store();
    await phone.open();
    await laptop.open();
    await Promise.all([phone.addItem(thing('Kettle'), 'k'), laptop.addItem(thing('Lamp'), 'l'), phone.patchSettings({ activeSort: null }), laptop.addSort({ id: 's', name: 'Spring', startedAt: '2026-03-01T00:00:00Z' })]);
    await phone.refresh();
    expect(phone.snapshot().items.map((i) => i.id).sort()).toEqual(['k', 'l']);
    expect(phone.snapshot().sorts).toHaveLength(1);
    expect(phone.snapshot().settings.rev).toBe(1);
  });

  it('shows one device what the other did, when it next asks or next writes', async () => {
    const site = testSite(make());
    const phone = site.store();
    const laptop = site.store();
    await phone.open();
    await laptop.open();
    let told = 0;
    laptop.subscribe(() => (told += 1));
    await laptop.refresh();
    expect(told).toBe(0);
    await phone.addItem(thing('Kettle'), 'k');
    await laptop.refresh();
    expect(told).toBe(1);
    expect(laptop.snapshot().items.map((i) => i.id)).toEqual(['k']);
    await phone.addItem(thing('Lamp'), 'l');
    await laptop.addItem(thing('Rug'), 'r');
    expect(laptop.snapshot().items.map((i) => i.id).sort()).toEqual(['k', 'l', 'r']);
  });
});

describe('a session that has ended', () => {
  it('tells the app, and saves nothing', async () => {
    const env = { passphrase: PASS };
    const handle = createApi({ blobs: memoryBlobs(), env: () => env });
    let out = 0;
    const { SiteStore } = await import('../store/site');
    const s = new SiteStore({ pollMs: 0, fetch: browser(handle), onSignedOut: () => (out += 1) });
    await s.open();
    env.passphrase = 'changed';
    await expect(s.addItem(thing('Kettle'))).rejects.toMatchObject({ code: 'signed_out' });
    expect(out).toBe(1);
    expect(s.snapshot().items).toEqual([]);
  });
});

describe('which store a deploy uses', () => {
  it('is the real one only for the published site', () => {
    expect(storeNameFor('production')).toBe('stowage');
    for (const c of ['deploy-preview', 'branch-deploy', 'dev', '', undefined]) expect(storeNameFor(c)).toBe('stowage-test');
  });
});

describe('reading photos', () => {
  const img = { type: 'image/jpeg', data: 'AAAA' };
  const row = { name: 'Blue kettle', type: 'thing', kind: 'kitchen', qty: 1, unit: 'each', lbEach: 2.2, sellsForUsd: 8, notes: '', photo: 1 };
  const post = (web: ReturnType<typeof browser>, body: unknown) => web('/api/scan', { method: 'POST', body: JSON.stringify(body), headers: { 'x-stowage': '1' } });

  it('is refused without signing in, and says so when the site has no key', async () => {
    const asked: unknown[] = [];
    const ask: Ask = async (images) => (asked.push(images), { out: { rows: [] }, model: 'm', usage: { inputTokens: 0, outputTokens: 0 } });
    const { handle } = testSite(memoryBlobs(), { passphrase: PASS }, ask);
    expect((await handle(at('/api/scan', { method: 'POST', body: JSON.stringify({ images: [img] }) }))).status).toBe(401);
    expect(asked).toEqual([]);
    const none = browser(testSite(memoryBlobs()).handle);
    const res = await post(none, { images: [img] });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'no_key' });
  });

  it('tells the page whether photos can be read', async () => {
    const ask: Ask = async () => ({ out: [], model: 'm', usage: { inputTokens: 0, outputTokens: 0 } });
    expect(await (await testSite(memoryBlobs(), { passphrase: PASS }, ask).handle(at('/api/session'))).json()).toMatchObject({ scan: true });
    expect(await (await createApi({ blobs: memoryBlobs(), env: () => ({}), ask }).call(null, at('/api/session'))).json()).toMatchObject({ scan: false });
  });

  it('sends the fixed prompt with the user’s own kinds, and cleans what comes back', async () => {
    let seen = '';
    const ask: Ask = async (images, prompt) => {
      seen = prompt;
      return { out: { rows: [row, { ...row, name: '', kind: 'x' }, { ...row, name: 'Mug', kind: 'not-a-kind', lbEach: -4, photo: 9 }] }, model: 'the-model', usage: { inputTokens: 1200, outputTokens: 80 } };
    };
    const site = testSite(memoryBlobs(), { passphrase: PASS }, ask);
    const s = site.store();
    await s.open();
    await s.patchSettings({ kinds: [{ id: 'kitchen', label: 'Kitchen things' }] });
    const res = await post(browser(site.handle), { images: [img, img] });
    expect(res.status).toBe(200);
    expect(seen).toContain('The 2 images are photos');
    expect(seen).toContain('kitchen (Kitchen things)');
    expect(await res.json()).toEqual({
      rows: [
        { on: true, name: 'Blue kettle', type: 'thing', kind: 'kitchen', qty: 1, unit: '', lbEach: 2.2, sells: 8, notes: '', photo: 0 },
        { on: true, name: 'Mug', type: 'thing', kind: '', qty: 1, unit: '', lbEach: null, sells: 8, notes: '', photo: 0 },
      ],
      model: 'the-model',
      usage: { inputTokens: 1200, outputTokens: 80 },
    });
    expect(s.snapshot().items).toEqual([]);
    await s.refresh();
    expect(s.snapshot().items).toEqual([]);
  });

  it('takes one to four pictures of a kind Claude reads, and nothing else', async () => {
    const ask: Ask = async () => ({ out: [], model: 'm', usage: { inputTokens: 0, outputTokens: 0 } });
    const web = browser(testSite(memoryBlobs(), { passphrase: PASS }, ask).handle);
    expect((await post(web, { images: [] })).status).toBe(400);
    expect((await post(web, { images: [img, img, img, img, img] })).status).toBe(400);
    expect((await post(web, { images: [{ type: 'image/heic', data: 'AAAA' }] })).status).toBe(415);
    expect((await post(web, { images: [{ type: 'image/jpeg', data: 'not base64!' }] })).status).toBe(415);
    expect((await post(web, { images: [img, img, img, img] })).status).toBe(200);
  });

  it('passes on why a photo could not be read', async () => {
    const ask: Ask = async () => {
      throw new ScanError('refused', 422);
    };
    const res = await post(browser(testSite(memoryBlobs(), { passphrase: PASS }, ask).handle), { images: [img] });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'refused' });
  });
});
