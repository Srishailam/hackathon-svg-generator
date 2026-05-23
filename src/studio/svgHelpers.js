export function cleanSVGResponse(text) {
  if (!text) return '';
  return text
    .replace(/```svg/g, '')
    .replace(/```xml/g, '')
    .replace(/```/g, '')
    .trim();
}

export function extractSVG(code) {
  if (!code) return '';
  return code
    .replace(/\/\/ Code for Module \d+/gi, '')
    .replace(/\/\/ End of Code for Module \d+/gi, '')
    .replace(/<svg[^>]*>/gi, '')
    .replace(/<\/svg>/gi, '')
    .trim();
}

const MODULE_MARKER_RE = /\/\/ (?:Code for|End of Code for|end of Code for) Module \d+/gi;
const COMPLETE_SVG_RE = /<svg\b[\s\S]*?<\/svg>/i;

// If a module's code is just a single complete <svg>...</svg> (after stripping
// the Module-N markers), return that block. Used to detect Web Search injections
// and AI responses that already produced a self-contained SVG.
function moduleAsCompleteSvg(code) {
  if (!code) return null;
  const stripped = code.replace(MODULE_MARKER_RE, '').trim();
  const match = stripped.match(COMPLETE_SVG_RE);
  if (!match) return null;
  if (match[0].trim() !== stripped) return null;
  return match[0];
}

export function buildFinalSVG(modules) {
  if (modules.length === 1) {
    const complete = moduleAsCompleteSvg(modules[0].code);
    if (complete) return complete;
  }

  const svgContent = modules.map((m) => extractSVG(m.code || '')).join('\n');
  return `
<svg
  xmlns="http://www.w3.org/2000/svg"
  width="600"
  height="400"
  viewBox="0 0 600 400"
>
${svgContent}
</svg>
`.trim();
}
