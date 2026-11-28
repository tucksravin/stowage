// A copy of everything as CSV, one row per record, places and boxes included.

import { kindLabel } from './kinds';
import { chain, cname, isBoxy, pathText, qtyOf, type Index } from './tree';
import type { Item, Kind } from './types';

export const CSV_COLUMNS = [
  'id', 'name', 'type', 'label', 'where', 'spot', 'kind', 'how_many', 'unit', 'weight_of_one_lb', 'weight_is',
  'packed_weight_lb', 'would_sell_for_usd', 'replace_usd', 'last_used', 'buy_again', 'needed_until_i_leave', 'notes',
  'status', 'gone_how', 'gone_on', 'received_usd', 'to_whom', 'sort_pile', 'sort_done', 'travels_by', 'added',
  'updated', 'photos',
] as const;

type Cell = string | number | boolean | null | undefined;

/**
 * One cell. Text that a spreadsheet would run as a formula gets a leading apostrophe;
 * anything with a comma, quote or line break is quoted.
 */
export function cell(v: Cell): string {
  if (v == null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const dayOf = (iso: string | null | undefined): string | null => (iso ? String(iso).slice(0, 10) : null);

function row(ix: Index, kinds: Kind[], it: Item): Cell[] {
  return [
    it.id, it.name, it.type || 'thing', it.label, chain(ix, it).map(cname).join(' > '), it.spot,
    kindLabel(kinds, it.category) ?? it.category, isBoxy(it) ? null : qtyOf(it), it.unit, it.unitWeightLb, it.weightIs,
    it.packedWeightLb, it.resaleUsd, it.replaceUsd, it.lastUsed, it.rebuy == null ? null : it.rebuy ? 'yes' : 'no',
    it.untilMove ? 'yes' : null, it.notes, it.status || 'have', it.gone?.how, it.gone?.on, it.gone?.priceUsd,
    it.gone?.to, it.sort?.pile, it.sort ? (it.sort.doneAt ? 'yes' : 'no') : null, it.goesBy, dayOf(it.createdAt),
    dayOf(it.updatedAt), Array.isArray(it.photos) ? it.photos.length : null,
  ];
}

/** The whole list, sorted by where it is and then by name. */
export function toCsv(ix: Index, kinds: Kind[]): string {
  const rows = ix.items
    .map((it) => ({ it, path: pathText(ix, it) }))
    .sort((a, b) => a.path.localeCompare(b.path) || String(a.it.name).localeCompare(String(b.it.name)))
    .map(({ it }) => row(ix, kinds, it).map(cell).join(','));
  return [CSV_COLUMNS.join(','), ...rows].join('\n') + '\n';
}
