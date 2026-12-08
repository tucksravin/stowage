# The saved records

Four kinds of record, plus photos. The types are in `src/lib/model/types.ts`.

## Items: shape 2

Everything is an item: a thing, a stock of parts, a box, or a place.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | |
| `rev` | number | Set by the store on every write. See "Versions" below |
| `v` | number | Shape version, `2` |
| `name` | string | What it is. For a box: what is in it |
| `type` | `thing`, `part`, `box`, `place` | `part` is counted stock that gets used up. `box` holds things and has a label. `place` is a room, an area or a top-level place |
| `in` | item id or null | What it sits inside. Where a thing is comes from following `in` upward. Null means a top-level place, or not placed yet |
| `spot` | string | Whereabouts inside that, in words |
| `label` | string | Boxes only. The code written on the box, such as `B-07` |
| `goesBy` | `bag`, `post`, `trailer`, `truck` | Boxes only. How it travels |
| `category` | kind id | An id from the kinds list |
| `qty` | number, 0 or more | Decimals allowed. Absent means 1. 0 on a part means out, not gone |
| `unit` | string | Absent means each. Otherwise `m`, `ft`, `g`, `sheets` |
| `low` | boolean | Running low |
| `unitWeightLb` | number | Weight of one. For a box: the empty box |
| `weightIs` | `weighed`, `guess` | How far to trust it |
| `packedWeightLb` | number | Boxes only. The packed box on a scale. Used in place of adding up the contents |
| `resaleUsd` | number | What one would sell for, used |
| `replaceUsd` | number | What one costs to buy again |
| `lastUsed` | `"2026"`, `"<2024"`, `"never"` | Rough is fine |
| `rebuy` | boolean | Would the owner buy it again |
| `untilMove` | boolean | Needed until the move |
| `notes` | string | Model, serial, condition. For a bin of small parts: its contents |
| `photos` | array of photo ids | Up to 10. The first is the thumbnail |
| `stockPhotos` | array of photo ids | Which of `photos` are product pictures, not photos of the owner's own thing |
| `status` | `have`, `lent`, `gone` | |
| `gone` | `{how, on, priceUsd, to}` | Present when lent or gone. `how`: `sold`, `given`, `tossed`, `lost`, `broke`, `stolen`, `lent`. `on`: the day, `YYYY-MM-DD`. `priceUsd`: total received |
| `sort` | `{id, pile, doneAt}` | The decision in a sort. `pile` is a destination's id, or `sell`, `give`, `toss`, `undecided`. It counts only while `id` is the active sort |
| `fromPhoto` | boolean | Added from a photo: its weight and resale figures are guesses until corrected |
| `createdAt`, `updatedAt` | ISO string | |

## Sorts

`{id, rev, name, startedAt, finishedAt}`. Finishing a sort changes no item.

## Settings

One record.

- `activeSort`: the id of the sort that is running, or null.
- `destinations`: the places things are going, which become piles in a sort. Each is `{id, name, placeId, limitLb, fixedLb, labelPrefix, done}`.
  - `placeId` is the top-level place that stands for it.
  - `limitLb` less `fixedLb` is what it has for things on the list. `fixedLb` is weight not on the list: people, fittings, fuel.
  - `labelPrefix` starts the label of a box kept there. Without one, labels start `B-`.
  - `done` is `loaded` (marking a thing done moves it into the place at once) or `packed` (it is only marked; it gets there when its box moves).
- `kinds`: the kinds list, `{id, label}` each. Absent means the default list in `src/lib/model/kinds.ts`.

## Log

`{id, itemId, name, at, what, from, to, note, sortId}`. Append only. `what`: `moved`, `gone`, `back`, `lent`, `qty`, `split`, `decided`, `done`, `undone`, `deleted`, `merged`.

- **A row's `id` is what keeps it from being written twice.** Whoever sends a row may give it one; otherwise the store does. A row whose id is already in the log is left as it is, so the same row can be sent again safely. On the site a row is filed by the month of its `at` and only that month is looked in, so a row sent again must carry the same `at`.
- **A `merged` row links two histories.** A merge writes one on the record that stays for each record merged into it: `from` is the merged record's id and `note` its name. No old row is moved or rewritten. Reading one record's history follows these rows back (`historyOf` in `src/lib/model/history.ts`), through earlier merges too, so it returns the merged records' rows as well.

## Versions

Items, sorts and settings carry `rev`, which the store raises by one on every write. A write can name the `rev` it read; if the record has moved on, the write is refused with a conflict that carries the record as it is now. This is so a phone, a laptop and a script cannot silently overwrite each other.

The app pins every write. When one is refused, it sends the same change again only if nobody else changed the same fields; otherwise it tells the user and saves nothing.

## What the rules do on their own

- A box's weight is its `packedWeightLb` if set; otherwise its empty weight plus its contents. Things with no weight are counted and shown as unweighed, never as zero. Lent and gone things are not counted.
- Marking a thing done in a sort takes effect at once. Sold, given and tossed set `status` and `gone` with that day's date. In a `loaded` destination the thing is moved into the destination's place if it is not already under it. In a `packed` one only `doneAt` is set.
- Taking a done mark back restores a thing the sort marked gone. It does not move a loaded thing back.
- The editor writes only the fields that changed.
- A split makes a second record for the part that moved, without the photos, and lowers the count on the first.
- A merge makes two or more records of one thing into one (`mergePlan` in `src/lib/model/merge.ts`). One record stays and the others are deleted, in a single change.
  - Every record in it is pinned to the `rev` that was read. If any of them has changed, nothing is saved.
  - The record that stays keeps its own fields. `category`, `resaleUsd`, `replaceUsd`, `lastUsed`, `rebuy` and `untilMove` are filled from the others, in the order they are named, where it has none. A weight comes with its `weightIs`. With no place of its own it takes the first place the others have, and a `spot` only from a record in the same place. A pile decided in the running sort carries over when it has none decided in that sort.
  - Notes are joined, each under the name of the record it came from. A note that is already there word for word is not repeated.
  - The earliest `createdAt` is kept.
  - Counts are not added up. Whoever asks for the merge says the count, the name and the place.
  - Photos: the survivor's as they are, then each merged record's in the order named, without repeats. More than 10 is refused, with the list of the ones that would not fit, until the 10 to keep are named. A photo left out stays stored and is on no record; the write does not delete it. The app's merge screen deletes each one after the merge is saved, unless another record still shows it.
  - A record that still has things in it, or that stands for somewhere things are going, cannot be merged away. Move its contents in the same batch first.
