import express from 'express';
import { config } from '../config.js';
import {
  UpstreamAuthError,
  UpstreamBillingError,
  UpstreamRateLimitError,
  UpstreamServerError,
} from '../nimbleway.js';
import { resolveIcon } from '../iconResolver.js';
import { svgQuotesToSingle } from '../svgExtractor.js';

const router = express.Router();

function statusForNimblewayError(err) {
  if (err instanceof UpstreamAuthError) return [401, { error: 'upstream auth failed' }];
  if (err instanceof UpstreamBillingError) return [402, { error: 'upstream billing issue' }];
  if (err instanceof UpstreamRateLimitError) return [429, { error: 'upstream rate limit' }];
  if (err instanceof UpstreamServerError) {
    return [502, { error: 'upstream failure', detail: err.message }];
  }
  return [500, { error: 'internal error', detail: err.message }];
}

router.post('/search', async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    return res.status(400).json({ error: 'query required' });
  }

  let resolution;
  try {
    resolution = await resolveIcon({ query, apiKey: config.nimblewayApiKey });
  } catch (err) {
    return res.status(500).json({ error: 'internal error', detail: err.message });
  }

  const { results, nimblewayError } = resolution;

  if (results.length > 0) {
    const payload = {
      query,
      count: results.length,
      results: results.map((r) => ({
        source: r.source,
        source_url: r.source_url,
        iconify_name: r.iconify_name,
        svg: svgQuotesToSingle(r.svg),
      })),
    };
    return res.status(200).json(payload);
  }

  if (nimblewayError) {
    const [status, body] = statusForNimblewayError(nimblewayError);
    return res.status(status).json(body);
  }

  return res.status(404).json({ error: 'no icon found', query });
});

export default router;
