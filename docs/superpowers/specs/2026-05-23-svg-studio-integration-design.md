# SVG Studio Integration with Web Search — Design

**Date:** 2026-05-23
**Status:** Approved

## Goal

Bring the `lupitavsqf/Datadog` SVG-Studio frontend into this project, port its backend (OpenAI + SQLite) into our existing Express server, and add a new **Web Search** header button that opens a modal of 5 SVGs sourced from our `/search` endpoint. Clicking a tile loads its SVG into the editor.

## Architecture

Single Express app on port 3000. The existing `/search` endpoint stays exactly as-is. SVG-Studio routes are ported from their `server2.js` into a new `src/routes/studio.js`. SQLite database file at `./database.sqlite`. Static HTML lives at `public/index.html` and is served at `/`.

```
hackathon26/
├── .env                          # adds OPENAI_API_KEY
├── database.sqlite               # created at startup (gitignored)
├── public/
│   └── index.html                # ported HTML + new Web Search modal
├── src/
│   ├── server.js                 # MODIFIED — mount studio routes, serve public/
│   ├── config.js                 # MODIFIED — exposes openaiApiKey
│   ├── db.js                     # NEW — opens sqlite, runs DDL, exports getDb() + getTime()
│   ├── openaiClient.js           # NEW — lazy OpenAI client + system prompts
│   ├── studio/
│   │   ├── svgHelpers.js         # NEW — cleanSVGResponse, extractSVG, buildFinalSVG
│   │   ├── moduleParsers.js      # NEW — parseModules, debugParseModules
│   │   └── context.js            # NEW — generateFullContext(db)
│   └── routes/
│       ├── search.js             # unchanged
│       └── studio.js             # NEW — all studio endpoints listed below
└── docs/...                      # unchanged
```

## Ported endpoints

Only the endpoints the HTML actually invokes are ported. The rest of `server2.js` (token logs, `/run-code`, `/generate-code-ai`, list/latest endpoints, `/debug/allTables`) is **not** ported — YAGNI.

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/sessions` | Insert into `Sessions` |
| POST | `/debugSessions` | Insert into `debugSessions` |
| POST | `/mainPrompt` | Call OpenAI `gpt-4.1-mini`, parse modules, insert into `containers` + `debugContainers` |
| POST | `/debugPrompt` | Call OpenAI `gpt-4o-mini` with full context, parse modules, insert into `debugContainers` |
| POST | `/containers/updateOrInsertByFrontendID` | Used by the Accept flow |
| GET | `/generateFullCode` | Build a single SVG from latest containers in the latest session |
| GET | `/generateDebugFullCode` | Same, from `debugContainers` |

### SQLite schema (ported verbatim)
Only the tables the listed endpoints write to are created:

- `Sessions(session_id, user, mainPrompt, timestamp)`
- `debugSessions(debug_session_id, user, debugPrompt, timestamp)`
- `mainPrompts(prompt_id, mainPrompt, api_response, time, user_name, session_id)`
- `debugPrompts(prompt_id, debugPrompt, api_response, time, user_name, debug_session_id, debug_context)`
- `containers(id, frontend_id, name, requirements, code, time, last_updated, user_name, session_id)`
- `debugContainers(id, frontend_id, name, requirements, code, time, last_updated, user_name, debug_session_id)`

Token-log tables and `errors` are omitted — no endpoints depend on them.

### OpenAI system prompts
Ported verbatim from `server2.js` to preserve the studio's existing UX. Two models in play:
- `gpt-4.1-mini` for `/mainPrompt`
- `gpt-4o-mini` for `/debugPrompt`

## Web Search button (new)

A single new button in the HTML header, plus a modal. No changes to existing studio buttons.

**Header insertion** (in `.header-actions`, just before `Copy SVG`):
```html
<button class="btn" id="btn-web-search" title="Find an SVG icon from the web">🔎 Web Search</button>
```

**Modal markup** (added near the existing `nameModal`):
```html
<div class="modal-overlay hidden" id="webSearchModal">
  <div class="modal-box" style="width: 680px">
    <div class="modal-logo"><div class="modal-logo-dot"></div>Web Search · SVG</div>
    <div class="modal-label">Query</div>
    <div style="display:flex;gap:8px">
      <input class="modal-input" id="webSearchInput" placeholder="e.g. datadog, github, react" autocomplete="off" />
      <button class="modal-submit" id="webSearchBtn" style="width:auto;padding:10px 20px">Search</button>
    </div>
    <div id="webSearchStatus" style="font-size:11px;color:var(--muted);min-height:14px"></div>
    <div id="webSearchGrid" style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;min-height:120px"></div>
    <button class="snippet-btn" id="webSearchClose" style="align-self:flex-end">Close</button>
  </div>
</div>
```

**Behavior**
1. Header button click → unhide `webSearchModal`, focus `webSearchInput`.
2. Submit (Enter or click `Search`):
   - Disable button, set status to `Searching…`
   - `fetch('/search', { method:'POST', body: JSON.stringify({ query }) })`
   - On 200: render up to 5 tiles in the grid. Status: `Found N result(s)`.
   - On 404: status: `No icon found`.
   - On any 4xx/5xx: status: `Error: <error>`.
3. Each tile:
   - 90×90 box, border 1px solid `var(--border)`, white background
   - Inner div with `innerHTML = result.svg` scaled to fit (`svg { width:100%; height:100%; }`)
   - Caption below: `<small>${source}${iconify_name ? ' · ' + iconify_name : ''}</small>`
   - Click → set `editor.value = result.svg`, call `updateLineNumbers()` and `compileAndRender()`, close the modal, show toast `✓ Loaded "<query>" SVG`.
4. Escape key or backdrop click → close (re-add `.hidden`).
5. **No name-modal coupling.** Web Search works whether or not the user has typed a name — it doesn't write to `/sessions`.

The `<svg>` markup returned by our `/search` uses single-quoted attribute values, so we don't need to unescape anything.

## Config + dependencies

**.env (updated, gitignored):**
```
NIMBLEWAY_API_KEY=...
OPENAI_API_KEY=...
PORT=3000
```

**.env.example (committed):**
```
NIMBLEWAY_API_KEY=your-key-here
OPENAI_API_KEY=your-openai-key-here
PORT=3000
```

**`config.js`** now exports `openaiApiKey` as well. **`OPENAI_API_KEY` is optional** — if missing, the server logs a warning at startup and OpenAI-backed routes return 503 with a clear message; `/search` is unaffected.

**New npm deps:**
- `openai`
- `sqlite3`
- `sqlite`
- `uuidv7`

**Not added:**
- `cors` — same-origin, not needed
- `body-parser` — `express.json()` is already wired

**`.gitignore` additions:**
```
database.sqlite
database.sqlite-journal
database.sqlite-wal
database.sqlite-shm
```

## Module responsibilities

- **`src/db.js`** — Opens SQLite (single instance via top-level await or lazy-init promise), runs CREATE TABLE IF NOT EXISTS for the six listed tables, exports `getDb()` and `getTime()`. All callers `await getDb()`.
- **`src/openaiClient.js`** — Lazily constructs `new OpenAI({ apiKey: config.openaiApiKey })`. Throws a typed `OpenAiUnavailableError` if `openaiApiKey` is missing; route handlers translate that to HTTP 503.
- **`src/studio/svgHelpers.js`** — Pure functions, ported verbatim.
- **`src/studio/moduleParsers.js`** — Pure regex parsers, ported verbatim.
- **`src/studio/context.js`** — `generateFullContext(db)` ported verbatim.
- **`src/routes/studio.js`** — Express router mounting the 7 ported endpoints. Each handler is a near-verbatim copy of the corresponding `server2.js` handler, with imports swapped to the new module structure.
- **`src/server.js`** — Wires `express.json()`, mounts the search router, mounts the studio router, serves `public/`, listens on `config.port`.
- **`public/index.html`** — `index.html` from the upstream repo, plus:
  - one header button `#btn-web-search`
  - one modal `#webSearchModal`
  - a `<script>` block adding the web-search behaviour (kept inline to match the upstream style)

## Error handling

- `/search` errors → as before (the prior spec governs).
- `/mainPrompt` / `/debugPrompt`:
  - OpenAI client missing → 503 `{ reply: "OpenAI is not configured" }`
  - OpenAI error → 500 `{ reply: "Error from OpenAI API: <message>" }` (matches `server2.js` for HTML compatibility)
- SQLite write failure → 500 with `{ error }`
- The web-search modal surfaces non-200 statuses inline via `#webSearchStatus`; no toast spam.

## Testing strategy

Manual:
- Hit `/` in a browser, name modal appears.
- Type a name → main UI loads.
- Click `🔎 Web Search` → modal opens.
- Search `datadog` → see 5 tiles → click one → editor populates, modal closes, preview renders.
- Search `asdfqwerzxcv-not-a-real-brand` → see `No icon found`.
- (If OpenAI key is valid) Type a `Main Prompt`, click Send → wait → Insert Full Code populates the editor.

Server-side smoke checks via `curl`:
- `GET /` returns the HTML.
- `POST /search { "query": "datadog" }` returns 200 with multi-result body.
- `POST /sessions { ... }` returns `{ "status": "ok" }`.

No automated test suite — same posture as prior specs.

## Out of scope

- Authentication, rate limiting, structured logging.
- Porting `server2.js` features the HTML doesn't call.
- Replacing the OpenAI models with cheaper variants.
- Hot-reload / nodemon.
- Migration of the SQLite schema once it ships.
