<script lang="ts">
  // Merging: pick the records that are the same thing as the open one, see the record as it will be, then confirm.
  // Nothing is written until Merge is pressed. The rules are `mergeView`, `doubles` and `mergeFind` in the model.
  import { doubles, MAX_PHOTOS, mergeFind, mergeView, mergeWhy, num, pathText, plural, qtyOf, type Item } from '../model';
  import type { AppState } from './state.svelte';
  import Photo from './Photo.svelte';

  let { app, item, oncancel, ondone }: { app: AppState; item: Item; oncancel: () => void; ondone: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const openId = item.id;
  let picked = $state<string[]>([]);
  let stay = $state(openId);
  let q = $state('');
  /** The name and the count as he typed them. Null until he does: the record's own, as it is now, are shown and kept. */
  let name = $state<string | null>(null);
  let qty = $state<string | null>(null);
  /** The version of each record when he chose it. A record that has changed since is shown again before the merge goes. */
  // svelte-ignore state_referenced_locally
  let seen = $state<Record<string, number>>({ [openId]: app.ix.byId.get(openId)?.rev ?? item.rev ?? 0 });
  let heading = $state<HTMLElement>();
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
  /** A count box left empty is not a count; one never touched asks for nothing. */
  const asked = $derived(qty === null ? null : qty.trim() === '' ? Number.NaN : Number(qty));
  const view = $derived(others.length ? mergeView(app.ix, app.kinds, app.ctx.piles, survivor, others, { name, qty: asked, off }, app.settings.activeSort ?? null) : null);
  const shownQty = $derived(qty ?? String(qtyOf(survivor)));
  /** Records changed somewhere else since he chose them. What is shown is the record as it is now. */
  const moved = $derived(all.filter((r) => seen[r.id] !== undefined && seen[r.id] !== (r.rev ?? 0)));

  $effect(() => heading?.focus());

  function toggle(id: string): void {
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    const r = app.ix.byId.get(id);
    if (r && picked.includes(id)) seen[id] = r.rev ?? 0;
    if (!picked.includes(stay) && stay !== openId) keep(openId);
    status = { text: '', err: false };
  }

  /** Choose the record that stays. The name and the count are its own again, until he types others. */
  function keep(id: string): void {
    stay = id;
    name = null;
    qty = null;
  }

  /** He has looked at the records as they are now. */
  function look(): void {
    for (const r of moved) seen[r.id] = r.rev ?? 0;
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
    if (!view?.ok || !view.op || moved.length) return;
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
  <h3 class="subheading" tabindex="-1" bind:this={heading}>Merge another record into this one</h3>
  <p class="hint">For one thing listed twice, or several of a kind kept as one count. One record stays. The others are deleted, and their history is kept with the one that stays.</p>

  {#if likely.length}
    <fieldset class="pick">
      <legend>Likely the same thing</legend>
      {#each likely as r (r.id)}{@render row(r)}{/each}
    </fieldset>
  {/if}
  <label class="f"><span>Find {likely.length ? 'another' : 'the other'} record</span><input type="search" id="m_q" bind:value={q} placeholder="Part of its name" /></label>
  {#if results.length}
    <div class="pick" role="group" aria-label="Records found">{#each results as r (r.id)}{@render row(r)}{/each}</div>
  {:else if q.trim()}
    <p class="hint">Nothing else on the list has that in its name.</p>
  {/if}

  <p class="status err" role="status" id="m_why">{view && !view.ok ? mergeWhy(view) : ''}</p>
  {#if view?.ok}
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
        <label class="f"><span>What it is</span><input type="text" id="m_name" value={name ?? survivor.name} oninput={(e) => (name = e.currentTarget.value)} placeholder={survivor.name} /></label>
        <label class="f narrow"><span>How many</span><input type="number" id="m_qty" value={shownQty} oninput={(e) => (qty = e.currentTarget.value)} min="0" step="any" inputmode="decimal" aria-describedby="m_counts" /></label>
      </div>
      <p class="hint" id="m_counts">
        Counts are not added up for you: these records have {view.countsText.join(' and ')}.
        {#if view.sum !== null && num(shownQty) !== view.sum}<button type="button" class="ghost" id="m_sum" onclick={() => (qty = String(view.sum))}>Make it {view.sum}</button>{/if}
      </p>
      <p class="status err" role="status" id="m_badqty">{view.badQty ? 'The count has to be a number, zero or more.' : ''}</p>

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
          <p class="status err" role="status" id="m_untick">{view.untick ? `These records have ${view.photos.length} photos and a record holds ${MAX_PHOTOS}. Untick ${view.untick} more.` : ''}</p>
          {#if view.untick}
            <!-- Said above. -->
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

  <p class="status err" role="status" id="m_moved">
    {#if moved.length}
      {moved.map((r) => `“${r.name}”`).join(', ')} {plural(moved.length, 'was', 'were')} changed somewhere else while this was open. What is shown here is the record as it is now.
      <button type="button" class="ghost" id="m_look" onclick={look}>I have looked</button>
    {/if}
  </p>
  <div class="actions">
    {#if view?.ok}
      <button type="button" class="primary" id="m_go" disabled={busy || !view.op || moved.length > 0} onclick={go}>Merge {view.deleted.length + 1} records into one</button>
    {/if}
    <button type="button" class="secondary" id="m_cancel" onclick={oncancel}>{view?.ok ? 'Cancel' : 'Close'}</button>
  </div>
  <p class="status" class:err={status.err} role="status">{status.text}</p>
</div>
