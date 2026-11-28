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
