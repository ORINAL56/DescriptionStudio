export const DEFAULT_RELEASE_SUMMARY =
  'ปรับปรุงประสิทธิภาพ ความเสถียร และแก้ไขข้อผิดพลาดทั่วไป';

const IGNORED_LINE_PATTERNS = [
  /^\*{0,2}\s*full changelog\s*\*{0,2}\s*:/i,
  /^#{1,6}\s*what['’]?s changed\s*$/i,
  /^#{1,6}\s*new contributors\s*$/i,
  /^https?:\/\/\S+$/i,
  /^[-_*]{3,}$/,
];

function cleanLine(rawLine) {
  let line = String(rawLine || '').trim();
  if (!line) return '';

  // Remove priority/control markers
  line = line.replace(/\[(?:force|critical)\]/gi, '').trim();
  if (!line) return '';

  // Skip GitHub auto-generated headers, separators, and bare URL lines
  if (IGNORED_LINE_PATTERNS.some((pattern) => pattern.test(line))) {
    return '';
  }

  // Strip leading markdown heading, bullet, or numbered list prefix
  line = line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*•+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .trim();

  // Check again after stripping prefix (e.g. "- https://..." or "- **Full Changelog**: ...")
  if (!line || IGNORED_LINE_PATTERNS.some((pattern) => pattern.test(line))) {
    return '';
  }

  // Replace markdown links [label](https://...) with label (or drop if label is a URL)
  line = line.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, (_, label) => {
    const trimmedLabel = label.trim();
    return /^https?:\/\/\S+$/i.test(trimmedLabel) ? '' : trimmedLabel;
  });

  // Remove inline bare URLs and any empty parentheses left behind
  line = line.replace(/https?:\/\/[^\s)]+/gi, '');
  line = line.replace(/\(\s*\)/g, '');

  // Unwrap bold and inline code markdown
  line = line
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');

  // Collapse repeated spaces and trim stray trailing punctuation/colons
  line = line
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*[:\-–—]\s*$/, '')
    .trim();

  return line;
}

export function formatReleaseNotes(rawNotes) {
  if (!rawNotes || typeof rawNotes !== 'string') {
    return {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    };
  }

  const lines = rawNotes.replace(/\r\n/g, '\n').split('\n');
  const seen = new Set();
  const items = [];

  for (const rawLine of lines) {
    const cleaned = cleanLine(rawLine);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    items.push(cleaned);
  }

  if (items.length === 0) {
    return {
      items: [DEFAULT_RELEASE_SUMMARY],
      hasCustomNotes: false,
    };
  }

  return {
    items,
    hasCustomNotes: true,
  };
}
