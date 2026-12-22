// Keep [label](URL) and [URL label] intact while resolving names in the
// surrounding text. Only absolute web links can become anchors.
const markdown = /\[([^[\]\r\n]+)\]\((https?:\/\/(?:[^\s()[\]<>]|\([^\s()[\]<>]*\))+)\)/;
const wikipedia = /\[(https?:\/\/[^\s[\]<>]+)[ \t]+([^[\]\r\n]+)\]/;
const external = new RegExp('(?<!\\[)(?:' + markdown.source + '|' + wikipedia.source + ')', 'gi');

export function captionParts(raw) {
  const parts = [];
  let start = 0;
  for (const match of raw.matchAll(external)) {
    const href = match[2] || match[3], text = (match[1] || match[4]).trim();
    if (!text) continue;
    try { new URL(href); } catch { continue; }
    if (match.index > start) parts.push({text:raw.slice(start, match.index)});
    parts.push({text, href});
    start = match.index + match[0].length;
  }
  if (start < raw.length) parts.push({text:raw.slice(start)});
  return parts;
}
