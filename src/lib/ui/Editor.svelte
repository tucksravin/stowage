<script lang="ts">
  // The editor for one record: a thing, parts, a box or a place. It saves only the fields that changed.
  import {
    destinationsOf, diff, draftOf, MAX_PHOTOS, fullPath, GOES_CHOICES, isBoxy, kindId, lastUsedChoices, NOT_PLACED, num, plural, present, qtyOf,
    r2, RESERVED_PILE_IDS, split, STATUS_CHOICES, type Destination, type Draft, type Item, type WriteOp,
  } from '../model';
  import { tick } from 'svelte';
  import { saveError, type AppState } from './state.svelte';
  import Merge from './Merge.svelte';
  import Photo from './Photo.svelte';
  import WhereSelect from './WhereSelect.svelte';

  let { app, item, onclose }: { app: AppState; item: Item; onclose: () => void } = $props();

  // The record as it was when the editor opened. Changes are worked out against this, and the save is pinned to its version.
  // svelte-ignore state_referenced_locally
  const read = item;
  const boxy = isBoxy(read);
  // svelte-ignore state_referenced_locally
  const d = $state<Draft>(draftOf(app.ix, read));
  let where = $state(d.in ?? '');
  let rebuy = $state(d.rebuy == null ? '' : d.rebuy ? 'yes' : 'no');
  let status = $state({ text: '', err: false });
  let busy = $state(false);
  let confirming = $state(false);
  let merging = $state(false);

  const lastUsedOpts = lastUsedChoices(new Date().getFullYear(), read.lastUsed);
  const inside = $derived((app.ix.kids.get(read.id) ?? []).length);

  // A top-level place can be somewhere things are going.
  const topPlace = read.type === 'place' && !d.in;
  // svelte-ignore state_referenced_locally
  const dest0 = destinationsOf(app.settings).find((x) => x.placeId === read.id) ?? null;
  let isDest = $state(!!dest0);
  let limitLb = $state<number | null>(dest0?.limitLb ?? null);
  let fixedLb = $state<number | null>(dest0?.fixedLb ?? null);
  let prefix = $state(dest0?.labelPrefix ?? '');
  let doneIs = $state<Destination['done']>(dest0?.done ?? 'packed');

  let photoFiles = $state<FileList | null>(null);
  // Photos saved by a save that then failed, so a second try does not keep them twice.
  let fresh: string[] = [];

  let splitN = $state<number | null>(null);
  let splitTo = $state('');

  function draft(): Draft {
    return {
      ...$state.snapshot(d),
      in: where || null,
      rebuy: rebuy === 'yes' ? true : rebuy === 'no' ? false : null,
      qty: num(d.qty), unitWeightLb: num(d.unitWeightLb), packedWeightLb: num(d.packedWeightLb),
      resaleUsd: num(d.resaleUsd), replaceUsd: num(d.replaceUsd), priceUsd: num(d.priceUsd),
    };
  }

  /** The destinations list with this place's entry added, changed or taken out. Null when nothing changed. */
  function destinations(name: string): Destination[] | null {
    if (!topPlace) return null;
    const all = destinationsOf(app.settings);
    if (!isDest) return dest0 ? all.filter((x) => x.id !== dest0.id) : null;
    const next: Destination = {
      id: dest0?.id ?? kindId(name, [...RESERVED_PILE_IDS, ...all.map((x) => x.id)]),
      name, placeId: read.id, limitLb: num(limitLb), fixedLb: num(fixedLb), labelPrefix: prefix.trim() || null, done: doneIs,
    };
    if (dest0 && JSON.stringify(dest0) === JSON.stringify({ ...dest0, ...next })) return null;
    return dest0 ? all.map((x) => (x.id === dest0.id ? { ...x, ...next } : x)) : [...all, next];
  }

  /** The destinations list as a change for the same batch as the record, pinned to the setup as read. */
  const setup = (destinations: Destination[]): WriteOp => ({ op: 'patchSettings', patch: { destinations }, rev: app.settings.rev ?? 0 });

  async function save(): Promise<void> {
    busy = true;
    status = { text: 'Saving…', err: false };
    try {
      if (photoFiles?.length && !fresh.length) {
        status = { text: 'Saving photos…', err: false };
        fresh = await app.addPhotos(photoFiles, MAX_PHOTOS - d.photos.length);
        d.photos = [...d.photos, ...fresh];
      }
    } catch (e) {
      busy = false;
      status = { text: saveError(e, "The photos didn't save. Try again, or with smaller ones."), err: true };
      return;
    }
    const { patch, logs, removedPhotos } = diff(app.ix, read, draft());
    const dests = destinations((patch.name ?? read.name).trim());
    // The record and the setup that names it as somewhere things go are one batch: both are saved, or neither.
    if (!(await app.patch(read, patch, logs, dests ? [setup(dests)] : []))) {
      busy = false;
      status = { text: app.notice.text, err: true };
      return;
    }
    for (const p of removedPhotos) void app.dropPhoto(p, read.id);
    onclose();
  }

  async function remove(): Promise<void> {
    busy = true;
    if (await app.remove(read, dest0 ? [setup(destinationsOf(app.settings).filter((x) => x.id !== dest0.id))] : [])) {
      onclose();
    } else {
      busy = false;
      confirming = false;
      status = { text: app.notice.text, err: true };
    }
  }

  /** A merge works on the record as saved, so anything changed here has to be saved or dropped first. */
  function startMerge(): void {
    if (Object.keys(diff(app.ix, read, draft()).patch).length || photoFiles?.length) {
      status = { text: 'Save your changes first, then merge.', err: true };
      return;
    }
    status = { text: '', err: false };
    merging = true;
  }

  /** Back from the merge screen without merging: the keyboard goes back to the button that opened it. */
  async function stopMerge(): Promise<void> {
    merging = false;
    await tick();
    document.getElementById('e_merge')?.focus();
  }

  async function splitOff(): Promise<void> {
    const s = split(app.ix, read, num(splitN) ?? NaN, splitTo || null);
    if (!s) {
      status = { text: `Enter a number more than 0 and less than ${qtyOf(read)}.`, err: true };
      return;
    }
    busy = true;
    // One change: the lower count, the new record and the history row are saved together, or none of them is.
    if (await app.splitOff(read, s)) {
      onclose();
      return;
    }
    busy = false;
    status = { text: app.notice.text, err: true };
  }
</script>

<div class="editor">
  {#if boxy}
    <div class="row">
      <label class="f"><span>{read.type === 'box' ? 'What is in it' : 'Name'}</span><input type="text" id="e_name" bind:value={d.name} /></label>
      {#if read.type === 'box'}<label class="f narrow"><span>Label on the box</span><input type="text" id="e_label" bind:value={d.label} /></label>{/if}
    </div>
    <div class="row">
      <label class="f"><span>Inside</span><WhereSelect {app} id="e_in" bind:value={where} placing={read} none={read.type === 'place' ? 'Nothing: a top-level place' : NOT_PLACED} /></label>
      <label class="f"><span>Whereabouts</span><input type="text" id="e_spot" bind:value={d.spot} placeholder="e.g. basement shelf, left" /></label>
    </div>
    {#if read.type === 'box'}
      <div class="row">
        <label class="f mid"><span>How it travels</span>
          <select id="e_goesBy" bind:value={d.goesBy}>{#each GOES_CHOICES as [v, t] (v)}<option value={v}>{t}</option>{/each}</select>
        </label>
        <label class="f narrow"><span>Weight packed, lb</span><input type="number" id="e_packed" bind:value={d.packedWeightLb} min="0" step="any" inputmode="decimal" /></label>
        <label class="f narrow"><span>Weight empty, lb</span><input type="number" id="e_weight" bind:value={d.unitWeightLb} min="0" step="any" inputmode="decimal" /></label>
      </div>
      <p class="hint">A packed weight, from a bathroom scale, is used in place of adding up what is inside.</p>
    {/if}
    <div class="row"><label class="f"><span>Notes</span><textarea id="e_notes" bind:value={d.notes}></textarea></label></div>
    {#if topPlace}
      <div class="part">
        <label class="check"><input type="checkbox" id="e_isDest" bind:checked={isDest} /> Things are going here: make it a pile when sorting</label>
        {#if isDest}
          <div class="row">
            <label class="f narrow"><span>Can carry, lb</span><input type="number" id="e_limit" bind:value={limitLb} min="0" step="any" inputmode="decimal" /></label>
            <label class="f narrow"><span>Already taken, lb</span><input type="number" id="e_fixed" bind:value={fixedLb} min="0" step="any" inputmode="decimal" /></label>
            <label class="f narrow"><span>Box labels start</span><input type="text" id="e_prefix" bind:value={prefix} placeholder="B-" /></label>
            <label class="f"><span>Marking a thing done</span>
              <select id="e_doneIs" bind:value={doneIs}>
                <option value="loaded">Loaded: moves it here at once</option>
                <option value="packed">Packed: it gets here when its box does</option>
              </select>
            </label>
          </div>
          <p class="hint">Leave "can carry" empty if weight is no worry. "Already taken" is weight that is not on the list: people, fittings, fuel.</p>
        {/if}
      </div>
    {/if}
  {:else}
    <div class="row">
      <label class="f mid"><span>This is</span>
        <select id="e_type" bind:value={d.type}><option value="thing">A thing</option><option value="part">Parts or supplies</option></select>
      </label>
      <label class="f"><span>What it is</span><input type="text" id="e_name" bind:value={d.name} /></label>
    </div>
    <div class="row">
      <label class="f"><span>Where it is</span><WhereSelect {app} id="e_in" bind:value={where} placing={read} /></label>
      <label class="f"><span>Whereabouts</span><input type="text" id="e_spot" bind:value={d.spot} placeholder="e.g. under the seat, left" /></label>
      <label class="f"><span>Kind of thing</span>
        <select id="e_category" bind:value={d.category}>
          <option value="">Not said</option>
          {#each app.kinds as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
          {#if d.category && !app.kinds.some((k) => k.id === d.category)}<option value={d.category}>{d.category}</option>{/if}
        </select>
      </label>
    </div>
    <div class="row">
      <label class="f narrow"><span>How many</span><input type="number" id="e_qty" bind:value={d.qty} min="0" step="any" inputmode="decimal" /></label>
      <label class="f narrow"><span>Unit</span><input type="text" id="e_unit" bind:value={d.unit} list="unitList" placeholder="each" /></label>
      <label class="f narrow"><span>Lb each</span><input type="number" id="e_weight" bind:value={d.unitWeightLb} min="0" step="any" inputmode="decimal" /></label>
      <label class="f narrow"><span>Would sell for, $</span><input type="number" id="e_resale" bind:value={d.resaleUsd} min="0" step="any" inputmode="decimal" /></label>
      <label class="f narrow"><span>Costs to replace, $</span><input type="number" id="e_replace" bind:value={d.replaceUsd} min="0" step="any" inputmode="decimal" /></label>
    </div>
    <div class="row">
      <label class="f narrow"><span>Last used</span>
        <select id="e_lastUsed" bind:value={d.lastUsed}>{#each lastUsedOpts as [v, t] (v)}<option value={v}>{t}</option>{/each}</select>
      </label>
      <label class="f narrow"><span>Buy it again?</span>
        <select id="e_rebuy" bind:value={rebuy}><option value="">Not said</option><option value="yes">Yes</option><option value="no">No</option></select>
      </label>
    </div>
    <div class="row">
      <label class="check"><input type="checkbox" id="e_until" bind:checked={d.untilMove} /> I need it until the move</label>
      <label class="check"><input type="checkbox" id="e_low" bind:checked={d.low} /> Running low</label>
      <label class="check"><input type="checkbox" id="e_weighed" bind:checked={d.weighed} /> I weighed it (not a guess)</label>
    </div>
    <div class="row"><label class="f"><span>Notes</span><textarea id="e_notes" bind:value={d.notes}></textarea></label></div>
    <div class="row">
      <label class="f mid"><span>Status</span>
        <select id="e_status" bind:value={d.status}>{#each STATUS_CHOICES as [v, t] (v)}<option value={v}>{t}</option>{/each}</select>
      </label>
      {#if d.status === 'sold'}
        <label class="f narrow"><span>Sold for, $ (total)</span><input type="number" id="e_price" bind:value={d.priceUsd} min="0" step="any" inputmode="decimal" /></label>
      {/if}
      {#if d.status === 'sold' || d.status === 'given' || d.status === 'lent'}
        <label class="f"><span>To whom</span><input type="text" id="e_to" bind:value={d.to} /></label>
      {/if}
    </div>
  {/if}

  {#if d.photos.length}
    <div class="photos">
      {#each d.photos as id (id)}
        <figure>
          <Photo {app} {id} alt={`Photo of ${read.name}`} size={120} />
          <button type="button" class="ghost" onclick={() => (d.photos = d.photos.filter((x) => x !== id))}>Remove</button>
        </figure>
      {/each}
    </div>
  {/if}
  {#if d.photos.length < MAX_PHOTOS}
    <div class="row">
      <label class="f"><span>{boxy ? 'Add photos of what is inside' : 'Add photos'}, up to {MAX_PHOTOS} in all</span><input type="file" id="e_photo" accept="image/*" multiple bind:files={photoFiles} /></label>
    </div>
  {/if}

  <div class="actions">
    <button type="button" class="primary" disabled={busy} onclick={save}>Save</button>
    <button type="button" class="secondary" onclick={onclose}>Close</button>
    {#if confirming}
      <span class="confirm">Delete "{read.name}" for good?{boxy ? '' : ' To keep it in the history, set its status instead.'}
        <button type="button" class="danger" disabled={busy} onclick={remove}>Yes, delete</button>
        <button type="button" class="ghost" onclick={() => (confirming = false)}>Keep it</button>
      </span>
    {:else if boxy && inside}
      <span class="hint">Holds {inside} {plural(inside, 'record', 'records')}. Empty it before deleting it.</span>
    {:else}
      <button type="button" class="ghost" onclick={() => (confirming = true)}>Delete</button>
    {/if}
    {#if !boxy && !merging}<button type="button" class="ghost" id="e_merge" disabled={busy} onclick={startMerge}>Merge with another record</button>{/if}
  </div>
  <p class="status" class:err={status.err} role="status">{status.text}</p>

  {#if merging}<Merge {app} item={read} oncancel={stopMerge} ondone={onclose} />{/if}

  {#if !merging && !boxy && present(read) && qtyOf(read) > 0}
    <div class="row part">
      <label class="f narrow"><span>Move some: how many</span><input type="number" id="e_splitN" bind:value={splitN} min="0" step="any" inputmode="decimal" placeholder={String(r2(qtyOf(read) / 2))} /></label>
      <label class="f"><span>To</span><WhereSelect {app} id="e_splitTo" bind:value={splitTo} /></label>
      <button type="button" class="secondary" style="align-self: end" disabled={busy} onclick={splitOff}>Split off</button>
    </div>
  {/if}
</div>
