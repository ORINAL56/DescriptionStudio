import React from 'react';
import { AlertTriangle, Calendar, X } from 'lucide-react';
import { formatThaiDate, PLANNER_STATUS_CONFIG } from '../../utils/plannerDates';

export default function DuplicateConfirmModal({
  open,
  duplicateResult,
  targetDate,
  actionLabel = 'ย้ายมาวันนี้',
  onCancel,
  onConfirm,
  submitting = false,
}) {
  if (!open || !duplicateResult) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div className="bg-white rounded-2xl border border-amber-200 shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 bg-amber-50 border-b border-amber-200">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-amber-950">
                แจ้งเตือนสินค้าโพสต์ซ้ำในเพจเดียวกัน
              </h3>
              <p className="text-xs text-amber-800 mt-0.5">
                พบประวัติหรือแผนการโพสต์สินค้านี้ภายในช่วง {duplicateResult.window_days} วัน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-amber-700 hover:bg-amber-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
            <div>
              <span className="text-slate-500">สินค้า:</span>{' '}
              <span className="font-bold text-slate-900">{duplicateResult.product_name}</span>
            </div>
            <div>
              <span className="text-slate-500">เพจ:</span>{' '}
              <span className="font-semibold text-slate-800">{duplicateResult.page_name}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-blue-600" />
              <span className="text-slate-500">วันที่กำลังกำหนด:</span>{' '}
              <span className="font-bold text-blue-700">{formatThaiDate(targetDate)}</span>
            </div>
            {duplicateResult.latest_date && (
              <div>
                <span className="text-slate-500">วันที่เคยโพสต์ / วางแผนล่าสุด:</span>{' '}
                <span className="font-bold text-amber-700">
                  {formatThaiDate(duplicateResult.latest_date)}
                </span>{' '}
                <span className="text-amber-600">
                  (ห่างกัน {duplicateResult.nearest_diff_days} วัน)
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2 max-h-44 overflow-y-auto">
            <div className="text-xs font-semibold text-slate-600">รายการที่ซ้ำในช่วงเวลาที่กำหนด:</div>
            {(duplicateResult.conflicts || []).map((c, idx) => {
              const cfg = PLANNER_STATUS_CONFIG[c.status] || PLANNER_STATUS_CONFIG.Planned;
              return (
                <div
                  key={`${c.source}-${c.id}-${idx}`}
                  className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{formatThaiDate(c.date)}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${cfg.badgeClass}`}>
                      {cfg.label}
                    </span>
                  </div>
                  <div className="text-slate-600 truncate">{c.header}</div>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-500">
            ระบบอนุญาตให้คุณยืนยันโพสต์ซ้ำได้หากต้องการย้ำโปรโมชันหรือเปลี่ยนมุมการนำเสนอ
          </p>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'กำลังดำเนินการ...' : `ยืนยัน${actionLabel} (โพสต์ซ้ำ)`}
          </button>
        </div>
      </div>
    </div>
  );
}
