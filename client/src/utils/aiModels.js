export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (แนะนำ — เร็วมาก ~2 วิ)' },
  { id: 'gemini-flash-lite-latest', label: 'gemini-flash-lite-latest (Lite ล่าสุด)' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (ภาษาไทยละเอียด)' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (เบาและเร็ว)' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash (รุ่นใหม่ล่าสุด)' },
  { id: 'gemini-3.7-flash', label: 'gemini-3.7-flash' },
];

export const DEEPSEEK_MODELS = [
  { id: 'deepseek-chat', label: 'deepseek-chat (V3 — แนะนำ, เร็ว & ภาษาไทยลื่น)' },
  { id: 'deepseek-reasoner', label: 'deepseek-reasoner (R1 — โหมดคิดวิเคราะห์เชิงลึก)' },
];

export const CUSTOM_PROVIDER_PRESETS = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: [
      'openai/gpt-4o-mini',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-flash',
      'qwen/qwen3-235b-a22b',
      'meta-llama/llama-3.3-70b-instruct',
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      'llama-3.3-70b-versatile',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'qwen-qwq-32b',
    ],
  },
  {
    id: 'typhoon',
    label: 'Typhoon (ไทย)',
    baseUrl: 'https://api.opentyphoon.ai/v1',
    defaultModel: 'typhoon-v2.1-12b-instruct',
    models: [
      'typhoon-v2.1-12b-instruct',
      'typhoon-v2-70b-instruct',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-5'],
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    models: ['grok-3-mini', 'grok-3'],
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    models: ['qwen2.5:7b', 'llama3.2', 'gemma3:12b'],
  },
];

export const AI_PROVIDER_OPTIONS = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'custom', label: 'Custom API (ค่ายอื่น)' },
  { id: 'demo', label: 'Demo (เทมเพลต)' },
];

export function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

export function findCustomPresetByUrl(baseUrl) {
  const clean = String(baseUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!clean) return null;
  return (
    CUSTOM_PROVIDER_PRESETS.find((p) => clean.startsWith(p.baseUrl.toLowerCase())) || null
  );
}

export function getModelsForProvider(provider, settings = null) {
  if (provider === 'gemini') return GEMINI_MODELS;
  if (provider === 'deepseek') return DEEPSEEK_MODELS;
  if (provider === 'custom') {
    const preset = findCustomPresetByUrl(settings?.custom_base_url);
    const list = [];
    const seen = new Set();
    if (settings?.custom_model) {
      seen.add(settings.custom_model);
      list.push({ id: settings.custom_model, label: `${settings.custom_model} (ค่าเริ่มต้น)` });
    }
    if (preset) {
      for (const m of preset.models) {
        if (!seen.has(m)) {
          seen.add(m);
          list.push({ id: m, label: m });
        }
      }
    }
    return list;
  }
  return [];
}

export function getDefaultModelForProvider(provider, settings) {
  if (provider === 'gemini') return settings?.gemini_model || DEFAULT_GEMINI_MODEL;
  if (provider === 'deepseek') return settings?.deepseek_model || DEFAULT_DEEPSEEK_MODEL;
  if (provider === 'custom') return settings?.custom_model || '';
  return 'local-demo-v1';
}

export function isCustomApiReady(settings) {
  if (!settings) return false;
  const hasUrl = Boolean(settings.custom_base_url && settings.custom_base_url.trim());
  const hasModel = Boolean(settings.custom_model && settings.custom_model.trim());
  const hasAuth = Boolean(settings.has_custom_key) || isLocalUrl(settings.custom_base_url);
  return hasUrl && hasModel && hasAuth;
}
