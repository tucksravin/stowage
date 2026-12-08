<script lang="ts">
  // Merging: pick the records that are the same thing as the open one, see the record as it will be, then confirm.
  // Nothing is written until Merge is pressed. The rules are `mergeView`, `doubles` and `mergeFind` in the model.
  import { doubles, MAX_PHOTOS, mergeFind, mergeView, mergeWhy, num, pathText, plural, qtyOf, r2, type Item } from '../model';
  import type { AppState } from './state.svelte';
  import Photo from './Photo.svelte';

  let { app, item, oncancel, ondone }: { app: AppState; item: Item; oncancel: () => void; ondone: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const openId = item.id;
  let picked = $state<string[]>([]);
  let stay = $state(openId);
  let q = $state('');
  // svelte-ignore state_referenced_locally
  let name = $state(item.name);
  // svelte-ignore state_referenced_locally
  let qty = $state<number | null>(qtyOf(item));
  /** Photos he has unticked. */
  let off = $state<string[]>([]);
  let busy = $state(false);
  let status = $state({ text: '', err: false });

  // The open record as the list has it now, so the merge is pinned to the version shown here.
  const open = $derived(app.ix.byId.get(openId) ?? item);
  const likely = $derived(doubles(app.ix, open));
  const chosen = $derived(picked.map((id) => app.ix.byId.get(id)).filter((r): r is Item => !!r));
  /** Under the search box: what was found, and anything ticked that the search no longer shows. */
  const results = $derived.by(() => {
    const shown = new Set(likely.map((r) => r.id));
    const out: Item[] = [];
    for (const r of [...chosen, ...mergeFind(app.ix, open, q)]) {
      if (!shown.has(r.id)) out.push(r);
      shown.add(r.id);
    }
    return out;
  });
  const all = $derived([open, ...chosen]);
  const survivor = $derived(all.find((r) => r.id === stay) ?? open);
  const others = $derived(all.filter((r) => r.id !== survivor.id));
  const view = $derived(others.length ? mergeView(app.ix, app.kinds, app.ctx.piles, survivor, others, { name, qty: num(qty), off }, app.settings.activeSort ?? null) : null);
  const sum = $derived(view?.ok ? r2(view.counts.reduce((a, b) => a + b, 0)) : 0);

  function toggle(id: string): void {
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    if (!picked.includes(stay) && stay !== openId) keep(openId);
    status = { text: '', err: false };
  }

  /** Choose the record that stays. The name and the count start again from its own. */
  function keep(id: string): void {
    stay = id;
    const r = app.ix.byId.get(id) ?? open;
    name = r.name;
    qty = qtyOf(r);
  }

  function tick(id: string): void {
    off = off.includes(id) ? off.filter((x) => x !== id) : [...off, id];
  }

  const about = (r: Item): string => {
    const n = qtyOf(r);
    const photos = r.photos?.length ?? 0;
    return [pathText(app.ix, r), n !== 1 || r.unit ? n + (r.unit ? ' ' + r.unit : '') : '', photos ? `${photos} ${plural(photos, 'photo', 'photos')}` : ''].filter(Boolean).join(' · ');
  };

  async function go(): Promise<void> {
    if (!view?.ok || !view.op) return;
    busy = true;
    status = { text: 'Merging…', err: false };
    if (await app.merge(view)) {
      ondone();
      return;
    }
    busy = false;
    status = { text: app.notice.text, err: true };
  }
</script>

{#snippet row(r: Item)}
  <label class="cand">
    <input type="checkbox" checked={picked.includes(r.id)} onchange={() => toggle(r.id)} />
    <Photo {app} id={r.photos?.[0]} alt="" size={40} />
    <span class="main"><span class="cand-name">{r.name}</span><span class="meta">{about(r)}</span></span>
  </label>
{/snippet}

<div class="merge part">
  <h3 class="subheading">Merge another record into this one</h3>
  <p class="hint">For one thing listed twice, or several of a kind kept as one count. One record stays. The others are deleted, and their history is kept with the one that stays.</p>

  {#if likely.length}
    <fieldset class="pick">
      <legend>Likely the same thing</legend>
      {#each likely as r (r.id)}{@render row(r)}{/each}
    </fieldset>
  {/if}
  <label class="f"><span>Find {likely.length ? 'another' : 'the other'} record</span><input type="search" id="m_q" bind:value={q} placeholder="Part of its name" /></label>
  {#if results.length}
    <div class="pick">{#each results as r (r.id)}{@render row(r)}{/each}</div>
  {:else if q.trim()}
    <p class="hint">Nothing else on the list has that in its name.</p>
  {/if}

  {#if view && !view.ok}
    <p class="status err" role="status">{mergeWhy(view)}</p>
  {:else if view}
    <div class="part" id="m_after">
      <h3 class="subheading">After the merge</h3>
      <fieldset class="pick">
        <legend>The record that stays</legend>
        {#each all as r (r.id)}
          <label class="cand">
            <input type="radio" name="m_stay" value={r.id} checked={survivor.id === r.id} onchange={() => keep(r.id)} />
            <Photo {app} id={r.photos?.[0]} alt="" size={40} />
            <span class="main"><span class="cand-name">{r.name}</span><span class="meta">{r.id === openId ? 'The one you have open · ' : ''}{about(r)}</span></span>
          </label>
        {/each}
      </fieldset>

      <div class="row">
        <label class="f"><span>What it is</span><input type="text" id="m_name" bind:value={name} placeholder={survivor.name} /></label>
        <label class="f narrow"><span>How many</span><input type="number" id="m_qty" bind:value={qty} min="0" step="any" inputmode="decimal" /></label>
      </div>
      <p class="hint">
        Counts are not added up for you: these records have {view.counts.join(' and ')}.
        {#if num(qty) !== sum}<button type="button" class="ghost" id="m_sum" onclick={() => (qty = sum)}>Make it {sum}</button>{/if}
      </p>

      {#if view.changes.length}
        <dl class="changes">
          {#each view.changes as c (c.label)}
            <div>
              <dt>{c.label}</dt>
              <dd>
                {#if c.was}<span class="was">{c.was}</span> <span aria-hidden="true">→</span><span class="sr">becomes</span>{/if}
                <span class="now">{c.now || 'Nothing'}</span>
                <span class="meta">{c.from ? `from “${c.from}”` : 'as you set it'}</span>
              </dd>
            </div>
          {/each}
        </dl>
      {:else}
        <p class="hint">Nothing else changes on “{survivor.name}”.</p>
      {/if}

      {#if view.photos.length}
        <fieldset class="pick">
          <legend>Photos</legend>
          <div class="photos">
            {#each view.photos as p (p.id)}
              <label class="tick" class:off={!p.kept}>
                <Photo {app} id={p.id} alt={`Photo from ${p.from}`} size={96} />
                <span class="check"><input type="checkbox" checked={p.kept} onchange={() => tick(p.id)} /> Keep</span>
              </label>
            {/each}
          </div>
          {#if view.untick}
            <p class="status err" role="status" id="m_untick">These records have {view.photos.length} photos and a record holds {MAX_PHOTOS}. Untick {view.untick} more.</p>
          {:else if view.dropped.length}
            <p class="hint">{view.dropped.length} {plural(view.dropped.length, 'photo is', 'photos are')} left out, and deleted with the merge unless another record shows {plural(view.dropped.length, 'it', 'them')}.</p>
          {:else}
            <p class="hint">All {view.photos.length} are kept. The first is the thumbnail. Untick one to leave it out.</p>
          {/if}
        </fieldset>
      {/if}

      <p class="confirm">Deleted by the merge: {view.deleted.map((r) => `“${r.name}”`).join(', ')}.</p>
    </div>
  {/if}

  <div class="actions">
    {#if view?.ok}
      <button type="button" class="primary" id="m_go" disabled={busy || !view.op} onclick={go}>Merge {view.deleted.length + 1} records into one</button>
    {/if}
    <button type="button" class="secondary" id="m_cancel" onclick={oncancel}>{view?.ok ? 'Cancel' : 'Close'}</button>
  </div>
  <p class="status" class:err={status.err} role="status">{status.text}</p>
</div>
