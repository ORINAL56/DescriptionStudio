/**
 * Parse JSON safely from model output (supports raw JSON or ```json ... ``` fenced output).
 * @param {string} raw
 * @returns {object}
 */
function extractJson(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('AI ไม่ได้ส่งเนื้อหากลับมา');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1]);
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('รูปแบบคำตอบจาก AI ไม่ใช่ JSON ที่ถูกต้อง');
  }
}

/**
 * Normalize an OpenAI-compatible Base URL to its /chat/completions endpoint.
 * Accepts either a base URL (e.g. https://openrouter.ai/api/v1) or a full .../chat/completions URL.
 * @param {string} baseUrl
 * @returns {string}
 */
export function resolveChatCompletionsUrl(baseUrl) {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('กรุณาระบุ Base URL สำหรับ Custom API');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Base URL ต้องขึ้นต้นด้วย http:// หรือ https://');
  }
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function isLocalEndpointUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

/**
 * Call Google Gemini, DeepSeek, or a Custom OpenAI-Compatible API with JSON structured output.
 */
export async function generateWithAI({ provider, apiKey, model, baseUrl = '', systemPrompt, userPrompt }) {
  if (provider !== 'custom' && !apiKey) {
    throw new Error(`ยังไม่ได้ตั้งค่า API Key สำหรับ ${provider}`);
  }

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.88,
          responseMimeType: 'application/json',
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Gemini API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน (${msg})`);
      }
      if (res.status === 429) {
        throw new Error(`Gemini API เกินโควตาหรือติด Rate Limit ชั่วคราว (${msg})`);
      }
      if (res.status === 503) {
        throw new Error(`โมเดล ${model} กำลังมีผู้ใช้งานหนาแน่นชั่วคราว (503) กรุณาลองเปลี่ยนเป็นรุ่นอื่น เช่น gemini-3.5-flash หรือ gemini-3.5-flash-lite`);
      }
      throw new Error(`เชื่อมต่อ Gemini API ไม่สำเร็จ: ${msg}`);
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return extractJson(text);
  }

  if (provider === 'deepseek') {
    const isReasoner = /reasoner/i.test(model);
    const payload = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (!isReasoner) {
      payload.temperature = 0.88;
      payload.response_format = { type: 'json_object' };
    }

    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401) {
        throw new Error(`DeepSeek API Key ไม่ถูกต้อง (${msg})`);
      }
      if (res.status === 402) {
        throw new Error(`DeepSeek API ยอดเงินคงเหลือไม่พอ (402) กรุณาเติมเครดิตที่ platform.deepseek.com (${msg})`);
      }
      if (res.status === 429) {
        throw new Error(`DeepSeek API เกินโควตาหรือติด Rate Limit ชั่วคราว (${msg})`);
      }
      if (res.status === 503) {
        throw new Error(`เซิร์ฟเวอร์ DeepSeek กำลังมีผู้ใช้งานหนาแน่นชั่วคราว (503) กรุณาลองใหม่อีกครั้ง (${msg})`);
      }
      throw new Error(`เชื่อมต่อ DeepSeek API ไม่สำเร็จ: ${msg}`);
    }

    const text = data?.choices?.[0]?.message?.content || '';
    return extractJson(text);
  }

  if (provider === 'custom') {
    const endpoint = resolveChatCompletionsUrl(baseUrl);
    if (!model || !String(model).trim()) {
      throw new Error('กรุณาระบุชื่อ Model สำหรับ Custom API');
    }
    if (!apiKey && !isLocalEndpointUrl(endpoint)) {
      throw new Error('ยังไม่ได้ตั้งค่า API Key สำหรับ Custom API');
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const isReasoningModel = /\b(o1|o3|o4|r1)\b|reasoner/i.test(model);
    const sendRequest = async (useJsonMode) => {
      const payload = {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (!isReasoningModel) {
        payload.temperature = 0.88;
        if (useJsonMode) {
          payload.response_format = { type: 'json_object' };
        }
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    let { res, data } = await sendRequest(!isReasoningModel);

    // Fallback automatically without response_format if the custom provider/model rejects json_object
    if (!res.ok && res.status === 400 && !isReasoningModel) {
      const errText = String(data?.error?.message || '').toLowerCase();
      if (errText.includes('response_format') || errText.includes('json_object') || errText.includes('json')) {
        ({ res, data } = await sendRequest(false));
      }
    }

    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Custom API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน (${msg})`);
      }
      if (res.status === 402) {
        throw new Error(`Custom API ยอดเงินคงเหลือไม่พอ (402): ${msg}`);
      }
      if (res.status === 404) {
        throw new Error(`ไม่พบโมเดล "${model}" หรือ Base URL ไม่ถูกต้อง (404): ${msg}`);
      }
      if (res.status === 429) {
        throw new Error(`Custom API เกินโควตาหรือติด Rate Limit ชั่วคราว (${msg})`);
      }
      if (res.status === 503) {
        throw new Error(`เซิร์ฟเวอร์ Custom API กำลังมีผู้ใช้งานหนาแน่นชั่วคราว (503): ${msg}`);
      }
      throw new Error(`เชื่อมต่อ Custom API ไม่สำเร็จ: ${msg}`);
    }

    const text = data?.choices?.[0]?.message?.content || '';
    return extractJson(text);
  }

  throw new Error(`ไม่รองรับผู้ให้บริการ AI: ${provider}`);
}

/**
 * Lightweight live connectivity ping for Settings test button.
 */
export async function testAiConnection({ provider, apiKey, model, baseUrl = '' }) {
  const started = Date.now();
  if (provider === 'demo') {
    return {
      ok: true,
      message: 'โหมดทดสอบในเครื่อง (Local Demo) พร้อมใช้งานทันทีโดยไม่ต้องใช้ API Key',
      latencyMs: Date.now() - started,
    };
  }

  if (provider === 'custom') {
    let endpoint;
    try {
      endpoint = resolveChatCompletionsUrl(baseUrl);
    } catch (err) {
      return { ok: false, message: err.message, latencyMs: Date.now() - started };
    }
    if (!model || !String(model).trim()) {
      return { ok: false, message: 'กรุณาระบุชื่อ Model สำหรับ Custom API ก่อนทดสอบ', latencyMs: Date.now() - started };
    }
    if (!apiKey && !isLocalEndpointUrl(endpoint)) {
      return { ok: false, message: 'กรุณาระบุ API Key สำหรับ Custom API ก่อนทดสอบ', latencyMs: Date.now() - started };
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const isReasoning = /\b(o1|o3|o4|r1)\b|reasoner/i.test(model);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          max_tokens: isReasoning ? 128 : 16,
          messages: [{ role: 'user', content: 'Reply with OK only.' }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || 'ไม่สามารถเชื่อมต่อได้';
        return {
          ok: false,
          message: `Custom API แจ้งข้อผิดพลาด (${res.status}): ${msg}`,
          latencyMs: Date.now() - started,
        };
      }
      return {
        ok: true,
        message: `เชื่อมต่อ Custom API (${model}) สำเร็จ พร้อมสร้าง Description`,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        message: `เกิดข้อผิดพลาดเครือข่าย: ${err.message}`,
        latencyMs: Date.now() - started,
      };
    }
  }

  if (!apiKey) {
    return {
      ok: false,
      message: `กรุณาระบุ API Key สำหรับ ${provider === 'gemini' ? 'Google Gemini' : 'DeepSeek'} ก่อนทดสอบ`,
      latencyMs: Date.now() - started,
    };
  }

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK only.' }] }],
          generationConfig: { maxOutputTokens: 10 },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          message: `Gemini แจ้งข้อผิดพลาด (${res.status}): ${data?.error?.message || 'ไม่สามารถเชื่อมต่อได้'}`,
          latencyMs: Date.now() - started,
        };
      }
      return {
        ok: true,
        message: `เชื่อมต่อ Google Gemini (${model}) สำเร็จ พร้อมสร้าง Description`,
        latencyMs: Date.now() - started,
      };
    }

    if (provider === 'deepseek') {
      const isReasoner = /reasoner/i.test(model);
      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          max_tokens: isReasoner ? 128 : 16,
          messages: [{ role: 'user', content: 'Reply with OK only.' }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || 'ไม่สามารถเชื่อมต่อได้';
        const hint = res.status === 402 ? ' (ยอดเงินไม่พอ กรุณาเติมเครดิต DeepSeek)' : '';
        return {
          ok: false,
          message: `DeepSeek แจ้งข้อผิดพลาด (${res.status}): ${msg}${hint}`,
          latencyMs: Date.now() - started,
        };
      }
      return {
        ok: true,
        message: `เชื่อมต่อ DeepSeek (${model}) สำเร็จ พร้อมสร้าง Description`,
        latencyMs: Date.now() - started,
      };
    }

    return { ok: false, message: 'ไม่รู้จักผู้ให้บริการที่เลือก', latencyMs: 0 };
  } catch (err) {
    return {
      ok: false,
      message: `เกิดข้อผิดพลาดเครือข่าย: ${err.message}`,
      latencyMs: Date.now() - started,
    };
  }
}

/**
 * 10 distinct narrative & marketing angle templates for high-variation Local Demo mode.
 */
const DEMO_ANGLES = [
  {
    name: 'มุมแก้ปัญหาลูกค้า (Pain-Point & Solution)',
    emojis: ['💡', '✅', '🛡️', '📌', '⚡'],
    introFn: (p, h, page) =>
      `เคยเจอปัญหาเรื่องงาน${p}ที่ไม่ตรงใจหรือเสียเวลาแก้หลายรอบไหมคะ? "${h}" คือแนวทางที่ ${page.name} ตั้งใจนำเสนอเพื่อช่วยให้ทุกขั้นตอนของคุณราบรื่นกว่าเดิม โดยโฟกัสทั้งความเหมาะสมในการใช้งานจริงและความสบายใจตั้งแต่เริ่มต้นปรึกษาจนได้ชิ้นงานที่พร้อมใช้งาน`,
    highlightsHeading: '💡 จุดเด่นที่ช่วยแก้ปัญหาให้คุณได้จริง',
    highlightsPool: (p) => [
      `✅ ลดความกังวลเรื่องรายละเอียดปลีกย่อย เพราะออกแบบ ${p} ให้สอดรับกับความต้องการจริง`,
      '✅ วางแผนรูปแบบและโทนงานให้ดูเป็นระบบ อ่านง่าย และใช้งานได้คล่องตัว',
      '✅ คัดสรรแนวทางการนำเสนอที่เน้นความชัดเจน ไม่ซับซ้อนเกินความจำเป็น',
      '✅ ปรับประยุกต์ให้เข้ากับบริบทของแบรนด์หรือโอกาสพิเศษได้อย่างลงตัว',
      '✅ มีทีมงานคอยให้คำแนะนำก่อนตัดสินใจ ช่วยลดความผิดพลาดที่อาจเกิดขึ้น',
    ],
    useCasesHeading: '🎯 เหมาะสำหรับสถานการณ์แบบไหนบ้าง',
    useCasesPool: (p) => [
      `🔹 ผู้ที่ต้องการเริ่มต้นใช้งาน ${p} แบบมั่นใจและไม่อยากลองผิดลองถูกเอง`,
      '🔹 ทีมงานหรือเจ้าของธุรกิจที่ต้องการงานที่สื่อสารตรงจุดในเวลาที่จำกัด',
      '🔹 ลูกค้าที่เคยเจอปัญหาผลลัพธ์ไม่ตรงภาพที่คิดไว้และมองหามาตรฐานที่ไว้ใจได้',
      '🔹 ผู้ที่ต้องการคำปรึกษาแบบตรงไปตรงมาเพื่อให้ได้ทางเลือกที่คุ้มค่ากับเป้าหมาย',
    ],
    salesFn: (p, h) =>
      `อย่าปล่อยให้รายละเอียดเล็กๆ มาทำให้แผนงานสะดุด ลองเริ่มต้นจากโจทย์ "${h}" แล้วให้ ${p} ช่วยยกระดับความมั่นใจให้ทุกโปรเจกต์ของคุณตั้งแต่วันนี้`,
    ctaLead: '📩 อยากเช็กแนวทางที่เหมาะกับโจทย์ของคุณ ทักมาพูดคุยกับทีมงานได้เลย',
  },
  {
    name: 'มุมยกระดับภาพลักษณ์แบรนด์ (Brand Elevation)',
    emojis: ['✨', '💎', '🌟', '🏆', '🎨'],
    introFn: (p, h, page) =>
      `ความประทับใจแรกของลูกค้ามักเริ่มต้นจากรายละเอียดเล็กๆ ที่สัมผัสได้ทันที — ${h} จึงไม่ได้เป็นเพียงคำโปรย แต่คือหัวใจของงาน ${p} จาก ${page.name} ที่ช่วยถ่ายทอดตัวตนและความพิถีพิถันให้ภาพรวมของแบรนด์ดูโดดเด่นและน่าจดจำยิ่งขึ้น`,
    highlightsHeading: '✨ เหตุผลที่ช่วยเสริมภาพลักษณ์ให้ดูพรีเมียมขึ้น',
    highlightsPool: (p) => [
      `💎 ยกระดับภาพจำของแบรนด์ด้วย ${p} ที่วางองค์ประกอบอย่างมีสไตล์`,
      '💎 ช่วยสร้างความแตกต่างบนสายตาผู้พบเห็นท่ามกลางคู่แข่งจำนวนมาก',
      '💎 สื่อสารความใส่ใจและความน่าเชื่อถือตั้งแต่แรกสัมผัส',
      '💎 กลมกลืนกับอัตลักษณ์ สีสัน และบุคลิกเฉพาะตัวของแต่ละแบรนด์',
      '💎 ต่อยอดการใช้งานร่วมกับสื่อหรือกิจกรรมอื่นๆ ได้อย่างเป็นหนึ่งเดียวกัน',
    ],
    useCasesHeading: '🏆 ตอบโจทย์ผู้ใช้งานกลุ่มใดบ้าง',
    useCasesPool: (p) => [
      `✨ แบรนด์และร้านค้าที่กำลังรีเฟรชภาพลักษณ์ใหม่ให้ทันสมัยผ่าน ${p}`,
      '✨ ธุรกิจที่ต้องการสร้างความน่าเชื่อถือเมื่อนำเสนอต่อกลุ่มลูกค้าใหม่',
      '✨ งานเปิดตัวสินค้า อีเวนต์ หรือแคมเปญที่เน้นความประทับใจตั้งแต่แรกเห็น',
      '✨ ผู้ประกอบการที่ให้ความสำคัญกับความสม่ำเสมอของภาพลักษณ์องค์กร',
    ],
    salesFn: (p) =>
      `เพราะภาพลักษณ์ที่ดีคือแต้มต่อสำคัญในการสร้างความไว้วางใจ ให้ ${p} ช่วยถ่ายทอดมาตรฐานและรสนิยมของแบรนด์คุณออกมาอย่างชัดเจนที่สุด`,
    ctaLead: '✨ สนใจปรึกษาแนวทางปรับภาพลักษณ์ให้เข้ากับแบรนด์ของคุณ ติดต่อเราได้ที่นี่',
  },
  {
    name: 'มุมไอเดียการใช้งานจริง (Practical Use-Case)',
    emojis: ['🧩', '📌', '🛠️', '🚀', '💬'],
    introFn: (p, h, page) =>
      `ถ้ากำลังมองหาไอเดียว่า ${p} จะเข้ามาช่วยเติมเต็มงานของคุณได้อย่างไรบ้าง ลองเริ่มจากแนวคิด "${h}" ดูนะคะ ${page.name} รวบรวมมุมมองการใช้งานจริงที่หยิบไปปรับใช้ได้ทันที ไม่ว่าจะเป็นงานประจำวันหรืองานสำคัญที่ต้องการความเป๊ะเป็นพิเศษ`,
    highlightsHeading: '🧩 ความคล่องตัวเมื่อนำไปใช้งานจริง',
    highlightsPool: (p) => [
      `📌 หยิบ ${p} ไปประยุกต์เข้ากับรูปแบบงานได้หลากหลาย ไม่จำกัดแค่สถานการณ์เดียว`,
      '📌 ช่วยจัดระเบียบข้อมูลหรือบรรยากาศหน้างานให้ดูน่าสนใจและสื่อสารง่ายขึ้น',
      '📌 รองรับทั้งการใช้งานต่อเนื่องในธุรกิจและการจัดเตรียมเฉพาะโอกาสพิเศษ',
      '📌 ปรับแต่งรายละเอียดสำคัญให้เข้ากับเป้าหมายของแต่ละงานได้จริง',
      '📌 วางแผนการเตรียมงานล่วงหน้าได้ง่าย ลดความวุ่นวายในวันจริง',
    ],
    useCasesHeading: '🛠️ ตัวอย่างสถานการณ์ที่นำไปใช้แล้วเวิร์ก',
    useCasesPool: (p) => [
      `🔸 ใช้ ${p} เป็นจุดดึงดูดสายตาบริเวณหน้าร้าน บูธแสดงสินค้า หรือจุดรับรองลูกค้า`,
      '🔸 เตรียมใช้ในกิจกรรมประชาสัมพันธ์ โปรโมชัน หรือการสื่อสารกับลูกค้ากลุ่มเป้าหมาย',
      '🔸 ใช้งานในองค์กร ทีมขาย หรือฝ่ายการตลาดที่ต้องสื่อสารอย่างเป็นมืออาชีพ',
      '🔸 ใช้เสริมบรรยากาศในงานสำคัญเพื่อให้ผู้ร่วมงานจดจำและอยากแชร์ต่อ',
    ],
    salesFn: (p) =>
      `การเลือก ${p} ที่คิดมาเพื่อการใช้งานจริงจะช่วยให้ทุกขั้นตอนทำงานง่ายขึ้นและเห็นผลลัพธ์ที่จับต้องได้มากกว่าที่เคย`,
    ctaLead: '💬 มีภาพการใช้งานในใจแล้วหรือยัง ส่งไอเดียมาให้ทีมงานช่วยวางแผนได้นะคะ',
  },
  {
    name: 'มุมชูความคุ้มค่าและการลงทุน (Smart Value)',
    emojis: ['📊', '💼', '✔️', '🌟', '🤝'],
    introFn: (p, h, page) =>
      `การลงทุนกับรายละเอียดที่ใช่ย่อมสร้างผลลัพธ์ที่คุ้มค่ากว่าในระยะยาว — "${h}" คืออีกหนึ่งมุมมองที่ ${page.name} อยากชวนคุณพิจารณาเมื่อวางแผนเลือกใช้ ${p} เพื่อให้ทุกทรัพยากรที่ลงไปทำงานแทนแบรนด์หรือกิจกรรมของคุณได้อย่างเต็มประสิทธิภาพ`,
    highlightsHeading: '💼 ทำไมทางเลือกนี้จึงคุ้มค่าต่อการวางแผน',
    highlightsPool: (p) => [
      `✔️ ได้ ${p} ที่วางโครงสร้างมาเพื่อการใช้งานจริง ไม่ต้องแก้ซ้ำหลายรอบ`,
      '✔️ ช่วยประหยัดเวลาในการประสานงานและการเตรียมความพร้อมของทีม',
      '✔️ สร้างมูลค่าเพิ่มทางสายตาและความรู้สึกให้ผู้รับสารได้ชัดเจน',
      '✔️ เลือกรูปแบบที่เหมาะสมกับขอบเขตงานและงบประมาณที่ตั้งไว้ได้',
      '✔️ ต่อยอดไปใช้ร่วมกับแผนการตลาดหรือกิจกรรมถัดไปได้อย่างต่อเนื่อง',
    ],
    useCasesHeading: '📈 เหมาะกับการวางแผนแบบใด',
    useCasesPool: (p) => [
      `💼 เจ้าของกิจการที่ต้องการวางแผนใช้ ${p} อย่างคุ้มค่าและตรงจุดประสงค์`,
      '💼 ทีมจัดซื้อหรือฝ่ายการตลาดที่มองหาพาร์ตเนอร์ที่คุยง่ายและให้ข้อมูลชัดเจน',
      '💼 ธุรกิจที่ต้องการยกระดับคุณภาพงานโดยยังคุมทิศทางงบประมาณได้',
      '💼 ผู้ที่กำลังเปรียบเทียบทางเลือกและอยากได้คำแนะนำที่ตรงไปตรงมา',
    ],
    salesFn: (p) =>
      `ความคุ้มค่าที่แท้จริงไม่ได้วัดแค่ตอนเริ่มต้น แต่วัดจากผลลัพธ์ที่ได้หลังนำไปใช้งานจริง ให้ ${p} เป็นส่วนหนึ่งของความสำเร็จในงานนี้ของคุณ`,
    ctaLead: '📋 ต้องการสอบถามรายละเอียดและแนวทางที่เหมาะกับงบประมาณ ทักหาทีมงานได้เลย',
  },
  {
    name: 'มุมเล่าเรื่องและสร้างอารมณ์ร่วม (Storytelling & Emotion)',
    emojis: ['🌈', '💛', '✨', '📸', '🎉'],
    introFn: (p, h, page) =>
      `เบื้องหลังทุกโมเมนต์ที่น่าจดจำ มักมีรายละเอียดเล็กๆ ที่ถูกเลือกสรรด้วยความตั้งใจ — เช่นเดียวกับ "${h}" ที่สะท้อนความรู้สึกดีๆ ผ่าน ${p} จาก ${page.name} เพื่อให้ทั้งผู้ให้และผู้รับสัมผัสได้ถึงความอบอุ่นและความพิเศษตั้งแต่วินาทีแรกที่มองเห็น`,
    highlightsHeading: '💛 เสน่ห์ที่ทำให้ผู้พบเห็นรู้สึกประทับใจ',
    highlightsPool: (p) => [
      `🌟 เปลี่ยนบรรยากาศธรรมดาให้มีชีวิตชีวาและเต็มไปด้วยเรื่องราวผ่าน ${p}`,
      '🌟 ดีไซน์ที่ชวนให้ผู้คนอยากหยุดมอง เก็บภาพ และแบ่งปันความประทับใจต่อ',
      '🌟 สื่อถึงความใส่ใจของผู้จัดเตรียมที่มีต่อผู้รับหรือผู้ร่วมงานทุกคน',
      '🌟 ผสมผสานความสวยงามเข้ากับความหมายที่ตรงกับโอกาสพิเศษนั้นๆ',
      '🌟 สร้างความทรงจำที่ดีซึ่งต่อยอดเป็นความผูกพันในระยะยาว',
    ],
    useCasesHeading: '📸 ช่วงเวลาไหนที่ขาดไม่ได้เลย',
    useCasesPool: (p) => [
      `🎉 วันสำคัญที่อยากสร้างรอยยิ้มและโมเมนต์น่าจดจำด้วย ${p}`,
      '🎉 กิจกรรมเปิดตัวหรือฉลองความสำเร็จที่อยากให้ทุกคนมีส่วนร่วมเก็บภาพประทับใจ',
      '🎈 การส่งมอบความปรารถนาดีให้ลูกค้าคนสำคัญ พาร์ตเนอร์ หรือคนพิเศษ',
      '🎈 งานที่ต้องการบรรยากาศเป็นกันเอง อบอุ่น และชวนให้จดจำไปอีกนาน',
    ],
    salesFn: (p) =>
      `เพราะความรู้สึกดีๆ เกิดขึ้นได้จากความตั้งใจในทุกองค์ประกอบ ให้ ${p} ช่วยบอกเล่าเรื่องราวพิเศษของคุณในแบบที่งดงามที่สุด`,
    ctaLead: '💌 อยากสร้างโมเมนต์ที่น่าจดจำแบบนี้ ทักมาเล่าเรื่องราวของคุณให้เราฟังได้เลย',
  },
  {
    name: 'มุมเจาะกลุ่มธุรกิจและผู้ประกอบการ (B2B Growth)',
    emojis: ['🏢', '🚀', '📐', '🤝', '⚡'],
    introFn: (p, h, page) =>
      `ในยุคที่การแข่งขันทางธุรกิจวัดกันที่ความเร็วและความเป็นมืออาชีพ "${h}" จึงเป็นจุดเริ่มต้นสำคัญสำหรับผู้ประกอบการที่กำลังมองหา ${p} เพื่อเสริมความคล่องตัวให้การดำเนินงาน ${page.name} พร้อมเป็นเบื้องหลังที่ช่วยให้ธุรกิจของคุณขับเคลื่อนได้อย่างมั่นคงและมีมาตรฐาน`,
    highlightsHeading: '🏢 จุดแข็งที่ช่วยสนับสนุนธุรกิจของคุณ',
    highlightsPool: (p) => [
      `🚀 ออกแบบการทำงานของ ${p} ให้สอดรับกับจังหวะการทำงานเชิงพาณิชย์`,
      '🚀 ช่วยสร้างความสม่ำเสมอของคุณภาพงานเมื่อต้องผลิตหรือบริการต่อเนื่อง',
      '🚀 ลดภาระหน้างานของทีมภายใน ด้วยขั้นตอนประสานงานที่เป็นระบบ',
      '🚀 รองรับการปรับใช้ตามแคมเปญ สาขา หรือความต้องการเฉพาะขององค์กร',
      '🚀 มีทีมผู้เชี่ยวชาญคอยให้คำปรึกษาเชิงลึกเพื่อต่อยอดธุรกิจในระยะยาว',
    ],
    useCasesHeading: '🤝 กลุ่มธุรกิจที่แนะนำให้เริ่มต้น',
    useCasesPool: (p) => [
      `🏢 ผู้ประกอบการ SME และแบรนด์ที่กำลังขยายฐานลูกค้าด้วย ${p}`,
      '🏢 ร้านค้า ทีมอีเวนต์ หรือเอเจนซีที่ต้องการซัพพลายเออร์ที่สื่อสารรู้เรื่องและตรงเวลา',
      '🏢 องค์กรที่ต้องการยกระดับงานภายในและภาพลักษณ์การสื่อสารภายนอก',
      '🏢 ผู้ที่กำลังวางระบบงานใหม่เพื่อเพิ่มศักยภาพการแข่งขันในตลาด',
    ],
    salesFn: (p) =>
      `พาร์ตเนอร์ที่ดีจะช่วยให้ธุรกิจคุณเดินหน้าได้ไวและมั่นใจขึ้น ยกระดับระบบงานของคุณวันนี้ด้วย ${p} ที่ออกแบบมาเพื่อคนทำธุรกิจอย่างแท้จริง`,
    ctaLead: '🤝 ต้องการคุยข้อมูลเชิงธุรกิจหรือขอคำแนะนำเฉพาะองค์กร ติดต่อทีมงานได้เลย',
  },
  {
    name: 'มุมเจาะลึกคุณภาพและความใส่ใจ (Craftsmanship & Detail)',
    emojis: ['🔍', '✨', '🎯', '📐', '🌟'],
    introFn: (p, h, page) =>
      `ความแตกต่างของงานที่ดูดีกับงานที่ดู "ใช่" อยู่ที่ความละเอียดในทุกขั้นตอน — "${h}" คือแนวคิดที่ ${page.name} ยึดถือในการดูแล ${p} ทุกชิ้นงาน เพื่อให้รายละเอียดเล็กน้อยที่สุดยังคงความเรียบร้อย คมชัด และสะท้อนมาตรฐานที่วางใจได้`,
    highlightsHeading: '🔍 รายละเอียดความใส่ใจที่คุณสัมผัสได้',
    highlightsPool: (p) => [
      `🎯 ใส่ใจการวางองค์ประกอบของ ${p} ให้สมดุลและดูสะอาดตาในทุกมุมมอง`,
      '🎯 ตรวจสอบความเรียบร้อยก่อนส่งมอบเพื่อลดข้อผิดพลาดที่หน้างาน',
      '🎯 เลือกแนวทางที่ส่งเสริมให้จุดสำคัญของงานโดดเด่นและอ่านเข้าใจง่าย',
      '🎯 ให้ความสำคัญกับความสอดคล้องของสีสัน สัดส่วน และโทนอารมณ์รวม',
      '🎯 พร้อมรับฟังความต้องการเฉพาะเพื่อให้ผลลัพธ์ออกมาตรงใจมากที่สุด',
    ],
    useCasesHeading: '📐 เหมาะสำหรับผู้ที่ให้ความสำคัญกับเรื่องใด',
    useCasesPool: (p) => [
      `🔍 งานที่ต้องการความประณีตสูงและไม่อยากให้เสียภาพลักษณ์จากรายละเอียดเล็กๆ`,
      `🔍 ลูกค้าที่ชอบความเรียบร้อยและต้องการตรวจสอบความเหมาะสมของ ${p} ก่อนเริ่มจริง`,
      '🔍 โปรเจกต์สำคัญที่มีผู้บริหาร ลูกค้า VIP หรือสื่อมวลชนร่วมรับชม',
      '🔍 แบรนด์ที่ยึดคุณภาพเป็นหัวใจหลักในการสื่อสารทุกช่องทาง',
    ],
    salesFn: (p) =>
      `เมื่อความประณีตถูกวางไว้เป็นอันดับหนึ่ง ผลลัพธ์ที่ได้ย่อมพูดแทนแบรนด์ของคุณได้เอง เลือก ${p} ที่ใส่ใจตั้งแต่จุดเริ่มต้น`,
    ctaLead: '🔍 อยากสอบถามรายละเอียดเชิงลึกหรือดูแนวทางงานจริง ทักแชทมาคุยกันได้เลย',
  },
  {
    name: 'มุมเร่งการตัดสินใจและโอกาสพิเศษ (Seasonal & Timely Action)',
    emojis: ['⏰', '🔥', '🎁', '📣', '⚡'],
    introFn: (p, h, page) =>
      `ช่วงเวลาดีๆ และโอกาสสำคัญไม่เคยรอใคร! หากคุณกำลังเตรียมแผนงานรอบใหม่และสะดุดตากับ "${h}" นี่คือจังหวะเหมาะที่จะเริ่มวางแผน ${p} ร่วมกับทีม ${page.name} ล่วงหน้า เพื่อให้ทุกอย่างพร้อมทันเวลาและออกมาน่าประทับใจที่สุด`,
    highlightsHeading: '⚡ ข้อดีของการเตรียมงานล่วงหน้าตั้งแต่วันนี้',
    highlightsPool: (p) => [
      `🔥 มีเวลาในการปรับแต่งรายละเอียด ${p} ให้ลงตัวที่สุดก่อนวันใช้งานจริง`,
      '🔥 วางแผนคิวงานและลำดับขั้นตอนได้อย่างราบรื่น ไม่ต้องเร่งรีบนาทีสุดท้าย',
      '🔥 เปิดโอกาสให้ทีมงานช่วยเสนอไอเดียเสริมที่ทำให้แคมเปญโดดเด่นยิ่งขึ้น',
      '🔥 เชื่อมโยงธีมงานเข้ากับเทศกาล โปรโมชัน หรือช่วงเวลาสำคัญได้พอดี',
      '🔥 พร้อมรับคำแนะนำเร่งด่วนเมื่อมีโจทย์เฉพาะหน้าที่ต้องรีบสรุป',
    ],
    useCasesHeading: '📣 เหมาะกับแผนงานช่วงไหนบ้าง',
    useCasesPool: (p) => [
      `⏰ แคมเปญประจำเดือน เทศกาล หรือวันสำคัญที่กำลังจะมาถึงเร็วๆ นี้`,
      `⏰ การเปิดตัวโปรเจกต์ใหม่ที่ต้องการ ${p} ให้พร้อมใช้งานทันกำหนด`,
      '⏰ ทีมงานที่ต้องการสรุปแนวทางและจองคิวล่วงหน้าเพื่อความอุ่นใจ',
      '⏰ ร้านค้าและแบรนด์ที่อยากชิงความได้เปรียบก่อนคู่แข่งในจังหวะสำคัญ',
    ],
    salesFn: (p) =>
      `ยิ่งวางแผนเร็ว ยิ่งมีตัวเลือกที่ดีและผลลัพธ์ที่สมบูรณ์แบบมากขึ้น เริ่มต้นเตรียม ${p} ของคุณตั้งแต่วันนี้เพื่อไม่พลาดทุกโอกาสสำคัญ`,
    ctaLead: '📲 เช็กคิวงานและปรึกษาการเตรียมงานล่วงหน้ากับทีมงานได้ทันทีทางช่องทางนี้',
  },
  {
    name: 'มุมรีวิวประสบการณ์และเช็กลิสต์ก่อนเลือก (Buyer Guide & Trust)',
    emojis: ['📋', '⭐', '👍', '🧭', '💬'],
    introFn: (p, h, page) =>
      `ก่อนตัดสินใจเลือกใช้ ${p} หลายคนอาจมีคำถามว่าควรเริ่มต้นดูจากตรงไหนดี — "${h}" จึงถูกหยิบยกมาเป็นแนวทางจาก ${page.name} เพื่อช่วยให้คุณเห็นภาพชัดขึ้นว่าสิ่งใดสำคัญที่สุดสำหรับการเลือกงานที่ตอบโจทย์และสบายใจที่สุด`,
    highlightsHeading: '📋 เช็กลิสต์จุดเด่นที่ควรมองหา',
    highlightsPool: (p) => [
      `⭐ ความชัดเจนของการสื่อสารและข้อมูลเกี่ยวกับ ${p} ก่อนตัดสินใจ`,
      '⭐ ความยืดหยุ่นในการปรับแนวทางให้เข้ากับโจทย์เฉพาะของผู้ใช้งาน',
      '⭐ มาตรฐานความเรียบร้อยและความสม่ำเสมอที่ตรวจสอบได้จริง',
      '⭐ การดูแลและให้คำแนะนำอย่างจริงใจตลอดกระบวนการทำงาน',
      '⭐ ความพร้อมในการต่อยอดเมื่อธุรกิจหรือกิจกรรมของคุณเติบโตขึ้น',
    ],
    useCasesHeading: '🧭 ใครบ้างที่ควรอ่านแนวทางนี้',
    useCasesPool: (p) => [
      `👍 ผู้ที่กำลังสั่งทำหรือเลือกใช้ ${p} เป็นครั้งแรกและอยากได้คำแนะนำที่เข้าใจง่าย`,
      '👍 ลูกค้าประจำที่อยากลองปรับรูปแบบใหม่ๆ ให้สดใหม่กว่าเดิม',
      '👍 ผู้รับผิดชอบโครงการที่ต้องสรุปข้อมูลเสนอทีมงานหรือผู้บริหาร',
      '👍 คนที่อยากได้ทีมงานคู่คิดมากกว่าผู้ให้บริการทั่วไป',
    ],
    salesFn: (p) =>
      `การมีข้อมูลที่ชัดเจนช่วยให้ทุกการตัดสินใจเป็นเรื่องง่าย มั่นใจได้มากขึ้นเมื่อวางใจให้เราช่วยดูแลเรื่อง ${p} ตั้งแต่ก้าวแรก`,
    ctaLead: '🧭 ยังมีข้อสงสัยส่วนไหนเพิ่มเติม ทักมาถามทีมงานแบบไม่มีค่าใช้จ่ายในการปรึกษาได้เลย',
  },
  {
    name: 'มุมสร้างความโดดเด่นบนโซเชียลและหน้าร้าน (Attention & Engagement)',
    emojis: ['📣', '👀', '✨', '📱', '💥'],
    introFn: (p, h, page) =>
      `ท่ามกลางข้อมูลมากมายในแต่ละวัน สิ่งที่ทำให้ลูกค้าหยุดสายตาและจำแบรนด์คุณได้คือ "ความชัดเจนและเอกลักษณ์" — "${h}" จึงเป็นจุดตั้งต้นของ ${p} จาก ${page.name} ที่ออกแบบมาเพื่อดึงดูดความสนใจและกระตุ้นการมีส่วนร่วมได้ทั้งออนไลน์และออฟไลน์`,
    highlightsHeading: '👀 จุดเด่นที่ช่วยดึงดูดสายตาและสร้างการจดจำ',
    highlightsPool: (p) => [
      `💥 สร้างจุดโฟกัสให้ ${p} โดดเด่นทันทีที่ผู้คนเดินผ่านหรือเลื่อนฟีดมาเห็น`,
      '💥 สื่อสารสาระสำคัญได้กระชับ ชวนติดตาม และกระตุ้นให้เกิดบทสนทนา',
      '💥 ช่วยให้ภาพถ่ายรีวิวหรือคอนเทนต์โปรโมทดูมีพลังและน่าแชร์มากยิ่งขึ้น',
      '💥 ปรับโทนการนำเสนอให้เข้ากับกลุ่มเป้าหมายเฉพาะกลุ่มได้อย่างแม่นยำ',
      '💥 เสริมประสบการณ์ที่ดีให้ลูกค้าจดจำชื่อแบรนด์ได้ง่ายขึ้น',
    ],
    useCasesHeading: '📱 เหมาะกับช่องทางและกิจกรรมใด',
    useCasesPool: (p) => [
      `📣 หน้าร้าน จุดขาย หรือบูธงานแฟร์ที่ต้องการเรียกความสนใจด้วย ${p}`,
      '📣 การทำคอนเทนต์เปิดตัวสินค้าใหม่บน Facebook และช่องทางออนไลน์',
      '📣 กิจกรรมกระตุ้นการมีส่วนร่วม ถ่ายภาพเช็กอิน หรือแชร์โมเมนต์หน้างาน',
      '📣 แบรนด์ที่ต้องการเปลี่ยนผู้พบเห็นทั่วไปให้กลายมาเป็นลูกค้าที่ทักสอบถาม',
    ],
    salesFn: (p) =>
      `เมื่อความโดดเด่นมาพร้อมเนื้อหาที่ตรงใจ โอกาสทางการขายก็เพิ่มขึ้นตามไปด้วย ให้ ${p} ช่วยสร้างจุดสนใจใหม่ๆ ให้กับแบรนด์ของคุณ`,
    ctaLead: '📲 อยากปั้นคอนเทนต์หรือชิ้นงานให้ปังกว่าเดิม ทักมาปรึกษาทีมงานของเราได้เลย',
  },
];

/**
 * Heuristic alignment check between Header, Product, and Page brand scope.
 */
function evaluateAlignment(page, productName, header) {
  const combinedHeader = String(header || '').toLowerCase();
  const combinedProduct = String(productName || '').toLowerCase();
  const brandScope = `${page.tagline || ''} ${page.brand_description || ''}`.toLowerCase();

  const onsiteWords = ['บูธสกรีน', 'ออกบูธ', 'สกรีนเสื้อนอกสถานที่', 'หน้างานอีเวนต์', 'กิจกรรมอีเวนต์', 'live screen'];
  const machineWords = ['ขายเครื่องพิมพ์', 'เครื่องพิมพ์ dtf', 'หัวพิมพ์', 'น้ำหมึก', 'หมึกพิมพ์', 'ซ่อมเครื่องพิมพ์'];
  const unrelatedWords = ['ก๋วยเตี๋ยว', 'ส้มตำ', 'ชานม', 'กาแฟ', 'รถยนต์', 'คอนโด', 'ลูกโป่ง'];

  const hasUnrelatedInHeader = unrelatedWords.some((w) => combinedHeader.includes(w) && !combinedProduct.includes(w));
  if (hasUnrelatedInHeader) {
    return {
      status: 'mismatch_warning',
      message: `Header "${header}" มีคำที่ดูไม่สอดคล้องกับสินค้า "${productName}" ของเพจ ${page.name} ระบบจึงปรับการเชื่อมโยงให้ปลอดภัยขึ้น และแนะนำหัวข้อใหม่ด้านล่าง`,
      suggested_header: `ยกระดับงาน ${productName} ให้โดดเด่นอย่างมืออาชีพกับ ${page.name}`,
    };
  }

  const isEventBrand = /อีเวนต์|ออกบูธ|นอกสถานที่/.test(brandScope);
  const isMachineBrand = /เครื่องพิมพ์|หมึกพิมพ์/.test(brandScope);

  if (isEventBrand && !isMachineBrand && machineWords.some((w) => combinedHeader.includes(w)) && !combinedProduct.includes('เครื่องพิมพ์')) {
    return {
      status: 'mismatch_warning',
      message: `Header มีคำเกี่ยวกับการขายเครื่องพิมพ์/หมึกพิมพ์ ซึ่งอาจไม่ตรงกับขอบเขตบริการของเพจ ${page.name}`,
      suggested_header: `สร้างสีสันให้งานอีเวนต์ด้วย ${productName} จาก ${page.name}`,
    };
  }

  if (!isEventBrand && onsiteWords.some((w) => combinedHeader.includes(w)) && !combinedProduct.includes('บูธ')) {
    return {
      status: 'mismatch_warning',
      message: `Header มีคำเกี่ยวกับบริการออกบูธสกรีนเสื้อนอกสถานที่ ซึ่งอาจไม่ตรงกับสินค้า "${productName}" ของเพจ ${page.name}`,
      suggested_header: `แนะนำ ${productName} คุณภาพจาก ${page.name}`,
    };
  }

  return {
    status: 'aligned',
    message: `Header สอดคล้องกับสินค้า "${productName}" และภาพลักษณ์ของเพจ ${page.name} พร้อมนำไปใช้สื่อสารเป็นแกนหลัก`,
    suggested_header: '',
  };
}

/**
 * Built-in Thai marketing copy generator for Demo Mode (and graceful fallback if API key is missing).
 * Rotates through 10 distinct narrative angles and injects user-provided productDetails faithfully.
 */
export function generateLocalDemo({
  page,
  productName,
  header,
  productDetails = '',
  angle = '',
  category = '',
  history = [],
  excludeAngles = [],
}) {
  const usedAngles = new Set([
    ...history.map((h) => String(h.angle || '').trim()).filter(Boolean),
    ...excludeAngles.map((a) => String(a || '').trim()).filter(Boolean),
  ]);

  let selectedTemplate = null;
  if (angle && !angle.includes('อัตโนมัติ')) {
    const matched = DEMO_ANGLES.find(
      (a) => a.name.toLowerCase().includes(angle.toLowerCase()) || angle.toLowerCase().includes(a.name.split('(')[0].trim().toLowerCase()),
    );
    if (matched && !usedAngles.has(matched.name)) {
      selectedTemplate = matched;
    }
  }

  if (!selectedTemplate) {
    const unused = DEMO_ANGLES.filter((a) => !usedAngles.has(a.name));
    const pool = unused.length > 0 ? unused : DEMO_ANGLES;
    const index = (history.length + excludeAngles.length) % pool.length;
    selectedTemplate = pool[index];
  }

  const chosenAngleName = angle && !angle.includes('อัตโนมัติ') && !usedAngles.has(angle)
    ? `${angle} (${selectedTemplate.name.split('(')[0].trim()})`
    : selectedTemplate.name;

  const alignment = evaluateAlignment(page, productName, header);

  // Parse factual user-provided details without inventing any specs/prices
  const rawFacts = String(productDetails || '')
    .split(/[\n,;•]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const baseHighlights = selectedTemplate.highlightsPool(productName);
  const factualHighlights = rawFacts.slice(0, 3).map((fact, idx) => {
    const emoji = selectedTemplate.emojis[idx % selectedTemplate.emojis.length];
    return `${emoji} ${fact} — ช่วยให้ใช้งาน ${productName} ได้ตรงตามความต้องการมากขึ้น`;
  });

  const highlights = [...factualHighlights, ...baseHighlights].slice(0, 5);
  const useCases = selectedTemplate.useCasesPool(productName).slice(0, 4);

  const topicHashtags = [
    `#${String(productName).replace(/\s+/g, '')}`,
    category ? `#${String(category).replace(/\s+/g, '')}` : '',
    '#รีวิวสินค้า',
    '#การตลาดออนไลน์',
    '#สินค้าและบริการ',
    '#คุณภาพดี',
    '#แนะนำบอกต่อ',
    '#พร้อมให้คำปรึกษา',
    '#ครบจบในที่เดียว',
  ].filter(Boolean);

  const intro = selectedTemplate.introFn(productName, header, page)
    + (rawFacts.length > 0 ? ` พร้อมจุดเด่นที่ระบุไว้อย่างครบถ้วน (${rawFacts.slice(0, 2).join(', ')}) เพื่อให้คุณเลือกใช้งานได้อย่างมั่นใจ` : '');

  return {
    alignment,
    strategy: {
      header_intent: `ใช้ "${header}" เป็นจุดดึงดูดความสนใจหลักและต่อยอดเข้าสู่คุณค่าของ ${productName}`,
      chosen_angle: chosenAngleName,
      differentiation_note:
        history.length > 0
          ? `หลีกเลี่ยง ${history.length} โพสต์เดิมในประวัติ โดยเปลี่ยนไปใช้โครงสร้าง "${selectedTemplate.name}" และเปิดเรื่องด้วยมุมใหม่`
          : `ใช้โครงสร้าง "${selectedTemplate.name}" เพื่อสร้างมาตรฐานแรกของสินค้านี้บนเพจ ${page.name}`,
    },
    sections: {
      header_line: `${selectedTemplate.emojis[0]} ${header}`,
      intro,
      highlights_heading: selectedTemplate.highlightsHeading,
      highlights,
      use_cases_heading: selectedTemplate.useCasesHeading,
      use_cases: useCases,
      sales_message: selectedTemplate.salesFn(productName, header),
      cta_lead_in: selectedTemplate.ctaLead,
    },
    topic_hashtags: topicHashtags,
    suggested_title: `${productName} - ${header}`.slice(0, 80),
  };
}
