import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Globe,
  KeyRound,
  Loader2,
  Save,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import UpdatePanel from '../components/settings/UpdatePanel';
import {
  CUSTOM_PROVIDER_PRESETS,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEEPSEEK_MODELS,
  findCustomPresetByUrl,
  GEMINI_MODELS,
  isLocalUrl,
} from '../utils/aiModels';

const GEMINI_PRESETS = GEMINI_MODELS.map((m) => m.id);
const DEEPSEEK_PRESETS = DEEPSEEK_MODELS.map((m) => m.id);

export default function SettingsPage({
  settings,
  onRefreshSettings,
  initialSubTab,
  onClearSubTab,
  updateInfo,
  onUpdateInfoChange,
  notify,
}) {
  const [subTab, setSubTab] = useState(initialSubTab === 'update' ? 'update' : 'ai');
  const [aiProvider, setAiProvider] = useState(settings?.ai_provider || 'demo');
  const [geminiModel, setGeminiModel] = useState(settings?.gemini_model || DEFAULT_GEMINI_MODEL);
  const [deepseekModel, setDeepseekModel] = useState(settings?.deepseek_model || DEFAULT_DEEPSEEK_MODEL);
  const [customLabel, setCustomLabel] = useState(settings?.custom_label || '');
  const [customBaseUrl, setCustomBaseUrl] = useState(settings?.custom_base_url || '');
  const [customModel, setCustomModel] = useState(settings?.custom_model || '');
  const [geminiKey, setGeminiKey] = useState('');
  const [deepseekKey, setDeepseekKey] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [autoSyncTxt, setAutoSyncTxt] = useState(settings?.auto_sync_txt ?? true);
  const [saving, setSaving] = useState(false);
  const [testingProvider, setTestingProvider] = useState(null);
  const [testResults, setTestResults] = useState({});

  useEffect(() => {
    if (initialSubTab === 'update' || initialSubTab === 'ai') {
      setSubTab(initialSubTab);
      if (typeof onClearSubTab === 'function') onClearSubTab();
    }
  }, [initialSubTab, onClearSubTab]);

  useEffect(() => {
    if (!settings) return;
    setAiProvider(settings.ai_provider || 'demo');
    setGeminiModel(settings.gemini_model || DEFAULT_GEMINI_MODEL);
    setDeepseekModel(settings.deepseek_model || DEFAULT_DEEPSEEK_MODEL);
    setCustomLabel(settings.custom_label || '');
    setCustomBaseUrl(settings.custom_base_url || '');
    setCustomModel(settings.custom_model || '');
    setAutoSyncTxt(settings.auto_sync_txt ?? true);
  }, [settings]);

  const activeCustomPreset = useMemo(() => findCustomPresetByUrl(customBaseUrl), [customBaseUrl]);
  const customModelSuggestions = activeCustomPreset ? activeCustomPreset.models : [];

  const handleApplyCustomPreset = (preset) => {
    setCustomLabel(preset.label);
    setCustomBaseUrl(preset.baseUrl);
    setCustomModel(preset.defaultModel);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ai_provider: aiProvider,
        gemini_model: geminiModel.trim() || DEFAULT_GEMINI_MODEL,
        deepseek_model: deepseekModel.trim() || DEFAULT_DEEPSEEK_MODEL,
        custom_label: customLabel.trim(),
        custom_base_url: customBaseUrl.trim(),
        custom_model: customModel.trim(),
        auto_sync_txt: autoSyncTxt,
      };
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (deepseekKey.trim()) payload.deepseek_api_key = deepseekKey.trim();
      if (customKey.trim()) payload.custom_api_key = customKey.trim();

      await api.updateSettings(payload);
      setGeminiKey('');
      setDeepseekKey('');
      setCustomKey('');
      await onRefreshSettings();
      notify('success', 'บันทึกการตั้งค่า AI และระบบไฟล์เรียบร้อย');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (provider) => {
    try {
      const clearPayload =
        provider === 'gemini'
          ? { clear_gemini_key: true }
          : provider === 'deepseek'
          ? { clear_deepseek_key: true }
          : { clear_custom_key: true };
      await api.updateSettings(clearPayload);
      await onRefreshSettings();
      notify('success', `ล้าง API Key ของ ${provider} แล้ว`);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleTest = async (targetProvider = aiProvider) => {
    setTestingProvider(targetProvider);
    setTestResults((prev) => ({ ...prev, [targetProvider]: null }));
    try {
      const payload = {
        provider: targetProvider,
        model:
          targetProvider === 'gemini'
            ? geminiModel
            : targetProvider === 'deepseek'
            ? deepseekModel
            : targetProvider === 'custom'
            ? customModel.trim()
            : 'local-demo-v1',
        api_key:
          targetProvider === 'gemini'
            ? geminiKey.trim()
            : targetProvider === 'deepseek'
            ? deepseekKey.trim()
            : targetProvider === 'custom'
            ? customKey.trim()
            : '',
      };
      if (targetProvider === 'custom') {
        payload.base_url = customBaseUrl.trim();
      }
      const res = await api.testAi(payload);
      setTestResults((prev) => ({ ...prev, [targetProvider]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [targetProvider]: { ok: false, message: err.message, latencyMs: 0 },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const renderTestBanner = (res) => {
    if (!res) return null;
    return (
      <div
        className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2.5 ${
          res.ok
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-rose-200 bg-rose-50 text-rose-900'
        }`}
      >
        {res.ok ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
        ) : (
          <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
        )}
        <span>
          {res.message}
          {res.latencyMs ? ` (${res.latencyMs} ms)` : ''}
        </span>
      </div>
    );
  };

  const primaryProviderLabel =
    aiProvider === 'gemini'
      ? 'Gemini'
      : aiProvider === 'deepseek'
      ? 'DeepSeek'
      : aiProvider === 'custom'
      ? customLabel.trim() || 'Custom API'
      : 'Local Demo';

  const hasUpdate = Boolean(updateInfo?.last_check?.has_update || updateInfo?.has_update);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">ตั้งค่า & อัปเดตระบบ</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          ตั้งค่าผู้ให้บริการ AI, ซิงค์ไฟล์ และตรวจสอบอัปเดตเวอร์ชันใหม่แบบออนไลน์ผ่าน GitHub Releases
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
        <button
          type="button"
          onClick={() => setSubTab('ai')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subTab === 'ai'
              ? 'bg-white text-blue-700 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          ตั้งค่า AI & การทำงาน
        </button>
        <button
          type="button"
          onClick={() => setSubTab('update')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subTab === 'update'
              ? 'bg-white text-blue-700 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ArrowUpCircle className="h-3.5 w-3.5" />
          อัปเดตเวอร์ชัน (Online)
          {hasUpdate && (
            <span className="inline-flex items-center rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
              ใหม่
            </span>
          )}
        </button>
      </div>

      {subTab === 'update' ? (
        <UpdatePanel
          settings={settings}
          onRefreshSettings={onRefreshSettings}
          updateInfo={updateInfo}
          onUpdateInfoChange={onUpdateInfoChange}
          notify={notify}
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
        {/* Provider Selector */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
            เลือกผู้ให้บริการ AI หลัก
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                id: 'gemini',
                title: 'Google Gemini API',
                desc: 'รองรับภาษาไทยเป็นธรรมชาติ รวดเร็ว แนะนำ gemini-3.5-flash-lite',
              },
              {
                id: 'deepseek',
                title: 'DeepSeek API',
                desc: 'ใช้ตระกูล deepseek-chat (V3) / deepseek-reasoner (R1) คุ้มค่าและเขียนลื่น',
              },
              {
                id: 'custom',
                title: customLabel.trim() ? `Custom API (${customLabel.trim()})` : 'Custom API (ค่ายอื่น)',
                desc: 'รองรับทุกค่ายแบบ OpenAI-Compatible เช่น OpenRouter, Groq, Typhoon, OpenAI, Grok, Ollama',
              },
              {
                id: 'demo',
                title: 'Local Demo Mode',
                desc: 'ไม่ต้องใช้ API Key สร้างเนื้อหาตัวอย่าง 10 มุมมองในเครื่องได้ทันที',
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setAiProvider(item.id)}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                  aiProvider === item.id
                    ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  {item.title}
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{item.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Gemini Config */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-blue-600" /> Google Gemini Settings
            </h3>
            <div className="flex items-center gap-2.5 flex-wrap">
              {settings?.has_gemini_key ? (
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    บันทึก Key แล้ว ({settings.gemini_key_masked})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleClearKey('gemini')}
                    className="text-xs text-rose-600 hover:underline cursor-pointer"
                  >
                    ลบ Key
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-400">ยังไม่มี API Key</span>
              )}
              <button
                type="button"
                disabled={testingProvider !== null}
                onClick={() => handleTest('gemini')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100/80 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                {testingProvider === 'gemini' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                ทดสอบ Gemini
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Gemini API Key {settings?.has_gemini_key ? '(ใส่ใหม่เพื่อเปลี่ยน)' : ''}
              </label>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Gemini Model</label>
              <input
                type="text"
                list="gemini-models"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
              <datalist id="gemini-models">
                {GEMINI_PRESETS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>
          {renderTestBanner(testResults.gemini)}
        </div>

        {/* DeepSeek Config */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-indigo-600" /> DeepSeek Settings
            </h3>
            <div className="flex items-center gap-2.5 flex-wrap">
              {settings?.has_deepseek_key ? (
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    บันทึก Key แล้ว ({settings.deepseek_key_masked})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleClearKey('deepseek')}
                    className="text-xs text-rose-600 hover:underline cursor-pointer"
                  >
                    ลบ Key
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-400">ยังไม่มี API Key</span>
              )}
              <button
                type="button"
                disabled={testingProvider !== null}
                onClick={() => handleTest('deepseek')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/80 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-indigo-700 cursor-pointer"
              >
                {testingProvider === 'deepseek' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                ทดสอบ DeepSeek
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                DeepSeek API Key {settings?.has_deepseek_key ? '(ใส่ใหม่เพื่อเปลี่ยน)' : ''}
              </label>
              <input
                type="password"
                value={deepseekKey}
                onChange={(e) => setDeepseekKey(e.target.value)}
                placeholder="sk-..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">DeepSeek Model</label>
              <input
                type="text"
                list="deepseek-models"
                value={deepseekModel}
                onChange={(e) => setDeepseekModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
              <datalist id="deepseek-models">
                {DEEPSEEK_PRESETS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>
          {renderTestBanner(testResults.deepseek)}
        </div>

        {/* Custom OpenAI-Compatible API Config */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <Globe className="h-4 w-4 text-teal-600" /> Custom API Settings (OpenAI-Compatible)
            </h3>
            <div className="flex items-center gap-2.5 flex-wrap">
              {settings?.has_custom_key ? (
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    บันทึก Key แล้ว ({settings.custom_key_masked})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleClearKey('custom')}
                    className="text-xs text-rose-600 hover:underline cursor-pointer"
                  >
                    ลบ Key
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-400">
                  {isLocalUrl(customBaseUrl) ? 'โหมด Local ไม่ต้องใส่ Key' : 'ยังไม่มี API Key'}
                </span>
              )}
              <button
                type="button"
                disabled={testingProvider !== null}
                onClick={() => handleTest('custom')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100/80 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-teal-800 cursor-pointer"
              >
                {testingProvider === 'custom' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                ทดสอบ Custom API
              </button>
            </div>
          </div>

          {/* 1-click provider presets */}
          <div>
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
              กรอกค่าอัตโนมัติตามค่ายยอดนิยม (คลิกเลือกแล้วใส่ API Key ได้เลย):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CUSTOM_PROVIDER_PRESETS.map((preset) => {
                const isSelected = activeCustomPreset?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyCustomPreset(preset)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                ชื่อเรียกค่าย (ไม่บังคับ)
              </label>
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="เช่น OpenRouter, Groq, Typhoon, Ollama"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Base URL (OpenAI-Compatible)
              </label>
              <input
                type="text"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="https://openrouter.ai/api/v1"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Custom API Key {settings?.has_custom_key ? '(ใส่ใหม่เพื่อเปลี่ยน)' : '(Local Ollama เว้นว่างได้)'}
              </label>
              <input
                type="password"
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                placeholder="sk-... หรือ gsk_..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Custom Model</label>
              <input
                type="text"
                list="custom-models"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="เช่น openai/gpt-4o-mini หรือ llama-3.3-70b-versatile"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
              <datalist id="custom-models">
                {customModelSuggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>
          {renderTestBanner(testResults.custom)}
        </div>

        {/* Auto-sync toggle */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSyncTxt}
              onChange={(e) => setAutoSyncTxt(e.target.checked)}
              className="mt-1 rounded border-slate-300 text-blue-600"
            />
            <div>
              <div className="text-sm font-bold text-slate-900">
                ซิงค์ไฟล์ .txt ลงโฟลเดอร์ POST_DESCRIPTION อัตโนมัติทุกครั้งที่บันทึก/แก้ไข
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                สร้าง 1 ไฟล์ต่อ 1 โพสต์แยกตามโฟลเดอร์ของแต่ละเพจโดยอัตโนมัติ (เฉพาะเนื้อหาโพสต์ ไม่มี Metadata)
              </div>
            </div>
          </label>
        </div>

        {/* Demo Test Result (when Demo is selected at top) */}
        {aiProvider === 'demo' && renderTestBanner(testResults.demo)}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={testingProvider !== null}
            onClick={() => handleTest(aiProvider)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-slate-700 cursor-pointer"
          >
            {testingProvider === aiProvider && <Loader2 className="h-4 w-4 animate-spin" />}
            ทดสอบผู้ให้บริการหลัก ({primaryProviderLabel})
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
