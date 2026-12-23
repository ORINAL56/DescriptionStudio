import React from 'react';
import { CalendarPlus, GripVertical, Inbox, Sparkles } from 'lucide-react';
import { PLANNER_STATUS_CONFIG } from '../../utils/plannerDates';

export default function UnscheduledPanel({
  items = [],
  onScheduleClick,
  onCreateNew,
}) {
  const handleDragStart = (e, item) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(
      'application/json',
      JSON.stringify({
        type: 'unscheduled_item',
        item,
      }),
    );
  };

  return (
    <aside className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col overflow-hidden h-full max-h-[820px]">
      <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-blue-600 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">Unscheduled Posts</h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
              {items.length}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            ลาก Description จากคลังไปวางบนวันที่ในปฏิทิน
          </p>
        </div>
      </div>

      <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
        {items.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <Sparkles className="h-7 w-7 text-slate-300 mx-auto" />
            <div className="text-xs font-semibold text-slate-600">
              ไม่มี Description ที่รอจัดลงปฏิทิน
            </div>
            <p className="text-[11px] text-slate-400">
              สร้าง Description ใหม่ หรือคลิกวันที่ในปฏิทินเพื่อเพิ่มแผนโพสต์ได้เลย
            </p>
            {onCreateNew && (
              <button
                type="button"
                onClick={onCreateNew}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
              >
                <CalendarPlus className="h-3.5 w-3.5" /> เพิ่มโพสต์ใหม่
              </button>
            )}
          </div>
        ) : (
          items.map((item) => {
            const statusCfg = PLANNER_STATUS_CONFIG[item.status] || PLANNER_STATUS_CONFIG.Draft;
            const accentColor = item.accent_color || '#2563EB';
            return (
              <div
                key={item.item_key}
                draggable
                onDragStart={(e) => handleDragStart(e, item)}
                className="group rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:shadow-xs transition-all p-3 cursor-grab active:cursor-grabbing space-y-2"
                style={{ borderLeftWidth: '4px', borderLeftColor: accentColor }}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 truncate">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: accentColor }}
                    />
                    <span className="truncate">{item.page_name}</span>
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusCfg.badgeClass}`}
                    >
                      {statusCfg.label}
                    </span>
                    <GripVertical className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-500" />
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold text-slate-900 truncate">{item.product_name}</div>
                  <div className="text-[11.5px] font-medium text-slate-700 line-clamp-1">
                    {item.header}
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 whitespace-pre-line">
                    {item.description_text}
                  </p>
                </div>

                <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-100">
                  <span className="text-[10.5px] text-slate-400">
                    {item.source === 'description' ? 'จากคลัง Description' : 'รอระบุวันโพสต์'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onScheduleClick?.(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <CalendarPlus className="h-3 w-3" /> จัดลงวัน
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
