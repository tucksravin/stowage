// Reading photos with Claude. The key is the site owner's, from the site's environment; it never reaches the browser.

import Anthropic from '@anthropic-ai/sdk';
import { SCAN_SCHEMA } from '../model/scan';

/** The model that reads the photos. */
export const SCAN_MODEL = 'claude-opus-5-5';

export interface ScanImage {
  type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  /** Base64. */
  data: string;
}

export interface ScanAnswer {
  /** What came back, parsed, not yet cleaned. */
  out: unknown;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/** Why a scan gave nothing, in a form the page can put into words. */
export class ScanError extends Error {
  constructor(readonly code: 'bad_key' | 'busy' | 'image_rejected' | 'refused' | 'cut_short' | 'failed', readonly status: number) {
    super(code);
    this.name = 'ScanError';
  }
}

export type Ask = (images: ScanImage[], prompt: string) => Promise<ScanAnswer>;

/** Ask Claude about the photos, with the fixed prompt, and get rows back in the fixed shape. */
export function askClaude(apiKey: string): Ask {
  // A function has 60 seconds in all. One try, and give up in time to say so.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 50_000 });
  return async (images, prompt) => {
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await client.beta.messages.create({
        model: SCAN_MODEL,
        max_tokens: 8000,
        // Listing what is in a picture is routine work: low effort keeps it quick and cheap.
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCAN_SCHEMA } },
        // If the model declines a picture, let the API try its own fallback before giving up.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        messages: [
          {
            role: 'user',
            content: [
              ...images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.type, data: i.data } })),
              { type: 'text' as const, text: prompt },
            ],
          },
        ],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ScanError('bad_key', 502);
      if (e instanceof Anthropic.RateLimitError) throw new ScanError('busy', 429);
      if (e instanceof Anthropic.BadRequestError) throw new ScanError('image_rejected', 422);
      throw new ScanError('failed', 502);
    }
    if (res.stop_reason === 'refusal') throw new ScanError('refused', 422);
    if (res.stop_reason === 'max_tokens') throw new ScanError('cut_short', 502);
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let out: unknown;
    try {
      out = JSON.parse(text);
    } catch {
      throw new ScanError('failed', 502);
    }
    return { out, model: res.model, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
  };
}
