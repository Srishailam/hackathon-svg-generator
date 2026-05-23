import 'dotenv/config';

const nimblewayApiKey = process.env.NIMBLEWAY_API_KEY;
const port = Number(process.env.PORT) || 3000;

if (!nimblewayApiKey) {
  throw new Error(
    'NIMBLEWAY_API_KEY is not set. Copy .env.example to .env and add your key.',
  );
}

export const config = Object.freeze({ nimblewayApiKey, port });
