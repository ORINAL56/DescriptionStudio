import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const IMAGE_MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const VIDEO_MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/mp4',
  '.avi': 'video/x-msvideo',
};

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
  'video/x-msvideo': '.avi',
};

function resolveMediaMeta(originalName, rawContentType) {
  const mimeClean = String(rawContentType || '').split(';')[0].trim().toLowerCase();
  let ext = path.extname(String(originalName || '')).toLowerCase();
  if (!IMAGE_MIME_BY_EXT[ext] && !VIDEO_MIME_BY_EXT[ext]) {
    ext = EXT_BY_MIME[mimeClean] || '';
  }

  if (IMAGE_MIME_BY_EXT[ext]) {
    return {
      ext,
      kind: 'image',
      mimeType: IMAGE_MIME_BY_EXT[ext],
    };
  }
  if (VIDEO_MIME_BY_EXT[ext]) {
    return {
      ext,
      kind: 'video',
      mimeType: VIDEO_MIME_BY_EXT[ext],
    };
  }
  return null;
}

function isSafeFilename(raw) {
  const val = String(raw || '').trim();
  if (!val || val.includes('..') || val.includes('/') || val.includes('\\')) return false;
  return path.basename(val) === val;
}

/**
 * Create router for portable local media upload, Range-aware serving, and deletion.
 * Stores files directly under <mediaDir> (default data/media/) so copying data/ moves everything.
 * @param {string} mediaDir
 */
export function createMediaRouter(mediaDir) {
  fs.mkdirSync(mediaDir, { recursive: true });
  const router = express.Router();

  router.post(
    '/upload',
    express.raw({ type: '*/*', limit: '500mb' }),
    (req, res) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          return res.status(400).json({ error: 'ไม่พบข้อมูลไฟล์ที่อัปโหลด' });
        }

        const rawNameHeader = req.get('x-file-name') || 'media';
        let originalName = 'media';
        try {
          originalName = decodeURIComponent(rawNameHeader);
        } catch {
          originalName = rawNameHeader;
        }
        originalName = path.basename(originalName);

        const contentType = req.get('content-type') || '';
        const meta = resolveMediaMeta(originalName, contentType);
        if (!meta) {
          return res.status(400).json({
            error: 'ไม่รองรับประเภทไฟล์นี้ (รองรับรูปภาพ JPG/PNG/WebP/GIF และวิดีโอ MP4/MOV/WebM/M4V/AVI)',
          });
        }

        const filename = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${meta.ext}`;
        const fullPath = path.join(mediaDir, filename);
        fs.writeFileSync(fullPath, buffer);

        const width = Math.max(0, Number.parseInt(req.get('x-width') || '0', 10) || 0);
        const height = Math.max(0, Number.parseInt(req.get('x-height') || '0', 10) || 0);

        res.status(201).json({
          filename,
          original_name: originalName,
          kind: meta.kind,
          mime_type: meta.mimeType,
          size: buffer.length,
          width,
          height,
          url: `/api/media/${filename}`,
        });
      } catch (err) {
        res.status(500).json({ error: err.message || 'อัปโหลดไฟล์ไม่สำเร็จ' });
      }
    },
  );

  router.get('/:filename', (req, res) => {
    const requested = req.params.filename;
    if (!isSafeFilename(requested)) {
      return res.status(400).json({ error: 'ชื่อไฟล์ไม่ถูกต้อง' });
    }
    const resolvedDir = path.resolve(mediaDir);
    const fullPath = path.resolve(resolvedDir, requested);
    if (!fullPath.startsWith(resolvedDir + path.sep)) {
      return res.status(400).json({ error: 'ไม่อนุญาตให้เข้าถึงไฟล์นอกโฟลเดอร์สื่อ' });
    }
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'ไม่พบไฟล์สื่อที่ร้องขอ' });
    }
    return res.sendFile(fullPath);
  });

  router.delete('/:filename', (req, res) => {
    const requested = req.params.filename;
    if (!isSafeFilename(requested)) {
      return res.status(400).json({ error: 'ชื่อไฟล์ไม่ถูกต้อง' });
    }
    const resolvedDir = path.resolve(mediaDir);
    const fullPath = path.resolve(resolvedDir, requested);
    if (!fullPath.startsWith(resolvedDir + path.sep)) {
      return res.status(400).json({ error: 'ไม่อนุญาตให้ลบไฟล์นอกโฟลเดอร์สื่อ' });
    }
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
    return res.json({ deleted: true, filename: requested });
  });

  return router;
}
