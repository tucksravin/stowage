// For tests: a site in this process. The real handler, a passphrase, and a browser's worth of cookie keeping.

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { SiteStore, type SiteOpts } from '../store/site';
import { createApi, type ApiEnv } from './api';
import type { Blobs } from './blobs';
import type { Ask } from './scan';
import { netlifyBlobs } from './netlify';

export const PASS = 'correct horse battery staple';

/** A `fetch` that talks to the handler as a signed-in browser would. It signs in on first use. */
export function browser(handle: (req: Request) => Promise<Response>, passphrase = PASS): NonNullable<SiteOpts['fetch']> {
  let cookie: Promise<string> | null = null;
  const signIn = async (): Promise<string> => {
    const res = await handle(new Request('https://site.test/api/session', { method: 'POST', body: JSON.stringify({ passphrase }) }));
    return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  return async (path, init = {}) => {
    cookie ??= signIn();
    const headers = new Headers(init.headers);
    headers.set('cookie', await cookie);
    return handle(new Request('https://site.test' + path, { ...init, headers }));
  };
}

export function testSite(blobs: Blobs, env: ApiEnv = { passphrase: PASS }, ask?: Ask) {
  const handle = createApi({ blobs, env: () => env, ask });
  return { handle, store: (opts: SiteOpts = {}) => new SiteStore({ pollMs: 0, fetch: browser(handle), ...opts }) };
}

let server: Promise<{ port: number }> | null = null;

/** Netlify's own stand-in for Blobs, on this machine, reached through Netlify's own client. A fresh store each call. */
export function localNetlifyBlobs(): Blobs {
  const name = 't' + Math.random().toString(36).slice(2);
  let real: Promise<Blobs> | null = null;
  const start = async (): Promise<Blobs> => {
    server ??= (async () => {
      const s = new BlobsServer({ directory: await mkdtemp(join(tmpdir(), 'stowage-blobs-')), token: 'test' });
      return s.start();
    })();
    const url = `http://localhost:${(await server).port}`;
    return netlifyBlobs(name, { siteID: 'site', token: 'test', edgeURL: url, uncachedEdgeURL: url });
  };
  const b = (): Promise<Blobs> => (real ??= start());
  return {
    get: async (k) => (await b()).get(k),
    set: async (k, t, w) => (await b()).set(k, t, w),
    getBytes: async (k) => (await b()).getBytes(k),
    setBytes: async (k, x, t) => (await b()).setBytes(k, x, t),
    remove: async (k) => (await b()).remove(k),
    keys: async (p) => (await b()).keys(p),
  };
}
