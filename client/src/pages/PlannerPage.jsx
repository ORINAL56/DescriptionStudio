import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Inbox,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import DuplicateConfirmModal from '../components/planner/DuplicateConfirmModal';
import PostCard from '../components/planner/PostCard';
import PostDetailModal from '../components/planner/PostDetailModal';
import PostFormModal from '../components/planner/PostFormModal';
import UnscheduledPanel from '../components/planner/UnscheduledPanel';
import {
  addDaysToDate,
  formatMonthTitleThai,
  formatWeekRangeThai,
  getMonthGridDates,
  getMonthKey,
  getTodayKey,
  getWeekDates,
  PLANNER_STATUS_CONFIG,
  THAI_WEEKDAYS,
  THAI_WEEKDAYS_SHORT,
  toDateKey,
} from '../utils/plannerDates';

const WINDOW_OPTIONS = [7, 14, 30];

export default function PlannerPage({
  pages = [],
  settings,
  plannerPrefill,
  onClearPlannerPrefill,
  onRefreshSettings,
  onReuseProduct,
  onChanged,
  notify,
}) {
  const [viewMode, setViewMode] = useState('week'); // 'week' (default) | 'month'
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [pageFilter, setPageFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [windowDays, setWindowDays] = useState(
    () => Number(settings?.planner_duplicate_window_days) || 14,
  );
  const [showUnscheduled, setShowUnscheduled] = useState(true);

  const [posts, setPosts] = useState([]);
  const [unscheduled, setUnscheduled] = useState([]);
  const [stats, setStats] = useState({
    month: getMonthKey(new Date()),
    total_in_month: 0,
    published: 0,
    scheduled: 0,
    planned: 0,
    planned_and_scheduled: 0,
    draft: 0,
    duplicate_posts_count: 0,
    duplicate_products_count: 0,
  });
  const [loading, setLoading] = useState(true);

  const [dragOverDate, setDragOverDate] = useState(null);
  const [expandedDayKey, setExpandedDayKey] = useState(null);

  // Modals
  const [detailPost, setDetailPost] = useState(null);
  const [formState, setFormState] = useState({
    open: false,
    mode: 'create',
    initialPost: null,
    initialDate: '',
  });
  const [dupConfirm, setDupConfirm] = useState({
    open: false,
    duplicateResult: null,
    targetDate: '',
    actionLabel: 'ย้ายมาวันนี้',
    submitting: false,
    pendingAction: null,
  });

  // Optional legacy history drawer so users can also view angle history anytime
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyProducts, setHistoryProducts] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (settings?.planner_duplicate_window_days) {
      setWindowDays(Number(settings.planner_duplicate_window_days));
    }
  }, [settings?.planner_duplicate_window_days]);

  // Support sending a description directly from LibraryPage into Planner modal
  useEffect(() => {
    if (plannerPrefill) {
      setFormState({
        open: true,
        mode: 'create',
        initialPost: {
          page_id: plannerPrefill.page_id,
          product_id: plannerPrefill.product_id,
          product_name: plannerPrefill.product_name,
          description_id: plannerPrefill.id || plannerPrefill.description_id,
          header: plannerPrefill.header,
          description_text: plannerPrefill.content || plannerPrefill.description_text,
          status: plannerPrefill.status === 'Published' ? 'Published' : 'Planned',
          planned_date: plannerPrefill.planned_date || getTodayKey(),
          planned_time: plannerPrefill.planned_time || '',
        },
        initialDate: plannerPrefill.planned_date || getTodayKey(),
      });
      onClearPlannerPrefill?.();
    }
  }, [plannerPrefill, onClearPlannerPrefill]);

  const calendarDates = useMemo(
    () => (viewMode === 'week' ? getWeekDates(anchorDate) : getMonthGridDates(anchorDate)),
    [viewMode, anchorDate],
  );

  const startDateKey = toDateKey(calendarDates[0]);
  const endDateKey = toDateKey(calendarDates[calendarDates.length - 1]);
  const activeMonthKey = getMonthKey(anchorDate);
  const todayKey = getTodayKey();

  const loadPlanner = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.getPlanner({
        start_date: startDateKey,
        end_date: endDateKey,
        month: activeMonthKey,
        page_id: pageFilter,
        status: statusFilter,
        q: search,
        window_days: windowDays,
      });
      setPosts(data.posts || []);
      setUnscheduled(data.unscheduled || []);
      if (data.stats) setStats(data.stats);
    } catch (err) {
      if (!silent) notify('error', err.message || 'โหลดข้อมูล Content Planner ไม่สำเร็จ');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [startDateKey, endDateKey, activeMonthKey, pageFilter, statusFilter, search, windowDays, notify]);

  useEffect(() => {
    loadPlanner();
  }, [loadPlanner]);

  // Periodically refresh silently so Ready posts auto-publish live when reaching scheduled time / midnight
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadPlanner({ silent: true });
      }
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadPlanner({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadPlanner]);

  const postsByDate = useMemo(() => {
    const map = {};
    for (const post of posts) {
      const key = post.planned_date;
      if (!key) continue;
      if (!map[key]) map[key] = [];
      map[key].push(post);
    }
    return map;
  }, [posts]);

  const handleNavigatePrev = () => {
    if (viewMode === 'week') {
      setAnchorDate((d) => addDaysToDate(d, -7));
    } else {
      setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
    }
  };

  const handleNavigateNext = () => {
    if (viewMode === 'week') {
      setAnchorDate((d) => addDaysToDate(d, 7));
    } else {
      setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
    }
  };

  const handleNavigateToday = () => {
    setAnchorDate(new Date());
  };

  const handleWindowChange = async (days) => {
    setWindowDays(days);
    try {
      await api.updateSettings({ planner_duplicate_window_days: days });
      onRefreshSettings?.();
    } catch {
      // non-blocking
    }
  };

  const openCreateModal = (dateKey) => {
    setFormState({
      open: true,
      mode: 'create',
      initialPost: null,
      initialDate: dateKey || getTodayKey(),
    });
  };

  const openScheduleUnscheduledModal = (item, targetDate = '') => {
    setFormState({
      open: true,
      mode: item.planner_post_id ? 'edit' : 'create',
      initialPost: {
        id: item.planner_post_id || undefined,
        page_id: item.page_id,
        product_id: item.product_id,
        product_name: item.product_name,
        description_id: item.description_id,
        header: item.header,
        description_text: item.description_text,
        status: item.status === 'Published' ? 'Published' : 'Planned',
        planned_date: targetDate || getTodayKey(),
        planned_time: '',
        published_at: item.published_at || '',
        image_url: item.image_url || '',
      },
      initialDate: targetDate || getTodayKey(),
    });
  };

  const handleMoveOrScheduleWithCheck = async ({
    pageId,
    productId,
    productName,
    excludePostId = null,
    excludeDescriptionId = null,
    targetDate,
    actionLabel,
    executeFn,
  }) => {
    try {
      const check = await api.checkDuplicateProduct({
        page_id: pageId,
        product_id: productId,
        product_name: productName,
        target_date: targetDate,
        window_days: windowDays,
        exclude_post_id: excludePostId,
        exclude_description_id: excludeDescriptionId,
      });

      if (check?.has_duplicate) {
        setDupConfirm({
          open: true,
          duplicateResult: check,
          targetDate,
          actionLabel,
          submitting: false,
          pendingAction: executeFn,
        });
        return;
      }

      await executeFn();
    } catch (err) {
      notify('error', err.message || 'ดำเนินการไม่สำเร็จ');
    }
  };

  const handleDropOnDay = async (e, targetDateKey) => {
    e.preventDefault();
    setDragOverDate(null);

    let payload;
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (!raw) return;
      payload = JSON.parse(raw);
    } catch {
      return;
    }

    if (payload.type === 'planner_post' && payload.post) {
      const post = payload.post;
      if (post.planned_date === targetDateKey) return;

      await handleMoveOrScheduleWithCheck({
        pageId: post.page_id,
        productId: post.product_id,
        productName: post.product_name,
        excludePostId: post.id,
        excludeDescriptionId: post.description_id,
        targetDate: targetDateKey,
        actionLabel: 'ย้ายวันโพสต์',
        executeFn: async () => {
          await api.movePlannerPost(post.id, { planned_date: targetDateKey });
          notify('success', 'ย้ายวันโพสต์เรียบร้อยแล้ว');
          await loadPlanner();
        },
      });
    } else if (payload.type === 'unscheduled_item' && payload.item) {
      const item = payload.item;
      await handleMoveOrScheduleWithCheck({
        pageId: item.page_id,
        productId: item.product_id,
        productName: item.product_name,
        excludePostId: item.planner_post_id || null,
        excludeDescriptionId: item.description_id || null,
        targetDate: targetDateKey,
        actionLabel: 'จัดลงวันโพสต์',
        executeFn: async () => {
          if (item.planner_post_id) {
            await api.movePlannerPost(item.planner_post_id, { planned_date: targetDateKey });
          } else {
            await api.createPlannerPost({
              page_id: item.page_id,
              product_id: item.product_id,
              product_name: item.product_name,
              description_id: item.description_id,
              header: item.header,
              description_text: item.description_text,
              planned_date: targetDateKey,
              status: item.status === 'Published' ? 'Published' : 'Planned',
              published_at: item.published_at || null,
              window_days: windowDays,
            });
          }
          notify('success', 'จัดโพสต์ลงปฏิทินเรียบร้อยแล้ว');
          await loadPlanner();
          onChanged?.();
        },
      });
    }
  };

  const handleQuickMoveFromDetail = async (post, targetDate) => {
    await handleMoveOrScheduleWithCheck({
      pageId: post.page_id,
      productId: post.product_id,
      productName: post.product_name,
      excludePostId: post.id,
      excludeDescriptionId: post.description_id,
      targetDate,
      actionLabel: 'ย้ายวันโพสต์',
      executeFn: async () => {
        const updated = await api.movePlannerPost(post.id, { planned_date: targetDate });
        setDetailPost(updated);
        notify('success', 'ย้ายวันโพสต์เรียบร้อยแล้ว');
        await loadPlanner();
      },
    });
  };

  const handleStatusChange = async (post, nextStatus) => {
    try {
      const updated = await api.updatePlannerPost(post.id, { status: nextStatus });
      setDetailPost(updated);
      notify('success', `อัปเดตสถานะเป็น ${nextStatus} แล้ว`);
      await loadPlanner();
      onChanged?.();
    } catch (err) {
      notify('error', err.message || 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  };

  const handleDuplicatePost = async (post) => {
    try {
      const created = await api.duplicatePlannerPost(post.id, {
        planned_date: post.planned_date,
        status: 'Draft',
      });
      notify('success', 'ทำสำเนาโพสต์เป็นฉบับร่างแล้ว');
      setDetailPost(created);
      await loadPlanner();
    } catch (err) {
      notify('error', err.message || 'ทำสำเนาโพสต์ไม่สำเร็จ');
    }
  };

  const handleDeletePost = async (post) => {
    if (!window.confirm(`ลบแผนโพสต์ "${post.product_name}" ออกจากปฏิทิน? (ข้อมูล Description ในคลังจะยังคงอยู่)`)) {
      return;
    }
    try {
      await api.deletePlannerPost(post.id);
      setDetailPost(null);
      notify('success', 'ลบโพสต์ออกจากปฏิทินแล้ว');
      await loadPlanner();
      onChanged?.();
    } catch (err) {
      notify('error', err.message || 'ลบโพสต์ไม่สำเร็จ');
    }
  };

  const handleQuickCopyCard = async (post) => {
    try {
      await navigator.clipboard.writeText(post.description_text || '');
      notify('success', `คัดลอกแคปชั่น "${post.product_name}" แล้ว`);
    } catch {
      notify('error', 'คัดลอกข้อความไม่สำเร็จ');
    }
  };

  const handleQuickEditCard = (post) => {
    setFormState({
      open: true,
      mode: 'edit',
      initialPost: post,
      initialDate: post.planned_date || getTodayKey(),
    });
  };

  const handleOpenHistoryModal = async () => {
    setHistoryModalOpen(true);
    setLoadingHistory(true);
    try {
      const data = await api.getHistoryByProducts({ page_id: pageFilter, q: search });
      setHistoryProducts(data || []);
    } catch (err) {
      notify('error', err.message || 'โหลดประวัติสินค้าไม่สำเร็จ');
    } finally {
      setLoadingHistory(false);
    }
  };

  const calendarTitle =
    viewMode === 'week'
      ? formatWeekRangeThai(calendarDates)
      : formatMonthTitleThai(anchorDate);

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
                Content Planner
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                ปฏิทินวางแผนการโพสต์ Facebook พร้อมระบบตรวจสอบสินค้าโพสต์ซ้ำแยกตามเพจ
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Duplicate Window Setting */}
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs shadow-xs">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            <span className="text-slate-600 font-medium">เตือนโพสต์ซ้ำ:</span>
            <select
              aria-label="ช่วงเวลาแจ้งเตือนสินค้าโพสต์ซ้ำ"
              value={windowDays}
              onChange={(e) => handleWindowChange(Number(e.target.value))}
              className="font-bold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {WINDOW_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d} วัน
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleOpenHistoryModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-slate-500" />
            ประวัติมุมสินค้า
          </button>

          <button
            type="button"
            onClick={() => openCreateModal(todayKey)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" /> สร้างแผนโพสต์
          </button>
        </div>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">โพสต์ทั้งหมดในเดือน</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{stats.total_in_month}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {formatMonthTitleThai(anchorDate)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            เผยแพร่แล้ว (Published)
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{stats.published}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">โพสต์จริงบน Facebook แล้ว</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <div className="text-xs font-medium text-sky-700 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            วางแผน / กำหนดเวลาแล้ว
          </div>
          <div className="text-2xl font-bold text-sky-600 mt-1">
            {stats.planned_and_scheduled}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Planned {stats.planned} · Scheduled {stats.scheduled}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            ฉบับร่าง (Draft)
          </div>
          <div className="text-2xl font-bold text-slate-600 mt-1">{stats.draft}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">รอตรวจหรือปรับแคปชัน</div>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-amber-200 p-3.5 shadow-xs">
          <div className="text-xs font-medium text-amber-800 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            สินค้าโพสต์ซ้ำ ({windowDays} วัน)
          </div>
          <div className="text-2xl font-bold text-amber-600 mt-1">
            {stats.duplicate_products_count}
          </div>
          <div className="text-[11px] text-amber-700/80 mt-0.5">
            {stats.duplicate_posts_count} โพสต์ที่มีความถี่ใกล้กัน
          </div>
        </div>
      </div>

      {/* Filters & Page Selector Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Page Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPageFilter('')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                pageFilter === ''
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              ทุกเพจ
            </button>
            {pages.map((p) => {
              const active = String(pageFilter) === String(p.id);
              const color = p.accent_color || '#2563EB';
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPageFilter(active ? '' : String(p.id))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? 'text-white shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                  style={
                    active
                      ? { backgroundColor: color, borderColor: color }
                      : undefined
                  }
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: active ? '#ffffff' : color }}
                  />
                  {p.name}
                </button>
              );
            })}
          </div>

          {/* Search + Status + Unscheduled Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาสินค้า, Header, เนื้อหา..."
                className="w-full rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              aria-label="กรองตามสถานะ"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs bg-white font-medium"
            >
              <option value="">ทุกสถานะ</option>
              <option value="Published">Published (โพสต์แล้ว)</option>
              <option value="Scheduled">Scheduled (กำหนดเวลาแล้ว)</option>
              <option value="Planned">Planned (วางแผนไว้)</option>
              <option value="Draft">Draft (ฉบับร่าง)</option>
            </select>

            <button
              type="button"
              onClick={() => setShowUnscheduled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                showUnscheduled
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              รอจัดลงปฏิทิน ({unscheduled.length})
            </button>
          </div>
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            {Object.values(PLANNER_STATUS_CONFIG).map((cfg) => (
              <span key={cfg.value} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${cfg.dotClass}`} />
                <span className="font-semibold text-slate-700">{cfg.englishLabel}</span>
                <span>({cfg.label})</span>
              </span>
            ))}
          </div>
          <span className="hidden sm:inline text-slate-400">
            ลาก Post Card หรือ Description เพื่อย้าย/วางลงวันที่ได้ทันที
          </span>
        </div>
      </div>

      {/* Main Workspace: Calendar + Unscheduled Sidebar */}
      <div
        className={`grid gap-4 items-start ${
          showUnscheduled ? 'grid-cols-1 xl:grid-cols-[1fr_320px]' : 'grid-cols-1'
        }`}
      >
        {/* Calendar Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Calendar Toolbar (Meta Business Suite Planner style) */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleNavigateToday}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                วันนี้
              </button>
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={handleNavigatePrev}
                  aria-label="ย้อนกลับ"
                  title="ย้อนกลับ"
                  className="p-1.5 hover:bg-slate-100 text-slate-600 cursor-pointer border-r border-slate-200"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNavigateNext}
                  aria-label="ถัดไป"
                  title="ถัดไป"
                  className="p-1.5 hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 ml-1">
                {calendarTitle}
              </h3>
            </div>

            <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'week'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายสัปดาห์ (Week)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'month'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายเดือน (Month)
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-20 text-center text-sm text-slate-500">
              กำลังโหลดตารางวางแผนการโพสต์...
            </div>
          ) : viewMode === 'week' ? (
            /* WEEKLY VIEW (Sunday -> Saturday) */
            <div className="overflow-x-auto">
              <div className="min-w-[880px] grid grid-cols-7 divide-x divide-slate-200">
                {calendarDates.map((dateObj) => {
                  const dateKey = toDateKey(dateObj);
                  const dayPosts = postsByDate[dateKey] || [];
                  const isToday = dateKey === todayKey;
                  const isDragOver = dragOverDate === dateKey;
                  const weekdayLabel = THAI_WEEKDAYS[dateObj.getDay()];

                  return (
                    <div
                      key={dateKey}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverDate !== dateKey) setDragOverDate(dateKey);
                      }}
                      onDragLeave={() => {
                        if (dragOverDate === dateKey) setDragOverDate(null);
                      }}
                      onDrop={(e) => handleDropOnDay(e, dateKey)}
                      className={`group/day flex flex-col min-h-[460px] transition-colors ${
                        isDragOver
                          ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-400'
                          : isToday
                          ? 'bg-blue-50/25'
                          : 'bg-white'
                      }`}
                    >
                      {/* Day Column Header */}
                      <div
                        onClick={() => openCreateModal(dateKey)}
                        className={`px-2.5 py-2.5 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-50 ${
                          isToday ? 'bg-blue-50/70' : 'bg-slate-50/40'
                        }`}
                      >
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">
                            {weekdayLabel}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${
                                isToday
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-900'
                              }`}
                            >
                              {dateObj.getDate()}
                            </span>
                            {dayPosts.length > 0 && (
                              <span className="text-[10.5px] font-semibold text-slate-400">
                                {dayPosts.length} โพสต์
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCreateModal(dateKey);
                          }}
                          title={`เพิ่มโพสต์วันที่ ${dateObj.getDate()}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-80 group-hover/day:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Day Cards Stack */}
                      <div className="flex-1 p-2 space-y-2 overflow-y-auto">
                        {isDragOver && (
                          <div className="py-2 px-2 rounded-xl border-2 border-dashed border-blue-400 bg-blue-100/70 text-[11px] font-bold text-blue-700 text-center pointer-events-none">
                            วางที่นี่เพื่อย้ายมาวันนี้
                          </div>
                        )}
                        {dayPosts.map((post) => (
                          <PostCard
                            key={post.id}
                            post={post}
                            onClick={setDetailPost}
                            onQuickCopy={handleQuickCopyCard}
                            onQuickEdit={handleQuickEditCard}
                          />
                        ))}

                        <button
                          type="button"
                          onClick={() => openCreateModal(dateKey)}
                          className="w-full py-2 rounded-xl border border-dashed border-slate-200 text-[11px] font-semibold text-slate-400 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50/40 opacity-0 group-hover/day:opacity-100 transition-all cursor-pointer flex items-center justify-center gap-1"
                        >
                          <Plus className="h-3.5 w-3.5" /> เพิ่มโพสต์
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* MONTHLY VIEW (Sunday -> Saturday grid) */
            <div className="overflow-x-auto">
              <div className="min-w-[780px]">
                {/* Weekday Header */}
                <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
                  {THAI_WEEKDAYS_SHORT.map((wd, idx) => (
                    <div
                      key={wd}
                      className={`py-2 px-3 text-xs font-bold text-center ${
                        idx === 0 || idx === 6 ? 'text-slate-500' : 'text-slate-700'
                      }`}
                    >
                      {wd} ({THAI_WEEKDAYS[idx]})
                    </div>
                  ))}
                </div>

                {/* Day Cells */}
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
                  {calendarDates.map((dateObj) => {
                    const dateKey = toDateKey(dateObj);
                    const inActiveMonth = dateObj.getMonth() === anchorDate.getMonth();
                    const isToday = dateKey === todayKey;
                    const isDragOver = dragOverDate === dateKey;
                    const dayPosts = postsByDate[dateKey] || [];
                    const isExpanded = expandedDayKey === dateKey;
                    const visiblePosts = isExpanded ? dayPosts : dayPosts.slice(0, 3);
                    const hiddenCount = dayPosts.length - visiblePosts.length;

                    return (
                      <div
                        key={dateKey}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverDate !== dateKey) setDragOverDate(dateKey);
                        }}
                        onDragLeave={() => {
                          if (dragOverDate === dateKey) setDragOverDate(null);
                        }}
                        onDrop={(e) => handleDropOnDay(e, dateKey)}
                        onClick={() => openCreateModal(dateKey)}
                        className={`group/cell min-h-[145px] p-2 flex flex-col gap-1.5 transition-colors cursor-pointer ${
                          isDragOver
                            ? 'bg-blue-50 ring-2 ring-inset ring-blue-400'
                            : !inActiveMonth
                            ? 'bg-slate-50/70'
                            : isToday
                            ? 'bg-blue-50/30'
                            : 'bg-white hover:bg-slate-50/40'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                              isToday
                                ? 'bg-blue-600 text-white'
                                : inActiveMonth
                                ? 'text-slate-800'
                                : 'text-slate-400'
                            }`}
                          >
                            {dateObj.getDate()}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCreateModal(dateKey);
                            }}
                            title="เพิ่มโพสต์วันนี้"
                            className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-0 group-hover/cell:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1 flex-1">
                          {isDragOver && (
                            <div className="py-1 px-1.5 rounded-lg border border-dashed border-blue-400 bg-blue-100/80 text-[10px] font-bold text-blue-700 text-center pointer-events-none">
                              วางที่นี่เพื่อย้ายมาวันนี้
                            </div>
                          )}
                          {visiblePosts.map((post) => (
                            <PostCard
                              key={post.id}
                              post={post}
                              compact
                              onClick={setDetailPost}
                              onQuickCopy={handleQuickCopyCard}
                              onQuickEdit={handleQuickEditCard}
                            />
                          ))}

                          {hiddenCount > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedDayKey(dateKey);
                              }}
                              className="w-full py-1 rounded text-[11px] font-semibold text-blue-600 hover:bg-blue-50 cursor-pointer"
                            >
                              + ดูเพิ่มอีก {hiddenCount} โพสต์
                            </button>
                          )}
                          {isExpanded && dayPosts.length > 3 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedDayKey(null);
                              }}
                              className="w-full py-1 rounded text-[11px] font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
                            >
                              ย่อรายการ
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Unscheduled Posts Panel */}
        {showUnscheduled && (
          <UnscheduledPanel
            items={unscheduled}
            onScheduleClick={(item) => openScheduleUnscheduledModal(item, todayKey)}
            onCreateNew={() => openCreateModal(todayKey)}
          />
        )}
      </div>

      {/* Post Detail Modal */}
      <PostDetailModal
        post={detailPost}
        pages={pages}
        onClose={() => setDetailPost(null)}
        onEdit={(post) => {
          setDetailPost(null);
          setFormState({
            open: true,
            mode: 'edit',
            initialPost: post,
            initialDate: post.planned_date || '',
          });
        }}
        onDuplicate={handleDuplicatePost}
        onDelete={handleDeletePost}
        onStatusChange={handleStatusChange}
        onQuickMoveDate={handleQuickMoveFromDetail}
        onPublished={(updatedPost) => {
          if (updatedPost) setDetailPost(updatedPost);
          loadPlanner();
          onChanged?.();
        }}
        onReuseProduct={onReuseProduct}
        notify={notify}
      />

      {/* Create / Edit Post Modal */}
      <PostFormModal
        open={formState.open}
        mode={formState.mode}
        initialPost={formState.initialPost}
        initialDate={formState.initialDate}
        initialPageId={pageFilter}
        pages={pages}
        windowDays={windowDays}
        onClose={() => setFormState((prev) => ({ ...prev, open: false }))}
        onSaved={() => {
          loadPlanner();
          onChanged?.();
        }}
        notify={notify}
      />

      {/* Duplicate Product Drag-and-Drop / Quick-Move Confirm Modal */}
      <DuplicateConfirmModal
        open={dupConfirm.open}
        duplicateResult={dupConfirm.duplicateResult}
        targetDate={dupConfirm.targetDate}
        actionLabel={dupConfirm.actionLabel}
        submitting={dupConfirm.submitting}
        onCancel={() =>
          setDupConfirm({
            open: false,
            duplicateResult: null,
            targetDate: '',
            actionLabel: 'ย้ายมาวันนี้',
            submitting: false,
            pendingAction: null,
          })
        }
        onConfirm={async () => {
          if (!dupConfirm.pendingAction) return;
          setDupConfirm((prev) => ({ ...prev, submitting: true }));
          try {
            await dupConfirm.pendingAction();
            setDupConfirm({
              open: false,
              duplicateResult: null,
              targetDate: '',
              actionLabel: 'ย้ายมาวันนี้',
              submitting: false,
              pendingAction: null,
            });
          } catch (err) {
            notify('error', err.message || 'ดำเนินการไม่สำเร็จ');
            setDupConfirm((prev) => ({ ...prev, submitting: false }));
          }
        }}
      />

      {/* Product Angle History Modal (Legacy Content History access) */}
      {historyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-blue-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    ประวัติมุมการนำเสนอรายสินค้า (Content History)
                  </h3>
                  <p className="text-xs text-slate-500">
                    ตรวจสอบมุมและ Header เดิมที่เคยสร้างไว้ เพื่อสั่ง AI สร้างมุมใหม่ไม่ให้ซ้ำ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {loadingHistory ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  กำลังโหลดประวัติสินค้า...
                </div>
              ) : historyProducts.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  ยังไม่มีประวัติการสร้างเนื้อหา
                </div>
              ) : (
                historyProducts.map((group) => (
                  <div
                    key={group.product_id}
                    className="rounded-xl border border-slate-200 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {group.product_name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700">
                            {group.total_posts} โพสต์
                          </span>
                        </div>
                        {group.unique_angles?.length > 0 && (
                          <div className="text-xs text-slate-500 mt-0.5">
                            มุมที่เคยใช้: {group.unique_angles.join(' · ')}
                          </div>
                        )}
                      </div>

                      {onReuseProduct && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryModalOpen(false);
                            onReuseProduct({
                              page_id: group.pages[0]?.id,
                              product_name: group.product_name,
                              product_details: group.base_details,
                              category: group.category,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" /> สร้างมุมใหม่
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                      {group.items.map((it) => (
                        <div key={it.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 truncate">{it.header}</span>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {it.page_name} · {new Date(it.created_at).toLocaleDateString('th-TH')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
