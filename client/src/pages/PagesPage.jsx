import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Share2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';

const EMPTY_FORM = {
  name: '',
  folder_name: '',
  cta_key: '',
  accent_color: '#2563EB',
  tagline: '',
  brand_tone: '',
  brand_description: '',
  phone: '',
  line_id: '',
  line_url: '',
  website: '',
  facebook_url: '',
  address: '',
  footer_text: '',
  default_hashtags_text: '',
  fb_page_id: '',
  fb_page_access_token: '',
  yt_channel_name: '',
  yt_client_id: '',
  yt_client_secret: '',
  yt_refresh_token: '',
};

export default function PagesPage({ pages, initialPageId, onClearInitialPage, onRefreshPages, notify }) {
  const [selectedId, setSelectedId] = useState(pages[0]?.id ? String(pages[0].id) : 'new');
  const [form, setForm] = useState(() => {
    const first = pages[0];
    return first
      ? {
          ...first,
          fb_page_access_token: '',
          yt_client_secret: '',
          yt_refresh_token: '',
          default_hashtags_text: (first.default_hashtags || []).join(', '),
        }
      : EMPTY_FORM;
  });
  const [saving, setSaving] = useState(false);
  const [testingFb, setTestingFb] = useState(false);
  const [fbTestResult, setFbTestResult] = useState(null);
  const [testingYt, setTestingYt] = useState(false);
  const [ytTestResult, setYtTestResult] = useState(null);
  const [connectingYt, setConnectingYt] = useState(false);
  const [showFbGuide, setShowFbGuide] = useState(false);
  const [showYtGuide, setShowYtGuide] = useState(false);
  const [editorTab, setEditorTab] = useState('profile'); // 'profile' | 'integrations'
  const [showFbTokenConverter, setShowFbTokenConverter] = useState(false);
  const [fbAppId, setFbAppId] = useState('');
  const [fbAppSecret, setFbAppSecret] = useState('');
  const [hasFbAppSecret, setHasFbAppSecret] = useState(false);
  const [fbAppSecretMasked, setFbAppSecretMasked] = useState('');
  const [fbShortLivedToken, setFbShortLivedToken] = useState('');
  const [convertingFbToken, setConvertingFbToken] = useState(false);
  const [fbConvertResult, setFbConvertResult] = useState(null);

  const loadFbAppSettings = async () => {
    try {
      const s = await api.getSettings();
      setFbAppId(s?.fb_app_id || '');
      setHasFbAppSecret(Boolean(s?.has_fb_app_secret));
      setFbAppSecretMasked(s?.fb_app_secret_masked || '');
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    loadFbAppSettings();
  }, []);

  const selectPage = (page) => {
    setSelectedId(String(page.id));
    setForm({
      ...page,
      fb_page_access_token: '',
      yt_client_secret: '',
      yt_refresh_token: '',
      default_hashtags_text: (page.default_hashtags || []).join(', '),
    });
    setFbTestResult(null);
    setYtTestResult(null);
    setFbConvertResult(null);
    setFbShortLivedToken('');
  };

  useEffect(() => {
    if (!initialPageId) return;
    const found = pages.find((p) => String(p.id) === String(initialPageId));
    if (found) {
      selectPage(found);
    }
    onClearInitialPage?.();
  }, [initialPageId, pages, onClearInitialPage]);

  const startNewPage = () => {
    setSelectedId('new');
    setForm(EMPTY_FORM);
    setEditorTab('profile');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify('error', 'กรุณาระบุชื่อเพจ');
      return;
    }

    setSaving(true);
    try {
      const hashtags = form.default_hashtags_text
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`));

      const payload = {
        ...form,
        default_hashtags: hashtags,
      };
      delete payload.default_hashtags_text;
      if (!String(payload.fb_page_access_token || '').trim()) delete payload.fb_page_access_token;
      if (!String(payload.yt_client_secret || '').trim()) delete payload.yt_client_secret;
      if (!String(payload.yt_refresh_token || '').trim()) delete payload.yt_refresh_token;

      let saved;
      if (selectedId === 'new') {
        saved = await api.createPage(payload);
        notify('success', `เพิ่มเพจ "${saved.name}" พร้อมโฟลเดอร์ ${saved.folder_name} เรียบร้อย`);
      } else {
        saved = await api.updatePage(selectedId, payload);
        notify('success', `อัปเดตข้อมูลเพจ "${saved.name}" แล้ว`);
      }

      await onRefreshPages();
      selectPage(saved);
    } catch (err) {
      notify('error', err.message || 'บันทึกข้อมูลเพจไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSecret = async (field) => {
    if (selectedId === 'new') return;
    try {
      const payload =
        field === 'fb'
          ? { clear_fb_token: true }
          : field === 'yt_secret'
          ? { clear_yt_client_secret: true }
          : { clear_yt_refresh_token: true };
      const saved = await api.updatePage(selectedId, payload);
      await onRefreshPages();
      selectPage(saved);
      notify('success', 'ล้างข้อมูล Token/Secret เรียบร้อยแล้ว');
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleTestFacebook = async () => {
    if (selectedId === 'new') return;
    setTestingFb(true);
    setFbTestResult(null);
    try {
      const res = await api.testFacebookPage(selectedId, {
        fb_page_id: form.fb_page_id,
        fb_page_access_token: form.fb_page_access_token,
      });
      setFbTestResult(res);
    } catch (err) {
      setFbTestResult({ ok: false, message: err.message });
    } finally {
      setTestingFb(false);
    }
  };

  const handleClearFbAppSecret = async () => {
    try {
      const s = await api.updateSettings({ clear_fb_app_secret: true });
      setHasFbAppSecret(Boolean(s?.has_fb_app_secret));
      setFbAppSecretMasked(s?.fb_app_secret_masked || '');
      setFbAppSecret('');
      notify('success', 'ลบ Meta App Secret เรียบร้อยแล้ว');
    } catch (err) {
      notify('error', err.message || 'ลบ Meta App Secret ไม่สำเร็จ');
    }
  };

  const handleExchangePermanentFbToken = async () => {
    if (selectedId === 'new') return;
    if (!String(form.fb_page_id || '').trim()) {
      setFbConvertResult({ ok: false, message: 'กรุณาระบุ Facebook Page ID ด้านบนก่อน' });
      return;
    }
    if (!String(fbAppId || '').trim() || (!String(fbAppSecret || '').trim() && !hasFbAppSecret)) {
      setFbConvertResult({ ok: false, message: 'กรุณาระบุ Meta App ID และ Meta App Secret ให้ครบ' });
      return;
    }
    if (!String(fbShortLivedToken || '').trim()) {
      setFbConvertResult({
        ok: false,
        message: 'กรุณาวาง User Access Token ชั่วคราวจาก Graph API Explorer',
      });
      return;
    }

    setConvertingFbToken(true);
    setFbConvertResult(null);
    try {
      const res = await api.exchangeFacebookPermanentToken(selectedId, {
        fb_page_id: form.fb_page_id,
        fb_app_id: fbAppId,
        fb_app_secret: fbAppSecret,
        short_lived_token: fbShortLivedToken,
      });
      setFbConvertResult(res);
      setFbShortLivedToken('');
      setFbAppSecret('');
      await loadFbAppSettings();
      const updatedPages = await onRefreshPages();
      const refreshed = updatedPages?.find((p) => String(p.id) === String(selectedId));
      if (refreshed) {
        setForm({
          ...refreshed,
          fb_page_access_token: '',
          yt_client_secret: '',
          yt_refresh_token: '',
          default_hashtags_text: (refreshed.default_hashtags || []).join(', '),
        });
      }
      notify('success', res.message || 'แปลงและบันทึก Page Access Token ถาวรแล้ว');
    } catch (err) {
      setFbConvertResult({ ok: false, message: err.message || 'แปลง Token ถาวรไม่สำเร็จ' });
    } finally {
      setConvertingFbToken(false);
    }
  };

  const handleTestYouTube = async () => {
    if (selectedId === 'new') return;
    setTestingYt(true);
    setYtTestResult(null);
    try {
      const res = await api.testYouTubePage(selectedId, {
        yt_client_id: form.yt_client_id,
        yt_client_secret: form.yt_client_secret,
        yt_refresh_token: form.yt_refresh_token,
      });
      setYtTestResult(res);
      if (res.ok && res.channel_name) {
        await onRefreshPages();
        setForm((prev) => ({ ...prev, yt_channel_name: res.channel_name }));
      }
    } catch (err) {
      setYtTestResult({ ok: false, message: err.message });
    } finally {
      setTestingYt(false);
    }
  };

  const handleConnectYouTubeOAuth = async () => {
    if (selectedId === 'new') return;
    setConnectingYt(true);
    try {
      // Persist Client ID / Secret first if user typed them in
      if (form.yt_client_id?.trim() || form.yt_client_secret?.trim()) {
        const updatePayload = { yt_client_id: form.yt_client_id.trim() };
        if (form.yt_client_secret?.trim()) {
          updatePayload.yt_client_secret = form.yt_client_secret.trim();
        }
        const saved = await api.updatePage(selectedId, updatePayload);
        await onRefreshPages();
        selectPage(saved);
      }
      const { url, redirect_uri } = await api.getYouTubeAuthUrl(selectedId);
      window.open(url, '_blank', 'noopener,noreferrer,width=560,height=680');
      notify('success', `เปิดหน้าล็อกอิน Google แล้ว (Redirect URI: ${redirect_uri}) — เมื่ออนุญาตเสร็จให้กดรีเฟรชหรือทดสอบ YouTube`);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setConnectingYt(false);
    }
  };

  const handleDelete = async (page) => {
    if (!window.confirm(`ยืนยันการลบเพจ "${page.name}"?`)) return;
    try {
      await api.deletePage(page.id);
      notify('success', `ลบเพจ "${page.name}" แล้ว`);
      const updated = await onRefreshPages();
      if (updated && updated[0]) selectPage(updated[0]);
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">จัดการเพจ (Page Profiles)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            แยกข้อมูลติดต่อ โทนภาษา Footer และ Hashtag ของแต่ละเพจอย่างอิสระ ป้องกันข้อมูลปะปนข้ามแบรนด์
          </p>
        </div>
        <button
          type="button"
          onClick={startNewPage}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold cursor-pointer self-start"
        >
          <Plus className="h-4 w-4" /> เพิ่มเพจใหม่
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Page List */}
        <div className="lg:col-span-4 space-y-2.5">
          {pages.map((p) => {
            const active = String(p.id) === String(selectedId);
            return (
              <div
                key={p.id}
                onClick={() => selectPage(p)}
                className={`rounded-2xl border p-4 cursor-pointer transition-all ${
                  active
                    ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-4 w-4 rounded-full shrink-0"
                      style={{ backgroundColor: p.accent_color || '#2563EB' }}
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {p.cta_key || `${p.folder_name}_CTA`} · {p.folder_name}
                      </div>
                    </div>
                  </div>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(p);
                      }}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="ลบเพจ"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span>{p.cta_count ?? 0} CTA Profiles</span>
                  <span>·</span>
                  <span>{p.description_count ?? 0} โพสต์ในคลัง</span>
                  {p.fb_connected && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold text-[10px]">
                      FB
                    </span>
                  )}
                  {p.yt_connected && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold text-[10px]">
                      YT
                    </span>
                  )}
                  {p.contact_status?.hasPlaceholders && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">
                      Placeholder
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {selectedId === 'new' && (
            <div className="rounded-2xl border border-dashed border-blue-400 bg-blue-50/40 p-4 flex items-center justify-between text-xs font-semibold text-blue-700">
              <span>กำลังสร้างเพจใหม่...</span>
              <button
                type="button"
                onClick={() => pages[0] && selectPage(pages[0])}
                className="p-1 hover:bg-blue-100 rounded"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Page Editor Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              {selectedId === 'new' ? 'เพิ่มเพจใหม่' : `แก้ไขโปรไฟล์เพจ: ${form.name}`}
            </h3>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-500">สีแบรนด์</label>
              <input
                type="color"
                value={form.accent_color || '#2563EB'}
                onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                className="h-8 w-10 rounded border border-slate-300 cursor-pointer"
              />
            </div>
          </div>

          {/* Segmented 2-Tab Bar: Brand/CTA Profile vs Social Platform Integrations */}
          <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 gap-1 border border-slate-200/80">
            <button
              type="button"
              onClick={() => setEditorTab('profile')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                editorTab === 'profile'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ข้อมูลแบรนด์ & ติดต่อ
              {selectedId !== 'new' && form.contact_status?.hasPlaceholders && (
                <span className="h-2 w-2 rounded-full bg-amber-500" title="ยังมี Placeholder" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setEditorTab('integrations')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                editorTab === 'integrations'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Share2 className="h-3.5 w-3.5 text-blue-600" />
              เชื่อมต่อ Facebook & YouTube
              {selectedId !== 'new' && form.fb_connected && (
                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-bold leading-none">
                  FB ✓
                </span>
              )}
              {selectedId !== 'new' && form.yt_connected && (
                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold leading-none">
                  YT ✓
                </span>
              )}
            </button>
          </div>

          {editorTab === 'profile' && (
            <div className="space-y-4">
              {selectedId !== 'new' && form.contact_status?.hasPlaceholders && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">ข้อมูลติดต่อเพจนี้ยังเป็น Placeholder</div>
                    <div className="mt-0.5">
                      ช่องที่แนะนำให้กรอกจริง: {(form.contact_status.placeholderFields || []).join(', ')} เพื่อไม่ให้ข้อความแจ้งเตือนแสดงก่อนโพสต์
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ชื่อเพจ *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                CTA KEY ประจำเพจ
              </label>
              <input
                type="text"
                value={form.cta_key || ''}
                onChange={(e) => setForm({ ...form, cta_key: e.target.value })}
                placeholder="เช่น MY_BRAND_CTA"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                ชื่อโฟลเดอร์ Export
              </label>
              <input
                type="text"
                value={form.folder_name}
                onChange={(e) => setForm({ ...form, folder_name: e.target.value })}
                placeholder="เช่น MY_BRAND"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">สโลแกน / จุดยืนเพจ (Tagline)</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">โทนการสื่อสาร (Brand Tone)</label>
              <textarea
                rows={2}
                value={form.brand_tone}
                onChange={(e) => setForm({ ...form, brand_tone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ขอบเขตสินค้า/บริการของเพจ</label>
              <textarea
                rows={2}
                value={form.brand_description}
                onChange={(e) => setForm({ ...form, brand_description: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เบอร์โทรศัพท์</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">LINE ID</label>
              <input
                type="text"
                value={form.line_id}
                onChange={(e) => setForm({ ...form, line_id: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เว็บไซต์</label>
              <input
                type="text"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">ลิงก์ Facebook</label>
              <input
                type="text"
                value={form.facebook_url}
                onChange={(e) => setForm({ ...form, facebook_url: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ที่อยู่ / พื้นที่ให้บริการ</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ข้อความ Footer ประจำเพจ</label>
            <textarea
              rows={2}
              value={form.footer_text}
              onChange={(e) => setForm({ ...form, footer_text: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Hashtag ประจำเพจ (คั่นด้วยเว้นวรรคหรือเครื่องหมายจุลภาค)
            </label>
            <input
              type="text"
              value={form.default_hashtags_text}
              onChange={(e) => setForm({ ...form, default_hashtags_text: e.target.value })}
              placeholder="#MyBrand #สินค้าคุณภาพ"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          </div>
          )}

          {/* Direct Auto-Publishing Credentials (Facebook Page & YouTube) */}
          {editorTab === 'integrations' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-blue-600" />
              <h4 className="text-sm font-bold text-slate-900">
                เชื่อมต่ออัปโหลดอัตโนมัติ (Facebook Page & YouTube)
              </h4>
            </div>

            {selectedId === 'new' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                กรุณากดบันทึกเพจใหม่นี้ก่อน แล้วจึงเข้ามาตั้งค่า Facebook Page Token / YouTube API ของเพจได้ครับ
              </div>
            ) : (
              <div className="space-y-4">
                {/* Facebook Page Card */}
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-blue-950">Facebook Page (Graph API)</span>
                      {form.fb_connected ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          เชื่อมต่อแล้ว
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                          ยังไม่เชื่อมต่อ
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={testingFb}
                      onClick={handleTestFacebook}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {testingFb && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      ทดสอบ Facebook
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Facebook Page ID
                      </label>
                      <input
                        type="text"
                        value={form.fb_page_id || ''}
                        onChange={(e) => setForm({ ...form, fb_page_id: e.target.value })}
                        placeholder="เช่น 102938475612345"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          Page Access Token {form.has_fb_token ? `(${form.fb_token_masked})` : ''}
                        </label>
                        {form.has_fb_token && (
                          <button
                            type="button"
                            onClick={() => handleClearSecret('fb')}
                            className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                          >
                            ลบ Token
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        value={form.fb_page_access_token || ''}
                        onChange={(e) => setForm({ ...form, fb_page_access_token: e.target.value })}
                        placeholder={form.has_fb_token ? 'ใส่ใหม่เพื่อเปลี่ยน Token' : 'EAAG...'}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {fbTestResult && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                        fbTestResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      {fbTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                      )}
                      <span>{fbTestResult.message}</span>
                    </div>
                  )}

                  {/* Collapsible 1-Click Never-Expiring Facebook Page Token Converter */}
                  <div className="rounded-lg border border-blue-200 bg-white/90 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowFbTokenConverter((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-bold text-blue-900 hover:bg-blue-50/60 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                        แปลงเป็น Token ถาวร (ไม่มีวันหมดอายุ)
                      </span>
                      {showFbTokenConverter ? (
                        <ChevronUp className="h-4 w-4 text-blue-600" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-blue-600" />
                      )}
                    </button>

                    {showFbTokenConverter && (
                      <div className="border-t border-blue-100 p-3 space-y-2.5">
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          นำ <b>User Access Token ชั่วคราว</b> จาก Graph API Explorer มาแลกเป็น{' '}
                          <b>Page Access Token แบบไม่มีวันหมดอายุ (Never Expire)</b> และบันทึกลงเพจนี้ให้อัตโนมัติ
                          (App ID & App Secret จะถูกจำไว้ใช้ซ้ำกับเพจอื่นได้เลย)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                              Meta App ID
                            </label>
                            <input
                              type="text"
                              value={fbAppId}
                              onChange={(e) => setFbAppId(e.target.value)}
                              placeholder="เช่น 1925137322189224"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Meta App Secret {hasFbAppSecret ? `(${fbAppSecretMasked})` : ''}
                              </label>
                              {hasFbAppSecret && (
                                <button
                                  type="button"
                                  onClick={handleClearFbAppSecret}
                                  className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                                >
                                  ลบ
                                </button>
                              )}
                            </div>
                            <input
                              type="password"
                              value={fbAppSecret}
                              onChange={(e) => setFbAppSecret(e.target.value)}
                              placeholder={hasFbAppSecret ? 'ใส่ใหม่เพื่อเปลี่ยน Secret' : 'คัดลอกจาก App Settings → Basic'}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            User Access Token ชั่วคราว (จาก Graph API Explorer)
                          </label>
                          <input
                            type="password"
                            value={fbShortLivedToken}
                            onChange={(e) => setFbShortLivedToken(e.target.value)}
                            placeholder="EAA... (วาง User Token ที่มีสิทธิ์ pages_show_list + pages_manage_posts)"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500">
                            หมายเหตุ: หากเปลี่ยนรหัสผ่าน Facebook ส่วนตัวในอนาคต Token จะต้องแปลงใหม่อีกครั้ง
                          </span>
                          <button
                            type="button"
                            disabled={convertingFbToken}
                            onClick={handleExchangePermanentFbToken}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                          >
                            {convertingFbToken ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <KeyRound className="h-3.5 w-3.5" />
                            )}
                            แปลง & บันทึกเป็น Page Token ถาวร
                          </button>
                        </div>

                        {fbConvertResult && (
                          <div
                            className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                              fbConvertResult.ok
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-rose-50 border-rose-200 text-rose-900'
                            }`}
                          >
                            {fbConvertResult.ok ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                            )}
                            <span>{fbConvertResult.message}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFbGuide((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    วิธีเอา Facebook Page ID & Token แบบไม่มีวันหมดอายุ
                    {showFbGuide ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                  {showFbGuide && (
                    <div className="text-[11px] text-slate-700 space-y-2 bg-white/80 rounded-lg border border-blue-100 p-3">
                      <div>
                        <div className="font-bold text-blue-950">วิธีที่ 1 (ง่ายที่สุด — ใช้เครื่องมือในโปรแกรมด้านบน)</div>
                        <ol className="list-decimal list-inside space-y-0.5 mt-0.5">
                          <li>เปิด Meta for Developers → แอปของคุณ → <b>App Settings → Basic</b> แล้วคัดลอก <b>App ID</b> และ <b>App Secret</b></li>
                          <li>เปิด <b>Graph API Explorer</b> เลือกสิทธิ์ <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_manage_posts</code>, <code>read_insights</code> แล้วกด Generate เพื่อเอา <b>User Access Token</b></li>
                          <li>นำทั้ง 3 ค่ามาวางในกล่อง <b>"แปลงเป็น Token ถาวร"</b> ด้านบน แล้วกดปุ่มแปลง — จะได้ Page Token แบบ <code>expires_at = 0</code> (ไม่มีวันหมดอายุ) ทันที</li>
                        </ol>
                      </div>
                      <div>
                        <div className="font-bold text-blue-950">วิธีที่ 2 (Meta Business Suite System User — ถาวรแม้เปลี่ยนรหัสผ่านเฟส)</div>
                        <ol className="list-decimal list-inside space-y-0.5 mt-0.5">
                          <li>เปิด <b>business.facebook.com/settings</b> → <b>Users → System Users</b> → สร้าง System User และมอบสิทธิ์จัดการเพจ</li>
                          <li>กด <b>Generate New Token</b> เลือกแอปของคุณ เลือกหมดอายุเป็น <b>Never</b> และติ๊กสิทธิ์ <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_manage_posts</code>, <code>read_insights</code></li>
                          <li>ดึง Page Token ของเพจนั้นผ่าน Graph API แล้วนำมาวางในช่อง Page Access Token ด้านบน</li>
                        </ol>
                      </div>
                    </div>
                  )}
                </div>

                {/* YouTube Data API Card */}
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-rose-950">YouTube (Data API v3)</span>
                      {form.yt_connected ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          เชื่อมต่อแล้ว{form.yt_channel_name ? `: ${form.yt_channel_name}` : ''}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                          ยังไม่เชื่อมต่อ
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={connectingYt}
                        onClick={handleConnectYouTubeOAuth}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {connectingYt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                        ล็อกอินเชื่อม YouTube
                      </button>
                      <button
                        type="button"
                        disabled={testingYt}
                        onClick={handleTestYouTube}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {testingYt && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        ทดสอบ YouTube
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Google OAuth Client ID
                      </label>
                      <input
                        type="text"
                        value={form.yt_client_id || ''}
                        onChange={(e) => setForm({ ...form, yt_client_id: e.target.value })}
                        placeholder="xxxx.apps.googleusercontent.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          Client Secret {form.has_yt_client_secret ? `(${form.yt_client_secret_masked})` : ''}
                        </label>
                        {form.has_yt_client_secret && (
                          <button
                            type="button"
                            onClick={() => handleClearSecret('yt_secret')}
                            className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                          >
                            ลบ Secret
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        value={form.yt_client_secret || ''}
                        onChange={(e) => setForm({ ...form, yt_client_secret: e.target.value })}
                        placeholder={form.has_yt_client_secret ? 'ใส่ใหม่เพื่อเปลี่ยน' : 'GOCSPX-...'}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          Refresh Token {form.has_yt_refresh_token ? `(${form.yt_refresh_token_masked})` : '(เติมอัตโนมัติเมื่อล็อกอิน)'}
                        </label>
                        {form.has_yt_refresh_token && (
                          <button
                            type="button"
                            onClick={() => handleClearSecret('yt_refresh')}
                            className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                          >
                            ลบ Token
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        value={form.yt_refresh_token || ''}
                        onChange={(e) => setForm({ ...form, yt_refresh_token: e.target.value })}
                        placeholder={form.has_yt_refresh_token ? 'ใส่ใหม่เพื่อเปลี่ยน' : '1//0g... (หรือกดปุ่มล็อกอินด้านบน)'}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {ytTestResult && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                        ytTestResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      {ytTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                      )}
                      <span>{ytTestResult.message}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowYtGuide((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                  >
                    วิธีตั้งค่า Google Cloud / YouTube OAuth (3 ขั้นตอน)
                    {showYtGuide ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                  {showYtGuide && (
                    <ol className="list-decimal list-inside text-[11px] text-slate-700 space-y-1 bg-white/80 rounded-lg border border-rose-100 p-3">
                      <li>เปิด Google Cloud Console → เปิดใช้งาน <b>YouTube Data API v3</b></li>
                      <li>สร้าง OAuth Client ID (Web application) โดยใส่ Authorized redirect URI เป็น <code>{`${window.location.origin}/api/publish/youtube/oauth-callback`}</code></li>
                      <li>นำ Client ID และ Client Secret มาวางด้านบน กด <b>"ล็อกอินเชื่อม YouTube"</b> เลือกช่องที่ต้องการ แล้วกด <b>"ทดสอบ YouTube"</b></li>
                    </ol>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'กำลังบันทึก...' : 'บันทึกโปรไฟล์เพจ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
