<script lang="ts">
  import {
    budgetOf, bumpQty, cname, day, destinationAt, fin, goesLabel, inSortView, isBoxy, isDone, kindLabel, lb, loadOf, money, nearestBox,
    NOT_PLACED, NOWHERE, pathText, pileOf, pileTotals, plural, present, qtyOf, statusLabel, weightOf, weightText, type GroupBy, type Item,
    type Pile, type Show,
  } from './lib/model';
  import AddForm from './lib/ui/AddForm.svelte';
  import Editor from './lib/ui/Editor.svelte';
  import History from './lib/ui/History.svelte';
  import Photo from './lib/ui/Photo.svelte';
  import ScanPanel from './lib/ui/ScanPanel.svelte';
  import Setup from './lib/ui/Setup.svelte';
  import type { AppState } from './lib/ui/state.svelte';
  import WhereSelect from './lib/ui/WhereSelect.svelte';

  let { app }: { app: AppState } = $props();

  let copyText = $state('');
  let naming = $state(false);
  let sortName = $state('');
  let confirmFinish = $state(false);

  const totals = $derived(app.sorting ? pileTotals(app.ctx, app.snap.items) : []);
  const openCount = $derived(app.snap.items.filter((i) => inSortView(app.ctx, i) && !isDone(app.ctx, i) && present(i)).length);
  const pileFor = (it: Item): Pile => app.ctx.piles.find((p) => p.id === pileOf(app.ctx, it))!;

  async function startSort(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    if (await app.startSort(sortName)) {
      naming = false;
      sortName = '';
    }
  }

  async function finishSort(): Promise<void> {
    await app.finishSort();
    confirmFinish = false;
  }

  const things = $derived(app.snap.items.filter((i) => !isBoxy(i)));
  const have = $derived(things.filter(present));
  const worth = $derived(have.reduce((s, i) => s + (fin(i.resaleUsd) ? i.resaleUsd : 0) * qtyOf(i), 0));
  const goneCount = $derived(things.length - have.length);
  const tops = $derived((app.ix.kids.get('') ?? []).filter(isBoxy).sort((a, b) => cname(a).localeCompare(cname(b))));
  const loose = $derived((app.ix.kids.get('') ?? []).filter((i) => !isBoxy(i) && present(i)));
  const lastChange = $derived(app.snap.items.reduce((m, i) => (i.updatedAt && i.updatedAt > m ? i.updatedAt : m), ''));
  const empty = $derived(app.loaded && app.snap.items.length === 0);
  const titles: Record<Show, string> = { have: 'What I have', gone: 'Gone and lent', all: 'Everything, gone included' };

  /** Places with a weight limit: what they can still take. */
  const budgets = $derived(
    tops.flatMap((c) => {
      const d = destinationAt(app.settings, c.id);
      const budget = d ? budgetOf(d) : null;
      return d && budget != null ? [{ c, d, budget, w: weightOf(app.ix, c) }] : [];
    }),
  );
  const budgetFor = (id: string) => budgets.find((b) => b.c.id === id) ?? null;

  function toggleEdit(id: string): void {
    app.editId = app.editId === id ? null : id;
  }

  function meta(it: Item): string {
    const q = qtyOf(it);
    const bits: string[] = [];
    if (q !== 1 || it.type === 'part') bits.push(q + (it.unit ? ' ' + it.unit : it.type === 'part' ? ' left' : ''));
    if (app.grouping !== 'where') bits.push(pathText(app.ix, it));
    if (it.spot) bits.push(it.spot);
    const kind = kindLabel(app.kinds, it.category);
    if (app.grouping !== 'kind' && kind) bits.push(kind);
    if (app.sorting && app.grouping !== 'pile') bits.push(pileFor(it).long);
    if (fin(it.resaleUsd)) bits.push('sells for ' + money(it.resaleUsd));
    if (it.gone && fin(it.gone.priceUsd)) bits.push('got ' + money(it.gone.priceUsd));
    const w = loadOf(it);
    if (w != null) bits.push(lb(w) + (it.weightIs === 'guess' ? ' (guess)' : ''));
    if (it.untilMove) bits.push('needed until the move');
    if (app.sorting && isDone(app.ctx, it) && pileFor(it).destination?.done === 'packed' && !nearestBox(app.ix, it)) bits.push('not in a box yet');
    return bits.join(' · ') + (it.notes ? (bits.length ? ' — ' : '') + it.notes : '');
  }

  function goneTag(it: Item): string {
    const how = it.status === 'lent' ? 'Lent' + (it.gone?.to ? ' to ' + it.gone.to : '') : (statusLabel(it.gone?.how) ?? 'Gone');
    return how + (it.gone?.on ? ' ' + day(it.gone.on) : '');
  }

  function headBits(c: Item): string {
    const s = app.tally(c.id);
    const bits = [`${s.things} ${plural(s.things, 'thing', 'things')}`];
    if (c.type === 'box' && fin(c.packedWeightLb)) bits.push(lb(c.packedWeightLb) + ' packed');
    else if (s.things) bits.push(weightText(weightOf(app.ix, c)));
    const goes = c.type === 'box' ? goesLabel(c.goesBy) : null;
    if (goes) bits.push(goes);
    if (c.spot) bits.push(c.spot);
    return bits.join(' · ');
  }

  async function bump(it: Item, by: number): Promise<void> {
    const c = bumpQty(it, by);
    if (c) await app.patch(it, c.patch, [c.log]);
  }

  async function copyList(): Promise<void> {
    const text = app.listText();
    try {
      await navigator.clipboard.writeText(text);
      copyText = '';
      app.say('Copied the list shown below.');
    } catch {
      copyText = text;
    }
  }

  function saveCsv(): void {
    const { filename, data } = app.csv();
    const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    app.say(`Saved a copy as ${filename}.`);
  }
</script>

<div class="wrap">
  <header class="top-bar">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="64.0 104.9 658.0 601.0" role="img" aria-label="Incidental Fox" fill="currentColor"><path d="M64 129C67.1 126.5 68.1 122 71.2 119.5C76.7 115.2 84 112.1 90.8 110.4C98.1 108.6 105.9 108.3 113.3 107.7C139.1 105.8 164.9 107.6 190.7 107.3C208.9 107 227.1 105.5 245.4 105.2C261.4 104.9 277.4 105 293.4 105C319.2 105 345 104.9 370.8 104.9C394.3 105 417.9 106.9 441.5 107C467.2 107.2 493 106.1 518.8 106.5C534.8 106.7 550.8 107.6 566.8 108.1C597.6 109 628.4 109.1 659.1 111.9C671.1 112.9 684.1 113.5 695.8 116.6C704.8 119 713.2 123 722 126C712.2 129.2 702.9 133.9 692.7 135.5C682.8 137.2 665.3 137.5 655.9 138C625.9 139.6 595.7 139.6 565.6 139.2C553.7 139.1 541.8 138.7 529.9 138.9C516.1 139 502.3 139.9 488.5 140.2C454.9 141.1 421.4 141.1 387.9 141.8C375 142.1 362.2 143 349.3 143.1C334.6 143.2 319.9 142.5 305.1 142.3C285.4 142.1 265.7 141.9 245.9 142.3C231.5 142.6 217.1 143.6 202.7 144.2C188.3 144.7 173.9 144.9 159.5 145.8C142.8 146.8 126.4 148.1 109.7 147.6C104.1 147.4 98.4 147.5 92.8 146.6C87 145.8 74.8 142 70.9 137.9C68.3 135.2 66.7 131.6 64 129ZM386.1 125.7C392.9 125.9 399.7 126.1 406.5 126.3C407.8 165.6 409.2 204.9 410.8 244.2C412 274.2 413.4 304.2 414 334.2C414.2 345.3 414 356.5 414.3 367.6C414.9 395.3 416 422.9 416.4 450.6C416.6 465.3 415.6 479.9 415.8 494.6C416.3 534 417.4 573.5 418.7 613C419.1 623.9 420 634.9 420.1 645.9C420.2 658.7 419.5 671.5 419.2 684.4C404.9 684.1 390.6 683.9 376.3 683.7C376.5 680.6 376.7 677.5 376.9 674.4C358.7 674.4 340.6 674.4 322.4 674.4C322.4 670.4 322.4 666.4 322.4 662.4C325.9 661.5 329.7 662.1 333.3 661.4C350.8 657.9 366 645.8 373.3 629.4C377.3 620.3 377.8 611.7 377.9 601.8C378 595.2 378 588.5 377.6 581.9C376.9 568.3 376 554.9 375.9 541.3C375.8 529.7 375.6 517.9 376.3 506.2C377.1 492.6 378.7 478.5 378.4 464.7C378 434.4 374.6 404.1 375.1 373.7C375.4 354 375.6 334.3 375.7 314.5C375.8 297.7 377.4 280.9 377.7 264.1C378.1 250.2 378.5 236.4 378.4 222.5C378.3 211 377.9 199.5 378.6 188C379.8 167.1 383.9 146.5 386.1 125.7ZM720 650C672.5 664.6 625.8 682.2 577.3 693.4C547.8 700.1 517.5 702.8 487.3 704.4C441.6 706.7 396 706.1 350.4 701.9C292.2 696.5 233.3 686.4 201.2 631.7C169.8 578.3 190.7 519.4 220.3 470.7C239.2 439.6 261.5 411.3 285.7 384.3C308.8 358.5 332.3 332.7 357.9 309.4C377.4 291.7 398.2 275.3 418.8 258.9C439.1 242.9 459.7 227.5 481.5 213.7C516.1 191.8 553.2 173.5 591.1 158.1C610.2 150.4 629.7 143.1 649.7 138.2C672.9 132.5 696.6 130.3 720 126C708.9 131.6 697.6 136.7 686.5 142.6C671.8 150.4 657.3 158.6 642.1 165.5C606.3 181.8 570.4 197.7 536.5 217.8C513.1 231.6 490.8 246.9 469.7 264C446.6 282.7 425 303.3 403.3 323.6C374.7 350.3 347.6 378.3 321.9 407.8C296.4 437.2 272.1 467.5 252.1 501C231.1 536.2 200.1 596.2 235.2 632.5C242.9 640.5 252.8 646.4 263.2 650.2C292 660.7 323.2 662.9 353.5 665.1C404.4 668.9 455.1 672.6 506.2 671.1C531.5 670.4 556.9 668.8 582.1 665.9C610.2 662.7 638.1 658.2 666.2 655.1C684.1 653.1 702.1 652.1 720 650ZM424.3 156C448 156.1 473.4 147.1 495.3 156.1C497.6 157 494.4 158.8 493.9 159.1C481.1 166 468.1 172.4 455.1 178.8C448.1 182.2 441.5 186.9 434 188.7C428 190.2 426.6 183.8 425.4 179.4C424.8 177.2 424.7 174.8 424.4 172.5C423.8 165.4 419.5 159.2 424.3 156Z"/></svg>
    <div>
      <div class="slug">{#if app.sorting}Sorting · started {day(app.sort?.startedAt) || 'recently'}{:else}Inventory{lastChange ? ' · updated ' + day(lastChange) : ''}{/if}</div>
      <h1 class="title">Stowage</h1>
    </div>
  </header>

  <nav class="modes" aria-label="View">
    <button type="button" class="mode-btn" id="tabInv" aria-current={app.page === 'list' && !app.sorting ? 'page' : 'false'} onclick={() => app.setView('inventory')}>Inventory</button>
    {#if app.sort}
      <button type="button" class="mode-btn" id="tabSort" aria-current={app.sorting ? 'page' : 'false'} onclick={() => app.setView('sort')}>Sort: {app.sort.name}</button>
    {:else if app.loaded && !naming}
      <button type="button" class="ghost" id="startSortBtn" onclick={() => (naming = true)}>Start a sort</button>
    {/if}
    <button type="button" class="mode-btn quiet" id="tabHistory" aria-current={app.page === 'history' ? 'page' : 'false'} onclick={() => app.setView('history')}>History</button>
    <button type="button" class="mode-btn quiet" id="tabSetup" aria-current={app.page === 'setup' ? 'page' : 'false'} onclick={() => app.setView('setup')}>Setup</button>
  </nav>
  {#if naming && !app.sort}
    <form class="startsort" onsubmit={startSort} autocomplete="off">
      <!-- svelte-ignore a11y_autofocus -->
      <label class="f"><span>Name the sort</span><input type="text" id="sortName" bind:value={sortName} placeholder="e.g. spring clear-out" autofocus /></label>
      <button class="primary" type="submit">Start</button>
      <button class="secondary" type="button" onclick={() => (naming = false)}>Cancel</button>
    </form>
  {/if}

  {#if app.page !== 'list'}
    <!-- The history and setup pages explain themselves. -->
  {:else if app.sorting}
    <p class="intro body">Go one kind of thing at a time. Write each thing down and drop it in a pile; "Not sorted" is for the hard ones. Marking a thing sold, given or tossed takes effect that day.</p>
  {:else}
    <p class="intro body">Everything I own and where it is. Each thing sits in a place or a numbered box, so moving a box moves what is in it. Use Find to check what you have before you buy or build.</p>
  {/if}

  {#if app.store.kind === 'device'}
    <p class="device-note">This list is kept on this device, in this browser, and nowhere else. Clearing the browser's data clears the list, so save a copy now and then.
      {#if app.session.useSite}<button type="button" class="linkish" id="useSite" onclick={app.session.useSite}>Sign in to the shared list instead</button>{/if}</p>
  {:else if app.store.kind === 'site'}
    <p class="device-note">This list is kept on this site, behind its passphrase, and is the same on every device that signs in.
      {#if app.session.signOut}<button type="button" class="linkish" id="signOut" onclick={app.session.signOut}>Sign out</button>{/if}</p>
  {/if}

  {#if app.page === 'history'}
    <History {app} />
  {:else if app.page === 'setup'}
    <Setup {app} />
  {:else}
  <section class="top" aria-label="Summary and new item">
    <div>
      {#if app.sorting}
        <div class="tally" role="group" aria-label="Filter by pile">
          {#each totals as t (t.pile.id)}
            <button type="button" class="tile" aria-pressed={app.pile === t.pile.id} onclick={() => (app.pile = app.pile === t.pile.id ? '' : t.pile.id)}>
              <span class="slug">{t.pile.label}</span><span class="n">{t.count}</span>
              <span class="sub">
                {#if t.pile.id === 'sell'}<span class="money">{money(t.toSellUsd)}</span> still to sell<br />{money(t.receivedUsd)} received · {t.done} sold
                {:else if t.pile.destination}{weightText(t)}<br />{t.done} {t.pile.done?.toLowerCase()}
                {:else if t.pile.done}{t.done} {t.pile.done.toLowerCase()}
                {:else}{t.count ? 'still to decide' : 'nothing waiting'}{/if}
              </span>
            </button>
          {/each}
        </div>
        {#each totals.filter((t) => t.budgetLb != null) as t (t.pile.id)}
          <p class="payload">
            {t.pile.label} has about <b>{t.budgetLb?.toLocaleString('en-US')} lb</b> for what is on the list. Its pile lists <b>{lb(t.lb)}</b>{#if t.unknown}, with {t.unknown} not weighed{/if}.
            {#if t.overLb > 0}<span class="over">Over the limit by {lb(t.overLb)}.</span>{/if}
          </p>
        {/each}
        {#if !totals.some((t) => t.pile.destination)}
          <p class="payload">To add a pile for somewhere things are going, open a top-level place in the inventory and tick "Things are going here".</p>
        {/if}
      {:else}
      <div class="tally" role="group" aria-label="Filter by place">
        <button type="button" class="tile" aria-pressed={!app.where} onclick={() => (app.where = '')}>
          <span class="slug">Have</span><span class="n">{have.length}</span>
          <span class="sub">{#if worth}<span class="money">{money(worth)}</span> would sell for{:else}no worth listed{/if}</span>
        </button>
        {#each tops as c (c.id)}
          {@const s = weightOf(app.ix, c)}
          {@const b = budgetFor(c.id)}
          <button type="button" class="tile" aria-pressed={app.where === c.id} onclick={() => (app.where = app.where === c.id ? '' : c.id)}>
            <span class="slug">{cname(c)}</span><span class="n">{s.things}</span>
            <span class="sub">{#if b}{lb(s.lb)} of {b.budget.toLocaleString('en-US')}{#if s.unknown}<br />{s.unknown} unweighed{/if}{:else if s.things}{weightText(s)}{/if}</span>
          </button>
        {/each}
        {#if loose.length}
          <button type="button" class="tile" aria-pressed={app.where === NOWHERE} onclick={() => (app.where = app.where === NOWHERE ? '' : NOWHERE)}>
            <span class="slug">{NOT_PLACED}</span><span class="n">{loose.length}</span><span class="sub">no place given</span>
          </button>
        {/if}
      </div>
      {#each budgets as b (b.c.id)}
        <p class="payload">
          {cname(b.c)} has about <b>{b.budget.toLocaleString('en-US')} lb</b> for what is on the list{#if fin(b.d.fixedLb) && b.d.fixedLb > 0}: it can carry {b.d.limitLb?.toLocaleString('en-US')}, less {b.d.fixedLb.toLocaleString('en-US')} already taken{/if}.
          In it now: <b>{lb(b.w.lb)}</b>{#if b.w.unknown}, with {b.w.unknown} not weighed{/if}.
          {#if b.w.lb > b.budget}<span class="over">Over the limit by {lb(b.w.lb - b.budget)}.</span>{/if}
        </p>
      {/each}
      {#if goneCount}<p class="payload">{goneCount} {plural(goneCount, 'thing is', 'things are')} gone or lent.</p>{/if}
      {/if}
    </div>
    <div class="add-col"><ScanPanel {app} /><AddForm {app} /></div>
  </section>

  <section aria-label="The list">
    <div class="list-head">
      <h2 class="heading">{app.sorting ? 'Everything in this sort' : titles[app.show]}</h2>
      <div class="filters">
        <label class="f"><span>Find</span><input type="search" id="q" bind:value={app.q} placeholder="Do I have it? Name, note, box" /></label>
        <label class="f"><span>Where</span><WhereSelect {app} id="whereFilter" bind:value={app.where} none="Everywhere" withNowhere /></label>
        <label class="f"><span>Group by</span>
          <select id="groupBy" value={app.grouping} onchange={(e) => app.setGroupBy(e.currentTarget.value as GroupBy)}>
            <option value="where">Where it is</option><option value="kind">Kind of thing</option>{#if app.sorting}<option value="pile">Pile</option>{/if}
          </select>
        </label>
        {#if !app.sorting}
          <label class="f"><span>Show</span>
            <select id="show" bind:value={app.show}><option value="have">What I have</option><option value="gone">Gone and lent</option><option value="all">Both</option></select>
          </label>
        {/if}
      </div>
      <div class="list-tools">
        <button class="secondary" type="button" onclick={copyList} disabled={empty}>Copy list</button>
        <button class="secondary" type="button" onclick={saveCsv} disabled={empty}>Save a copy (CSV)</button>
      </div>
    </div>
    <p class="status" class:err={app.notice.err} role="status">{app.notice.text}</p>
    {#if copyText}
      <div><textarea class="copybox" readonly value={copyText} onfocus={(e) => e.currentTarget.select()}></textarea><p class="hint">Copying was refused here. Select the text and copy it by hand.</p></div>
    {/if}

    <div id="list">
      {#if app.failed}
        <div class="empty"><p>The saved list could not be opened. {app.failed}</p><p>Private windows and some locked-down browsers do not let a page keep data. Try an ordinary window.</p></div>
      {:else if !app.loaded}
        <div class="empty"><p>Loading the saved list.</p></div>
      {:else if empty}
        <div class="empty"><p>Nothing on the list yet.</p><p>Start with one drawer or one shelf. Add the place first, then each thing in it.</p></div>
      {:else if !app.groups.length}
        <div class="empty"><p>Nothing matches. Clear the search or pick another place, pile or status.</p></div>
      {:else}
        {#each app.groups as g (g.key)}
          {@const c = g.container}
          <div class="group">
            <h3 class="subheading">
              {#if c}
                <button type="button" class="where" aria-expanded={app.editId === c.id} onclick={() => toggleEdit(c.id)}>{g.title}</button>
                <span class="slug">{headBits(c)}</span>
              {:else}
                {g.title}<span class="slug">{g.rows.length} {plural(g.rows.length, 'thing', 'things')}</span>
              {/if}
            </h3>
            {#if c && app.editId === c.id}
              {#key c.id}<Editor {app} item={c} onclose={() => (app.editId = null)} />{/key}
            {/if}
            {#if g.rows.length}
              <ul class="items">
                {#each g.rows as it (it.id)}
                  {@const q = qtyOf(it)}
                  <li class="item" class:is-gone={!present(it)} class:is-done={app.sorting && isDone(app.ctx, it)}>
                    <Photo {app} id={it.photos?.[0]} />
                    <div class="main">
                      <button type="button" class="name" aria-expanded={app.editId === it.id} onclick={() => toggleEdit(it.id)}>{it.name || '(no name)'}</button>
                      <span class="meta">{#if it.low || (it.type === 'part' && q === 0)}<span class="flag">{q === 0 ? 'Out. ' : 'Running low. '}</span>{/if}{meta(it)}</span>
                    </div>
                    <div class="side">
                      {#if app.sorting}
                        {@const p = pileFor(it)}
                        <select aria-label={`Pile for ${it.name}`} value={p.id} onchange={(e) => app.setPile(it, e.currentTarget.value)}>
                          {#each app.ctx.piles as x (x.id)}<option value={x.id}>{x.label}</option>{/each}
                        </select>
                        {#if p.done}
                          <button type="button" class="done-btn" aria-pressed={isDone(app.ctx, it)} onclick={() => app.toggleDone(it)}>{isDone(app.ctx, it) ? p.done : p.done + '?'}</button>
                        {/if}
                      {:else if !present(it)}
                        <span class="gone-tag">{goneTag(it)}</span>
                      {:else if it.type === 'part'}
                        <span class="qty">
                          <button type="button" aria-label={`One fewer ${it.name}`} onclick={() => bump(it, -1)}>−</button>
                          <span>{q}</span>
                          <button type="button" aria-label={`One more ${it.name}`} onclick={() => bump(it, 1)}>+</button>
                        </span>
                      {/if}
                    </div>
                    {#if app.editId === it.id}
                      {#key it.id}<Editor {app} item={it} onclose={() => (app.editId = null)} />{/key}
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else if c}
              <p class="empty-note">{(app.ix.kids.get(c.id) ?? []).some(isBoxy) ? 'Nothing loose here; see the places inside it.' : 'Empty.'}</p>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
  </section>

  {/if}

  {#if app.sorting && app.sort}
    <section class="finish" aria-label="Finish the sort">
      <h2 class="subheading">Finish the sort</h2>
      <p class="hint">Everything you marked has already taken effect. Finishing only closes "{app.sort.name}". {openCount} {plural(openCount, 'thing is', 'things are')} not marked done; they stay in the inventory where they are.</p>
      <div class="actions">
        {#if confirmFinish}
          <span>Close this sort now?</span>
          <button type="button" class="primary" onclick={finishSort}>Yes, finish it</button>
          <button type="button" class="ghost" onclick={() => (confirmFinish = false)}>Not yet</button>
        {:else}
          <button type="button" class="secondary" onclick={() => (confirmFinish = true)}>Finish the sort</button>
        {/if}
      </div>
    </section>
  {/if}

  <footer>
    <svg class="stroke" xmlns="http://www.w3.org/2000/svg" viewBox="0.0 14.4 640.0 12.4" aria-hidden="true" fill="currentColor" preserveAspectRatio="none"><path d="M0 20C1.7 19.2 3.4 18.2 5.2 17.6C14.7 14.3 36.5 14.8 45 14.6C64.2 14.1 83.4 15 102.7 15.6C125.7 16.2 148.8 16.7 171.9 16.5C212.9 16.2 253.9 16.7 295 16.6C323.2 16.6 351.4 16.4 379.6 16.4C413.8 16.3 448 14.9 482.2 14.9C515.9 14.8 549.8 15 583.5 15.4C602.4 15.6 621.2 16.4 640 16.7C623.8 17.6 607.5 18.7 591.3 19.2C537.9 21 484.4 22.4 431 23.9C409.6 24.6 388.3 25.6 366.9 25.8C328.4 26.1 289.9 26.4 251.4 26.7C231.3 26.8 211.2 26.3 191.1 26.3C143.6 26.3 96.1 26.9 48.7 26.5C34.5 26.4 20.2 26.8 6.4 23.4C4 22.8 2.1 21.1 0 20Z"/></svg>
    <div class="foot">
      <span class="signoff">an Incidental Fox production</span>
      <p class="small">Stowage is open source. <a href="https://github.com/tucksravin/stowage">Read the code</a>.</p>
    </div>
  </footer>
</div>
