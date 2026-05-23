# Nimbleway Search Proxy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a small Express backend that proxies a `POST /search` request to Nimbleway's web search API and returns a normalized response.

**Architecture:** Single-process Express server. One route (`POST /search`), one upstream client module (`nimbleway.js`), one config module (`config.js`). Node 18+ built-in `fetch`. API key loaded from `.env` via `dotenv`.

**Tech Stack:** Node.js 18+, Express, dotenv. No build step.

**Spec:** [docs/superpowers/specs/2026-05-23-nimbleway-search-proxy-design.md](../specs/2026-05-23-nimbleway-search-proxy-design.md)

**Note on testing:** Per the approved spec, this hackathon-scoped project has no automated test suite. Each task is verified by running the relevant module manually (`node -e ...`) or hitting the server with `curl`.

---

## Task 1: Initialize npm project and git ignore

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `.env.example`

- [ ] **Step 1: Initialize npm project**

Run:
```bash
cd /Users/srishailam.dasari/Documents/hackathon26
npm init -y
```

Then edit `package.json` to set the entry point and add a start script. The relevant fields should look like:

```json
{
  "name": "hackathon26",
  "version": "1.0.0",
  "type": "module",
  "main": "src/server.js",
  "scripts": {
    "start": "node src/server.js"
  }
}
```

Important: `"type": "module"` enables ES module `import`/`export` syntax used throughout this plan.

- [ ] **Step 2: Install runtime dependencies**

Run:
```bash
npm install express dotenv
```

Expected: `package.json` now lists `express` and `dotenv` under `dependencies`. A `node_modules/` directory and `package-lock.json` exist.

- [ ] **Step 3: Create `.gitignore`**

Create `.gitignore` with this content:

```
node_modules/
.env
.DS_Store
```

- [ ] **Step 4: Create `.env.example`**

Create `.env.example` with this content:

```
NIMBLEWAY_API_KEY=your-key-here
PORT=3000
```

- [ ] **Step 5: Create local `.env`**

Create `.env` (NOT committed — covered by `.gitignore`) with this content, replacing the placeholder with the real key the user has:

```
NIMBLEWAY_API_KEY=<paste-real-key-here>
PORT=3000
```

When executing the plan, prompt the user for the API key value if it has not already been provided in the conversation.

- [ ] **Step 6: Verify .env is ignored**

Run:
```bash
git status
```

Expected: `.gitignore`, `.env.example`, `package.json`, `package-lock.json` are listed as untracked. `.env` and `node_modules/` are NOT listed.

- [ ] **Step 7: Commit**

```bash
git add .gitignore .env.example package.json package-lock.json
git commit -m "Initialize npm project with express and dotenv"
```

---

## Task 2: Create config module

**Files:**
- Create: `src/config.js`

- [ ] **Step 1: Create `src/config.js`**

```javascript
import 'dotenv/config';

const nimblewayApiKey = process.env.NIMBLEWAY_API_KEY;
const port = Number(process.env.PORT) || 3000;

if (!nimblewayApiKey) {
  throw new Error(
    'NIMBLEWAY_API_KEY is not set. Copy .env.example to .env and add your key.',
  );
}

export const config = Object.freeze({ nimblewayApiKey, port });
```

- [ ] **Step 2: Verify it loads the key**

Run:
```bash
node -e "import('./src/config.js').then(m => console.log('port:', m.config.port, 'key length:', m.config.nimblewayApiKey.length))"
```

Expected output:
```
port: 3000 key length: <some number > 0>
```

- [ ] **Step 3: Verify it fails fast when the key is missing**

Run:
```bash
NIMBLEWAY_API_KEY= node -e "import('./src/config.js').catch(e => { console.log('caught:', e.message); process.exit(0); })"
```

Expected output:
```
caught: NIMBLEWAY_API_KEY is not set. Copy .env.example to .env and add your key.
```

- [ ] **Step 4: Commit**

```bash
git add src/config.js
git commit -m "Add config module that loads and validates env vars"
```

---

## Task 3: Create Nimbleway client module

**Files:**
- Create: `src/nimbleway.js`

This module is pure I/O. It takes options, calls the upstream, and either returns parsed JSON or throws a typed error. It has no Express knowledge.

- [ ] **Step 1: Create `src/nimbleway.js`**

```javascript
const NIMBLEWAY_URL = 'https://sdk.nimbleway.com/v1/search';

export class UpstreamAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpstreamAuthError';
  }
}

export class UpstreamBillingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpstreamBillingError';
  }
}

export class UpstreamRateLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpstreamRateLimitError';
  }
}

export class UpstreamServerError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpstreamServerError';
  }
}

export async function callSearch({ query, maxResults, apiKey }) {
  let response;
  try {
    response = await fetch(NIMBLEWAY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ query, max_results: maxResults }),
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

- [ ] **Step 2: Verify the happy path against the real Nimbleway API**

Run:
```bash
node -e "
import('./src/config.js').then(({ config }) =>
  import('./src/nimbleway.js').then(({ callSearch }) =>
    callSearch({ query: 'nimbleway', maxResults: 2, apiKey: config.nimblewayApiKey })
      .then(r => console.log(JSON.stringify({ total: r.total_results, first: r.results?.[0]?.title }, null, 2)))
  )
)
"
```

Expected: JSON output showing `total` as a number and `first` as a result title string. If this fails with `UpstreamAuthError`, the API key in `.env` is wrong — fix it before continuing.

- [ ] **Step 3: Verify auth error mapping**

Run:
```bash
node -e "
import('./src/nimbleway.js').then(({ callSearch, UpstreamAuthError }) =>
  callSearch({ query: 'test', maxResults: 1, apiKey: 'definitely-not-a-real-key' })
    .catch(e => console.log(e.constructor.name, '|', e.message.slice(0, 80)))
)
"
```

Expected: First token is `UpstreamAuthError` (or `UpstreamServerError` if Nimbleway returns a different non-401 status for a bogus key — note which and adjust the route handler accordingly in Task 4).

- [ ] **Step 4: Commit**

```bash
git add src/nimbleway.js
git commit -m "Add Nimbleway client with typed error classes"
```

---

## Task 4: Create the search route

**Files:**
- Create: `src/routes/search.js`

- [ ] **Step 1: Create `src/routes/search.js`**

```javascript
import express from 'express';
import { config } from '../config.js';
import {
  callSearch,
  UpstreamAuthError,
  UpstreamBillingError,
  UpstreamRateLimitError,
  UpstreamServerError,
} from '../nimbleway.js';

const router = express.Router();

function normalizeResults(upstream) {
  return {
    answer: upstream.answer ?? null,
    total_results: upstream.total_results ?? 0,
    request_id: upstream.request_id ?? null,
    results: (upstream.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.description,
    })),
  };
}

function clampMaxResults(value) {
  if (value === undefined || value === null) return 5;
  const n = Number(value);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(20, Math.floor(n)));
}

router.post('/search', async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    return res.status(400).json({ error: 'query required' });
  }
  const maxResults = clampMaxResults(req.body?.max_results);

  try {
    const upstream = await callSearch({
      query,
      maxResults,
      apiKey: config.nimblewayApiKey,
    });
    return res.status(200).json(normalizeResults(upstream));
  } catch (err) {
    if (err instanceof UpstreamAuthError) {
      return res.status(401).json({ error: 'upstream auth failed' });
    }
    if (err instanceof UpstreamBillingError) {
      return res.status(402).json({ error: 'upstream billing issue' });
    }
    if (err instanceof UpstreamRateLimitError) {
      return res.status(429).json({ error: 'upstream rate limit' });
    }
    if (err instanceof UpstreamServerError) {
      return res.status(502).json({ error: 'upstream failure', detail: err.message });
    }
    return res.status(500).json({ error: 'internal error', detail: err.message });
  }
});

export default router;
```

- [ ] **Step 2: Commit**

```bash
git add src/routes/search.js
git commit -m "Add /search route with input validation and error mapping"
```

---

## Task 5: Wire up the Express server

**Files:**
- Create: `src/server.js`

- [ ] **Step 1: Create `src/server.js`**

```javascript
import express from 'express';
import { config } from './config.js';
import searchRouter from './routes/search.js';

const app = express();
app.use(express.json());
app.use(searchRouter);

app.get('/health', (_req, res) => res.json({ ok: true }));

app.listen(config.port, () => {
  console.log(`Listening on http://localhost:${config.port}`);
});
```

- [ ] **Step 2: Start the server in the background**

Run:
```bash
npm start &
sleep 1
```

Expected: log line `Listening on http://localhost:3000`.

- [ ] **Step 3: Verify the health endpoint**

Run:
```bash
curl -s http://localhost:3000/health
```

Expected: `{"ok":true}`

- [ ] **Step 4: Verify the happy path through `/search`**

Run:
```bash
curl -s -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog logo","max_results":3}' | head -c 1000
```

Expected: a JSON object with `results` array containing objects shaped `{ title, url, snippet }`, plus `total_results`, `request_id`, and `answer`.

- [ ] **Step 5: Verify the missing-query error**

Run:
```bash
curl -s -o /tmp/body -w '%{http_code}\n' -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{}'
cat /tmp/body
```

Expected:
```
400
{"error":"query required"}
```

- [ ] **Step 6: Verify the empty-query error**

Run:
```bash
curl -s -o /tmp/body -w '%{http_code}\n' -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"   "}'
cat /tmp/body
```

Expected:
```
400
{"error":"query required"}
```

- [ ] **Step 7: Stop the background server**

Run:
```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 8: Commit**

```bash
git add src/server.js
git commit -m "Wire up Express server with /search and /health routes"
```

---

## Task 6: Add README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create `README.md`**

```markdown
# hackathon26 — Nimbleway Search Proxy

Small Node.js backend that proxies a search query to the Nimbleway Search API
and returns normalized web results.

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
  -d '{"query":"datadog logo","max_results":5}'
```

Response shape:

```json
{
  "answer": null,
  "total_results": 5,
  "request_id": "...",
  "results": [
    { "title": "...", "url": "...", "snippet": "..." }
  ]
}
```

## Notes

- Image search is not supported — Nimbleway's search returns web pages, not
  images. An "icon" / "logo" query returns pages *about* the icon.
- No authentication on the proxy. Intended for localhost only.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "Add README with setup and usage instructions"
```

---

## Final verification

- [ ] **Run the server one more time and exercise the happy path**

```bash
npm start &
sleep 1
curl -s -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"nimbleway","max_results":2}' | head -c 800
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

Expected: normalized JSON with at least one result whose `snippet` is a non-empty string. If yes, the project is done.
