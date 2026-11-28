# Work journal

Newest first.

## 2026-11-28, about 11:40am PT: photos, history, setup

**Netlify site linked: yes.** This work is on the branch `photos-history-kinds` and waits for the owner's say.

- **Photos:** up to five on a thing, box or place, from the add form and the editor. Each is shrunk in the browser to 1600 px on the long side as JPEG before it is kept (a 3000 by 2000 test picture was stored at 1600 by 1067). The first is the row's thumbnail. A photo is deleted only when no record still points at it.
- **History page:** the log, newest first, by day, in plain words (`logLine` in `history.ts`), with a find box. A row's name opens the thing if it still exists.
- **Setup page:** the kinds list can be renamed, added to, cut, and put back to the starting list. A rename keeps the id, so things follow. The page also lists the places things are going; they are still made in a top-level place's editor.
- 146 tests. Driven in a headless browser at desktop and phone widths, no console errors.
- **Corrects the entry below:** a push to `main` was seen to build and publish by itself, within about ten seconds.

### Known limits

- If saving a record fails after its new photos were stored, those photos stay stored with nothing pointing at them. Nothing sweeps them yet.
- A destination can only be made from a place. One with no place cannot be made from the screens.

### Next

1. The Netlify side: functions over Netlify Blobs behind the `Store` interface, the passphrase, then reading photos with the Anthropic API. Needs the owner's passphrase and API key set on the site.
2. The importer.

## 2026-11-28, about 11:30am PT: the site is linked and has its address

**Netlify site linked: yes.** A push to `main` now deploys. From here on, work goes on a branch and waits for the owner's say before it is merged. Batch merges: each production deploy may be charged.

- **Address:** https://stowage.tuckerlemos.com (also https://stowage-8uwj.netlify.app). HTTPS works; plain HTTP redirects to it.
- **Linked through Netlify's API,** with the Netlify GitHub App already installed on the owner's account, branch `main`, no deploy key. The build command and folder come from `netlify.toml`.
- **The first production deploy** built commit `efa8d9e` as soon as the repo was linked, and the page served is the app (title "Stowage").
- **The domain's DNS is a Netlify zone,** so Netlify added the record for the address itself, and the domain's existing wildcard certificate covers it.
- **Not yet seen:** a push to `main` starting a build by itself. The first build was started by the linking. Merging this entry is the first such push; check that a deploy follows.
- No change to the app. The passphrase, the API key, functions and storage are still to do.

## 2026-11-28, about 11:25am PT: a Netlify site exists, not linked (superseded by the entry above)

**Netlify site linked: no.** A site named `stowage-8uwj` was created (the name `stowage` was taken on netlify.app), but it is not connected to this repo, so a push to `main` still deploys nothing. Connecting the repo is done in Netlify's own settings. Once it is, change this line and work on a branch.

## 2026-11-28, about 11:15am PT: the sort view

**Netlify site linked: no** (checked before the push).

- **Built:** start a named sort, a tile for each pile with its count, weight and done count, the sell pile's still-to-sell and received, a budget line for a destination with a limit, a pile picker and done button on each row, group by pile, the pile choice on the add form, the price asked when a thing is marked sold, and finish. Finishing changes no item.
- The rules were already in `piles.ts`; the screen only calls them. One rule changed: rows are ordered not-done first only in the sort view, not in the inventory while a sort happens to be running. 138 tests.
- Driven in a headless browser: two destinations (one loaded, one packed), six things through every pile, done and undone, the inventory checked mid-sort, finish, then a second sort at phone width. No console errors.
- **The name stays Stowage** (the owner, 2026-11-28), with the other projects of that name known.
- **Not carried over from the page:** its summary of how a pile travels. See the entry below.

### Next

1. A screen for the kinds list, and for a destination that has no place.
2. Photos on things; then the site adapter, the passphrase and photo reading, once a site is linked.
3. History screen; then the importer.

## 2026-11-28, about 10:55am PT: foundations, model, store, first screens

**Netlify site linked: no.** Until one is, a push to `main` deploys nothing.

### What was built

- **The project:** Svelte 5, TypeScript 6, Vite 8, Vitest 5. MIT. The Incidental Fox kit copied unchanged into `public/brand/`, icons into `public/`.
- **`src/lib/model/`:** the shape-2 types and the rules as pure functions: the chain and path, the weight tally, piles and done rules, box label suggestion, the editor's changed-fields diff, count changes and splits, the add form's record, the list's filter and grouping, the CSV. 101 tests.
- **`src/lib/store/`:** the `Store` interface (items, sorts, settings, log, photos; read, patch, subscribe). `LocalStore` holds the rules for versions and merging over a small `Backing`; there are two backings, memory and the browser's IndexedDB. Both run the same shared tests, the second through `fake-indexeddb`. 36 tests.
- **Screens:** the summary tiles with a weight budget for any place that has a limit, the add form (things, parts, boxes, places, a new place inline, similar-name note), the list (find, where, group by where or kind, have or gone), the editor (changed fields only, status with price and to whom, delete with a guard on full boxes, split), plus and minus on parts, copy list, save as CSV.
- Driven end to end in a headless browser at desktop and phone widths, dark and light: add, edit, move, split, sell, delete, reload, CSV. No console errors.

### What changed from the page this grew out of

- **Destinations are data.** The page had two fixed places and a pile for each. Here `settings.destinations` lists them, each with an optional weight limit, fixed load, box-label prefix and a done rule (`loaded` or `packed`, the two behaviours the page had). A top-level place is made a destination in its own editor. Sell, give away, toss and not sorted stay built in.
- **Kinds are data:** `settings.kinds`, with a default list. There is no screen to edit it yet.
- **Records carry `rev`** and writes are pinned to it. See `docs/data.md`.

### Faults in the page's logic that the tests now pin down

- Taking back a done mark wrote `sort: {doneAt: null}` and relied on the database merging it into the old value. Rules now always write the whole `sort`.
- A split copied `stockPhotos` (and everything else) while dropping `photos`, leaving pointers to photos the copy did not have. The copy now drops both, and the id, version and dates.
- A split added the new record first; a failure on the second write left the count doubled. The count is now lowered first, pinned to its version, so a refused write leaves nothing behind.
- Saving an untouched record could write `qty: 1` or `weightIs: "guess"` onto a record that had neither. An untouched form now gives an empty patch, tested against every fixture record.
- Label suggestion read any label starting with the prefix, so `B-spare` or a prefix that is the start of another could throw it. It now needs a number straight after the prefix.
- A top-level box showed the sum of its contents on its tile while its heading showed its packed weight. `weightOf` gives one figure for both.
- A place could be moved inside something it holds from a stale form. The diff leaves such a move out.

### Decided, and why

- **TypeScript 6, not 7.** `svelte-check` 4.7 needs 6 present to run.
- **`package.json` is `"private": true` and named `stowage-app`.** The npm name `stowage` belongs to an unrelated object-storage library, and this is an app, not a package.
- **`goesBy` keeps the value `truck`.** It is part of the shape. The screen calls it "In the vehicle".
- **The page's travel summary** (bags at 50 lb, a trailer's hitch load) is not carried over. Its numbers were one person's. It needs designing as settings when the sort view is built.
- **Photos are in the store and not on a screen yet.**

### Known limits

- **Two tabs on one device:** each tab checks versions against what it has in memory and reloads when the other announces a change. Two writes to one record in the same few milliseconds from two tabs could both pass. The site adapter must do the check where the data lives (Netlify Blobs has `onlyIfMatch`).
- **No history screen.** Log rows are written; nothing shows them.

### Netlify, read from its docs on 2026-11-28

- Blobs: objects to 5 GB, keys to 600 bytes, metadata 2 KB, list pages of 1,000. Eventual consistency by default (updates and deletes can take up to 60 seconds to be seen everywhere); `consistency: "strong"` per store or per read. `set` and `setJSON` take `onlyIfNew` and `onlyIfMatch: <etag>` and return `{modified, etag}`. `@netlify/blobs` is at 11.x.
- Functions: `export default async (req, context) => Response` with `export const config = { path }`. 60 seconds, 6 MB buffered body (about 4.5 MB of binary as Base64). Code-based rate limiting in a function's `config.rateLimit` is on every plan; two rules a project on Free.
- Pricing on credit plans: Free has 300 credits a month and a hard stop that pauses every project on the account. A production deploy is 15 credits, bandwidth 20 a GB, web requests 2 per 10,000, function compute 10 a GB-hour. Accounts made before 2025-09-04 are on legacy plans unless switched.
- **Not found in the docs:** what Blobs storage and reads cost in credits; whether a Free-plan variable can be kept from the build; `Netlify.env.get` (the docs' examples use `process.env`).

### Next

1. The sort view: piles, done marks, totals, start and finish. The rules exist.
2. A screen for the kinds list and for destinations that have no place.
3. Photos on things; then the site adapter, the passphrase and photo reading, once a site is linked.
4. History screen; then the importer.
