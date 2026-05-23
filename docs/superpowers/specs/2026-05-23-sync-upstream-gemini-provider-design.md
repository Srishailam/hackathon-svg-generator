# Sync Upstream — Gemini Provider Selector

**Date:** 2026-05-23
**Status:** Approved
**Supersedes (partial):** none

## What upstream changed

Comparing `lupitavsqf/Datadog` HEAD against our vendored copy:

- **`index.html` (+8 lines):** A `<select id="providerSelect">` at the start of the AI bar with two options: `openai` and `gemini`. Upstream did **not** wire it into request bodies — purely cosmetic on their side.
- **`server2.js`:** `/mainPrompt` and `/debugPrompt` now accept a `provider` field. When `provider === "gemini"`, they call the Gemini SDK (`@google/genai`, model `gemini-2.5-flash`) instead of OpenAI. No other endpoints changed; no schema changes.

## What we will do

1. **Bring in the dropdown** verbatim into `public/index.html`.
2. **Complete the wiring upstream missed:** the client reads `providerSelect.value` and includes it in `sendMainPrompt` and `sendDebugPrompt` request bodies.
3. **Add Gemini support** in `src/routes/studio.js` for `/mainPrompt` and `/debugPrompt`. Dispatch on `provider`; OpenAI remains the default.
4. **New module `src/geminiClient.js`** mirroring `openaiClient.js` (lazy client, `GeminiUnavailableError`).
5. **Config:** `geminiApiKey` becomes optional (warns instead of throws).
6. **Dependency:** add `@google/genai`.

## Error handling

When `provider === "gemini"` and the key is missing, the route returns **503 `{ reply: "Gemini is not configured" }`** — matching the `OpenAiUnavailableError` pattern. The OpenAI path is unaffected.

## File-level changes

| File | Change |
|------|--------|
| `package.json`, `package-lock.json` | `npm install @google/genai` |
| `.env.example` | Add `GEMINI_API_KEY=your-gemini-key-here` |
| `.env` (local, gitignored) | Add the real key |
| `src/config.js` | Export `geminiApiKey`; warn if missing |
| `src/geminiClient.js` (new) | Lazy `GoogleGenAI` client + `GeminiUnavailableError` |
| `src/routes/studio.js` | `/mainPrompt`, `/debugPrompt` dispatch on `provider`; handle the new error class |
| `public/index.html` | Add `<select id="providerSelect">` block + read its value when posting to `/mainPrompt` / `/debugPrompt` |

## Out of scope

- Token-log table (upstream still writes one; we never ported it).
- Adding Gemini routing to any other endpoint.
- Allowing users to switch providers per-message (the dropdown is session-wide).
