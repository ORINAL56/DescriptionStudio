import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarArrowUp,
  CheckCircle2,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api, downloadFile } from '../../api/client';
import FacebookPreview from '../FacebookPreview';
import { formatThaiDate, PLANNER_STATUS_CONFIG } from '../../utils/plannerDates';
import FacebookMediaGrid from './FacebookMediaGrid';

export default function PostDetailModal({
  post,
  pages = [],
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onStatusChange,
  onQuickMoveDate,
  onPublished,
  onReuseProduct,
  notify,
}) {
  const [moveDate, setMoveDate] = useState(post?.planned_date || '');
  const [moving, setMoving] = useState(false);
  const [selectedPlatforms, setSelectedPlatforms] = useState(['facebook']);
  const [publishMode, setPublishMode] = useState('auto');
  const [publishing, setPublishing] = useState(false);
  const [republishConfirm, setRepublishConfirm] = useState(null);

  useEffect(() => {
    setMoveDate(post?.planned_date || '');
    setRepublishConfirm(null);
    if (post) {
      const init = Array.isArray(post.target_platforms) && post.target_platforms.length > 0
        ? post.target_platforms.filter((p) => (post.media_type === 'video' ? true : p !== 'youtube'))
        : ['facebook'];
      setSelectedPlatforms(init.length > 0 ? init : ['facebook']);
    }
  }, [post]);

  const ownerPage = useMemo(
    () => pages.find((p) => Number(p.id) === Number(post?.page_id)) || null,
    [pages, post?.page_id],
  );

  if (!post) return null;

  const statusCfg = PLANNER_STATUS_CONFIG[post.status] || PLANNER_STATUS_CONFIG.Planned;
  const accentColor = post.accent_color || '#2563EB';
  const hasDuplicate = Boolean(post.duplicate_warning?.is_duplicate);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(post.description_text || '');
      if (post.has_placeholder_warning) {
        notify('success', 'คัดลอกข้อความแล้ว — อย่าลืมเปลี่ยนข้อมูลติดต่อ Placeholder ก่อนนำไปโพสต์!');
      } else {
        notify('success', 'คัดลอก Description พร้อมโพสต์แล้ว');
      }
    } catch {
      notify('error', 'คัดลอกข้อความไม่สำเร็จ');
    }
  };

  const handleMoveSubmit = async () => {
    if (!moveDate || moveDate === post.planned_date) return;
    setMoving(true);
    try {
      await onQuickMoveDate?.(post, moveDate);
    } finally {
      setMoving(false);
    }
  };

  const togglePlatform = (pf) => {
    if (pf === 'youtube' && post.media_type !== 'video') return;
    setSelectedPlatforms((prev) =>
      prev.includes(pf) ? prev.filter((x) => x !== pf) : [...prev, pf],
    );
  };

  const handlePublishClick = async (forceRepublish = false) => {
    if (selectedPlatforms.length === 0) {
      notify('error', 'กรุณาเลือกแพลตฟอร์มอย่างน้อย 1 ช่องทาง');
      return;
    }

    const hasValidTime = /^\d{2}:\d{2}$/.test(String(post.planned_time || '').trim());
    if (publishMode !== 'immediate' && (!post.planned_date || !hasValidTime)) {
      notify(
        'error',
        'โพสต์นี้ยังไม่ได้ระบุวันที่หรือเวลาโพสต์ กรุณากด "แก้ไขโพสต์" เพื่อระบุเวลาก่อนตั้งเวลา หรือเลือก "โพสต์ทันทีเดี๋ยวนี้"',
      );
      return;
    }

    if (!forceRepublish) {
      const dupList = selectedPlatforms
        .map((pf) => {
          const existing = pubResults[pf];
          const isDone =
            existing &&
            (existing.status === 'published' || existing.status === 'scheduled') &&
            Boolean(existing.post_id || existing.video_id);
          if (!isDone) return null;
          return {
            platform: pf,
            label: pf === 'facebook' ? 'Facebook' : 'YouTube',
            statusLabel: existing.status === 'scheduled' ? 'ตั้งเวลาไว้แล้ว' : 'โพสต์แล้ว',
            permalink: existing.permalink || '',
          };
        })
        .filter(Boolean);
      if (dupList.length > 0) {
        setRepublishConfirm({ platforms: dupList });
        return;
      }
    }

    setRepublishConfirm(null);
    setPublishing(true);
    try {
      const res = await api.publishPlannerPost(post.id, {
        platforms: selectedPlatforms,
        mode: publishMode,
        force_republish: Boolean(forceRepublish),
      });
      const summary = Object.entries(res.results || {})
        .map(([pf, r]) => {
          const name = pf === 'facebook' ? 'Facebook' : 'YouTube';
          if (r.status === 'published') return `${name}: โพสต์แล้ว`;
          if (r.status === 'scheduled') return `${name}: ตั้งเวลาแล้ว`;
          return `${name}: ผิดพลาด (${r.error})`;
        })
        .join(' · ');
      if (res.ok) {
        notify('success', `ส่งสำเร็จ! ${summary}`);
      } else {
        notify('error', `ส่งไม่ครบทุกช่องทาง: ${summary}`);
      }
      onPublished?.(res.post);
    } catch (err) {
      notify('error', err.message || 'ส่งโพสต์ขึ้นแพลตฟอร์มไม่สำเร็จ');
    } finally {
      setPublishing(false);
    }
  };

  const mediaImages = Array.isArray(post.media_items) && post.media_items.length > 0
    ? post.media_items.filter((m) => m.kind === 'image')
    : post.media_type !== 'video' && post.image_url
    ? [{ url: post.image_url, kind: 'image', width: 0, height: 0 }]
    : [];
  const videoItem = Array.isArray(post.media_items)
    ? post.media_items.find((m) => m.kind === 'video')
    : null;
  const thumbItem = Array.isArray(post.media_items)
    ? post.media_items.find((m) => m.kind === 'thumbnail')
    : null;
  const pubResults = post.publish_results || {};

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-[1px]">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/70"
          style={{ borderTopWidth: '4px', borderTopColor: accentColor }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white border border-slate-200 text-slate-800">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: accentColor }} />
                {post.page_name}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusCfg.badgeClass}`}
              >
                <span className={`h-2 w-2 rounded-full ${statusCfg.dotClass}`} />
                {statusCfg.label} ({statusCfg.englishLabel})
              </span>
              {post.has_placeholder_warning && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                  ⚠️ มีข้อมูลติดต่อ Placeholder
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 truncate">{post.product_name}</h3>
            <p className="text-sm text-slate-600 font-medium">{post.header}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดรายละเอียด"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Duplicate Product Alert */}
          {hasDuplicate && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                แจ้งเตือน: สินค้านี้มีประวัติโพสต์/วางแผนในเพจ {post.page_name} ใกล้เคียงกัน
              </div>
              <div>
                โพสต์ล่าสุด / ใกล้เคียง:{' '}
                <span className="font-bold">
                  {formatThaiDate(post.duplicate_warning.latest_date)}
                </span>{' '}
                (ห่างกัน {post.duplicate_warning.nearest_diff_days} วัน)
              </div>
            </div>
          )}

          {/* Schedule & Status Control Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
              <div className="text-slate-500 font-medium flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-blue-600" />
                วันที่วางแผนโพสต์
              </div>
              <div className="font-bold text-slate-900 text-sm">
                {post.planned_date ? formatThaiDate(post.planned_date) : 'ยังไม่กำหนดวัน'}
              </div>
              {post.planned_time && (
                <div className="text-slate-600 flex items-center gap-1">
                  <Clock className="h-3 w-3" /> เวลา {post.planned_time} น.
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
              <div className="text-slate-500 font-medium flex items-center gap-1.5">
                <Send className="h-3.5 w-3.5 text-emerald-600" />
                วันที่เผยแพร่จริง
              </div>
              <div className="font-bold text-slate-900 text-sm">
                {post.published_at ? formatThaiDate(post.published_at) : 'ยังไม่เผยแพร่'}
              </div>
              <div className="text-[11px] text-slate-400">
                แยกเก็บอิสระจากวันที่วางแผน
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1.5">
              <label className="block text-slate-500 font-medium">เปลี่ยนสถานะด่วน</label>
              <select
                value={post.status}
                onChange={(e) => onStatusChange?.(post, e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value="Draft">Draft (ฉบับร่าง)</option>
                <option value="Planned">Planned (วางแผนไว้)</option>
                <option value="Scheduled">Scheduled (กำหนดเวลาแล้ว)</option>
                <option value="Published">Published (โพสต์แล้ว)</option>
              </select>
            </div>
          </div>

          {/* Quick Move Date Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <CalendarArrowUp className="h-4 w-4 text-blue-600" />
              ย้ายวันโพสต์:
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={moveDate}
                onChange={(e) => setMoveDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
              />
              <button
                type="button"
                disabled={!moveDate || moveDate === post.planned_date || moving}
                onClick={handleMoveSubmit}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold cursor-pointer"
              >
                {moving ? 'กำลังย้าย...' : 'ย้ายไปวันนี้'}
              </button>
            </div>
          </div>

          {/* Direct Auto-Publish Control Panel */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Send className="h-3.5 w-3.5 text-emerald-600" />
                อัปโหลด / ตั้งเวลาขึ้นแพลตฟอร์มโดยตรง
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={publishMode}
                  onChange={(e) => setPublishMode(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="auto">ตามวัน/เวลาในแพลน</option>
                  <option value="immediate">โพสต์ทันทีเดี๋ยวนี้</option>
                </select>
                <button
                  type="button"
                  disabled={publishing || selectedPlatforms.length === 0}
                  onClick={() => handlePublishClick(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {publishing ? 'กำลังอัปโหลด...' : 'อัปโหลดขึ้นแพลตฟอร์ม'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedPlatforms.includes('facebook')}
                  onChange={() => togglePlatform('facebook')}
                  className="rounded border-slate-300 text-blue-600"
                />
                Facebook Page
                {pubResults.facebook &&
                  (pubResults.facebook.status === 'published' || pubResults.facebook.status === 'scheduled') &&
                  Boolean(pubResults.facebook.post_id) && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                      {pubResults.facebook.status === 'scheduled' ? 'ตั้งเวลาแล้ว' : 'โพสต์แล้ว'}
                    </span>
                  )}
                {ownerPage && !ownerPage.fb_connected && (
                  <span className="text-[10px] text-amber-700 font-normal">(ยังไม่เชื่อม)</span>
                )}
              </label>
              <label
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                  post.media_type !== 'video'
                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                    : 'border-slate-200 bg-white text-slate-800 cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={post.media_type !== 'video'}
                  checked={post.media_type === 'video' && selectedPlatforms.includes('youtube')}
                  onChange={() => togglePlatform('youtube')}
                  className="rounded border-slate-300 text-rose-600"
                />
                YouTube
                {pubResults.youtube &&
                  (pubResults.youtube.status === 'published' || pubResults.youtube.status === 'scheduled') &&
                  Boolean(pubResults.youtube.video_id) && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                      {pubResults.youtube.status === 'scheduled' ? 'ตั้งเวลาแล้ว' : 'โพสต์แล้ว'}
                    </span>
                  )}
                {post.media_type !== 'video' ? (
                  <span className="text-[10px] font-normal">(เฉพาะวิดีโอ)</span>
                ) : ownerPage && !ownerPage.yt_connected ? (
                  <span className="text-[10px] text-amber-700 font-normal">(ยังไม่เชื่อม)</span>
                ) : null}
              </label>
            </div>

            {publishing && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    กำลังส่งไฟล์และข้อมูลไปยังแพลตฟอร์ม — กรุณารอสักครู่...
                  </span>
                  <span className="text-emerald-700 font-normal">ห้ามปิดหน้าต่างนี้</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-emerald-200/70 overflow-hidden">
                  <div className="h-full w-2/3 rounded-full bg-emerald-500 animate-pulse" />
                </div>
              </div>
            )}

            {/* Per-platform publish results */}
            {(pubResults.facebook || pubResults.youtube) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {['facebook', 'youtube'].map((pf) => {
                  const r = pubResults[pf];
                  if (!r) return null;
                  const isOk = r.status === 'published' || r.status === 'scheduled';
                  return (
                    <div
                      key={pf}
                      className={`rounded-lg border px-3 py-2 text-[11px] flex items-start justify-between gap-2 ${
                        isOk
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        {isOk ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold">
                            {pf === 'facebook' ? 'Facebook' : 'YouTube'}:{' '}
                            {r.status === 'published'
                              ? 'โพสต์สำเร็จ'
                              : r.status === 'scheduled'
                              ? 'ตั้งเวลาไว้แล้ว'
                              : 'ไม่สำเร็จ'}
                            {isOk && r.thumbnail_applied && (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                + อัปปกคลิปแล้ว
                              </span>
                            )}
                          </div>
                          {r.thumbnail_warning && (
                            <div className="text-amber-700 break-words mt-0.5">
                              ⚠ {r.thumbnail_warning}
                            </div>
                          )}
                          {r.error && <div className="text-rose-700 break-words">{r.error}</div>}
                        </div>
                      </div>
                      {r.permalink && (
                        <a
                          href={r.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline shrink-0"
                        >
                          เปิดดู <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Attached Media (Video or Multi-Photo Facebook Layout Grid) */}
          {post.media_type === 'video' && videoItem && (
            <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
              <div className="px-3 py-2 text-xs font-semibold text-slate-600 border-b border-slate-200 bg-white">
                วิดีโอประกอบโพสต์ ({videoItem.original_name || videoItem.filename})
              </div>
              <div className="p-3 bg-black">
                <video
                  src={videoItem.url}
                  poster={thumbItem?.url || undefined}
                  controls
                  className="w-full max-h-80 rounded-lg mx-auto"
                />
              </div>
              {thumbItem && (
                <div className="flex items-center gap-3 px-3 py-2.5 border-t border-slate-200 bg-white">
                  <img
                    src={thumbItem.url}
                    alt="ปกคลิปวิดีโอ"
                    className="h-14 w-24 object-cover rounded-lg border border-slate-200 shrink-0"
                  />
                  <div className="min-w-0 text-[11px] text-slate-600">
                    <div className="font-semibold text-slate-800">ปกคลิปวิดีโอ (Custom Thumbnail)</div>
                    <div className="truncate">{thumbItem.original_name || thumbItem.filename}</div>
                    {(thumbItem.width > 0 || thumbItem.size > 0) && (
                      <div className="text-slate-400 font-mono">
                        {thumbItem.width > 0 && thumbItem.height > 0 ? `${thumbItem.width}×${thumbItem.height}px` : ''}
                        {thumbItem.width > 0 && thumbItem.size > 0 ? ' · ' : ''}
                        {thumbItem.size > 0 ? `${(thumbItem.size / (1024 * 1024)).toFixed(2)} MB` : ''}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {post.media_type !== 'video' && mediaImages.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-600">
                ตัวอย่างการจัดวางรูปภาพบน Facebook ({mediaImages.length} รูป)
              </div>
              <FacebookMediaGrid items={mediaImages} />
            </div>
          )}

          {/* Notes */}
          {post.notes && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">หมายเหตุทีมการตลาด:</span> {post.notes}
            </div>
          )}

          {/* Full Facebook Preview */}
          <FacebookPreview
            page={{ name: post.page_name, accent_color: accentColor }}
            content={post.description_text}
            readOnly
          />
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" /> Copy ข้อความ
            </button>
            {post.description_id && (
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    `/api/descriptions/${post.description_id}/txt`,
                    post.txt_filename || `post_${post.description_id}.txt`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> TXT
              </button>
            )}
            {onReuseProduct && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReuseProduct({
                    page_id: post.page_id,
                    product_name: post.product_name,
                    category: post.product_category || post.description_category || '',
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" /> สร้างมุมใหม่ด้วย AI
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onDelete?.(post)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-600 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> ลบ
            </button>
            <button
              type="button"
              onClick={() => onDuplicate?.(post)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <CopyPlus className="h-3.5 w-3.5" /> ทำสำเนา
            </button>
            <button
              type="button"
              onClick={() => onEdit?.(post)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" /> แก้ไขโพสต์
            </button>
          </div>
        </div>
      </div>

      {/* Duplicate Publish Confirmation Overlay */}
      {republishConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-[1px]">
          <div className="bg-white rounded-2xl border border-amber-300 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900">
                  ยืนยันการส่งโพสต์ซ้ำขึ้นแพลตฟอร์ม?
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  โพสต์นี้เคยส่งไปยังช่องทางด้านล่างไปแล้ว หากกดส่งซ้ำจะสร้างโพสต์หรือคิวตั้งเวลาเพิ่มอีก 1 รายการบนเพจ/ช่อง
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              {republishConfirm.platforms.map((item) => (
                <div
                  key={item.platform}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-amber-950">
                    {item.label} — {item.statusLabel}
                  </span>
                  {item.permalink && (
                    <a
                      href={item.permalink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline"
                    >
                      เปิดดู <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRepublishConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => handlePublishClick(true)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                ยืนยันส่งซ้ำ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
