<script lang="ts">
  // Add from a photo: up to four photos go to the site, suggested rows come back for review.
  // Nothing is saved until a row is ticked and Add is pressed.
  import { MAX_SCAN_PHOTOS, num, pathText, plural, rowItem, similar, UNDECIDED, type ScanRow } from '../model';
  import { shrink } from './photos';
  import { ScanFailed } from './scan';
  import { saveError, type AppState } from './state.svelte';
  import WhereSelect from './WhereSelect.svelte';

  let { app }: { app: AppState } = $props();

  interface Row extends ScanRow {
    pile: string;
  }
  interface Scan {
    busy: boolean;
    ctl: AbortController;
    rows: Row[];
    blobs: Blob[];
    urls: string[];
    error: string;
    /** What the reading used, so its cost can be worked out. */
    used: string;
  }

  let scan = $state<Scan | null>(null);
  let where = $state('');
  let saving = $state(false);
  let status = $state({ text: '', err: false });
  let fileInput: HTMLInputElement | undefined = $state();

  const ticked = $derived(scan ? scan.rows.filter((r) => r.on && r.name.trim()).length : 0);

  function close(): void {
    if (scan) for (const u of scan.urls) URL.revokeObjectURL(u);
    scan = null;
    status = { text: '', err: false };
  }

  async function picked(): Promise<void> {
    const files = [...(fileInput?.files ?? [])].slice(0, MAX_SCAN_PHOTOS);
    if (fileInput) fileInput.value = '';
    if (!files.length || !app.session.scan) return;
    close();
    const remembered = app.recall('where');
    where = remembered && app.ix.byId.has(remembered) ? remembered : '';
    const pile = app.recall('pile') || UNDECIDED;
    const mine: Scan = { busy: true, ctl: new AbortController(), rows: [], blobs: [], urls: [], error: '', used: '' };
    scan = mine;
    try {
      const blobs: Blob[] = [];
      for (const f of files) blobs.push(await shrink(f));
      // Compare by the controller: `scan` is a reactive copy, never the same object as `mine`.
      if (scan?.ctl !== mine.ctl) return;
      scan = { ...mine, blobs, urls: blobs.map((b) => URL.createObjectURL(b)) };
      const out = await app.session.scan(blobs, mine.ctl.signal);
      if (scan?.ctl !== mine.ctl) return;
      const used = `Read by ${out.model}: ${out.usage.inputTokens.toLocaleString('en-US')} tokens in, ${out.usage.outputTokens.toLocaleString('en-US')} out.`;
      scan = { ...scan, busy: false, used, rows: out.rows.map((r) => ({ ...r, pile: app.ctx.piles.some((p) => p.id === pile) ? pile : UNDECIDED })) };
    } catch (e) {
      if (mine.ctl.signal.aborted || scan?.ctl !== mine.ctl) return;
      scan = { ...scan, busy: false, error: e instanceof ScanFailed ? e.message : 'The photo couldn’t be read just now. Try again.' };
    }
  }

  async function save(): Promise<void> {
    if (!scan || saving) return;
    const rows = scan.rows.filter((r) => r.on && r.name.trim());
    if (!rows.length) return;
    saving = true;
    try {
      // One stored photo for each picture that a ticked row appears in; several things can share it.
      const ids = new Map<number, string>();
      for (const n of new Set(rows.map((r) => r.photo))) {
        const blob = scan.blobs[n];
        if (!blob) continue;
        status = { text: 'Saving the photo…', err: false };
        try {
          ids.set(n, await app.store.putPhoto(blob));
        } catch {
          status = { text: 'The photo couldn’t be stored; saving the things without it.', err: false };
        }
      }
      let k = 0;
      for (const r of rows) {
        k += 1;
        status = { text: `Saving ${k} of ${rows.length}…`, err: false };
        await app.add(rowItem(r, { where: where && app.ix.byId.has(where) ? where : null, photoId: ids.get(r.photo), sortId: app.sorting ? app.ctx.sortId : null, pile: r.pile }));
        r.on = false;
      }
      close();
      app.say(`Added ${rows.length} ${plural(rows.length, 'thing', 'things')} from the photo.`);
    } catch (e) {
      status = { text: saveError(e, 'Some of these didn’t save. The ones still ticked are not saved yet; press Add again.'), err: true };
    } finally {
      saving = false;
    }
  }
</script>

{#if app.session.scan}
  <div class="scan-start">
    <button type="button" class="secondary" id="scanBtn" disabled={!app.loaded || scan?.busy} onclick={() => fileInput?.click()}>Add from a photo</button>
    <span class="hint">Up to {MAX_SCAN_PHOTOS} photos. Claude lists what it sees; you check the list before anything is saved.</span>
    <input type="file" id="scanFile" accept="image/*" multiple hidden bind:this={fileInput} onchange={picked} />
  </div>
{/if}

{#if scan}
  <section class="add scan" id="scan" aria-label="From the photo">
    <h2 class="subheading">From the photo</h2>
    {#if scan.urls.length}
      <div class="scan-photos">{#each scan.urls as u, n (u)}<img src={u} alt={`Photo ${n + 1}`} />{/each}</div>
    {/if}
    {#if scan.busy}
      <p class="status" role="status">Looking at the photo. This can take up to a minute.</p>
      <div class="actions"><button type="button" class="secondary" onclick={() => { scan?.ctl.abort(); close(); }}>Stop</button></div>
    {:else if scan.error || !scan.rows.length}
      <p class="status err" role="status">{scan.error || 'Nothing was picked out of that photo. Try a closer one.'}</p>
      <div class="actions"><button type="button" class="secondary" onclick={close}>Close</button></div>
    {:else}
      <p class="hint">Untick anything wrong and fix the names. Weights and prices here are Claude's guesses from the picture; they are saved as guesses.</p>
      <div class="row"><label class="f"><span>Where they all are</span><WhereSelect {app} id="scanWhere" bind:value={where} /></label></div>
      {#each scan.rows as r, n (n)}
        {@const hit = similar(app.ix, r.name, 1)[0]}
        <div class="scanrow" class:off={!r.on}>
          <div class="top-line">
            <input type="checkbox" id={`scan_on_${n}`} aria-label={`Add ${r.name}`} bind:checked={r.on} />
            <input type="text" id={`scan_name_${n}`} aria-label="What it is" bind:value={r.name} />
          </div>
          <div class="row">
            <label class="f narrow"><span>How many</span><input type="number" id={`scan_qty_${n}`} min="0" step="any" inputmode="decimal" value={r.qty ?? ''} oninput={(e) => (r.qty = num(e.currentTarget.value))} /></label>
            <label class="f narrow"><span>Lb each</span><input type="number" id={`scan_lb_${n}`} min="0" step="any" inputmode="decimal" value={r.lbEach ?? ''} oninput={(e) => (r.lbEach = num(e.currentTarget.value))} /></label>
            <label class="f narrow"><span>Sells for, $</span><input type="number" id={`scan_sells_${n}`} min="0" step="any" inputmode="decimal" value={r.sells ?? ''} oninput={(e) => (r.sells = num(e.currentTarget.value))} /></label>
            <label class="f"><span>Kind</span>
              <select id={`scan_kind_${n}`} bind:value={r.kind}>
                <option value="">Not said</option>
                {#each app.kinds as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
              </select>
            </label>
            {#if app.sorting}
              <label class="f narrow" style="flex-basis: 130px"><span>Pile</span>
                <select id={`scan_pile_${n}`} bind:value={r.pile}>{#each app.ctx.piles as p (p.id)}<option value={p.id}>{p.label}</option>{/each}</select>
              </label>
            {/if}
          </div>
          {#if hit}<p class="dupes indent">Already listed: <b>{hit.name}</b> ({pathText(app.ix, hit)})</p>{/if}
          {#if r.notes}<p class="hint indent">{r.notes}</p>{/if}
        </div>
      {/each}
      <div class="actions">
        <button type="button" class="primary" id="scanAdd" disabled={!ticked || saving} onclick={save}>{ticked ? `Add ${ticked} ${plural(ticked, 'thing', 'things')}` : 'Nothing ticked'}</button>
        <button type="button" class="ghost" disabled={saving} onclick={close}>Discard</button>
      </div>
      <p class="status" class:err={status.err} role="status" id="scanStatus">{status.text}</p>
      <p class="hint" id="scanUsed">{scan.used}</p>
    {/if}
  </section>
{/if}
