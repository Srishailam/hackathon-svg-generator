# Multi-result + Single-quote SVG — Design

**Date:** 2026-05-23
**Status:** Approved
**Supersedes (partial):** Response section of [2026-05-23-icon-svg-endpoint-design.md](2026-05-23-icon-svg-endpoint-design.md)

## Goal

Two incremental changes to `POST /search`:

1. Return **up to 5 SVG results** in a `results[]` array (was: single result).
2. **Swap `"` → `'` inside SVG attribute values** before serialization so the JSON wire form has no `\"` escapes and is paste-friendly.

## Response shape

**Success (200):**
```json
{
  "query": "datadog",
  "count": 3,
  "results": [
    { "source": "iconify",   "source_url": "...", "iconify_name": "logos:datadog",        "svg": "<svg xmlns='...'>...</svg>" },
    { "source": "iconify",   "source_url": "...", "iconify_name": "simple-icons:datadog", "svg": "<svg ...'>...</svg>" },
    { "source": "nimbleway", "source_url": "...", "iconify_name": null,                   "svg": "<svg ...'>...</svg>" }
  ]
}
```

| Field | Type | Notes |
|-------|------|-------|
| `query` | string | Echo of the input |
| `count` | integer | `results.length`, 1–5 |
| `results[].source` | `"nimbleway" \| "iconify"` | Per-item |
| `results[].source_url` | string | Per-item |
| `results[].iconify_name` | string \| null | Set only when source is `iconify` |
| `results[].svg` | string | SVG markup with single-quoted attribute values |

**Errors:** unchanged from the prior spec (400, 401, 402, 404, 429, 502).

The "Nimbleway first, fall back to Iconify" sequencing is replaced by **parallel execution + merge**: both paths are run concurrently, results are combined, de-duped by exact SVG content, and truncated to 5.

## Quote-swap

A new pure helper `svgQuotesToSingle(svg)` rewrites every `name="value"` attribute into `name='value'`, leaving inner text content alone.

Regex strategy:
```js
svg.replace(/(\s)([\w:-]+)\s*=\s*"([^"]*)"/g, "$1$2='$3'");
```

The leading `\s` anchors the match to "after whitespace before a tag name's attributes," which prevents the pattern from chewing on `"` characters that appear inside text content (e.g., between `>` and `<`).

Known limitation: attribute values that themselves contain `'` would be malformed after the swap. Icon SVGs effectively never do this. We accept the limitation.

## File changes

| File | Change |
|------|--------|
| `src/svgExtractor.js` | Add `svgQuotesToSingle` export. `extractSvg` unchanged. |
| `src/iconResolver.js` | `resolveIcon` now returns `{ results: [...], nimblewayError }` where `results` is an array of up to 5 items. Runs Nimbleway and Iconify in parallel via `Promise.all`. De-dupes by SVG content. |
| `src/routes/search.js` | Emit the new response shape. Apply `svgQuotesToSingle` to each item. 404 logic uses `results.length === 0` (not single-result null check). |
| `README.md` | Update example response. |

## Out of scope

- Per-item quote-swap toggle (always on).
- Returning fewer than 5 if Nimbleway alone could fill the cap (we still always run Iconify in parallel for response variety).
- Caching de-duped results.
