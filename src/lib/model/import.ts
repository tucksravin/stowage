// Bringing a list in from somewhere else that already keeps it in this shape (see docs/data.md):
// the same items, sorts and log, with photos kept under other ids and destinations not yet named.
// Pure: it plans the changes and says what it could not carry. The caller sends them.

import { DEFAULT_KINDS } from './kinds';
import type { Destination, Item, Kind, LogEntry, NewLogEntry, Settings, Sort } from './types';
import { checkOp, type WriteOp } from './writes';

export interface Incoming {
  items: Item[];
  sorts: Sort[];
  settings: { activeSort?: string | null };
  log: LogEntry[];
}

export interface ImportOpts {
  /** Old photo id to the id it was stored under here. A photo not in the map did not come across. */
  photoIds: Map<string, string>;
  /** The places things are going, named by the person. Each id is also a pile id, so marks in a sort carry over. */
  destinations: Destination[];
  /** The kinds to start from. Defaults to the starting list. */
  kinds?: readonly Kind[];
}

export interface ImportPlan {
  /** One batch for an empty list: all or nothing. */
  ops: WriteOp[];
  /** To append after the batch is in, oldest first. */
  log: NewLogEntry[];
  /** What was changed or left out on the way, in words. */
  notes: string[];
}

const title = (id: string): string => id.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function importPlan(inc: Incoming, opts: ImportOpts): ImportPlan {
  const notes: string[] = [];
  const ops: WriteOp[] = [];
  const ids = new Set(inc.items.map((i) => i.id));
  let skipped = 0;

  for (const it of inc.items) {
    const { id, rev: _rev, ...rest } = it;
    const body = { ...rest };
    if (body.in != null && !ids.has(body.in)) {
      notes.push(`"${it.name}" was inside something that is not in the list; it is now not placed.`);
      body.in = null;
    }
    if (it.photos?.length) {
      const kept = it.photos.flatMap((p) => opts.photoIds.get(p) ?? []);
      const lost = it.photos.length - kept.length;
      if (lost) notes.push(`"${it.name}": ${lost} ${lost === 1 ? 'photo' : 'photos'} did not come across.`);
      if (kept.length) body.photos = kept;
      else delete body.photos;
    }
    if (it.stockPhotos?.length) {
      const kept = it.stockPhotos.flatMap((p) => opts.photoIds.get(p) ?? []);
      if (kept.length) body.stockPhotos = kept;
      else delete body.stockPhotos;
    }
    const op: WriteOp = { op: 'addItem', id, body };
    if (checkOp(op)) skipped += 1;
    else ops.push(op);
  }
  if (skipped) notes.push(`${skipped} ${skipped === 1 ? 'row was not an item' : 'rows were not items'} the list can take and ${skipped === 1 ? 'was' : 'were'} left out.`);

  for (const s of inc.sorts) {
    const { rev: _rev, ...sort } = s;
    ops.push({ op: 'addSort', sort });
  }

  const patch: Partial<Settings> = {
    activeSort: inc.settings.activeSort && inc.sorts.some((s) => s.id === inc.settings.activeSort) ? inc.settings.activeSort : null,
    destinations: opts.destinations,
  };
  const kinds = [...(opts.kinds ?? DEFAULT_KINDS)];
  const before = kinds.length;
  for (const it of inc.items) {
    if (it.category && !kinds.some((k) => k.id === it.category)) kinds.push({ id: it.category, label: title(it.category) });
  }
  if (kinds.length > before) patch.kinds = kinds;
  ops.push({ op: 'patchSettings', patch, rev: 0 });

  const log = inc.log
    .slice()
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map(({ id: _id, ...row }) => row);
  return { ops, log, notes };
}

