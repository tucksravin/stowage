// Netlify Blobs behind the `Blobs` interface. Every read asks for strong consistency, and every text save is conditional,
// so the version check happens at Netlify and not in a function that may be running twice.

import { getStore, type GetStoreOptions } from '@netlify/blobs';
import type { Blobs } from './blobs';

/**
 * Which store a deploy uses. Netlify shares a named store between every deploy of a site, previews included,
 * so only the published site may use the real one.
 */
export const storeNameFor = (deployContext: string | undefined): string => (deployContext === 'production' ? 'stowage' : 'stowage-test');

export function netlifyBlobs(name: string, opts: Partial<GetStoreOptions> = {}): Blobs {
  const store = getStore({ ...opts, name, consistency: 'strong' } as GetStoreOptions);
  return {
    async get(key) {
      const got = await store.getWithMetadata(key, { type: 'text' });
      return got && got.etag ? { text: got.data, etag: got.etag } : null;
    },
    async set(key, text, was) {
      const r = was === null ? await store.set(key, text, { onlyIfNew: true }) : await store.set(key, text, { onlyIfMatch: was });
      return r.modified ? (r.etag ?? null) : null;
    },
    async getBytes(key) {
      const got = await store.getWithMetadata(key, { type: 'arrayBuffer' });
      return got ? { bytes: got.data, type: String(got.metadata.type ?? '') } : null;
    },
    async setBytes(key, bytes, type) {
      await store.set(key, bytes, { metadata: { type } });
    },
    remove: (key) => store.delete(key),
    async keys(prefix) {
      return (await store.list({ prefix })).blobs.map((b) => b.key);
    },
  };
}
