/**
 * Client 2-Tier WebP Image Processor (Zero-Egress Hybrid Media Pipeline — Phase A1)
 *
 * - Purposes: 'avatar' | 'board' | 'chat' | 'course_note'
 * - Modes: 'standard' (一般) | 'hd' (高画質; forbidden for 'avatar')
 * - Web Worker (OffscreenCanvas) first -> Canvas fallback
 * - EXIF strip + orientation normalization + SHA-256 hash + width/height extraction
 * - Capacitor Mobile 3 Edge Cases:
 *   1) WebView WebP unsupported (`blob.type !== 'image/webp'`) -> JPEG fallback
 *   2) iPhone 48MP HEIC OOM guard -> `createImageBitmap(file, { resizeWidth })` + concurrency queue (1-2)
 *   3) Offline / unstable upload -> exponential backoff retry (max 2) preserving user text state
 */

export type MediaPurpose = 'avatar' | 'board' | 'chat' | 'course_note';
export type MediaQualityMode = 'standard' | 'hd';

export interface TierSpec {
  maxSide: number;
  initialQuality: number;
  hardCapBytes: number;
}

export interface PurposeTierPolicy {
  allowHd: boolean;
  standard: TierSpec;
  hd?: TierSpec;
  thumb: TierSpec;
}

export const MEDIA_TIER_SPEC: Record<MediaPurpose, PurposeTierPolicy> = {
  avatar: {
    allowHd: false,
    standard: { maxSide: 800, initialQuality: 0.82, hardCapBytes: 122_880 }, // 120 KB
    thumb: { maxSide: 160, initialQuality: 0.8, hardCapBytes: 25_600 }, // 25 KB
  },
  board: {
    allowHd: true,
    standard: { maxSide: 1600, initialQuality: 0.86, hardCapBytes: 409_600 }, // 400 KB
    hd: { maxSide: 2560, initialQuality: 0.92, hardCapBytes: 1_572_864 }, // 1.5 MB
    thumb: { maxSide: 640, initialQuality: 0.85, hardCapBytes: 98_304 }, // 96 KB
  },
  chat: {
    allowHd: true,
    standard: { maxSide: 1600, initialQuality: 0.86, hardCapBytes: 409_600 }, // 400 KB
    hd: { maxSide: 2560, initialQuality: 0.92, hardCapBytes: 1_572_864 }, // 1.5 MB
    thumb: { maxSide: 640, initialQuality: 0.85, hardCapBytes: 98_304 }, // 96 KB
  },
  course_note: {
    allowHd: true,
    standard: { maxSide: 1600, initialQuality: 0.86, hardCapBytes: 409_600 }, // 400 KB
    hd: { maxSide: 2560, initialQuality: 0.92, hardCapBytes: 1_572_864 }, // 1.5 MB
    thumb: { maxSide: 640, initialQuality: 0.85, hardCapBytes: 98_304 }, // 96 KB
  },
};

export interface AdaptiveStep {
  maxSide: number;
  quality: number;
  attempt: number;
}

/**
 * Generates the deterministic adaptive compression schedule:
 * - Attempt 0: initial quality at maxSide
 * - Attempts 1..3: quality -= 0.06 each step (clamped >= 0.42)
 * - Attempt 4: maxSide reduced by 15% (1x) at lowered quality
 */
export function buildAdaptiveSchedule(spec: TierSpec): AdaptiveStep[] {
  const steps: AdaptiveStep[] = [];
  for (let i = 0; i <= 3; i++) {
    steps.push({
      attempt: i,
      maxSide: spec.maxSide,
      quality: Number(Math.max(0.42, spec.initialQuality - 0.06 * i).toFixed(2)),
    });
  }
  steps.push({
    attempt: 4,
    maxSide: Math.max(120, Math.round(spec.maxSide * 0.85)),
    quality: Number(Math.max(0.42, spec.initialQuality - 0.18).toFixed(2)),
  });
  return steps;
}

export function resolveTierSpec(purpose: MediaPurpose, mode: MediaQualityMode): TierSpec {
  const policy = MEDIA_TIER_SPEC[purpose];
  if (mode === 'hd') {
    if (!policy.allowHd || !policy.hd) {
      throw new Error(`INVALID_MODE_FOR_PURPOSE:${purpose}:hd`);
    }
    return policy.hd;
  }
  return policy.standard;
}

/**
 * Security rule: SHA-256 deduplication is ONLY permitted within the same owner
 * or across public board/course_note assets — NEVER cross-user for private chat or avatar.
 */
export function isAllowedDedupScope(purpose: MediaPurpose, isSameOwner: boolean): boolean {
  if (isSameOwner) return true;
  return purpose === 'board' || purpose === 'course_note';
}

export function computeScaledDimensions(
  srcWidth: number,
  srcHeight: number,
  maxSide: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxSide) return { width: safeW, height: safeH };
  const ratio = maxSide / longest;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

export async function computeSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new Uint8Array(bytes.byteLength);
  view.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', view.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface ProcessedImageResult {
  purpose: MediaPurpose;
  mode: MediaQualityMode;
  blob: Blob;
  thumbBlob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  thumbContentType: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpg';
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  bytes: number;
  thumbBytes: number;
  sha256: string;
  usedWorker: boolean;
  fellBackToJpeg: boolean;
}

// =============================================================================
// Capacitor Mobile Edge Case #2: Concurrency Queue (max 1-2 to prevent 48MP OOM)
// =============================================================================
let activeWorkers = 0;
const pendingQueue: Array<() => void> = [];

function getMaxConcurrency(): number {
  if (typeof navigator !== 'undefined') {
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === 'number' && devMem <= 3) return 1;
  }
  return 2;
}

export async function enqueueImageTask<T>(task: () => Promise<T>): Promise<T> {
  const limit = getMaxConcurrency();
  if (activeWorkers >= limit) {
    await new Promise<void>((resolve) => pendingQueue.push(resolve));
  }
  activeWorkers += 1;
  try {
    return await task();
  } finally {
    activeWorkers = Math.max(0, activeWorkers - 1);
    const next = pendingQueue.shift();
    if (next) next();
  }
}

// =============================================================================
// Capacitor Mobile Edge Case #3: Exponential Backoff Retry (max 2 retries)
// =============================================================================
export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  shouldRetry?: (err: unknown) => boolean;
}

export async function uploadWithExponentialBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 400;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      const retryable = options.shouldRetry ? options.shouldRetry(err) : true;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      const waitMs = baseDelayMs * Math.pow(3, attempt); // 400ms -> 1200ms
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

// =============================================================================
// OffscreenCanvas Inline Web Worker + Main-Thread Canvas Fallback
// =============================================================================
interface WorkerEncodeResponse {
  ok: boolean;
  buffer?: ArrayBuffer;
  mimeType?: 'image/webp' | 'image/jpeg';
  width?: number;
  height?: number;
  fellBackToJpeg?: boolean;
  error?: string;
}

const WORKER_SCRIPT = `
let workerSupportsWebp = null;
async function encodeCanvas(canvas, quality) {
  if (workerSupportsWebp !== false) {
    const webp = await canvas.convertToBlob({ type: 'image/webp', quality });
    if (webp && webp.type === 'image/webp' && webp.size > 0) {
      workerSupportsWebp = true;
      return { blob: webp, fellBackToJpeg: false };
    }
    workerSupportsWebp = false;
  }
  const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { blob: jpg, fellBackToJpeg: true };
}

async function decodeAndDraw(blob, maxSide, preferPreResize) {
  let bitmap;
  if (preferPreResize) {
    try {
      bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
        resizeWidth: maxSide,
        resizeQuality: 'high',
      });
    } catch (_) {
      try {
        bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      } catch (_) {
        bitmap = await createImageBitmap(blob);
      }
    }
  } else {
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch (_) {
      try {
        bitmap = await createImageBitmap(blob, {
          imageOrientation: 'from-image',
          resizeWidth: maxSide,
          resizeQuality: 'high',
        });
      } catch (_) {
        bitmap = await createImageBitmap(blob);
      }
    }
  }

  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('OffscreenCanvas 2d context unavailable');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return { canvas, w, h };
}

self.onmessage = async (event) => {
  const { id, blob, steps, hardCapBytes } = event.data;
  try {
    let bestBlob = null;
    let bestW = 0;
    let bestH = 0;
    let fellBackToJpeg = false;

    const preferPreResize = blob && typeof blob.size === 'number' && blob.size >= 1500000;
    let cachedMaxSide = -1;
    let cachedCanvas = null;
    let cachedW = 0;
    let cachedH = 0;

    for (const step of steps) {
      if (!cachedCanvas || cachedMaxSide !== step.maxSide) {
        const rendered = await decodeAndDraw(blob, step.maxSide, preferPreResize);
        cachedMaxSide = step.maxSide;
        cachedCanvas = rendered.canvas;
        cachedW = rendered.w;
        cachedH = rendered.h;
      }

      const res = await encodeCanvas(cachedCanvas, step.quality);
      if (res.fellBackToJpeg) fellBackToJpeg = true;
      bestBlob = res.blob;
      bestW = cachedW;
      bestH = cachedH;
      if (res.blob && res.blob.size <= hardCapBytes) break;
    }

    if (bestBlob && bestBlob.size > hardCapBytes) {
      for (const ratio of [0.72, 0.52, 0.36]) {
        const downMax = Math.max(96, Math.round(steps[steps.length - 1].maxSide * ratio));
        const rendered = await decodeAndDraw(blob, downMax, true);
        const res = await encodeCanvas(rendered.canvas, 0.5);
        if (res.fellBackToJpeg) fellBackToJpeg = true;
        bestBlob = res.blob;
        bestW = rendered.w;
        bestH = rendered.h;
        if (res.blob && res.blob.size <= hardCapBytes) break;
      }
    }
    if (!bestBlob) throw new Error('Encoding produced empty blob');
    if (bestBlob.size > hardCapBytes) throw new Error('IMAGE_BYTES_EXCEED_CAP');
    const buf = await bestBlob.arrayBuffer();
    const mimeType = bestBlob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    self.postMessage(
      { id, ok: true, buffer: buf, mimeType, width: bestW, height: bestH, fellBackToJpeg },
      [buf]
    );
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
`;

let sharedWorker: Worker | null = null;
let sharedWorkerScriptUrl: string | null = null;
let workerUnavailable = false;
let consecutiveWorkerTimeouts = 0;
let nextWorkerReqId = 1;
let mainThreadSupportsWebp: boolean | null = null;

function revokeSharedWorkerScriptUrl(): void {
  if (!sharedWorkerScriptUrl) return;
  try {
    URL.revokeObjectURL(sharedWorkerScriptUrl);
  } catch {
    // Ignore revoke errors
  }
  sharedWorkerScriptUrl = null;
}

function getOrCreateWorker(): Worker | null {
  if (workerUnavailable) return null;
  if (
    typeof window === 'undefined' ||
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    workerUnavailable = true;
    return null;
  }
  if (sharedWorker) return sharedWorker;
  try {
    const scriptBlob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    const url = URL.createObjectURL(scriptBlob);
    sharedWorkerScriptUrl = url;
    sharedWorker = new Worker(url);
    return sharedWorker;
  } catch {
    revokeSharedWorkerScriptUrl();
    workerUnavailable = true;
    return null;
  }
}

async function encodeWithWorker(
  sourceBlob: Blob,
  spec: TierSpec
): Promise<{
  blob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  fellBackToJpeg: boolean;
} | null> {
  const worker = getOrCreateWorker();
  if (!worker) return null;
  const reqId = nextWorkerReqId++;
  const steps = buildAdaptiveSchedule(spec);

  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timeout);
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      worker.removeEventListener('messageerror', onErr);
    };

    const recycleTimedOutWorker = (disableForSession: boolean) => {
      if (disableForSession) {
        workerUnavailable = true;
      } else {
        consecutiveWorkerTimeouts += 1;
        if (consecutiveWorkerTimeouts >= 2) {
          workerUnavailable = true;
        }
      }
      try {
        worker.terminate();
      } catch {
        // Ignore terminate errors
      }
      if (sharedWorker === worker) {
        sharedWorker = null;
        revokeSharedWorkerScriptUrl();
      }
    };

    const onErr = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Worker failed to start/execute (e.g. CSP or WebView blob worker error):
      // immediately fall back to main-thread Canvas instead of waiting for timeout.
      recycleTimedOutWorker(true);
      resolve(null);
    };

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      recycleTimedOutWorker(false);
      resolve(null);
    }, 2_500);

    const onMsg = (ev: MessageEvent<WorkerEncodeResponse & { id?: number }>) => {
      if (ev.data?.id !== reqId || settled) return;
      settled = true;
      cleanup();
      revokeSharedWorkerScriptUrl();
      consecutiveWorkerTimeouts = 0;
      if (!ev.data.ok || !ev.data.buffer || !ev.data.mimeType) {
        // Keep the worker alive for future standard images if only this input failed to decode (e.g. HEIC).
        resolve(null);
        return;
      }
      resolve({
        blob: new Blob([ev.data.buffer], { type: ev.data.mimeType }),
        contentType: ev.data.mimeType,
        width: ev.data.width ?? spec.maxSide,
        height: ev.data.height ?? spec.maxSide,
        fellBackToJpeg: Boolean(ev.data.fellBackToJpeg),
      });
    };

    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    worker.addEventListener('messageerror', onErr);
    try {
      worker.postMessage({
        id: reqId,
        blob: sourceBlob,
        steps,
        hardCapBytes: spec.hardCapBytes,
      });
    } catch {
      onErr();
    }
  });
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  type: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), type, quality);
    } catch {
      resolve(null);
    }
  });
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
  if (url) {
    try {
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image decode failed'));
        img.src = url;
      });
    } catch {
      // Fallback to FileReader data URL below on WebViews where blob URL fails for certain formats
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Image read failed'));
    reader.readAsDataURL(blob);
  });
  if (!dataUrl) throw new Error('Image decode failed');
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = dataUrl;
  });
}

async function encodeCanvasBestEffort(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{ blob: Blob; fellBackToJpeg: boolean }> {
  if (mainThreadSupportsWebp !== false) {
    const webp = await canvasToBlobAsync(canvas, 'image/webp', quality);
    if (webp && webp.type === 'image/webp' && webp.size > 0) {
      mainThreadSupportsWebp = true;
      return { blob: webp, fellBackToJpeg: false };
    }
    mainThreadSupportsWebp = false;
  }
  const jpg = await canvasToBlobAsync(canvas, 'image/jpeg', quality);
  if (!jpg) throw new Error('Canvas encoding returned null');
  return { blob: jpg, fellBackToJpeg: true };
}

async function encodeWithMainThreadCanvas(
  sourceBlob: Blob,
  spec: TierSpec
): Promise<{
  blob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  fellBackToJpeg: boolean;
}> {
  const steps = buildAdaptiveSchedule(spec);
  let bestBlob: Blob | null = null;
  let bestMime: 'image/webp' | 'image/jpeg' = 'image/webp';
  let bestW = 0;
  let bestH = 0;
  let fellBackToJpeg = false;

  const canBitmap = typeof createImageBitmap === 'function';
  const preferPreResize = sourceBlob.size >= 1_500_000;
  let fallbackImg: HTMLImageElement | null = null;
  let cachedCanvas: HTMLCanvasElement | null = null;
  let cachedMaxSide = -1;
  let cachedW = 0;
  let cachedH = 0;

  const renderForMaxSide = async (maxSide: number): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> => {
    let bitmap: ImageBitmap | null = null;
    if (canBitmap) {
      if (preferPreResize) {
        try {
          bitmap = await createImageBitmap(sourceBlob, {
            imageOrientation: 'from-image',
            resizeWidth: maxSide,
            resizeQuality: 'high',
          });
        } catch {
          try {
            bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
          } catch {
            bitmap = null;
          }
        }
      } else {
        try {
          bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
        } catch {
          try {
            bitmap = await createImageBitmap(sourceBlob, {
              imageOrientation: 'from-image',
              resizeWidth: maxSide,
              resizeQuality: 'high',
            });
          } catch {
            bitmap = null;
          }
        }
      }
    }

    let srcW: number;
    let srcH: number;
    if (bitmap) {
      srcW = bitmap.width;
      srcH = bitmap.height;
    } else {
      if (!fallbackImg) fallbackImg = await loadImageFromBlob(sourceBlob);
      srcW = fallbackImg.naturalWidth || fallbackImg.width;
      srcH = fallbackImg.naturalHeight || fallbackImg.height;
    }

    const { width, height } = computeScaledDimensions(srcW, srcH, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap?.close();
      throw new Error('Canvas 2d context unavailable');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
    } else if (fallbackImg) {
      ctx.drawImage(fallbackImg, 0, 0, width, height);
    }
    return { canvas, width, height };
  };

  try {
    for (const step of steps) {
      if (!cachedCanvas || cachedMaxSide !== step.maxSide) {
        if (cachedCanvas) {
          cachedCanvas.width = 0;
          cachedCanvas.height = 0;
        }
        const rendered = await renderForMaxSide(step.maxSide);
        cachedCanvas = rendered.canvas;
        cachedMaxSide = step.maxSide;
        cachedW = rendered.width;
        cachedH = rendered.height;
      }

      const res = await encodeCanvasBestEffort(cachedCanvas, step.quality);
      if (res.fellBackToJpeg) fellBackToJpeg = true;

      bestBlob = res.blob;
      bestMime = res.blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      bestW = cachedW;
      bestH = cachedH;

      if (res.blob.size <= spec.hardCapBytes) break;
    }

    if (bestBlob && bestBlob.size > spec.hardCapBytes) {
      const lastMax = steps[steps.length - 1]?.maxSide ?? spec.maxSide;
      if (!fallbackImg) fallbackImg = await loadImageFromBlob(sourceBlob);
      const baseW = fallbackImg.naturalWidth || fallbackImg.width || bestW;
      const baseH = fallbackImg.naturalHeight || fallbackImg.height || bestH;
      for (const ratio of [0.72, 0.52, 0.36]) {
        const { width, height } = computeScaledDimensions(baseW, baseH, Math.max(96, Math.round(lastMax * ratio)));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(fallbackImg, 0, 0, width, height);
        const res = await encodeCanvasBestEffort(canvas, 0.5).catch(() => null);
        canvas.width = 0;
        canvas.height = 0;
        if (!res) break;
        if (res.fellBackToJpeg) fellBackToJpeg = true;
        bestBlob = res.blob;
        bestMime = res.blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        bestW = width;
        bestH = height;
        if (res.blob.size <= spec.hardCapBytes) break;
      }
    }
  } finally {
    if (cachedCanvas) {
      cachedCanvas.width = 0;
      cachedCanvas.height = 0;
    }
  }

  if (!bestBlob) {
    throw new Error('Failed to encode image on canvas');
  }
  if (bestBlob.size > spec.hardCapBytes) throw new Error('IMAGE_BYTES_EXCEED_CAP');

  return {
    blob: bestBlob,
    contentType: bestMime,
    width: bestW,
    height: bestH,
    fellBackToJpeg,
  };
}

async function probeImageDimensions(blob: Blob): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close();
      return dims.width > 0 && dims.height > 0 ? dims : null;
    } catch {
      try {
        const bmp = await createImageBitmap(blob);
        const dims = { width: bmp.width, height: bmp.height };
        bmp.close();
        return dims.width > 0 && dims.height > 0 ? dims : null;
      } catch {
        // Fallback below
      }
    }
  }
  try {
    const img = await loadImageFromBlob(blob);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

const canvasNormalizedBlobs = new WeakSet<Blob>();

/**
 * Marks a Blob/File that was just rendered through an HTMLCanvasElement (already EXIF-stripped
 * and orientation-normalized) so downstream `processImageForUpload` can fast-path it if it
 * already fits the target tier's `maxSide` and `hardCapBytes`.
 */
export function markCanvasNormalizedBlob(blob: Blob): void {
  canvasNormalizedBlobs.add(blob);
}

/**
 * Full 2-tier image processing pipeline (main + thumbnail) wrapped in the OOM-safe concurrency queue.
 */
export async function processImageForUpload(
  fileOrBlob: Blob,
  purpose: MediaPurpose,
  mode: MediaQualityMode = 'standard'
): Promise<ProcessedImageResult> {
  const mainSpec = resolveTierSpec(purpose, mode);
  const thumbSpec = MEDIA_TIER_SPEC[purpose].thumb;

  return enqueueImageTask(async () => {
    let sourceBlob = fileOrBlob;
    const isPreNormalized = canvasNormalizedBlobs.has(fileOrBlob);
    const rawMime = (sourceBlob.type || '').split(';', 1)[0].trim().toLowerCase();
    const isAlreadyStandardRaster =
      isPreNormalized || rawMime === 'image/webp' || rawMime === 'image/jpeg' || rawMime === 'image/png';
    if (typeof window !== 'undefined' && !isAlreadyStandardRaster) {
      try {
        const fileName = typeof File !== 'undefined' && fileOrBlob instanceof File ? fileOrBlob.name : undefined;
        const { verifyAndResolveImageBlob } = await import('./imageFileSupport');
        const resolved = await verifyAndResolveImageBlob(fileOrBlob, fileName);
        if (resolved.ok && (!sourceBlob.type || sourceBlob.type === 'application/octet-stream')) {
          sourceBlob = new Blob([sourceBlob], { type: resolved.mime });
        }
        const { normalizeImageBlobForBrowser } = await import('./heicConverter');
        const normalized = await normalizeImageBlobForBrowser(sourceBlob, fileName);
        sourceBlob = normalized.blob;
      } catch {
        // Proceed with original blob if browser/runtime handles it natively
      }
    }

    let usedWorker = false;
    let mainEncoded: {
      blob: Blob;
      contentType: 'image/webp' | 'image/jpeg';
      width: number;
      height: number;
      fellBackToJpeg: boolean;
    } | null = null;

    // Fast path: if the blob was already canvas-rendered by the preview editor into WebP or JPEG
    // within this tier's byte cap & maxSide, avoid decoding and re-encoding it a second time.
    const currentMime = (sourceBlob.type || '').split(';', 1)[0].trim().toLowerCase();
    if (
      isPreNormalized &&
      (currentMime === 'image/webp' || currentMime === 'image/jpeg') &&
      sourceBlob.size > 0 &&
      sourceBlob.size <= mainSpec.hardCapBytes
    ) {
      const dims = await probeImageDimensions(sourceBlob);
      if (dims && Math.max(dims.width, dims.height) <= mainSpec.maxSide) {
        mainEncoded = {
          blob: sourceBlob,
          contentType: currentMime === 'image/webp' ? 'image/webp' : 'image/jpeg',
          width: dims.width,
          height: dims.height,
          fellBackToJpeg: currentMime === 'image/jpeg',
        };
      }
    }

    if (!mainEncoded) {
      mainEncoded = await encodeWithWorker(sourceBlob, mainSpec);
      if (mainEncoded) {
        usedWorker = true;
      } else {
        mainEncoded = await encodeWithMainThreadCanvas(sourceBlob, mainSpec);
      }
    }

    const encodeThumb = async () => {
      let encoded = usedWorker ? await encodeWithWorker(mainEncoded.blob, thumbSpec) : null;
      if (!encoded) {
        encoded = await encodeWithMainThreadCanvas(mainEncoded.blob, thumbSpec);
      }
      return encoded;
    };

    const [thumbEncoded, sha256] = await Promise.all([
      encodeThumb(),
      mainEncoded.blob.arrayBuffer().then((buf) => computeSha256Hex(buf)),
    ]);
    return {
      purpose,
      mode,
      blob: mainEncoded.blob,
      thumbBlob: thumbEncoded.blob,
      contentType: mainEncoded.contentType,
      thumbContentType: thumbEncoded.contentType,
      ext: mainEncoded.contentType === 'image/webp' ? 'webp' : 'jpg',
      width: mainEncoded.width,
      height: mainEncoded.height,
      thumbWidth: thumbEncoded.width,
      thumbHeight: thumbEncoded.height,
      bytes: mainEncoded.blob.size,
      thumbBytes: thumbEncoded.blob.size,
      sha256,
      usedWorker,
      fellBackToJpeg: mainEncoded.fellBackToJpeg || thumbEncoded.fellBackToJpeg,
    };
  });
}
