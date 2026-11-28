// Signing in. A passphrase is exchanged for a session: a signed note of when it runs out, kept in a cookie
// the page's scripts cannot read. Nothing is stored for it; changing the passphrase ends every session.

const enc = new TextEncoder();

const b64url = (buf: ArrayBuffer | Uint8Array): string => {
  let s = '';
  for (const b of new Uint8Array(buf as ArrayBuffer)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function hmac(secret: string | ArrayBuffer, message: string): Promise<ArrayBuffer> {
  const raw = typeof secret === 'string' ? enc.encode(secret) : secret;
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, enc.encode(message));
}

/** Are two secrets the same? Takes the same time whether or not they are, and whatever their lengths. */
export async function same(a: string, b: string): Promise<boolean> {
  const salt = crypto.getRandomValues(new Uint8Array(32)).buffer;
  const [x, y] = await Promise.all([hmac(salt, a), hmac(salt, b)]);
  const u = new Uint8Array(x);
  const v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i += 1) diff |= u[i]! ^ v[i]!;
  return diff === 0;
}

const sessionKey = (passphrase: string): Promise<ArrayBuffer> => hmac(passphrase, 'stowage session v1');

/** A session that lasts until `until` (milliseconds since 1970). */
export async function signSession(passphrase: string, until: number): Promise<string> {
  const body = String(Math.floor(until));
  return `${body}.${b64url(await hmac(await sessionKey(passphrase), body))}`;
}

/** Is this a session made with this passphrase that has not run out? */
export async function checkSession(passphrase: string, token: string, now: number): Promise<boolean> {
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const body = token.slice(0, dot);
  if (!/^\d{1,16}$/.test(body) || Number(body) <= now) return false;
  return same(token, await signSession(passphrase, Number(body)));
}

export const COOKIE = 'stowage_session';
export const SESSION_DAYS = 90;

export function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** The cookie that carries a session. An empty value takes it away. */
export function sessionCookie(value: string, days = SESSION_DAYS): string {
  const age = value ? Math.round(days * 86400) : 0;
  return `${COOKIE}=${value}; Path=/api; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
}
