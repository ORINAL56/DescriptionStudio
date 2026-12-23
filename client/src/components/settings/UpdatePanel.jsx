import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../../api/client';
import { formatReleaseNotes } from '../../utils/releaseNotes';

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (!num) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function formatThaiDate(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function UpdatePanel({
  settings,
  onRefreshSettings,
  updateInfo,
  onUpdateInfoChange,
  notify,
}) {
  const [info, setInfo] = useState(updateInfo || null);
  const [liveState, setLiveState] = useState(updateInfo?.state || null);
  const [backups, setBackups] = useState(updateInfo?.backups || []);
  const [loadingInfo, setLoadingInfo] = useState(!updateInfo);
  const [checking, setChecking] = useState(false);
  const [startingDownload, setStartingDownload] = useState(false);
  const [applying, setApplying] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [savingRepo, setSavingRepo] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const [repoInput, setRepoInput] = useState(
    updateInfo?.update_repo || settings?.update_repo || '',
  );
  const [tokenInput, setTokenInput] = useState('');
  const [autoCheck, setAutoCheck] = useState(
    updateInfo?.auto_check_updates ?? settings?.auto_check_updates ?? true,
  );
  const [autoDownload, setAutoDownload] = useState(
    updateInfo?.auto_download_updates ?? settings?.auto_download_updates ?? true,
  );
  const [errorBanner, setErrorBanner] = useState('');
  const [restartNote, setRestartNote] = useState('');

  const pollTimerRef = useRef(null);
  const restartTimerRef = useRef(null);

  const syncInfoUp = useCallback(
    (nextInfo) => {
      setInfo(nextInfo);
      if (nextInfo?.state) setLiveState(nextInfo.state);
      if (Array.isArray(nextInfo?.backups)) setBackups(nextInfo.backups);
      if (typeof onUpdateInfoChange === 'function') {
        onUpdateInfoChange(nextInfo);
      }
    },
    [onUpdateInfoChange],
  );

  const loadInfo = useCallback(async () => {
    try {
      const data = await api.getUpdateInfo();
      syncInfoUp(data);
      setRepoInput((prev) => prev || data.update_repo || '');
      setAutoCheck(data.auto_check_updates ?? true);
      setAutoDownload(data.auto_download_updates ?? true);
    } catch (err) {
      setErrorBanner(err.message || 'ไม่สามารถโหลดข้อมูลอัปเดตได้');
    } finally {
      setLoadingInfo(false);
    }
  }, [syncInfoUp]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  useEffect(() => {
    if (!updateInfo) return;
    setInfo(updateInfo);
    if (updateInfo.state) setLiveState(updateInfo.state);
    if (Array.isArray(updateInfo.backups)) setBackups(updateInfo.backups);
  }, [updateInfo]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (restartTimerRef.current) clearInterval(restartTimerRef.current);
    };
  }, []);

  const isDownloading =
    liveState?.status === 'downloading' || liveState?.status === 'verifying';
  const isBusyApplying =
    liveState?.status === 'backing_up' ||
    liveState?.status === 'applying' ||
    liveState?.status === 'restarting';

  useEffect(() => {
    if (!isDownloading && !isBusyApplying) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    if (pollTimerRef.current) return;
    pollTimerRef.current = setInterval(async () => {
      try {
        const st = await api.getUpdateStatus();
        setLiveState(st);
        if (Array.isArray(st.backups)) setBackups(st.backups);
        if (st.status === 'ready_to_apply') {
          notify('success', st.message || 'ดาวน์โหลดอัปเดตเรียบร้อย พร้อมติดตั้ง');
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        } else if (st.status === 'error') {
          setErrorBanner(st.error || st.message || 'เกิดข้อผิดพลาดระหว่างอัปเดต');
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        } else if (st.status === 'idle') {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      } catch {
        // Server may be restarting — ignore transient polling error
      }
    }, 500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [isDownloading, isBusyApplying, notify]);

  const startRestartPolling = useCallback((expectedVersion) => {
    setRestarting(true);
    setRestartNote(
      `กำลังรีสตาร์ท DescriptionStudio เป็นเวอร์ชัน v${expectedVersion || 'ใหม่'} กรุณารอสักครู่...`,
    );
    if (restartTimerRef.current) clearInterval(restartTimerRef.current);

    let attempts = 0;
    restartTimerRef.current = setInterval(async () => {
      attempts += 1;
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok && (!expectedVersion || data.version === expectedVersion || attempts > 4)) {
            clearInterval(restartTimerRef.current);
            restartTimerRef.current = null;
            window.location.reload();
          }
        }
      } catch {
        // Waiting for new executable to finish starting
      }
      if (attempts > 45) {
        clearInterval(restartTimerRef.current);
        restartTimerRef.current = null;
        setRestartNote(
          'โปรแกรมกำลังใช้เวลาเปิดนานกว่าปกติ สามารถปิดหน้าต่างนี้แล้วเปิด DescriptionStudio.exe ใหม่ได้เลย',
        );
      }
    }, 1200);
  }, []);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingRepo(true);
    setErrorBanner('');
    try {
      const payload = {
        update_repo: repoInput.trim(),
        auto_check_updates: autoCheck,
        auto_download_updates: autoDownload,
      };
      if (tokenInput.trim()) payload.update_github_token = tokenInput.trim();
      const updatedSettings = await api.updateSettings(payload);
      setTokenInput('');
      setRepoInput(updatedSettings.update_repo || '');
      if (onRefreshSettings) await onRefreshSettings();
      const freshInfo = await api.getUpdateInfo();
      syncInfoUp(freshInfo);
      notify('success', 'บันทึกการตั้งค่า GitHub Releases เรียบร้อย');
    } catch (err) {
      setErrorBanner(err.message || 'บันทึกการตั้งค่าอัปเดตไม่สำเร็จ');
      notify('error', err.message || 'บันทึกการตั้งค่าอัปเดตไม่สำเร็จ');
    } finally {
      setSavingRepo(false);
    }
  };

  const handleClearToken = async () => {
    try {
      await api.updateSettings({ clear_update_github_token: true });
      if (onRefreshSettings) await onRefreshSettings();
      const freshInfo = await api.getUpdateInfo();
      syncInfoUp(freshInfo);
      notify('success', 'ลบ GitHub Token แล้ว');
    } catch (err) {
      notify('error', err.message || 'ลบ GitHub Token ไม่สำเร็จ');
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setErrorBanner('');
    try {
      const result = await api.checkForUpdates({
        repo: repoInput.trim() || undefined,
        token: tokenInput.trim() || undefined,
      });
      const freshInfo = await api.getUpdateInfo();
      syncInfoUp({
        ...freshInfo,
        last_check: result,
        state: { ...freshInfo.state, last_check: result },
      });
      if (result.has_update) {
        notify('success', `พบเวอร์ชันใหม่ v${result.latest_version}!`);
      } else {
        notify('success', `ใช้งานเวอร์ชันล่าสุดอยู่แล้ว (v${result.current_version})`);
      }
    } catch (err) {
      setErrorBanner(err.message || 'ไม่สามารถตรวจสอบอัปเดตได้');
      notify('error', err.message || 'ไม่สามารถตรวจสอบอัปเดตได้');
    } finally {
      setChecking(false);
    }
  };

  const handleDownload = async () => {
    setStartingDownload(true);
    setErrorBanner('');
    try {
      const res = await api.startUpdateDownload({
        repo: repoInput.trim() || undefined,
        token: tokenInput.trim() || undefined,
      });
      if (res?.state) setLiveState(res.state);
      notify('success', 'เริ่มดาวน์โหลดอัปเดตแล้ว...');
    } catch (err) {
      setErrorBanner(err.message || 'เริ่มดาวน์โหลดอัปเดตไม่สำเร็จ');
      notify('error', err.message || 'เริ่มดาวน์โหลดอัปเดตไม่สำเร็จ');
    } finally {
      setStartingDownload(false);
    }
  };

  const handleCancel = async () => {
    try {
      const res = await api.cancelUpdateDownload();
      if (res?.state) setLiveState(res.state);
      setErrorBanner('');
      notify('success', 'ยกเลิกการดาวน์โหลดแล้ว');
    } catch (err) {
      notify('error', err.message || 'ยกเลิกการดาวน์โหลดไม่สำเร็จ');
    }
  };

  const handleApply = async () => {
    setApplying(true);
    setErrorBanner('');
    try {
      const res = await api.applyUpdate();
      if (res?.restarting) {
        startRestartPolling(res.target_version || lastCheck?.latest_version);
      }
    } catch (err) {
      setErrorBanner(err.message || 'ติดตั้งอัปเดตไม่สำเร็จ');
      notify('error', err.message || 'ติดตั้งอัปเดตไม่สำเร็จ');
      setApplying(false);
    }
  };

  const currentVersion = info?.current_version || settings?.app_version || '1.0.0';
  const canAutoInstall = Boolean(info?.can_auto_install);
  const lastCheck = liveState?.last_check || info?.last_check || null;
  const hasUpdate = Boolean(lastCheck?.has_update);
  const releaseSummary = formatReleaseNotes(lastCheck?.release_notes);

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Restart Overlay */}
      {restarting && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl space-y-4">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">กำลังอัปเดตและรีสตาร์ทโปรแกรม</h3>
            <p className="text-sm text-slate-500 leading-relaxed">{restartNote}</p>
            {liveState?.backup_name && (
              <div className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                สำรองฐานข้อมูลเรียบร้อย: {liveState.backup_name}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Version & Runtime Status Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
              <ArrowUpCircle className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-slate-900">
                  DescriptionStudio v{currentVersion}
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    canAutoInstall
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  <HardDrive className="h-3 w-3" />
                  {canAutoInstall ? 'Portable .exe — อัปเดตอัตโนมัติได้' : 'โหมด Dev (รันจากโค้ด)'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {lastCheck?.checked_at
                  ? `ตรวจสอบล่าสุด: ${formatThaiDate(lastCheck.checked_at)}`
                  : 'ยังไม่ได้ตรวจสอบอัปเดตในเซสชันนี้'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingInfo || checking || isDownloading || isBusyApplying}
            onClick={handleCheck}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer transition-colors"
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {checking ? 'กำลังตรวจสอบ...' : 'ตรวจสอบอัปเดตตอนนี้'}
          </button>
        </div>

        {errorBanner && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
            <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorBanner}</span>
          </div>
        )}
      </div>

      {/* Release & Update Action Card */}
      {lastCheck && (
        <div
          className={`bg-white rounded-2xl border p-5 shadow-xs space-y-4 ${
            hasUpdate ? 'border-blue-300' : 'border-slate-200'
          }`}
        >
          {!hasUpdate ? (
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    คุณกำลังใช้งานเวอร์ชันล่าสุดอยู่แล้ว (v{currentVersion})
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Release ล่าสุดบน {lastCheck.repo}: {lastCheck.tag_name}
                    {lastCheck.published_at ? ` · เผยแพร่ ${formatThaiDate(lastCheck.published_at)}` : ''}
                  </div>
                </div>
              </div>
              {lastCheck.html_url && (
                <a
                  href={lastCheck.html_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                >
                  เปิดหน้า Release <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mb-2">
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    พบเวอร์ชันใหม่: v{currentVersion} → v{lastCheck.latest_version}
                  </div>
                  <h4 className="text-base font-bold text-slate-900">
                    {lastCheck.release_name || lastCheck.tag_name}
                  </h4>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                    {lastCheck.published_at && (
                      <span>เผยแพร่: {formatThaiDate(lastCheck.published_at)}</span>
                    )}
                    {lastCheck.asset_size > 0 && (
                      <span>ขนาดไฟล์: {formatBytes(lastCheck.asset_size)}</span>
                    )}
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {lastCheck.expected_sha256
                        ? 'มี SHA-256 สำหรับตรวจสอบความถูกต้อง'
                        : 'ตรวจสอบ PE Signature (.exe) อัตโนมัติ'}
                    </span>
                  </div>
                </div>
                {lastCheck.html_url && (
                  <a
                    href={lastCheck.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    หน้า Release บน GitHub <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  มีอะไรใหม่ในเวอร์ชันนี้
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto">
                  {releaseSummary.items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-blue-500 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {lastCheck.html_url && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200/80">
                    <a
                      href={lastCheck.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      อ่านรายละเอียดอัปเดตฉบับเต็ม <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* Download Progress Bar */}
              {(isDownloading || liveState?.status === 'ready_to_apply') && (
                <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-blue-800 flex items-center gap-2">
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                      {liveState?.message || 'กำลังดำเนินการ...'}
                    </span>
                    <span className="text-blue-700 tabular-nums">
                      {liveState?.percent || 0}%
                      {liveState?.total_bytes > 0
                        ? ` · ${formatBytes(liveState.downloaded_bytes)} / ${formatBytes(liveState.total_bytes)}`
                        : ''}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        liveState?.status === 'ready_to_apply' ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, liveState?.percent || 0))}%` }}
                    />
                  </div>
                  {liveState?.staged_sha256 && (
                    <div className="text-[11px] text-slate-500 break-all">
                      SHA-256: <span className="font-mono">{liveState.staged_sha256}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {liveState?.status === 'ready_to_apply' ? (
                  <>
                    {canAutoInstall ? (
                      <button
                        type="button"
                        disabled={applying || isBusyApplying}
                        onClick={handleApply}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
                      >
                        {applying || isBusyApplying ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="h-4 w-4" />
                        )}
                        สำรองฐานข้อมูล & รีสตาร์ทเพื่ออัปเดตทันที
                      </button>
                    ) : (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
                        ดาวน์โหลดและตรวจสอบไฟล์ผ่านแล้ว (โหมด Dev ไม่สามารถแทนที่ .exe อัตโนมัติได้ — กรุณาดาวน์โหลดไฟล์จากหน้า Release หรืออัปเดตผ่าน Git)
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      ยกเลิกไฟล์ที่ดาวน์โหลด
                    </button>
                  </>
                ) : isDownloading ? (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-4 py-2 text-xs font-semibold text-rose-700 cursor-pointer"
                  >
                    ยกเลิกการดาวน์โหลด
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={startingDownload || !lastCheck.download_url}
                    onClick={handleDownload}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    {startingDownload ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    ดาวน์โหลดอัปเดต (v{lastCheck.latest_version})
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* GitHub Repository Configuration */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-blue-600" /> ตั้งค่าแหล่งอัปเดต (GitHub Releases)
          </h3>
          {info?.has_github_token ? (
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                บันทึก Token แล้ว ({info.github_token_masked})
              </span>
              <button
                type="button"
                onClick={handleClearToken}
                className="text-xs text-rose-600 hover:underline cursor-pointer"
              >
                ลบ Token
              </button>
            </div>
          ) : (
            <span className="text-xs text-slate-400">Public Repo ไม่ต้องใส่ Token</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              GitHub Repository (owner/repo หรือวาง URL)
            </label>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="เช่น owner/DescriptionStudio"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              GitHub Token (ไม่บังคับ — สำหรับ Private Repo)
            </label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="ghp_... หรือ github_pat_..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(e) => setAutoCheck(e.target.checked)}
            className="mt-1 rounded border-slate-300 text-blue-600"
          />
          <div>
            <div className="text-xs font-bold text-slate-900">
              ตรวจสอบอัปเดตอัตโนมัติเมื่อเปิดโปรแกรม
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              ตรวจสอบเงียบๆ เบื้องหลังเมื่อมีอินเทอร์เน็ตและแจ้งเตือนเป็นหน้าต่างกลางจอหากพบเวอร์ชันใหม่
            </div>
          </div>
        </label>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={autoDownload}
            onChange={(e) => setAutoDownload(e.target.checked)}
            className="mt-1 rounded border-slate-300 text-blue-600"
          />
          <div>
            <div className="text-xs font-bold text-slate-900">
              ดาวน์โหลดไฟล์อัปเดตเตรียมไว้เบื้องหลังอัตโนมัติ (โหมด .exe)
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              โหลดและตรวจสอบ SHA-256 รอไว้เงียบๆ เพื่อให้กดปุ่มรีสตาร์ทอัปเดตได้ทันทีโดยไม่ต้องรอนาน
            </div>
          </div>
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingRepo}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingRepo ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าอัปเดต'}
          </button>
        </div>
      </form>

      {/* Pre-Update SQLite Backups */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-600" /> ไฟล์สำรองฐานข้อมูลก่อนอัปเดต (data/backups)
          </h3>
          <span className="text-[11px] text-slate-400">เก็บอัตโนมัติ 10 ไฟล์ล่าสุด</span>
        </div>

        {backups.length === 0 ? (
          <p className="text-xs text-slate-500">
            ยังไม่มีไฟล์สำรอง — ระบบจะสำรองฐานข้อมูลด้วย <code className="font-mono">VACUUM INTO</code> อัตโนมัติทุกครั้งก่อนติดตั้งอัปเดตใหม่
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
            {backups.map((b) => (
              <div
                key={b.name}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs bg-slate-50/50"
              >
                <span className="font-mono text-slate-800 truncate">{b.name}</span>
                <span className="text-slate-500 shrink-0 tabular-nums">
                  {formatBytes(b.size)} · {formatThaiDate(b.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Release Guide */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowGuide((v) => !v)}
          className="w-full flex items-center justify-between px-5 py-3.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          <span>วิธีปล่อยเวอร์ชันใหม่ขึ้น GitHub Releases (3 ขั้นตอน)</span>
          {showGuide ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>
        {showGuide && (
          <div className="px-5 pb-4 pt-1 border-t border-slate-100 space-y-2 text-xs text-slate-600 leading-relaxed">
            <p>
              <strong>1. เปลี่ยนเลขเวอร์ชันและเขียนสรุปอัปเดต</strong> ใน <code className="font-mono">package.json</code> (เช่น{' '}
              <code className="font-mono">1.0.0 → 1.1.0</code>) และเขียนข้อสรุปภาษาไทยสั้นๆ ใน{' '}
              <code className="font-mono">RELEASE_NOTES.md</code> จากนั้น Commit โค้ดขึ้น GitHub
            </p>
            <p>
              <strong>2. ติด Tag และ Push</strong> เช่น{' '}
              <code className="font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-800">
                git tag v1.1.0 && git push origin main --tags
              </code>
            </p>
            <p>
              <strong>3. รอ GitHub Actions สร้าง Release อัตโนมัติ</strong> — Workflow{' '}
              <code className="font-mono">.github/workflows/release.yml</code> จะรันเทสต์ Build{' '}
              <code className="font-mono">DescriptionStudio.exe</code> พร้อมสร้าง{' '}
              <code className="font-mono">SHA256SUMS.txt</code> และ{' '}
              <code className="font-mono">latest.json</code> ให้อัตโนมัติ จากนั้นทุกเครื่องกดอัปเดตได้ทันที!
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
