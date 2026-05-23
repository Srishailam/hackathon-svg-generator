import { callSearch, callExtract } from './nimbleway.js';
import { searchIcons, fetchSvg } from './iconify.js';
import { extractSvg } from './svgExtractor.js';

const PRIORITY_HOSTS = [
  'svgrepo.com',
  'simpleicons.org',
  'iconbuddy.com',
  'brandfetch.com',
];
const MAX_EXTRACT_ATTEMPTS = 3;
const MAX_RESULTS = 5;

function isPlausibleIconUrl(url, queryToken) {
  const lower = url.toLowerCase();
  if (lower.endsWith('.svg')) return true;
  if (PRIORITY_HOSTS.some((host) => lower.includes(host))) return true;
  if (/\b(logo|icon|svg)\b/.test(lower)) return true;
  if (queryToken && lower.includes(queryToken)) return true;
  return false;
}

function pickCandidateUrls(results, queryToken) {
  const urls = (results ?? [])
    .map((r) => r.url)
    .filter((u) => typeof u === 'string')
    .filter((u) => isPlausibleIconUrl(u, queryToken));
  const scored = urls.map((url) => {
    let score = 0;
    if (url.toLowerCase().endsWith('.svg')) score += 10;
    for (let i = 0; i < PRIORITY_HOSTS.length; i++) {
      if (url.includes(PRIORITY_HOSTS[i])) {
        score += 5 - i;
        break;
      }
    }
    return { url, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_EXTRACT_ATTEMPTS).map((s) => s.url);
}

async function tryNimbleway({ query, apiKey }) {
  try {
    const searchResp = await callSearch({ query: `${query} logo svg`, maxResults: 5, apiKey });
    const queryToken = query.toLowerCase().split(/\s+/)[0];
    const candidates = pickCandidateUrls(searchResp?.results, queryToken);
    const settled = await Promise.allSettled(
      candidates.map((url) => callExtract({ url, apiKey })),
    );
    const results = [];
    for (let i = 0; i < settled.length; i++) {
      const url = candidates[i];
      const outcome = settled[i];
      if (outcome.status !== 'fulfilled') {
        const err = outcome.reason;
        console.log(`[resolver] extract failed for ${url}: ${err?.name} ${String(err?.message).slice(0, 100)}`);
        continue;
      }
      const html = outcome.value?.data?.html ?? '';
      const svg = extractSvg(html);
      if (svg) {
        results.push({ source: 'nimbleway', source_url: url, iconify_name: null, svg });
      }
    }
    return { results, error: null };
  } catch (err) {
    console.log(`[resolver] nimbleway search failed: ${err.name} ${err.message.slice(0, 100)}`);
    return { results: [], error: err };
  }
}

async function tryIconify(query) {
  const icons = await searchIcons(query);
  if (icons.length === 0) return [];
  const fetched = await Promise.all(
    icons.slice(0, MAX_RESULTS).map((name) => fetchSvg(name).then((r) => ({ name, r }))),
  );
  return fetched
    .filter(({ r }) => r !== null)
    .map(({ name, r }) => ({
      source: 'iconify',
      source_url: r.url,
      iconify_name: name,
      svg: r.svg,
    }));
}

export async function resolveIcon({ query, apiKey }) {
  const [nimblewayOutcome, iconifyResults] = await Promise.all([
    tryNimbleway({ query, apiKey }),
    tryIconify(query),
  ]);

  const merged = [...nimblewayOutcome.results, ...iconifyResults];
  const seen = new Set();
  const deduped = [];
  for (const item of merged) {
    if (seen.has(item.svg)) continue;
    seen.add(item.svg);
    deduped.push(item);
    if (deduped.length === MAX_RESULTS) break;
  }

  return { results: deduped, nimblewayError: nimblewayOutcome.error };
}
