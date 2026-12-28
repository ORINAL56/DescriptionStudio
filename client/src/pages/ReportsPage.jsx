import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Filter,
  Info,
  Loader2,
  Package,
  RefreshCw,
  X,
} from 'lucide-react';
import { api, downloadFile } from '../api/client';
import { getMonthKey, getTodayKey } from '../utils/plannerDates';

const PERIOD_OPTIONS = [
  { id: 'daily', label: 'รายวัน' },
  { id: 'weekly', label: 'รายสัปดาห์' },
  { id: 'monthly', label: 'รายเดือน' },
  { id: 'custom', label: 'ระบุวันที่เอง' },
];

const STATUS_SCOPE_OPTIONS = [
  { id: 'all', label: 'ทุกสถานะ' },
  { id: 'published', label: 'เฉพาะโพสต์แล้ว (Published)' },
  { id: 'planned', label: 'เฉพาะรอโพสต์ (Planned / Scheduled / Ready)' },
  { id: 'draft', label: 'เฉพาะฉบับร่าง (Draft)' },
];

const STATUS_BADGE_MAP = {
  Published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Scheduled: 'bg-orange-50 text-orange-700 border-orange-200',
  Planned: 'bg-sky-50 text-sky-700 border-sky-200',
  Ready: 'bg-blue-50 text-blue-700 border-blue-200',
  Draft: 'bg-slate-100 text-slate-600 border-slate-200',
};

function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export default function ReportsPage({ pages = [], notify }) {
  const today = useMemo(() => getTodayKey(), []);
  const currentMonth = useMemo(() => getMonthKey(new Date()), []);

  const [period, setPeriod] = useState('monthly');
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [startDate, setStartDate] = useState(`${currentMonth}-01`);
  const [endDate, setEndDate] = useState(today);
  const [pageId, setPageId] = useState('');
  const [statusScope, setStatusScope] = useState('all');

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncingMetrics, setSyncingMetrics] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [activeView, setActiveView] = useState('product'); // 'product' | 'daily' | 'all'

  const queryParams = useMemo(() => {
    const params = {
      period,
      page_id: pageId || undefined,
      status_scope: statusScope,
    };
    if (period === 'daily' || period === 'weekly') {
      params.date = selectedDate;
    } else if (period === 'monthly') {
      params.month = selectedMonth;
    } else {
      params.start_date = startDate;
      params.end_date = endDate;
    }
    return params;
  }, [period, selectedDate, selectedMonth, startDate, endDate, pageId, statusScope]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getReport(queryParams);
      setReport(data);
    } catch (err) {
      notify('error', err.message || 'โหลดรายงานสรุปไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [queryParams, notify]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleSyncMetrics = async () => {
    setSyncingMetrics(true);
    setSyncNotice('');
    try {
      const res = await api.syncReportMetrics(queryParams);
      if (res?.report) setReport(res.report);
      const sync = res?.sync || {};
      if (sync.missing_read_insights) {
        setSyncNotice(
          'อัปเดตยอดวิววิดีโอ Facebook และ YouTube เรียบร้อยแล้ว — หากต้องการดึงยอด Reach ของโพสต์รูปภาพ Facebook เพิ่มเติม ให้เพิ่มสิทธิ์ read_insights ใน Token ของเพจ',
        );
      }
      if (sync.synced_posts > 0) {
        notify(
          'success',
          `อัปเดตยอด Reach / Views สำเร็จ ${sync.synced_posts} โพสต์ (FB: ${sync.fb_synced} · YT: ${sync.yt_synced})`,
        );
      } else {
        notify('success', 'ไม่พบโพสต์ที่เผยแพร่แล้วในช่วงวันที่นี้สำหรับดึงยอด Reach / Views');
      }
    } catch (err) {
      notify('error', err.message || 'ดึงยอด Reach / Views ไม่สำเร็จ');
    } finally {
      setSyncingMetrics(false);
    }
  };

  const formatMetric = (val) =>
    typeof val === 'number' && Number.isFinite(val) ? val.toLocaleString() : '-';

  const handleDownloadExcel = async () => {
    setDownloading(true);
    try {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(queryParams)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, v);
      }
      const startSlug = (report?.meta?.start_date || today).replace(/-/g, '');
      const endSlug = (report?.meta?.end_date || today).replace(/-/g, '');
      const rangeSlug = startSlug === endSlug ? startSlug : `${startSlug}_to_${endSlug}`;
      const filename = `DescriptionStudio_Report_${rangeSlug}.xlsx`;

      await downloadFile(`/api/export/report/xlsx?${qs.toString()}`, filename);
      notify('success', `ดาวน์โหลดรายงาน Excel (${filename}) เรียบร้อยแล้ว`);
    } catch (err) {
      notify('error', err.message || 'ไม่สามารถสร้างไฟล์ Excel ได้');
    } finally {
      setDownloading(false);
    }
  };

  const summary = report?.summary || {
    total_posts: 0,
    unique_products: 0,
    published_posts: 0,
    planned_posts: 0,
    draft_posts: 0,
    active_days: 0,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">สรุปรายงาน & ส่งออก Excel</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            สรุปข้อมูลการโพสต์แบบละเอียด แยกตามสินค้า รายวัน และรายการโพสต์ทั้งหมด พร้อมดาวน์โหลดเป็นไฟล์ Excel (.xlsx) 4 แท็บ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncingMetrics || loading}
            onClick={handleSyncMetrics}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2.5 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            {syncingMetrics ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <BarChart3 className="h-4 w-4" />
            )}
            {syncingMetrics ? 'กำลังดึงยอด...' : 'ดึงยอด Reach / Views ล่าสุด'}
          </button>

          <button
            type="button"
            disabled={downloading || loading}
            onClick={handleDownloadExcel}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            {downloading ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4.5 w-4.5" />
            )}
            {downloading ? 'กำลังสร้างไฟล์ Excel...' : 'ดาวน์โหลด Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{syncNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncNotice('')}
            aria-label="ปิดข้อความแจ้งเตือน"
            className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  period === opt.id
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={loadReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรชข้อมูล
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Date Selector based on period */}
          <div className="md:col-span-5">
            {period === 'daily' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกวันที่</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDate((d) => shiftDateKey(d, -1))}
                    className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
                    title="วันก่อนหน้า"
                  >
                    <ChevronLeft className="h-4 w-4 text-slate-600" />
                  </button>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedDate((d) => shiftDateKey(d, 1))}
                    className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
                    title="วันถัดไป"
                  >
                    <ChevronRight className="h-4 w-4 text-slate-600" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(today)}
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    วันนี้
                  </button>
                </div>
              </div>
            )}

            {period === 'weekly' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  เลือกสัปดาห์ (จันทร์–อาทิตย์)
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDate((d) => shiftDateKey(d, -7))}
                    className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
                    title="สัปดาห์ก่อน"
                  >
                    <ChevronLeft className="h-4 w-4 text-slate-600" />
                  </button>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedDate((d) => shiftDateKey(d, 7))}
                    className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
                    title="สัปดาห์ถัดไป"
                  >
                    <ChevronRight className="h-4 w-4 text-slate-600" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(today)}
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    สัปดาห์นี้
                  </button>
                </div>
              </div>
            )}

            {period === 'monthly' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกเดือน</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(currentMonth)}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    เดือนนี้
                  </button>
                </div>
              </div>
            )}

            {period === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ตั้งแต่วันที่</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ถึงวันที่</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Page Filter */}
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 mb-1">เพจ</label>
            <select
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">ทุกเพจ ({pages.length} เพจ)</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Status Scope Filter */}
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              สถานะโพสต์ที่นำมาสรุป
            </label>
            <select
              value={statusScope}
              onChange={(e) => setStatusScope(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {STATUS_SCOPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {report?.meta && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Calendar className="h-3.5 w-3.5 text-blue-600" />
              ช่วงข้อมูล: {report.meta.range_label}
              <span className="font-normal text-slate-400">
                ({report.meta.start_date} ถึง {report.meta.end_date})
              </span>
            </span>
            <span className="text-[11px] text-slate-500">
              ไฟล์ Excel มี 4 แท็บ: ภาพรวมสรุป · สรุปตามสินค้า · สรุปรายวัน · รายละเอียดโพสต์ทั้งหมด
            </span>
          </div>
        )}
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">จำนวนโพสต์ทั้งหมด</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{summary.total_posts}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">กระจายใน {summary.active_days} วัน</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">สินค้าที่โพสต์ (ไม่ซ้ำ)</div>
          <div className="text-2xl font-bold text-blue-600 mt-1">{summary.unique_products}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">แยกดูจำนวนรายสินค้าด้านล่าง</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">โพสต์แล้ว (Published)</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{summary.published_posts}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">อัปเดตสถานะอัตโนมัติแล้ว</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">รอโพสต์ / ฉบับร่าง</div>
          <div className="text-2xl font-bold text-amber-600 mt-1">
            {summary.planned_posts}
            <span className="text-sm font-medium text-slate-400 ml-1.5">/ {summary.draft_posts} ร่าง</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Planned, Scheduled, Ready</div>
        </div>
      </div>

      {/* Reach & Views KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 text-blue-600" />
            FB Reach รวม
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {formatMetric(summary.total_fb_reach)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">ผู้เข้าถึงโพสต์ Facebook</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 text-indigo-600" />
            FB Views รวม
          </div>
          <div className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">
            {formatMetric(summary.total_fb_views)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">ยอดการรับชม Facebook</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-rose-600" />
            YouTube Views รวม
          </div>
          <div className="text-2xl font-bold text-rose-600 mt-1 tabular-nums">
            {formatMetric(summary.total_yt_views)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">ยอดการรับชม YouTube</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
            ยอดวิวรวม (FB + YT)
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
            {formatMetric(summary.total_views)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {summary.tracked_posts > 0
              ? `มีข้อมูลสถิติ ${summary.tracked_posts} โพสต์`
              : 'กด "ดึงยอด Reach / Views ล่าสุด" เพื่ออัปเดต'}
          </div>
        </div>
      </div>

      {/* Per-page mini breakdown */}
      {report?.by_page?.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {report.by_page.map((p) => (
            <div
              key={p.page_id}
              className="bg-white rounded-xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: p.accent_color || '#2563EB' }}
                  />
                  <span className="text-sm font-bold text-slate-900 truncate">{p.page_name}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1 truncate">
                  โพสต์บ่อยสุด: {p.top_product}
                </div>
                {(p.fb_reach !== null || p.fb_views !== null || p.yt_views !== null) && (
                  <div className="text-[10.5px] text-slate-500 mt-1 tabular-nums">
                    FB Reach: {formatMetric(p.fb_reach)} · FB Views: {formatMetric(p.fb_views)} · YT: {formatMetric(p.yt_views)}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-bold text-slate-900">{p.total_count}</div>
                <div className="text-[10px] text-slate-500">
                  {p.unique_products} สินค้า · {p.published_count} โพสต์แล้ว
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'product', label: `สรุปตามสินค้า (${report?.by_product?.length || 0})` },
              { id: 'daily', label: `สรุปรายวัน (${report?.by_date?.length || 0})` },
              { id: 'all', label: `รายละเอียดทั้งหมด (${report?.posts?.length || 0})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeView === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            ตัวอย่างข้อมูลที่จะถูกส่งออกลงไฟล์ Excel
          </span>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            กำลังรวบรวมข้อมูลรายงาน...
          </div>
        ) : summary.total_posts === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Package className="h-8 w-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">ไม่พบข้อมูลโพสต์ในช่วงวันที่ที่เลือก</div>
            <div className="text-xs text-slate-500">
              ลองเปลี่ยนช่วงวันที่, เลือกเป็น "ทุกเพจ", หรือเลือก "ทุกสถานะ"
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* View 1: By Product */}
            {activeView === 'product' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="py-3 px-4 font-semibold w-12">#</th>
                    <th className="py-3 px-4 font-semibold">เพจ</th>
                    <th className="py-3 px-4 font-semibold">สินค้า / บริการ</th>
                    <th className="py-3 px-4 font-semibold text-right">จำนวนโพสต์</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Reach</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Views</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">YT Views</th>
                    <th className="py-3 px-4 font-semibold">วันที่โพสต์ทั้งหมด</th>
                    <th className="py-3 px-4 font-semibold">หัวข้อ (Headers) ที่ใช้</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report?.by_product || []).map((row, idx) => (
                    <tr key={`${row.page_id}-${row.product_id}`} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 text-slate-400 font-mono">{idx + 1}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: row.accent_color || '#2563EB' }}
                          />
                          {row.page_name}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{row.product_name}</div>
                        {row.category && (
                          <div className="text-[11px] text-slate-400 mt-0.5">{row.category}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-bold text-sm text-slate-900">{row.total_count} ครั้ง</div>
                        <div className="text-[10px] text-slate-500">
                          {row.published_count} โพสต์แล้ว · {row.planned_count} รอโพสต์
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMetric(row.fb_reach)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-blue-700 font-semibold whitespace-nowrap">
                        {formatMetric(row.fb_views)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-rose-700 font-semibold whitespace-nowrap">
                        {formatMetric(row.yt_views)}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-[200px]">
                        <div className="flex flex-wrap gap-1">
                          {row.dates.map((d) => (
                            <span
                              key={d}
                              className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]"
                            >
                              {d}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 min-w-[280px]">
                        <ul className="space-y-1">
                          {row.headers.map((h, i) => (
                            <li key={`${h.date}-${i}`} className="leading-snug">
                              <span className="font-mono text-[10px] text-slate-400 mr-1.5">
                                [{h.date}{h.time ? ` ${h.time}` : ''}]
                              </span>
                              <span className="text-slate-800">{h.header}</span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* View 2: Daily Breakdown */}
            {activeView === 'daily' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">วันที่</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">จำนวนโพสต์</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Reach</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Views</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">YT Views</th>
                    <th className="py-3 px-4 font-semibold">เพจ</th>
                    <th className="py-3 px-4 font-semibold">สินค้าที่โพสต์</th>
                    <th className="py-3 px-4 font-semibold">หัวข้อ (Headers) ประจำวัน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report?.by_date || []).map((day) => (
                    <tr key={day.date} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{day.date_thai}</div>
                        <div className="text-[10px] font-mono text-slate-400">{day.date}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-bold text-sm text-slate-900">{day.total_count}</div>
                        <div className="text-[10px] text-slate-500">
                          {day.published_count} โพสต์แล้ว
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMetric(day.fb_reach)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-blue-700 font-semibold whitespace-nowrap">
                        {formatMetric(day.fb_views)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-rose-700 font-semibold whitespace-nowrap">
                        {formatMetric(day.yt_views)}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {day.pages.join(', ')}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 max-w-[220px]">
                        {day.products_summary}
                      </td>
                      <td className="py-3 px-4 text-slate-700 min-w-[300px]">
                        <ul className="space-y-1">
                          {day.entries.map((e, i) => (
                            <li key={i} className="leading-snug">
                              <span className="font-semibold text-blue-700 mr-1">
                                [{e.page_name}{e.time ? ` ${e.time}` : ''}]
                              </span>
                              <span className="font-semibold text-slate-900">{e.product_name}:</span>{' '}
                              <span>{e.header}</span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* View 3: All Posts Detail */}
            {activeView === 'all' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold whitespace-nowrap">วันที่ / เวลา</th>
                    <th className="py-3 px-4 font-semibold">เพจ</th>
                    <th className="py-3 px-4 font-semibold">สินค้า</th>
                    <th className="py-3 px-4 font-semibold">สถานะ</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Reach</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">FB Views</th>
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">YT Views</th>
                    <th className="py-3 px-4 font-semibold">หัวข้อ (Header)</th>
                    <th className="py-3 px-4 font-semibold">มุมนำเสนอ / AI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report?.posts || []).map((post, idx) => (
                    <tr key={post.record_key} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 text-slate-400 font-mono">{idx + 1}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">{post.effective_date}</div>
                        <div className="text-[10px] text-slate-400">
                          {post.planned_time ? `เวลา ${post.planned_time}` : 'ไม่ระบุเวลา'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        {post.page_name}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                        {post.product_name}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            STATUS_BADGE_MAP[post.status] || STATUS_BADGE_MAP.Draft
                          }`}
                        >
                          {post.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMetric(post.fb_reach)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-blue-700 font-semibold whitespace-nowrap">
                        {formatMetric(post.fb_views)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-rose-700 font-semibold whitespace-nowrap">
                        {formatMetric(post.yt_views)}
                      </td>
                      <td className="py-3 px-4 text-slate-800 min-w-[240px]">
                        <div className="font-medium">{post.header}</div>
                        {post.notes && (
                          <div className="text-[11px] text-slate-400 mt-0.5">หมายเหตุ: {post.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        <div>{post.angle || '-'}</div>
                        <div className="text-[10px] text-slate-400">{post.ai_label}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
