import React, { useState } from 'react';
import {
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  CalendarDays,
  Download,
  Layers,
  Megaphone,
  Menu,
  Moon,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'generator', label: 'สร้าง Description', icon: Sparkles },
  { id: 'library', label: 'คลัง Description', icon: BookOpen },
  { id: 'planner', label: 'Content Planner', icon: CalendarDays },
  { id: 'reports', label: 'สรุปรายงาน Excel', icon: BarChart3 },
  { id: 'pages', label: 'จัดการเพจ', icon: Layers },
  { id: 'ctas', label: 'จัดการ CTA', icon: Megaphone },
  { id: 'export', label: 'Export & Backup', icon: Download },
  { id: 'settings', label: 'ตั้งค่า & อัปเดต', icon: Settings },
];

export default function Layout({
  activeTab,
  onNavigate,
  settings,
  pages,
  theme = 'light',
  onToggleTheme,
  updateInfo,
  onOpenUpdates,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const appVersion = updateInfo?.current_version || settings?.app_version || '1.0.0';
  const latestVersion = updateInfo?.last_check?.latest_version || '';
  const hasUpdate = Boolean(updateInfo?.last_check?.has_update);

  const providerLabel =
    settings?.ai_provider === 'gemini'
      ? `Gemini (${settings.gemini_model || 'flash'})`
      : settings?.ai_provider === 'deepseek'
      ? `DeepSeek (${settings.deepseek_model || 'deepseek-chat'})`
      : settings?.ai_provider === 'custom'
      ? `${settings.custom_label || 'Custom'} (${settings.custom_model || 'API'})`
      : 'Local Demo Mode';

  const providerDotColor =
    settings?.ai_provider === 'gemini' ||
    settings?.ai_provider === 'deepseek' ||
    settings?.ai_provider === 'custom'
      ? 'bg-emerald-500'
      : 'bg-amber-500';

  const handleNav = (id) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-100">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
          <Sparkles className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-bold text-slate-900 leading-tight truncate">
            DescriptionStudio
          </h1>
          <p className="text-xs text-slate-500 truncate">สร้างโพสต์ & คลังคอนเทนต์</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`h-4.5 w-4.5 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.id === 'settings' && hasUpdate && (
                <span
                  title={`มีเวอร์ชันใหม่ v${latestVersion}`}
                  className="h-2 w-2 rounded-full bg-blue-600 shrink-0"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-100 space-y-3">
        <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/70">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
            เพจที่เชื่อมต่อ ({pages?.length || 0})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(pages || []).map((p) => (
              <span
                key={p.id}
                title={p.contact_status?.hasPlaceholders ? 'ยังมีข้อมูลติดต่อ Placeholder' : 'ข้อมูลติดต่อพร้อมใช้งาน'}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white border border-slate-200 text-slate-700"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: p.accent_color || '#2563EB' }}
                />
                {p.name}
                {p.contact_status?.hasPlaceholders && (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                )}
              </span>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleNav('settings')}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 font-medium text-slate-700 truncate">
            <span className={`h-2 w-2 rounded-full shrink-0 ${providerDotColor}`} />
            <span className="truncate">{providerLabel}</span>
          </span>
          <span className="text-blue-600 font-medium shrink-0 ml-2">ตั้งค่า</span>
        </button>

        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-indigo-500" />
              )}
              <span>{theme === 'dark' ? 'โหมดสว่าง (Light)' : 'โหมดมืด (Dark)'}</span>
            </span>
            <span
              className={`inline-flex h-4.5 w-8 items-center rounded-full p-0.5 transition-colors ${
                theme === 'dark' ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="h-3.5 w-3.5 rounded-full bg-white dark:!bg-white shadow-xs" />
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (typeof onOpenUpdates === 'function') {
              onOpenUpdates();
            } else {
              handleNav('settings');
            }
            setMobileOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
            hasUpdate
              ? 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
              : 'bg-slate-50 border-slate-200/80 text-slate-500 hover:bg-slate-100 hover:text-slate-700'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            <ArrowUpCircle className={`h-3.5 w-3.5 shrink-0 ${hasUpdate ? 'text-blue-600' : 'text-slate-400'}`} />
            <span className="truncate">
              {hasUpdate ? `อัปเดตใหม่ v${latestVersion}` : `เวอร์ชัน v${appVersion}`}
            </span>
          </span>
          <span className="font-semibold shrink-0 ml-2">
            {hasUpdate ? 'อัปเดต' : 'ตรวจ'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="font-bold text-sm text-slate-900">DescriptionStudio</span>
        </div>
        <div className="flex items-center gap-1.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
              title={theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5 text-amber-400" />
              ) : (
                <Moon className="h-5 w-5 text-indigo-500" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="เปิดเมนู"
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full bg-white shadow-xl z-10">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="ปิดเมนู"
              className="absolute top-3.5 right-3 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <div
          className={`${
            activeTab === 'planner' ? 'max-w-[1600px]' : 'max-w-7xl'
          } mx-auto px-4 sm:px-6 lg:px-8 py-6`}
        >
          {children}
        </div>
      </main>
    </div>
  );
}
