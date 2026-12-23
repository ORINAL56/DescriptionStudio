import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { formatReleaseNotes } from '../utils/releaseNotes';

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

export default function UpdateModal({ open, updateInfo, onUpdateInfoChange, onClose, notify }) {
  const [liveState, setLiveState] = useState(updateInfo?.state || null);
  const [startingDownload, setStartingDownload] = useState(false);
  const [applying, setApplying] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [restartNote, setRestartNote] = useState('');

  const pollTimerRef = useRef(null);
  const restartTimerRef = useRef(null);

  useEffect(() => {
    if (updateInfo?.state) {
      setLiveState(updateInfo.state);
    }
  }, [updateInfo?.state]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (restartTimerRef.current) clearInterval(restartTimerRef.current);
    };
  }, []);

  const lastCheck = liveState?.last_check || updateInfo?.last_check || null;
  const currentVersion = updateInfo?.current_version || lastCheck?.current_version || '1.0.0';
  const latestVersion = lastCheck?.latest_version || '';
  const forceUpdate = Boolean(lastCheck?.force_update);
  const canAutoInstall = Boolean(updateInfo?.can_auto_install ?? lastCheck?.can_auto_install);
  const releaseSummary = formatReleaseNotes(lastCheck?.release_notes);
  const isDownloading =
    liveState?.status === 'downloading' || liveState?.status === 'verifying';
  const isReady = liveState?.status === 'ready_to_apply';
  const isBusyApplying =
    liveState?.status === 'backing_up' ||
    liveState?.status === 'applying' ||
    liveState?.status === 'restarting';

  useEffect(() => {
    if (!open || (!isDownloading && !isBusyApplying)) {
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
        if (typeof onUpdateInfoChange === 'function') {
          onUpdateInfoChange((prev) => (prev ? { ...prev, state: st } : prev));
        }
        if (st.status === 'ready_to_apply' || st.status === 'idle') {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        } else if (st.status === 'error') {
          setErrorMsg(st.error || st.message || 'ดาวน์โหลดอัปเดตไม่สำเร็จ');
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      } catch {
        // Ignore transient errors while restarting
      }
    }, 500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [open, isDownloading, isBusyApplying, onUpdateInfoChange]);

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
        // Waiting for new .exe to finish starting
      }
      if (attempts > 45) {
        clearInterval(restartTimerRef.current);
        restartTimerRef.current = null;
        setRestartNote(
          'กำลังใช้เวลานานกว่าปกติ สามารถปิดหน้าต่างนี้แล้วเปิด DescriptionStudio.exe ใหม่ได้เลย',
        );
      }
    }, 1200);
  }, []);

  const handleDownload = async () => {
    setStartingDownload(true);
    setErrorMsg('');
    try {
      const res = await api.startUpdateDownload();
      if (res?.state) {
        setLiveState(res.state);
        if (typeof onUpdateInfoChange === 'function') {
          onUpdateInfoChange((prev) => (prev ? { ...prev, state: res.state } : prev));
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'เริ่มดาวน์โหลดอัปเดตไม่สำเร็จ');
      if (notify) notify('error', err.message || 'เริ่มดาวน์โหลดอัปเดตไม่สำเร็จ');
    } finally {
      setStartingDownload(false);
    }
  };

  const handleApply = async () => {
    setApplying(true);
    setErrorMsg('');
    try {
      const res = await api.applyUpdate();
      if (res?.restarting) {
        startRestartPolling(res.target_version || latestVersion);
      }
    } catch (err) {
      setErrorMsg(err.message || 'ติดตั้งอัปเดตไม่สำเร็จ');
      if (notify) notify('error', err.message || 'ติดตั้งอัปเดตไม่สำเร็จ');
      setApplying(false);
    }
  };

  if (!open || !lastCheck?.has_update) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl border shrink-0 ${
                forceUpdate
                  ? 'bg-amber-50 border-amber-200 text-amber-600'
                  : 'bg-blue-50 border-blue-200 text-blue-600'
              }`}
            >
              {forceUpdate ? (
                <AlertTriangle className="h-6 w-6" />
              ) : (
                <ArrowUpCircle className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900">
                  {forceUpdate ? 'อัปเดตสำคัญ (จำเป็น)' : 'มีเวอร์ชันใหม่พร้อมให้อัปเดต'}
                </h3>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  v{currentVersion} → v{latestVersion}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {lastCheck.published_at ? `เผยแพร่เมื่อ ${formatThaiDate(lastCheck.published_at)}` : 'DescriptionStudio Release'}
                {lastCheck.asset_size > 0 ? ` · ขนาด ${formatBytes(lastCheck.asset_size)}` : ''}
              </p>
            </div>
          </div>

          {!forceUpdate && !restarting && (
            <button
              type="button"
              onClick={onClose}
              aria-label="ไว้ทีหลัง"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4">
          {restarting ? (
            <div className="py-6 text-center space-y-3">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <div className="text-sm font-bold text-slate-900">กำลังอัปเดตและรีสตาร์ทโปรแกรม</div>
              <p className="text-xs text-slate-500 leading-relaxed">{restartNote}</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  ข้อมูลเพจ โพสต์ แพลนเนอร์ และ API Key ในโฟลเดอร์ <code className="font-mono">data/</code> จะอยู่ครบเหมือนเดิม (สำรองอัตโนมัติก่อนอัปเดต)
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  มีอะไรใหม่ในเวอร์ชันนี้
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed max-h-44 overflow-y-auto">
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

              {(isDownloading || isReady) && (
                <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-blue-800 flex items-center gap-2">
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                      {liveState?.message || (isReady ? 'ดาวน์โหลดเสร็จแล้ว พร้อมติดตั้ง' : 'กำลังดาวน์โหลด...')}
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
                        isReady ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, liveState?.percent || 0))}%` }}
                    />
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
                  <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!restarting && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 px-6 py-4 bg-slate-50 border-t border-slate-100">
            <div className="flex items-center gap-2">
              {!forceUpdate && (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ไว้ทีหลัง
                </button>
              )}

              {isReady ? (
                canAutoInstall ? (
                  <button
                    type="button"
                    disabled={applying || isBusyApplying}
                    onClick={handleApply}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    {applying || isBusyApplying ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    อัปเดตและรีสตาร์ทตอนนี้
                  </button>
                ) : (
                  <span className="text-[11px] font-medium text-amber-700">
                    โหมด Dev: ดาวน์โหลดจากหน้า Release แทน
                  </span>
                )
              ) : isDownloading ? (
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600/80 text-white px-4 py-2 text-xs font-semibold opacity-80"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  กำลังดาวน์โหลด ({liveState?.percent || 0}%)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={startingDownload || !lastCheck.download_url}
                  onClick={handleDownload}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {startingDownload ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  ดาวน์โหลดอัปเดต (v{latestVersion})
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
