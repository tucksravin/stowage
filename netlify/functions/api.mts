// Everything the app saves and reads on the site, apart from signing in. The work is in src/lib/server/api.ts.
import type { Config, Context } from '@netlify/functions';
import { createApi } from '../../src/lib/server/api';
import { netlifyBlobs, storeNameFor } from '../../src/lib/server/netlify';

declare const process: { env: Record<string, string | undefined> };

export default async (req: Request, context: Context): Promise<Response> =>
  createApi({
    blobs: netlifyBlobs(storeNameFor(context.deploy?.context)),
    env: () => ({ passphrase: process.env.STOWAGE_PASSPHRASE, token: process.env.STOWAGE_TOKEN }),
  })(req);

export const config: Config = { path: '/api/*', excludedPath: ['/api/session', '/api/scan'] };
