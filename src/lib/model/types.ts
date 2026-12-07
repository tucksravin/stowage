// The data shape, version 2. Everything is an item: a thing, a stock of parts, a box or a place.
// Where a thing is comes from following `in` upward. See docs/data.md.

export type ItemType = 'thing' | 'part' | 'box' | 'place';
export type Status = 'have' | 'lent' | 'gone';
export type GoneHow = 'sold' | 'given' | 'tossed' | 'lost' | 'broke' | 'stolen' | 'lent';
export type WeightIs = 'weighed' | 'guess';
export type GoesBy = 'bag' | 'post' | 'trailer' | 'truck';

export interface Gone {
  how: GoneHow;
  /** The day, YYYY-MM-DD. */
  on: string | null;
  /** Total received. */
  priceUsd: number | null;
  to: string | null;
}

/** The decision made about an item in a sort. It counts only while `id` is the active sort. */
export interface SortMark {
  id: string;
  /** A destination's id, or one of the built-in piles. */
  pile: string;
  doneAt: string | null;
}

export interface Item {
  id: string;
  /** Set by the store on every write. A write that names an older `rev` is refused. */
  rev?: number;
  /** Shape version. */
  v: 2;
  name: string;
  type: ItemType;
  /** The id of what it sits inside. Null: a top-level place, or not placed yet. */
  in: string | null;
  spot?: string | null;
  /** Boxes only: the code written on the box. */
  label?: string | null;
  /** Boxes only: how it travels. */
  goesBy?: GoesBy | null;
  /** A kind id from the settings' list. */
  category?: string | null;
  /** 0 or more, decimals allowed. Absent means 1. 0 on a part means out, not gone. */
  qty?: number | null;
  /** Absent means each. */
  unit?: string | null;
  low?: boolean | null;
  /** Weight of one. For a box: the empty box. */
  unitWeightLb?: number | null;
  weightIs?: WeightIs | null;
  /** Boxes only: the packed box on a scale. Used in place of adding up the contents. */
  packedWeightLb?: number | null;
  resaleUsd?: number | null;
  replaceUsd?: number | null;
  /** "2026", "<2024" or "never". */
  lastUsed?: string | null;
  rebuy?: boolean | null;
  untilMove?: boolean | null;
  notes?: string | null;
  /** Photo ids, up to 10. The first is the thumbnail. */
  photos?: string[] | null;
  /** Which of `photos` are product pictures, not photos of the owner's own thing. */
  stockPhotos?: string[] | null;
  status: Status;
  gone?: Gone | null;
  sort?: SortMark | null;
  /** Added from a photo: its weight and resale figures are guesses until corrected. */
  fromPhoto?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

/** What a caller supplies to add an item. The store fills in the rest. */
export type NewItem = Omit<Item, 'id' | 'rev' | 'createdAt' | 'updatedAt'> & {
  createdAt?: string;
  updatedAt?: string;
};

/** Changed fields only. Null clears a field. */
export type ItemPatch = Partial<Omit<Item, 'id' | 'rev' | 'v'>>;

export interface Sort {
  id: string;
  rev?: number;
  name: string;
  startedAt: string;
  finishedAt?: string | null;
}

/**
 * Somewhere things are going: a pile in a sort, usually tied to a top-level place.
 * The user names these; none is built in.
 */
export interface Destination {
  /** Also the pile id. Not one of the built-in pile ids. */
  id: string;
  name: string;
  /** The top-level place that stands for it, if any. */
  placeId?: string | null;
  /** What it can carry in all, in pounds. */
  limitLb?: number | null;
  /** Weight already spoken for and not on the list: people, fittings, fuel. */
  fixedLb?: number | null;
  /** The start of a box label for boxes kept there, such as "A-". */
  labelPrefix?: string | null;
  /**
   * What marking a thing done means. "loaded": the thing is moved into the place at once.
   * "packed": it is only marked; it gets there when its box moves.
   */
  done: 'loaded' | 'packed';
}

export interface Kind {
  id: string;
  label: string;
}

export interface Settings {
  rev?: number;
  activeSort?: string | null;
  destinations?: Destination[] | null;
  /** The kinds list. Absent means the default list. */
  kinds?: Kind[] | null;
}

export type LogWhat =
  | 'moved'
  | 'gone'
  | 'back'
  | 'lent'
  | 'qty'
  | 'split'
  | 'decided'
  | 'done'
  | 'undone'
  | 'deleted'
  | 'merged';

/** Append only. */
export interface LogEntry {
  id: string;
  itemId: string;
  name: string;
  at: string;
  what: LogWhat;
  from?: string;
  to?: string;
  note?: string;
  sortId?: string;
}

/** A row to append. `id` may be given so that sending the same row again writes it once; `at` defaults to now. */
export type NewLogEntry = Omit<LogEntry, 'id' | 'at'> & { id?: string; at?: string };

/** What a pure rule hands back for the caller to write: a log row without the item's identity. */
export interface LogNote {
  what: LogWhat;
  from?: string;
  to?: string;
  note?: string;
}
