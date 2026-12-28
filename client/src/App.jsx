import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, CheckCircle2, X, XCircle } from 'lucide-react';
import { api } from './api/client';
import Layout from './components/Layout';
import UpdateModal from './components/UpdateModal';
import CtasPage from './pages/CtasPage';
import ExportPage from './pages/ExportPage';
import GeneratorPage from './pages/GeneratorPage';
import LibraryPage from './pages/LibraryPage';
import PagesPage from './pages/PagesPage';
import PlannerPage from './pages/PlannerPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const [activeTab, setActiveTab] = useState('generator');
  const [pages, setPages] = useState([]);
  const [settings, setSettings] = useState(null);
  const [prefill, setPrefill] = useState(null);
  const [plannerPrefill, setPlannerPrefill] = useState(null);
  const [managePageId, setManagePageId] = useState(null);
  const [settingsSubTab, setSettingsSubTab] = useState(null);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('ds_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('ds_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      api.updateSettings({ ui_theme: next }).catch(() => {});
      return next;
    });
  }, []);

  const notify = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshPages = useCallback(async () => {
    const data = await api.getPages();
    setPages(data);
    return data;
  }, []);

  const refreshSettings = useCallback(async () => {
    const data = await api.getSettings();
    setSettings(data);
    if (data?.ui_theme === 'dark' || data?.ui_theme === 'light') {
      setTheme(data.ui_theme);
    }
    return data;
  }, []);

  useEffect(() => {
    Promise.all([refreshPages(), refreshSettings()])
      .catch((err) => notify('error', err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้'))
      .finally(() => setLoadingInit(false));
  }, [refreshPages, refreshSettings, notify]);

  // Report live tab presence so the desktop executable closes cleanly when the window is closed
  useEffect(() => {
    const clientId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let sentUnload = false;

    const sendHeartbeat = () => {
      fetch('/api/lifecycle/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId }),
      }).catch(() => {});
    };

    const sendUnload = () => {
      if (sentUnload) return;
      sentUnload = true;
      const payload = JSON.stringify({ client_id: clientId });
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
          navigator.sendBeacon('/api/lifecycle/unload', blob);
          return;
        }
      } catch {
        // Fallback to keepalive fetch below
      }
      fetch('/api/lifecycle/unload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    };

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 4000);
    window.addEventListener('pagehide', sendUnload);
    window.addEventListener('beforeunload', sendUnload);

    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', sendUnload);
      window.removeEventListener('beforeunload', sendUnload);
      sendUnload();
    };
  }, []);

  // Load update info on startup and silently check GitHub Releases if configured
  useEffect(() => {
    let cancelled = false;
    api
      .getUpdateInfo()
      .then(async (info) => {
        if (cancelled) return;
        setUpdateInfo(info);
        if (info?.auto_check_updates && info?.update_repo) {
          try {
            const check = await api.checkForUpdates();
            if (cancelled) return;
            setUpdateInfo((prev) =>
              prev
                ? {
                    ...prev,
                    last_check: check,
                    state: { ...prev.state, last_check: check },
                  }
                : prev,
            );
            if (check?.has_update) {
              setUpdateModalOpen(true);
              if (info?.can_auto_install && info?.auto_download_updates) {
                try {
                  const dl = await api.startUpdateDownload();
                  if (!cancelled && dl?.state) {
                    setUpdateInfo((prev) => (prev ? { ...prev, state: dl.state } : prev));
                  }
                } catch {
                  // Silent fail if background download cannot start
                }
              }
            }
          } catch {
            // Silent fail when offline or unconfigured
          }
        }
      })
      .catch(() => {
        // Ignore silent startup check failures
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenUpdates = useCallback(() => {
    setSettingsSubTab('update');
    setActiveTab('settings');
  }, []);

  const handleReuseProduct = useCallback((data) => {
    setPrefill(data);
    setActiveTab('generator');
  }, []);

  const handleSendToPlanner = useCallback((item) => {
    setPlannerPrefill(item);
    setActiveTab('planner');
  }, []);

  const handleOpenPageSettings = useCallback((pageId) => {
    setManagePageId(String(pageId));
    setActiveTab('pages');
  }, []);

  const hasAvailableUpdate = Boolean(updateInfo?.last_check?.has_update);
  const availableVersion = updateInfo?.last_check?.latest_version || '';

  return (
    <>
      <Layout
        activeTab={activeTab}
        onNavigate={setActiveTab}
        settings={settings}
        pages={pages}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        updateInfo={updateInfo}
        onOpenUpdates={handleOpenUpdates}
      >
        {!loadingInit && hasAvailableUpdate && !updateBannerDismissed && activeTab !== 'settings' && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5 text-blue-900 font-medium">
              <ArrowUpCircle className="h-4.5 w-4.5 text-blue-600 shrink-0" />
              <span>
                มี <strong>DescriptionStudio v{availableVersion}</strong> พร้อมให้อัปเดตแล้ว
                {updateInfo?.current_version ? ` (ปัจจุบัน v${updateInfo.current_version})` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                ดูรายละเอียด & อัปเดต
              </button>
              <button
                type="button"
                onClick={() => setUpdateBannerDismissed(true)}
                aria-label="ปิดการแจ้งเตือนอัปเดต"
                className="p-1 rounded-lg text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {loadingInit ? (
          <div className="py-20 text-center text-sm text-slate-500">
            กำลังโหลดข้อมูลระบบ...
          </div>
        ) : (
          <>
            {activeTab === 'generator' && (
              <GeneratorPage
                pages={pages}
                settings={settings}
                prefill={prefill}
                onClearPrefill={() => setPrefill(null)}
                onSaved={refreshPages}
                onRefreshSettings={refreshSettings}
                onOpenPageSettings={handleOpenPageSettings}
                onOpenAiSettings={() => setActiveTab('settings')}
                onSendToPlanner={handleSendToPlanner}
                notify={notify}
              />
            )}
            {activeTab === 'library' && (
              <LibraryPage
                pages={pages}
                onReuseProduct={handleReuseProduct}
                onSendToPlanner={handleSendToPlanner}
                onChanged={refreshPages}
                notify={notify}
              />
            )}
            {activeTab === 'pages' && (
              <PagesPage
                pages={pages}
                initialPageId={managePageId}
                onClearInitialPage={() => setManagePageId(null)}
                onRefreshPages={refreshPages}
                notify={notify}
              />
            )}
            {activeTab === 'ctas' && (
              <CtasPage
                pages={pages}
                onOpenPageSettings={handleOpenPageSettings}
                notify={notify}
              />
            )}
            {activeTab === 'planner' && (
              <PlannerPage
                pages={pages}
                settings={settings}
                plannerPrefill={plannerPrefill}
                onClearPlannerPrefill={() => setPlannerPrefill(null)}
                onRefreshSettings={refreshSettings}
                onReuseProduct={handleReuseProduct}
                onChanged={refreshPages}
                notify={notify}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsPage
                pages={pages}
                notify={notify}
              />
            )}
            {activeTab === 'export' && (
              <ExportPage
                pages={pages}
                onDataRestored={refreshPages}
                notify={notify}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsPage
                settings={settings}
                onRefreshSettings={refreshSettings}
                initialSubTab={settingsSubTab}
                onClearSubTab={() => setSettingsSubTab(null)}
                updateInfo={updateInfo}
                onUpdateInfoChange={setUpdateInfo}
                notify={notify}
              />
            )}
          </>
        )}
      </Layout>

      {/* Center Update Popup Modal */}
      <UpdateModal
        open={updateModalOpen}
        updateInfo={updateInfo}
        onUpdateInfoChange={setUpdateInfo}
        onClose={() => {
          setUpdateModalOpen(false);
        }}
        notify={notify}
      />

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 shadow-lg text-xs font-medium ${
              t.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            {t.type === 'error' ? (
              <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <span className="flex-1">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
