// The site's side of Stowage: one handler from a web request to a web response.
// It holds no state of its own. Everything is behind the passphrase; with no passphrase set, nothing is served.

import { newId } from '../model/format';
import type { LogEntry } from '../model/types';
import { kindsOf } from '../model/kinds';
import { cleanRows, MAX_SCAN_PHOTOS, scanPrompt } from '../model/scan';
import { applyWrites, checkOp, emptyDoc, type Doc, type WriteOp } from '../model/writes';
import { checkSession, COOKIE, readCookie, same, SESSION_DAYS, sessionCookie, signSession } from './auth';
import type { Blobs } from './blobs';
import { ScanError, type Ask, type ScanImage } from './scan';

export interface ApiEnv {
  /** What a person types to sign in. Not set: every request is refused. */
  passphrase?: string;
  /** A second way in, for scripts: sent as `Authorization: Bearer <token>`. Not set: there is none. */
  token?: string;
}

export interface ApiDeps {
  blobs: Blobs;
  /** Read on each request, so a changed variable is picked up. */
  env: () => ApiEnv;
  now?: () => Date;
  /** How to read photos. Not given: this site does not read photos. */
  ask?: Ask;
}

const DOC = 'doc.json';
/** Photos go through a function, whose body limit is 6 MB, less for binary. Shrunk photos are well under this. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
/** Photos to read arrive as Base64 inside JSON, all in one request, under the function's 6 MB. */
const MAX_SCAN_BYTES = 5.5 * 1024 * 1024;
const SCAN_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const fail = (status: number, code: string, message: string): Response => json({ code, message }, status);

async function readJson(req: Request, max = MAX_JSON_BYTES): Promise<unknown> {
  const text = await req.text();
  if (text.length > max) throw new Error('too big');
  return JSON.parse(text) as unknown;
}

/** Wait a little, longer each time and never the same twice, so writers that collided do not collide again. */
const backOff = (tries: number): Promise<void> => new Promise((r) => setTimeout(r, Math.random() * 40 * (tries + 1)));
const TRIES = 12;

const logKey = (at: string): string => `log/${/^\d{4}-\d{2}/.test(at) ? at.slice(0, 7) : '0000-00'}.json`;

export function createApi({ blobs, env, now = () => new Date(), ask }: ApiDeps): (req: Request) => Promise<Response> {
  async function readDoc(): Promise<{ doc: Doc; etag: string | null }> {
    const got = await blobs.get(DOC);
    return got ? { doc: JSON.parse(got.text) as Doc, etag: got.etag } : { doc: emptyDoc(), etag: null };
  }

  /** Who is asking? A signed-in browser, a script with the token, or nobody. */
  async function caller(req: Request, e: ApiEnv): Promise<'session' | 'token' | null> {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    if (bearer) return e.token && (await same(bearer, e.token)) ? 'token' : null;
    const cookie = readCookie(req.headers.get('cookie'), COOKIE);
    return cookie && e.passphrase && (await checkSession(e.passphrase, cookie, now().getTime())) ? 'session' : null;
  }

  async function session(req: Request, e: ApiEnv): Promise<Response> {
    if (req.method === 'GET') return json({ configured: !!e.passphrase, signedIn: !!e.passphrase && !!(await caller(req, e)), scan: !!e.passphrase && !!ask });
    if (req.method === 'DELETE') return new Response(null, { status: 204, headers: { 'set-cookie': sessionCookie('') } });
    if (req.method !== 'POST') return fail(405, 'method', 'Not that way.');
    if (!e.passphrase) return fail(503, 'not_configured', 'No passphrase is set on this site.');
    let given: unknown;
    try {
      given = ((await readJson(req)) as { passphrase?: unknown }).passphrase;
    } catch {
      return fail(400, 'bad_request', 'Send {"passphrase": "..."}.');
    }
    if (typeof given !== 'string' || !(await same(given, e.passphrase))) return fail(401, 'wrong', 'That is not the passphrase.');
    const until = now().getTime() + SESSION_DAYS * 86400_000;
    return new Response(null, { status: 204, headers: { 'set-cookie': sessionCookie(await signSession(e.passphrase, until)) } });
  }

  async function data(req: Request): Promise<Response> {
    if (req.method === 'GET') {
      const { doc, etag } = await readDoc();
      const tag = etag ?? '"empty"';
      if (req.headers.get('if-none-match') === tag) return new Response(null, { status: 304, headers: { etag: tag } });
      return json(doc, 200, { etag: tag });
    }
    if (req.method !== 'POST') return fail(405, 'method', 'Not that way.');
    let ops: unknown;
    try {
      ops = ((await readJson(req)) as { ops?: unknown }).ops;
    } catch {
      return fail(400, 'bad_request', 'Send {"ops": [...]}.');
    }
    if (!Array.isArray(ops) || !ops.length || ops.length > 2000) return fail(400, 'bad_request', 'Send {"ops": [...]}, 1 to 2000 changes.');
    for (const [at, w] of ops.entries()) {
      const why = checkOp(w);
      if (why) return json({ code: 'bad_request', message: why, at }, 400);
    }
    // Read the latest, apply the rules, and save only if nobody saved in between. If somebody did, start again from theirs.
    for (let tries = 0; tries < TRIES; tries += 1) {
      if (tries) await backOff(tries);
      const { doc, etag } = await readDoc();
      const r = applyWrites(doc, ops as WriteOp[], now().toISOString());
      if (!r.ok) return json(r, r.code === 'conflict' ? 409 : 404);
      if (r.doc === doc) return json({ records: r.records, etag: etag ?? '"empty"', was: etag ?? '"empty"' });
      const saved = await blobs.set(DOC, JSON.stringify(r.doc), etag);
      if (saved) return json({ records: r.records, etag: saved, was: etag ?? '"empty"' });
    }
    return fail(503, 'busy', 'Too many changes at once. Try again.');
  }

  async function log(req: Request, url: URL): Promise<Response> {
    if (req.method === 'GET') {
      const itemId = url.searchParams.get('itemId');
      const limit = Number(url.searchParams.get('limit')) || Infinity;
      const months = (await blobs.keys('log/')).sort().reverse();
      let rows: LogEntry[] = [];
      for (const key of months) {
        const got = await blobs.get(key);
        let page = got ? (JSON.parse(got.text) as LogEntry[]) : [];
        if (itemId) page = page.filter((r) => r.itemId === itemId);
        rows = rows.concat(page.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)));
        if (rows.length >= limit) break;
      }
      return json(rows.slice(0, limit));
    }
    if (req.method !== 'POST') return fail(405, 'method', 'Not that way.');
    let e: Record<string, unknown>;
    try {
      e = (await readJson(req)) as Record<string, unknown>;
    } catch {
      return fail(400, 'bad_request', 'Send a log row.');
    }
    if (typeof e?.itemId !== 'string' || typeof e.name !== 'string' || typeof e.what !== 'string') return fail(400, 'bad_request', 'A log row needs itemId, name and what.');
    const full = { ...e, id: newId('l'), at: typeof e.at === 'string' && e.at ? e.at : now().toISOString() } as LogEntry;
    const key = logKey(full.at);
    for (let tries = 0; tries < TRIES; tries += 1) {
      if (tries) await backOff(tries);
      const got = await blobs.get(key);
      const rows = got ? (JSON.parse(got.text) as LogEntry[]) : [];
      if (await blobs.set(key, JSON.stringify([...rows, full]), got?.etag ?? null)) return json(full, 201);
    }
    return fail(503, 'busy', 'Too many changes at once. Try again.');
  }

  async function photos(req: Request, id: string | undefined): Promise<Response> {
    if (!id) {
      if (req.method !== 'POST') return fail(405, 'method', 'Not that way.');
      const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!PHOTO_TYPES.includes(type)) return fail(415, 'not_a_photo', 'Send a JPEG, PNG, WebP, GIF, HEIC or AVIF picture.');
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return fail(400, 'bad_request', 'The picture is empty.');
      if (bytes.byteLength > MAX_PHOTO_BYTES) return fail(413, 'too_big', 'That picture is over 4 MB.');
      const newPhoto = newId('p');
      await blobs.setBytes(`photos/${newPhoto}`, bytes, type);
      return json({ id: newPhoto }, 201);
    }
    if (!ID.test(id)) return fail(404, 'not_found', 'No such photo.');
    if (req.method === 'GET') {
      const got = await blobs.getBytes(`photos/${id}`);
      if (!got) return fail(404, 'not_found', 'No such photo.');
      return new Response(got.bytes, {
        headers: {
          'content-type': PHOTO_TYPES.includes(got.type) ? got.type : 'application/octet-stream',
          // A photo never changes under its id, so the browser may keep it. Private: never a shared cache.
          'cache-control': 'private, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'",
        },
      });
    }
    if (req.method === 'DELETE') {
      await blobs.remove(`photos/${id}`);
      return new Response(null, { status: 204 });
    }
    return fail(405, 'method', 'Not that way.');
  }

  /** Photos in, suggested rows out. Nothing is saved here. */
  async function scan(req: Request): Promise<Response> {
    if (req.method !== 'POST') return fail(405, 'method', 'Not that way.');
    if (!ask) return fail(503, 'no_key', 'This site is not set up to read photos.');
    let images: unknown;
    try {
      images = ((await readJson(req, MAX_SCAN_BYTES)) as { images?: unknown }).images;
    } catch {
      return fail(413, 'too_big', 'Those photos are too big to send together. Try fewer.');
    }
    if (!Array.isArray(images) || !images.length || images.length > MAX_SCAN_PHOTOS) return fail(400, 'bad_request', `Send 1 to ${MAX_SCAN_PHOTOS} photos.`);
    for (const i of images as Partial<ScanImage>[]) {
      if (!i || !SCAN_TYPES.includes(i.type ?? '') || typeof i.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(i.data)) {
        return fail(415, 'image_rejected', 'Send JPEG, PNG, WebP or GIF pictures.');
      }
    }
    const kinds = kindsOf((await readDoc()).doc.settings);
    try {
      const got = await ask(images as ScanImage[], scanPrompt(images.length, kinds));
      return json({ rows: cleanRows(got.out, images.length, kinds), model: got.model, usage: got.usage });
    } catch (e) {
      if (e instanceof ScanError) return fail(e.status, e.code, 'The photo could not be read.');
      throw e;
    }
  }

  return async function handle(req: Request): Promise<Response> {
    try {
      const url = new URL(req.url);
      const path = url.pathname.replace(/\/+$/, '');
      const e = env();
      if (path === '/api/session') return await session(req, e);
      // Fail closed: with no passphrase set there is no way in at all, token or not.
      if (!e.passphrase) return fail(503, 'not_configured', 'No passphrase is set on this site.');
      const who = await caller(req, e);
      if (!who) return fail(401, 'signed_out', 'Sign in first.');
      // A browser sends the cookie by itself, so a change must also carry a header that only this app's own page can add.
      if (who === 'session' && req.method !== 'GET' && req.headers.get('x-stowage') !== '1') return fail(403, 'forbidden', 'Not from here.');
      if (path === '/api/data') return await data(req);
      if (path === '/api/log') return await log(req, url);
      if (path === '/api/photos') return await photos(req, undefined);
      if (path.startsWith('/api/photos/')) return await photos(req, path.slice('/api/photos/'.length));
      if (path === '/api/scan') return await scan(req);
      return fail(404, 'not_found', 'Nothing here.');
    } catch {
      return fail(500, 'error', 'Something went wrong on the site.');
    }
  };
}
