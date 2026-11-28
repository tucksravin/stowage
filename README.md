<img src="public/brand/logos/mark-auto.svg" alt="Incidental Fox" height="56">

# Stowage

An inventory of everything you own: where it is, what it weighs, and what to keep.

Stowage is for the moment you have to fit a household into something smaller: a van, a boat, a storage unit, a new flat. You write down what you have, put each thing in a place or a numbered box, and see what it all weighs against what you can carry.

It is early. I am building it through a move of my own, and this is the first working piece.

## What it does now

- **Things, parts, boxes and places are one kind of record**, each inside another. Where a thing is comes from following that chain, so moving a box moves what is in it.
- **Add by hand.** Where and kind stay set for the next one, and it tells you when a similar name is already listed.
- **Find, group and filter**: by name, note, kind or box; by where it is or by kind; things you have, or things gone and lent.
- **Weight as a budget.** A weight for one of each thing, marked weighed or a guess. A packed box can carry its own weighed total. Unweighed things are counted, never treated as zero. Give a place a limit and Stowage shows what is in it against that limit.
- **A sort**, for a move or a clear-out: name the places things are going, and each becomes a pile next to sell, give away, toss and not sorted. Marking a thing done takes effect at once: sold, given and tossed set its status and the day; loaded moves it. Each pile shows its count and weight against the place's limit.
- **Parts that run down**: counts with plus and minus, a unit, a running-low mark, and a split that moves part of a count elsewhere.
- **Photos**, up to five a thing, made smaller in the browser before they are kept.
- **A history** of moves, sales, count changes and decisions, and a copy of everything as CSV.
- **Your own kinds of thing**: rename, add and remove them.

- **One list on every device**, when you host it yourself with a passphrase: see `docs/site.md`.
- **Add from a photo**, on a hosted copy with your own Anthropic API key: up to four photos, Claude lists what it sees, and you check the rows before anything is saved. Weights and prices from a photo are saved as guesses.

## Try it

```sh
npm install
npm run dev
```

With no setup, the list is kept on your device, in the browser's own storage. Nothing is sent anywhere. Clearing the browser's data clears the list, so save a CSV copy now and then.

To share one list between a phone and a laptop, deploy it to Netlify and set a passphrase: `docs/site.md`.

## Work on it

```sh
npm test         # the unit tests
npm run check    # types
npm run build    # the site, into dist/
```

- `src/lib/model/` holds the data shape and every rule as pure functions, with tests beside them. Start here.
- `src/lib/store/` is the one interface the screens use for saved data, with an adapter that keeps it on the device and one that keeps it on the site.
- `src/lib/server/` and `netlify/functions/` are the site's side: the request handler, signing in, and Netlify Blobs.
- `src/lib/ui/` and `src/App.svelte` are the screens, in Svelte 5.
- `docs/data.md` describes the saved records.

## Name

Stowage is the word for how things are packed for a voyage. There are unrelated software projects with the same name, all of them object-storage tools; this is not one of them and is not published to npm.

## Licence

MIT; see `LICENSE`. The typefaces in `public/brand/fonts/` are under the SIL Open Font License; see `public/brand/licenses/`. The mark and the look are Incidental Fox Productions' own: if you run a copy for other people, give it your own.

<sub>an Incidental Fox production</sub>
