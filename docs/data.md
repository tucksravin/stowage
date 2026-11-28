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
| `photos` | array of photo ids | Up to 5. The first is the thumbnail |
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

`{id, itemId, name, at, what, from, to, note, sortId}`. Append only. `what`: `moved`, `gone`, `back`, `lent`, `qty`, `split`, `decided`, `done`, `undone`, `deleted`.

## Versions

Items, sorts and settings carry `rev`, which the store raises by one on every write. A write can name the `rev` it read; if the record has moved on, the write is refused with a conflict that carries the record as it is now. This is so a phone, a laptop and a script cannot silently overwrite each other.

The app pins every write. When one is refused, it sends the same change again only if nobody else changed the same fields; otherwise it tells the user and saves nothing.

## What the rules do on their own

- A box's weight is its `packedWeightLb` if set; otherwise its empty weight plus its contents. Things with no weight are counted and shown as unweighed, never as zero. Lent and gone things are not counted.
- Marking a thing done in a sort takes effect at once. Sold, given and tossed set `status` and `gone` with that day's date. In a `loaded` destination the thing is moved into the destination's place if it is not already under it. In a `packed` one only `doneAt` is set.
- Taking a done mark back restores a thing the sort marked gone. It does not move a loaded thing back.
- The editor writes only the fields that changed.
- A split makes a second record for the part that moved, without the photos, and lowers the count on the first.
