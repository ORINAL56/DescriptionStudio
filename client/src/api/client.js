const API_BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `เกิดข้อผิดพลาด (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return res.json();
}

export async function downloadFile(url, fallbackFilename) {
  const res = await fetch(url);
  if (!res.ok) {
    let message = 'ดาวน์โหลดไฟล์ไม่สำเร็จ';
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  // Pages
  getPages: () => request('/pages'),
  createPage: (payload) => request('/pages', { method: 'POST', body: JSON.stringify(payload) }),
  updatePage: (id, payload) => request(`/pages/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePage: (id, force = false) =>
    request(`/pages/${id}${force ? '?force=true' : ''}`, { method: 'DELETE' }),

  // CTAs
  getCtas: (pageId) => request(pageId ? `/ctas?page_id=${pageId}` : '/ctas'),
  createCta: (payload) => request('/ctas', { method: 'POST', body: JSON.stringify(payload) }),
  updateCta: (id, payload) => request(`/ctas/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCta: (id) => request(`/ctas/${id}`, { method: 'DELETE' }),

  // Products
  getProducts: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.page_id) qs.set('page_id', params.page_id);
    const qStr = qs.toString();
    return request(`/products${qStr ? `?${qStr}` : ''}`);
  },
  upsertProduct: (payload) => request('/products', { method: 'POST', body: JSON.stringify(payload) }),

  // Generator
  generate: (payload) => request('/generate', { method: 'POST', body: JSON.stringify(payload) }),
  fetchUrlDetails: (url) => request('/generate/fetch-url', { method: 'POST', body: JSON.stringify({ url }) }),

  // Descriptions Library
  getDescriptions: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    }
    const qStr = qs.toString();
    return request(`/descriptions${qStr ? `?${qStr}` : ''}`);
  },
  getDescription: (id) => request(`/descriptions/${id}`),
  saveDescription: (payload) => request('/descriptions', { method: 'POST', body: JSON.stringify(payload) }),
  updateDescription: (id, payload) => request(`/descriptions/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  duplicateDescription: (id) => request(`/descriptions/${id}/duplicate`, { method: 'POST' }),
  deleteDescription: (id) => request(`/descriptions/${id}`, { method: 'DELETE' }),

  // History
  getHistory: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    }
    const qStr = qs.toString();
    return request(`/history${qStr ? `?${qStr}` : ''}`);
  },
  getHistoryByProducts: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    }
    const qStr = qs.toString();
    return request(`/history/products${qStr ? `?${qStr}` : ''}`);
  },
  deleteHistoryItem: (id) => request(`/history/${id}`, { method: 'DELETE' }),

  // Content Planner
  getPlanner: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    }
    const qStr = qs.toString();
    return request(`/planner${qStr ? `?${qStr}` : ''}`);
  },
  getPlannerPost: (id) => request(`/planner/${id}`),
  createPlannerPost: (payload) => request('/planner', { method: 'POST', body: JSON.stringify(payload) }),
  updatePlannerPost: (id, payload) => request(`/planner/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  movePlannerPost: (id, payload) => request(`/planner/${id}/move`, { method: 'PATCH', body: JSON.stringify(payload) }),
  duplicatePlannerPost: (id, payload = {}) =>
    request(`/planner/${id}/duplicate`, { method: 'POST', body: JSON.stringify(payload) }),
  deletePlannerPost: (id) => request(`/planner/${id}`, { method: 'DELETE' }),
  checkDuplicateProduct: (payload) =>
    request('/planner/check-duplicate', { method: 'POST', body: JSON.stringify(payload) }),

  // Export, Reports & Backup
  getExportStatus: () => request('/export/status'),
  syncExport: () => request('/export/sync', { method: 'POST' }),
  restoreBackup: (payload) => request('/export/restore', { method: 'POST', body: JSON.stringify(payload) }),
  getReport: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    }
    const qStr = qs.toString();
    return request(`/export/report${qStr ? `?${qStr}` : ''}`);
  },
  syncReportMetrics: (payload = {}) =>
    request('/export/report/sync-metrics', { method: 'POST', body: JSON.stringify(payload) }),

  // Settings
  getSettings: () => request('/settings'),
  updateSettings: (payload) => request('/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testAi: (payload) => request('/settings/test-ai', { method: 'POST', body: JSON.stringify(payload || {}) }),

  // Media Upload (portable under data/media/) with real XMLHttpRequest upload progress
  uploadMedia: (file, { width = 0, height = 0, onProgress } = {}) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/media/upload`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'media'));
      xhr.setRequestHeader('X-Width', String(Math.round(width || 0)));
      xhr.setRequestHeader('X-Height', String(Math.round(height || 0)));

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total > 0) {
            onProgress({
              loaded: e.loaded,
              total: e.total,
              percent: Math.min(100, Math.round((e.loaded / e.total) * 100)),
            });
          }
        };
      }

      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data?.error || `อัปโหลดไฟล์ไม่สำเร็จ (${xhr.status})`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จระหว่างอัปโหลดไฟล์'));
      };

      xhr.send(file);
    }),
  deleteMedia: (filename) => request(`/media/${encodeURIComponent(filename)}`, { method: 'DELETE' }),

  // Direct Publishing (Facebook Page & YouTube)
  publishPlannerPost: (id, payload = {}) =>
    request(`/publish/post/${id}`, { method: 'POST', body: JSON.stringify(payload) }),
  testFacebookPage: (pageId, payload = {}) =>
    request(`/publish/test-facebook/${pageId}`, { method: 'POST', body: JSON.stringify(payload) }),
  exchangeFacebookPermanentToken: (pageId, payload = {}) =>
    request(`/publish/facebook/exchange-permanent-token/${pageId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  testYouTubePage: (pageId, payload = {}) =>
    request(`/publish/test-youtube/${pageId}`, { method: 'POST', body: JSON.stringify(payload) }),
  getYouTubeAuthUrl: (pageId) => request(`/publish/youtube/auth-url/${pageId}`),

  // Online Auto-Update (GitHub Releases)
  getUpdateInfo: () => request('/update/info'),
  getUpdateStatus: () => request('/update/status'),
  checkForUpdates: (payload = {}) =>
    request('/update/check', { method: 'POST', body: JSON.stringify(payload) }),
  startUpdateDownload: (payload = {}) =>
    request('/update/download', { method: 'POST', body: JSON.stringify(payload) }),
  cancelUpdateDownload: () => request('/update/cancel', { method: 'POST' }),
  applyUpdate: () => request('/update/apply', { method: 'POST' }),
};
