// Where the list is kept on this visit: on the device, or on the site behind its passphrase.

/** What the site said when asked: no shared list here, signed in, signed out, or no answer. */
export type Probe = 'none' | 'signedIn' | 'signedOut' | 'unreachable';
export type Mode = 'device' | 'site' | 'signin' | 'unreachable';

export interface ModeMemory {
  /** This browser has signed in to the shared list before. */
  usedSite: boolean;
  /** The person asked to keep a list on this device only. */
  choseDevice: boolean;
}

/**
 * Pick the mode. A site with no passphrase set, or no site side at all, means the device, with no setup.
 * Someone who has used the shared list is never dropped onto an empty device list because the site did not answer.
 */
export function pickMode(probe: Probe, mem: ModeMemory): Mode {
  if (probe === 'none' || mem.choseDevice) return 'device';
  if (probe === 'signedIn') return 'site';
  if (probe === 'signedOut') return 'signin';
  return mem.usedSite ? 'unreachable' : 'device';
}

/** Read the answer from `/api/session`: its status, and its body if that was JSON. */
export function readProbe(status: number, body: unknown): Probe {
  if (status === 429 || status >= 500) return 'unreachable';
  const b = body as { configured?: unknown; signedIn?: unknown } | null;
  if (status !== 200 || !b || typeof b.configured !== 'boolean') return 'none';
  if (!b.configured) return 'none';
  return b.signedIn === true ? 'signedIn' : 'signedOut';
}
