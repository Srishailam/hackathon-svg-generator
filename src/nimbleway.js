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

const NIMBLEWAY_EXTRACT_URL = 'https://sdk.nimbleway.com/v1/extract';

export async function callExtract({ url, apiKey, timeoutMs = 8000 }) {
  let response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new UpstreamServerError(`timed out after ${timeoutMs}ms`);
    }
    throw new UpstreamServerError(`network failure: ${err.message}`);
  } finally {
    clearTimeout(timer);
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
