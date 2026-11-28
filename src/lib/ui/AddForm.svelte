<script lang="ts">
  // Add by hand. Where and kind stay set for the next one.
  import {
    GOES_CHOICES, labelSuggest, MAX_PHOTOS, UNDECIDED, lastUsedChoices, newId, newItemBody, num, pathText, qtyOf, similar,
    type AddForm, type GoesBy, type ItemType, type NewItem,
  } from '../model';
  import { saveError, type AppState } from './state.svelte';
  import WhereSelect from './WhereSelect.svelte';

  let { app }: { app: AppState } = $props();

  let type = $state<ItemType>('thing');
  let name = $state('');
  // The remembered choices are read once, when the form is made.
  // svelte-ignore state_referenced_locally
  let where = $state(app.recall('where'));
  // svelte-ignore state_referenced_locally
  let kind = $state(app.recall('kind'));
  let label = $state('');
  let goesBy = $state<GoesBy | ''>('');
  let qty = $state<number | null>(null);
  let unit = $state('');
  let weightLb = $state<number | null>(null);
  let weighed = $state(false);
  let resaleUsd = $state<number | null>(null);
  let replaceUsd = $state<number | null>(null);
  let lastUsed = $state('');
  let rebuy = $state('');
  let untilMove = $state(false);
  let notes = $state('');
  let photoFiles = $state<FileList | null>(null);
  let photoInput: HTMLInputElement | undefined = $state();

  let newName = $state('');
  let newIn = $state('');
  let newIsBox = $state(false);
  let newLabel = $state('');

  // svelte-ignore state_referenced_locally
  let pile = $state(app.recall('pile') || UNDECIDED);
  const pileId = $derived(app.ctx.piles.some((p) => p.id === pile) ? pile : UNDECIDED);

  let busy = $state(false);
  let status = $state({ text: '', err: false });
  let nameInput: HTMLInputElement | undefined = $state();
  let newNameInput: HTMLInputElement | undefined = $state();

  const boxy = $derived(type === 'box' || type === 'place');
  const adding = $derived(where === '__new');
  // A remembered place may have been deleted since.
  const whereId = $derived(where && where !== '__new' && app.ix.byId.has(where) ? where : '');
  const suggested = $derived(labelSuggest(app.ix, app.settings, whereId || null));
  const newSuggested = $derived(labelSuggest(app.ix, app.settings, newIn || null));
  const dupes = $derived(boxy ? [] : similar(app.ix, name));
  const lastUsedOpts = lastUsedChoices(new Date().getFullYear());

  async function submit(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      nameInput?.focus();
      return;
    }
    if (adding && !newName.trim()) {
      status = { text: 'Give the new place or box a name.', err: true };
      newNameInput?.focus();
      return;
    }
    busy = true;
    status = { text: 'Saving…', err: false };
    try {
      let dest = whereId;
      if (adding) {
        const parent = newIn && app.ix.byId.has(newIn) ? newIn : null;
        const c: NewItem = { v: 2, name: newName.trim(), type: newIsBox ? 'box' : 'place', in: parent, status: 'have' };
        if (newIsBox) c.label = newLabel.trim() || newSuggested;
        dest = (await app.add(c, newId('c'))).id;
        where = dest;
        app.remember('where', dest);
        newName = '';
        newLabel = '';
        newIsBox = false;
      }
      const form: AddForm = {
        type, name: trimmed, where: dest || null, kind, label, goesBy, qty: num(qty), unit, weightLb: num(weightLb), weighed,
        resaleUsd: num(resaleUsd), replaceUsd: num(replaceUsd), lastUsed, rebuy: rebuy === 'yes' ? true : rebuy === 'no' ? false : null,
        untilMove, notes, pile: pileId, sortId: app.sorting ? app.ctx.sortId : null,
      };
      // A place made just above is already in the index: the store tells its subscribers before the add resolves.
      const body = newItemBody(app.ix, form, labelSuggest(app.ix, app.settings, dest || null));
      if (photoFiles?.length) {
        status = { text: 'Saving photos…', err: false };
        const ids = await app.addPhotos(photoFiles, MAX_PHOTOS);
        if (ids.length) body.photos = ids;
      }
      await app.add(body);
      app.remember('kind', kind);
      const to = body.sort ? app.ctx.piles.find((p) => p.id === body.sort?.pile)?.long : null;
      status = { text: body.label ? `Added "${trimmed}" as ${body.label}.` : to ? `Added "${trimmed}" to ${to}.` : `Added "${trimmed}".`, err: false };
      name = '';
      label = '';
      goesBy = '';
      qty = null;
      unit = '';
      weightLb = null;
      weighed = false;
      resaleUsd = null;
      replaceUsd = null;
      lastUsed = '';
      rebuy = '';
      untilMove = false;
      notes = '';
      photoFiles = null;
      if (photoInput) photoInput.value = '';
      nameInput?.focus();
    } catch (e) {
      status = { text: saveError(e, "That didn't save. Press Add again."), err: true };
    } finally {
      busy = false;
    }
  }
</script>

<form class="add" onsubmit={submit} autocomplete="off">
  <h2 class="subheading">Add</h2>
  <div class="row">
    <label class="f mid"><span>This is</span>
      <select id="fType" bind:value={type}>
        <option value="thing">A thing</option>
        <option value="part">Parts or supplies</option>
        <option value="box">A box or bin</option>
        <option value="place">A room or area</option>
      </select>
    </label>
    <label class="f"><span>{type === 'box' ? 'What is in it' : type === 'place' ? 'Name of the room or area' : 'What it is'}</span>
      <input type="text" id="fName" bind:value={name} bind:this={nameInput} required
        placeholder={type === 'box' ? 'e.g. winter clothes' : type === 'place' ? 'e.g. garage' : type === 'part' ? 'e.g. 20 A blade fuses' : 'e.g. road bike, 56 cm'} />
    </label>
  </div>
  {#if dupes.length}
    <p class="dupes">Already listed:
      {#each dupes as h, n (h.id)}{n ? '; ' : ''}<b>{h.name}</b> ({qtyOf(h)}{h.unit && h.unit !== 'each' ? ' ' + h.unit : ''}, {pathText(app.ix, h)}){/each}
    </p>
  {/if}
  <div class="row">
    <label class="f"><span>{boxy ? 'Inside' : 'Where it is'}</span>
      <WhereSelect {app} id="fWhere" bind:value={where} withNew onchange={() => { if (where !== '__new') app.remember('where', where); }} />
    </label>
    {#if !boxy}
      <label class="f"><span>Kind of thing</span>
        <select id="fKind" bind:value={kind}>
          <option value="">Not said</option>
          {#each app.kinds as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
        </select>
      </label>
    {/if}
    {#if type === 'box'}
      <label class="f narrow"><span>Label on the box</span><input type="text" id="fLabel" bind:value={label} placeholder={adding ? '' : suggested} /></label>
    {/if}
  </div>
  {#if adding}
    <div class="newplace">
      <div class="row">
        <label class="f"><span>Name of the new place or box</span><input type="text" id="fNewName" bind:value={newName} bind:this={newNameInput} placeholder="e.g. garage, or winter clothes" /></label>
        <label class="f"><span>Inside</span><WhereSelect {app} id="fNewIn" bind:value={newIn} none="Nothing: a top-level place" /></label>
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" id="fNewIsBox" bind:checked={newIsBox} /> It is a box or bin</label>
        {#if newIsBox}
          <label class="f narrow"><span>Label on the box</span><input type="text" id="fNewLabel" bind:value={newLabel} placeholder={newSuggested} /></label>
        {/if}
      </div>
    </div>
  {/if}
  {#if !boxy && app.sorting}
    <fieldset class="piles" role="radiogroup" aria-label="Pile">
      <legend>Pile</legend>
      {#each app.ctx.piles as p (p.id)}
        <button type="button" class="pile-btn" role="radio" aria-checked={p.id === pileId} onclick={() => { pile = p.id; app.remember('pile', p.id); }}>{p.label}</button>
      {/each}
    </fieldset>
  {/if}
  {#if !boxy}
    <div class="row">
      <label class="f narrow"><span>How many</span><input type="number" id="fQty" bind:value={qty} min="0" step="any" inputmode="decimal" placeholder="1" /></label>
      <label class="f narrow"><span>Unit</span><input type="text" id="fUnit" bind:value={unit} list="unitList" placeholder="each" /></label>
      <label class="f narrow"><span>Lb each</span><input type="number" id="fWeight" bind:value={weightLb} min="0" step="any" inputmode="decimal" /></label>
    </div>
  {/if}
  <details class="more">
      <summary>{type === 'box' ? 'More: how it travels, notes, photos' : type === 'place' ? 'More: notes, photos' : 'More: worth, last used, notes, photos'}</summary>
      {#if type === 'box'}
        <div class="row">
          <label class="f mid"><span>How it travels</span>
            <select id="fGoes" bind:value={goesBy}>{#each GOES_CHOICES as [v, t] (v)}<option value={v}>{t}</option>{/each}</select>
          </label>
        </div>
      {:else if type !== 'place'}
        <div class="row">
          <label class="f narrow"><span>Would sell for, $</span><input type="number" id="fResale" bind:value={resaleUsd} min="0" step="any" inputmode="decimal" /></label>
          <label class="f narrow"><span>Costs to replace, $</span><input type="number" id="fReplace" bind:value={replaceUsd} min="0" step="any" inputmode="decimal" /></label>
          <label class="f narrow"><span>Last used</span>
            <select id="fLastUsed" bind:value={lastUsed}>{#each lastUsedOpts as [v, t] (v)}<option value={v}>{t}</option>{/each}</select>
          </label>
          <label class="f narrow"><span>Buy it again?</span>
            <select id="fRebuy" bind:value={rebuy}><option value="">Not said</option><option value="yes">Yes</option><option value="no">No</option></select>
          </label>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" id="fUntil" bind:checked={untilMove} /> I need it until the move</label>
          <label class="check"><input type="checkbox" id="fWeighed" bind:checked={weighed} /> I weighed it (not a guess)</label>
        </div>
      {/if}
      <div class="row">
        <label class="f"><span>Notes</span><textarea id="fNotes" bind:value={notes} placeholder={type === 'box' ? 'Anything worth knowing about the box' : 'Model, serial, condition. For a bin of small parts: what is in it'}></textarea></label>
      </div>
      <div class="row">
        <label class="f"><span>Photos, up to {MAX_PHOTOS}</span><input type="file" id="fPhoto" accept="image/*" multiple bind:files={photoFiles} bind:this={photoInput} /></label>
      </div>
  </details>
  <div class="actions">
    <button class="primary" type="submit" disabled={busy || !app.loaded}>Add</button>
    <p class="hint">{type === 'box' ? 'Write the label on two sides of the box.' : boxy ? 'Add the place first, then each thing in it.' : app.sorting ? 'Where, kind and pile stay set for the next one.' : 'Where and kind stay set for the next one.'}</p>
  </div>
  <p class="status" class:err={status.err} role="status">{status.text}</p>
</form>
<datalist id="unitList"><option value="each"></option><option value="m"></option><option value="ft"></option><option value="g"></option><option value="oz"></option><option value="sheets"></option><option value="pairs"></option></datalist>
