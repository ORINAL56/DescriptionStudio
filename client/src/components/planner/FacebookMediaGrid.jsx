import React, { useMemo } from 'react';
import { ArrowLeft, ArrowRight, LayoutGrid, Star, Trash2 } from 'lucide-react';

/**
 * Predict Facebook's automatic multi-photo feed layout template from the photo count
 * and the natural aspect ratio (width / height) of the first (lead) image.
 */
export function detectFacebookLayout(items = []) {
  const count = items.length;
  if (count === 0) {
    return { kind: 'empty', label: 'ยังไม่มีรูปภาพ', hint: '' };
  }
  const lead = items[0];
  const w = Number(lead?.width || 0);
  const h = Number(lead?.height || 0);
  const ratio = w > 0 && h > 0 ? w / h : 1;
  const dimText = w > 0 && h > 0 ? ` · รูปแรก ${w}×${h}` : '';

  if (count === 1) {
    const orient = ratio > 1.2 ? 'แนวนอน' : ratio < 0.85 ? 'แนวตั้ง' : 'จัตุรัส';
    return {
      kind: 'single',
      label: `Template รูปเดี่ยว (${orient})${dimText}`,
      hint: 'แสดงภาพเดี่ยวเต็มความกว้างตามสัดส่วนจริง',
    };
  }

  if (count === 2) {
    if (ratio > 1.15) {
      return {
        kind: '2-stack',
        label: `Template 2 รูปแนวนอน (บน-ล่าง)${dimText}`,
        hint: 'รูปแรกเป็นแนวนอน Facebook จะจัดวางแบบซ้อนบน-ล่าง',
      };
    }
    return {
      kind: '2-side',
      label: `Template 2 รูปแนวตั้ง/จัตุรัส (ซ้าย-ขวา)${dimText}`,
      hint: 'รูปแรกเป็นแนวตั้งหรือจัตุรัส Facebook จะจัดวางคู่กันซ้าย-ขวา',
    };
  }

  if (count === 3) {
    if (ratio > 1.15) {
      return {
        kind: '3-top',
        label: `Template 1+2 แนวนอน (1 ใหญ่บน + 2 เล็กล่าง)${dimText}`,
        hint: 'รูปแรกแนวนอนจะได้เลย์เอาต์พาดบนเต็มกว้าง และรูป 2–3 เรียงด้านล่าง',
      };
    }
    return {
      kind: '3-left',
      label: `Template 1+2 แนวตั้ง/จัตุรัส (1 ใหญ่ซ้าย + 2 เล็กขวา)${dimText}`,
      hint: 'รูปแรกแนวตั้ง/จัตุรัสจะได้เลย์เอาต์ใหญ่ด้านซ้าย และรูป 2–3 เรียงด้านขวา',
    };
  }

  // 4 or more photos
  if (ratio > 1.2) {
    return {
      kind: '4-top',
      label: `Template 1+3 แนวนอน (1 ใหญ่บน + 3 เล็กล่าง)${dimText}`,
      hint: 'รูปแรกแนวนอนจะได้เลย์เอาต์ภาพหลักใหญ่ด้านบน และรูปย่อย 3 ช่องด้านล่าง',
    };
  }
  if (ratio < 0.85) {
    return {
      kind: '4-left',
      label: `Template 1+3 แนวตั้ง (1 ใหญ่ซ้าย + 3 เล็กขวา)${dimText}`,
      hint: 'รูปแรกแนวตั้งจะได้เลย์เอาต์ภาพหลักสูงด้านซ้าย และรูปย่อย 3 ช่องด้านขวา',
    };
  }
  return {
    kind: '4-grid',
    label: `Template ตาราง 2×2 เท่ากัน${dimText}`,
    hint: 'รูปแรกเป็นจัตุรัส (1:1) จะได้กริด 2×2 ที่สมดุลและตัดขอบน้อยที่สุด',
  };
}

function Tile({ item, index, extraCount = 0, className = '' }) {
  return (
    <div className={`relative overflow-hidden bg-slate-200 ${className}`}>
      <img
        src={item.url}
        alt={item.original_name || `รูปที่ ${index + 1}`}
        className="w-full h-full object-cover"
      />
      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-900/65 text-white text-[10px] font-bold">
        {index + 1}
      </span>
      {extraCount > 0 && (
        <div className="absolute inset-0 bg-slate-900/55 flex items-center justify-center text-white font-bold text-2xl">
          +{extraCount}
        </div>
      )}
    </div>
  );
}

export default function FacebookMediaGrid({
  items = [],
  editable = false,
  onReorder,
  onRemove,
}) {
  const layout = useMemo(() => detectFacebookLayout(items), [items]);
  if (!items || items.length === 0) return null;

  const extraCount = items.length > 4 ? items.length - 4 : 0;

  const moveItem = (fromIdx, toIdx) => {
    if (!onReorder || toIdx < 0 || toIdx >= items.length || fromIdx === toIdx) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onReorder(next);
  };

  const makePrimary = (idx) => {
    if (!onReorder || idx === 0) return;
    const next = [...items];
    const [moved] = next.splice(idx, 1);
    next.unshift(moved);
    onReorder(next);
  };

  return (
    <div className="space-y-2.5">
      {/* Layout Template Prediction Banner */}
      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-[11px] text-blue-900 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <LayoutGrid className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          {layout.label}
        </span>
        {layout.hint && <span className="text-blue-700">{layout.hint}</span>}
      </div>

      {/* Live Facebook Grid Preview */}
      <div className="rounded-xl overflow-hidden border border-slate-200 bg-white">
        {layout.kind === 'single' && (
          <Tile item={items[0]} index={0} className="w-full max-h-80 aspect-[4/3]" />
        )}

        {layout.kind === '2-stack' && (
          <div className="grid grid-rows-2 gap-1 h-72">
            <Tile item={items[0]} index={0} className="w-full h-full" />
            <Tile item={items[1]} index={1} className="w-full h-full" />
          </div>
        )}

        {layout.kind === '2-side' && (
          <div className="grid grid-cols-2 gap-1 h-64">
            <Tile item={items[0]} index={0} className="w-full h-full" />
            <Tile item={items[1]} index={1} className="w-full h-full" />
          </div>
        )}

        {layout.kind === '3-top' && (
          <div className="grid grid-rows-2 gap-1 h-72">
            <Tile item={items[0]} index={0} className="w-full h-full" />
            <div className="grid grid-cols-2 gap-1 h-full">
              <Tile item={items[1]} index={1} className="w-full h-full" />
              <Tile item={items[2]} index={2} className="w-full h-full" />
            </div>
          </div>
        )}

        {layout.kind === '3-left' && (
          <div className="grid grid-cols-2 gap-1 h-72">
            <Tile item={items[0]} index={0} className="w-full h-full" />
            <div className="grid grid-rows-2 gap-1 h-full">
              <Tile item={items[1]} index={1} className="w-full h-full" />
              <Tile item={items[2]} index={2} className="w-full h-full" />
            </div>
          </div>
        )}

        {layout.kind === '4-top' && (
          <div className="grid grid-rows-3 gap-1 h-80">
            <Tile item={items[0]} index={0} className="row-span-2 w-full h-full" />
            <div className="grid grid-cols-3 gap-1 h-full">
              <Tile item={items[1]} index={1} className="w-full h-full" />
              <Tile item={items[2]} index={2} className="w-full h-full" />
              <Tile item={items[3]} index={3} extraCount={extraCount} className="w-full h-full" />
            </div>
          </div>
        )}

        {layout.kind === '4-left' && (
          <div className="grid grid-cols-3 gap-1 h-80">
            <Tile item={items[0]} index={0} className="col-span-2 w-full h-full" />
            <div className="grid grid-rows-3 gap-1 h-full">
              <Tile item={items[1]} index={1} className="w-full h-full" />
              <Tile item={items[2]} index={2} className="w-full h-full" />
              <Tile item={items[3]} index={3} extraCount={extraCount} className="w-full h-full" />
            </div>
          </div>
        )}

        {layout.kind === '4-grid' && (
          <div className="grid grid-cols-2 grid-rows-2 gap-1 h-72">
            <Tile item={items[0]} index={0} className="w-full h-full" />
            <Tile item={items[1]} index={1} className="w-full h-full" />
            <Tile item={items[2]} index={2} className="w-full h-full" />
            <Tile item={items[3]} index={3} extraCount={extraCount} className="w-full h-full" />
          </div>
        )}
      </div>

      {/* Reorderable thumbnail strip when editing */}
      {editable && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {items.map((item, idx) => (
              <div
                key={`${item.filename || item.url}-${idx}`}
                className={`rounded-lg border bg-white p-1.5 space-y-1.5 ${
                  idx === 0 ? 'border-blue-400 ring-1 ring-blue-100' : 'border-slate-200'
                }`}
              >
                <div className="relative h-16 rounded overflow-hidden bg-slate-100">
                  <img
                    src={item.url}
                    alt={item.original_name || `รูปที่ ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[9px] font-bold">
                    {idx === 0 ? '#1 หลัก' : `#${idx + 1}`}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 truncate text-center">
                  {item.width > 0 && item.height > 0 ? `${item.width}×${item.height}` : item.original_name || 'URL'}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, idx - 1)}
                    title="เลื่อนซ้าย"
                    className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowLeft className="h-3 w-3 text-slate-600" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => makePrimary(idx)}
                    title="ตั้งเป็นรูปหลัก (#1)"
                    className="p-1 rounded border border-slate-200 hover:bg-amber-50 disabled:opacity-30 cursor-pointer"
                  >
                    <Star className={`h-3 w-3 ${idx === 0 ? 'text-amber-500 fill-amber-400' : 'text-slate-500'}`} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, idx + 1)}
                    title="เลื่อนขวา"
                    className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowRight className="h-3 w-3 text-slate-600" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove?.(idx, item)}
                    title="ลบรูปนี้"
                    className="p-1 rounded border border-rose-200 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3 text-rose-600" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10.5px] text-slate-500">
            💡 เคล็ดลับ Template Facebook (4+ รูป): <b>รูปแรกแนวนอน</b> = 1 ใหญ่บน+3 เล็กล่าง · <b>รูปแรกแนวตั้ง</b> = 1 ใหญ่ซ้าย+3 เล็กขวา · <b>รูปแรก 1:1</b> = ตาราง 2×2
          </p>
        </div>
      )}
    </div>
  );
}
