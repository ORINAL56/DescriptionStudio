import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, downloadFile } from '../api/client';
import FacebookPreview from '../components/FacebookPreview';
import { formatThaiShortDate } from '../utils/plannerDates';

const STATUS_BADGE = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200',
  Ready: 'bg-blue-50 text-blue-700 border-blue-200',
  Published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export default function LibraryPage({ pages, onReuseProduct, onSendToPlanner, onChanged, notify }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [pageFilter, setPageFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchItems = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.getDescriptions({
        q: search,
        page_id: pageFilter,
        status: statusFilter,
      });
      setItems(data);
    } catch (err) {
      if (!silent) notify('error', err.message || 'โหลดคลัง Description ไม่สำเร็จ');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, pageFilter, statusFilter, notify]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchItems({ silent: true });
      }
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchItems({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchItems]);

  const counts = useMemo(() => {
    return {
      total: items.length,
      Draft: items.filter((i) => i.status === 'Draft').length,
      Ready: items.filter((i) => i.status === 'Ready').length,
      Published: items.filter((i) => i.status === 'Published').length,
    };
  }, [items]);

  const handleCopy = async (text) => {
    const hasPlaceholder = /\[กรอก|\[แก้ไข|\[placeholder|example\.com/i.test(text || '');
    try {
      await navigator.clipboard.writeText(text);
      if (hasPlaceholder) {
        notify('success', 'คัดลอกข้อความแล้ว — อย่าลืมเปลี่ยนข้อมูลติดต่อ Placeholder ก่อนนำไปโพสต์!');
      } else {
        notify('success', 'คัดลอก Description พร้อมโพสต์แล้ว');
      }
    } catch {
      notify('error', 'คัดลอกไม่สำเร็จ');
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    const targetItem = items.find((i) => i.id === id);
    if ((nextStatus === 'Ready' || nextStatus === 'Published') && targetItem?.has_placeholder_warning) {
      const ok = window.confirm('โพสต์นี้ยังมีข้อมูลติดต่อ Placeholder อยู่ ต้องการเปลี่ยนสถานะเป็น ' + nextStatus + ' หรือไม่?');
      if (!ok) return;
    }
    try {
      const updated = await api.updateDescription(id, { status: nextStatus });
      setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
      notify('success', `เปลี่ยนสถานะเป็น ${nextStatus} แล้ว`);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleDuplicate = async (id) => {
    try {
      await api.duplicateDescription(id);
      notify('success', 'ทำสำเนาโพสต์เป็น Draft แล้ว');
      fetchItems();
      onChanged?.();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleDelete = async (id, title) => {
    if (!window.confirm(`ยืนยันการลบ "${title}" ออกจากคลังและลบไฟล์ .txt?`)) return;
    try {
      await api.deleteDescription(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      if (selectedItem?.id === id) setSelectedItem(null);
      notify('success', 'ลบโพสต์เรียบร้อยแล้ว');
      onChanged?.();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const openEditor = (item) => {
    setSelectedItem(item);
    setEditForm({
      title: item.title,
      header: item.header,
      angle: item.angle || '',
      category: item.category || '',
      status: item.status,
      content: item.content,
    });
  };

  const handleSaveEdit = async () => {
    if (!selectedItem || !editForm) return;
    setSavingEdit(true);
    try {
      const updated = await api.updateDescription(selectedItem.id, editForm);
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setSelectedItem(updated);
      notify('success', 'บันทึกการแก้ไขและอัปเดตไฟล์ .txt เรียบร้อย');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">คลัง Description (Library)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            ค้นหา แก้ไข ทำสำเนา เปลี่ยนสถานะ และส่งออกโพสต์ทั้งหมดแยกตามเพจ
          </p>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'ทั้งหมด', value: counts.total, color: 'text-slate-900' },
          { label: 'Draft', value: counts.Draft, color: 'text-slate-600' },
          { label: 'Ready', value: counts.Ready, color: 'text-blue-600' },
          { label: 'Published', value: counts.Published, color: 'text-emerald-600' },
        ].map((stat) => (
          <div key={stat.label} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">{stat.label}</div>
            <div className={`text-2xl font-bold mt-1 ${stat.color}`}>{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อโพสต์, สินค้า, Header, มุมการขาย หรือเนื้อหา..."
              className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm bg-white"
          >
            <option value="">ทุกสถานะ</option>
            <option value="Draft">Draft</option>
            <option value="Ready">Ready</option>
            <option value="Published">Published</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPageFilter('')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
              pageFilter === ''
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            ทุกเพจ
          </button>
          {pages.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPageFilter(String(p.id))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                String(pageFilter) === String(p.id)
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: String(pageFilter) === String(p.id) ? '#fff' : p.accent_color }}
              />
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          กำลังโหลดคลัง Description...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
          <div className="text-base font-semibold text-slate-700">ยังไม่มี Description ที่ตรงกับเงื่อนไข</div>
          <p className="text-sm text-slate-500">ไปที่หน้า "สร้าง Description" เพื่อสร้างและบันทึกโพสต์แรกของคุณ</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs hover:border-slate-300 transition-colors"
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: item.accent_color || '#2563EB' }}
                      />
                      {item.page_name}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        STATUS_BADGE[item.status] || STATUS_BADGE.Draft
                      }`}
                    >
                      {item.status}
                    </span>
                    {item.cta_key && (
                      <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 text-slate-600">
                        {item.cta_key}
                      </span>
                    )}
                    {item.has_placeholder_warning && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                        ⚠️ มีข้อมูล Placeholder
                      </span>
                    )}
                    {item.category && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-50 text-slate-600 border border-slate-200">
                        {item.category}
                      </span>
                    )}
                    {item.planned_date && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                        📅 วางแผน {formatThaiShortDate(item.planned_date)}
                      </span>
                    )}
                    <span className="text-xs text-slate-400">
                      ความสดใหม่ {Math.round(item.uniqueness_score ?? 100)}%
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 truncate">{item.title}</h3>
                  <div className="text-xs text-slate-600 space-y-0.5">
                    <div>
                      <span className="font-semibold">สินค้า:</span> {item.product_name}
                      {item.angle ? ` · มุม: ${item.angle}` : ''}
                    </div>
                    <div className="truncate">
                      <span className="font-semibold">Header:</span> {item.header}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 line-clamp-2 whitespace-pre-line">
                    {item.content}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap lg:flex-col items-stretch sm:items-end gap-2 shrink-0">
                  <select
                    value={item.status}
                    onChange={(e) => handleStatusChange(item.id, e.target.value)}
                    aria-label="เปลี่ยนสถานะ"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white font-medium"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Ready">Ready</option>
                    <option value="Published">Published</option>
                  </select>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditor(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> ดู/แก้ไข
                    </button>
                    {onSendToPlanner && (
                      <button
                        type="button"
                        onClick={() => onSendToPlanner(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-xs font-medium text-sky-700 cursor-pointer"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" /> ลง Planner
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopy(item.content)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onReuseProduct?.({
                          page_id: item.page_id,
                          product_name: item.product_name,
                          product_details: item.product_details,
                          category: item.category,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-700 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> สร้างมุมใหม่
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" /> สำเนา
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(`/api/descriptions/${item.id}/txt`, item.txt_filename || `post_${item.id}.txt`)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> TXT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id, item.title)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-xs font-medium text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> ลบ
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview / Edit Modal */}
      {selectedItem && editForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-base text-slate-900">ดูตัวอย่างและแก้ไข Description</h3>
                <p className="text-xs text-slate-500">
                  เพจ: {selectedItem.page_name} · สินค้า: {selectedItem.product_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ชื่อโพสต์</label>
                  <input
                    type="text"
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">สถานะ</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Ready">Ready</option>
                    <option value="Published">Published</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Header</label>
                  <input
                    type="text"
                    value={editForm.header}
                    onChange={(e) => setEditForm({ ...editForm, header: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">หมวดหมู่</label>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <FacebookPreview
                page={{
                  name: selectedItem.page_name,
                  accent_color: selectedItem.accent_color,
                }}
                content={editForm.content}
                onChangeContent={(val) => setEditForm({ ...editForm, content: val })}
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(editForm.content)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy ข้อความ
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `/api/descriptions/${selectedItem.id}/txt`,
                      selectedItem.txt_filename || `post_${selectedItem.id}.txt`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Export TXT
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveEdit}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
