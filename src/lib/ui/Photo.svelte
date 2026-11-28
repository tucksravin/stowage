<script lang="ts">
  // One saved photo. Shows a dash until it loads, and if it cannot be found.
  import type { AppState } from './state.svelte';

  let { app, id, alt = '', size = 48 }: { app: AppState; id: string | null | undefined; alt?: string; size?: number } = $props();

  let url = $state<string | null>(null);
  $effect(() => {
    const want = id;
    url = null;
    if (!want) return;
    let live = true;
    void app.photoUrl(want).then((u) => {
      if (live) url = u;
    });
    return () => {
      live = false;
    };
  });
</script>

{#if url}
  <img class="thumb" src={url} {alt} width={size} height={size} loading="lazy" style:width="{size}px" style:height="{size}px" />
{:else}
  <span class="thumb none" aria-hidden="true" style:width="{size}px" style:height="{size}px">—</span>
{/if}
