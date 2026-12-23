import { safeJsonParse } from '../db/database.js';

const THAI_SEGMENTER = new Intl.Segmenter('th', { granularity: 'word' });

const THAI_STOPWORDS = new Set([
  'และ', 'หรือ', 'ที่', 'ใน', 'ของ', 'ให้', 'ได้', 'กับ', 'สำหรับ', 'จาก',
  'นี้', 'นั้น', 'คือ', 'เป็น', 'มี', 'ไป', 'มา', 'เพื่อ', 'อย่าง', 'ด้วย',
  'ไม่', 'แต่', 'ถ้า', 'ก็', 'จะ', 'เลย', 'ค่ะ', 'ครับ', 'นะ', 'คะ',
]);

/**
 * Normalize product name for duplicate tracking across posts.
 * @param {string} name
 * @returns {string}
 */
export function normalizeProductName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Render a CTA Profile deterministically using ONLY the selected page's contact fields.
 * Lines whose placeholder value is empty are omitted cleanly.
 * @param {object} page
 * @param {object | null | undefined} ctaProfile
 * @returns {string}
 */
export function renderCtaBlock(page, ctaProfile) {
  const vars = {
    page_name: (page.name || '').trim(),
    phone: (page.phone || '').trim(),
    line_id: (page.line_id || '').trim(),
    line_url: (page.line_url || '').trim(),
    website: (page.website || '').trim(),
    facebook_url: (page.facebook_url || '').trim(),
    address: (page.address || '').trim(),
    footer: (page.footer_text || '').trim(),
  };

  if (!ctaProfile) {
    const fallbackLines = [
      vars.phone ? `📞 โทร: ${vars.phone}` : '',
      vars.line_id ? `💬 LINE: ${vars.line_id}` : '',
      vars.website ? `🌐 เว็บไซต์: ${vars.website}` : '',
      vars.facebook_url ? `📘 Facebook: ${vars.facebook_url}` : '',
      vars.footer ? `✨ ${vars.footer}` : '',
    ].filter(Boolean);
    return fallbackLines.join('\n');
  }

  const lines = [];
  if (ctaProfile.headline && ctaProfile.headline.trim()) {
    lines.push(ctaProfile.headline.trim());
  }

  const rawLines = String(ctaProfile.body_template || '').split(/\r?\n/);
  for (const rawLine of rawLines) {
    const tokensInLine = [...rawLine.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
    if (tokensInLine.length > 0) {
      const allTokensEmpty = tokensInLine.every((key) => !vars[key]);
      if (allTokensEmpty) continue;
    }

    const replaced = rawLine.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '').trim();
    if (replaced) {
      lines.push(replaced);
    }
  }

  return lines.join('\n');
}

/**
 * Check if a contact field or text still uses an unconfigured placeholder.
 * @param {string} value
 * @returns {boolean}
 */
export function isPlaceholderValue(value) {
  const val = String(value || '').trim();
  if (!val) return true;
  return /\[กรอก|\[แก้ไข|\[placeholder|example\.com|xxx/i.test(val);
}

/**
 * Inspect a page's contact fields and report which fields still contain placeholders.
 * @param {object} page
 */
export function inspectContactPlaceholders(page) {
  if (!page) {
    return { hasPlaceholders: true, placeholderFields: ['ข้อมูลเพจ'], warningMessage: 'ไม่พบข้อมูลเพจ' };
  }

  const checks = [
    ['phone', 'เบอร์โทร'],
    ['line_id', 'LINE ID'],
    ['website', 'เว็บไซต์'],
    ['facebook_url', 'Facebook'],
    ['footer_text', 'Footer'],
  ];

  const placeholderFields = checks
    .filter(([field]) => isPlaceholderValue(page[field]))
    .map(([, label]) => label);

  const hasPlaceholders = placeholderFields.length > 0;
  return {
    hasPlaceholders,
    placeholderFields,
    warningMessage: hasPlaceholders
      ? `เพจ "${page.name}" ยังใช้ข้อมูลติดต่อแบบ Placeholder (${placeholderFields.join(', ')}) กรุณาแก้ไขเป็นข้อมูลจริงในหน้าจัดการเพจก่อนนำไปโพสต์`
      : '',
  };
}

/**
 * Check if generated/saved post text still contains placeholder markers.
 * @param {string} text
 * @returns {boolean}
 */
export function contentContainsPlaceholders(text) {
  return /\[กรอก|\[แก้ไข|\[placeholder|example\.com/i.test(String(text || ''));
}

/**
 * Collect lowercase forbidden terms belonging strictly to OTHER pages to prevent cross-brand leakage.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} selectedPageId
 * @returns {string[]}
 */
export function buildForbiddenBrandTerms(db, selectedPageId) {
  const selectedPage = db.prepare('SELECT * FROM pages WHERE id = ?').get(selectedPageId);
  const selectedTags = new Set(
    safeJsonParse(selectedPage?.default_hashtags_json, []).map((t) => String(t).trim().toLowerCase()),
  );

  const otherPages = db.prepare('SELECT * FROM pages WHERE id != ?').all(selectedPageId);
  const terms = new Set();

  for (const other of otherPages) {
    const candidates = [
      other.name,
      other.slug,
      other.folder_name,
      other.cta_key,
      other.phone,
      other.line_id,
      other.line_url,
      other.website,
      other.facebook_url,
      other.footer_text,
    ];

    for (const c of candidates) {
      const val = String(c || '').trim().toLowerCase();
      if (val && val.length >= 3) {
        terms.add(val);
      }
    }

    const otherTags = safeJsonParse(other.default_hashtags_json, []);
    for (const tag of otherTags) {
      const normalizedTag = String(tag || '').trim().toLowerCase();
      if (normalizedTag && !selectedTags.has(normalizedTag)) {
        terms.add(normalizedTag);
      }
    }
  }

  return [...terms];
}

/**
 * Format a candidate string into a clean #hashtag.
 * @param {string} raw
 * @returns {string}
 */
function normalizeHashtag(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s,.;:!?()[\]{}"'`~]+/g, '');
  if (!cleaned || cleaned.length < 2) return '';
  return `#${cleaned}`;
}

/**
 * Merge page default hashtags with AI topic hashtags, block other brand hashtags, and enforce 10-15 tags.
 * @param {object} page
 * @param {string[]} topicHashtags
 * @param {string[]} forbiddenTerms
 * @param {string} [productName]
 * @returns {string[]}
 */
export function sanitizeAndMergeHashtags(page, topicHashtags = [], forbiddenTerms = [], productName = '') {
  const pageDefaults = safeJsonParse(page.default_hashtags_json, []);
  const forbiddenSet = new Set(forbiddenTerms.map((t) => t.toLowerCase()));

  const isAllowed = (tag) => {
    const lower = tag.toLowerCase();
    for (const term of forbiddenSet) {
      if (term.startsWith('#') && lower === term) return false;
      if (!term.startsWith('#') && !term.startsWith('[') && term.length >= 4 && lower.includes(term)) {
        return false;
      }
    }
    return true;
  };

  const result = [];
  const seen = new Set();

  const pushUnique = (raw) => {
    const tag = normalizeHashtag(raw);
    if (!tag) return;
    const lower = tag.toLowerCase();
    if (seen.has(lower) || !isAllowed(tag)) return;
    seen.add(lower);
    result.push(tag);
  };

  for (const tag of pageDefaults) {
    pushUnique(tag);
  }
  for (const tag of topicHashtags) {
    if (result.length >= 15) break;
    pushUnique(tag);
  }

  const productSlugTag = normalizeHashtag(productName);
  const safeFillerPool = [
    productSlugTag,
    `#${String(page.name || '').replace(/\s+/g, '')}`,
    '#สินค้าคุณภาพ',
    '#บริการมืออาชีพ',
    '#พร้อมให้คำปรึกษา',
    '#แนะนำบอกต่อ',
    '#ของดีบอกต่อ',
    '#รีวิวลูกค้า',
    '#โปรโมทแบรนด์',
    '#ครบจบในที่เดียว',
    '#บริการประทับใจ',
    '#คุณภาพคุ้มค่า',
  ];

  for (const filler of safeFillerPool) {
    if (result.length >= 10) break;
    pushUnique(filler);
  }

  return result.slice(0, 15);
}

/**
 * Verify that assembled text contains zero forbidden terms from other pages.
 * @param {string} fullText
 * @param {string[]} forbiddenTerms
 * @returns {{ safe: boolean, violations: string[] }}
 */
export function checkBrandIntegrity(fullText, forbiddenTerms = []) {
  const lowerText = String(fullText || '').toLowerCase();
  const violations = [];
  for (const term of forbiddenTerms) {
    if (!term || term.length < 3) continue;
    if (lowerText.includes(term)) {
      violations.push(term);
    }
  }
  return {
    safe: violations.length === 0,
    violations,
  };
}

/**
 * Assemble the complete 7-section Facebook-ready post text and isolated body-only text.
 * @param {object} params
 */
export function assembleFullDescription({
  sections,
  page,
  ctaProfile,
  topicHashtags = [],
  forbiddenTerms = [],
  productName = '',
}) {
  const headerLine = String(sections?.header_line || '').trim();
  const intro = String(sections?.intro || '').trim();
  const highlightsHeading = String(sections?.highlights_heading || '✨ จุดเด่นที่ตอบโจทย์').trim();
  const highlights = Array.isArray(sections?.highlights)
    ? sections.highlights.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const useCasesHeading = String(sections?.use_cases_heading || '🎯 เหมาะสำหรับใครและใช้งานแบบไหนได้บ้าง').trim();
  const useCases = Array.isArray(sections?.use_cases)
    ? sections.use_cases.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const salesMessage = String(sections?.sales_message || '').trim();
  const ctaLeadIn = String(sections?.cta_lead_in || '').trim();

  const ctaBlock = renderCtaBlock(page, ctaProfile);
  const hashtags = sanitizeAndMergeHashtags(page, topicHashtags, forbiddenTerms, productName);

  const bodyParts = [
    headerLine,
    '',
    intro,
    '',
    highlightsHeading,
    ...highlights,
    '',
    useCasesHeading,
    ...useCases,
    '',
    salesMessage,
  ].filter((line, idx, arr) => {
    if (line !== '') return true;
    return idx > 0 && arr[idx - 1] !== '';
  });

  const bodyOnlyText = bodyParts.join('\n').trim();

  const fullParts = [bodyOnlyText];
  const ctaSection = [ctaLeadIn, ctaBlock].filter(Boolean).join('\n');
  if (ctaSection) {
    fullParts.push('', ctaSection);
  }
  if (hashtags.length > 0) {
    fullParts.push('', hashtags.join(' '));
  }

  const fullText = fullParts.join('\n').trim();
  const brandSafety = checkBrandIntegrity(fullText, forbiddenTerms);

  return {
    fullText,
    bodyOnlyText,
    ctaBlock,
    hashtags,
    brandSafety,
    normalizedSections: {
      header_line: headerLine,
      intro,
      highlights_heading: highlightsHeading,
      highlights,
      use_cases_heading: useCasesHeading,
      use_cases: useCases,
      sales_message: salesMessage,
      cta_lead_in: ctaLeadIn,
    },
  };
}

/**
 * Validate the 7-part structural standard and detect unverified numeric/price claims.
 * @param {object} params
 */
export function validateStructure({
  sections,
  fullText,
  bodyOnlyText,
  hashtags,
  ctaBlock,
  productDetails = '',
  header = '',
}) {
  const highlightsCount = Array.isArray(sections?.highlights) ? sections.highlights.length : 0;
  const useCasesCount = Array.isArray(sections?.use_cases) ? sections.use_cases.length : 0;
  const hashtagsCount = Array.isArray(hashtags) ? hashtags.length : 0;

  const hasHeader = Boolean(sections?.header_line && sections.header_line.trim().length > 0);
  const hasIntro = Boolean(sections?.intro && sections.intro.trim().length >= 60);
  const hasValidHighlights = highlightsCount >= 4 && highlightsCount <= 6;
  const hasValidUseCases = useCasesCount >= 3 && useCasesCount <= 5;
  const hasSalesMessage = Boolean(sections?.sales_message && sections.sales_message.trim().length >= 40);
  const hasCta = Boolean(ctaBlock && ctaBlock.trim().length > 0);
  const hasValidHashtags = hashtagsCount >= 10 && hashtagsCount <= 15;
  const isRichLength = String(fullText || '').trim().length >= 450;

  const sourceContext = `${header} ${productDetails}`.toLowerCase();
  const claimMatches = String(bodyOnlyText || '').match(
    /\d+[\d,.]*\s*(บาท|฿|%|เปอร์เซ็นต์|ชั่วโมง|ชม\.|วัน|สัปดาห์|เดือน|ปี|ฟรี)/gi,
  ) || [];
  const unverifiedClaims = [...new Set(
    claimMatches
      .map((m) => m.trim())
      .filter((claim) => {
        const numMatch = claim.match(/\d+[\d,.]*/);
        const num = numMatch ? numMatch[0] : '';
        return num && !sourceContext.includes(num.toLowerCase());
      }),
  )];

  const checks = {
    hasHeader,
    hasIntro,
    hasValidHighlights,
    highlightsCount,
    hasValidUseCases,
    useCasesCount,
    hasSalesMessage,
    hasCta,
    hasValidHashtags,
    hashtagsCount,
    isRichLength,
    charCount: String(fullText || '').trim().length,
  };

  const passedCount = [
    hasHeader,
    hasIntro,
    hasValidHighlights,
    hasValidUseCases,
    hasSalesMessage,
    hasCta,
    hasValidHashtags,
    isRichLength,
  ].filter(Boolean).length;

  return {
    checks,
    passedCount,
    totalChecks: 8,
    allPassed: passedCount === 8,
    unverifiedClaims,
  };
}

/**
 * Segment Thai + English text into clean lowercase word tokens.
 * @param {string} text
 * @returns {string[]}
 */
function tokenizeWords(text) {
  const clean = String(text || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#\S+/g, ' ')
    .toLowerCase();

  const tokens = [];
  for (const seg of THAI_SEGMENTER.segment(clean)) {
    if (!seg.isWordLike) continue;
    const word = seg.segment.trim();
    if (word.length < 2 || THAI_STOPWORDS.has(word)) continue;
    tokens.push(word);
  }
  return tokens;
}

/**
 * Build n-gram Set from token array.
 * @param {string[]} tokens
 * @param {number} n
 * @returns {Set<string>}
 */
function buildNgrams(tokens, n) {
  const set = new Set();
  for (let i = 0; i <= tokens.length - n; i += 1) {
    set.add(tokens.slice(i, i + n).join('|'));
  }
  return set;
}

/**
 * Compare generated body-only text against stored history using Thai word segmentation bigrams/trigrams.
 * @param {string} bodyOnlyText
 * @param {Array<object>} historyRecords
 */
export function computeSimilarityAgainstHistory(bodyOnlyText, historyRecords = []) {
  if (!historyRecords || historyRecords.length === 0) {
    return {
      maxSimilarity: 0,
      uniquenessScore: 100,
      mostSimilar: null,
    };
  }

  const candidateTokens = tokenizeWords(bodyOnlyText);
  const candBi = buildNgrams(candidateTokens, 2);
  const candTri = buildNgrams(candidateTokens, 3);

  let maxSimilarity = 0;
  let mostSimilar = null;

  for (const record of historyRecords) {
    const histText = record.body_only_text || record.description_text || '';
    const histTokens = tokenizeWords(histText);
    const histBi = buildNgrams(histTokens, 2);
    const histTri = buildNgrams(histTokens, 3);

    let biIntersection = 0;
    for (const g of candBi) {
      if (histBi.has(g)) biIntersection += 1;
    }
    const biUnion = candBi.size + histBi.size - biIntersection;
    const bigramJaccard = biUnion > 0 ? biIntersection / biUnion : 0;

    let triIntersection = 0;
    for (const g of candTri) {
      if (histTri.has(g)) triIntersection += 1;
    }
    const trigramContainment = candTri.size > 0 ? triIntersection / candTri.size : 0;

    const similarity = Math.max(bigramJaccard, trigramContainment);
    if (similarity > maxSimilarity) {
      maxSimilarity = similarity;
      mostSimilar = {
        id: record.id,
        header: record.header,
        angle: record.angle || '',
        created_at: record.created_at,
        similarity: Number(similarity.toFixed(3)),
      };
    }
  }

  const uniquenessScore = Math.max(0, Math.min(100, Math.round((1 - maxSimilarity) * 100)));

  return {
    maxSimilarity: Number(maxSimilarity.toFixed(3)),
    uniquenessScore,
    mostSimilar,
  };
}
