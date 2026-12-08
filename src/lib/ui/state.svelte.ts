// What the screens share: the saved list, what is being looked at, and the ways to change it.

import {
  activeSort, buildIndex, clashes, groupRows, kindsOf, newId, present, setPile, sortCtx, tally, toCsv, today, toggleDone, visible, listText,
  type Filter, type GroupBy, type Item, type ItemPatch, type LogEntry, type LogNote, type NewItem, type NewLogEntry, type Settings, type Show, type Sort,
  plural, type MergeView, type Split, type Tally, type WriteOp,
} from '../model';
import { isConflict, MergeError, Outbox, type BatchDone, type Kept, type Snapshot, type Store } from '../store';
import { shrink } from './photos';
import type { ScanResult } from './scan';

export const pref = {
  get(k: string): string | null {
    try {
      return localStorage.getItem('stowage.' + k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem('stowage.' + k, v);
    } catch {
      /* Private windows may refuse. The choice just is not remembered. */
    }
  },
};

/**
 * History rows waiting to be written, kept in the browser so they outlast a reload. Each kind of list has its own:
 * a row waiting for the shared list must never be written into a list kept on the device.
 */
export const waitingRows = (kind: Store['kind']): Kept => ({
  load: () => JSON.parse(pref.get('unlogged.' + kind) ?? '[]') as LogEntry[],
  save: (rows) => pref.set('unlogged.' + kind, JSON.stringify(rows)),
});

const SETUP_MOVED = 'Something this change rests on was changed somewhere else, so nothing was saved. Try that again.';
const HISTORY_WAITING = 'Saved. The history of that change is not written yet; it will be sent again.';

export interface Session {
  signOut?: () => void;
  useSite?: () => void;
  scan?: (blobs: Blob[], signal?: AbortSignal) => Promise<ScanResult>;
}

export type View = 'inventory' | 'sort' | 'history' | 'setup';

export class AppState {
  snap = $state.raw<Snapshot>({ items: [], sorts: [], settings: {} });
  loaded = $state(false);
  /** Why the saved list could not be opened, if it could not. */
  failed = $state('');
  notice = $state<{ text: string; err: boolean }>({ text: '', err: false });

  q = $state('');
  show = $state<Show>('have');
  where = $state('');
  /** The grouping asked for. "pile" only applies while sorting; see `grouping`. */
  groupBy = $state<GroupBy>((['where', 'kind', 'pile'] as const).find((g) => g === pref.get('group')) ?? 'where');
  editId = $state<string | null>(null);
  /** Which view was asked for. Null: the sort view when a sort is running, else the inventory. */
  view = $state<View | null>(null);
  /** Sort view only: the pile being looked at, or "" for all. */
  pile = $state('');

  ix = $derived(buildIndex(this.snap.items));
  kinds = $derived(kindsOf(this.snap.settings));
  ctx = $derived(sortCtx(this.snap.sorts, this.snap.settings));
  sort = $derived<Sort | null>(activeSort(this.snap.sorts, this.snap.settings));
  /** Is the sort view showing? Only while a sort is running. */
  sorting = $derived(!!this.sort && (this.view === null || this.view === 'sort'));
  /** The page showing: the list (inventory or sort), the history, or setup. */
  page = $derived<'list' | 'history' | 'setup'>(this.view === 'history' || this.view === 'setup' ? this.view : 'list');
  grouping = $derived<GroupBy>(this.groupBy === 'pile' && !this.sorting ? 'where' : this.groupBy);
  filter = $derived<Filter>({ q: this.q, show: this.show, where: this.where, pile: this.sorting ? this.pile : '', sorting: this.sorting });
  rows = $derived(visible(this.ix, this.kinds, this.ctx, this.filter));
  groups = $derived(groupRows(this.ix, this.kinds, this.ctx, this.filter, this.grouping, this.rows));
  /** One memo for every weight asked of this index, so a deep list is added up once. */
  private memo = $derived.by(() => {
    void this.ix;
    return new Map<string, Tally>();
  });

  /**
   * `signOut`: leave the shared list. `useSite`: go to the shared list from a list kept on this device.
   * `scan`: read photos into suggested rows. Each is there only when it applies.
   */
  constructor(readonly store: Store, readonly session: Session = {}, kept: Kept = waitingRows(store.kind)) {
    this.outbox = new Outbox(store, kept);
  }

  /** Every change a screen makes to a record goes through here, with its history rows. */
  private outbox: Outbox;

  get settings(): Settings {
    return this.snap.settings;
  }

  async start(): Promise<void> {
    this.store.subscribe((s) => {
      this.snap = s;
      if (this.editId && !s.items.some((i) => i.id === this.editId)) this.editId = null;
      if (this.where && this.where !== '__none' && !s.items.some((i) => i.id === this.where)) this.where = '';
    });
    try {
      await this.store.open();
      this.snap = this.store.snapshot();
      this.loaded = true;
      // History rows an earlier visit could not write go first.
      void this.outbox.flush();
    } catch (e) {
      this.failed = e instanceof Error && e.message ? e.message : 'The saved list could not be opened.';
    }
  }

  tally(id: string): Tally {
    return tally(this.ix, id, this.memo);
  }

  say(text: string, err = false): void {
    this.notice = { text, err };
  }

  setGroupBy(g: GroupBy): void {
    this.groupBy = g;
    pref.set('group', g);
  }

  remember(k: string, v: string): void {
    pref.set(k, v);
  }

  recall(k: string): string {
    return pref.get(k) ?? '';
  }

  /** History rows for one record, as the log takes them. */
  private rowsFor(it: Pick<Item, 'id' | 'name'>, notes: LogNote[]): NewLogEntry[] {
    const sortId = this.ctx.sortId ?? undefined;
    return notes.map((n) => ({ itemId: it.id, name: it.name, ...n, ...(sortId ? { sortId } : {}) }));
  }

  /**
   * Changes and their history rows as one batch: saved together, or not at all when a change is refused.
   * A row the log would not take is kept and sent again; the notice says so until it is written.
   */
  private async send(ops: WriteOp[], log: NewLogEntry[]): Promise<BatchDone> {
    const done = await this.outbox.send(ops, log);
    this.say(this.outbox.waiting.length ? HISTORY_WAITING : '');
    return done;
  }

  /**
   * Save changed fields, pinned to the version that was read, with their history rows in the same batch. If the record
   * has moved on but nobody touched the same fields, the same change goes again on the newer version. Otherwise it is
   * refused and said. `also` is more changes for the same batch: all of it is saved, or none.
   */
  async patch(read: Item, patch: ItemPatch, logs: LogNote[] = [], also: WriteOp[] = []): Promise<boolean> {
    const own = Object.keys(patch).length > 0;
    if (!own && !also.length) return true;
    let base = read;
    for (let tries = 0; tries < 3; tries += 1) {
      try {
        // The rows carry the name the record has now, which on a second try is not the one that was read.
        await this.send([...(own ? [{ op: 'patchItem' as const, id: read.id, patch, rev: base.rev }] : []), ...also], this.rowsFor({ id: read.id, name: base.name }, logs));
        return true;
      } catch (e) {
        if (isConflict(e) && e.collection === 'items' && e.id === read.id) {
          const current = e.current as Item | null;
          if (!current) {
            this.say(`"${read.name}" was deleted somewhere else, so that change was not saved.`, true);
            return false;
          }
          const hit = clashes(read, current, patch);
          if (hit.length) {
            this.say(`"${read.name}" was changed somewhere else while you had it open. Nothing was saved. Close it, open it again and redo the change.`, true);
            return false;
          }
          base = current;
          continue;
        }
        this.say(isConflict(e) ? SETUP_MOVED : saveError(e, "That change didn't save. Try again."), true);
        return false;
      }
    }
    this.say("That change didn't save: the record keeps changing. Try again.", true);
    return false;
  }

  /** Move part of a count to a record of its own: the lower count, the new record and the history row, as one change. */
  async splitOff(read: Item, s: Split): Promise<boolean> {
    return this.patch(read, s.patch, [s.log], [{ op: 'addItem', id: newId('i'), body: s.copy }]);
  }

  /**
   * Merge records, as the preview showed: one change, with every record pinned to the version the preview was made from.
   * If any of them has changed since, nothing is saved. The merge writes its own history. A photo he left out is
   * deleted, unless another record still shows it.
   */
  async merge(v: MergeView): Promise<boolean> {
    if (!v.op) return false;
    try {
      await this.send([v.op], []);
    } catch (e) {
      if (isConflict(e)) this.say('One of these records was changed somewhere else, so nothing was merged. Look at them again.', true);
      else this.say(e instanceof MergeError ? e.message : saveError(e, "The merge didn't save. Try again."), true);
      return false;
    }
    for (const p of v.dropped) void this.dropPhoto(p, v.op.id);
    const n = v.deleted.length;
    if (!this.notice.text) this.say(`Merged ${n} ${plural(n, 'record', 'records')} into "${v.after.name}".`);
    return true;
  }

  async add(body: NewItem, id?: string): Promise<Item> {
    return this.store.addItem(body, id);
  }

  /** Delete a record, with its history row. `also` is more changes for the same batch: all of it is saved, or none. */
  async remove(it: Item, also: WriteOp[] = []): Promise<boolean> {
    try {
      await this.send([{ op: 'deleteItem', id: it.id, rev: it.rev }, ...also], this.rowsFor(it, [{ what: 'deleted' }]));
      for (const p of it.photos ?? []) void this.dropPhoto(p, it.id);
      return true;
    } catch (e) {
      this.say(isConflict(e) ? (e.collection === 'items' ? `"${it.name}" was changed somewhere else. Look at it again before deleting it.` : SETUP_MOVED) : saveError(e, "That didn't delete. Try again."), true);
      return false;
    }
  }

  /** Go to a record in the inventory and open its editor. */
  open(id: string): void {
    const it = this.ix.byId.get(id);
    if (!it) return;
    this.setView('inventory');
    this.q = '';
    this.show = present(it) ? 'have' : 'all';
    this.editId = id;
  }

  private urls = new Map<string, Promise<string | null>>();

  /** An address the page can show a saved photo from. Null when the photo is not there. */
  photoUrl(id: string): Promise<string | null> {
    let u = this.urls.get(id);
    if (!u) {
      u = this.store.getPhoto(id).then((b) => (b ? URL.createObjectURL(b) : null), () => null);
      this.urls.set(id, u);
    }
    return u;
  }

  /** Shrink and save up to `room` pictures. Returns their ids, in order. */
  async addPhotos(files: Iterable<File> | null | undefined, room: number): Promise<string[]> {
    const ids: string[] = [];
    for (const f of [...(files ?? [])].slice(0, Math.max(0, room))) ids.push(await this.store.putPhoto(await shrink(f)));
    return ids;
  }

  /** A photo is deleted only when no other record still points at it. */
  async dropPhoto(photoId: string, exceptItemId: string): Promise<void> {
    if (this.snap.items.some((o) => o.id !== exceptItemId && o.photos?.includes(photoId))) return;
    await this.store.deletePhoto(photoId).catch(() => {});
    const u = await this.urls.get(photoId);
    if (u) URL.revokeObjectURL(u);
    this.urls.delete(photoId);
  }

  async patchSettings(patch: Partial<Settings>): Promise<boolean> {
    try {
      await this.store.patchSettings(patch, { rev: this.settings.rev ?? 0 });
      return true;
    } catch (e) {
      this.say(isConflict(e) ? 'The setup was changed somewhere else. Try that again.' : saveError(e, "That didn't save. Try again."), true);
      return false;
    }
  }

  setView(v: View): void {
    this.view = v;
    this.pile = '';
    this.where = '';
    this.editId = null;
  }

  async startSort(name: string): Promise<boolean> {
    const id = newId('s');
    try {
      await this.store.addSort({ id, name: name.trim() || 'Sort', startedAt: new Date().toISOString() });
      if (!(await this.patchSettings({ activeSort: id }))) return false;
      this.setView('sort');
      this.say('');
      return true;
    } catch (e) {
      this.say(saveError(e, "The sort didn't start. Try again."), true);
      return false;
    }
  }

  /** Close the running sort. It changes no item: everything marked done has already taken effect. */
  async finishSort(): Promise<boolean> {
    const s = this.sort;
    if (!s) return false;
    try {
      await this.store.patchSort(s.id, { finishedAt: new Date().toISOString() }, { rev: s.rev });
      if (!(await this.patchSettings({ activeSort: null }))) return false;
      this.setView('inventory');
      this.say(`"${s.name}" is finished.`);
      return true;
    } catch (e) {
      this.say(isConflict(e) ? 'The sort was changed somewhere else. Try that again.' : saveError(e, "The sort didn't close. Try again."), true);
      return false;
    }
  }

  async setPile(it: Item, pile: string): Promise<void> {
    const c = setPile(this.ctx, it, pile);
    if (c) await this.patch(it, c.patch, c.log ? [c.log] : []);
  }

  async toggleDone(it: Item): Promise<void> {
    const c = toggleDone(this.ctx, this.ix, it);
    if (c && (await this.patch(it, c.patch, c.log ? [c.log] : [])) && c.askPrice) this.editId = it.id;
  }

  listText(): string {
    return listText(this.ix, this.groups);
  }

  csv(): { filename: string; data: string } {
    return { filename: `stowage-${today()}.csv`, data: toCsv(this.ix, this.kinds) };
  }
}

/** A failed save, in words. */
export function saveError(e: unknown, fallback: string): string {
  const name = e instanceof Error ? e.name : '';
  if (name === 'QuotaExceededError') return 'This device has no room left for the list. Delete a few photos or items, then try again.';
  return fallback;
}
