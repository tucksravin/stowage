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

const sound = (had: unknown): LogEntry[] => (Array.isArray(had) ? had.filter((r): r is LogEntry => !!r && typeof r.id === 'string' && typeof r.itemId === 'string') : []);

export class Outbox {
  /** The rows as last read from where they are kept, or as last held when that cannot be read. */
  private rows: LogEntry[] = [];
  /** One send of the waiting rows at a time. */
  private flushing: Promise<LogEntry[]> | null = null;

  constructor(private store: Store, private kept: Kept = inMemory()) {
    this.reload();
  }

  /** History rows whose changes are saved and which are not written yet. */
  get waiting(): LogEntry[] {
    return this.rows;
  }

  /** Another tab may have kept rows since this one last looked, so every change starts from what is kept now. */
  private reload(): LogEntry[] {
    try {
      this.rows = sound(this.kept.load());
    } catch {
      /* Nothing can be read back: carry on with what is held here. */
    }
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
    const had = this.reload();
    if (done.unlogged.length) this.hold([...had, ...done.unlogged.filter((r) => !had.some((w) => w.id === r.id))]);
    else if (had.length) await this.flush();
    return done;
  }

  /**
   * Send the waiting rows again. Each keeps its id and its time, so one that did get in is not written twice,
   * whichever tab sends it. Resolves to the rows still waiting.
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
    for (const row of [...this.reload()]) {
      try {
        await this.store.appendLog(row);
        this.hold(this.reload().filter((r) => r.id !== row.id));
      } catch {
        // The log is still not taking rows: stop, and keep the rest in order for the next try.
        break;
      }
    }
    return this.reload();
  }
}
