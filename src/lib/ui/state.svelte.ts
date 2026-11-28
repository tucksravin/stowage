// What the screens share: the saved list, what is being looked at, and the ways to change it.

import {
  buildIndex, clashes, groupRows, kindsOf, sortCtx, tally, toCsv, today, visible, listText,
  type Filter, type GroupBy, type Item, type ItemPatch, type LogNote, type NewItem, type Settings, type Show, type Tally,
} from '../model';
import { isConflict, type Snapshot, type Store } from '../store';

const pref = {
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

export class AppState {
  snap = $state.raw<Snapshot>({ items: [], sorts: [], settings: {} });
  loaded = $state(false);
  /** Why the saved list could not be opened, if it could not. */
  failed = $state('');
  notice = $state<{ text: string; err: boolean }>({ text: '', err: false });

  q = $state('');
  show = $state<Show>('have');
  where = $state('');
  groupBy = $state<GroupBy>(pref.get('group') === 'kind' ? 'kind' : 'where');
  editId = $state<string | null>(null);

  ix = $derived(buildIndex(this.snap.items));
  kinds = $derived(kindsOf(this.snap.settings));
  ctx = $derived(sortCtx(this.snap.sorts, this.snap.settings));
  filter = $derived<Filter>({ q: this.q, show: this.show, where: this.where, pile: '', sorting: false });
  rows = $derived(visible(this.ix, this.kinds, this.ctx, this.filter));
  groups = $derived(groupRows(this.ix, this.kinds, this.ctx, this.filter, this.groupBy, this.rows));
  /** One memo for every weight asked of this index, so a deep list is added up once. */
  private memo = $derived.by(() => {
    void this.ix;
    return new Map<string, Tally>();
  });

  constructor(readonly store: Store) {}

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

  log(it: Pick<Item, 'id' | 'name'>, note: LogNote): void {
    const sortId = this.ctx.sortId ?? undefined;
    void this.store.appendLog({ itemId: it.id, name: it.name, ...note, ...(sortId ? { sortId } : {}) }).catch(() => {});
  }

  /**
   * Save changed fields, pinned to the version that was read. If the record has moved on but nobody
   * touched the same fields, the same change goes again on the newer version. Otherwise it is refused and said.
   */
  async patch(read: Item, patch: ItemPatch, logs: LogNote[] = []): Promise<boolean> {
    if (!Object.keys(patch).length) return true;
    let base = read;
    for (let tries = 0; tries < 3; tries += 1) {
      try {
        await this.store.patchItem(read.id, patch, { rev: base.rev });
        for (const l of logs) this.log(read, l);
        this.say('');
        return true;
      } catch (e) {
        if (isConflict(e)) {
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
        this.say(saveError(e, "That change didn't save. Try again."), true);
        return false;
      }
    }
    this.say("That change didn't save: the record keeps changing. Try again.", true);
    return false;
  }

  async add(body: NewItem, id?: string): Promise<Item> {
    return this.store.addItem(body, id);
  }

  async remove(it: Item): Promise<boolean> {
    try {
      await this.store.deleteItem(it.id, { rev: it.rev });
      this.log(it, { what: 'deleted' });
      for (const p of it.photos ?? []) void this.dropPhoto(p, it.id);
      return true;
    } catch (e) {
      this.say(isConflict(e) ? `"${it.name}" was changed somewhere else. Look at it again before deleting it.` : saveError(e, "That didn't delete. Try again."), true);
      return false;
    }
  }

  /** A photo is deleted only when no other record still points at it. */
  async dropPhoto(photoId: string, exceptItemId: string): Promise<void> {
    if (this.snap.items.some((o) => o.id !== exceptItemId && o.photos?.includes(photoId))) return;
    await this.store.deletePhoto(photoId).catch(() => {});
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
