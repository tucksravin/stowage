// The history log, written out for reading.

import { statusLabel } from './edit';
import type { Pile } from './piles';
import type { LogEntry } from './types';

const pileName = (piles: Pile[], id: string | undefined): string =>
  (id && piles.find((p) => p.id === id)?.long) || id || 'a pile';

/** What a log row says happened, in plain words. The thing's name is not included. */
export function logLine(e: Pick<LogEntry, 'what' | 'from' | 'to' | 'note'>, piles: Pile[]): string {
  switch (e.what) {
    case 'moved':
      return `Moved from ${e.from || 'somewhere'} to ${e.to || 'somewhere'}`;
    case 'gone':
      return statusLabel(e.to) ?? 'Gone';
    case 'lent':
      return 'Lent out';
    case 'back':
      return e.from && e.from !== 'have' ? `Back (was ${(statusLabel(e.from) ?? e.from).toLowerCase()})` : 'Back';
    case 'qty':
      return `Count ${e.from ?? '?'} to ${e.to ?? '?'}`;
    case 'split':
      return `Split off ${e.note ?? 'part'} (count ${e.from ?? '?'} to ${e.to ?? '?'})`;
    case 'decided':
      return `Pile: ${pileName(piles, e.to)}` + (e.from ? ` (was ${pileName(piles, e.from)})` : '');
    case 'done':
      return `Marked ${e.to || 'done'}`;
    case 'undone':
      return 'Done mark taken back';
    case 'deleted':
      return 'Deleted';
    default:
      return String(e.what);
  }
}

export interface LogDay {
  /** YYYY-MM-DD, local. */
  day: string;
  rows: LogEntry[];
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Rows grouped by local day, in the order given. */
export function byDay(rows: LogEntry[]): LogDay[] {
  const out: LogDay[] = [];
  for (const r of rows) {
    const d = new Date(r.at);
    const day = Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}
