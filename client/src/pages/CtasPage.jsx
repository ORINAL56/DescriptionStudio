import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Save, Star, Trash2 } from 'lucide-react';
import { api } from '../api/client';

const TOKENS = ['{{phone}}', '{{line_id}}', '{{website}}', '{{facebook_url}}', '{{address}}', '{{footer}}'];

export default function CtasPage({ pages, onOpenPageSettings, notify }) {
  const [selectedPageId, setSelectedPageId] = useState(pages[0]?.id ? String(pages[0].id) : '');
  const [ctas, setCtas] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    name: '',
    headline: '',
    body_template: '📞 โทร: {{phone}}\n💬 LINE: {{line_id}}\n🌐 เว็บไซต์: {{website}}\n📘 Facebook: {{facebook_url}}\n✨ {{footer}}',
    is_default: false,
  });

  useEffect(() => {
    if (!selectedPageId && pages[0]?.id) {
      setSelectedPageId(String(pages[0].id));
    }
  }, [pages, selectedPageId]);

  const loadCtas = useCallback(async () => {
    if (!selectedPageId) return;
    try {
      const list = await api.getCtas(selectedPageId);
      setCtas(list);
    } catch (err) {
      notify('error', err.message);
    }
  }, [selectedPageId, notify]);

  useEffect(() => {
    loadCtas();
    setEditingId(null);
  }, [loadCtas]);

  const currentPage = useMemo(
    () => pages.find((p) => String(p.id) === String(selectedPageId)) || null,
    [pages, selectedPageId],
  );

  const livePreview = useMemo(() => {
    if (!currentPage) return '';
    const vars = {
      page_name: currentPage.name || '',
      phone: currentPage.phone || '',
      line_id: currentPage.line_id || '',
      line_url: currentPage.line_url || '',
      website: currentPage.website || '',
      facebook_url: currentPage.facebook_url || '',
      address: currentPage.address || '',
      footer: currentPage.footer_text || '',
    };
    const lines = [];
    if (form.headline.trim()) lines.push(form.headline.trim());
    for (const raw of form.body_template.split(/\r?\n/)) {
      const replaced = raw.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '').trim();
      if (replaced) lines.push(replaced);
    }
    return lines.join('\n');
  }, [currentPage, form]);

  const startNew = () => {
    setEditingId('new');
    setForm({
      name: '',
      headline: `📌 สนใจสอบถามเพิ่มเติม ติดต่อ ${currentPage?.name || ''} ได้เลย`,
      body_template: '📞 โทร: {{phone}}\n💬 LINE: {{line_id}}\n🌐 เว็บไซต์: {{website}}\n📘 Facebook: {{facebook_url}}\n✨ {{footer}}',
      is_default: ctas.length === 0,
    });
  };

  const selectCta = (cta) => {
    setEditingId(cta.id);
    setForm({
      name: cta.name,
      headline: cta.headline || '',
      body_template: cta.body_template || '',
      is_default: Boolean(cta.is_default),
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.body_template.trim()) {
      notify('error', 'กรุณากรอกชื่อ CTA และรูปแบบข้อความ');
      return;
    }

    try {
      if (editingId && editingId !== 'new') {
        await api.updateCta(editingId, form);
        notify('success', 'อัปเดต CTA Profile เรียบร้อย');
      } else {
        await api.createCta({ ...form, page_id: Number(selectedPageId) });
        notify('success', 'สร้าง CTA Profile ใหม่เรียบร้อย');
      }
      await loadCtas();
      setEditingId(null);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`ลบ CTA "${name}"?`)) return;
    try {
      await api.deleteCta(id);
      notify('success', 'ลบ CTA Profile แล้ว');
      if (editingId === id) setEditingId(null);
      loadCtas();
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">จัดการ CTA (แยกตามเพจ)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            กำหนดชุดข้อความปิดการขายและช่องทางติดต่อสำหรับแต่ละเพจ ใช้ตัวแปรอัตโนมัติเพื่อไม่ให้ข้อมูลแบรนด์ปะปนกัน
          </p>
        </div>
        <button
          type="button"
          onClick={startNew}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold cursor-pointer self-start"
        >
          <Plus className="h-4 w-4" /> เพิ่ม CTA ให้เพจนี้
        </button>
      </div>

      {/* Page Tabs */}
      <div className="flex flex-wrap gap-2">
        {pages.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedPageId(String(p.id))}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border cursor-pointer transition-colors ${
              String(selectedPageId) === String(p.id)
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: p.accent_color || '#2563EB' }}
            />
            <span>{p.name}</span>
            <code
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                String(selectedPageId) === String(p.id)
                  ? 'bg-white/15 text-slate-100'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {p.cta_key || `${p.folder_name}_CTA`}
            </code>
          </button>
        ))}
      </div>

      {currentPage?.contact_status?.hasPlaceholders && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              เพจ <strong>{currentPage.name}</strong> ({currentPage.cta_key}) ยังใช้ข้อมูลติดต่อ Placeholder ({currentPage.contact_status.placeholderFields.join(', ')})
            </span>
          </div>
          {onOpenPageSettings && (
            <button
              type="button"
              onClick={() => onOpenPageSettings(currentPage.id)}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-amber-300 font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              กรอกข้อมูลติดต่อจริง
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* List */}
        <div className="lg:col-span-5 space-y-3">
          {ctas.map((cta) => (
            <div
              key={cta.id}
              onClick={() => selectCta(cta)}
              className={`rounded-2xl border p-4 cursor-pointer transition-all ${
                editingId === cta.id
                  ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{cta.name}</span>
                    {cta.is_default && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                        <Star className="h-3 w-3" /> ค่าเริ่มต้น
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2 whitespace-pre-line">
                    {cta.rendered_preview}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(cta.id, cta.name);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Editor */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h3 className="font-bold text-base text-slate-900">
              {editingId && editingId !== 'new'
                ? `แก้ไข CTA: ${form.name}`
                : `สร้าง CTA ใหม่สำหรับ ${currentPage?.name || ''}`}
            </h3>
            {currentPage?.cta_key && (
              <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-mono text-slate-700">
                {currentPage.cta_key}
              </span>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ชื่อโปรไฟล์ CTA *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="เช่น สอบถามและขอใบเสนอราคา"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">หัวข้อนำเข้า CTA</label>
            <input
              type="text"
              value={form.headline}
              onChange={(e) => setForm({ ...form, headline: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-600">เทมเพลตข้อมูลติดต่อ *</label>
              <div className="flex flex-wrap gap-1">
                {TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, body_template: `${prev.body_template}\n${tok}` }))}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-mono text-slate-700 cursor-pointer"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={5}
              required
              value={form.body_template}
              onChange={(e) => setForm({ ...form, body_template: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_default}
              onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            ตั้งเป็น CTA ค่าเริ่มต้นของเพจ {currentPage?.name}
          </label>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500 mb-1.5">
              ตัวอย่างผลลัพธ์จริงเมื่อแทรกในโพสต์ของ {currentPage?.name}:
            </div>
            <pre className="text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
              {livePreview}
            </pre>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Save className="h-4 w-4" /> บันทึก CTA Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
