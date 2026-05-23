import { GoogleGenAI } from '@google/genai';
import { config } from './config.js';

export class GeminiUnavailableError extends Error {
  constructor() {
    super('Gemini is not configured');
    this.name = 'GeminiUnavailableError';
  }
}

let client = null;

export function getGemini() {
  if (!config.geminiApiKey) throw new GeminiUnavailableError();
  if (!client) client = new GoogleGenAI({ apiKey: config.geminiApiKey });
  return client;
}
