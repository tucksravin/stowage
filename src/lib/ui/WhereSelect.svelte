<script lang="ts">
  // A picker of every place and box, by its full path.
  import { containers, fullPath, mayHold, NOT_PLACED, type Item } from '../model';
  import type { AppState } from './state.svelte';

  interface Props {
    app: AppState;
    value: string;
    id?: string;
    /** The record being placed, so it cannot be put inside itself. */
    placing?: Item | null;
    /** Offer "+ New place or box…", which gives the value "__new". */
    withNew?: boolean;
    /** The text for "nowhere". */
    none?: string;
    /** Offer "Not placed yet" as a second choice with the value "__none", for filtering. */
    withNowhere?: boolean;
    onchange?: () => void;
  }
  let { app, value = $bindable(), id, placing = null, withNew = false, none = NOT_PLACED, withNowhere = false, onchange }: Props = $props();

  const list = $derived(containers(app.ix).filter((c) => mayHold(app.ix, placing, c)));
</script>

<select {id} bind:value {onchange}>
  <option value="">{none}</option>
  {#each list as c (c.id)}
    <option value={c.id}>{fullPath(app.ix, c)}</option>
  {/each}
  {#if withNowhere}<option value="__none">{NOT_PLACED}</option>{/if}
  {#if withNew}<option value="__new">+ New place or box…</option>{/if}
</select>
