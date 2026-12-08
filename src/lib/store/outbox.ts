// Changes sent with their history, for the screens. A change and its rows go to the store as one batch: saved together,
// or, when the change is refused, not at all. On the shared list the history is a second save, which can fail after the
// change is in; the store hands those rows back, and they are kept here and sent again until they are written.

import type { LogEntry, NewLogEntry } from '../model/types';
import type { WriteOp } from '../model/writes';
import type { BatchDone, Store } from './types';

/** Where waiting rows are kept between visits. Either call may fail, as storage does in a private window. */
export interface Kept {
  load(): LogEntry[];
  save(rows: LogEntry[]): void;
}

const inMemory = (): Kept => {
  let rows: LogEntry[] = [];
  return { load: () => rows, save: (r) => void (rows = r) };
};

export class Outbox {
  private rows: LogEntry[];
  /** One send of the waiting rows at a time. */
  private flushing: Promise<LogEntry[]> | null = null;

  constructor(private store: Store, private kept: Kept = inMemory()) {
    let had: unknown = [];
    try {
      had = kept.load();
    } catch {
      /* Nothing can be read back: start with nothing waiting. */
    }
    this.rows = Array.isArray(had) ? had.filter((r): r is LogEntry => !!r && typeof r.id === 'string' && typeof r.itemId === 'string') : [];
  }

  /** History rows whose changes are saved and which are not written yet. */
  get waiting(): LogEntry[] {
    return this.rows;
  }

  private hold(rows: LogEntry[]): void {
    this.rows = rows;
    try {
      this.kept.save(rows);
    } catch {
      /* They are still held here until the page closes. */
    }
  }

  /**
   * Changes and their history rows, all or nothing: a refusal throws as the store's own does, and writes no row.
   * A row the store could not write is kept. When this send's rows did get in, the rows kept from before are sent too.
   */
  async send(ops: WriteOp[], log: NewLogEntry[] = []): Promise<BatchDone> {
    const done = await this.store.batch(ops, log);
    if (done.unlogged.length) this.hold([...this.rows, ...done.unlogged.filter((r) => !this.rows.some((w) => w.id === r.id))]);
    else if (this.rows.length) await this.flush();
    return done;
  }

  /**
   * Send the waiting rows again. Each keeps its id and its time, so one that did get in is not written twice.
   * Resolves to the rows still waiting.
   */
  flush(): Promise<LogEntry[]> {
    if (!this.flushing) {
      const run: Promise<LogEntry[]> = this.drain().finally(() => {
        if (this.flushing === run) this.flushing = null;
      });
      this.flushing = run;
    }
    return this.flushing;
  }

  private async drain(): Promise<LogEntry[]> {
    for (const row of [...this.rows]) {
      try {
        await this.store.appendLog(row);
        this.hold(this.rows.filter((r) => r.id !== row.id));
      } catch {
        // The log is still not taking rows: stop, and keep the rest in order for the next try.
        break;
      }
    }
    return this.rows;
  }
}
