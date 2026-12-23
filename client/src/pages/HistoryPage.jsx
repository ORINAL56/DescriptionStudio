import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Package, Search, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api/client';

export default function HistoryPage({ pages, onReuseProduct, notify }) {
  const [viewMode, setViewMode] = useState('products'); // 'products' | 'timeline'
  const [pageFilter, setPageFilter] = useState('');
  const [search, setSearch] = useState('');
  const [productGroups, setProductGroups] = useState([]);
  const [timelineItems, setTimelineItems] = useState([]);
  const [expandedMap, setExpandedMap] = useState({});
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (viewMode === 'products') {
        const data = await api.getHistoryByProducts({ page_id: pageFilter, q: search });
        setProductGroups(data);
      } else {
        const data = await api.getHistory({ page_id: pageFilter, q: search });
        setTimelineItems(data);
      }
    } catch (err) {
      notify('error', err.message || 'โหลดประวัติเนื้อหาไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [viewMode, pageFilter, search, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleExpand = (key) => {
    setExpandedMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleDeleteHistory = async (id) => {
    if (!window.confirm('ลบรายการประวัตินี้ออกจากการตรวจสอบเนื้อหาซ้ำ?')) return;
    try {
      await api.deleteHistoryItem(id);
      notify('success', 'ลบรายการประวัติแล้ว');
      loadData();
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">ประวัติเนื้อหา (Content History)</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          ติดตาม Header และมุมการนำเสนอที่เคยใช้กับแต่ละสินค้า เพื่อให้ AI สร้างมุมใหม่ได้ไม่ซ้ำเดิม
        </p>
      </div>

      {/* Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3 justify-between">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setViewMode('products')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'products' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Package className="h-3.5 w-3.5" /> แยกตามสินค้า
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'timeline' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> ไทม์ไลน์ทั้งหมด
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 flex-1 md:max-w-lg">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาสินค้า, Header, มุมการขาย..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={pageFilter}
              onChange={(e) => setPageFilter(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">ทุกเพจ</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          กำลังโหลดประวัติ...
        </div>
      ) : viewMode === 'products' ? (
        productGroups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
            ยังไม่มีประวัติการสร้างเนื้อหา (บันทึกโพสต์จากหน้าสร้าง Description เพื่อเริ่มเก็บประวัติ)
          </div>
        ) : (
          <div className="space-y-4">
            {productGroups.map((group) => (
              <div
                key={group.product_id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{group.product_name}</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700">
                        {group.total_posts} โพสต์
                      </span>
                      {group.pages.map((pg) => (
                        <span
                          key={pg.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-700"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: pg.accent_color }}
                          />
                          {pg.name}
                        </span>
                      ))}
                    </div>
                    {group.unique_angles.length > 0 && (
                      <div className="text-xs text-slate-500 mt-1">
                        มุมที่เคยใช้แล้ว: {group.unique_angles.join(' · ')}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onReuseProduct?.({
                        page_id: group.pages[0]?.id,
                        product_name: group.product_name,
                        product_details: group.base_details,
                        category: group.category,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer self-start"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> สร้างโพสต์มุมใหม่ให้สินค้านี้
                  </button>
                </div>

                <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                  {group.items.map((item) => {
                    const isExpanded = Boolean(expandedMap[item.id]);
                    return (
                      <div key={item.id} className="py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-800">{item.header}</span>
                              {item.angle && (
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]">
                                  {item.angle}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {item.page_name} · {new Date(item.created_at).toLocaleString('th-TH')}
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleExpand(item.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              {isExpanded ? 'ซ่อน' : 'ดูข้อความ'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteHistory(item.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <pre className="mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                            {item.description_text}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : timelineItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          ยังไม่มีรายการประวัติ
        </div>
      ) : (
        <div className="space-y-3">
          {timelineItems.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-900">{item.product_name}</span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                      {item.page_name}
                    </span>
                    {item.angle && (
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        {item.angle}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-800">{item.header}</div>
                  <div className="text-[11px] text-slate-400">
                    {new Date(item.created_at).toLocaleString('th-TH')}
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-3 whitespace-pre-line pt-1">
                    {item.description_text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteHistory(item.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
