<script lang="ts">
  // What has happened to things: moves, sales, count changes and decisions, newest first.
  import { byDay, day, logLine, type LogEntry } from '../model';
  import type { AppState } from './state.svelte';

  let { app }: { app: AppState } = $props();

  const STEP = 200;
  let limit = $state(STEP);
  let rows = $state<LogEntry[] | null>(null);
  let failed = $state(false);
  let q = $state('');

  $effect(() => {
    // Read again when the list changes: most changes add a row.
    void app.snap;
    const want = limit + 1;
    void app.store.readLog({ limit: want }).then(
      (r) => (rows = r),
      () => (failed = true),
    );
  });

  const shown = $derived((rows ?? []).slice(0, limit).filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())));
  const days = $derived(byDay(shown));
  const time = (iso: string): string => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
</script>

<section aria-label="History">
  <div class="list-head">
    <h2 class="heading">History</h2>
    <div class="filters">
      <label class="f"><span>Find</span><input type="search" id="historyQ" bind:value={q} placeholder="Name of a thing" /></label>
    </div>
  </div>
  {#if failed}
    <div class="empty"><p>The history could not be read. Reload the page to try again.</p></div>
  {:else if rows === null}
    <div class="empty"><p>Loading the history.</p></div>
  {:else if !rows.length}
    <div class="empty"><p>Nothing has happened yet.</p><p>Moves, sales, count changes and decisions in a sort are written here as you make them.</p></div>
  {:else if !shown.length}
    <div class="empty"><p>Nothing in the history matches.</p></div>
  {:else}
    {#each days as d (d.day)}
      <div class="group">
        <h3 class="subheading">{day(d.day) || 'No date'}<span class="slug">{d.rows.length} {d.rows.length === 1 ? 'change' : 'changes'}</span></h3>
        <ul class="items">
          {#each d.rows as r (r.id)}
            <li class="item log">
              <div class="main">
                {#if app.ix.byId.has(r.itemId)}
                  <button type="button" class="name" onclick={() => app.open(r.itemId)}>{r.name}</button>
                {:else}
                  <span class="name gone">{r.name}</span>
                {/if}
                <span class="meta">{logLine(r, app.ctx.piles)}</span>
              </div>
              <div class="side"><span class="meta">{time(r.at)}</span></div>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
    {#if rows.length > limit}
      <div class="actions" style="margin-top: var(--space-4)"><button type="button" class="secondary" onclick={() => (limit += STEP)}>Show older</button></div>
    {/if}
  {/if}
</section>
