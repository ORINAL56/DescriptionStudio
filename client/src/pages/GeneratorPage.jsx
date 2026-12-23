import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Copy,
  Cpu,
  Globe,
  History,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { api, downloadFile } from '../api/client';
import FacebookPreview from '../components/FacebookPreview';
import QualityPanel from '../components/QualityPanel';
import {
  AI_PROVIDER_OPTIONS,
  getDefaultModelForProvider,
  getModelsForProvider,
  isCustomApiReady,
} from '../utils/aiModels';

const QUICK_ANGLES = [
  'อัตโนมัติ (AI เลือกมุมใหม่)',
  'แก้ปัญหาลูกค้า (Pain-Point)',
  'ยกระดับภาพลักษณ์แบรนด์',
  'ไอเดียการใช้งานจริง',
  'ความคุ้มค่าและการลงทุน',
  'เจาะกลุ่มธุรกิจ/ผู้ประกอบการ',
  'โอกาสพิเศษและเทศกาล',
];

export default function GeneratorPage({
  pages,
  settings,
  prefill,
  onClearPrefill,
  onSaved,
  onRefreshSettings,
  onOpenPageSettings,
  onOpenAiSettings,
  onSendToPlanner,
  notify,
}) {
  const [pageId, setPageId] = useState('');
  const [ctas, setCtas] = useState([]);
  const [ctaProfileId, setCtaProfileId] = useState('');
  const [products, setProducts] = useState([]);

  const [aiProvider, setAiProvider] = useState(settings?.ai_provider || 'demo');
  const [aiModel, setAiModel] = useState(() =>
    getDefaultModelForProvider(settings?.ai_provider || 'demo', settings),
  );
  const [customModelMode, setCustomModelMode] = useState(false);
  const [savingDefaultModel, setSavingDefaultModel] = useState(false);

  const [productName, setProductName] = useState('');
  const [header, setHeader] = useState('');
  const [productDetails, setProductDetails] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fetchedUrlMeta, setFetchedUrlMeta] = useState(null);
  const [angle, setAngle] = useState('อัตโนมัติ (AI เลือกมุมใหม่)');
  const [category, setCategory] = useState('');
  const [saveProductDetails, setSaveProductDetails] = useState(true);

  const [productHistory, setProductHistory] = useState([]);
  const [showProductDropdown, setShowProductDropdown] = useState(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingToPlanner, setSendingToPlanner] = useState(false);
  const [result, setResult] = useState(null);
  const [editableContent, setEditableContent] = useState('');
  const [saveTitle, setSaveTitle] = useState('');
  const [saveStatus, setSaveStatus] = useState('Ready');
  const [savedRecord, setSavedRecord] = useState(null);

  const [excludeDrafts, setExcludeDrafts] = useState([]);
  const [excludeAngles, setExcludeAngles] = useState([]);
  const [copied, setCopied] = useState(false);

  // Sync AI provider & model when settings load or update
  useEffect(() => {
    if (!settings) return;
    const provider = settings.ai_provider || 'demo';
    setAiProvider(provider);
    setAiModel(getDefaultModelForProvider(provider, settings));
    setCustomModelMode(false);
  }, [settings]);

  // Initialize selected page
  useEffect(() => {
    if (!pageId && pages.length > 0) {
      setPageId(String(pages[0].id));
    }
  }, [pages, pageId]);

  // Apply prefill from Library/History ("สร้างมุมใหม่จากสินค้านี้")
  useEffect(() => {
    if (!prefill) return;
    if (prefill.page_id) setPageId(String(prefill.page_id));
    if (prefill.product_name) setProductName(prefill.product_name);
    if (prefill.product_details) setProductDetails(prefill.product_details);
    if (prefill.category) setCategory(prefill.category);
    setHeader('');
    setResult(null);
    setEditableContent('');
    setSavedRecord(null);
    setExcludeDrafts([]);
    setExcludeAngles([]);
    onClearPrefill?.();
  }, [prefill, onClearPrefill]);

  // Load saved products once
  useEffect(() => {
    api.getProducts().then(setProducts).catch(() => {});
  }, []);

  // Load CTAs scoped strictly to the selected Page
  useEffect(() => {
    if (!pageId) return;
    api
      .getCtas(pageId)
      .then((list) => {
        setCtas(list);
        const def = list.find((c) => c.is_default) || list[0];
        setCtaProfileId(def ? String(def.id) : '');
      })
      .catch(() => setCtas([]));
  }, [pageId]);

  const selectedPage = useMemo(
    () => pages.find((p) => String(p.id) === String(pageId)) || null,
    [pages, pageId],
  );

  const matchedProduct = useMemo(() => {
    const clean = productName.trim().toLowerCase();
    if (!clean) return null;
    return products.find((p) => p.normalized_name === clean) || null;
  }, [productName, products]);

  // Load content history whenever product matches an existing product
  useEffect(() => {
    if (!matchedProduct) {
      setProductHistory([]);
      return;
    }
    api
      .getHistory({ product_id: matchedProduct.id })
      .then(setProductHistory)
      .catch(() => setProductHistory([]));
  }, [matchedProduct]);

  const filteredAutocomplete = useMemo(() => {
    const q = productName.trim().toLowerCase();
    if (!q) return products.slice(0, 6);
    return products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6);
  }, [products, productName]);

  const providerModels = useMemo(() => {
    const base = getModelsForProvider(aiProvider, settings);
    if (aiProvider !== 'demo' && aiModel && !base.some((m) => m.id === aiModel)) {
      return [{ id: aiModel, label: `${aiModel} (กำหนดเอง)` }, ...base];
    }
    return base;
  }, [aiProvider, aiModel, settings]);

  const hasActiveKey =
    aiProvider === 'demo' ||
    (aiProvider === 'gemini'
      ? Boolean(settings?.has_gemini_key)
      : aiProvider === 'deepseek'
      ? Boolean(settings?.has_deepseek_key)
      : isCustomApiReady({
          ...settings,
          custom_model: aiModel.trim() || settings?.custom_model,
        }));

  const isDifferentFromDefault = useMemo(() => {
    if (!settings) return false;
    const savedProvider = settings.ai_provider || 'demo';
    if (aiProvider !== savedProvider) return true;
    if (aiProvider === 'demo') return false;
    const savedModel = getDefaultModelForProvider(savedProvider, settings);
    return aiModel.trim() !== savedModel;
  }, [settings, aiProvider, aiModel]);

  const handleProviderChange = (nextProvider) => {
    setAiProvider(nextProvider);
    const nextModel = getDefaultModelForProvider(nextProvider, settings);
    setAiModel(nextModel);
    const nextList = getModelsForProvider(nextProvider, settings);
    setCustomModelMode(nextProvider === 'custom' && nextList.length === 0);
  };

  const handleSaveDefaultModel = async () => {
    setSavingDefaultModel(true);
    try {
      const payload = { ai_provider: aiProvider };
      if (aiProvider === 'gemini' && aiModel.trim()) payload.gemini_model = aiModel.trim();
      if (aiProvider === 'deepseek' && aiModel.trim()) payload.deepseek_model = aiModel.trim();
      if (aiProvider === 'custom' && aiModel.trim()) payload.custom_model = aiModel.trim();
      await api.updateSettings(payload);
      await onRefreshSettings?.();
      notify('success', `ตั้งค่าเริ่มต้นเป็น ${aiProvider === 'demo' ? 'Demo (เทมเพลต)' : aiModel.trim()} เรียบร้อย`);
    } catch (err) {
      notify('error', err.message || 'บันทึกค่าเริ่มต้นไม่สำเร็จ');
    } finally {
      setSavingDefaultModel(false);
    }
  };

  const pageWebsiteUrl = useMemo(() => {
    const raw = String(selectedPage?.website || '').trim();
    if (!raw || /\[กรอก|\[แก้ไข|\[placeholder|example\.com/i.test(raw)) return '';
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  }, [selectedPage]);

  const handleFetchFromUrl = async (overrideUrl = '') => {
    const target = String(overrideUrl || sourceUrl).trim();
    if (!target) {
      notify('error', 'กรุณาวางลิงก์เว็บไซต์ (URL) ที่ต้องการดึงข้อมูลก่อน');
      return;
    }
    if (overrideUrl) setSourceUrl(overrideUrl);
    setFetchingUrl(true);
    try {
      const data = await api.fetchUrlDetails(target);
      setSourceUrl(data.url || target);
      setFetchedUrlMeta({
        url: data.url || target,
        title: data.title || '',
        char_count: data.char_count || 0,
        latency_ms: data.latency_ms || 0,
      });
      setProductDetails((prev) => {
        const cleanPrev = prev.trim();
        if (!cleanPrev || fetchedUrlMeta) {
          return data.extracted_details;
        }
        return `${cleanPrev}\n\n--- ข้อมูลจากเว็บ (${data.url}) ---\n${data.extracted_details}`;
      });
      if (!productName.trim() && data.suggested_product_name) {
        setProductName(data.suggested_product_name);
      }
      notify('success', `ดึงข้อมูลจากเว็บสำเร็จ (${data.char_count} ตัวอักษร · ${(data.latency_ms / 1000).toFixed(1)} วิ)`);
    } catch (err) {
      notify('error', err.message || 'ดึงข้อมูลจากเว็บไซต์ไม่สำเร็จ');
    } finally {
      setFetchingUrl(false);
    }
  };

  const runGenerate = async (isRegenerate = false) => {
    if (!pageId || !productName.trim() || !header.trim()) {
      notify('error', 'กรุณาเลือกเพจ กรอกชื่อสินค้า และระบุ Header ก่อนสร้าง Description');
      return;
    }

    const nextExcludeDrafts = isRegenerate && result?.body_only_text
      ? [...excludeDrafts, result.body_only_text]
      : [];
    const nextExcludeAngles = isRegenerate && result?.strategy?.chosen_angle
      ? [...excludeAngles, result.strategy.chosen_angle]
      : [];

    if (!isRegenerate) {
      setExcludeDrafts([]);
      setExcludeAngles([]);
    } else {
      setExcludeDrafts(nextExcludeDrafts);
      setExcludeAngles(nextExcludeAngles);
    }

    setLoading(true);
    setSavedRecord(null);
    try {
      const data = await api.generate({
        page_id: Number(pageId),
        product_name: productName.trim(),
        header: header.trim(),
        product_details: productDetails.trim(),
        angle: angle === 'อัตโนมัติ (AI เลือกมุมใหม่)' ? '' : angle,
        category: category.trim(),
        cta_profile_id: ctaProfileId ? Number(ctaProfileId) : null,
        exclude_drafts: nextExcludeDrafts,
        exclude_angles: nextExcludeAngles,
        save_product_details: saveProductDetails,
        ai_provider: aiProvider,
        ai_model: aiProvider === 'demo' ? '' : aiModel.trim(),
      });

      setResult(data);
      setEditableContent(data.content);
      setSaveTitle(data.suggested_title || `${productName.trim()} - ${header.trim()}`);
      notify('success', isRegenerate ? 'สร้างมุมการนำเสนอใหม่เรียบร้อยแล้ว' : 'สร้าง Description สำเร็จ');
      api.getProducts().then(setProducts).catch(() => {});
    } catch (err) {
      notify('error', err.message || 'สร้าง Description ไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!editableContent.trim()) return;
    const hasPlaceholder = /\[กรอก|\[แก้ไข|\[placeholder|example\.com/i.test(editableContent) || selectedPage?.contact_status?.hasPlaceholders;
    try {
      await navigator.clipboard.writeText(editableContent.trim());
      setCopied(true);
      if (hasPlaceholder) {
        notify('success', 'คัดลอกข้อความแล้ว — อย่าลืมเปลี่ยนข้อมูลติดต่อ Placeholder เป็นของจริงก่อนกดโพสต์!');
      } else {
        notify('success', 'คัดลอกข้อความโพสต์พร้อมใช้งานแล้ว (ไม่รวม Metadata)');
      }
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('error', 'ไม่สามารถคัดลอกลงคลิปบอร์ดได้');
    }
  };

  const saveToLibrary = async ({ silent = false } = {}) => {
    if (!editableContent.trim() || !pageId || !productName.trim() || !header.trim()) {
      notify('error', 'ไม่มีเนื้อหาสำหรับบันทึก');
      return null;
    }

    const hasPlaceholder = /\[กรอก|\[แก้ไข|\[placeholder|example\.com/i.test(editableContent);
    if ((saveStatus === 'Ready' || saveStatus === 'Published') && hasPlaceholder) {
      const ok = window.confirm(
        `โพสต์นี้ยังมีข้อมูลติดต่อแบบ Placeholder ของเพจ ${selectedPage?.name || ''} อยู่\nต้องการบันทึกเป็นสถานะ ${saveStatus} หรือไม่? (แนะนำให้แก้ไขข้อมูลเพจก่อนนำไปโพสต์จริง)`,
      );
      if (!ok) return null;
    }

    setSaving(true);
    try {
      const payload = {
        title: saveTitle.trim() || `${productName.trim()} - ${header.trim()}`,
        product_name: productName.trim(),
        page_id: Number(pageId),
        cta_profile_id: ctaProfileId ? Number(ctaProfileId) : null,
        header: header.trim(),
        product_details: productDetails.trim(),
        angle: result?.strategy?.chosen_angle || angle,
        category: category.trim(),
        content: editableContent.trim(),
        body_only_text: result?.body_only_text || '',
        sections: result?.sections || {},
        hashtags: result?.hashtags || [],
        uniqueness_score: result?.similarity?.uniquenessScore ?? 100,
        status: saveStatus,
        ai_provider: result?.ai_provider || 'demo',
        ai_model: result?.ai_model || '',
      };

      const saved = savedRecord
        ? await api.updateDescription(savedRecord.id, payload)
        : await api.saveDescription(payload);

      setSavedRecord(saved);
      if (!silent) {
        notify('success', `บันทึกลงคลังและซิงค์ไฟล์ .txt เรียบร้อย (${saved.status})`);
      }
      onSaved?.();
      api.getProducts().then(setProducts).catch(() => {});
      if (matchedProduct) {
        api.getHistory({ product_id: matchedProduct.id }).then(setProductHistory).catch(() => {});
      }
      return saved;
    } catch (err) {
      notify('error', err.message || 'บันทึกไม่สำเร็จ');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => saveToLibrary({ silent: false });

  const handleSendToPlannerClick = async () => {
    if (!onSendToPlanner) return;
    setSendingToPlanner(true);
    try {
      const saved = await saveToLibrary({ silent: true });
      if (!saved) return;
      notify('success', 'บันทึกเข้าคลังแล้ว — เปิดหน้าลงแพลน & ใส่รูป/ตั้งเวลาโพสต์ได้เลย');
      onSendToPlanner({
        page_id: Number(pageId),
        product_id: saved.product_id,
        product_name: saved.product_name,
        id: saved.id,
        header: saved.header,
        content: saved.content,
        status: saved.status,
      });
    } finally {
      setSendingToPlanner(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">สร้าง Facebook Description</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          เลือกเพจ ระบุสินค้า และกำหนด Header — ระบบจะวิเคราะห์ประวัติเดิม แยก CTA ตามแบรนด์ และเขียนเนื้อหาใหม่ที่ไม่ซ้ำใคร
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Input Form */}
        <div className="lg:col-span-5 space-y-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          {/* 1. Page Selector */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              1. เลือกเพจเจ้าของโพสต์ <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2">
              {pages.map((p) => {
                const active = String(p.id) === String(pageId);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPageId(String(p.id))}
                    className={`text-left rounded-xl border p-3 transition-all cursor-pointer flex items-center gap-3 ${
                      active
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.accent_color || '#2563EB' }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">{p.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-600 shrink-0">
                          {p.cta_key || `${p.folder_name}_CTA`}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{p.tagline}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Product Input + Autocomplete */}
          <div className="relative">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              2. ชื่อสินค้า / บริการ <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={productName}
              onFocus={() => setShowProductDropdown(true)}
              onBlur={() => setTimeout(() => setShowProductDropdown(false), 180)}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="เช่น สติ๊กเกอร์ฉลากสินค้ากันน้ำ, บูธสกรีนเสื้อนอกสถานที่, เครื่องพิมพ์ DTF"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {showProductDropdown && filteredAutocomplete.length > 0 && (
              <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-lg max-h-48 overflow-y-auto">
                {filteredAutocomplete.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseDown={() => {
                      setProductName(prod.name);
                      if (prod.base_details && !productDetails) setProductDetails(prod.base_details);
                      if (prod.category && !category) setCategory(prod.category);
                      setShowProductDropdown(false);
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center justify-between border-b border-slate-100 last:border-0"
                  >
                    <span className="font-semibold text-slate-800">{prod.name}</span>
                    <span className="text-slate-400">เคยโพสต์ {prod.history_count || 0} ครั้ง</span>
                  </button>
                ))}
              </div>
            )}

            {matchedProduct && productHistory.length > 0 && (
              <div className="mt-2 rounded-xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-xs text-indigo-900 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-indigo-600" />
                    พบประวัติสินค้านี้แล้ว {productHistory.length} โพสต์
                  </span>
                  {matchedProduct.base_details && matchedProduct.base_details !== productDetails && (
                    <button
                      type="button"
                      onClick={() => setProductDetails(matchedProduct.base_details)}
                      className="text-indigo-700 underline font-semibold cursor-pointer"
                    >
                      โหลดสเปกเดิม
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-indigo-700 truncate">
                  Header ล่าสุด: "{productHistory[0]?.header}"
                </div>
              </div>
            )}
          </div>

          {/* 3. Header Input */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              3. Header เปิดโพสต์ (ตัวกำหนดทิศทางเนื้อหา) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={header}
              onChange={(e) => setHeader(e.target.value)}
              placeholder="เช่น ฉลากสินค้าไม่สวย เสียลูกค้าตั้งแต่ยังไม่ทันเปิดชิม!"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              AI จะวิเคราะห์ความหมายและเจตนาของ Header นี้เป็นแกนหลักของทั้งโพสต์
            </p>
          </div>

          {/* 4. Product Details + Fetch from Webpage URL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                รายละเอียดสินค้าเพิ่มเติม (ไม่บังคับ)
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveProductDetails}
                  onChange={(e) => setSaveProductDetails(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                จำข้อมูลนี้ไว้ใช้ครั้งหน้า
              </label>
            </div>

            {/* Webpage URL Reference Fetcher */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-blue-600" />
                  ดึงข้อมูลจากลิงก์เว็บ (URL)
                </span>
                {pageWebsiteUrl && (
                  <button
                    type="button"
                    disabled={fetchingUrl}
                    onClick={() => handleFetchFromUrl(pageWebsiteUrl)}
                    className="text-[11px] font-semibold text-blue-600 hover:underline disabled:opacity-50 cursor-pointer truncate max-w-[55%]"
                    title={pageWebsiteUrl}
                  >
                    ดึงจากเว็บเพจนี้
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleFetchFromUrl();
                    }
                  }}
                  placeholder="วางลิงก์หน้าสินค้า เช่น https://example.com/product/..."
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  disabled={fetchingUrl || !sourceUrl.trim()}
                  onClick={() => handleFetchFromUrl()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer shrink-0"
                >
                  {fetchingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                  {fetchingUrl ? 'กำลังดึง...' : 'ดึงข้อมูล'}
                </button>
              </div>
              {fetchedUrlMeta && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                  <span className="truncate">
                    ✓ ดึงข้อมูลแล้ว ({fetchedUrlMeta.char_count} ตัวอักษร) — แก้ไขเพิ่มเติมในช่องด้านล่างได้
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFetchedUrlMeta(null);
                      setSourceUrl('');
                    }}
                    className="text-emerald-700 hover:underline font-semibold shrink-0 cursor-pointer"
                  >
                    ล้างลิงก์
                  </button>
                </div>
              )}
            </div>

            <textarea
              rows={4}
              value={productDetails}
              onChange={(e) => setProductDetails(e.target.value)}
              placeholder="ระบุข้อมูลจริงของสินค้า เช่น วัสดุ, ขนาด, สีคมชัด, กันน้ำ, ขั้นต่ำ ฯลฯ หรือกดดึงจากลิงก์เว็บด้านบน (AI จะไม่แต่งสเปกหรือราคาเพิ่มเอง)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* 5. Angle & Category */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                มุมการนำเสนอ (Presentation Angle)
              </label>
              <input
                type="text"
                value={angle}
                onChange={(e) => setAngle(e.target.value)}
                placeholder="เลือกหรือพิมพ์มุมการนำเสนอที่ต้องการ"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {QUICK_ANGLES.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setAngle(chip)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                      angle === chip
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  หมวดหมู่ (Category)
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="เช่น สติ๊กเกอร์, อีเวนต์, เครื่องพิมพ์"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  CTA Profile ({selectedPage?.name || 'เพจ'})
                </label>
                <select
                  value={ctaProfileId}
                  onChange={(e) => setCtaProfileId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {ctas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.is_default ? '(ค่าเริ่มต้น)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Selected Page Contact Mini Preview */}
          {selectedPage && (
            <div
              className={`rounded-xl border p-3 text-xs space-y-1 ${
                selectedPage.contact_status?.hasPlaceholders
                  ? 'bg-amber-50/80 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                <span>
                  ข้อมูลติดต่อ ({selectedPage.name}) ·{' '}
                  <code className="text-[11px] font-mono text-slate-600">{selectedPage.cta_key}</code>
                </span>
                {selectedPage.contact_status?.hasPlaceholders && onOpenPageSettings && (
                  <button
                    type="button"
                    onClick={() => onOpenPageSettings(selectedPage.id)}
                    className="text-[11px] font-semibold text-amber-800 underline cursor-pointer shrink-0"
                  >
                    แก้ข้อมูลจริง
                  </button>
                )}
              </div>
              <div>📞 {selectedPage.phone || '-'} · 💬 {selectedPage.line_id || '-'}</div>
              <div className="truncate">🌐 {selectedPage.website || '-'}</div>
              {selectedPage.contact_status?.hasPlaceholders && (
                <div className="text-[11px] text-amber-800 pt-0.5">
                  ⚠️ ยังเป็น Placeholder ({selectedPage.contact_status.placeholderFields.join(', ')}) — โปรดแก้ไขก่อนนำไปโพสต์จริง
                </div>
              )}
            </div>
          )}

          {/* AI Provider & Model Selector */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-blue-600" />
                โมเดล AI ที่ใช้สร้าง
              </label>
              <div className="flex items-center gap-2">
                {isDifferentFromDefault && (
                  <button
                    type="button"
                    disabled={savingDefaultModel}
                    onClick={handleSaveDefaultModel}
                    className="text-[11px] font-semibold text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {savingDefaultModel ? 'กำลังบันทึก...' : 'ตั้งเป็นค่าเริ่มต้น'}
                  </button>
                )}
                {aiProvider !== 'demo' && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      hasActiveKey
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${hasActiveKey ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    {hasActiveKey ? 'พร้อมใช้ Key' : 'ยังไม่มี Key'}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                aria-label="เลือกผู้ให้บริการ AI"
                value={aiProvider}
                onChange={(e) => handleProviderChange(e.target.value)}
                className="sm:col-span-5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {AI_PROVIDER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id === 'custom' && settings?.custom_label
                      ? `Custom (${settings.custom_label})`
                      : opt.label}
                  </option>
                ))}
              </select>

              {aiProvider === 'demo' ? (
                <div className="sm:col-span-7 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 flex items-center">
                  เทมเพลตในเครื่อง (10 มุมมอง · ไม่ใช้ API Key)
                </div>
              ) : customModelMode || providerModels.length === 0 ? (
                <div className="sm:col-span-7 flex gap-1.5">
                  <input
                    type="text"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    placeholder={
                      aiProvider === 'gemini'
                        ? 'เช่น gemini-3.5-flash-lite'
                        : aiProvider === 'deepseek'
                        ? 'เช่น deepseek-chat'
                        : 'พิมพ์ชื่อโมเดล เช่น openai/gpt-4o-mini'
                    }
                    className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {providerModels.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomModelMode(false)}
                      className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-600 cursor-pointer shrink-0"
                    >
                      เลือกจากรายการ
                    </button>
                  )}
                </div>
              ) : (
                <select
                  aria-label="เลือกโมเดล AI"
                  value={aiModel}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setCustomModelMode(true);
                    } else {
                      setAiModel(e.target.value);
                    }
                  }}
                  className="sm:col-span-7 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {providerModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                  <option value="__custom__">+ พิมพ์ชื่อโมเดลเอง...</option>
                </select>
              )}
            </div>

            {!hasActiveKey && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                <span>
                  {aiProvider === 'custom'
                    ? 'ยังตั้งค่า Custom API (Base URL / Model / Key) ไม่ครบ (จะสลับไปใช้โหมด Demo ชั่วคราว)'
                    : `ยังไม่ได้ใส่ API Key สำหรับ ${aiProvider === 'gemini' ? 'Gemini' : 'DeepSeek'} (จะสลับไปใช้โหมด Demo ชั่วคราว)`}
                </span>
                {onOpenAiSettings && (
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    ตั้งค่า
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Generate Button */}
          <button
            type="button"
            disabled={loading}
            onClick={() => runGenerate(false)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold py-3 px-4 text-sm shadow-sm transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Sparkles className="h-4.5 w-4.5" />}
            {loading ? 'กำลังวิเคราะห์และเขียน Description...' : 'Generate Description'}
          </button>
        </div>

        {/* Right Column: Preview, Quality & Actions */}
        <div className="lg:col-span-7 space-y-4">
          {/* Action Toolbar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading || !result}
                onClick={() => runGenerate(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Regenerate (มุมใหม่)
              </button>

              <button
                type="button"
                disabled={!editableContent}
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'คัดลอกแล้ว' : 'Copy โพสต์'}
              </button>

              {onSendToPlanner && (
                <button
                  type="button"
                  disabled={!editableContent || saving || sendingToPlanner}
                  onClick={handleSendToPlannerClick}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer shadow-xs"
                >
                  {sendingToPlanner ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CalendarPlus className="h-3.5 w-3.5" />
                  )}
                  ลงแพลน / ใส่รูป & โพสต์เลย
                </button>
              )}

              {savedRecord && (
                <button
                  type="button"
                  onClick={() => downloadFile(`/api/descriptions/${savedRecord.id}/txt`, savedRecord.txt_filename || 'post.txt')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2 text-xs font-semibold text-emerald-800 cursor-pointer"
                >
                  ดาวน์โหลด .TXT
                </button>
              )}
            </div>

            {/* Save Bar */}
            {editableContent && (
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  placeholder="ชื่อโพสต์สำหรับจัดเก็บในคลัง"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <select
                  value={saveStatus}
                  onChange={(e) => setSaveStatus(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white font-medium"
                >
                  <option value="Draft">Draft</option>
                  <option value="Ready">Ready</option>
                  <option value="Published">Published</option>
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  {savedRecord ? 'อัปเดตในคลัง' : 'Save ลงคลัง'}
                </button>
              </div>
            )}
          </div>

          <QualityPanel
            result={result}
            page={selectedPage}
            onApplySuggestedHeader={(suggested) => setHeader(suggested)}
            onOpenPageSettings={onOpenPageSettings}
          />

          <FacebookPreview
            page={selectedPage}
            content={editableContent}
            onChangeContent={setEditableContent}
          />
        </div>
      </div>
    </div>
  );
}
