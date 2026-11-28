<script lang="ts">
  // The parts of the list that are the owner's to shape: the kinds of thing, and where things are going.
  import { addKind, budgetOf, DEFAULT_KINDS, destinationsOf, kindCounts, plural, removeKind, renameKind, type Kind } from '../model';
  import type { AppState } from './state.svelte';

  let { app }: { app: AppState } = $props();

  let newLabel = $state('');
  let status = $state({ text: '', err: false });
  let confirmReset = $state(false);

  const counts = $derived(kindCounts(app.snap.items));
  const dests = $derived(destinationsOf(app.settings));
  const custom = $derived(!!app.settings.kinds?.length);

  async function save(next: Kind[] | null, done: string, refused: string): Promise<boolean> {
    if (!next) {
      status = { text: refused, err: true };
      return false;
    }
    const ok = await app.patchSettings({ kinds: next });
    status = ok ? { text: done, err: false } : { text: app.notice.text, err: true };
    return ok;
  }

  async function add(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const label = newLabel.trim();
    if (await save(addKind(app.kinds, label), `Added "${label}".`, label ? `"${label}" is already on the list.` : 'Give the kind a name.')) newLabel = '';
  }

  async function rename(k: Kind, label: string, input: HTMLInputElement): Promise<void> {
    if (label.trim() === k.label) return;
    if (!(await save(renameKind(app.kinds, k.id, label), `Renamed to "${label.trim()}".`, label.trim() ? `"${label.trim()}" is already on the list.` : 'A kind needs a name.'))) input.value = k.label;
  }

  async function reset(): Promise<void> {
    confirmReset = false;
    const ok = await app.patchSettings({ kinds: null });
    status = ok ? { text: 'The list is back to the one Stowage starts with.', err: false } : { text: app.notice.text, err: true };
  }
</script>

<section aria-label="Setup" class="setup">
  <div class="list-head"><h2 class="heading">Setup</h2></div>

  <div class="group">
    <h3 class="subheading">Kinds of thing<span class="slug">{app.kinds.length} {plural(app.kinds.length, 'kind', 'kinds')}</span></h3>
    <p class="hint">Rename a kind and everything of that kind follows. Remove one and its things show as having no kind until you give them another.</p>
    <ul class="items">
      {#each app.kinds as k (k.id)}
        {@const n = counts.get(k.id) ?? 0}
        <li class="item">
          <div class="main"><input type="text" aria-label={`Name of the kind ${k.label}`} value={k.label} onchange={(e) => rename(k, e.currentTarget.value, e.currentTarget)} /></div>
          <div class="side">
            <span class="meta">{n} {plural(n, 'thing', 'things')}</span>
            <button type="button" class="ghost" disabled={app.kinds.length < 2} onclick={() => save(removeKind(app.kinds, k.id), `Removed "${k.label}".`, 'The list needs at least one kind.')}>Remove</button>
          </div>
        </li>
      {/each}
    </ul>
    <form class="startsort" style="margin-top: var(--space-4)" onsubmit={add} autocomplete="off">
      <label class="f"><span>A new kind</span><input type="text" id="newKind" bind:value={newLabel} placeholder="e.g. art supplies" /></label>
      <button class="primary" type="submit">Add</button>
      {#if custom && !confirmReset}<button class="ghost" type="button" onclick={() => (confirmReset = true)}>Back to the starting list</button>{/if}
    </form>
    {#if confirmReset}
      <div class="actions confirm" style="margin-top: var(--space-3)">Replace this list with the {DEFAULT_KINDS.length} kinds Stowage starts with?
        <button type="button" class="danger" onclick={reset}>Yes, replace it</button>
        <button type="button" class="ghost" onclick={() => (confirmReset = false)}>Keep mine</button>
      </div>
    {/if}
    <p class="status" class:err={status.err} role="status">{status.text}</p>
  </div>

  <div class="group">
    <h3 class="subheading">Where things are going<span class="slug">{dests.length} {plural(dests.length, 'place', 'places')}</span></h3>
    {#if dests.length}
      <ul class="items">
        {#each dests as d (d.id)}
          {@const place = d.placeId ? app.ix.byId.get(d.placeId) : undefined}
          {@const budget = budgetOf(d)}
          <li class="item">
            <div class="main">
              {#if place}<button type="button" class="name" onclick={() => app.open(place.id)}>{d.name}</button>{:else}<span class="name gone">{d.name}</span>{/if}
              <span class="meta">{d.done === 'loaded' ? 'Done means loaded: the thing moves there at once' : 'Done means packed: it gets there when its box does'}{budget != null ? ` · ${budget.toLocaleString('en-US')} lb for what is on the list` : ''}{d.labelPrefix ? ` · box labels start ${d.labelPrefix}` : ''}{place ? '' : ' · its place was deleted'}</span>
            </div>
          </li>
        {/each}
      </ul>
      <p class="hint" style="margin-top: var(--space-3)">Each is a pile when you sort. Open one to change its limit, or to stop it being a pile.</p>
    {:else}
      <p class="empty-note">None yet. Open a top-level place in the inventory and tick "Things are going here". It then becomes a pile when you sort, and can have a weight limit.</p>
    {/if}
  </div>
</section>
