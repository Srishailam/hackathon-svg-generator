# Nimbleway Search Proxy — Design

**Date:** 2026-05-23
**Status:** Approved

## Goal

Stand up a small Node.js backend that accepts a search query and returns normalized web search results, using Nimbleway's Search API as the upstream provider.

## Non-Goals

- Image search. Nimbleway's `/v1/search` returns web pages (title/description/url/content), not images. Queries like "datadog logo icon" will return pages *about* the logo, not the image itself. If real image search is needed later, that's a separate API and a separate design.
- Authentication on the proxy endpoint. Hackathon project, localhost only.
- Caching, rate limiting, structured logging, metrics. Out of scope.
- Production deployment, Docker, CI. Out of scope.

## Upstream API (Nimbleway)

- **Endpoint:** `POST https://sdk.nimbleway.com/v1/search`
- **Auth:** `Authorization: Bearer <NIMBLEWAY_API_KEY>` header
- **Request body (relevant subset):**
  - `query` (string, required, min length 1)
  - `max_results` (integer, optional, default 3, max 100)
- **Response body:**
  ```json
  {
    "answer": "string | null",
    "total_results": 5,
    "results": [
      {
        "title": "string",
        "description": "string",
        "url": "string",
        "content": "string",
        "extra_fields": "object | null"
      }
    ],
    "request_id": "string"
  }
  ```
- **Error status codes:** 400 (validation), 401 (auth), 402 (billing), 429 (rate limit), 500 (upstream internal).

## Proxy Endpoint

### `POST /search`

**Request:**
```json
{ "query": "datadog logo", "max_results": 5 }
```

| Field | Type | Required | Default | Notes |
|-------|------|----------|---------|-------|
| `query` | string | yes | — | Must be non-empty after trim |
| `max_results` | integer | no | 5 | Clamped to range [1, 20] |

**Success response (200):**
```json
{
  "answer": null,
  "total_results": 5,
  "request_id": "abc123",
  "results": [
    { "title": "Datadog", "url": "https://datadoghq.com", "snippet": "Cloud monitoring..." }
  ]
}
```

Field mapping:
- `snippet` ← upstream `description`
- `title`, `url` ← passed through unchanged
- Upstream `content` and `extra_fields` are dropped to keep the payload small
- `answer`, `total_results`, `request_id` are passed through unchanged

**Error responses:**

| Status | When | Body |
|--------|------|------|
| 400 | Missing or empty `query`, or invalid JSON | `{ "error": "query required" }` |
| 401 | Upstream auth failure (bad API key) | `{ "error": "upstream auth failed" }` |
| 402 | Upstream billing issue | `{ "error": "upstream billing issue" }` |
| 429 | Upstream rate limit hit | `{ "error": "upstream rate limit" }` |
| 502 | Upstream 5xx or network failure | `{ "error": "upstream failure", "detail": "..." }` |

## Architecture

Single-process Express server. One route, one upstream client, one config module.

```
client ──POST /search──▶ routes/search.js ──▶ nimbleway.js ──POST /v1/search──▶ Nimbleway
                              │                                            │
                              └──◀──── normalized JSON ──◀─── raw JSON ────┘
```

### File layout
```
hackathon26/
├── .env                  # NIMBLEWAY_API_KEY=...   (gitignored)
├── .env.example          # documents required vars (committed)
├── .gitignore
├── package.json
├── src/
│   ├── server.js         # Express app + listen
│   ├── routes/search.js  # POST /search: validate input, call client, normalize
│   ├── nimbleway.js      # callSearch({ query, max_results }) → upstream JSON
│   └── config.js         # Loads + validates env; fails fast if NIMBLEWAY_API_KEY missing
└── README.md             # Run instructions + curl example
```

### Module responsibilities

- **`config.js`** — Calls `dotenv.config()` and exports a frozen object `{ nimblewayApiKey, port }`. Throws on startup if `NIMBLEWAY_API_KEY` is missing.
- **`nimbleway.js`** — Pure I/O: takes `{ query, max_results, apiKey }`, calls the upstream with `fetch`, returns parsed JSON or throws a typed error (`UpstreamAuthError`, `UpstreamBillingError`, `UpstreamRateLimitError`, `UpstreamServerError`). No Express knowledge.
- **`routes/search.js`** — Express handler. Validates request body, calls `nimbleway.callSearch`, maps results to `{ title, url, snippet }`, returns response. Translates typed upstream errors to HTTP status codes.
- **`server.js`** — Wires `express.json()` middleware, mounts the `/search` route, calls `app.listen(config.port)`.

## Dependencies

- `express` — HTTP server
- `dotenv` — `.env` loading
- Node 18+ built-in `fetch` (no `axios`/`node-fetch`)

`package.json` scripts: `start` runs `node src/server.js`.

## Testing strategy

Manual verification via `curl`. No automated test suite for this hackathon-scoped project.

```sh
curl -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"nimbleway"}'
```

Verification checklist:
- Happy path returns 200 with `results` array
- Missing `query` returns 400
- Wrong API key returns 401 from the proxy
- Server fails fast with a clear message if `.env` is missing the key

## Open questions

None — proceeding to implementation plan.
