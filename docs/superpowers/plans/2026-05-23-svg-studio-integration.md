# SVG Studio Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the `lupitavsqf/Datadog` SVG-Studio frontend and the 7 backend endpoints its HTML calls into this Express app, and add a `🔎 Web Search` header button that opens a modal of 5 SVGs from our existing `/search` endpoint.

**Architecture:** Single Express server on port 3000. Existing `/search` route untouched. New studio router carries the 7 ported endpoints. SQLite at `./database.sqlite`. UI served statically from `public/`.

**Tech Stack:** Node 18+, Express, dotenv, OpenAI SDK, sqlite3+sqlite, uuidv7. No build step.

**Spec:** [docs/superpowers/specs/2026-05-23-svg-studio-integration-design.md](../specs/2026-05-23-svg-studio-integration-design.md)

**Note on testing:** Manual verification via `curl`, `node -e`, and (for Task 9) a real browser session. No automated tests, per the spec.

---

## Task 1: Install dependencies and update env/gitignore

**Files:**
- Modify: `package.json`, `package-lock.json` (via npm)
- Modify: `.env.example`
- Modify: `.gitignore`

- [ ] **Step 1: Install runtime deps**

Run:
```bash
npm install openai sqlite3 sqlite uuidv7
```

Expected: `package.json` lists `openai`, `sqlite3`, `sqlite`, `uuidv7` under `dependencies`.

- [ ] **Step 2: Replace `.env.example`**

Overwrite `.env.example` with:
```
NIMBLEWAY_API_KEY=your-key-here
OPENAI_API_KEY=your-openai-key-here
PORT=3000
```

- [ ] **Step 3: Update `.gitignore`**

Append to `.gitignore` (preserve existing entries):
```
database.sqlite
database.sqlite-journal
database.sqlite-wal
database.sqlite-shm
```

- [ ] **Step 4: Verify .env locally has OPENAI_API_KEY**

The execution session should already have a populated `.env` containing `OPENAI_API_KEY=…`. Run:
```bash
node -e "import('dotenv/config').then(() => console.log('has key:', !!process.env.OPENAI_API_KEY, 'length:', (process.env.OPENAI_API_KEY||'').length))"
```

Expected: `has key: true length: <some number > 20>`. If false, prompt the user for the key and write it into `.env`.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .env.example .gitignore
git commit -m "Add deps (openai, sqlite, uuidv7), env+gitignore updates"
```

---

## Task 2: Extend config to expose OpenAI key (optional)

**Files:**
- Modify: `src/config.js`

- [ ] **Step 1: Replace `src/config.js`**

```javascript
import 'dotenv/config';

const nimblewayApiKey = process.env.NIMBLEWAY_API_KEY;
const openaiApiKey = process.env.OPENAI_API_KEY || null;
const port = Number(process.env.PORT) || 3000;

if (!nimblewayApiKey) {
  throw new Error(
    'NIMBLEWAY_API_KEY is not set. Copy .env.example to .env and add your key.',
  );
}

if (!openaiApiKey) {
  console.warn(
    '[config] OPENAI_API_KEY is not set; /mainPrompt and /debugPrompt will return 503.',
  );
}

export const config = Object.freeze({ nimblewayApiKey, openaiApiKey, port });
```

- [ ] **Step 2: Verify**

Run:
```bash
node -e "import('./src/config.js').then(m => console.log('port:', m.config.port, 'nimbleway?', !!m.config.nimblewayApiKey, 'openai?', !!m.config.openaiApiKey))"
```

Expected: `port: 3000 nimbleway? true openai? true`.

- [ ] **Step 3: Commit**

```bash
git add src/config.js
git commit -m "Expose OPENAI_API_KEY in config (optional)"
```

---

## Task 3: Create the SQLite layer

**Files:**
- Create: `src/db.js`

- [ ] **Step 1: Create `src/db.js`**

```javascript
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

let dbPromise = null;

async function init() {
  const db = await open({
    filename: './database.sqlite',
    driver: sqlite3.Database,
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS Sessions (
      session_id TEXT PRIMARY KEY,
      user TEXT,
      mainPrompt TEXT,
      timestamp TEXT
    );

    CREATE TABLE IF NOT EXISTS debugSessions (
      debug_session_id TEXT,
      user_name TEXT,
      debugPrompt TEXT,
      timestamp INTEGER
    );

    CREATE TABLE IF NOT EXISTS mainPrompts (
      prompt_id INTEGER PRIMARY KEY AUTOINCREMENT,
      mainPrompt TEXT NOT NULL,
      api_response TEXT NOT NULL,
      time TEXT,
      user_name TEXT,
      session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS debugPrompts (
      prompt_id INTEGER PRIMARY KEY AUTOINCREMENT,
      debugPrompt TEXT NOT NULL,
      api_response TEXT NOT NULL,
      debug_context TEXT,
      time TEXT,
      user_name TEXT,
      debug_session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS containers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      frontend_id TEXT,
      name TEXT,
      requirements TEXT,
      code TEXT,
      time TEXT,
      last_updated TEXT,
      user_name TEXT,
      session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS debugContainers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      frontend_id TEXT,
      name TEXT,
      requirements TEXT,
      code TEXT,
      time TEXT,
      last_updated TEXT,
      user_name TEXT,
      debug_session_id TEXT
    );
  `);

  return db;
}

export function getDb() {
  if (!dbPromise) dbPromise = init();
  return dbPromise;
}

export function getTime() {
  return new Date().toISOString().replace('T', ' ').split('.')[0];
}
```

- [ ] **Step 2: Verify**

Run:
```bash
node -e "
import('./src/db.js').then(async ({ getDb, getTime }) => {
  const db = await getDb();
  const tables = await db.all(\"SELECT name FROM sqlite_master WHERE type='table' ORDER BY name\");
  console.log('tables:', tables.map(t => t.name).join(','));
  console.log('time:', getTime());
});
"
```

Expected:
```
tables: Sessions,containers,debugContainers,debugPrompts,debugSessions,mainPrompts,sqlite_sequence
time: <YYYY-MM-DD HH:MM:SS>
```

- [ ] **Step 3: Commit**

```bash
git add src/db.js
git commit -m "Add SQLite init with the six tables used by studio endpoints"
```

---

## Task 4: Create studio helpers (svg, parsers, context, OpenAI client)

**Files:**
- Create: `src/openaiClient.js`
- Create: `src/studio/svgHelpers.js`
- Create: `src/studio/moduleParsers.js`
- Create: `src/studio/context.js`

These are pure ports from `server2.js`.

- [ ] **Step 1: Create `src/openaiClient.js`**

```javascript
import OpenAI from 'openai';
import { config } from './config.js';

export class OpenAiUnavailableError extends Error {
  constructor() {
    super('OpenAI is not configured');
    this.name = 'OpenAiUnavailableError';
  }
}

let client = null;

export function getOpenAi() {
  if (!config.openaiApiKey) throw new OpenAiUnavailableError();
  if (!client) client = new OpenAI({ apiKey: config.openaiApiKey });
  return client;
}
```

- [ ] **Step 2: Create `src/studio/svgHelpers.js`**

```javascript
export function cleanSVGResponse(text) {
  if (!text) return '';
  return text
    .replace(/```svg/g, '')
    .replace(/```xml/g, '')
    .replace(/```/g, '')
    .trim();
}

export function extractSVG(code) {
  if (!code) return '';
  return code
    .replace(/\/\/ Code for Module \d+/gi, '')
    .replace(/\/\/ End of Code for Module \d+/gi, '')
    .replace(/<svg[^>]*>/gi, '')
    .replace(/<\/svg>/gi, '')
    .trim();
}

export function buildFinalSVG(modules) {
  const svgContent = modules.map((m) => extractSVG(m.code || '')).join('\n');
  return `
<svg
  xmlns="http://www.w3.org/2000/svg"
  width="600"
  height="400"
  viewBox="0 0 600 400"
>
${svgContent}
</svg>
`.trim();
}
```

- [ ] **Step 3: Create `src/studio/moduleParsers.js`**

```javascript
export function parseModules(apiResponse) {
  const modules = [];
  const regex =
    /Module\s+(\d+):\s*([^\n]+?)\s+Functionalities:\s*([\s\S]*?)\s+Code:\s*([\s\S]*?\/\/\s*End of Code for Module \1)/gi;
  let match;
  while ((match = regex.exec(apiResponse)) !== null) {
    const [, moduleNumber, title, funcRaw, fullCodeBlock] = match;
    const functionalities = funcRaw
      .split('\n')
      .map((f) => f.replace(/^-/, '').trim())
      .filter(Boolean);
    const code = fullCodeBlock.replace(/\r\n/g, '\n');
    modules.push({
      module_number: Number(moduleNumber),
      module_title: title.trim(),
      functionalities,
      code,
    });
  }
  return modules;
}

export function debugParseModules(apiResponse) {
  const modules = [];
  const regex =
    /Module\s+(\d+):\s*([^\n]+?)\s+frontend_id:\s*([^\s]+)\s+Functionalities:\s*([\s\S]*?)\s+Code:\s*((?:\/\/ Code for Module \1[\s\S]*?\/\/ End of Code for Module \1))/gi;
  let match;
  while ((match = regex.exec(apiResponse)) !== null) {
    const [, moduleNumber, title, frontend_id, funcRaw, fullCodeBlock] = match;
    const functionalities = funcRaw
      .split('\n')
      .map((line) => line.replace(/^-/, '').trim())
      .filter(Boolean);
    modules.push({
      module_number: Number(moduleNumber),
      module_title: title.trim(),
      frontend_id: frontend_id.trim() === 'null' ? null : frontend_id.trim(),
      functionalities,
      code: fullCodeBlock.replace(/\r\n/g, '\n'),
    });
  }
  return modules;
}
```

- [ ] **Step 4: Create `src/studio/context.js`**

```javascript
export async function generateFullContext(db) {
  const lastSession = await db.get(
    `SELECT session_id FROM Sessions ORDER BY timestamp DESC LIMIT 1`,
  );
  if (!lastSession) throw new Error('No sessions found');

  const modules = await db.all(
    `
    WITH ranked AS (
      SELECT
        name,
        requirements,
        code,
        frontend_id,
        ROW_NUMBER() OVER (
          PARTITION BY frontend_id
          ORDER BY last_updated DESC
        ) AS rn
      FROM containers
      WHERE session_id = ?
    )
    SELECT * FROM ranked WHERE rn = 1 ORDER BY frontend_id ASC
    `,
    [lastSession.session_id],
  );

  const full_context_string = modules
    .map((m, i) => {
      const moduleNumber = i + 1;
      return `
### Module ${moduleNumber}: ${m.name}
**frontend_id:** ${m.frontend_id}

**Functionalities:**
${m.requirements}

**Code:**
${m.code}
`;
    })
    .join('\n\n');

  return { full_context_string };
}
```

- [ ] **Step 5: Smoke-verify pure helpers**

Run:
```bash
node -e "
import('./src/studio/svgHelpers.js').then(({ cleanSVGResponse, extractSVG, buildFinalSVG }) => {
  console.log('clean:', JSON.stringify(cleanSVGResponse('\`\`\`svg\\n<svg/>\\n\`\`\`')));
  console.log('extract:', JSON.stringify(extractSVG('// Code for Module 1\\n<svg><circle/></svg>\\n// End of Code for Module 1')));
  console.log('build:', buildFinalSVG([{ code: '<circle r=\"5\"/>' }]).slice(0, 120));
});
"
```

Expected:
```
clean: "<svg/>"
extract: "<circle/>"
build: <svg
  xmlns="http://www.w3.org/2000/svg"
  width="600"
  height="400"
  viewBox="0 0 600 400"
>
<circle r="5"/>
</svg>
```

- [ ] **Step 6: Smoke-verify parseModules**

Run:
```bash
node -e "
import('./src/studio/moduleParsers.js').then(({ parseModules }) => {
  const sample = \`Module 1: Shapes
Functionalities:
- Draw a circle
Code:
// Code for Module 1
<circle cx='10' cy='10' r='5'/>
// End of Code for Module 1\`;
  console.log(JSON.stringify(parseModules(sample), null, 2));
});
"
```

Expected: a single-element array, first element has `module_number: 1`, `module_title: \"Shapes\"`, `functionalities: [\"Draw a circle\"]`, and `code` containing `<circle ...>`.

- [ ] **Step 7: Commit**

```bash
git add src/openaiClient.js src/studio/svgHelpers.js src/studio/moduleParsers.js src/studio/context.js
git commit -m "Add studio helpers: SVG, module parsers, full-context, OpenAI client"
```

---

## Task 5: Create the studio router with all 7 endpoints

**Files:**
- Create: `src/routes/studio.js`

This is a near-verbatim port of the corresponding handlers from `server2.js`. Imports are swapped to the new module structure. OpenAI errors map to HTTP 503 when the key is missing, 500 otherwise, with the response body shape `{ reply: "Error from OpenAI API: <message>" }` — exactly what the HTML expects.

- [ ] **Step 1: Create `src/routes/studio.js`**

```javascript
import express from 'express';
import { uuidv7 } from 'uuidv7';
import { getDb, getTime } from '../db.js';
import { getOpenAi, OpenAiUnavailableError } from '../openaiClient.js';
import { cleanSVGResponse, extractSVG, buildFinalSVG } from '../studio/svgHelpers.js';
import { parseModules, debugParseModules } from '../studio/moduleParsers.js';
import { generateFullContext } from '../studio/context.js';

const router = express.Router();

const MAIN_PROMPT_SYSTEM = `
You generate modular SVG XML.

STRICT RULES:

GENERAL:
- Output ONLY modules
- No markdown
- No explanations
- No prose
- No backticks

SVG RULES:
- Generate ONLY SVG XML elements
- Generate ONLY SVG-compatible attributes
- DO NOT generate JavaScript
- DO NOT generate HTML
- DO NOT generate CSS
- DO NOT generate canvas
- DO NOT generate p5.js
- DO NOT generate setup()
- DO NOT generate draw()
- DO NOT generate createCanvas()

IMPORTANT:
- Each module must contain ONLY SVG fragments
- DO NOT include <svg> tags inside modules
- The final renderer will wrap everything in one SVG

FUNCTIONALITIES RULES:
- Functionalities MUST be a list
- Each line MUST start with '- '

FORMAT:

Module 1: Shapes
Functionalities:
- Draw circles
- Draw rectangles
Code:
// Code for Module 1
<circle cx="100" cy="100" r="50" fill="red" />
// End of Code for Module 1

Module 2: Decorations
Functionalities:
- Draw stars
Code:
// Code for Module 2
<polygon points="..." fill="yellow" />
// End of Code for Module 2
`;

const DEBUG_PROMPT_SYSTEM = `
You are generating code and text that will be parsed and received by a SQL data pipeline.

ABSOLUTE RULES:
- Do NOT use markdown, backticks, or explanations.
- Do NOT add text outside modules.
- Output ONLY modules.
- Do NOT use comments.
- Code from all modules will be concatenated, so do NOT repeat setup or shared logic.

FUNCTIONALITIES RULES:
- Functionalities MUST be a list.
- Each functionality MUST be on its own line.
- Each line MUST start with "- " (dash + space).

MODULE FORMAT (must match exactly):

Module N: <module title>
frontend_id: <existing frontend_id or null>
Functionalities:
- functionality
Code:
// Code for Module N
<code>
// End of code for Module N


IMPORTANT:
- N must match the module number.
- The working code should be in between "// Code for Module N" and "// End of code for Module N".
`;

function handleOpenAiError(res, err) {
  if (err instanceof OpenAiUnavailableError) {
    return res.status(503).json({ reply: 'OpenAI is not configured' });
  }
  console.error(err);
  return res.status(500).json({ reply: 'Error from OpenAI API: ' + err.message });
}

// ---------- /sessions ----------
router.post('/sessions', async (req, res) => {
  const { session_id, user_name, mainPrompt, timestamp } = req.body;
  try {
    const db = await getDb();
    await db.run(
      `INSERT INTO Sessions (session_id, user, mainPrompt, timestamp) VALUES (?, ?, ?, ?)`,
      [session_id, user_name || null, mainPrompt || '', timestamp],
    );
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('Insert session error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------- /debugSessions ----------
router.post('/debugSessions', async (req, res) => {
  const { debug_session_id, user_name, debugPrompt, timestamp } = req.body;
  try {
    const db = await getDb();
    await db.run(
      `INSERT INTO debugSessions (debug_session_id, user_name, debugPrompt, timestamp) VALUES (?, ?, ?, ?)`,
      [debug_session_id, user_name || null, debugPrompt || '', timestamp],
    );
    res.json({ success: true, message: 'Debug session saved.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- /mainPrompt ----------
router.post('/mainPrompt', async (req, res) => {
  const { message, user_name, session_id } = req.body;
  if (!message) return res.status(400).json({ reply: 'No prompt provided.' });

  try {
    const openai = getOpenAi();
    const promptText = `
You are a senior software engineer helping a beginner create SVG graphics.

User request:
"${message}"

Generate FULL WORKING SVG ELEMENTS.

Requirements:
- Generate ONLY valid SVG XML
- No JavaScript unless explicitly requested
- No HTML
- No CSS
- No canvas
- No p5.js
- No setup()
- No draw()
- No createCanvas()
- No placeholders
- SVG must render in browser
- SVG viewport is 600x400
`;

    const response = await openai.chat.completions.create({
      model: 'gpt-4.1-mini',
      messages: [
        { role: 'system', content: MAIN_PROMPT_SYSTEM },
        { role: 'user', content: promptText },
      ],
      temperature: 0,
    });

    const apiResponse = cleanSVGResponse(response.choices[0].message.content);
    const time = getTime();
    const last_updated = time;

    const db = await getDb();
    await db.run(
      `INSERT INTO mainPrompts (mainPrompt, api_response, time, user_name, session_id) VALUES (?, ?, ?, ?, ?)`,
      [message, apiResponse, time, user_name, session_id],
    );

    const modules = parseModules(apiResponse);
    for (const m of modules) {
      const frontend_id = uuidv7();
      const cleanedCode = extractSVG(m.code);
      await db.run(
        `INSERT INTO containers (name, requirements, code, time, last_updated, user_name, session_id, frontend_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.module_title,
          JSON.stringify(m.functionalities),
          cleanedCode,
          time,
          last_updated,
          user_name,
          session_id,
          frontend_id,
        ],
      );
      await db.run(
        `INSERT INTO debugContainers (name, requirements, code, time, last_updated, user_name, debug_session_id, frontend_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.module_title,
          JSON.stringify(m.functionalities),
          cleanedCode,
          time,
          last_updated,
          user_name || null,
          session_id,
          frontend_id,
        ],
      );
    }

    res.json({ reply: apiResponse });
  } catch (err) {
    return handleOpenAiError(res, err);
  }
});

// ---------- /debugPrompt ----------
router.post('/debugPrompt', async (req, res) => {
  const { message, user_name, debug_session_id } = req.body;
  if (!message) return res.status(400).json({ reply: 'No prompt provided.' });

  try {
    const openai = getOpenAi();
    const db = await getDb();
    const time = getTime();

    const insertResult = await db.run(
      `INSERT INTO debugPrompts (debugPrompt, api_response, time, user_name, debug_session_id) VALUES (?, ?, ?, ?, ?)`,
      [message, '', time, user_name || null, debug_session_id],
    );
    const debugPromptId = insertResult.lastID;

    const { full_context_string } = await generateFullContext(db);
    const debugPromptText = `
You are a senior software engineer helping a beginner modify or debug SVGs.
This is the user document: "${full_context_string}"
This is the user concern: "${message}".
Add only the modules that are necessary, or update the ones that need to be updated. When updating existing modules, make sure to not delete any other functions necessary for other modules.
Keep the format of the modules the same, and keep frontend_ids the same, null if the module is new.
`;

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: DEBUG_PROMPT_SYSTEM },
        { role: 'user', content: debugPromptText },
      ],
      temperature: 0,
    });

    const apiResponse = response.choices[0].message.content;
    const last_updated = time;

    await db.run(
      `UPDATE debugPrompts SET debug_context = ?, api_response = ? WHERE prompt_id = ?`,
      [full_context_string, apiResponse, debugPromptId],
    );

    const modules = debugParseModules(apiResponse);
    for (const m of modules) {
      let frontend_id = m.frontend_id;
      if (!frontend_id || frontend_id === 'null') frontend_id = uuidv7();

      const result = await db.run(
        `INSERT INTO debugContainers (name, requirements, code, time, last_updated, user_name, debug_session_id, frontend_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.module_title,
          JSON.stringify(m.functionalities),
          m.code,
          time,
          last_updated,
          user_name || null,
          debug_session_id,
          frontend_id,
        ],
      );
      m.id = result.lastID;
      m.frontend_id = frontend_id;
    }

    res.json({ reply: apiResponse, modules });
  } catch (err) {
    return handleOpenAiError(res, err);
  }
});

// ---------- /containers/updateOrInsertByFrontendID ----------
router.post('/containers/updateOrInsertByFrontendID', async (req, res) => {
  const { frontend_id, name, requirements, code, session_id, user_name } = req.body;
  if (!frontend_id) return res.status(400).json({ error: 'frontend_id required' });

  const now = getTime();
  const normalizedRequirements = Array.isArray(requirements)
    ? JSON.stringify(requirements)
    : requirements ?? '[]';

  try {
    const db = await getDb();
    await db.run('BEGIN');

    const existing = await db.get(
      `SELECT id FROM containers WHERE frontend_id = ? AND session_id = ? LIMIT 1`,
      [frontend_id, session_id],
    );

    if (existing) {
      await db.run(
        `UPDATE containers SET name = ?, requirements = ?, code = ?, last_updated = ?, user_name = ?
         WHERE frontend_id = ? AND session_id = ?`,
        [name, normalizedRequirements, code, now, user_name, frontend_id, session_id],
      );
    } else {
      await db.run(
        `INSERT INTO containers (frontend_id, name, requirements, code, session_id, last_updated, user_name, time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [frontend_id, name, normalizedRequirements, code, session_id, now, user_name, now],
      );
    }

    const debugExisting = await db.get(
      `SELECT id FROM debugContainers WHERE frontend_id = ? AND debug_session_id = ? LIMIT 1`,
      [frontend_id, session_id],
    );

    if (debugExisting) {
      await db.run(
        `UPDATE debugContainers SET name = ?, requirements = ?, code = ?, last_updated = ?, user_name = ?
         WHERE frontend_id = ? AND debug_session_id = ?`,
        [name, normalizedRequirements, code, now, user_name, frontend_id, session_id],
      );
    } else {
      await db.run(
        `INSERT INTO debugContainers (frontend_id, name, requirements, code, debug_session_id, last_updated, user_name, time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [frontend_id, name, normalizedRequirements, code, session_id, now, user_name, now],
      );
    }

    await db.run('COMMIT');
    res.json({ success: true, last_updated: now });
  } catch (err) {
    try {
      const db = await getDb();
      await db.run('ROLLBACK');
    } catch {}
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ---------- /generateFullCode ----------
router.get('/generateFullCode', async (req, res) => {
  try {
    const db = await getDb();
    const lastSession = await db.get(
      `SELECT session_id FROM Sessions ORDER BY timestamp DESC LIMIT 1`,
    );
    if (!lastSession) return res.status(404).json({ error: 'No sessions found' });

    const modules = await db.all(
      `
      WITH ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY frontend_id ORDER BY last_updated DESC) AS rn
        FROM containers
        WHERE session_id = ?
      )
      SELECT * FROM ranked WHERE rn = 1 ORDER BY frontend_id ASC
      `,
      [lastSession.session_id],
    );
    const fullSVG = buildFinalSVG(modules);
    res.json({ session_id: lastSession.session_id, modules, full_code_string: fullSVG });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- /generateDebugFullCode ----------
router.get('/generateDebugFullCode', async (req, res) => {
  try {
    const db = await getDb();
    const lastDebugSession = await db.get(
      `SELECT debug_session_id FROM debugSessions ORDER BY timestamp DESC LIMIT 1`,
    );
    const lastSession = await db.get(
      `SELECT session_id FROM Sessions ORDER BY timestamp DESC LIMIT 1`,
    );
    if (!lastDebugSession && !lastSession) return res.status(404).json({ error: 'No sessions found' });

    const validSessionIds = [];
    if (lastDebugSession) validSessionIds.push(lastDebugSession.debug_session_id);
    if (lastSession) validSessionIds.push(lastSession.session_id);

    const modules = await db.all(
      `
      WITH ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY frontend_id ORDER BY last_updated DESC) AS rn
        FROM debugContainers
        WHERE debug_session_id IN (${validSessionIds.map(() => '?').join(',')})
      )
      SELECT * FROM ranked WHERE rn = 1 ORDER BY frontend_id ASC
      `,
      validSessionIds,
    );

    const fullSVG = buildFinalSVG(modules);
    res.json({
      latest_debug_session_id: lastDebugSession?.debug_session_id || null,
      latest_session_id: lastSession?.session_id || null,
      modules,
      debug_full_code_string: fullSVG,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
```

- [ ] **Step 2: Smoke-import the router**

Run:
```bash
node -e "import('./src/routes/studio.js').then(m => console.log('default export type:', typeof m.default, 'has stack:', typeof m.default.stack))"
```

Expected: `default export type: function has stack: object` (Express routers are functions with a `.stack` of layers).

- [ ] **Step 3: Commit**

```bash
git add src/routes/studio.js
git commit -m "Add studio router with the 7 ported endpoints"
```

---

## Task 6: Wire the studio router and static UI into `server.js`

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Replace `src/server.js`**

```javascript
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import searchRouter from './routes/search.js';
import studioRouter from './routes/studio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(searchRouter);
app.use(studioRouter);
app.use(express.static(publicDir));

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

Expected: log line `Listening on http://localhost:3000`. (If you see `[config] OPENAI_API_KEY is not set; …`, ensure `.env` has the key and restart.)

- [ ] **Step 3: Verify `/health` still works**

Run:
```bash
curl -s http://localhost:3000/health
```

Expected: `{"ok":true}`.

- [ ] **Step 4: Verify `/sessions` now works**

Run:
```bash
curl -s -X POST http://localhost:3000/sessions \
  -H 'Content-Type: application/json' \
  -d '{"session_id":"smoke_1","user_name":"smoke","mainPrompt":"","timestamp":"2026-05-23T00:00:00Z"}'
```

Expected: `{"status":"ok"}`.

- [ ] **Step 5: Verify `/search` still works**

Run:
```bash
curl -s -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog"}' | node -e "
let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const j=JSON.parse(d);console.log('count:',j.count,'first source:',j.results?.[0]?.source);});
"
```

Expected: `count: <1..5> first source: <nimbleway|iconify>`.

- [ ] **Step 6: Stop the background server**

Run:
```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 7: Commit**

```bash
git add src/server.js
git commit -m "Mount studio router and serve public/ statically"
```

---

## Task 7: Copy SVG Studio HTML into `public/`

**Files:**
- Create: `public/index.html`

- [ ] **Step 1: Create the `public/` directory and fetch the HTML**

The upstream HTML is large (~1000 lines) and we want it byte-for-byte. Download it directly:

Run:
```bash
mkdir -p public
curl -fsSL https://raw.githubusercontent.com/lupitavsqf/Datadog/main/index.html -o public/index.html
```

Expected: `public/index.html` exists.

- [ ] **Step 2: Sanity-check the file**

Run:
```bash
test -s public/index.html && head -5 public/index.html && echo '---' && wc -l public/index.html
```

Expected: first lines include `<!DOCTYPE html>`; line count is several hundred.

- [ ] **Step 3: Start the server and load the HTML**

Run:
```bash
npm start &
sleep 1
curl -s -o /dev/null -w 'status=%{http_code} type=%{content_type}\n' http://localhost:3000/
```

Expected: `status=200 type=text/html; charset=UTF-8`.

- [ ] **Step 4: Stop the server**

Run:
```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 5: Commit**

```bash
git add public/index.html
git commit -m "Vendor SVG Studio index.html from lupitavsqf/Datadog"
```

---

## Task 8: Add the Web Search button + modal + JS to `index.html`

**Files:**
- Modify: `public/index.html`

Three targeted edits inside the existing file: header button, modal HTML, and inline JS. Each edit uses Edit's exact-string-match contract.

- [ ] **Step 1: Add the header button**

Use Edit. Replace the existing line in the header actions:

`old_string`:
```
    <button class="btn" id="btn-debug-toggle" title="Toggle debug panel">⚙ Debug</button>
```
`new_string`:
```
    <button class="btn" id="btn-debug-toggle" title="Toggle debug panel">⚙ Debug</button>
    <button class="btn" id="btn-web-search" title="Find an SVG icon from the web">🔎 Web Search</button>
```

- [ ] **Step 2: Add the Web Search modal**

Find the existing toast div (it directly follows the close of the name modal). Replace this exact block:

`old_string`:
```
<!-- ── TOAST ── -->
<div class="toast" id="toast"></div>
```
`new_string`:
```
<!-- ── WEB SEARCH MODAL ── -->
<div class="modal-overlay hidden" id="webSearchModal">
  <div class="modal-box" style="width: 680px">
    <div class="modal-logo"><div class="modal-logo-dot"></div>Web Search · SVG</div>
    <div class="modal-label">Query</div>
    <div style="display:flex; gap:8px">
      <input class="modal-input" id="webSearchInput" placeholder="e.g. datadog, github, react" autocomplete="off" spellcheck="false" />
      <button class="modal-submit" id="webSearchBtn" style="width:auto; padding:10px 20px">Search</button>
    </div>
    <div id="webSearchStatus" style="font-size:11px; color:var(--muted); min-height:14px"></div>
    <div id="webSearchGrid" style="display:grid; grid-template-columns:repeat(5, 1fr); gap:10px; min-height:120px"></div>
    <button class="snippet-btn" id="webSearchClose" style="align-self:flex-end">Close</button>
  </div>
</div>

<!-- ── TOAST ── -->
<div class="toast" id="toast"></div>
```

- [ ] **Step 3: Add the Web Search JS**

The inline `<script>` ends with `compileAndRender();` followed by `</script>`. Insert the new logic right before the closing `</script>`.

`old_string`:
```
editor.value = DEFAULT_CODE;
updateLineNumbers();
compileAndRender();
</script>
```
`new_string`:
```
editor.value = DEFAULT_CODE;
updateLineNumbers();
compileAndRender();

// ── WEB SEARCH ───────────────────────────────────────────────────────────────
const webSearchModal  = document.getElementById('webSearchModal');
const webSearchInput  = document.getElementById('webSearchInput');
const webSearchBtn    = document.getElementById('webSearchBtn');
const webSearchStatus = document.getElementById('webSearchStatus');
const webSearchGrid   = document.getElementById('webSearchGrid');
const webSearchClose  = document.getElementById('webSearchClose');

function openWebSearch() {
  webSearchModal.classList.remove('hidden');
  webSearchStatus.textContent = '';
  webSearchGrid.innerHTML = '';
  setTimeout(() => webSearchInput.focus(), 30);
}
function closeWebSearch() {
  webSearchModal.classList.add('hidden');
}

document.getElementById('btn-web-search').addEventListener('click', openWebSearch);
webSearchClose.addEventListener('click', closeWebSearch);
webSearchModal.addEventListener('click', (e) => {
  if (e.target === webSearchModal) closeWebSearch();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !webSearchModal.classList.contains('hidden')) closeWebSearch();
});

function renderWebSearchTile(item) {
  const tile = document.createElement('div');
  tile.style.cssText =
    'border:1px solid var(--border); border-radius:8px; background:#fff; ' +
    'padding:8px; cursor:pointer; display:flex; flex-direction:column; gap:6px; ' +
    'align-items:center; transition:border-color .15s;';
  tile.addEventListener('mouseenter', () => { tile.style.borderColor = 'var(--accent)'; });
  tile.addEventListener('mouseleave', () => { tile.style.borderColor = 'var(--border)'; });

  const box = document.createElement('div');
  box.style.cssText = 'width:90px; height:90px; display:flex; align-items:center; justify-content:center; overflow:hidden;';
  box.innerHTML = item.svg;
  const innerSvg = box.querySelector('svg');
  if (innerSvg) {
    innerSvg.setAttribute('width', '90');
    innerSvg.setAttribute('height', '90');
    innerSvg.style.maxWidth = '100%';
    innerSvg.style.maxHeight = '100%';
  }

  const label = document.createElement('small');
  label.style.cssText = 'font-size:9px; color:var(--muted); text-align:center; line-height:1.2; word-break:break-all;';
  label.textContent = item.iconify_name ? `${item.source} · ${item.iconify_name}` : item.source;

  tile.appendChild(box);
  tile.appendChild(label);

  tile.addEventListener('click', () => {
    editor.value = item.svg;
    updateLineNumbers();
    compileAndRender();
    closeWebSearch();
    showToast(`✓ Loaded ${item.iconify_name || item.source} SVG`);
  });

  return tile;
}

async function runWebSearch() {
  const q = webSearchInput.value.trim();
  if (!q) { webSearchInput.focus(); return; }
  webSearchBtn.disabled = true;
  webSearchBtn.textContent = 'Searching…';
  webSearchStatus.textContent = `Searching for "${q}"…`;
  webSearchGrid.innerHTML = '';

  try {
    const res = await fetch('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q }),
    });
    if (res.status === 404) {
      webSearchStatus.textContent = 'No icon found';
      return;
    }
    if (!res.ok) {
      const body = await res.text();
      webSearchStatus.textContent = `Error ${res.status}: ${body.slice(0, 120)}`;
      return;
    }
    const data = await res.json();
    webSearchStatus.textContent = `Found ${data.count} result${data.count === 1 ? '' : 's'}`;
    for (const item of (data.results || [])) {
      webSearchGrid.appendChild(renderWebSearchTile(item));
    }
  } catch (err) {
    webSearchStatus.textContent = `Request failed: ${err.message}`;
  } finally {
    webSearchBtn.disabled = false;
    webSearchBtn.textContent = 'Search';
  }
}

webSearchBtn.addEventListener('click', runWebSearch);
webSearchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') runWebSearch(); });
</script>
```

- [ ] **Step 4: Start the server, sanity-check the DOM additions**

Run:
```bash
npm start &
sleep 1
curl -s http://localhost:3000/ > /tmp/index.html
grep -c 'btn-web-search' /tmp/index.html
grep -c 'webSearchModal' /tmp/index.html
grep -c 'runWebSearch' /tmp/index.html
```

Expected: each `grep -c` prints a positive number (likely `1`, `1`, `1`).

- [ ] **Step 5: Stop the server**

Run:
```bash
kill %1 2>/dev/null || pkill -f "node src/server.js"
```

- [ ] **Step 6: Commit**

```bash
git add public/index.html
git commit -m "Add Web Search header button, modal, and client logic to index.html"
```

---

## Task 9: Final browser verification

**Files:** none

This task is hands-on: open the app in a real browser and exercise the key flows. We can't fully script this from the terminal — the goal is to confirm the UI works.

- [ ] **Step 1: Start the server**

Run:
```bash
npm start
```

Leave it running. Server logs `Listening on http://localhost:3000`.

- [ ] **Step 2: Open the app**

Open `http://localhost:3000/` in a browser. Expected:
- Name modal appears
- Type any name (e.g. `tester`), click `Start Session →`
- Main UI loads, editor shows the default orbit SVG, preview renders it
- Toast shows `👋 Welcome, tester!`

- [ ] **Step 3: Exercise Web Search — happy path**

Click `🔎 Web Search` in the header.
- Modal appears
- Type `datadog`, press Enter
- Status: `Searching for "datadog"…` then `Found N results` (N between 1 and 5)
- 5 tiles render (white background, SVG icon centered, label underneath)
- Click any tile
- Modal closes
- Editor content is replaced with that tile's SVG
- Preview pane re-renders with the new icon
- Toast: `✓ Loaded <name> SVG`

- [ ] **Step 4: Exercise Web Search — no-match path**

Open the modal again, type `asdfqwerzxcv-not-a-real-brand`, press Enter.
Expected: status `No icon found`, grid stays empty.

- [ ] **Step 5: Exercise Main Prompt (OpenAI path)**

In the AI bar, type into `Main Prompt`: `A red circle and a blue square`. Click `Send`.
Expected:
- Button shows spinner, then `✓ Sent`
- Status: `Code ready — click Insert Full Code`
- Click `Insert Full Code`
- Editor populates with composed SVG; preview renders shapes

(If the response is empty or you see `503 OpenAI is not configured`, ensure `.env` has `OPENAI_API_KEY` and the server was restarted.)

- [ ] **Step 6: Stop the server**

Press Ctrl-C in the terminal where `npm start` is running, or:
```bash
pkill -f "node src/server.js"
```

- [ ] **Step 7: Final commit (no code changes; just a placeholder)**

If any prior task left uncommitted tweaks, commit them now:
```bash
git status
# If anything is dirty, commit with an appropriate message.
```

If everything is clean, skip the commit and proceed to the finishing-a-development-branch skill.
