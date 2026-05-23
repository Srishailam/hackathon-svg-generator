# Multi-result + Quote-Swap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `POST /search` returns up to 5 SVG results in a `results[]` array, with attribute quotes rewritten to single quotes for paste-friendly JSON.

**Architecture:** Add `svgQuotesToSingle` helper. Refactor `iconResolver.resolveIcon` to run Nimbleway and Iconify in parallel and merge up to 5 de-duped results. Update the route response shape.

**Tech Stack:** Same as prior. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-05-23-multi-result-and-quote-swap-design.md](../specs/2026-05-23-multi-result-and-quote-swap-design.md)

**Note on testing:** Manual `node -e` / `curl` verification, consistent with prior plans.

---

## Task 1: Add `svgQuotesToSingle` to the SVG extractor

**Files:**
- Modify: `src/svgExtractor.js`

- [ ] **Step 1: Append the helper**

Add this export at the bottom of `src/svgExtractor.js`:

```javascript
export function svgQuotesToSingle(svg) {
  if (typeof svg !== 'string') return svg;
  return svg.replace(/(\s)([\w:-]+)\s*=\s*"([^"]*)"/g, "$1$2='$3'");
}
```

- [ ] **Step 2: Verify**

Run:
```bash
node -e "
import('./src/svgExtractor.js').then(({ svgQuotesToSingle }) => {
  const cases = [
    'simple', '<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M1 2\"/></svg>',
    'mixed text', '<svg viewBox=\"0 0 1 1\"><title>say \"hi\"</title></svg>',
    'no attrs', '<svg></svg>',
    'nested', '<svg viewBox=\"0 0 24 24\"><g fill=\"#fff\"><path d=\"M0 0\"/></g></svg>',
  ];
  for (let i = 0; i < cases.length; i += 2) {
    const out = svgQuotesToSingle(cases[i + 1]);
    console.log(cases[i], '->', out);
    console.log('  contains backslash-quote in JSON?', JSON.stringify(out).includes('\\\\\"'));
  }
});
"
```

Expected:
- `simple` → `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M1 2'/></svg>`; `contains backslash-quote in JSON? false`
- `mixed text` → attribute `viewBox` becomes single-quoted; the `"hi"` inside `<title>` stays as `"hi"`; `contains backslash-quote in JSON? true` (the inner text still has `"`)
- `no attrs` → `<svg></svg>` unchanged
- `nested` → both `viewBox` and `fill` and `d` become single-quoted

- [ ] **Step 3: Commit**

```bash
git add src/svgExtractor.js
git commit -m "Add svgQuotesToSingle for paste-friendly JSON SVG"
```

---

## Task 2: Refactor `iconResolver` to return multiple results in parallel

**Files:**
- Modify: `src/iconResolver.js` (full rewrite of the resolver portion)

- [ ] **Step 1: Replace `src/iconResolver.js` contents**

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
const MAX_RESULTS = 5;

function isPlausibleIconUrl(url, queryToken) {
  const lower = url.toLowerCase();
  if (lower.endsWith('.svg')) return true;
  if (PRIORITY_HOSTS.some((host) => lower.includes(host))) return true;
  if (/\b(logo|icon|svg)\b/.test(lower)) return true;
  if (queryToken && lower.includes(queryToken)) return true;
  return false;
}

function pickCandidateUrls(results, queryToken) {
  const urls = (results ?? [])
    .map((r) => r.url)
    .filter((u) => typeof u === 'string')
    .filter((u) => isPlausibleIconUrl(u, queryToken));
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
  try {
    const searchResp = await callSearch({ query: `${query} logo svg`, maxResults: 5, apiKey });
    const queryToken = query.toLowerCase().split(/\s+/)[0];
    const candidates = pickCandidateUrls(searchResp?.results, queryToken);
    const settled = await Promise.allSettled(
      candidates.map((url) => callExtract({ url, apiKey })),
    );
    const results = [];
    for (let i = 0; i < settled.length; i++) {
      const url = candidates[i];
      const outcome = settled[i];
      if (outcome.status !== 'fulfilled') {
        const err = outcome.reason;
        console.log(`[resolver] extract failed for ${url}: ${err?.name} ${String(err?.message).slice(0, 100)}`);
        continue;
      }
      const html = outcome.value?.data?.html ?? '';
      const svg = extractSvg(html);
      if (svg) {
        results.push({ source: 'nimbleway', source_url: url, iconify_name: null, svg });
      }
    }
    return { results, error: null };
  } catch (err) {
    console.log(`[resolver] nimbleway search failed: ${err.name} ${err.message.slice(0, 100)}`);
    return { results: [], error: err };
  }
}

async function tryIconify(query) {
  const icons = await searchIcons(query);
  if (icons.length === 0) return [];
  const fetched = await Promise.all(icons.slice(0, MAX_RESULTS).map((name) => fetchSvg(name).then((r) => ({ name, r }))));
  return fetched
    .filter(({ r }) => r !== null)
    .map(({ name, r }) => ({
      source: 'iconify',
      source_url: r.url,
      iconify_name: name,
      svg: r.svg,
    }));
}

export async function resolveIcon({ query, apiKey }) {
  const [nimblewayOutcome, iconifyResults] = await Promise.all([
    tryNimbleway({ query, apiKey }),
    tryIconify(query),
  ]);

  const merged = [...nimblewayOutcome.results, ...iconifyResults];
  const seen = new Set();
  const deduped = [];
  for (const item of merged) {
    if (seen.has(item.svg)) continue;
    seen.add(item.svg);
    deduped.push(item);
    if (deduped.length === MAX_RESULTS) break;
  }

  return { results: deduped, nimblewayError: nimblewayOutcome.error };
}
```

- [ ] **Step 2: Verify**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/iconResolver.js').then(({ resolveIcon }) =>
    resolveIcon({ query: 'datadog', apiKey: config.nimblewayApiKey })
      .then(({ results, nimblewayError }) => {
        console.log('count:', results.length, 'nimblewayError:', nimblewayError?.name ?? null);
        for (const r of results) {
          console.log(' -', r.source, r.iconify_name ?? '(nimbleway)', r.svg.slice(0, 60));
        }
      })
  )
)
"
```

Expected: `count: <1..5> nimblewayError: null` followed by 1–5 result lines, each starting with `nimbleway` or `iconify`.

- [ ] **Step 3: Verify nonsense**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/iconResolver.js').then(({ resolveIcon }) =>
    resolveIcon({ query: 'asdfqwerzxcv-not-a-real-brand', apiKey: config.nimblewayApiKey })
      .then(({ results, nimblewayError }) => console.log('count:', results.length, 'nimblewayError:', nimblewayError?.name ?? null))
  )
)
"
```

Expected: `count: 0 nimblewayError: null`.

- [ ] **Step 4: Commit**

```bash
git add src/iconResolver.js
git commit -m "Return up to 5 results, run Nimbleway+Iconify in parallel"
```

---

## Task 3: Update the `/search` route to the new response shape

**Files:**
- Modify: `src/routes/search.js`

- [ ] **Step 1: Replace `src/routes/search.js`**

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
import { svgQuotesToSingle } from '../svgExtractor.js';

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

  const { results, nimblewayError } = resolution;

  if (results.length > 0) {
    const payload = {
      query,
      count: results.length,
      results: results.map((r) => ({
        source: r.source,
        source_url: r.source_url,
        iconify_name: r.iconify_name,
        svg: svgQuotesToSingle(r.svg),
      })),
    };
    return res.status(200).json(payload);
  }

  if (nimblewayError) {
    const [status, body] = statusForNimblewayError(nimblewayError);
    return res.status(status).json(body);
  }

  return res.status(404).json({ error: 'no icon found', query });
});

export default router;
```

- [ ] **Step 2: Run the server and verify the new shape**

Start the server in the background:
```bash
npm start &
sleep 1
```

Then verify:
```bash
curl -s -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog"}' \
  | node -e "
let data='';
process.stdin.on('data', c => data += c);
process.stdin.on('end', () => {
  const j = JSON.parse(data);
  console.log('query:', j.query);
  console.log('count:', j.count);
  console.log('results.length:', j.results?.length);
  console.log('first source:', j.results?.[0]?.source);
  console.log('first svg starts with:', j.results?.[0]?.svg?.slice(0, 60));
  console.log('raw response has escaped double-quote inside svg attr?', /svg[^>]*\\\\\"/.test(data));
});
"
```

Expected:
- `count` is a positive integer ≤ 5
- `results.length` matches `count`
- `first svg starts with: <svg ...'...'` (single-quoted attributes — note the apostrophes)
- `raw response has escaped double-quote inside svg attr? false`

- [ ] **Step 3: Verify 404**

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

- [ ] **Step 4: Stop the server**

```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 5: Commit**

```bash
git add src/routes/search.js
git commit -m "Emit multi-result response with single-quoted SVG attributes"
```

---

## Task 4: Update README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Replace the example-response block**

In `README.md`, find the `Response shape:` block and replace its JSON example with:

```json
{
  "query": "datadog",
  "count": 3,
  "results": [
    {
      "source": "iconify",
      "source_url": "https://api.iconify.design/logos:datadog.svg",
      "iconify_name": "logos:datadog",
      "svg": "<svg xmlns='http://www.w3.org/2000/svg' ...>...</svg>"
    }
  ]
}
```

And add this paragraph below it:

```markdown
Up to 5 results are returned per query, combining Nimbleway extracts and
Iconify matches (de-duped by SVG content). SVG attributes use single quotes
so the JSON wire form has no `\"` escapes — paste the `svg` field directly
into a viewer.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "Update README for multi-result response and single-quoted SVG"
```

---

## Final verification

- [ ] **Run the full happy path**

```bash
npm start &
sleep 1
echo "=== datadog (expect multi-result, single-quoted) ==="
curl -s -X POST http://localhost:3000/search -H 'Content-Type: application/json' -d '{"query":"datadog"}' | head -c 600
echo
echo "=== nonsense (expect 404) ==="
curl -s -o /tmp/body -w 'status=%{http_code}\n' -X POST http://localhost:3000/search -H 'Content-Type: application/json' -d '{"query":"asdfqwerzxcv-not-a-real-brand"}'
cat /tmp/body
echo
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

Expected:
- `=== datadog ===` line followed by JSON containing `"count":` and a `results` array with `"svg":"<svg ...'...'"` (single quotes inside the SVG)
- `=== nonsense ===` line followed by `status=404`

If both pass, the change is done.
