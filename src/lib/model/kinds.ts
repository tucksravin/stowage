// Kinds of thing. The list is the user's to change; this is where it starts.

import type { Kind, Settings } from './types';

export const NO_KIND = 'No kind given';

export const DEFAULT_KINDS: readonly Kind[] = [
  { id: 'clothes', label: 'Clothes' },
  { id: 'bedding', label: 'Bedding and bath' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'food', label: 'Food and supplies' },
  { id: 'toiletries', label: 'Toiletries and meds' },
  { id: 'tools-hand', label: 'Hand tools' },
  { id: 'tools-power', label: 'Power tools' },
  { id: 'parts', label: 'Electronic parts' },
  { id: 'hardware', label: 'Fasteners and hardware' },
  { id: 'materials', label: 'Wire, wood and materials' },
  { id: 'vehicle', label: 'Vehicle and camping gear' },
  { id: 'outdoor', label: 'Outdoor and sports' },
  { id: 'electronics', label: 'Electronics' },
  { id: 'furniture', label: 'Furniture' },
  { id: 'books', label: 'Books and media' },
  { id: 'games', label: 'Games' },
  { id: 'papers', label: 'Papers' },
  { id: 'keepsakes', label: 'Keepsakes' },
  { id: 'other', label: 'Other' },
];

/** The kinds in use: the saved list if there is a usable one, else the default. */
export function kindsOf(settings: Settings): Kind[] {
  const seen = new Set<string>();
  const out: Kind[] = [];
  for (const k of settings.kinds ?? []) {
    if (!k || typeof k.id !== 'string' || !k.id || seen.has(k.id)) continue;
    if (typeof k.label !== 'string' || !k.label.trim()) continue;
    seen.add(k.id);
    out.push({ id: k.id, label: k.label.trim() });
  }
  return out.length ? out : DEFAULT_KINDS.map((k) => ({ ...k }));
}

/** The label for a kind id. Null when the id is not on the list. */
export const kindLabel = (kinds: Kind[], id: string | null | undefined): string | null =>
  (id && kinds.find((k) => k.id === id)?.label) || null;

/** An id for a new kind made from its label, clear of the ones in use. */
export function kindId(label: string, taken: Iterable<string>): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'kind';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
