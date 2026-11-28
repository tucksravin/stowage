// The page's side of adding from a photo: send the pictures to the site, get suggested rows back.

import { MAX_SCAN_PHOTOS, type ScanRow } from '../model';

export interface ScanResult {
  rows: ScanRow[];
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/** Why a scan gave nothing, in words for the person. */
export class ScanFailed extends Error {}

/** Photos travel as text inside one request, which the site limits. Shrunk photos fit four at a time. */
const MAX_TOTAL_BYTES = 3.9 * 1024 * 1024;

const WORDS: Record<string, string> = {
  no_key: 'This site is not set up to read photos. Add things by hand.',
  bad_key: 'The site’s Anthropic API key was refused. Check the key in the site’s settings.',
  busy: 'Too many photos at once. Wait a minute and try again.',
  image_rejected: 'That photo couldn’t be read. Try another, or a JPEG.',
  refused: 'Claude declined that photo. Try a different one.',
  too_big: 'Those photos are too big to send together. Try fewer.',
  signed_out: 'You are signed out. Sign in again, then retry.',
};

async function base64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function scanPhotos(blobs: Blob[], signal?: AbortSignal): Promise<ScanResult> {
  const mine = blobs.slice(0, MAX_SCAN_PHOTOS);
  if (mine.reduce((n, b) => n + b.size, 0) > MAX_TOTAL_BYTES) throw new ScanFailed(WORDS.too_big);
  const images = await Promise.all(mine.map(async (b) => ({ type: b.type, data: await base64(b) })));
  let res: Response;
  try {
    res = await fetch('/api/scan', { method: 'POST', credentials: 'same-origin', signal, headers: { 'content-type': 'application/json', 'x-stowage': '1' }, body: JSON.stringify({ images }) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ScanFailed('The site could not be reached. Check the connection and try again.');
  }
  if (res.status === 429) throw new ScanFailed(WORDS.busy);
  const body = (await res.json().catch(() => ({}))) as Partial<ScanResult> & { code?: string };
  if (!res.ok || !Array.isArray(body.rows)) throw new ScanFailed(WORDS[body.code ?? ''] ?? 'The photo couldn’t be read just now. Try again.');
  return body as ScanResult;
}
