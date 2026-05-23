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
