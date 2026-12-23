import React, { useState } from 'react';
import { Edit3, Eye, Globe, MessageCircle, Share2, ThumbsUp } from 'lucide-react';

export default function FacebookPreview({
  page,
  content,
  onChangeContent,
  readOnly = false,
  defaultMode = 'preview',
}) {
  const [mode, setMode] = useState(defaultMode);

  const initials = (page?.name || 'FB')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const charCount = (content || '').length;
  const lineCount = content ? content.split('\n').length : 0;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50/70">
        <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            ตัวอย่างโพสต์ Facebook
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'edit' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" />
              แก้ไขข้อความโดยตรง
            </button>
          )}
        </div>

        <div className="text-xs text-slate-500">
          {charCount.toLocaleString()} ตัวอักษร · {lineCount} บรรทัด
        </div>
      </div>

      {mode === 'preview' ? (
        <div className="p-4 sm:p-5 bg-slate-100/70">
          <div className="max-w-xl mx-auto bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {/* FB Post Header */}
            <div className="flex items-center gap-3 p-4 pb-3">
              <div
                className="h-10 w-10 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-xs"
                style={{ backgroundColor: page?.accent_color || '#2563EB' }}
              >
                {initials}
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900 truncate">
                  {page?.name || 'เลือกเพจ'}
                </div>
                <div className="flex items-center gap-1 text-xs text-slate-500">
                  <span>เมื่อสักครู่</span>
                  <span>·</span>
                  <Globe className="h-3 w-3" />
                  <span>สาธารณะ</span>
                </div>
              </div>
            </div>

            {/* FB Post Body */}
            <div className="px-4 pb-4 text-[14.5px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
              {content || 'ยังไม่มีเนื้อหา กดปุ่ม "Generate Description" เพื่อสร้างโพสต์ใหม่'}
            </div>

            {/* FB Post Footer Bar */}
            <div className="border-t border-slate-100 px-4 py-2.5 flex items-center justify-around text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5 py-1">
                <ThumbsUp className="h-4 w-4" /> ถูกใจ
              </span>
              <span className="flex items-center gap-1.5 py-1">
                <MessageCircle className="h-4 w-4" /> แสดงความคิดเห็น
              </span>
              <span className="flex items-center gap-1.5 py-1">
                <Share2 className="h-4 w-4" /> แชร์
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4">
          <textarea
            value={content}
            onChange={(e) => onChangeContent?.(e.target.value)}
            rows={18}
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="แก้ไข Description ที่นี่..."
          />
        </div>
      )}
    </div>
  );
}
