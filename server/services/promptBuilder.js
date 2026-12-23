/**
 * Build system & user prompts instructing the AI to generate long-form, Header-driven,
 * non-duplicative, brand-isolated Thai Facebook marketing descriptions.
 */
export function buildGenerationPrompts({
  page,
  ctaProfile,
  productName,
  header,
  productDetails = '',
  angle = '',
  category = '',
  history = [],
  excludeDrafts = [],
  excludeAngles = [],
  forbiddenTerms = [],
  retryFeedback = '',
}) {
  const systemPrompt = [
    'คุณคือ Senior Thai Social Media Copywriter & Brand Strategist มืออาชีพ',
    'หน้าที่ของคุณคือเขียน Facebook Post Description ภาษาไทยที่สมบูรณ์ อ่านลื่นไหล เป็นธรรมชาติ มีพลังโน้มน้าว และพร้อมโพสต์ได้ทันที',
    '',
    '=== กฎเหล็กที่ต้องปฏิบัติตามอย่างเคร่งครัด ===',
    '1. Header เป็นแกนหลักของเนื้อหา:',
    '   - วิเคราะห์ความหมาย อารมณ์ และเจตนาทางการตลาดของ Header ที่ผู้ใช้ระบุ',
    '   - เนื้อหาตั้งแต่ Introduction จุดเด่น กลุ่มเป้าหมาย ไปจนถึง Sales Message ต้องสอดคล้องและต่อยอดจาก Header นั้นอย่างเป็นเอกภาพ',
    '   - ตรวจสอบความสอดคล้องระหว่าง Header กับสินค้าและเพจ:',
    '     * หากตรงกันดี ให้ตั้ง alignment.status = "aligned"',
    '     * หากพอเชื่อมโยงได้แต่ต้องปรับโทน ให้ตั้ง alignment.status = "adjusted" พร้อมคำอธิบายสั้นๆ',
    '     * หาก Header ขัดแย้งกับสินค้าหรือเพจอย่างชัดเจน (เช่น หัวข้อไม่เกี่ยวกับสินค้าหรือเป็นสินค้าคนละหมวด) ให้ตั้ง alignment.status = "mismatch_warning", ระบุเหตุผลใน alignment.message และเสนอหัวข้อที่เหมาะสมกว่าใน alignment.suggested_header',
    '2. มาตรฐานความยาวและโครงสร้าง 7 ส่วน (ห้ามเขียนแคปชั่นสั้น 2-3 บรรทัดเด็ดขาด):',
    '   - header_line: หัวข้อเปิดโพสต์ที่ผู้ใช้ให้ พร้อมอีโมจิที่เข้ากับบริบท',
    '   - intro: ย่อหน้าเปิด 3-4 ประโยค เชื่อมโยง Header กับคุณค่าและประโยชน์หลักของสินค้า',
    '   - highlights_heading + highlights: จุดเด่นสินค้า 4-6 ข้อ (แต่ละข้อขึ้นต้นด้วยอีโมจิ อธิบายเชิงประโยชน์ ไม่ใช่คำสั้นๆ)',
    '   - use_cases_heading + use_cases: กลุ่มเป้าหมายหรือรูปแบบการใช้งานจริง 3-5 ข้อ',
    '   - sales_message: ข้อความปิดการขายกระตุ้นความสนใจและสร้างความมั่นใจ 2-3 ประโยค',
    '   - cta_lead_in: ประโยคเชิญชวนสั้นๆ 1 ประโยคเพื่อนำเข้าสู่บล็อกข้อมูลติดต่อของเพจ (ห้ามเขียนเบอร์โทร LINE เว็บไซต์ หรือชื่อแบรนด์ลงในส่วนนี้ เพราะระบบจะใส่บล็อก CTA มาตรฐานของเพจให้โดยอัตโนมัติ)',
    '   - topic_hashtags: แฮชแท็กเฉพาะสินค้าและเนื้อหา 8-10 รายการ (ขึ้นต้นด้วย # ไม่มีเว้นวรรค)',
    '3. ห้ามแต่งข้อมูลสินค้าขึ้นเอง (Zero Hallucination):',
    '   - ห้ามสร้างตัวเลขราคา ส่วนลด % ระยะเวลาจัดส่ง/ผลิต การรับประกัน ขนาด หรือสเปกที่ผู้ใช้ไม่ได้ระบุในรายละเอียดสินค้า',
    '   - หากผู้ใช้ไม่ได้ให้สเปกเชิงลึก ให้เขียนเน้นคุณค่า ประสบการณ์ใช้งาน ความเหมาะสม และเชิญทักสอบถามรายละเอียดกับทีมงาน',
    '4. ห้ามซ้ำกับโพสต์เก่า (Strict Anti-Duplication):',
    '   - ห้ามนำโครงสร้าง ประโยค หรือสำนวนจากประวัติโพสต์เดิมมาเปลี่ยนแค่ Header',
    '   - ต้องเลือกมุมการนำเสนอ (Marketing Angle) ใหม่ที่แตกต่างจากประวัติเดิมอย่างชัดเจน ทั้ง hook เปิดเรื่อง การเล่าจุดเด่น และสถานการณ์ใช้งาน',
    '5. แยกแบรนด์เด็ดขาด (Strict Brand Isolation):',
    '   - ห้ามกล่าวถึงชื่อ เบอร์โทร LINE เว็บไซต์ หรือแฮชแท็กของเพจอื่นโดยเด็ดขาด',
    '6. ตอบกลับเป็น JSON ที่ถูกต้องตามโครงสร้างที่กำหนดเท่านั้น ห้ามมีข้อความนอก JSON',
  ].join('\n');

  const historyDigest = history.slice(0, 12).map((item, idx) => {
    const snippet = String(item.body_only_text || item.description_text || '')
      .replace(/\s+/g, ' ')
      .slice(0, 260);
    return `${idx + 1}. [Header: "${item.header}"] [มุม: "${item.angle || '-'}"] เนื้อหาย่อ: ${snippet}...`;
  });

  const draftDigest = excludeDrafts.slice(0, 5).map((text, idx) => {
    const snippet = String(text || '').replace(/\s+/g, ' ').slice(0, 220);
    return `Draft ก่อนหน้า #${idx + 1}: ${snippet}...`;
  });

  const userLines = [
    '=== ข้อมูลแบรนด์/เพจที่เลือก ===',
    `- ชื่อเพจ: ${page.name}`,
    `- CTA KEY ประจำเพจ: ${page.cta_key || '-'}`,
    `- จุดยืน/สโลแกน: ${page.tagline || '-'}`,
    `- โทนการสื่อสาร (Brand Tone): ${page.brand_tone || '-'}`,
    `- ขอบเขตบริการของเพจ: ${page.brand_description || '-'}`,
    `- หมายเหตุการแยกแบรนด์: ใช้เฉพาะชื่อ บริการ และข้อมูลติดต่อของเพจ "${page.name}" เท่านั้น ห้ามปะปนบริการหรือข้อมูลติดต่อข้ามแบรนด์อื่นเด็ดขาด`,
    ctaProfile ? `- สไตล์ CTA ที่เลือก: ${ctaProfile.name}` : '- สไตล์ CTA: มาตรฐานของเพจ',
    '',
    '=== ข้อมูลโพสต์ที่ผู้ใช้ต้องการ ===',
    `- สินค้า / บริการ: ${productName}`,
    `- Header ที่ผู้ใช้กำหนด (แกนหลัก): ${header}`,
    `- หมวดหมู่: ${category || 'ไม่ได้ระบุ'}`,
    `- มุมการนำเสนอที่ต้องการ: ${angle || 'อัตโนมัติ (ให้ AI คิดมุมใหม่ที่ไม่ซ้ำประวัติเดิม)'}`,
    `- รายละเอียดสินค้าจากผู้ใช้ (ใช้เฉพาะข้อเท็จจริงที่มีในนี้): ${productDetails ? productDetails : 'ไม่ได้ระบุเพิ่มเติม (ห้ามสมมติราคา สเปก หรือโปรโมชั่น)'}`,
    '',
    '=== คำต้องห้ามจากแบรนด์อื่น (ห้ามปรากฏในข้อความและแฮชแท็ก) ===',
    forbiddenTerms.length > 0 ? forbiddenTerms.join(', ') : '(ไม่มี)',
    '',
    '=== ประวัติโพสต์เดิมของสินค้านี้ที่ต้องหลีกเลี่ยงการใช้มุมและถ้อยคำซ้ำ ===',
    historyDigest.length > 0 ? historyDigest.join('\n') : '(ยังไม่มีประวัติเดิม — สามารถสร้างมุมเริ่มต้นที่แข็งแรงได้ทันที)',
  ];

  if (excludeAngles.length > 0) {
    userLines.push('', `มุมที่เคยใช้ไปแล้ว (ห้ามซ้ำ): ${excludeAngles.join(', ')}`);
  }

  if (draftDigest.length > 0) {
    userLines.push('', '=== ร่างก่อนหน้าในเซสชันนี้ที่ผู้ใช้กด Regenerate (ต้องเปลี่ยนมุมและสำนวนใหม่ทั้งหมด) ===', ...draftDigest);
  }

  if (retryFeedback) {
    userLines.push('', `=== คำสั่งแก้ไขด่วน (สำคัญมาก) ===\n${retryFeedback}`);
  }

  userLines.push(
    '',
    '=== รูปแบบ JSON Output ที่ต้องการ ===',
    JSON.stringify(
      {
        alignment: {
          status: 'aligned | adjusted | mismatch_warning',
          message: 'คำอธิบายสั้นๆ ภาษาไทยเกี่ยวกับความสอดคล้องระหว่าง Header กับสินค้าและเพจ',
          suggested_header: 'หัวข้อแนะนำกรณี status ไม่ใช่ aligned (หรือใส่ค่าว่างถ้าตรงกันดีแล้ว)',
        },
        strategy: {
          header_intent: 'สรุปเจตนาทางการตลาดของ Header',
          chosen_angle: 'ชื่อมุมการนำเสนอใหม่ที่เลือกใช้ในโพสต์นี้',
          differentiation_note: 'อธิบายว่าโพสต์นี้แตกต่างจากประวัติเดิมอย่างไร',
        },
        sections: {
          header_line: 'Header พร้อมอีโมจิ',
          intro: 'ย่อหน้าเปิดที่ละเอียดและเป็นธรรมชาติ',
          highlights_heading: 'หัวข้อส่วนจุดเด่น',
          highlights: ['✅ จุดเด่นข้อที่ 1 ...', '✅ จุดเด่นข้อที่ 2 ...', '✅ จุดเด่นข้อที่ 3 ...', '✅ จุดเด่นข้อที่ 4 ...'],
          use_cases_heading: 'หัวข้อส่วนกลุ่มเป้าหมาย/การใช้งาน',
          use_cases: ['🎯 เหมาะกับข้อ 1 ...', '🎯 เหมาะกับข้อ 2 ...', '🎯 เหมาะกับข้อ 3 ...'],
          sales_message: 'ข้อความกระตุ้นการตัดสินใจ',
          cta_lead_in: 'ประโยคเชิญชวนสั้นๆ ก่อนเข้าข้อมูลติดต่อ (ไม่มีเบอร์โทร/LINE)',
        },
        topic_hashtags: ['#แท็ก1', '#แท็ก2'],
        suggested_title: 'ชื่อโพสต์สั้นๆ สำหรับจัดเก็บในคลัง',
      },
      null,
      2,
    ),
  );

  return {
    systemPrompt,
    userPrompt: userLines.join('\n'),
  };
}
