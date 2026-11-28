// The little the site's functions need from a place to keep things. Netlify Blobs sits behind it on the site;
// a copy in memory sits behind it in tests. Reads are always the latest: a read that feeds a write must be.

export interface Blobs {
  /** Text and the tag that names this exact version of it. Null when nothing is there. */
  get(key: string): Promise<{ text: string; etag: string } | null>;
  /**
   * Save text only if the key still holds the version tagged `was` (null: only if nothing is there).
   * The check happens where the data lives. Resolves to the new tag, or null when the save was refused.
   */
  set(key: string, text: string, was: string | null): Promise<string | null>;
  getBytes(key: string): Promise<{ bytes: ArrayBuffer; type: string } | null>;
  setBytes(key: string, bytes: ArrayBuffer, type: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** Every key that starts with `prefix`. */
  keys(prefix: string): Promise<string[]>;
}

/** Kept in memory, with a pause in every call so that calls made together really do interleave. */
export function memoryBlobs(): Blobs {
  const texts = new Map<string, { text: string; etag: string }>();
  const bytes = new Map<string, { bytes: ArrayBuffer; type: string }>();
  let n = 0;
  const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return {
    async get(key) {
      await pause();
      return texts.get(key) ?? null;
    },
    async set(key, text, was) {
      await pause();
      const cur = texts.get(key);
      if ((cur?.etag ?? null) !== was) return null;
      const etag = `"m${(n += 1)}"`;
      texts.set(key, { text, etag });
      return etag;
    },
    async getBytes(key) {
      await pause();
      return bytes.get(key) ?? null;
    },
    async setBytes(key, b, type) {
      await pause();
      bytes.set(key, { bytes: b, type });
    },
    async remove(key) {
      await pause();
      texts.delete(key);
      bytes.delete(key);
    },
    async keys(prefix) {
      await pause();
      return [...texts.keys(), ...bytes.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}
