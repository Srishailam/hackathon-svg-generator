import 'dotenv/config';

const nimblewayApiKey = process.env.NIMBLEWAY_API_KEY;
const openaiApiKey = process.env.OPENAI_API_KEY || null;
const geminiApiKey = process.env.GEMINI_API_KEY || null;
const port = Number(process.env.PORT) || 3000;

if (!nimblewayApiKey) {
  throw new Error(
    'NIMBLEWAY_API_KEY is not set. Copy .env.example to .env and add your key.',
  );
}

if (!openaiApiKey) {
  console.warn(
    '[config] OPENAI_API_KEY is not set; provider=openai routes will return 503.',
  );
}

if (!geminiApiKey) {
  console.warn(
    '[config] GEMINI_API_KEY is not set; provider=gemini routes will return 503.',
  );
}

export const config = Object.freeze({ nimblewayApiKey, openaiApiKey, geminiApiKey, port });
