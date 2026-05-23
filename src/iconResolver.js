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
  const searchResp = await callSearch({ query: `${query} logo svg`, maxResults: 5, apiKey });
  const queryToken = query.toLowerCase().split(/\s+/)[0];
  const candidates = pickCandidateUrls(searchResp?.results, queryToken);
  for (const url of candidates) {
    try {
      const extractResp = await callExtract({ url, apiKey });
      const html = extractResp?.data?.html ?? '';
      const svg = extractSvg(html);
      if (svg) {
        return { source: 'nimbleway', source_url: url, iconify_name: null, svg };
      }
    } catch (err) {
      console.log(`[resolver] extract failed for ${url}: ${err.name} ${err.message.slice(0, 100)}`);
    }
  }
  return null;
}

async function tryIconify(query) {
  const icons = await searchIcons(query);
  if (icons.length === 0) return null;
  for (const name of icons) {
    const result = await fetchSvg(name);
    if (result) {
      return {
        source: 'iconify',
        source_url: result.url,
        iconify_name: name,
        svg: result.svg,
      };
    }
  }
  return null;
}

export async function resolveIcon({ query, apiKey }) {
  let nimblewayError = null;
  try {
    const fromNimbleway = await tryNimbleway({ query, apiKey });
    if (fromNimbleway) return { result: fromNimbleway, nimblewayError: null };
  } catch (err) {
    nimblewayError = err;
    console.log(`[resolver] nimbleway path failed: ${err.name} ${err.message.slice(0, 100)}`);
  }

  const fromIconify = await tryIconify(query);
  if (fromIconify) return { result: fromIconify, nimblewayError };

  return { result: null, nimblewayError };
}
