import express from 'express';
import { uuidv7 } from 'uuidv7';
import { getDb, getTime } from '../db.js';
import { getOpenAi, OpenAiUnavailableError } from '../openaiClient.js';
import { getGemini, GeminiUnavailableError } from '../geminiClient.js';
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

function handleProviderError(res, err, provider) {
  if (err instanceof OpenAiUnavailableError) {
    return res.status(503).json({ reply: 'OpenAI is not configured' });
  }
  if (err instanceof GeminiUnavailableError) {
    return res.status(503).json({ reply: 'Gemini is not configured' });
  }
  console.error(err);
  const label = provider === 'gemini' ? 'Gemini' : 'OpenAI';
  return res.status(500).json({ reply: `Error from ${label} API: ` + err.message });
}

async function callMainPromptModel({ provider, promptText }) {
  if (provider === 'gemini') {
    const ai = getGemini();
    const r = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: promptText,
      config: { systemInstruction: MAIN_PROMPT_SYSTEM, temperature: 0 },
    });
    return r.text;
  }
  const openai = getOpenAi();
  const r = await openai.chat.completions.create({
    model: 'gpt-4.1-mini',
    messages: [
      { role: 'system', content: MAIN_PROMPT_SYSTEM },
      { role: 'user', content: promptText },
    ],
    temperature: 0,
  });
  return r.choices[0].message.content;
}

async function callDebugPromptModel({ provider, debugPromptText }) {
  if (provider === 'gemini') {
    const ai = getGemini();
    const r = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: debugPromptText,
      config: { systemInstruction: DEBUG_PROMPT_SYSTEM, temperature: 0 },
    });
    return r.text;
  }
  const openai = getOpenAi();
  const r = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: DEBUG_PROMPT_SYSTEM },
      { role: 'user', content: debugPromptText },
    ],
    temperature: 0,
  });
  return r.choices[0].message.content;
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
  const { message, user_name, session_id, provider } = req.body;
  if (!message) return res.status(400).json({ reply: 'No prompt provided.' });

  try {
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

    const rawResponse = await callMainPromptModel({ provider, promptText });
    const apiResponse = cleanSVGResponse(rawResponse);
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
    return handleProviderError(res, err, provider);
  }
});

// ---------- /debugPrompt ----------
router.post('/debugPrompt', async (req, res) => {
  const { message, user_name, debug_session_id, provider } = req.body;
  if (!message) return res.status(400).json({ reply: 'No prompt provided.' });

  try {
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

    const apiResponse = await callDebugPromptModel({ provider, debugPromptText });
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
    return handleProviderError(res, err, provider);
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

  const db = await getDb();
  try {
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

// ---------- /mainPrompts/inject ----------
// Manually inject a Web Search click as if it were a successful Main Prompt:
//   - mainPrompts gets a row (prompt -> api_response)
//   - containers gets a module row so /debugPrompt's full-context query sees it
//   - debugContainers gets the same row so /generateDebugFullCode can rebuild it
router.post('/mainPrompts/inject', async (req, res) => {
  const { session_id, user_name, query, svg } = req.body;
  if (!query || !svg) {
    return res.status(400).json({ error: 'query and svg required' });
  }
  try {
    const db = await getDb();
    const time = getTime();
    const frontend_id = uuidv7();
    const moduleName = `Web Search: ${query}`;
    const requirements = JSON.stringify([`Display the ${query} icon`]);
    // Store SVG markup wrapped with the module markers so debugParseModules
    // can later round-trip it through the same regex format the AI uses.
    const wrappedCode = `// Code for Module 1\n${svg}\n// End of Code for Module 1`;

    const promptInsert = await db.run(
      `INSERT INTO mainPrompts (mainPrompt, api_response, time, user_name, session_id) VALUES (?, ?, ?, ?, ?)`,
      [query, svg, time, user_name || null, session_id || null],
    );

    await db.run(
      `INSERT INTO containers (frontend_id, name, requirements, code, time, last_updated, user_name, session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [frontend_id, moduleName, requirements, wrappedCode, time, time, user_name || null, session_id || null],
    );

    await db.run(
      `INSERT INTO debugContainers (frontend_id, name, requirements, code, time, last_updated, user_name, debug_session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [frontend_id, moduleName, requirements, wrappedCode, time, time, user_name || null, session_id || null],
    );

    res.json({ prompt_id: promptInsert.lastID, frontend_id, status: 'ok' });
  } catch (err) {
    console.error('Insert mainPrompts (inject) error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------- /webSVGs ----------
router.post('/webSVGs', async (req, res) => {
  const { session_id, search_id, query, timestamp, svgs } = req.body;
  if (!Array.isArray(svgs)) {
    return res.status(400).json({ error: 'svgs must be an array' });
  }
  const ts = timestamp || getTime();
  const [s1, s2, s3, s4, s5] = [0, 1, 2, 3, 4].map((i) => svgs[i] ?? null);

  try {
    const db = await getDb();
    const result = await db.run(
      `INSERT INTO webSVGs (session_id, search_id, query, timestamp, svg1, svg2, svg3, svg4, svg5)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [session_id || null, search_id || null, query || null, ts, s1, s2, s3, s4, s5],
    );
    res.json({ id: result.lastID, status: 'ok' });
  } catch (err) {
    console.error('Insert webSVGs error:', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
