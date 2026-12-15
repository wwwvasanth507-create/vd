export interface ProcessedMediaMeta {
  mediaType: 'photo' | 'video';
  thumbBlob: Blob | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  capturedAt: string;
}

const MAX_THUMB_DIM = 720;

const PHOTO_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'heic',
  'heif',
  'bmp',
]);

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'webm',
  'm4v',
  'mkv',
  'avi',
  '3gp',
  'ogv',
]);

export function inferMediaKind(file: File): 'photo' | 'video' | null {
  const mime = file.type.toLowerCase();
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'photo';
  if (mime.startsWith('video/')) return 'video';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (PHOTO_EXTENSIONS.has(ext)) return 'photo';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  return null;
}

function canvasToJpegBlob(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (!srcWidth || !srcHeight) {
      resolve(null);
      return;
    }
    const scale = Math.min(1, MAX_THUMB_DIM / Math.max(srcWidth, srcHeight));
    const targetW = Math.max(1, Math.round(srcWidth * scale));
    const targetH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(null);
      return;
    }
    ctx.drawImage(source, 0, 0, targetW, targetH);
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.82);
  });
}

async function processPhoto(file: File, capturedAt: string): Promise<ProcessedMediaMeta> {
  try {
    if ('createImageBitmap' in window) {
      const bitmap = await createImageBitmap(file);
      try {
        const thumbBlob = await canvasToJpegBlob(bitmap, bitmap.width, bitmap.height);
        return {
          mediaType: 'photo',
          thumbBlob,
          width: bitmap.width,
          height: bitmap.height,
          durationSec: null,
          capturedAt,
        };
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // Fallback to HTMLImageElement
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const thumbBlob = await canvasToJpegBlob(img, img.naturalWidth, img.naturalHeight);
        resolve({
          mediaType: 'photo',
          thumbBlob,
          width: img.naturalWidth || null,
          height: img.naturalHeight || null,
          durationSec: null,
          capturedAt,
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({
        mediaType: 'photo',
        thumbBlob: null,
        width: null,
        height: null,
        durationSec: null,
        capturedAt,
      });
    };
    img.src = url;
  });
}

function processVideo(file: File, capturedAt: string): Promise<ProcessedMediaMeta> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (meta: ProcessedMediaMeta) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(meta);
    };

    const timer = window.setTimeout(() => {
      finish({
        mediaType: 'video',
        thumbBlob: null,
        width: video.videoWidth || null,
        height: video.videoHeight || null,
        durationSec: Number.isFinite(video.duration) ? video.duration : null,
        capturedAt,
      });
    }, 6000);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const seekTo = duration > 1 ? Math.min(0.8, duration * 0.2) : 0.05;
      try {
        video.currentTime = seekTo;
      } catch {
        finish({
          mediaType: 'video',
          thumbBlob: null,
          width: video.videoWidth || null,
          height: video.videoHeight || null,
          durationSec: Number.isFinite(video.duration) ? video.duration : null,
          capturedAt,
        });
      }
    };

    video.onseeked = async () => {
      const thumbBlob = await canvasToJpegBlob(
        video,
        video.videoWidth,
        video.videoHeight,
      );
      finish({
        mediaType: 'video',
        thumbBlob,
        width: video.videoWidth || null,
        height: video.videoHeight || null,
        durationSec: Number.isFinite(video.duration) ? video.duration : null,
        capturedAt,
      });
    };

    video.onerror = () => {
      finish({
        mediaType: 'video',
        thumbBlob: null,
        width: null,
        height: null,
        durationSec: null,
        capturedAt,
      });
    };

    video.src = url;
  });
}

export async function inspectAndBuildThumbnail(
  file: File,
): Promise<ProcessedMediaMeta | null> {
  const kind = inferMediaKind(file);
  if (!kind) return null;

  const capturedAt = file.lastModified
    ? new Date(file.lastModified).toISOString()
    : new Date().toISOString();

  if (kind === 'photo') {
    return processPhoto(file, capturedAt);
  }
  return processVideo(file, capturedAt);
}
