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

export function buildFinalSVG(modules) {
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
