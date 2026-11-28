// Reading photos. Its own function: it is the only one that calls the Anthropic API, and it has its own rate limit.
import type { Config, Context } from '@netlify/functions';
import { createApi } from '../../src/lib/server/api';
import { netlifyBlobs, storeNameFor } from '../../src/lib/server/netlify';
import { askClaude } from '../../src/lib/server/scan';

declare const process: { env: Record<string, string | undefined> };

export default async (req: Request, context: Context): Promise<Response> => {
  const key = process.env.ANTHROPIC_API_KEY;
  return createApi({
    blobs: netlifyBlobs(storeNameFor(context.deploy?.context)),
    env: () => ({ passphrase: process.env.STOWAGE_PASSPHRASE, token: process.env.STOWAGE_TOKEN }),
    ask: key ? askClaude(key) : undefined,
  })(req);
};

export const config: Config = {
  path: '/api/scan',
  // Each request spends money on the owner's key. At most 12 a minute from one address.
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 12 },
};
