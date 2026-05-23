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
