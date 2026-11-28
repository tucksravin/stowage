// Small helpers for numbers, dates and ids. No state.

export const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Round to two places. */
export const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Read a number from typed text. Null when it is not one. */
export function num(v: string | number | null | undefined): number | null {
  if (v == null || v === '') return null;
  const x = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(x) ? x : null;
}

export const money = (v: number): string => '$' + Math.round(v).toLocaleString('en-US');

/** Pounds: two places under a pound, one place above. */
export function lb(v: number): string {
  const shown = v > 0 && v < 1 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10;
  return shown.toLocaleString('en-US') + ' lb';
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The local day as YYYY-MM-DD. */
export const today = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/** A day or a timestamp, written for reading: "Mar 4, 2026". Empty when it is not a date. */
export function day(s: string | null | undefined): string {
  if (!s) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export const newId = (prefix: string): string =>
  prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
