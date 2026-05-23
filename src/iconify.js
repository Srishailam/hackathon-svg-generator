const ICONIFY_SEARCH_URL = 'https://api.iconify.design/search';
const ICONIFY_ICON_BASE = 'https://api.iconify.design';

export async function searchIcons(query) {
  const url = `${ICONIFY_SEARCH_URL}?query=${encodeURIComponent(query)}&limit=5`;
  try {
    const response = await fetch(url);
    if (!response.ok) return [];
    const json = await response.json();
    return Array.isArray(json?.icons) ? json.icons : [];
  } catch {
    return [];
  }
}

export async function fetchSvg(prefixName) {
  const url = `${ICONIFY_ICON_BASE}/${prefixName}.svg`;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const text = await response.text();
    if (!text.includes('<svg')) return null;
    return { svg: text, url };
  } catch {
    return null;
  }
}
