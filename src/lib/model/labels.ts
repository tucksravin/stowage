// Box labels: a short prefix and a number, such as B-07. The prefix comes from where the box sits.

import { destinationsOf } from './piles';
import { rootId, type Index } from './tree';
import type { Settings } from './types';

export const DEFAULT_PREFIX = 'B-';

/** The prefix for a box kept inside `parentId`: its destination's, if the top-level place is one and has a prefix. */
export function labelPrefix(ix: Index, settings: Settings, parentId: string | null | undefined): string {
  const parent = parentId ? ix.byId.get(parentId) : undefined;
  if (!parent) return DEFAULT_PREFIX;
  const root = rootId(ix, parent);
  const d = destinationsOf(settings).find((x) => x.placeId === root);
  const p = d?.labelPrefix?.trim();
  return p || DEFAULT_PREFIX;
}

/** The next unused label with that prefix: one more than the highest number written on any box. */
export function labelSuggest(ix: Index, settings: Settings, parentId: string | null | undefined): string {
  const prefix = labelPrefix(ix, settings, parentId);
  let max = 0;
  for (const i of ix.items) {
    if (i.type !== 'box' || typeof i.label !== 'string' || !i.label.startsWith(prefix)) continue;
    const rest = i.label.slice(prefix.length);
    if (!/^\d/.test(rest)) continue;
    const n = parseInt(rest, 10);
    if (n > max) max = n;
  }
  return prefix + String(max + 1).padStart(2, '0');
}
