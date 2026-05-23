const SVG_BLOCK_RE = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
const HIDDEN_STYLE_RE = /style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden)/i;
const ZERO_DIM_RE = /\b(?:width|height)\s*=\s*["']\s*0+\s*["']/i;

function isUsable(svgBlock) {
  if (HIDDEN_STYLE_RE.test(svgBlock)) return false;
  if (ZERO_DIM_RE.test(svgBlock)) return false;
  const innerOpenIdx = svgBlock.indexOf('>');
  const inner = svgBlock.slice(innerOpenIdx + 1, -'</svg>'.length).trim();
  if (inner.length < 40) return false;
  return true;
}

export function extractSvg(html) {
  if (typeof html !== 'string' || html.length === 0) return null;
  const matches = html.match(SVG_BLOCK_RE);
  if (!matches) return null;
  for (const block of matches) {
    if (isUsable(block)) return block;
  }
  return null;
}

export function svgQuotesToSingle(svg) {
  if (typeof svg !== 'string') return svg;
  return svg.replace(/(\s)([\w:-]+)\s*=\s*"([^"]*)"/g, "$1$2='$3'");
}
