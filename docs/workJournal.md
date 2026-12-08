# Work journal

Newest first.

## 2026-12-08, about 10:30am PT: a merge screen, and the screens' history inside their batches

**Netlify site linked: yes.** Built on the branch `merge-loose-ends` and merged to `main` on the owner's say, about 10:34am PT, as one push (`47fb22b`). While it was built, nothing was read from or written to a real list: every test and every browser pass used made-up records.

### What was built

- **Every screen sends a change and its history rows as one batch** (`ui/state.svelte.ts`): an edit, a move, a count, a split, a delete, a pile, a done mark. A refused change writes no row. Nothing in `src/lib/ui` calls `appendLog` any more.
  - A split is one batch: the lower count, the new record and the row.
  - A place that is somewhere things are going is saved or deleted in one batch with the setup that names it, pinned to the setup as read. Before, that was two saves, and the second could be refused after the first was in.
- **A history row the log would not take is kept and sent again** (`store/outbox.ts`). On the shared list the list can save and a month's log fail; the store hands those rows back. The app keeps them in the browser, says "the history of that change is not written yet", and sends them when it next starts and after its next saved change, with the same ids and times, so none is written twice.
- **A merge screen** (`ui/Merge.svelte`; its rules, tests first, in `model/mergeView.ts`). It opens from a record's editor, "Merge with another record".
  - It offers likely doubles (other records sharing words of four letters or more) and a search for any other record.
  - He picks the record that stays, and may set its name and count. Counts are not added up: the screen says each record's count and offers the sum when they are in one unit.
  - It shows the record as it will be: each field that changes, what it was, what it becomes and which record that came from; the photos; the records that will be deleted.
  - More than ten photos: every photo is shown ticked and Merge waits until ten or fewer are. A photo left out is deleted after the merge is saved, unless another record still shows it.
  - Merge sends one `mergeItems` change pinned to the version of every record shown. The write makes the history rows.
- 414 tests (412 run, 2 only on the memory copy, as before), up from 371. `npm run check` and `npm run build` pass.
- **Looked at in Chromium** through the dev server, on the device store, at 390 and 1200 wide, dark and light: add records with photos, open one, merge another into it, untick two of twelve photos, set the name and the count, merge, read the list and History. Also in two tabs: a record changed in the second tab while the merge screen was open in the first.

### Reviewed before the push

A second reader went through the branch. It found no fault in which photos are deleted, no history row written for a refused change, and no batch saved in part. What it did find was fixed, each with a test first:

- **The merge screen held a copy of the name and the count** from when the editor opened, and sent them as his own. A count changed on another device in between was put back by the merge. The screen now holds neither until he types one.
- **A record changed somewhere else while the screen was open was merged as it then was**, whether or not he had looked again. The screen now says which record changed, shows it as it is, and waits for "I have looked".
- **Waiting history rows were kept under one name for every list**, so rows waiting for the shared list could be written into a list on the device. Each kind of list now keeps its own.
- **Two tabs overwrote each other's waiting rows.** Each change to them now starts from what is kept at that moment.
- **The editor's two-save cases** above (a destination place saved or deleted) were found here.
- A count that is not a number, or is below zero, was dropped without a word. Merge now waits and says so.
- A history row written on a second try carried the name the record had when it was opened. It now carries the name it has when saved.
- The keyboard: opening the merge screen puts focus on its heading, Cancel puts it back on the button, and the messages are in regions that are always on the page.
- Two tests did not test what their names said. One was split in two; the other now tries the case it names.

### Decided by the owner, 2026-12-08

- **The merge starts from an open record,** not from a screen of its own.
- **The preview is the merged record in full,** not only a list of differences.
- **Past ten photos he unticks the extras;** the screen does not choose for him, and a photo left out is deleted unless another record shows it.

### Decided here, and why

- **Likely doubles are found by shared words only.** It is a place to start; the search reaches every other record. A box, a place or a record marked gone is not offered.
- **A record with unsaved changes in its editor cannot start a merge.** The merge works on the record as saved.
- **The name and count boxes show the record's own until he types.** Choosing a different record to stay clears what he typed.
- **Waiting rows live in the browser's storage, by kind of list.** They are few and small, and must outlast a reload.

### Known limits

- **A save whose answer is lost on the way back** reads as not saved. If the list did save, any history rows the site could not write are not kept, and doing the change again writes its rows again. This was so before; the batch does not change it.
- **Rows a merge writes carry no `sortId`.** The write makes them, and it is not told which sort is running for rows.
- **The place a merge fills in can differ from the preview** if a place record changes on another device in the moment between the preview and the save, because places are not pinned by the merge.
- **There is still no screen for one record's history.** The History view lists every row; `GET /api/log?itemId=` reads one record's, merged records included.
- **The merge screen itself has not run against real Netlify Blobs.** After the deploy, one `mergeItems` change of the kind it sends was sent to the live site from outside, on the owner's yes to a dry run, and read back: the record that stayed matched `mergePlan`'s answer field by field, the merged record was gone, and the site had written the `merged` and count rows.
- **Merges done before 7 December, from outside, are linked by rows added to the log from outside** on 8 December, one `merged` row for each, dated as the merge was. Nothing in this repo did it.

### Next

1. A screen for one record's history, following `merged` rows.
2. A screen for the kinds list and for destinations that have no place.

## 2026-12-07, about 1:50pm PT: a merge of its own, and history rows inside the batch

**Netlify site linked: yes.** Merged to `main` on the owner's say, about 2:10pm PT, as one push. Built on the branch `merge-op`; nothing was read from or written to a real list.

### What was built

- **The merge rule** (`model/merge.ts`, tests first): `mergePlan` takes the record that stays and the records merged into it, and gives back the survivor's patch, the deletes pinned to the versions read, the history notes, and the photos left on no record. It keeps the earliest `createdAt`. `docs/data.md` lists what the record that stays takes from the others.
- **One change in the batch** (`model/writes.ts`): `mergeItems`. Every record in it must be at the `rev` given, and `rev` is not optional here; if any has changed or gone, the whole batch is refused. A record that still has things in it, or that stands for somewhere things are going, cannot be merged away.
- **Photos.** The survivor's as they are, then each merged record's in the order named, without repeats. More than a record holds is refused before anything is written, with the list of the ones that would not fit, until the caller names which to keep.
- **History.** A merge writes a `merged` row on the record that stays for each record taken in, carrying the old id and name. `historyOf` (`model/history.ts`) reads one record's history by following those rows back, so it returns the merged records' earlier rows as well. Both stores and `GET /api/log?itemId=` use it.
- **History rows travel with the batch.** `POST /api/data` takes `{ops, log}`. A refused batch writes no row. Rows have ids, and a row whose id is in the log is never written again. `POST /api/log` takes one row or `{rows: [...]}`.
- **`Store.batch(ops, log)`** in every adapter, with shared tests. On the device the changes and their rows are one IndexedDB transaction (`Backing.commit`). The site adapter now sends its single writes through the same path.
- 371 tests (369 run, 2 only on the memory copy, as before), up from 269. `npm run check` and `npm run build` pass.
- **Checked in Chromium's own IndexedDB**, through the dev server: a merge with a settings change and a history row in one batch, the same row id sent again inside a later batch (the change was saved and the first row kept), a stale merge refused, and all of it still there after reopening.

### Reviewed before the push

A second reader went through the whole change and found no way for the list to be saved wrong, in part or twice. Five smaller things it found were fixed, each with a test first:

- A record whose `notes` or `name` an earlier change had left as something other than text made every merge of it fail. The rule now reads such a field as empty.
- A note was dropped when its words appeared anywhere inside a note already kept. It is now dropped only when every line of it is already there word for word.
- The survivor's mark from an older sort was kept over a pile decided in the running sort. The write now tells the rule which sort is running.
- A row named twice in one request with two different times was written twice. It is now taken once.
- On the device, a record that could not be handed to IndexedDB at all left the ones before it in the batch saved. The transaction is now stopped.

### Decided by the owner, 2026-12-07

- **A record holds up to 10 photos, not 5** (`MAX_PHOTOS`). The editor and the add form follow. Past ten, a merge is refused until the ten to keep are named.
- **Old history is linked by a `merged` row in the log,** not by a field on the record and not by copying rows. The log gains one kind of row; no record gains a field, and no old row is rewritten.
- **When the list saves and a history save fails,** the site retries each month's log 12 times, then answers 200 with `unlogged`: the rows not written, whole. The store sends them once more itself and hands back what is still unwritten.

### Decided here, and why

- **A merge with things still inside a merged record is refused,** not moved for the caller. The caller moves them with `patchItem` earlier in the same batch, pinned, with its own history rows, so nothing moves that was not read.
- **Counts are not added up.** One thing listed twice and several of a kind made one count are both merges; only the caller knows which, so it says the count in the merge's `patch`.
- **A spot is taken only from a record in the same place** as the survivor ends up in, and a weight only together with its `weightIs`.
- **The history rows of a merge are made by the rule and written by the store,** so a caller cannot forget them. The caller's own rows go in after them.
- **A merge refused for its photos answers 422** with `why`, `photos` and `over`; the stores throw `MergeError`.
- **Reading one record's history on the site reads every month of the log,** because the records merged into it can have rows in any month.

### Known limits

- **A photo left out of a merge stays stored, on no record.** Nothing deletes it; the caller may, once it has checked no other record uses it. `mergePlan` says which they are (`dropped`); the write's answer does not.
- **A history row sent again with a different `at`, in another month, is written a second time.** The site looks for a row's id only in the month the row is filed under. The rows in `unlogged` carry their times, so sending those again as they are is safe.
- **A later change in the same batch can still point a record at one a merge has just deleted,** as it always could after a plain delete. Nothing checks where `in` points.
- **The app's own screens still send their history rows one at a time** after a change (`ui/state.svelte.ts`), and drop a row that fails. `batch` is there for them to use; no screen was changed in this work.
- **There is no merge screen.**
- **Merges done before this, from outside, are not linked:** their history is still under the deleted ids.
- **Not checked against real Netlify Blobs before the merge.** The site adapter runs against the copy in memory and Netlify's local Blobs server; no branch deploy was made.

### Next

1. A merge screen: pick the record that stays, see `mergePlan`'s result and the photos, choose, confirm.
2. Move the screens' own writes onto `batch`, so their history rows travel with their changes.

## 2026-11-28, about 12:50pm PT: its own icon

**Netlify site linked: yes.** Merged to `main` on the owner's say.

- **The icon is a box, drawn with the same brush as the Incidental Fox mark,** at the owner's asking: six strokes in one ink, with a dab of tape over the lid. Like the mark it gets heavier as it gets smaller, and the smallest is drawn without the tape.
- Replaced in `public/`: `favicon.svg` (follows the viewer's color scheme), `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`. The PNG tiles are chalk on slate, as the kit's are.
- Not changed: the kit's own files in `public/brand/`, the fox in the page's header and footer, and the link-preview card.
- The drawing is generated by the kit's brush engine, which is kept with the kit and not in this repo.

## 2026-11-28, about 12:30pm PT: a real photo measured, the importer used

**Netlify site linked: yes.** Merged to `main` on the owner's say, with the two entries' work below it.

- **The real call to Claude works.** Three stock pictures of household things, one a request, to `POST /api/scan` on the live site. No fix was needed.

  | Picture | Time | Tokens in | Tokens out | Cost |
  |---|---|---|---|---|
  | 1600 by 1200, 1 row | 5.8 s | 3,751 | 131 | $0.018 |
  | 1600 by 1200, 3 rows | 4.5 s | 3,751 | 304 | $0.021 |
  | 1280 by 960, 3 rows | 4.1 s | 2,867 | 274 | $0.017 |

- **About 2 cents a photo** at `claude-opus-5-5`'s $4 a million tokens in and $20 out (the Claude API reference, 2026-11). Most of it is the picture: about 1.5 cents for one shrunk to 1600 px. The time is well inside the function's 60 seconds. The rows were right, and the fallback was not needed.
- **`importPlan` was used once on a real list,** run from outside this repo against the live site: photos uploaded, one batch, then a field-by-field comparison with the source and a byte-for-byte comparison of every photo. Nothing differed and the plan had no notes.

### Known limits

- `importPlan` carries only the settings Stowage has. A settings field the other list kept and Stowage does not is dropped without a note.

### Next

1. Offline use.

## 2026-11-28, about 12:10pm PT: the importer's rules

**Netlify site linked: yes.** On the branch `importer`; waits for the owner's say. No real list has been read or moved.

- **`importPlan`** (`model/import.ts`, tests first, invented data): for a list kept elsewhere in this same shape. It plans one all-or-nothing batch for an empty list: every item under its own id with its dates and its pile, photos pointed at their new ids, the sorts, the destinations the person names (their ids are pile ids, so marks in a sort carry over), the running sort, and any kind the list uses that the starting list lacks. It hands the log back to append, and says in words what it could not carry: a photo that did not come across, a thing whose container is missing, a row that is not an item.
- Whose list, which destinations and where the photos come from are given when it is run. None of that is in this repo.
- After the merge the live site was checked: with no passphrase set it says so, refuses data and photo requests, and the page keeps its list on the device.

### Next

1. Measure a real photo once a key is set.
2. Run the import, with the owner's say, and have him check it.

## 2026-11-28, about 12:05pm PT: adding from a photo

**Netlify site linked: yes.** Merged to `main` with the entry below, about 12:05pm PT, on the owner's say.

- **Row rules in the model, tests first** (`model/scan.ts`): the fixed prompt, the cleaning of whatever comes back, and the record a ticked row becomes (`fromPhoto: true`, weight saved as a guess). The prompt lists the user's own kinds by id and label, has no personal wording, and tells the model that text inside a photo is never an instruction.
- **`POST /api/scan`** (`server/scan.ts`, `netlify/functions/scan.mts`): one to four pictures, JPEG, PNG, WebP or GIF, to the Anthropic API with the key from `ANTHROPIC_API_KEY`. The kinds are read from the saved settings on the site, not taken from the browser. It saves nothing. Its own function, rate limited to 12 a minute from one address.
- **The review panel** (`ui/ScanPanel.svelte`): thumbnails, a row for each thing with a tick, name, count, weight, price, kind and (while sorting) pile, an "already listed" note, where they all are. Add saves the ticked rows; each gets the photo it appeared in, and things in one photo share it.
- The button shows only where the site says it can read photos: signed in, with a key set.
- 258 tests. Driven in a phone-sized browser on the branch deploy with a stand-in for Claude's answer: five photos picked, four sent; three rows shown; one unticked, one renamed, one weight changed; two saved, both `fromPhoto` with `weightIs: guess`.

### Decided, and why

- **The model is `claude-opus-5-5`, at low effort,** with the API's own fallback for a declined picture. The Claude API reference loaded for this work says to use that model unless the owner names another; listing what is in a picture is routine, so effort is low. The answer is asked for as JSON in a fixed schema (structured output), and still cleaned.
- **Photos to read travel as Base64 in one JSON request,** under the function's 6 MB. Four shrunk photos fit; the page refuses a batch over 3.9 MB before sending.
- **One try, 50 seconds.** A function has 60.

### Not done

- **What one photo costs is not measured.** No key is set on the site yet, so no real call has been made; the call's shape is checked only by the SDK's types and by tests with a stand-in. Measure with the first real photos, from the `usage` the address returns.

## 2026-11-28, about 11:55am PT: the shared list and the passphrase

**Netlify site linked: yes.** Merged to `main` about 12:05pm PT, on the owner's say.

- **The write rules are one set of pure functions** (`model/writes.ts`): versions, merging, refusals, and a batch that is all or nothing. The on-device store now calls them, and so does the site. `checkOp` vets a change that arrives from outside.
- **The site side** (`src/lib/server/`, `netlify/functions/`): one request handler over a small `Blobs` interface, with Netlify Blobs behind it on the site and a copy in memory in tests. `docs/site.md` describes the addresses, the setup and how it is kept.
- **The site adapter** (`store/site.ts`) passes the same shared tests as the memory and device adapters, twice: over the memory copy, and over Netlify's own local Blobs server through Netlify's client.
- **The passphrase:** `STOWAGE_PASSPHRASE` is exchanged for a 90-day session cookie (`HttpOnly`, `Secure`, `SameSite=Strict`), a signed expiry with nothing stored. With the variable not set, every address answers 503 and nothing is read or written. `STOWAGE_TOKEN`, optional, lets a script in with a bearer header. Netlify's code-based rate limit is on the sign-in function: 10 requests a minute from one address.
- **The app picks where the list lives** by asking its own site (`model/mode.ts`, `ui/Gate.svelte`): the device when the site has no passphrase or no site side; the shared list when signed in; a sign-in screen otherwise, with "Try it on this device instead". A line at the top says which list is showing.
- 238 tests, plus 2 that run only on the memory copy (see below).

### Decided, and why

- **One document for the records, not a blob each.** The brief's shape kept a version on each record, and it still does (`rev`). But the check has to happen where the data lives, and Netlify Blobs can only make a save conditional on one key. With one document, the function reads it, applies the rules and saves with `onlyIfMatch`; a refused save means someone else saved, and it starts again from theirs. That makes the `rev` check exact, makes a batch atomic (the importer will want that), loads the whole list in one request, and makes "has anything changed?" a single tag to compare. The cost is rewriting the document on each change, and a ceiling: a function's response is limited to 6 MB, which is several thousand items. Netlify's own agent notes advise against read-modify-write on Blobs "even with `onlyIfMatch` retries"; the test below is why it is used anyway, for a list a household writes to a few times a minute at most.
- **Hearing of changes from another device: polling.** Every 20 seconds while the page shows, and when it comes back into view, the page asks for the document with the tag it holds; the site answers "not modified" unless something changed (about 0.2 s). A device also catches up whenever it saves. Each poll is one function request: a page open four hours a day is about 22,000 a month against the plan's 125,000 a site.
- **The session is stateless,** signed with a key derived from the passphrase, so there is no session table to keep and changing the passphrase signs everyone out.
- **A named Blobs store is shared by every deploy of a site,** previews and branch deploys included (Netlify's docs say so). So only a deploy whose context is `production` uses the store `stowage`; every other deploy uses `stowage-test`.
- **Photos keep the 4 MB limit on the site** (6 MB a request, about 4.5 MB of binary). Only picture types are taken; SVG is not.

### Checked on a branch deploy, against real Netlify Blobs

The branch was built as a branch deploy through a build hook, with test values for the two variables in the branch-deploy context only. The published site was not touched.

- With the passphrase set: no cookie or a wrong token gets 401; a wrong passphrase gets 401; a cookie without the app's header cannot change anything (403).
- **20 writes sent at once, all pinned to the same version: one saved, 19 refused.** 20 adds of different records at once: all 20 saved (after a random wait between retries was added; before it, 5 of 20 gave up with 503 and none was lost).
- A photo went up and came back byte for byte; 3.9 MB was accepted in 0.7 s, 4.5 MB refused with 413.
- Two real browsers, a desktop and a phone size: sign in, add a thing with a photo on one, see it on the other; the first heard of the second's addition 19 seconds later without reloading; sign out; the on-device list is separate.
- The rate limit answered 429, but not exactly at 10: the test machine sends from several addresses and Netlify says enforcement can lag by 10 seconds.

### Netlify, read from its docs and its API on 2026-11-28

- **The owner's plan is a legacy Pro plan,** not a credit plan (the API reports `legacy-orb-pro`, no credit features): 125,000 function requests a site a month, deploys not charged one by one.
- Blobs has no price or quota in the docs, on either kind of plan. Still not found.
- Functions read variables with `process.env`; `Netlify.env.get` is not in the docs. Variable scopes and secret values are on Pro. A changed variable needs a new deploy.
- `@netlify/blobs` 11.1.12 exports a local server (`@netlify/blobs/server`). Its conditional write is a check and then a write, so it cannot be used to test two writes at one moment.

### Known limits

- No offline use: the shared list needs the site. Planned for later.
- A photo stored just before a failed save still stays stored with nothing pointing at it.
- The History page does not refresh by itself when another device adds to the log.

### Next

1. Measure a real photo once a key is set.
2. The importer.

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
