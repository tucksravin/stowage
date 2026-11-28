# CLAUDE.md

Stowage: an open-source inventory app. Svelte 5, TypeScript and Vite. The repo is public.

## Rules

- **Nothing personal in this repo.** No names, addresses, places or details of anyone's real things in code, tests, fixtures, docs, commit messages or the journal. Example data is invented (`src/lib/model/fixtures.ts`). The owner's own setup is data in his own list, never code.
- **Never commit a secret.** A passphrase or an API key is an environment variable on the hosting site.
- **Once a Netlify site is linked, a push to `main` deploys.** From then on, work on a branch and ask before merging. `docs/workJournal.md` says whether a site is linked yet. Batch merges: on Netlify's credit plans each production deploy is charged.
- **Rules go in `src/lib/model/` as pure functions, with a test first.** A screen calls them; it does not work things out itself.
- **Screens reach saved data only through `Store`** (`src/lib/store/types.ts`). Every adapter must pass the shared tests in `store.test.ts`.
- **Do not change the data shape** (`docs/data.md`) without a reason the owner has given. It came out of a review.
- **Pin every write to the version that was read** (`rev`). A refused write is retried only when nobody else touched the same fields (`clashes`).
- **Before using a Netlify feature, read its current documentation.** Before writing a call to the Anthropic API, read its current documentation and do not pick a model id from memory.
- **The look is the Incidental Fox kit** in `public/brand/`, copied in unchanged. Do not edit those files; style from `tokens.css`.

## Check before a commit

```sh
npm test && npm run check && npm run build
```

## Journal

Add an entry to `docs/workJournal.md` for each piece of work: what changed, what was decided and why, what is next.
