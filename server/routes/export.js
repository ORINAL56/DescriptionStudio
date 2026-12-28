import express from 'express';
import {
  buildZipBuffer,
  createJsonBackup,
  getExportStatus,
  restoreJsonBackup,
  syncAllDescriptions,
} from '../services/exportService.js';
import { syncReportAnalytics } from '../services/analyticsService.js';
import {
  buildPostSummaryReport,
  buildPostSummaryXlsx,
} from '../services/reportService.js';

export function createExportRouter(
  db,
  exportDir,
  nowFn = () => new Date(),
  publishOptions = {},
) {
  const router = express.Router();

  router.get('/report', (req, res) => {
    try {
      const report = buildPostSummaryReport(db, {
        period: req.query.period,
        date: req.query.date,
        month: req.query.month,
        start_date: req.query.start_date,
        end_date: req.query.end_date,
        page_id: req.query.page_id,
        status_scope: req.query.status_scope,
        now: nowFn(),
      });
      res.json(report);
    } catch (err) {
      res.status(400).json({ error: err.message || 'ไม่สามารถสร้างรายงานสรุปได้' });
    }
  });

  router.post('/report/sync-metrics', async (req, res) => {
    try {
      const body = req.body || {};
      const now = nowFn();
      const sync = await syncReportAnalytics(
        db,
        {
          period: body.period,
          date: body.date,
          month: body.month,
          start_date: body.start_date,
          end_date: body.end_date,
          page_id: body.page_id,
          now,
        },
        publishOptions,
      );
      const report = buildPostSummaryReport(db, {
        period: body.period,
        date: body.date,
        month: body.month,
        start_date: body.start_date,
        end_date: body.end_date,
        page_id: body.page_id,
        status_scope: body.status_scope,
        now,
      });
      res.json({ sync, report });
    } catch (err) {
      res.status(500).json({ error: err.message || 'ไม่สามารถดึงยอด Reach / Views ได้' });
    }
  });

  router.get('/report/xlsx', async (req, res) => {
    try {
      const report = buildPostSummaryReport(db, {
        period: req.query.period,
        date: req.query.date,
        month: req.query.month,
        start_date: req.query.start_date,
        end_date: req.query.end_date,
        page_id: req.query.page_id,
        status_scope: req.query.status_scope,
        now: nowFn(),
      });
      const buffer = await buildPostSummaryXlsx(report);
      const startSlug = report.meta.start_date.replace(/-/g, '');
      const endSlug = report.meta.end_date.replace(/-/g, '');
      const rangeSlug = startSlug === endSlug ? startSlug : `${startSlug}_to_${endSlug}`;
      const filename = `DescriptionStudio_Report_${rangeSlug}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err.message || 'ไม่สามารถสร้างไฟล์ Excel ได้' });
    }
  });

  router.get('/status', (_req, res) => {
    res.json(getExportStatus(db, exportDir));
  });

  router.post('/sync', (_req, res) => {
    const result = syncAllDescriptions(db, exportDir);
    res.json({
      ...result,
      status: getExportStatus(db, exportDir),
    });
  });

  router.get('/zip', async (req, res) => {
    try {
      const pageId = req.query.page_id ? Number(req.query.page_id) : null;
      const status = req.query.status ? String(req.query.status) : null;

      let filenameSlug = 'ALL_PAGES';
      if (pageId) {
        const page = db.prepare('SELECT folder_name FROM pages WHERE id = ?').get(pageId);
        if (!page) {
          return res.status(404).json({ error: 'ไม่พบเพจที่เลือกสำหรับ Export ZIP' });
        }
        filenameSlug = page.folder_name;
      }

      const buffer = await buildZipBuffer(db, { pageId, status });
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="POST_DESCRIPTION_${filenameSlug}_${dateStr}.zip"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err.message || 'ไม่สามารถสร้างไฟล์ ZIP ได้' });
    }
  });

  router.get('/backup', (_req, res) => {
    const backup = createJsonBackup(db);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="DescriptionStudio_backup_${dateStr}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });

  router.post('/restore', (req, res) => {
    try {
      const { data, mode = 'merge' } = req.body || {};
      const payload = typeof data === 'string' ? JSON.parse(data) : data || req.body;
      const safeMode = mode === 'replace' ? 'replace' : 'merge';
      const result = restoreJsonBackup(db, payload, safeMode, exportDir);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'ไม่สามารถกู้คืนข้อมูล Backup ได้' });
    }
  });

  return router;
}
