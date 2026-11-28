// What the list shows: which rows, in which groups, and a row written out as text.

import { statusLabel } from './edit';
import { day, fin, lb, money } from './format';
import { kindLabel, NO_KIND } from './kinds';
import { isDone, pileOf, inSortView, type SortCtx } from './piles';
import { containers, fullPath, isBoxy, loadOf, NOT_PLACED, parentOf, pathText, present, qtyOf, under, type Index } from './tree';
import type { Item, Kind } from './types';

export type Show = 'have' | 'gone' | 'all';
export type GroupBy = 'where' | 'kind' | 'pile';

/** The filter value for things with no place. */
export const NOWHERE = '__none';

export interface Filter {
  q: string;
  show: Show;
  /** A container id, NOWHERE, or "" for everywhere. */
  where: string;
  /** Sort view only: a pile id, or "" for all. */
  pile: string;
  /** Is this the sort view? */
  sorting: boolean;
}

/** The things and parts that pass the filter. Boxes and places are never rows. */
export function visible(ix: Index, kinds: Kind[], ctx: SortCtx, f: Filter): Item[] {
  const q = f.q.trim().toLowerCase();
  let rows = f.sorting
    ? ix.items.filter((i) => inSortView(ctx, i))
    : ix.items.filter((i) => !isBoxy(i) && (f.show === 'all' || (f.show === 'gone' ? !present(i) : present(i))));
  if (f.sorting && f.pile) rows = rows.filter((i) => pileOf(ctx, i) === f.pile);
  if (f.where === NOWHERE) rows = rows.filter((i) => !parentOf(ix, i));
  else if (f.where) rows = rows.filter((i) => under(ix, i, f.where));
  if (q) rows = rows.filter((i) => haystack(ix, kinds, i).includes(q));
  return rows;
}

const haystack = (ix: Index, kinds: Kind[], i: Item): string =>
  [i.name, i.notes, kindLabel(kinds, i.category), pathText(ix, i), i.spot, i.unit].filter(Boolean).join(' ').toLowerCase();

export interface Group {
  key: string;
  title: string;
  /** The container this group is, when grouped by where. */
  container: Item | null;
  rows: Item[];
}

const byTitleBlankLast = (a: Group, b: Group): number =>
  a.key === '' ? (b.key === '' ? 0 : 1) : b.key === '' ? -1 : a.title.localeCompare(b.title);

/**
 * Rows in groups. By where, each group is the place or box a thing sits directly in; with no search
 * running, empty places are listed too, so there is somewhere to see that they are empty.
 */
export function groupRows(ix: Index, kinds: Kind[], ctx: SortCtx, f: Filter, by: GroupBy, rows: Item[]): Group[] {
  const groups = new Map<string, Group>();
  const group = (key: string, title: string, container: Item | null = null): Group => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, title, container, rows: [] }));
    return g;
  };
  if (by === 'pile') {
    for (const p of ctx.piles) group(p.id, p.long);
    for (const it of rows) groups.get(pileOf(ctx, it))?.rows.push(it);
    return [...groups.values()].filter((g) => g.rows.length).map(sortRows(ctx, f.sorting));
  }
  if (by === 'kind') {
    for (const it of rows) {
      const label = kindLabel(kinds, it.category);
      group(label ? it.category! : '', label ?? NO_KIND).rows.push(it);
    }
    return [...groups.values()].sort(byTitleBlankLast).map(sortRows(ctx, f.sorting));
  }
  const plain = !f.q.trim() && !f.sorting && f.show !== 'gone';
  if (plain && f.where !== NOWHERE) {
    for (const c of containers(ix)) if (!f.where || c.id === f.where || under(ix, c, f.where)) group(c.id, fullPath(ix, c), c);
  }
  for (const it of rows) {
    const c = parentOf(ix, it);
    group(c ? c.id : '', c ? fullPath(ix, c) : NOT_PLACED, c).rows.push(it);
  }
  return [...groups.values()].sort(byTitleBlankLast).map(sortRows(ctx, f.sorting));
}

/** Within a group: what is here first, then by name. In the sort view, not-done comes before done. */
const sortRows = (ctx: SortCtx, sorting: boolean) => (g: Group): Group => ({
  ...g,
  rows: g.rows.slice().sort(
    (a, b) =>
      Number(present(b)) - Number(present(a)) ||
      (sorting ? Number(isDone(ctx, a)) - Number(isDone(ctx, b)) : 0) ||
      String(a.name).localeCompare(String(b.name)),
  ),
});

/** One row as a line of plain text, for copying the list out. */
export function line(ix: Index, it: Item): string {
  const bits: string[] = [];
  if (qtyOf(it) !== 1 || it.type === 'part') bits.push(qtyOf(it) + (it.unit ? ' ' + it.unit : ''));
  bits.push(pathText(ix, it));
  if (fin(it.resaleUsd)) bits.push(money(it.resaleUsd));
  const w = loadOf(it);
  if (w != null) bits.push(lb(w));
  if (!present(it) && it.gone) bits.push((statusLabel(it.gone.how) ?? 'gone').toLowerCase() + (it.gone.on ? ' ' + day(it.gone.on) : ''));
  return `- ${it.name} (${bits.join(', ')})${it.notes ? ' — ' + it.notes : ''}`;
}

/** The shown list as text: a heading for each group, a line for each row. */
export function listText(ix: Index, groups: Group[]): string {
  const out: string[] = [];
  for (const g of groups) {
    if (!g.rows.length) continue;
    out.push(g.title.toUpperCase());
    for (const it of g.rows) out.push(line(ix, it));
    out.push('');
  }
  return out.join('\n').trim();
}
