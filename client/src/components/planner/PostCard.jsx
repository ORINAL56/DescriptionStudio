import React, { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Copy,
  Edit3,
  Film,
  GripVertical,
  Image as ImageIcon,
  Play,
} from 'lucide-react';
import { formatThaiShortDate, PLANNER_STATUS_CONFIG } from '../../utils/plannerDates';

function renderPlatformPills(publishResults = {}) {
  const pills = [];
  const fb = publishResults?.facebook;
  if (fb?.status === 'published') pills.push({ key: 'fb', text: 'FB ✓', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' });
  else if (fb?.status === 'scheduled') pills.push({ key: 'fb', text: 'FB ⏰', cls: 'bg-blue-50 text-blue-700 border-blue-200' });
  else if (fb?.status === 'failed') pills.push({ key: 'fb', text: 'FB !', cls: 'bg-rose-50 text-rose-700 border-rose-200' });

  const yt = publishResults?.youtube;
  if (yt?.status === 'published') pills.push({ key: 'yt', text: 'YT ✓', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' });
  else if (yt?.status === 'scheduled') pills.push({ key: 'yt', text: 'YT ⏰', cls: 'bg-rose-50 text-rose-700 border-rose-200' });
  else if (yt?.status === 'failed') pills.push({ key: 'yt', text: 'YT !', cls: 'bg-rose-100 text-rose-800 border-rose-300' });

  return pills;
}

export default function PostCard({
  post,
  compact = false,
  onClick,
  onDragStart,
  onQuickCopy,
  onQuickEdit,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const statusCfg = PLANNER_STATUS_CONFIG[post.status] || PLANNER_STATUS_CONFIG.Planned;
  const accentColor = post.accent_color || '#2563EB';
  const hasDuplicate = Boolean(post.duplicate_warning?.is_duplicate);
  const mediaCount = Array.isArray(post.media_items)
    ? post.media_items.filter((m) => m.kind === 'image').length
    : 0;
  const isVideo = post.media_type === 'video';
  const videoCoverUrl = isVideo
    ? post.media_items?.find((m) => m.kind === 'thumbnail')?.url || post.image_url || ''
    : '';
  const platformPills = renderPlatformPills(post.publish_results);

  const handleDragStart = (e) => {
    setIsDragging(true);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(
      'application/json',
      JSON.stringify({
        type: 'planner_post',
        id: post.id,
        post,
      }),
    );
    onDragStart?.(post);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  if (compact) {
    return (
      <div
        role="button"
        tabIndex={0}
        draggable
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(post);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick?.(post);
          }
        }}
        className={`group relative rounded-lg border border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-xs transition-all cursor-grab active:cursor-grabbing overflow-hidden text-left ${
          isDragging ? 'opacity-45 scale-[0.98] ring-2 ring-blue-400' : ''
        }`}
        style={{ borderLeftWidth: '3px', borderLeftColor: accentColor }}
        title={`${post.product_name} — ${post.header} (${post.page_name})`}
      >
        <div className="px-2 py-1.5 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border leading-none ${statusCfg.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusCfg.dotClass}`} />
              {statusCfg.englishLabel}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {hasDuplicate && (
                <span
                  title={`สินค้าโพสต์ซ้ำในช่วงที่กำหนด (ล่าสุด ${formatThaiShortDate(post.duplicate_warning.latest_date)})`}
                  className="inline-flex items-center text-amber-600"
                >
                  <AlertTriangle className="h-3 w-3" />
                </span>
              )}
              {post.planned_time && (
                <span className="text-[10px] font-medium text-slate-500">{post.planned_time}</span>
              )}
            </div>
          </div>

          <div className="text-[11px] font-bold text-slate-900 truncate leading-tight">
            {post.product_name}
          </div>

          <div className="text-[10.5px] text-slate-600 truncate leading-tight">
            {post.header}
          </div>

          <div className="flex items-center justify-between gap-1 pt-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 truncate">
              <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: accentColor }} />
              <span className="truncate">{post.page_name}</span>
            </span>
            {isVideo ? (
              <Film className="h-3 w-3 text-rose-500 shrink-0" />
            ) : (post.image_url || mediaCount > 0) ? (
              <ImageIcon className="h-3 w-3 text-slate-400 shrink-0" />
            ) : null}
          </div>
          {platformPills.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {platformPills.map((pl) => (
                <span
                  key={pl.key}
                  className={`px-1 py-0.5 rounded border text-[9px] font-bold leading-none ${pl.cls}`}
                >
                  {pl.text}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(post);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.(post);
        }
      }}
      className={`group relative rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition-all cursor-grab active:cursor-grabbing overflow-hidden text-left ${
        isDragging ? 'opacity-45 scale-[0.98] ring-2 ring-blue-400' : ''
      }`}
      style={{ borderLeftWidth: '4px', borderLeftColor: accentColor }}
    >
      <div className="p-2.5 space-y-2">
        {/* Top Row: Status + Time + Hover Quick Actions + Drag Grip */}
        <div className="flex items-center justify-between gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${statusCfg.badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusCfg.dotClass}`} />
            {statusCfg.label}
          </span>

          <div className="flex items-center gap-0.5 shrink-0">
            {post.planned_time && (
              <span className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded font-mono mr-0.5">
                <Clock className="h-2.5 w-2.5" />
                {post.planned_time}
              </span>
            )}
            {onQuickCopy && (
              <button
                type="button"
                title="คัดลอกแคปชั่น"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickCopy(post);
                }}
                className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
              >
                <Copy className="h-3 w-3" />
              </button>
            )}
            {onQuickEdit && (
              <button
                type="button"
                title="แก้ไขโพสต์"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickEdit(post);
                }}
                className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
              >
                <Edit3 className="h-3 w-3" />
              </button>
            )}
            <span title="ลากเพื่อย้ายวัน" className="inline-flex items-center text-slate-300 group-hover:text-slate-500">
              <GripVertical className="h-3.5 w-3.5 shrink-0" />
            </span>
          </div>
        </div>

        {/* Optional Thumbnail / Video Cover indicator */}
        {isVideo ? (
          videoCoverUrl ? (
            <div className="relative h-20 w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-200">
              <img
                src={videoCoverUrl}
                alt={post.product_name}
                className="h-full w-full object-cover opacity-90"
                loading="lazy"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/80 text-white text-[10px] font-bold shadow-xs">
                  <Play className="h-2.5 w-2.5 fill-current" />
                  วิดีโอ · มีปก
                </span>
              </span>
            </div>
          ) : (
            <div className="relative h-12 w-full rounded-lg bg-slate-900 text-white flex items-center justify-center gap-1.5 text-[11px] font-semibold">
              <Film className="h-4 w-4 text-rose-400" />
              วิดีโอพร้อมอัปโหลด
            </div>
          )
        ) : post.image_url ? (
          <div className="relative h-20 w-full rounded-lg overflow-hidden bg-slate-100 border border-slate-100">
            <img
              src={post.image_url}
              alt={post.product_name}
              className="h-full w-full object-cover"
              loading="lazy"
            />
            {mediaCount > 1 && (
              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-bold">
                {mediaCount} รูป
              </span>
            )}
          </div>
        ) : null}

        {/* Product Name & Header */}
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-slate-900 line-clamp-1 leading-snug">
            {post.product_name}
          </div>
          <div className="text-[11.5px] text-slate-600 line-clamp-2 leading-snug">
            {post.header}
          </div>
        </div>

        {/* Footer: Page Badge & Duplicate Warning */}
        <div className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-700 truncate max-w-full">
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: accentColor }} />
            <span className="truncate">{post.page_name}</span>
          </span>

          {platformPills.map((pl) => (
            <span
              key={pl.key}
              className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${pl.cls}`}
            >
              {pl.text}
            </span>
          ))}

          {hasDuplicate && (
            <span
              title={`เคยโพสต์/วางแผนในเพจนี้เมื่อ ${formatThaiShortDate(post.duplicate_warning.latest_date)}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-700"
            >
              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
              ซ้ำ {post.duplicate_warning.nearest_diff_days ?? 0} วัน
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
