# Icon SVG Endpoint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `POST /search` with an icon-finder that returns raw SVG markup, sourced via Nimbleway search+extract and falling back to Iconify.

**Architecture:** Add `callExtract` to the existing Nimbleway client. Add a new Iconify client. Add a pure `svgExtractor` for pulling `<svg>` blocks out of HTML. Add an `iconResolver` that orchestrates the full flow (Nimbleway search → extract loop → Iconify fallback). Rewrite `routes/search.js` to use the resolver.

**Tech Stack:** Node.js 18+, Express, dotenv, built-in `fetch`. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-05-23-icon-svg-endpoint-design.md](../specs/2026-05-23-icon-svg-endpoint-design.md)

**Note on testing:** Per the spec, this hackathon-scoped project has no automated test suite. Each task is verified by running the relevant module manually (`node -e ...`) or hitting the server with `curl`.

---

## Task 1: Add `callExtract` to the Nimbleway client

**Files:**
- Modify: `src/nimbleway.js`

- [ ] **Step 1: Add the `callExtract` export**

Open `src/nimbleway.js`. Just below the existing `callSearch` function, add:

```javascript
const NIMBLEWAY_EXTRACT_URL = 'https://sdk.nimbleway.com/v1/extract';

export async function callExtract({ url, apiKey }) {
  let response;
  try {
    response = await fetch(NIMBLEWAY_EXTRACT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        url,
        render: true,
        formats: ['html'],
      }),
    });
  } catch (err) {
    throw new UpstreamServerError(`network failure: ${err.message}`);
  }

  const text = await response.text();

  if (response.ok) {
    try {
      return JSON.parse(text);
    } catch {
      throw new UpstreamServerError('invalid JSON from upstream');
    }
  }

  const detail = text.slice(0, 500);
  if (response.status === 401 || response.status === 403) {
    throw new UpstreamAuthError(detail);
  }
  if (response.status === 402) {
    throw new UpstreamBillingError(detail);
  }
  if (response.status === 429) {
    throw new UpstreamRateLimitError(detail);
  }
  throw new UpstreamServerError(`status ${response.status}: ${detail}`);
}
```

- [ ] **Step 2: Verify `callExtract` returns HTML for a known SVG page**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/nimbleway.js').then(({ callExtract }) =>
    callExtract({ url: 'https://www.svgrepo.com/svg/448219/datadog', apiKey: config.nimblewayApiKey })
      .then(r => {
        const html = r?.data?.html ?? '';
        const hasSvg = /<svg[\s\S]*?<\/svg>/i.test(html);
        console.log('status:', r.status, 'htmlLength:', html.length, 'hasSvg:', hasSvg);
      })
      .catch(e => console.log('ERROR:', e.constructor.name, e.message.slice(0, 200)))
  )
)
"
```

Expected: `status: success htmlLength: <a number > 1000> hasSvg: true`

- [ ] **Step 3: Commit**

```bash
git add src/nimbleway.js
git commit -m "Add callExtract to Nimbleway client"
```

---

## Task 2: Create the SVG extractor

**Files:**
- Create: `src/svgExtractor.js`

- [ ] **Step 1: Create `src/svgExtractor.js`**

```javascript
const SVG_BLOCK_RE = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
const HIDDEN_STYLE_RE = /style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden)/i;
const ZERO_DIM_RE = /\b(?:width|height)\s*=\s*["']\s*0+\s*["']/i;

function isUsable(svgBlock) {
  if (HIDDEN_STYLE_RE.test(svgBlock)) return false;
  if (ZERO_DIM_RE.test(svgBlock)) return false;
  const innerOpenIdx = svgBlock.indexOf('>');
  const inner = svgBlock.slice(innerOpenIdx + 1, -'</svg>'.length).trim();
  if (inner.length < 40) return false;
  return true;
}

export function extractSvg(html) {
  if (typeof html !== 'string' || html.length === 0) return null;
  const matches = html.match(SVG_BLOCK_RE);
  if (!matches) return null;
  for (const block of matches) {
    if (isUsable(block)) return block;
  }
  return null;
}
```

- [ ] **Step 2: Verify on a realistic input**

Run:
```bash
node -e "
import('./src/svgExtractor.js').then(({ extractSvg }) => {
  const cases = [
    ['plain', '<html><body><svg viewBox=\"0 0 24 24\"><path d=\"M1 2 L3 4 L5 6 Z\"/></svg></body></html>'],
    ['hidden first then real', '<svg style=\"display:none\"><path d=\"M0 0\"/></svg><svg><path d=\"M1 2 L3 4 L5 6 L7 8 Z\"/><circle cx=\"5\" cy=\"5\" r=\"2\"/></svg>'],
    ['zero size', '<svg width=\"0\" height=\"0\"><path d=\"M1 2\"/></svg>'],
    ['empty input', ''],
    ['no svg', '<div>no icon here</div>'],
  ];
  for (const [name, input] of cases) {
    const out = extractSvg(input);
    console.log(name, '->', out ? out.slice(0, 60) + '...' : 'null');
  }
});
"
```

Expected output:
```
plain -> <svg viewBox="0 0 24 24"><path d="M1 2 L3 4 L5 6 Z"/></svg>...
hidden first then real -> <svg><path d="M1 2 L3 4 L5 6 L7 8 Z"/><circle cx="5" cy="5" r="2"/></svg>...
zero size -> null
empty input -> null
no svg -> null
```

- [ ] **Step 3: Commit**

```bash
git add src/svgExtractor.js
git commit -m "Add svgExtractor with heuristic filtering"
```

---

## Task 3: Create the Iconify client

**Files:**
- Create: `src/iconify.js`

- [ ] **Step 1: Create `src/iconify.js`**

```javascript
const ICONIFY_SEARCH_URL = 'https://api.iconify.design/search';
const ICONIFY_ICON_BASE = 'https://api.iconify.design';

export async function searchIcons(query) {
  const url = `${ICONIFY_SEARCH_URL}?query=${encodeURIComponent(query)}&limit=5`;
  try {
    const response = await fetch(url);
    if (!response.ok) return [];
    const json = await response.json();
    return Array.isArray(json?.icons) ? json.icons : [];
  } catch {
    return [];
  }
}

export async function fetchSvg(prefixName) {
  const url = `${ICONIFY_ICON_BASE}/${prefixName}.svg`;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const text = await response.text();
    if (!text.includes('<svg')) return null;
    return { svg: text, url };
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: Verify search returns icon names**

Run:
```bash
node -e "
import('./src/iconify.js').then(({ searchIcons }) =>
  searchIcons('datadog').then(icons => console.log('count:', icons.length, 'first 3:', icons.slice(0, 3)))
)
"
```

Expected: `count: <some N >= 1> first 3: [ '<prefix>:datadog', ... ]` (e.g. `logos:datadog` or `simple-icons:datadog`).

- [ ] **Step 3: Verify fetchSvg returns SVG text**

Run:
```bash
node -e "
import('./src/iconify.js').then(({ searchIcons, fetchSvg }) =>
  searchIcons('datadog')
    .then(icons => fetchSvg(icons[0]))
    .then(r => console.log(r ? { url: r.url, snippet: r.svg.slice(0, 80) } : 'null'))
)
"
```

Expected: `{ url: 'https://api.iconify.design/<prefix>:datadog.svg', snippet: '<svg ...' }`

- [ ] **Step 4: Verify a nonsense query returns empty**

Run:
```bash
node -e "
import('./src/iconify.js').then(({ searchIcons }) =>
  searchIcons('asdfqwerzxcv-not-a-real-brand').then(icons => console.log('count:', icons.length))
)
"
```

Expected: `count: 0`

- [ ] **Step 5: Commit**

```bash
git add src/iconify.js
git commit -m "Add Iconify client for icon search and SVG retrieval"
```

---

## Task 4: Create the icon resolver

**Files:**
- Create: `src/iconResolver.js`

This module orchestrates the full Nimbleway → Iconify flow. It captures Nimbleway errors (does not throw them) so the route can decide between an upstream-error status and a plain 404.

- [ ] **Step 1: Create `src/iconResolver.js`**

```javascript
import { callSearch, callExtract } from './nimbleway.js';
import { searchIcons, fetchSvg } from './iconify.js';
import { extractSvg } from './svgExtractor.js';

const PRIORITY_HOSTS = [
  'svgrepo.com',
  'simpleicons.org',
  'iconbuddy.com',
  'brandfetch.com',
];
const MAX_EXTRACT_ATTEMPTS = 3;

function pickCandidateUrls(results) {
  const urls = (results ?? []).map((r) => r.url).filter((u) => typeof u === 'string');
  const scored = urls.map((url) => {
    let score = 0;
    if (url.toLowerCase().endsWith('.svg')) score += 10;
    for (let i = 0; i < PRIORITY_HOSTS.length; i++) {
      if (url.includes(PRIORITY_HOSTS[i])) {
        score += 5 - i;
        break;
      }
    }
    return { url, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_EXTRACT_ATTEMPTS).map((s) => s.url);
}

async function tryNimbleway({ query, apiKey }) {
  const searchResp = await callSearch({ query: `${query} logo svg`, maxResults: 5, apiKey });
  const candidates = pickCandidateUrls(searchResp?.results);
  for (const url of candidates) {
    try {
      const extractResp = await callExtract({ url, apiKey });
      const html = extractResp?.data?.html ?? '';
      const svg = extractSvg(html);
      if (svg) {
        return { source: 'nimbleway', source_url: url, iconify_name: null, svg };
      }
    } catch (err) {
      console.log(`[resolver] extract failed for ${url}: ${err.name} ${err.message.slice(0, 100)}`);
    }
  }
  return null;
}

async function tryIconify(query) {
  const icons = await searchIcons(query);
  if (icons.length === 0) return null;
  for (const name of icons) {
    const result = await fetchSvg(name);
    if (result) {
      return {
        source: 'iconify',
        source_url: result.url,
        iconify_name: name,
        svg: result.svg,
      };
    }
  }
  return null;
}

export async function resolveIcon({ query, apiKey }) {
  let nimblewayError = null;
  try {
    const fromNimbleway = await tryNimbleway({ query, apiKey });
    if (fromNimbleway) return { result: fromNimbleway, nimblewayError: null };
  } catch (err) {
    nimblewayError = err;
    console.log(`[resolver] nimbleway path failed: ${err.name} ${err.message.slice(0, 100)}`);
  }

  const fromIconify = await tryIconify(query);
  if (fromIconify) return { result: fromIconify, nimblewayError };

  return { result: null, nimblewayError };
}
```

- [ ] **Step 2: Verify happy path against the real APIs**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/iconResolver.js').then(({ resolveIcon }) =>
    resolveIcon({ query: 'datadog', apiKey: config.nimblewayApiKey })
      .then(({ result, nimblewayError }) => {
        if (!result) {
          console.log('NULL', nimblewayError?.name ?? '');
          return;
        }
        console.log('source:', result.source);
        console.log('source_url:', result.source_url);
        console.log('iconify_name:', result.iconify_name);
        console.log('svg starts with:', result.svg.slice(0, 80));
      })
  )
)
"
```

Expected: `source: nimbleway` or `source: iconify` plus an `svg starts with: <svg ...` line.

- [ ] **Step 3: Verify nonsense query returns null**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/iconResolver.js').then(({ resolveIcon }) =>
    resolveIcon({ query: 'asdfqwerzxcv-not-a-real-brand', apiKey: config.nimblewayApiKey })
      .then(({ result, nimblewayError }) => console.log('result:', result, 'nimblewayError:', nimblewayError?.name ?? null))
  )
)
"
```

Expected: `result: null nimblewayError: null` (Nimbleway returned results but no SVG extractable, and Iconify had no match).

- [ ] **Step 4: Commit**

```bash
git add src/iconResolver.js
git commit -m "Add iconResolver orchestrating Nimbleway search+extract with Iconify fallback"
```

---

## Task 5: Rewrite the `/search` route

**Files:**
- Modify: `src/routes/search.js` (full rewrite)

- [ ] **Step 1: Replace the contents of `src/routes/search.js`**

```javascript
import express from 'express';
import { config } from '../config.js';
import {
  UpstreamAuthError,
  UpstreamBillingError,
  UpstreamRateLimitError,
  UpstreamServerError,
} from '../nimbleway.js';
import { resolveIcon } from '../iconResolver.js';

const router = express.Router();

function statusForNimblewayError(err) {
  if (err instanceof UpstreamAuthError) return [401, { error: 'upstream auth failed' }];
  if (err instanceof UpstreamBillingError) return [402, { error: 'upstream billing issue' }];
  if (err instanceof UpstreamRateLimitError) return [429, { error: 'upstream rate limit' }];
  if (err instanceof UpstreamServerError) {
    return [502, { error: 'upstream failure', detail: err.message }];
  }
  return [500, { error: 'internal error', detail: err.message }];
}

router.post('/search', async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    return res.status(400).json({ error: 'query required' });
  }

  let resolution;
  try {
    resolution = await resolveIcon({ query, apiKey: config.nimblewayApiKey });
  } catch (err) {
    return res.status(500).json({ error: 'internal error', detail: err.message });
  }

  const { result, nimblewayError } = resolution;

  if (result) {
    return res.status(200).json({ query, ...result });
  }

  if (nimblewayError) {
    const [status, body] = statusForNimblewayError(nimblewayError);
    return res.status(status).json(body);
  }

  return res.status(404).json({ error: 'no icon found', query });
});

export default router;
```

- [ ] **Step 2: Start the server in the background**

Run:
```bash
npm start &
sleep 1
```

Expected: log line `Listening on http://localhost:3000`.

- [ ] **Step 3: Verify the happy path**

Run:
```bash
curl -s -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog"}' | node -e "
let data = '';
process.stdin.on('data', c => data += c);
process.stdin.on('end', () => {
  const j = JSON.parse(data);
  console.log('source:', j.source);
  console.log('source_url:', j.source_url);
  console.log('iconify_name:', j.iconify_name);
  console.log('svg length:', j.svg?.length);
  console.log('svg snippet:', j.svg?.slice(0, 80));
});
"
```

Expected: `source` is `"nimbleway"` or `"iconify"`, `svg length` is a positive number, `svg snippet` begins with `<svg`.

- [ ] **Step 4: Verify 404 for nonsense query**

Run:
```bash
curl -s -o /tmp/body -w 'status=%{http_code}\n' -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"asdfqwerzxcv-not-a-real-brand"}'
cat /tmp/body
```

Expected:
```
status=404
{"error":"no icon found","query":"asdfqwerzxcv-not-a-real-brand"}
```

- [ ] **Step 5: Verify 400 for missing query**

Run:
```bash
curl -s -o /tmp/body -w 'status=%{http_code}\n' -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{}'
cat /tmp/body
```

Expected:
```
status=400
{"error":"query required"}
```

- [ ] **Step 6: Stop the background server**

Run:
```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 7: Commit**

```bash
git add src/routes/search.js
git commit -m "Rewrite /search to return SVG icon markup via iconResolver"
```

---

## Task 6: Update README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Replace `README.md`**

```markdown
# hackathon26 — Icon SVG Endpoint

Node.js backend that returns raw SVG markup for an icon matching a query.
Primary discovery via Nimbleway (search + extract). Falls back to Iconify
when Nimbleway can't surface a usable SVG.

## Setup

```sh
npm install
cp .env.example .env
# edit .env and paste your Nimbleway API key
```

## Run

```sh
npm start
```

The server listens on `http://localhost:3000` by default (override with `PORT`).

## Example request

```sh
curl -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog"}'
```

Response shape:

```json
{
  "query": "datadog",
  "source": "nimbleway",
  "source_url": "https://www.svgrepo.com/svg/448219/datadog",
  "iconify_name": null,
  "svg": "<svg ...>...</svg>"
}
```

When the icon is served via the Iconify fallback, `source` is `"iconify"`,
`iconify_name` is e.g. `"logos:datadog"`, and `source_url` points at the
Iconify SVG endpoint.

## Notes

- No authentication on the proxy. Intended for localhost only.
- One SVG per request. Format conversion (PNG, JSX) is out of scope.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "Update README for icon SVG endpoint behavior"
```

---

## Final verification

- [ ] **Run the full happy path one more time**

```bash
npm start &
sleep 1
echo "=== datadog ==="
curl -s -X POST http://localhost:3000/search -H 'Content-Type: application/json' -d '{"query":"datadog"}' | head -c 200
echo
echo "=== github ==="
curl -s -X POST http://localhost:3000/search -H 'Content-Type: application/json' -d '{"query":"github"}' | head -c 200
echo
echo "=== nonsense ==="
curl -s -o /tmp/body -w 'status=%{http_code}\n' -X POST http://localhost:3000/search -H 'Content-Type: application/json' -d '{"query":"asdfqwerzxcv-not-a-real-brand"}'
cat /tmp/body
echo
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

Expected:
- `=== datadog ===` line followed by JSON containing `"svg":"<svg`
- `=== github ===` line followed by JSON containing `"svg":"<svg`
- `=== nonsense ===` line followed by `status=404` and `{"error":"no icon found","query":"..."}`

If all three pass, the feature is done.
