import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileArchive,
  FolderOpen,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api, downloadFile } from '../api/client';

export default function ExportPage({ pages, onDataRestored, notify }) {
  const [statusData, setStatusData] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [zipPageId, setZipPageId] = useState('');
  const [zipStatus, setZipStatus] = useState('');
  const [restoreMode, setRestoreMode] = useState('merge');
  const [restoring, setRestoring] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const data = await api.getExportStatus();
      setStatusData(data);
    } catch (err) {
      notify('error', err.message || 'โหลดสถานะโฟลเดอร์ไม่สำเร็จ');
    }
  }, [notify]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await api.syncExport();
      setStatusData(res.status);
      notify('success', `ซิงค์ไฟล์ .txt ลงโฟลเดอร์ POST_DESCRIPTION สำเร็จ (${res.totalSynced} ไฟล์)`);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadZip = async () => {
    const qs = new URLSearchParams();
    if (zipPageId) qs.set('page_id', zipPageId);
    if (zipStatus) qs.set('status', zipStatus);
    const url = `/api/export/zip${qs.toString() ? `?${qs.toString()}` : ''}`;
    try {
      await downloadFile(url, 'POST_DESCRIPTION.zip');
      notify('success', 'ดาวน์โหลดไฟล์ ZIP เรียบร้อยแล้ว');
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      await downloadFile('/api/export/backup', 'DescriptionStudio_backup.json');
      notify('success', 'ดาวน์โหลด Backup JSON เรียบร้อยแล้ว');
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (
      restoreMode === 'replace' &&
      !window.confirm('โหมด Replace จะล้างข้อมูลโพสต์ เพจ และประวัติเดิมทั้งหมดแล้วแทนที่ด้วยไฟล์ Backup นี้ ยืนยันหรือไม่?')
    ) {
      e.target.value = '';
      return;
    }

    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.restoreBackup({ data: parsed, mode: restoreMode });
      notify(
        'success',
        `กู้คืนข้อมูลสำเร็จ (เพจ ${res.restored.pages}, โพสต์ ${res.restored.descriptions}, ประวัติ ${res.restored.content_history})`,
      );
      await loadStatus();
      onDataRestored?.();
    } catch (err) {
      notify('error', err.message || 'ไฟล์ Backup JSON ไม่ถูกต้อง');
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Export & Backup</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          จัดการไฟล์ TXT แยกโฟลเดอร์ตามเพจ (หนึ่งโพสต์ต่อหนึ่งไฟล์ เฉพาะข้อความพร้อมโพสต์ไม่มี Metadata) และสำรองฐานข้อมูล JSON
        </p>
      </div>

      {/* Folder Status Section */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <FolderOpen className="h-5 w-5 text-blue-600" />
              โฟลเดอร์ไฟล์ข้อความ (POST_DESCRIPTION)
            </h3>
            {statusData?.exportRoot && (
              <p className="text-xs text-slate-500 font-mono mt-0.5 break-all">
                {statusData.exportRoot}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer self-start"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'กำลังซิงค์...' : 'ซิงค์ไฟล์ TXT ทั้งหมดลงโฟลเดอร์'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(statusData?.folders || []).map((folder) => (
            <div key={folder.page_id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: folder.accent_color || '#2563EB' }}
                  />
                  <span className="font-bold text-sm text-slate-900">{folder.page_name}</span>
                </div>
                {folder.cta_key && (
                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-600 shrink-0">
                    {folder.cta_key}
                  </span>
                )}
              </div>
              <div className="text-xs font-mono text-slate-500 break-all">
                POST_DESCRIPTION/{folder.folder_name}/
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/80">
                <span className="text-slate-600">ในฐานข้อมูล: {folder.db_count} โพสต์</span>
                <span className="font-bold text-emerald-700">ไฟล์ TXT: {folder.txt_file_count}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Export ZIP & JSON Backup Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ZIP Export */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <FileArchive className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900">Export ZIP แยกโฟลเดอร์ตามเพจ</h3>
              <p className="text-xs text-slate-500">รวมไฟล์ .txt เฉพาะข้อความพร้อมโพสต์ (แยก Metadata ออก)</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกเพจ</label>
              <select
                value={zipPageId}
                onChange={(e) => setZipPageId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">ทุกเพจรวมกัน</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.folder_name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">สถานะโพสต์</label>
              <select
                value={zipStatus}
                onChange={(e) => setZipStatus(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">ทุกสถานะ</option>
                <option value="Draft">Draft เท่านั้น</option>
                <option value="Ready">Ready เท่านั้น</option>
                <option value="Published">Published เท่านั้น</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 px-4 text-sm font-semibold cursor-pointer"
          >
            <Download className="h-4 w-4" /> ดาวน์โหลดไฟล์ .ZIP
          </button>
        </div>

        {/* JSON Backup & Restore */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Download className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900">Backup & Restore ข้อมูล (JSON)</h3>
              <p className="text-xs text-slate-500">สำรองเพจ, CTA, สินค้า, คลังโพสต์ และประวัติทั้งหมด (ไม่รวม API Key)</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadBackup}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-4 text-sm font-semibold cursor-pointer"
          >
            <Download className="h-4 w-4" /> ดาวน์โหลด Backup JSON
          </button>

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">นำเข้าไฟล์ Backup (.json)</span>
              <select
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs bg-white"
              >
                <option value="merge">ผสานข้อมูลเพิ่ม (Merge)</option>
                <option value="replace">แทนที่ข้อมูลเดิมทั้งหมด (Replace)</option>
              </select>
            </div>

            <label className="flex items-center justify-center gap-2 w-full rounded-xl border border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 py-3 px-4 text-xs font-semibold text-slate-700 cursor-pointer">
              <Upload className="h-4 w-4 text-blue-600" />
              {restoring ? 'กำลังกู้คืนข้อมูล...' : 'เลือกไฟล์ .json เพื่อกู้คืนข้อมูล'}
              <input
                type="file"
                accept=".json,application/json"
                disabled={restoring}
                onChange={handleRestoreFile}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
