<script lang="ts">
  // Decides where the list is kept on this visit, asks for the passphrase when the site wants one, then shows the app.
  import { pickMode, readProbe, type Mode, type Probe } from '../model';
  import { deviceStore, siteStore } from '../store';
  import App from '../../App.svelte';
  import { scanPhotos } from './scan';
  import { AppState, pref } from './state.svelte';

  let mode = $state<Mode | 'checking'>('checking');
  let app = $state.raw<AppState | null>(null);
  let passphrase = $state('');
  let busy = $state(false);
  let error = $state('');

  const memory = () => ({ usedSite: pref.get('usedSite') === '1', choseDevice: pref.get('mode') === 'device' });

  /** Whether this site can read photos, as it last said. */
  let canScan = false;

  async function probe(): Promise<Probe> {
    try {
      const res = await fetch('/api/session', { credentials: 'same-origin', headers: { accept: 'application/json' } });
      const body: unknown = (res.headers.get('content-type') ?? '').includes('json') ? await res.json().catch(() => null) : null;
      canScan = (body as { scan?: unknown } | null)?.scan === true;
      return readProbe(res.status, body);
    } catch {
      return 'unreachable';
    }
  }

  async function decide(): Promise<void> {
    mode = 'checking';
    const p = await probe();
    const m = pickMode(p, memory());
    if (m === 'site') {
      pref.set('usedSite', '1');
      app = new AppState(siteStore({ onSignedOut: () => void signedOut() }), { signOut, ...(canScan ? { scan: scanPhotos } : {}) });
    } else if (m === 'device') {
      // Offer the way back to the shared list only where there is one.
      app = new AppState(deviceStore(), p === 'none' ? {} : { useSite });
    } else {
      app = null;
    }
    if (app) void app.start();
    mode = m;
  }

  async function signIn(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    if (busy || !passphrase) return;
    busy = true;
    error = '';
    try {
      const res = await fetch('/api/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passphrase }) });
      if (res.status === 204) {
        passphrase = '';
        pref.set('mode', '');
        await decide();
      } else if (res.status === 429) error = 'Too many tries. Wait a minute, then try again.';
      else if (res.status === 401) error = 'That is not the passphrase.';
      else error = 'The site could not sign you in. Try again.';
    } catch {
      error = 'The site could not be reached. Check the connection and try again.';
    } finally {
      busy = false;
    }
  }

  async function signOut(): Promise<void> {
    await fetch('/api/session', { method: 'DELETE', credentials: 'same-origin', headers: { 'x-stowage': '1' } }).catch(() => {});
    await decide();
  }

  async function signedOut(): Promise<void> {
    if (mode !== 'site') return;
    error = 'You were signed out. Sign in again to carry on.';
    app = null;
    mode = 'signin';
  }

  function useDevice(): void {
    pref.set('mode', 'device');
    void decide();
  }

  function useSite(): void {
    pref.set('mode', '');
    void decide();
  }

  void decide();
</script>

{#if app && (mode === 'site' || mode === 'device')}
  {#key app}<App {app} />{/key}
{:else}
  <div class="wrap gate">
    <header class="top-bar"><div><div class="slug">Inventory</div><h1 class="title">Stowage</h1></div></header>
    {#if mode === 'signin'}
      <form class="add" onsubmit={signIn}>
        <h2 class="subheading">Sign in</h2>
        <p class="hint">This list is shared between your devices and kept on this site, behind a passphrase.</p>
        <!-- svelte-ignore a11y_autofocus -->
        <label class="f"><span>Passphrase</span><input type="password" id="passphrase" bind:value={passphrase} autocomplete="current-password" autofocus /></label>
        <div class="actions">
          <button class="primary" type="submit" disabled={busy || !passphrase}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button class="ghost" type="button" id="useDevice" onclick={useDevice}>Try it on this device instead</button>
        </div>
        <p class="status" class:err={!!error} role="status">{error}</p>
        <p class="hint">Trying it on this device keeps a separate list in this browser. It does not show or change the shared one.</p>
      </form>
    {:else if mode === 'unreachable'}
      <div class="add">
        <h2 class="subheading">The site is not answering</h2>
        <p class="hint">The shared list is kept on the site, so it cannot be shown or changed until the site can be reached. Nothing is lost.</p>
        <div class="actions"><button class="primary" type="button" onclick={() => void decide()}>Try again</button></div>
      </div>
    {:else}
      <p class="hint" role="status">Opening…</p>
    {/if}
  </div>
{/if}
