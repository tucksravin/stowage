// Signing in and out. Its own function so that guesses at the passphrase can be rate limited by Netlify.
import type { Config, Context } from '@netlify/functions';
import { createApi } from '../../src/lib/server/api';
import { netlifyBlobs, storeNameFor } from '../../src/lib/server/netlify';

declare const process: { env: Record<string, string | undefined> };

export default async (req: Request, context: Context): Promise<Response> =>
  createApi({
    blobs: netlifyBlobs(storeNameFor(context.deploy?.context)),
    env: () => ({ passphrase: process.env.STOWAGE_PASSPHRASE, token: process.env.STOWAGE_TOKEN }),
  })(req);

export const config: Config = {
  path: '/api/session',
  // At most 10 requests a minute from one address; after that Netlify answers 429 without running this.
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 10 },
};
