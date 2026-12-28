import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Globe,
  ImagePlus,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  Search,
  Send,
  Share2,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { formatThaiDate, getTodayKey } from '../../utils/plannerDates';
import FacebookMediaGrid from './FacebookMediaGrid';

function readImageDimensions(file) {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
      URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => {
      resolve({ width: 0, height: 0 });
      URL.revokeObjectURL(objectUrl);
    };
    img.src = objectUrl;
  });
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export default function PostFormModal({
  open,
  mode = 'create', // 'create' | 'edit'
  initialPost = null,
  initialDate = '',
  initialPageId = '',
  pages = [],
  windowDays = 14,
  onClose,
  onSaved,
  notify,
}) {
  const [form, setForm] = useState({
    page_id: '',
    product_id: null,
    product_name: '',
    description_id: null,
    header: '',
    description_text: '',
    planned_date: '',
    planned_time: '',
    published_at: '',
    status: 'Planned',
    image_url: '',
    notes: '',
    media_type: 'text',
    media_items: [],
    target_platforms: ['facebook'],
    yt_title: '',
    yt_privacy: 'public',
    yt_is_shorts: false,
  });

  const [products, setProducts] = useState([]);
  const [libraryItems, setLibraryItems] = useState([]);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [librarySearch, setLibrarySearch] = useState('');
  const [duplicateCheck, setDuplicateCheck] = useState(null);
  const [checkingDup, setCheckingDup] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const videoRef = useRef(null);
  const [externalImageUrl, setExternalImageUrl] = useState('');
  const [publishMode, setPublishMode] = useState('auto'); // 'auto' | 'immediate'
  const [publishingNow, setPublishingNow] = useState(false);
  const [republishConfirm, setRepublishConfirm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;

    const defaultPageId =
      initialPost?.page_id ||
      (initialPageId ? Number(initialPageId) : pages[0]?.id || '');

    const initItems = Array.isArray(initialPost?.media_items)
      ? initialPost.media_items
      : initialPost?.image_url
      ? [{ url: initialPost.image_url, kind: 'image', original_name: 'รูปประกอบ', width: 0, height: 0 }]
      : [];
    const initMediaType =
      initialPost?.media_type && ['text', 'image', 'video'].includes(initialPost.media_type)
        ? initialPost.media_type
        : initItems.some((m) => m.kind === 'video')
        ? 'video'
        : initItems.length > 0
        ? 'image'
        : 'text';
    const initPlatforms = Array.isArray(initialPost?.target_platforms) && initialPost.target_platforms.length > 0
      ? initialPost.target_platforms.filter((p) => (initMediaType === 'video' ? true : p !== 'youtube'))
      : ['facebook'];

    setForm({
      page_id: defaultPageId ? String(defaultPageId) : '',
      product_id: initialPost?.product_id || null,
      product_name: initialPost?.product_name || '',
      description_id: initialPost?.description_id || null,
      header: initialPost?.header || '',
      description_text: initialPost?.description_text || initialPost?.content || '',
      planned_date: initialPost?.planned_date || initialDate || getTodayKey(),
      planned_time: initialPost?.planned_time || '',
      published_at: initialPost?.published_at || '',
      status: initialPost?.status || 'Planned',
      image_url: initialPost?.image_url || '',
      notes: initialPost?.notes || '',
      media_type: initMediaType,
      media_items: initItems,
      target_platforms: initPlatforms.length > 0 ? initPlatforms : ['facebook'],
      yt_title: initialPost?.yt_title || '',
      yt_privacy: initialPost?.yt_privacy || 'public',
      yt_is_shorts: Boolean(initialPost?.yt_is_shorts),
    });
    setExternalImageUrl('');
    setPublishMode('auto');
    setRepublishConfirm(null);
    setShowLibraryPicker(false);
    setLibrarySearch('');
    setDuplicateCheck(null);

    api.getProducts().then(setProducts).catch(() => {});
    api.getDescriptions().then(setLibraryItems).catch(() => {});
  }, [open, initialPost, initialDate, initialPageId, pages]);

  // Real-time duplicate product check whenever page, product, or planned_date changes
  useEffect(() => {
    if (!open) return;
    const targetDate =
      form.status === 'Published' && form.published_at
        ? form.published_at
        : form.planned_date;

    if (!form.page_id || (!form.product_id && !form.product_name.trim()) || !targetDate) {
      setDuplicateCheck(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingDup(true);
      try {
        const res = await api.checkDuplicateProduct({
          page_id: Number(form.page_id),
          product_id: form.product_id || null,
          product_name: form.product_name.trim(),
          target_date: targetDate,
          window_days: windowDays,
          exclude_post_id: mode === 'edit' ? initialPost?.id : null,
          exclude_description_id: form.description_id || null,
        });
        if (!cancelled) setDuplicateCheck(res);
      } catch {
        if (!cancelled) setDuplicateCheck(null);
      } finally {
        if (!cancelled) setCheckingDup(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    open,
    form.page_id,
    form.product_id,
    form.product_name,
    form.planned_date,
    form.published_at,
    form.status,
    form.description_id,
    windowDays,
    mode,
    initialPost?.id,
  ]);

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return libraryItems.filter((item) => {
      if (!q) return true;
      return `${item.product_name} ${item.header} ${item.title} ${item.page_name} ${item.content}`
        .toLowerCase()
        .includes(q);
    });
  }, [libraryItems, librarySearch]);

  const selectedPage = useMemo(
    () => pages.find((p) => String(p.id) === String(form.page_id)) || null,
    [pages, form.page_id],
  );

  if (!open) return null;

  const handleSelectLibraryItem = (item) => {
    setForm((prev) => ({
      ...prev,
      page_id: String(item.page_id),
      product_id: item.product_id,
      product_name: item.product_name,
      description_id: item.id,
      header: item.header,
      description_text: item.content,
      status: item.status === 'Published' ? 'Published' : prev.status || 'Planned',
    }));
    setShowLibraryPicker(false);
  };

  const handleMediaTypeChange = (nextType) => {
    setForm((prev) => {
      const nextPlatforms =
        nextType === 'video'
          ? prev.target_platforms
          : prev.target_platforms.filter((p) => p !== 'youtube');
      return {
        ...prev,
        media_type: nextType,
        target_platforms: nextPlatforms.length > 0 ? nextPlatforms : ['facebook'],
      };
    });
  };

  const handleTogglePlatform = (platform) => {
    if (platform === 'youtube' && form.media_type !== 'video') return;
    setForm((prev) => {
      const exists = prev.target_platforms.includes(platform);
      const next = exists
        ? prev.target_platforms.filter((p) => p !== platform)
        : [...prev.target_platforms, platform];
      return { ...prev, target_platforms: next };
    });
  };

  const handleImagesUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingMedia(true);
    try {
      const uploaded = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const dims = await readImageDimensions(file);
        setUploadProgress({
          label: `กำลังอัปโหลดรูป (${i + 1}/${files.length}): ${file.name}`,
          percent: 0,
          loaded: 0,
          total: file.size || 0,
        });
        const item = await api.uploadMedia(file, {
          ...dims,
          onProgress: (p) =>
            setUploadProgress({
              label: `กำลังอัปโหลดรูป (${i + 1}/${files.length}): ${file.name}`,
              ...p,
            }),
        });
        uploaded.push(item);
      }
      setForm((prev) => {
        const existingImages = prev.media_items.filter((m) => m.kind === 'image');
        const nextItems = [...existingImages, ...uploaded];
        return {
          ...prev,
          media_type: 'image',
          media_items: nextItems,
          image_url: nextItems[0]?.url || '',
        };
      });
      notify?.('success', `อัปโหลดรูปภาพแล้ว ${uploaded.length} รูป`);
    } catch (err) {
      notify?.('error', err.message || 'อัปโหลดรูปภาพไม่สำเร็จ');
    } finally {
      setUploadingMedia(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleAddExternalImageUrl = () => {
    const url = externalImageUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      notify?.('error', 'URL รูปภาพต้องขึ้นต้นด้วย http:// หรือ https://');
      return;
    }
    const img = new Image();
    const pushItem = (width = 0, height = 0) => {
      setForm((prev) => {
        const existingImages = prev.media_items.filter((m) => m.kind === 'image');
        const nextItems = [...existingImages, { url, kind: 'image', original_name: 'URL', width, height }];
        return {
          ...prev,
          media_type: 'image',
          media_items: nextItems,
          image_url: nextItems[0]?.url || '',
        };
      });
      setExternalImageUrl('');
    };
    img.onload = () => pushItem(img.naturalWidth || 0, img.naturalHeight || 0);
    img.onerror = () => pushItem(0, 0);
    img.src = url;
  };

  const handleRemoveMediaItem = async (idx, item) => {
    setForm((prev) => {
      const next = prev.media_items.filter((_, i) => i !== idx);
      return {
        ...prev,
        media_items: next,
        image_url: prev.media_type === 'image' ? next[0]?.url || '' : '',
      };
    });
    if (item?.filename) {
      api.deleteMedia(item.filename).catch(() => {});
    }
  };

  const handleVideoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    setUploadProgress({
      label: `กำลังอัปโหลดวิดีโอ: ${file.name}`,
      percent: 0,
      loaded: 0,
      total: file.size || 0,
    });
    try {
      const item = await api.uploadMedia(file, {
        onProgress: (p) =>
          setUploadProgress({
            label: `กำลังอัปโหลดวิดีโอ: ${file.name}`,
            ...p,
          }),
      });
      setForm((prev) => {
        const existingThumb = prev.media_items.find((m) => m.kind === 'thumbnail');
        const nextItems = existingThumb ? [item, existingThumb] : [item];
        return {
          ...prev,
          media_type: 'video',
          media_items: nextItems,
          image_url: existingThumb?.url || '',
          yt_title: prev.yt_title || prev.header || file.name.replace(/\.[^.]+$/, ''),
        };
      });
      notify?.('success', `อัปโหลดวิดีโอ "${file.name}" (${formatFileSize(item.size)}) เรียบร้อย`);
    } catch (err) {
      notify?.('error', err.message || 'อัปโหลดวิดีโอไม่สำเร็จ');
    } finally {
      setUploadingMedia(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const applyUploadedThumbnail = (thumbObj) => {
    let oldThumb = null;
    setForm((prev) => {
      oldThumb = prev.media_items.find((m) => m.kind === 'thumbnail') || null;
      const existingVideos = prev.media_items.filter((m) => m.kind === 'video').slice(0, 1);
      return {
        ...prev,
        media_type: 'video',
        media_items: [...existingVideos, thumbObj],
        image_url: thumbObj.url || '',
      };
    });
    if (oldThumb?.filename && oldThumb.filename !== thumbObj.filename) {
      api.deleteMedia(oldThumb.filename).catch(() => {});
    }
  };

  const compressThumbnailIfNeeded = async (
    file,
    { maxBytes = 1.8 * 1024 * 1024, maxEdge = 1920 } = {},
  ) => {
    const dims = await readImageDimensions(file);
    if (file.size <= maxBytes) {
      return { file, dims, compressed: false, originalSize: file.size };
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('ไม่สามารถอ่านรูปภาพปกเพื่อย่อขนาดได้'));
        el.src = objectUrl;
      });

      const srcW = img.naturalWidth || dims.width || 1280;
      const srcH = img.naturalHeight || dims.height || 720;
      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const qualities = [0.9, 0.82, 0.72, 0.6, 0.5];
      let bestBlob = null;
      for (const q of qualities) {
        const blob = await new Promise((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', q),
        );
        if (!blob) continue;
        bestBlob = blob;
        if (blob.size <= maxBytes) break;
      }

      if (!bestBlob) {
        return { file, dims, compressed: false, originalSize: file.size };
      }

      const baseName = String(file.name || 'cover').replace(/\.[^.]+$/, '');
      const compressedFile = new File([bestBlob], `${baseName}.jpg`, {
        type: 'image/jpeg',
      });
      return {
        file: compressedFile,
        dims: { width: targetW, height: targetH },
        compressed: true,
        originalSize: file.size,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleThumbnailUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setUploadingThumb(true);
    setUploadProgress({
      label: `กำลังเตรียมรูปปกคลิป: ${rawFile.name}`,
      percent: 0,
      loaded: 0,
      total: rawFile.size || 0,
    });
    try {
      const { file, dims, compressed, originalSize } = await compressThumbnailIfNeeded(rawFile);
      const uploaded = await api.uploadMedia(file, {
        ...dims,
        onProgress: (p) =>
          setUploadProgress({
            label: `กำลังอัปโหลดปกคลิป: ${file.name}`,
            ...p,
          }),
      });
      const thumbItem = { ...uploaded, kind: 'thumbnail' };
      applyUploadedThumbnail(thumbItem);
      if (compressed) {
        notify?.(
          'success',
          `ย่อขนาดรูปปกอัตโนมัติ ${formatFileSize(originalSize)} → ${formatFileSize(uploaded.size)} เพื่อให้รองรับทั้ง Facebook และ YouTube`,
        );
      } else if (uploaded.size > 2 * 1024 * 1024) {
        notify?.(
          'success',
          `อัปโหลดปกคลิปแล้ว (${formatFileSize(uploaded.size)}) — หมายเหตุ: YouTube จำกัดขนาดรูปปกไม่เกิน 2 MB`,
        );
      } else {
        notify?.('success', `อัปโหลดปกคลิป "${file.name}" เรียบร้อย`);
      }
    } catch (err) {
      notify?.('error', err.message || 'อัปโหลดปกคลิปไม่สำเร็จ');
    } finally {
      setUploadingThumb(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleCaptureVideoFrame = async () => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      notify?.('error', 'กรุณารอให้วิดีโอโหลดเสร็จหรือกดเล่นก่อนแคปเฟรมครับ');
      return;
    }
    setUploadingThumb(true);
    try {
      const maxDim = 1280;
      let width = videoEl.videoWidth;
      let height = videoEl.videoHeight;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoEl, 0, 0, width, height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob) {
        throw new Error('ไม่สามารถสร้างรูปจากเฟรมวิดีโอได้');
      }
      const sec = Math.max(0, Math.round(videoEl.currentTime || 0));
      const file = new File([blob], `video_cover_${sec}s.jpg`, { type: 'image/jpeg' });
      setUploadProgress({
        label: `กำลังบันทึกปกคลิปจากเฟรม ${sec}s`,
        percent: 0,
        loaded: 0,
        total: file.size || 0,
      });
      const uploaded = await api.uploadMedia(file, {
        width,
        height,
        onProgress: (p) =>
          setUploadProgress({
            label: `กำลังบันทึกปกคลิปจากเฟรม ${sec}s`,
            ...p,
          }),
      });
      applyUploadedThumbnail({ ...uploaded, kind: 'thumbnail' });
      notify?.('success', `บันทึกเฟรมที่วินาที ${sec}s เป็นปกคลิปแล้ว (${width}×${height}px)`);
    } catch (err) {
      notify?.('error', err.message || 'แคปเฟรมจากวิดีโอไม่สำเร็จ');
    } finally {
      setUploadingThumb(false);
      setUploadProgress(null);
    }
  };

  const handleRemoveThumbnail = () => {
    const thumb = form.media_items.find((m) => m.kind === 'thumbnail');
    setForm((prev) => ({
      ...prev,
      media_items: prev.media_items.filter((m) => m.kind !== 'thumbnail'),
      image_url: prev.media_type === 'video' ? '' : prev.image_url,
    }));
    if (thumb?.filename) {
      api.deleteMedia(thumb.filename).catch(() => {});
    }
  };

  const savePost = async () => {
    if (!form.page_id) {
      notify?.('error', 'กรุณาเลือกเพจ');
      return null;
    }
    if (!form.product_name.trim()) {
      notify?.('error', 'กรุณาระบุชื่อสินค้า');
      return null;
    }
    if (!form.header.trim() || !form.description_text.trim()) {
      notify?.('error', 'กรุณากรอก Header และ Description');
      return null;
    }
    const hasValidTime = /^\d{2}:\d{2}$/.test(String(form.planned_time || '').trim());
    if (form.status === 'Scheduled' && (!form.planned_date || !hasValidTime)) {
      notify?.('error', 'กรุณาระบุทั้งวันที่และเวลาโพสต์เมื่อตั้งสถานะเป็นกำหนดเวลา (Scheduled)');
      return null;
    }

    const videoOnly = form.media_items.filter((m) => m.kind === 'video').slice(0, 1);
    const thumbOnly = form.media_items.filter((m) => m.kind === 'thumbnail').slice(0, 1);
    const imagesOnly = form.media_items.filter((m) => m.kind === 'image');
    const filteredItems =
      form.media_type === 'video'
        ? [...videoOnly, ...thumbOnly]
        : form.media_type === 'image'
        ? imagesOnly
        : [];

    const payload = {
      page_id: Number(form.page_id),
      product_id: form.product_id || null,
      product_name: form.product_name.trim(),
      description_id: form.description_id || null,
      header: form.header.trim(),
      description_text: form.description_text.trim(),
      planned_date: form.planned_date || null,
      planned_time: form.planned_time || '',
      published_at: form.published_at || null,
      status: form.status,
      image_url:
        form.media_type === 'video'
          ? thumbOnly[0]?.url || ''
          : form.media_type === 'image'
          ? imagesOnly[0]?.url || ''
          : '',
      notes: form.notes.trim(),
      media_type: form.media_type,
      media_items: filteredItems,
      target_platforms:
        form.target_platforms.length > 0 ? form.target_platforms : ['facebook'],
      yt_title: form.yt_title.trim(),
      yt_privacy: form.yt_privacy,
      yt_is_shorts: Boolean(form.yt_is_shorts),
      window_days: windowDays,
    };

    return mode === 'edit' && initialPost?.id
      ? api.updatePlannerPost(initialPost.id, payload)
      : api.createPlannerPost(payload);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await savePost();
      if (!saved) return;
      notify?.('success', mode === 'edit' ? 'บันทึกการแก้ไขโพสต์แล้ว' : 'เพิ่มแผนโพสต์ลงปฏิทินแล้ว');
      onSaved?.(saved);
      onClose?.();
    } catch (err) {
      notify?.('error', err.message || 'บันทึกแผนโพสต์ไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndPublish = async (forceRepublish = false) => {
    if (form.target_platforms.length === 0) {
      notify?.('error', 'กรุณาติ๊กเลือกแพลตฟอร์มที่ต้องการอัปโหลดอย่างน้อย 1 ช่องทาง');
      return;
    }
    const hasValidTime = /^\d{2}:\d{2}$/.test(String(form.planned_time || '').trim());
    if (publishMode !== 'immediate' && (!form.planned_date || !hasValidTime)) {
      notify?.(
        'error',
        'กรุณาระบุทั้งวันที่และเวลาที่ต้องการโพสต์ก่อนกดตั้งเวลา (หรือเลือก "โพสต์ทันทีเดี๋ยวนี้")',
      );
      return;
    }
    if (mode === 'edit' && !forceRepublish) {
      const existingResults = initialPost?.publish_results || {};
      const dupList = form.target_platforms
        .map((pf) => {
          const existing = existingResults[pf];
          const isDone =
            existing &&
            (existing.status === 'published' || existing.status === 'scheduled') &&
            Boolean(existing.post_id || existing.video_id);
          if (!isDone) return null;
          return {
            platform: pf,
            label: pf === 'facebook' ? 'Facebook' : 'YouTube',
            statusLabel: existing.status === 'scheduled' ? 'ตั้งเวลาไว้แล้ว' : 'โพสต์แล้ว',
            permalink: existing.permalink || '',
          };
        })
        .filter(Boolean);
      if (dupList.length > 0) {
        setRepublishConfirm({ platforms: dupList });
        return;
      }
    }

    setRepublishConfirm(null);
    setSaving(true);
    setPublishingNow(true);
    try {
      const saved = await savePost();
      if (!saved) return;

      const pubRes = await api.publishPlannerPost(saved.id, {
        platforms: form.target_platforms,
        mode: publishMode,
        force_republish: Boolean(forceRepublish),
        window_days: windowDays,
      });

      const msgs = [];
      for (const [pf, r] of Object.entries(pubRes.results || {})) {
        const label = pf === 'facebook' ? 'Facebook' : 'YouTube';
        if (r.status === 'published') msgs.push(`${label}: โพสต์แล้ว`);
        else if (r.status === 'scheduled') msgs.push(`${label}: ตั้งเวลาแล้ว`);
        else msgs.push(`${label}: ผิดพลาด (${r.error})`);
      }

      if (pubRes.ok) {
        notify?.('success', `อัปเดตแพลนและส่งสำเร็จ! ${msgs.join(' · ')}`);
      } else {
        notify?.('error', `บันทึกแพลนแล้ว แต่บางแพลตฟอร์มไม่สำเร็จ: ${msgs.join(' · ')}`);
      }
      onSaved?.(pubRes.post || saved);
      onClose?.();
    } catch (err) {
      notify?.('error', err.message || 'ส่งโพสต์ขึ้นแพลตฟอร์มไม่สำเร็จ');
    } finally {
      setSaving(false);
      setPublishingNow(false);
    }
  };

  const hasDuplicate = Boolean(duplicateCheck?.has_duplicate);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/55 backdrop-blur-[1px]">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              {mode === 'edit' ? 'แก้ไขแผนการโพสต์' : 'เพิ่มแผนการโพสต์ใน Content Planner'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {form.description_id
                ? `เชื่อมต่อกับ Description คลัง #${form.description_id} (อัปเดตซิงค์อัตโนมัติ)`
                : 'สร้างแผนโพสต์ใหม่ จัดการสื่อ และดูตัวอย่างโพสต์ Facebook สดๆ ได้ในหน้าเดียว'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable 2-Column Form Body */}
        <form id="planner-post-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Publishing Progress Banner */}
          {publishingNow && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-900">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                  กำลังบันทึกและอัปโหลดขึ้นแพลตฟอร์ม — กรุณารอสักครู่...
                </span>
                <span className="text-[11px] text-emerald-700 font-normal">ห้ามปิดหน้าต่างนี้</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-emerald-200/80 overflow-hidden">
                <div className="h-full w-2/3 rounded-full bg-emerald-500 animate-pulse" />
              </div>
            </div>
          )}
          {/* Description Library Picker Toggle */}
          {mode === 'create' && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-900">
                  <BookOpen className="h-4 w-4 text-blue-600" />
                  {form.description_id
                    ? `เลือก Description จากคลัง #${form.description_id} แล้ว`
                    : 'มี Description ที่สร้างไว้ในคลังแล้วใช่ไหม?'}
                </div>
                <div className="flex items-center gap-2">
                  {form.description_id && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, description_id: null }))}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      ยกเลิกการผูกคลัง
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowLibraryPicker((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {showLibraryPicker ? 'ซ่อนคลัง Description' : 'เลือกจาก Description Library'}
                  </button>
                </div>
              </div>

              {showLibraryPicker && (
                <div className="rounded-xl border border-blue-200 bg-white p-3 space-y-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={librarySearch}
                      onChange={(e) => setLibrarySearch(e.target.value)}
                      placeholder="ค้นหา Description จากคลัง (ชื่อสินค้า, Header, เพจ)..."
                      className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                    {filteredLibrary.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        ไม่พบ Description ในคลัง
                      </div>
                    ) : (
                      filteredLibrary.slice(0, 30).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectLibraryItem(item)}
                          className="w-full text-left py-2 px-2 hover:bg-blue-50/70 rounded-lg transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-900 truncate">
                              {item.product_name}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 shrink-0">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: item.accent_color || '#2563EB' }}
                              />
                              {item.page_name}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-slate-600 truncate">{item.header}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Duplicate Product Warning */}
          {hasDuplicate && (
            <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 space-y-1 flex-1">
                  <div className="font-bold text-sm text-amber-900">
                    คำเตือน: สินค้า "{duplicateCheck.product_name}" เคยโพสต์/วางแผนบนเพจ{' '}
                    {duplicateCheck.page_name} แล้ว!
                  </div>
                  <div>
                    วันที่เคยโพสต์ล่าสุด:{' '}
                    <span className="font-bold underline">
                      {formatThaiDate(duplicateCheck.latest_date)}
                    </span>{' '}
                    (ห่างจากวันที่เลือก {duplicateCheck.nearest_diff_days} วัน · เกณฑ์แจ้งเตือน{' '}
                    {duplicateCheck.window_days} วัน)
                  </div>
                  <div className="space-y-1 pt-1">
                    {duplicateCheck.conflicts.slice(0, 3).map((c, idx) => (
                      <div
                        key={`${c.source}-${c.id}-${idx}`}
                        className="rounded-lg bg-white/80 border border-amber-200 px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-medium text-slate-800">{c.header}</span>
                        <span className="shrink-0 font-semibold text-amber-700">
                          {formatThaiDate(c.date)} ({c.status})
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-amber-800 pt-0.5">
                    * คุณยังสามารถกดบันทึกเพื่อยืนยันการโพสต์ซ้ำได้ (การตรวจสอบแยกตามเพจ)
                  </div>
                </div>
              </div>
            </div>
          )}

          {!hasDuplicate &&
            !checkingDup &&
            form.page_id &&
            form.product_name.trim() &&
            form.planned_date &&
            duplicateCheck && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ไม่พบการโพสต์ซ้ำของสินค้านี้บนเพจที่เลือกในช่วง {windowDays} วัน
              </div>
            )}

          {/* 2-Column Workspace Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Metadata, Schedule & Copy */}
          <div className="lg:col-span-6 space-y-4">
          {/* Page Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              เพจ Facebook *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {pages.map((p) => {
                const selected = String(form.page_id) === String(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, page_id: String(p.id) }))}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-900 ring-2 ring-blue-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: p.accent_color || '#2563EB' }}
                    />
                    <span className="truncate">{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Product & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ชื่อสินค้า / บริการ *
              </label>
              <input
                type="text"
                list="planner-products-list"
                value={form.product_name}
                onChange={(e) => {
                  const val = e.target.value;
                  const matched = products.find(
                    (pr) => pr.name.toLowerCase() === val.trim().toLowerCase(),
                  );
                  setForm((prev) => ({
                    ...prev,
                    product_name: val,
                    product_id: matched ? matched.id : null,
                  }));
                }}
                placeholder="เช่น สติ๊กเกอร์ฉลากสินค้า, ผ้าบัฟ..."
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <datalist id="planner-products-list">
                {products.map((pr) => (
                  <option key={pr.id} value={pr.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">สถานะ *</label>
              <select
                value={form.status}
                onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Planned">Planned (วางแผนไว้ — สีฟ้า)</option>
                <option value="Scheduled">Scheduled (กำหนดเวลาแล้ว — สีส้ม)</option>
                <option value="Published">Published (โพสต์แล้ว — สีเขียว)</option>
                <option value="Draft">Draft (ฉบับร่าง — สีเทา)</option>
              </select>
            </div>
          </div>

          {/* Dates & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                วันที่วางแผนโพสต์
              </label>
              <div className="relative">
                <input
                  type="date"
                  value={form.planned_date}
                  onChange={(e) => setForm((prev) => ({ ...prev, planned_date: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                />
              </div>
              {form.planned_date && (
                <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> {formatThaiDate(form.planned_date)}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                เวลาที่วางแผน (24 ชม. · บังคับเมื่อตั้งเวลา)
              </label>
              {(() => {
                const match = String(form.planned_time || '').match(/^(\d{2}):(\d{2})$/);
                const hourVal = match ? match[1] : '';
                const minVal = match ? match[2] : '';
                const needsTime = (form.status === 'Scheduled' || publishMode !== 'immediate') && !form.planned_time;
                return (
                  <>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="ชั่วโมง (24 ชั่วโมง)"
                        value={hourVal}
                        onChange={(e) => {
                          const h = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            planned_time: h ? `${h}:${minVal || '00'}` : '',
                          }));
                        }}
                        className={`flex-1 rounded-xl border px-2.5 py-2 text-sm bg-white font-mono ${
                          needsTime ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                        }`}
                      >
                        <option value="">--</option>
                        {HOURS_24.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                      <span className="font-bold text-slate-500">:</span>
                      <select
                        aria-label="นาที"
                        value={minVal}
                        onChange={(e) => {
                          const m = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            planned_time: m ? `${hourVal || '09'}:${m}` : '',
                          }));
                        }}
                        className={`flex-1 rounded-xl border px-2.5 py-2 text-sm bg-white font-mono ${
                          needsTime ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                        }`}
                      >
                        <option value="">--</option>
                        {MINUTES_60.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {form.planned_time && (
                        <button
                          type="button"
                          title="ล้างเวลา"
                          onClick={() => setForm((prev) => ({ ...prev, planned_time: '' }))}
                          className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 cursor-pointer shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {form.planned_time && (
                      <div className="text-[11px] text-slate-500 mt-1 font-mono">
                        เวลา {form.planned_time} น.
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                วันที่เผยแพร่จริง (แยกต่างหาก)
              </label>
              <input
                type="date"
                value={form.published_at}
                onChange={(e) => setForm((prev) => ({ ...prev, published_at: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              />
              {form.published_at && (
                <div className="text-[11px] text-emerald-600 mt-1">
                  {formatThaiDate(form.published_at)}
                </div>
              )}
            </div>
          </div>

          {/* Header */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Header ของโพสต์ *
            </label>
            <input
              type="text"
              value={form.header}
              onChange={(e) => setForm((prev) => ({ ...prev, header: e.target.value }))}
              placeholder="หัวข้อเปิดโพสต์ที่ดึงดูดความสนใจ"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                เนื้อหา Description *
              </label>
              <span className="text-[11px] text-slate-400">
                {form.description_text.length.toLocaleString()} ตัวอักษร
              </span>
            </div>
            <textarea
              value={form.description_text}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description_text: e.target.value }))
              }
              rows={7}
              required
              placeholder="วางหรือพิมพ์แคปชัน Description ของโพสต์ที่นี่..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm leading-relaxed"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              หมายเหตุเพิ่มเติม (ไม่บังคับ)
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="เช่น เตรียมรูปเซตใหม่, ยิงแอดต่อหลังโพสต์ 1 ชม."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          </div>{/* END LEFT COLUMN */}

          {/* RIGHT COLUMN: Media, Upload Progress, YouTube Options & Live Facebook Preview */}
          <div className="lg:col-span-6 space-y-4">
          {/* Separate Media Type Selector + Target Platforms + Facebook Layout Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            {uploadProgress && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-blue-900">
                  <span className="truncate flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 shrink-0" />
                    <span className="truncate">{uploadProgress.label}</span>
                  </span>
                  <span className="font-mono shrink-0 text-blue-700">
                    {uploadProgress.percent}%
                    {uploadProgress.total > 0 && (
                      <span className="font-normal text-blue-600 ml-1">
                        ({formatFileSize(uploadProgress.loaded)} / {formatFileSize(uploadProgress.total)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-blue-200/80 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                  />
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800">
                ประเภทสื่อ & แพลตฟอร์มที่จะอัปโหลด
              </label>
              <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 gap-0.5">
                {[
                  { id: 'text', label: 'ข้อความล้วน', icon: FileText },
                  { id: 'image', label: 'รูปภาพ (หลายรูป)', icon: ImagePlus },
                  { id: 'video', label: 'วิดีโอ', icon: Film },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = form.media_type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleMediaTypeChange(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Platform Checkboxes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 cursor-pointer transition-colors ${
                  form.target_platforms.includes('facebook')
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={form.target_platforms.includes('facebook')}
                    onChange={() => handleTogglePlatform('facebook')}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Facebook Page
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    selectedPage?.fb_connected
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {selectedPage?.fb_connected ? 'พร้อมส่ง' : 'ยังไม่เชื่อม Token'}
                </span>
              </label>

              <label
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                  form.media_type !== 'video'
                    ? 'border-slate-200 bg-slate-100/80 opacity-65 cursor-not-allowed'
                    : form.target_platforms.includes('youtube')
                    ? 'border-rose-500 bg-rose-50/70 cursor-pointer'
                    : 'border-slate-200 bg-white cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    disabled={form.media_type !== 'video'}
                    checked={form.media_type === 'video' && form.target_platforms.includes('youtube')}
                    onChange={() => handleTogglePlatform('youtube')}
                    className="rounded border-slate-300 text-rose-600"
                  />
                  YouTube
                </span>
                {form.media_type !== 'video' ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                    รองรับเฉพาะวิดีโอ
                  </span>
                ) : (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      selectedPage?.yt_connected
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {selectedPage?.yt_connected ? 'พร้อมส่ง' : 'ยังไม่เชื่อม API'}
                  </span>
                )}
              </label>
            </div>

            {/* Image Upload & Facebook Template Grid Preview */}
            {form.media_type === 'image' && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                    {uploadingMedia ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                    {uploadingMedia ? 'กำลังอัปโหลด...' : 'อัปโหลดรูป (เลือกหลายรูปได้)'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingMedia}
                      onChange={handleImagesUpload}
                      className="hidden"
                    />
                  </label>
                  <div className="flex flex-1 min-w-[200px] gap-1.5">
                    <input
                      type="url"
                      value={externalImageUrl}
                      onChange={(e) => setExternalImageUrl(e.target.value)}
                      placeholder="หรือวาง URL รูปภาพ (https://...)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddExternalImageUrl}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" /> เพิ่ม
                    </button>
                  </div>
                </div>

                <FacebookMediaGrid
                  items={form.media_items.filter((m) => m.kind === 'image')}
                  editable
                  onReorder={(next) =>
                    setForm((prev) => ({
                      ...prev,
                      media_items: next,
                      image_url: next[0]?.url || '',
                    }))
                  }
                  onRemove={handleRemoveMediaItem}
                />
              </div>
            )}

            {/* Video Upload & YouTube Options */}
            {form.media_type === 'video' && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer">
                    {uploadingMedia ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                    {uploadingMedia ? 'กำลังอัปโหลดวิดีโอ...' : 'เลือกไฟล์วิดีโอ (MP4 / MOV / WebM)'}
                    <input
                      type="file"
                      accept="video/*"
                      disabled={uploadingMedia}
                      onChange={handleVideoUpload}
                      className="hidden"
                    />
                  </label>
                  {form.media_items.some((m) => m.kind === 'video') && (
                    <button
                      type="button"
                      onClick={() => {
                        const vid = form.media_items.find((m) => m.kind === 'video');
                        setForm((prev) => ({
                          ...prev,
                          media_items: prev.media_items.filter((m) => m.kind !== 'video'),
                        }));
                        if (vid?.filename) api.deleteMedia(vid.filename).catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> ลบวิดีโอ
                    </button>
                  )}
                </div>

                {form.media_items.find((m) => m.kind === 'video') && (() => {
                  const vid = form.media_items.find((m) => m.kind === 'video');
                  const thumb = form.media_items.find((m) => m.kind === 'thumbnail');
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                      <video
                        ref={videoRef}
                        src={vid.url}
                        poster={thumb?.url || undefined}
                        crossOrigin="anonymous"
                        controls
                        className="w-full max-h-60 rounded-lg bg-black"
                      />
                      <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
                        <span className="truncate font-medium">{vid.original_name || vid.filename}</span>
                        <span className="shrink-0 font-mono">{formatFileSize(vid.size)}</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Video Cover / Custom Thumbnail Panel (Facebook & YouTube) */}
                {(() => {
                  const vid = form.media_items.find((m) => m.kind === 'video');
                  const thumb = form.media_items.find((m) => m.kind === 'thumbnail');
                  const exceedsYtLimit = thumb && Number(thumb.size || 0) > 2 * 1024 * 1024;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-bold text-slate-800">
                            ปกคลิปวิดีโอ (Thumbnail) — Facebook & YouTube
                          </div>
                          <div className="text-[10px] text-slate-500">
                            แนะนำ JPG/PNG ขนาด 1280×720 px (ไม่เกิน 2 MB สำหรับ YouTube)
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold cursor-pointer">
                            {uploadingThumb ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ImagePlus className="h-3.5 w-3.5" />
                            )}
                            อัปโหลดรูปปก
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={uploadingThumb}
                              onChange={handleThumbnailUpload}
                              className="hidden"
                            />
                          </label>
                          {vid && (
                            <button
                              type="button"
                              disabled={uploadingThumb}
                              onClick={handleCaptureVideoFrame}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              ใช้เฟรมปัจจุบันเป็นปกคลิป
                            </button>
                          )}
                        </div>
                      </div>

                      {thumb ? (
                        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <img
                            src={thumb.url}
                            alt="ตัวอย่างปกคลิป"
                            className="h-16 w-28 object-cover rounded-md border border-slate-200 bg-black shrink-0"
                          />
                          <div className="flex-1 min-w-[140px] space-y-0.5 text-[11px]">
                            <div className="font-semibold text-slate-800 truncate">
                              {thumb.original_name || thumb.filename}
                            </div>
                            <div className="text-slate-500 font-mono text-[10px]">
                              {thumb.width > 0 && thumb.height > 0 ? `${thumb.width}×${thumb.height}px` : ''}
                              {thumb.width > 0 && thumb.size > 0 ? ' · ' : ''}
                              {formatFileSize(thumb.size)}
                            </div>
                            {exceedsYtLimit && (
                              <div className="text-amber-700 text-[10px] font-medium flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                ขนาดเกิน 2 MB — Facebook ใช้ได้ปกติ แต่ YouTube อาจปฏิเสธปกคลิปนี้
                              </div>
                            )}
                            {form.yt_is_shorts && form.target_platforms.includes('youtube') && (
                              <div className="text-slate-500 text-[10px]">
                                * ระบบจะส่งรูปปกนี้ให้ทั้ง Facebook และ YouTube Shorts อัตโนมัติ (หากช่องผ่านเงื่อนไข YouTube)
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={handleRemoveThumbnail}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3 w-3" /> ลบปก
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                          ยังไม่ได้ใส่รูปปก — หากเว้นว่าง Facebook และ YouTube จะสุ่มเฟรมจากในคลิปให้โดยอัตโนมัติ
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* YouTube Settings */}
                {form.target_platforms.includes('youtube') && (
                  <div className="rounded-xl border border-rose-200 bg-white p-3 space-y-2.5">
                    <div className="text-[11px] font-bold text-rose-800">ตั้งค่าเพิ่มเติมสำหรับ YouTube</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          ชื่อคลิป YouTube (เว้นว่างจะใช้ Header)
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={form.yt_title}
                          onChange={(e) => setForm((prev) => ({ ...prev, yt_title: e.target.value }))}
                          placeholder={form.header || 'ชื่อวิดีโอไม่เกิน 100 ตัวอักษร'}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          ความเป็นส่วนตัว
                        </label>
                        <select
                          value={form.yt_privacy}
                          onChange={(e) => setForm((prev) => ({ ...prev, yt_privacy: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                        >
                          <option value="public">Public (สาธารณะ)</option>
                          <option value="unlisted">Unlisted (ไม่เป็นสาธารณะ)</option>
                          <option value="private">Private (ส่วนตัว)</option>
                        </select>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.yt_is_shorts}
                        onChange={(e) => setForm((prev) => ({ ...prev, yt_is_shorts: e.target.checked }))}
                        className="rounded border-slate-300 text-rose-600"
                      />
                      โพสต์เป็น YouTube Shorts (เติมแท็ก <code>#Shorts</code> อัตโนมัติ)
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Facebook Post Preview Card */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <button
              type="button"
              onClick={() => setShowLivePreview((v) => !v)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50/80 border-b border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-100/70 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-blue-600" />
                ตัวอย่างโพสต์ Facebook สดๆ
              </span>
              <span className="text-[11px] font-medium text-blue-600">
                {showLivePreview ? 'ซ่อนพรีวิว' : 'แสดงพรีวิว'}
              </span>
            </button>
            {showLivePreview && (() => {
              const pageName = selectedPage?.name || 'เลือกเพจ Facebook';
              const accent = selectedPage?.accent_color || '#2563EB';
              const initials = pageName
                .split(/\s+/)
                .map((w) => w[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();
              const previewImages = form.media_items.filter((m) => m.kind === 'image');
              const previewVideo = form.media_items.find((m) => m.kind === 'video');
              const previewThumb = form.media_items.find((m) => m.kind === 'thumbnail');
              return (
                <div className="p-3 bg-slate-100/70">
                  <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                    <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2">
                      <div
                        className="h-9 w-9 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0"
                        style={{ backgroundColor: accent }}
                      >
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 truncate">{pageName}</div>
                        <div className="flex items-center gap-1 text-[10.5px] text-slate-500">
                          <span>
                            {form.planned_date
                              ? `${formatThaiDate(form.planned_date)}${form.planned_time ? ` · ${form.planned_time} น.` : ''}`
                              : 'เมื่อสักครู่'}
                          </span>
                          <span>·</span>
                          <Globe className="h-2.5 w-2.5" />
                        </div>
                      </div>
                    </div>

                    <div className="px-3.5 pb-2.5 text-[12.5px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                      {form.description_text || 'พิมพ์แคปชันฝั่งซ้ายเพื่อดูตัวอย่างโพสต์ Facebook ที่นี่...'}
                    </div>

                    {form.media_type === 'image' && previewImages.length > 0 && (
                      <div className="px-2 pb-2">
                        <FacebookMediaGrid items={previewImages} />
                      </div>
                    )}

                    {form.media_type === 'video' && (previewVideo || previewThumb) && (
                      <div className="px-3 pb-2.5">
                        {previewThumb ? (
                          <div className="relative rounded-lg overflow-hidden bg-black border border-slate-200">
                            <img
                              src={previewThumb.url}
                              alt="ปกคลิปพรีวิว"
                              className="w-full max-h-44 object-cover opacity-90"
                            />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white shadow-md">
                                <Play className="h-5 w-5 fill-current ml-0.5" />
                              </span>
                            </span>
                          </div>
                        ) : (
                          <div className="rounded-lg bg-slate-900 text-white py-6 flex items-center justify-center gap-2 text-xs font-semibold">
                            <Film className="h-4 w-4 text-rose-400" />
                            {previewVideo?.original_name || 'วิดีโอพร้อมอัปโหลด'}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="border-t border-slate-100 px-3 py-2 flex items-center justify-around text-[11px] font-medium text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <ThumbsUp className="h-3.5 w-3.5" /> ถูกใจ
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="h-3.5 w-3.5" /> แสดงความคิดเห็น
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Share2 className="h-3.5 w-3.5" /> แชร์
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
          </div>{/* END RIGHT COLUMN */}
          </div>{/* END 2-COLUMN GRID */}
        </form>

        {/* Pinned Sticky Action Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="โหมดการส่งโพสต์"
              value={publishMode}
              onChange={(e) => setPublishMode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700"
            >
              <option value="auto">ตั้งเวลาตามวัน/เวลาแผน</option>
              <option value="immediate">โพสต์ทันทีเดี๋ยวนี้</option>
            </select>
            <button
              type="button"
              disabled={saving || uploadingMedia || uploadingThumb}
              onClick={() => handleSaveAndPublish(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {publishingNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {publishingNow ? 'กำลังอัปโหลด...' : 'บันทึก & อัปโหลดขึ้นแพลตฟอร์ม'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              form="planner-post-form"
              disabled={saving || uploadingMedia || uploadingThumb}
              className={`px-5 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                hasDuplicate
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {saving && !publishingNow
                ? 'กำลังบันทึก...'
                : hasDuplicate
                ? 'ยืนยันบันทึกโพสต์ซ้ำ'
                : mode === 'edit'
                ? 'บันทึกการแก้ไข'
                : 'บันทึกแผนโพสต์'}
            </button>
          </div>
        </div>
      </div>

      {/* Duplicate Publish Confirmation Overlay */}
      {republishConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-[1px]">
          <div className="bg-white rounded-2xl border border-amber-300 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900">
                  ยืนยันการส่งโพสต์ซ้ำขึ้นแพลตฟอร์ม?
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  โพสต์นี้เคยส่งไปยังช่องทางด้านล่างไปแล้ว หากกดส่งซ้ำจะสร้างโพสต์หรือคิวตั้งเวลาเพิ่มอีก 1 รายการบนเพจ/ช่อง
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              {republishConfirm.platforms.map((item) => (
                <div
                  key={item.platform}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-amber-950">
                    {item.label} — {item.statusLabel}
                  </span>
                  {item.permalink && (
                    <a
                      href={item.permalink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline"
                    >
                      เปิดดู <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRepublishConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => handleSaveAndPublish(true)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                ยืนยันส่งซ้ำ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
