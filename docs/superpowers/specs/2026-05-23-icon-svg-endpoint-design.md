# Icon SVG Endpoint — Design

**Date:** 2026-05-23
**Status:** Approved
**Supersedes:** [2026-05-23-nimbleway-search-proxy-design.md](2026-05-23-nimbleway-search-proxy-design.md) (the web-search behavior of `/search`)

## Goal

`POST /search` returns SVG markup for an icon matching the query (e.g. `"datadog"` → `<svg ...>...</svg>`). Discovery uses Nimbleway's search + extract APIs. When Nimbleway can't surface usable SVG, fall back to Iconify.

## Non-Goals

- Format conversion (PNG, JSX, base64). SVG markup only.
- Caching. Every request hits upstream.
- Authentication on our endpoint.
- Returning multiple icons per query. One SVG only.

## Behavior change

The previous `/search` endpoint returned normalized web search results. That behavior is removed. The endpoint URL and method are reused (`POST /search`) but the request/response contract is replaced.

## Endpoint contract

### Request
```http
POST /search
Content-Type: application/json

{ "query": "datadog" }
```

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `query` | string | yes | Non-empty after trim |

### Success response (200)
```json
{
  "query": "datadog",
  "source": "nimbleway",
  "source_url": "https://www.svgrepo.com/svg/448219/datadog",
  "iconify_name": null,
  "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"...\">...</svg>"
}
```

| Field | Type | Notes |
|-------|------|-------|
| `query` | string | Echo of the input |
| `source` | `"nimbleway" \| "iconify"` | Which path produced the SVG |
| `source_url` | string | Origin page (Nimbleway) OR Iconify API URL (Iconify) |
| `iconify_name` | string \| null | E.g. `"logos:datadog"` when `source=iconify`; `null` otherwise |
| `svg` | string | Literal `<svg>...</svg>` markup |

### Error responses

Nimbleway errors **never short-circuit** — if Nimbleway fails for any reason (auth, billing, rate limit, 5xx, network), we log it and still attempt the Iconify fallback. The upstream-error status codes below are only emitted when **both** Nimbleway AND Iconify fail to produce an SVG.

| Status | When | Body |
|--------|------|------|
| 400 | Missing/empty `query`, invalid JSON | `{ "error": "query required" }` |
| 401 | Nimbleway auth failure AND Iconify had no match | `{ "error": "upstream auth failed" }` |
| 402 | Nimbleway billing issue AND Iconify had no match | `{ "error": "upstream billing issue" }` |
| 404 | Both upstreams ran successfully but neither found a usable SVG | `{ "error": "no icon found", "query": "..." }` |
| 429 | Nimbleway rate limit AND Iconify had no match | `{ "error": "upstream rate limit" }` |
| 502 | Nimbleway 5xx / network failure AND Iconify had no match | `{ "error": "upstream failure", "detail": "..." }` |

Precedence when both Nimbleway and Iconify fail: surface the Nimbleway-class status (401/402/429/502) over a plain 404, so the API consumer learns whether the Nimbleway dependency is healthy.

## Resolution flow

```
┌─────────────────────────────────────────┐
│ 1. Nimbleway /v1/search                 │
│    body: { query, max_results: 5,       │
│            focus: ["shopping","general"]│
│          }                              │
└─────────────────┬───────────────────────┘
                  │ results[].url
                  ▼
┌─────────────────────────────────────────┐
│ 2. Pick up to 3 SVG-friendly candidates │
│    Priority hosts (in order):           │
│      - svgrepo.com                      │
│      - simpleicons.org                  │
│      - iconbuddy.com                    │
│      - brandfetch.com                   │
│    Plus any URL ending in `.svg`.       │
│    Fall back to the first 3 results if  │
│    no priority hosts matched.           │
└─────────────────┬───────────────────────┘
                  │ for each candidate URL...
                  ▼
┌─────────────────────────────────────────┐
│ 3. Nimbleway /v1/extract                │
│    body: { url, render: true,           │
│            formats: ["html"] }          │
│    response.data.html                   │
└─────────────────┬───────────────────────┘
                  │ html
                  ▼
┌─────────────────────────────────────────┐
│ 4. extractSvg(html)                     │
│    Returns the first sensible <svg>     │
│    block, or null.                      │
└─────────────────┬───────────────────────┘
        found?    │
       ┌──────────┴─────────┐
       │ yes                │ no (after 3 tries)
       ▼                    ▼
  return {            ┌─────────────────────────────┐
    source:           │ 5. Iconify search           │
   "nimbleway",       │    GET api.iconify.design/  │
    source_url,       │      search?query=<q>&      │
    svg,              │      limit=5                │
    iconify_name:     │    → ["logos:datadog", ...] │
    null              └─────────────┬───────────────┘
  }                                 │ top hit
                                    ▼
                       ┌─────────────────────────────┐
                       │ 6. GET api.iconify.design/  │
                       │     <prefix>:<name>.svg     │
                       │    → raw SVG text           │
                       └─────────────┬───────────────┘
                              found? │
                       ┌──────────────┴─────────────┐
                       │ yes                        │ no
                       ▼                            ▼
                  return {                   return null
                    source: "iconify",       (route emits 404)
                    source_url:
                      "<iconify svg url>",
                    iconify_name,
                    svg
                  }
```

### `extractSvg(html)` heuristic

A regex-based scan over the HTML string:

1. Find every `<svg ... >…</svg>` block (non-greedy, multiline, case-insensitive).
2. Reject blocks where any of these are true (likely tracking pixels / hidden chrome):
   - Contains `display:none` or `visibility:hidden` in inline style or class hooks
   - `width="0"` or `height="0"` attributes
   - Inner content is whitespace-only or shorter than 40 chars
3. Return the first block that survives the filter.
4. If none survive, return `null`.

This is intentionally a heuristic — site markup varies. We accept some misses in exchange for not depending on per-site CSS selectors.

## File layout

```
src/
├── server.js              # unchanged
├── config.js              # unchanged
├── nimbleway.js           # add callExtract() alongside existing callSearch()
├── iconify.js             # new — searchIcons() + fetchSvg(), no auth
├── svgExtractor.js        # new — extractSvg(html) → string | null
├── iconResolver.js        # new — orchestrates search → extract → iconify fallback
└── routes/
    └── search.js          # rewritten — now serves the icon contract
```

### Module responsibilities

- **`nimbleway.js`**
  - `callSearch({ query, maxResults, apiKey })` — unchanged
  - `callExtract({ url, apiKey })` — new; POSTs to `https://sdk.nimbleway.com/v1/extract` with `{ url, render: true, formats: ["html"] }`; returns parsed JSON or throws a typed error
  - Reuses existing `UpstreamAuthError` / `UpstreamBillingError` / `UpstreamRateLimitError` / `UpstreamServerError`
- **`iconify.js`**
  - `searchIcons(query)` — `GET https://api.iconify.design/search?query=<q>&limit=5` → array of `prefix:name` strings; returns `[]` on error or no results
  - `fetchSvg(prefixName)` — `GET https://api.iconify.design/<prefix:name>.svg` → SVG string, or `null` on error
- **`svgExtractor.js`**
  - `extractSvg(html)` — pure function per heuristic above
- **`iconResolver.js`**
  - `resolveIcon({ query, apiKey })` — runs the full flow, returns `{ result, nimblewayError }` where `result` is the success payload OR `null`, and `nimblewayError` is the typed Nimbleway error (if one occurred) OR `null`
  - Nimbleway errors are **captured** (not thrown) so the resolver can still attempt Iconify; the captured error is returned alongside so the route can choose between the upstream-error status and a plain 404
- **`routes/search.js`**
  - Validates input, calls `resolveIcon`, returns 200 / 404 / error mapping

## Dependencies

No new npm dependencies. Iconify and Nimbleway are both hit with built-in `fetch`.

## Testing strategy

Manual verification via `curl`, consistent with the prior spec. No automated test suite.

Verification checklist:
- `{"query":"datadog"}` returns 200 with non-empty `svg` field; `source` is `"nimbleway"` or `"iconify"`
- `{"query":"nimble"}` (or `"nimbleway"`) — at least one of the two paths returns SVG
- `{"query":"asdfqwerzxcv-not-a-real-brand"}` returns 404 `{ "error": "no icon found" }`
- Missing/empty `query` returns 400
- Server logs which path served the request (Nimbleway URL tried, fallback fired, etc.) — `console.log` is fine

## Open questions

None — proceeding to implementation plan.
