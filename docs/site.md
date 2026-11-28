# The shared list: Stowage on Netlify

With no setup Stowage keeps its list in the browser. Deployed to Netlify with a passphrase set, it keeps one list on the site, shared by every device that signs in.

## Set it up

1. Deploy the repo to Netlify. `netlify.toml` has the build settings; the functions are in `netlify/functions/`.
2. In the site's **Environment variables**, add:

   | Variable | What it is |
   |---|---|
   | `STOWAGE_PASSPHRASE` | What you type to sign in. Make it long: four or more random words. |
   | `STOWAGE_TOKEN` | Optional. A long random string that lets a script read and change the list. Leave it out and there is no such way in. |
   | `ANTHROPIC_API_KEY` | Optional. An Anthropic API key, for "Add from a photo". Each photo read is billed to this key. Leave it out and the button is not shown. |

   Give each a value for the **Production** context only, mark it as a secret, and scope it to Functions if your plan offers scopes. Variables are read when a deploy is made, so deploy again after changing one.
3. Open the site and sign in.

Until `STOWAGE_PASSPHRASE` is set, the site stores and serves nothing, and the app keeps its list on the device.

## How the app picks where the list lives

On opening, the page asks its own site `GET /api/session`.

- **No answer of that kind** (a plain static host, `npm run dev`), or **no passphrase set:** the list is kept on the device.
- **A passphrase is set and you are signed in:** the shared list.
- **A passphrase is set and you are not:** the sign-in screen. "Try it on this device instead" keeps a separate list in the browser; a line at the top of the page says which list you are looking at and offers the way back.
- **The site does not answer, in a browser that has used the shared list before:** the page says so and waits. It does not fall back to an empty list on the device.

The rule is `pickMode` in `src/lib/model/mode.ts`.

## How it is kept

- **Records** (items, sorts, settings) are one JSON document in a Netlify Blobs store. A change is read-apply-save: the function reads the document with strong consistency, applies the same rules the on-device store uses (`src/lib/model/writes.ts`), and saves with `onlyIfMatch` on the tag it read. If someone else saved in between, Netlify refuses the save and the function starts again from the newer document. So the version check (`rev`) happens where the data lives, and a batch of changes is all or nothing.
- **The log** is one document a month, appended the same way.
- **Photos** are one blob each. They pass through a function, which Netlify limits to 6 MB a request (about 4.5 MB of binary), so the site refuses a photo over 4 MB. The app shrinks photos to 1600 px before sending; they come to a few hundred KB.
- **Other devices** are heard by asking: every 20 seconds while the page is showing, and whenever it comes back into view, the page asks for the document with the tag it has. The site answers "not modified" with no body unless something changed. A device also catches up whenever it saves.
- **Only the published site uses the real store.** Netlify shares a named store between all of a site's deploys, so deploy previews and branch deploys use a second store, `stowage-test` (`storeNameFor` in `src/lib/server/netlify.ts`).

One document keeps reads to a single request and makes the check exact. It suits a household: thousands of items, not hundreds of thousands. A function's response is limited to 6 MB.

## Signing in

- `POST /api/session` with `{"passphrase": "..."}` sets a cookie that lasts 90 days: `HttpOnly`, `Secure`, `SameSite=Strict`. It is a signed expiry time; nothing is stored for it. Changing the passphrase ends every session.
- Netlify limits that address to 10 requests a minute from one IP address (`config.rateLimit` in `netlify/functions/session.mts`), then answers 429.
- A change sent with the cookie must also carry the header `x-stowage: 1`, which another site's page cannot add.

## Adding from a photo

- The page shrinks up to four photos and sends them to `POST /api/scan`. The function sends them to the Anthropic API with a fixed prompt (`scanPrompt` in `src/lib/model/scan.ts`) that lists your own kinds of thing, and asks for rows in a fixed shape.
- What comes back is cleaned (`cleanRow`) and shown in a review panel. **Nothing is saved until you tick rows and press Add.** A saved row is marked `fromPhoto`, and its weight is saved as a guess.
- The model is `claude-opus-5-5` at low effort (`src/lib/server/scan.ts`). The key stays on the site; the browser never sees it.
- Netlify limits that address to 12 requests a minute from one IP address. A function has 60 seconds in all, so the call gives up at 50.

## For scripts

Send `Authorization: Bearer <STOWAGE_TOKEN>`.

| Request | Does |
|---|---|
| `GET /api/data` | Everything: `{items, sorts, settings}`. The `ETag` can be sent back as `If-None-Match`. |
| `POST /api/data` | `{"ops": [...]}`, up to 2000 changes, all or nothing. Answers `{records, etag, was}`; 409 with the record as it is now when a pinned change is behind; 404 when the record is not there. |
| `GET /api/log?itemId=&limit=` | The log, newest first. |
| `POST /api/log` | Append a row: `{itemId, name, what, from?, to?, note?, sortId?, at?}`. |
| `POST /api/photos` | The picture as the body, with its `Content-Type`. Answers `{id}`. |
| `GET` / `DELETE /api/photos/<id>` | Read or delete one. |
| `POST /api/scan` | `{"images": [{"type": "image/jpeg", "data": "<base64>"}]}`, 1 to 4. Answers `{rows, model, usage}`. Saves nothing. |

A change is one of:

```json
{"op": "addItem", "id": "kettle1", "body": {"v": 2, "name": "Kettle", "type": "thing", "in": null, "status": "have"}}
{"op": "patchItem", "id": "kettle1", "patch": {"qty": 2}, "rev": 1}
{"op": "deleteItem", "id": "kettle1", "rev": 2}
{"op": "addSort", "sort": {"id": "s1", "name": "Spring clear-out", "startedAt": "2026-03-01T00:00:00Z"}}
{"op": "patchSort", "id": "s1", "patch": {"finishedAt": "2026-03-09T00:00:00Z"}, "rev": 1}
{"op": "patchSettings", "patch": {"activeSort": "s1"}, "rev": 0}
```

`rev` pins a change to the version you read. Send it. `docs/data.md` describes the fields.

## Testing

`npm test` runs every store adapter through the same tests. The site adapter runs against the real request handler in-process, once over a copy in memory and once over Netlify's own local Blobs server through Netlify's client. That local server checks and then writes in two steps, so the tests of two writes at the same moment run on the in-memory copy only; the real service was checked on a branch deploy by sending 20 writes pinned to one version at once: one was saved and 19 were refused.
