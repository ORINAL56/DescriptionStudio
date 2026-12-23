import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export default function QualityPanel({
  result,
  page,
  onApplySuggestedHeader,
  onOpenPageSettings,
}) {
  const [showStrategy, setShowStrategy] = useState(true);

  if (!result) return null;

  const { alignment, strategy, similarity, structure, brand_safety, fallback_reason, contact_status, cta_key } = result;
  const uniquenessScore = similarity?.uniquenessScore ?? 100;

  const uniquenessColor =
    uniquenessScore >= 75
      ? 'bg-emerald-500'
      : uniquenessScore >= 50
      ? 'bg-amber-500'
      : 'bg-rose-500';

  const checks = structure?.checks || {};
  const checklistItems = [
    { label: 'Header + Emoji', ok: checks.hasHeader },
    { label: 'Introduction', ok: checks.hasIntro },
    { label: `จุดเด่น (${checks.highlightsCount || 0}/4–6)`, ok: checks.hasValidHighlights },
    { label: `การใช้งาน (${checks.useCasesCount || 0}/3–5)`, ok: checks.hasValidUseCases },
    { label: 'Sales Message', ok: checks.hasSalesMessage },
    { label: 'CTA ของเพจ', ok: checks.hasCta },
    { label: `Hashtags (${checks.hashtagsCount || 0}/10–15)`, ok: checks.hasValidHashtags },
    { label: `ความยาว (${checks.charCount || 0} ตัวอักษร)`, ok: checks.isRichLength },
  ];

  return (
    <div className="space-y-3">
      {contact_status?.hasPlaceholders && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">แจ้งเตือนก่อนนำไปโพสต์: ยังใช้ข้อมูลติดต่อแบบ Placeholder</div>
              <div className="mt-0.5 text-amber-900">
                กรุณาแก้ไข: {(contact_status.placeholderFields || []).join(', ')} ให้เป็นข้อมูลจริงของเพจ {page?.name || result.page_name} ก่อนเผยแพร่
              </div>
            </div>
          </div>
          {onOpenPageSettings && page?.id && (
            <button
              type="button"
              onClick={() => onOpenPageSettings(page.id)}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
            >
              แก้ไขข้อมูลติดต่อเพจนี้
            </button>
          )}
        </div>
      )}

      {fallback_reason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{fallback_reason}</span>
        </div>
      )}

      {/* Header Alignment Banner */}
      {alignment && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            alignment.status === 'mismatch_warning'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : alignment.status === 'adjusted'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {alignment.status === 'aligned' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle
                className={`h-4 w-4 shrink-0 mt-0.5 ${
                  alignment.status === 'mismatch_warning' ? 'text-rose-600' : 'text-amber-600'
                }`}
              />
            )}
            <div>
              <div className="font-semibold">
                {alignment.status === 'mismatch_warning'
                  ? 'แจ้งเตือน: Header อาจไม่สอดคล้องกับสินค้าหรือเพจ'
                  : alignment.status === 'adjusted'
                  ? 'ปรับโทน Header ให้เข้ากับสินค้า'
                  : 'Header สอดคล้องกับสินค้าและเพจ'}
              </div>
              <div className="mt-0.5 opacity-90">{alignment.message}</div>
              {alignment.suggested_header && (
                <div className="mt-1 font-medium">
                  แนะนำ Header: "{alignment.suggested_header}"
                </div>
              )}
            </div>
          </div>

          {alignment.suggested_header && onApplySuggestedHeader && (
            <button
              type="button"
              onClick={() => onApplySuggestedHeader(alignment.suggested_header)}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              ใช้ Header ที่แนะนำ
            </button>
          )}
        </div>
      )}

      {/* Metrics Row: Uniqueness & Brand Safety */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>ความสดใหม่ (ไม่ซ้ำประวัติเดิม)</span>
            <span className="text-sm font-bold text-slate-900">{uniquenessScore}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${uniquenessColor}`}
              style={{ width: `${uniquenessScore}%` }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            {similarity?.mostSimilar
              ? `เทียบกับโพสต์เก่า ${result.history_count || 1} รายการ (ใกล้เคียงสุด: "${similarity.mostSimilar.header}")`
              : 'ยังไม่มีประวัติเดิมของสินค้านี้ — เนื้อหาใหม่ 100%'}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold">
            <span className="flex items-center gap-2">
              {brand_safety?.safe ? (
                <>
                  <ShieldCheck className="h-4.5 w-4.5 text-emerald-600" />
                  <span className="text-emerald-800">Brand Isolation: ปลอดภัย 100%</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                  <span className="text-rose-800">พบคำที่ตรงกับแบรนด์อื่น</span>
                </>
              )}
            </span>
            {(cta_key || page?.cta_key) && (
              <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700">
                {cta_key || page?.cta_key}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5">
            {brand_safety?.safe
              ? 'ตรวจสอบแล้วไม่พบเบอร์โทร LINE เว็บไซต์ หรือแฮชแท็กของเพจอื่นปะปน'
              : `ตรวจพบ: ${(brand_safety?.violations || []).join(', ')}`}
          </div>
        </div>
      </div>

      {/* 7-Part Structure Checklist */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-700">
            มาตรฐานโครงสร้าง Description ({structure?.passedCount || 0}/{structure?.totalChecks || 8})
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {checklistItems.map((item) => (
            <span
              key={item.label}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                item.ok
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {item.label}
            </span>
          ))}
        </div>

        {structure?.unverifiedClaims?.length > 0 && (
          <div className="mt-2.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
            <strong>ข้อสังเกตตัวเลข:</strong> พบตัวเลข/คำอ้างอิง ({structure.unverifiedClaims.join(', ')}) กรุณาตรวจสอบว่าตรงกับข้อมูลจริงของสินค้า
          </div>
        )}
      </div>

      {/* Strategy Summary */}
      {strategy && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowStrategy((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer gap-2"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span className="truncate">กลยุทธ์และมุมการนำเสนอที่ AI เลือกใช้</span>
              {result.ai_provider && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                    result.ai_provider === 'demo'
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                  }`}
                >
                  {result.ai_provider === 'gemini'
                    ? `Gemini · ${result.ai_model}`
                    : result.ai_provider === 'deepseek'
                    ? `DeepSeek · ${result.ai_model}`
                    : result.ai_provider === 'custom'
                    ? `Custom · ${result.ai_model}`
                    : 'Demo (เทมเพลต)'}
                </span>
              )}
            </span>
            {showStrategy ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
          </button>
          {showStrategy && (
            <div className="px-4 pb-3 pt-1 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
              {strategy.chosen_angle && (
                <div>
                  <span className="font-semibold text-slate-800">มุมการนำเสนอ:</span> {strategy.chosen_angle}
                </div>
              )}
              {strategy.header_intent && (
                <div>
                  <span className="font-semibold text-slate-800">เจตนาของ Header:</span> {strategy.header_intent}
                </div>
              )}
              {strategy.differentiation_note && (
                <div>
                  <span className="font-semibold text-slate-800">ความต่างจากโพสต์เดิม:</span> {strategy.differentiation_note}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
