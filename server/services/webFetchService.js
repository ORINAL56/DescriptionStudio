const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap
const MAX_EXTRACTED_CHARS = 2200;
const FETCH_TIMEOUT_MS = 10_000;

const NAMED_ENTITIES = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  bull: '•',
  hellip: '...',
  copy: '©',
  reg: '®',
  trade: '™',
  baht: '฿',
};

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '::1' || host === '0.0.0.0' || host.endsWith('.local')) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

/**
 * Normalize and validate an HTTP/HTTPS URL before fetching.
 * @param {string} rawUrl
 * @param {{ allowLocalhost?: boolean }} [options]
 * @returns {URL}
 */
export function normalizeAndValidateWebUrl(rawUrl, { allowLocalhost = false } = {}) {
  let trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('กรุณาระบุลิงก์เว็บไซต์ (URL) ที่ต้องการดึงข้อมูล');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('รูปแบบลิงก์ URL ไม่ถูกต้อง (ตัวอย่าง: https://example.com/product/...)');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('รองรับเฉพาะลิงก์ http:// หรือ https:// เท่านั้น');
  }

  if (!allowLocalhost && isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('ไม่อนุญาตให้ดึงข้อมูลจากที่อยู่เครื่องภายใน (localhost / Private IP)');
  }

  return parsed;
}

function extractMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+${attrName}=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${escaped}["'][^>]*>`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      return decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function extractTagText(html, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = html.match(re);
  if (!m || !m[1]) return '';
  return decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function extractJsonLdProductInfo(html) {
  const results = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item || typeof item !== 'object') continue;
        if (Array.isArray(item['@graph'])) {
          queue.push(...item['@graph']);
        }
        const typeVal = Array.isArray(item['@type']) ? item['@type'].join(' ') : String(item['@type'] || '');
        if (/product|service|offer/i.test(typeVal)) {
          const info = {
            name: typeof item.name === 'string' ? decodeHtmlEntities(item.name).trim() : '',
            description: typeof item.description === 'string' ? decodeHtmlEntities(item.description.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : '',
            price: '',
          };
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          if (offer && (offer.price !== undefined || offer.lowPrice !== undefined)) {
            const p = offer.price ?? offer.lowPrice;
            const cur = offer.priceCurrency || 'THB';
            if (String(p).trim()) {
              info.price = `${p} ${cur}`.trim();
            }
          }
          if (info.name || info.description || info.price) {
            results.push(info);
          }
        }
      }
    } catch {
      // ignore invalid json-ld blocks
    }
  }
  return results[0] || null;
}

/**
 * Strip noisy layout/code tags and return clean, deduplicated readable lines from HTML.
 * @param {string} html
 * @returns {string[]}
 */
function extractReadableLines(html) {
  let working = String(html || '');

  // Prefer <main> or <article> when rich enough
  const mainMatch = working.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const articleMatch = working.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const bodyMatch = working.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  const pickCandidate = (candidate) => {
    if (!candidate || !candidate[1]) return null;
    const textOnly = candidate[1].replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return textOnly.length >= 160 ? candidate[1] : null;
  };

  working = pickCandidate(mainMatch) || pickCandidate(articleMatch) || (bodyMatch ? bodyMatch[1] : working);

  // Strip scripts, styles, SVGs, comments, nav/header/footer/forms
  working = working
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|iframe|template|nav|footer|header|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/?(h[1-6]|p|div|section|tr|br|hr|dt|dd|blockquote)[^>]*>/gi, '\n')
    .replace(/<\/?(td|th)[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');

  working = decodeHtmlEntities(working);

  const seen = new Set();
  const lines = [];
  for (const rawLine of working.split(/\r?\n/)) {
    const line = rawLine.replace(/[ \t]+/g, ' ').replace(/\|\s*\|/g, '|').trim();
    if (line.length < 4) continue;
    if (/^(home|หน้าแรก|ติดต่อเรา|เข้าสู่ระบบ|สมัครสมาชิก|ตะกร้าสินค้า|menu|search|ค้นหา|copyright|©|all rights reserved|privacy policy|cookie)$/i.test(line)) {
      continue;
    }
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  return lines;
}

/**
 * Parse raw HTML into concise, structured product/service reference details.
 * @param {string} html
 * @param {string} url
 */
export function extractWebpageSummary(html, url) {
  const jsonLd = extractJsonLdProductInfo(html);
  const ogTitle = extractMetaContent(html, 'property', 'og:title');
  const h1 = extractTagText(html, 'h1');
  const docTitle = extractTagText(html, 'title');
  const title = h1 || ogTitle || jsonLd?.name || docTitle || '';

  const metaDescription =
    extractMetaContent(html, 'name', 'description') ||
    extractMetaContent(html, 'property', 'og:description') ||
    jsonLd?.description ||
    '';

  const lines = extractReadableLines(html);

  const blocks = [];
  const seenBlocks = new Set();
  const pushBlock = (text) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenBlocks.has(key)) return;
    seenBlocks.add(key);
    blocks.push(clean);
  };

  if (title) pushBlock(`หัวข้อหน้าเว็บ: ${title}`);
  if (jsonLd?.price) pushBlock(`ราคาบนเว็บ: ${jsonLd.price}`);
  if (metaDescription) pushBlock(`สรุป: ${metaDescription}`);

  let totalLen = blocks.join('\n').length;
  for (const line of lines) {
    if (line === title || line === metaDescription) continue;
    if (totalLen + line.length + 1 > MAX_EXTRACTED_CHARS) break;
    pushBlock(line);
    totalLen += line.length + 1;
  }

  const extractedDetails = blocks.join('\n').trim();
  const suggestedProductName = (jsonLd?.name || h1 || ogTitle || docTitle || '')
    .split(/\s+[|\-–—]\s+/)[0]
    .trim()
    .slice(0, 80);

  return {
    url,
    title,
    suggested_product_name: suggestedProductName,
    meta_description: metaDescription,
    extracted_details: extractedDetails,
    char_count: extractedDetails.length,
  };
}

/**
 * Fetch a webpage and extract clean text suitable as factual product details for AI generation.
 * @param {string} rawUrl
 * @param {{ allowLocalhost?: boolean }} [options]
 */
export async function fetchWebpageDetails(rawUrl, options = {}) {
  const started = Date.now();
  const parsedUrl = normalizeAndValidateWebUrl(rawUrl, options);

  let res;
  try {
    res = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
      },
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('เชื่อมต่อเว็บไซต์ไม่ทันเวลา (เกิน 10 วินาที) กรุณาตรวจสอบลิงก์หรือลองใหม่');
    }
    throw new Error(`ไม่สามารถเชื่อมต่อเว็บไซต์ได้: ${err.message}`);
  }

  if (!res.ok) {
    if (res.status === 403 || res.status === 429) {
      throw new Error(`เว็บไซต์ปลายทางปฏิเสธการดึงข้อมูลอัตโนมัติ (HTTP ${res.status}) — แนะนำให้คัดลอกข้อความจากหน้าเว็บมาวางเองครับ`);
    }
    if (res.status === 404) {
      throw new Error('ไม่พบหน้าเว็บตามลิงก์ที่ระบุ (404 Not Found)');
    }
    throw new Error(`ไม่สามารถโหลดหน้าเว็บได้ (HTTP ${res.status})`);
  }

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml') &&
    !contentType.includes('text/plain')
  ) {
    throw new Error(`ลิงก์นี้ไม่ใช่หน้าเว็บข้อความ (${contentType.split(';')[0]})`);
  }

  // Read up to MAX_HTML_BYTES safely
  const rawBuf = Buffer.from(await res.arrayBuffer());
  const html = rawBuf.subarray(0, MAX_HTML_BYTES).toString('utf8');

  if (/just a moment\.\.\.|cf-browser-verification|captcha|verify you are human/i.test(html) && html.length < 35_000) {
    throw new Error('เว็บไซต์ปลายทางมีระบบป้องกันบอท/CAPTCHA ไม่สามารถดึงข้อมูลอัตโนมัติได้ — กรุณาคัดลอกข้อความมาวางเองครับ');
  }

  const summary = extractWebpageSummary(html, res.url || parsedUrl.toString());
  if (!summary.extracted_details || summary.extracted_details.length < 20) {
    throw new Error('ไม่พบข้อความเนื้อหาในหน้าเว็บนี้ (อาจเป็นเว็บที่โหลดข้อมูลด้วย JavaScript ล้วน) — แนะนำให้คัดลอกข้อความมาวางเองครับ');
  }

  return {
    ...summary,
    latency_ms: Date.now() - started,
  };
}
