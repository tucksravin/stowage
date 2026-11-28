// The chain: what sits inside what, the path to a thing, and what a place weighs.

import { fin, lb } from './format';
import type { Item } from './types';

export const NOT_PLACED = 'Not placed yet';

/** How far up a chain is followed. A loop in the data stops sooner. */
const MAX_DEPTH = 32;

export interface Index {
  items: Item[];
  byId: Map<string, Item>;
  /** Children by parent id. "" holds everything with no parent, or a parent that is not on the list. */
  kids: Map<string, Item[]>;
}

export function buildIndex(items: Item[]): Index {
  const byId = new Map(items.map((i) => [i.id, i]));
  const kids = new Map<string, Item[]>();
  for (const i of items) {
    const k = i.in && i.in !== i.id && byId.has(i.in) ? i.in : '';
    const list = kids.get(k);
    if (list) list.push(i);
    else kids.set(k, [i]);
  }
  return { items, byId, kids };
}

export const isBoxy = (it: Item): boolean => it.type === 'box' || it.type === 'place';

/** How many. Absent or bad counts as one; zero stays zero. */
export const qtyOf = (it: Item): number => (fin(it.qty) && it.qty >= 0 ? it.qty : 1);

/** The name with a box's label in front. */
export const cname = (it: Item): string =>
  it.type === 'box' && it.label ? `${it.label} · ${it.name}` : it.name;

/** What an item sits inside, outermost first. Stops at a loop. */
export function chain(ix: Index, it: Item): Item[] {
  const out: Item[] = [];
  const seen = new Set([it.id]);
  let p = it.in ? ix.byId.get(it.in) : undefined;
  while (p && !seen.has(p.id) && out.length < MAX_DEPTH) {
    out.unshift(p);
    seen.add(p.id);
    p = p.in ? ix.byId.get(p.in) : undefined;
  }
  return out;
}

/** Where an item is, in words. */
export const pathText = (ix: Index, it: Item, sep = ' › '): string =>
  chain(ix, it).map(cname).join(sep) || NOT_PLACED;

/** A container's own path, itself included. */
export const fullPath = (ix: Index, c: Item, sep = ' › '): string =>
  [...chain(ix, c), c].map(cname).join(sep);

/** Is the item somewhere inside `id`? */
export const under = (ix: Index, it: Item, id: string): boolean =>
  chain(ix, it).some((a) => a.id === id);

/** The outermost thing an item sits in; itself when it sits in nothing. */
export function rootId(ix: Index, it: Item): string {
  const first = chain(ix, it)[0];
  return first ? first.id : it.id;
}

/** The parent, if it is on the list. */
export const parentOf = (ix: Index, it: Item): Item | null =>
  (it.in && it.in !== it.id && ix.byId.get(it.in)) || null;

/** The closest box an item sits in. */
export const nearestBox = (ix: Index, it: Item): Item | null =>
  [...chain(ix, it)].reverse().find((a) => a.type === 'box') ?? null;

/** Still here: not gone and not lent out. */
export const present = (it: Item): boolean => it.status !== 'gone' && it.status !== 'lent';

/** Every box and place, in path order. */
export const containers = (ix: Index): Item[] =>
  ix.items
    .filter(isBoxy)
    .map((c) => ({ c, path: fullPath(ix, c) }))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((x) => x.c);

/** What all of it weighs: weight of one times how many. Null when no weight is known. */
export const loadOf = (it: Item): number | null =>
  fin(it.unitWeightLb) ? it.unitWeightLb * qtyOf(it) : null;

export interface Tally {
  /** Pounds that are known. */
  lb: number;
  /** Things with no weight. They are counted, never treated as zero. */
  unknown: number;
  /** Things and parts still here. Boxes and places are not counted. */
  things: number;
}

/**
 * What is inside a container, all the way down. A box with a packed weight counts as that weight,
 * and what is inside it is not added again. The container's own weight is not included; see `weightOf`.
 */
export function tally(ix: Index, id: string, memo: Map<string, Tally> = new Map()): Tally {
  const hit = memo.get(id);
  if (hit) return hit;
  const t: Tally = { lb: 0, unknown: 0, things: 0 };
  memo.set(id, t);
  for (const c of ix.kids.get(id) ?? []) {
    if (isBoxy(c)) {
      const s = tally(ix, c.id, memo);
      t.things += s.things;
      if (c.type === 'box' && fin(c.packedWeightLb)) t.lb += c.packedWeightLb;
      else {
        t.lb += s.lb + (fin(c.unitWeightLb) ? c.unitWeightLb : 0);
        t.unknown += s.unknown;
      }
    } else if (present(c)) {
      t.things += 1;
      const w = loadOf(c);
      if (w == null) t.unknown += 1;
      else t.lb += w;
    }
  }
  return t;
}

/** A container and everything in it: its packed weight if it has one, else its empty weight plus its contents. */
export function weightOf(ix: Index, c: Item, memo: Map<string, Tally> = new Map()): Tally {
  const s = tally(ix, c.id, memo);
  if (c.type === 'box' && fin(c.packedWeightLb)) return { lb: c.packedWeightLb, unknown: 0, things: s.things };
  return { lb: s.lb + (fin(c.unitWeightLb) ? c.unitWeightLb : 0), unknown: s.unknown, things: s.things };
}

/** Add up a loose set of rows, whatever they sit in. */
export function sumLoose(rows: Item[]): { lb: number; unknown: number } {
  const t = { lb: 0, unknown: 0 };
  for (const i of rows) {
    const w = loadOf(i);
    if (w == null) t.unknown += 1;
    else t.lb += w;
  }
  return t;
}

/** "12.5 lb, 3 unweighed", or "no weights yet" when nothing has a weight. */
export const weightText = (t: { lb: number; unknown: number }): string =>
  (t.lb || !t.unknown ? lb(t.lb) : 'no weights yet') + (t.unknown && t.lb ? `, ${t.unknown} unweighed` : '');
