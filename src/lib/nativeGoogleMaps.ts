import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeMapBoundsPluginInterface {
  setConstraints(options: {
    mapId: string;
    south?: number;
    west?: number;
    north?: number;
    east?: number;
    minZoom?: number;
    maxZoom?: number;
    edgeSwipeInsetDp?: number;
    clear?: boolean;
  }): Promise<void>;
  setMapVisible(options: { mapId: string; visible: boolean }): Promise<void>;
  captureSnapshot(options: {
    mapId: string;
    maxWidthPx?: number;
    quality?: number;
  }): Promise<{ dataUrl?: string }>;
  waitForMapLoaded(options: { mapId: string; timeoutMs?: number }): Promise<{ loaded?: boolean }>;
  animateCameraSnappy(options: {
    mapId: string;
    lat: number;
    lng: number;
    zoom?: number;
    durationMs?: number;
  }): Promise<{ animated?: boolean }>;
}

const NativeMapBounds = registerPlugin<NativeMapBoundsPluginInterface>('NativeMapBounds');

export async function applyNativeMapCameraConstraints(options: {
  mapId: string;
  bounds?: { south: number; west: number; north: number; east: number } | null;
  minZoom?: number;
  maxZoom?: number;
  edgeSwipeInsetDp?: number;
  clear?: boolean;
}): Promise<void> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return;
  try {
    await NativeMapBounds.setConstraints({
      mapId: options.mapId,
      south: options.bounds?.south,
      west: options.bounds?.west,
      north: options.bounds?.north,
      east: options.bounds?.east,
      minZoom: options.minZoom,
      maxZoom: options.maxZoom,
      edgeSwipeInsetDp: options.edgeSwipeInsetDp,
      clear: options.clear,
    });
  } catch {
    // Graceful fallback to JS camera idle clamping on iOS / older APK builds
  }
}

export async function setNativeMapVisible(mapId: string, visible: boolean): Promise<void> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || !mapId) return;
  try {
    await NativeMapBounds.setMapVisible({ mapId, visible });
  } catch {
    // Graceful no-op on iOS or pre-snapshot APK builds
  }
}

export async function captureNativeMapSnapshot(
  mapId: string,
  options?: { maxWidthPx?: number; quality?: number }
): Promise<string> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || !mapId) return '';
  try {
    const res = await NativeMapBounds.captureSnapshot({
      mapId,
      maxWidthPx: options?.maxWidthPx ?? 540,
      quality: options?.quality ?? 80,
    });
    const url = typeof res?.dataUrl === 'string' ? res.dataUrl : '';
    return url.startsWith('data:image/') ? url : '';
  } catch {
    return '';
  }
}

export async function waitForNativeMapLoaded(mapId: string, timeoutMs = 450): Promise<void> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || !mapId) return;
  try {
    await NativeMapBounds.waitForMapLoaded({ mapId, timeoutMs });
  } catch {
    // Fallback settle delay handled cleanly on unsupported platforms
  }
}

export async function animateNativeMapCameraSnappy(options: {
  mapId: string;
  lat: number;
  lng: number;
  zoom?: number;
  durationMs?: number;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || !options.mapId) return false;
  try {
    const res = await NativeMapBounds.animateCameraSnappy({
      mapId: options.mapId,
      lat: options.lat,
      lng: options.lng,
      zoom: options.zoom,
      durationMs: options.durationMs ?? 220,
    });
    return Boolean(res?.animated);
  } catch {
    return false;
  }
}

// In-memory cache of the latest native map snapshot per campus/radius so chapter slides show the map instead of a blank box.
const MAX_SNAPSHOT_CACHE_SIZE = 12;
const chapterMapSnapshotCache = new Map<string, string>();
let lastChapterMapSnapshotUrl = '';

export function buildNativeMapSnapshotKey(center: [number, number], radiusMeters: number): string {
  const lat = Number.isFinite(center[0]) ? center[0].toFixed(4) : '0';
  const lng = Number.isFinite(center[1]) ? center[1].toFixed(4) : '0';
  const r = Number.isFinite(radiusMeters) ? Math.round(radiusMeters) : 0;
  return `${lat}:${lng}:${r}`;
}

export function getCachedNativeMapSnapshot(key: string, allowLastFallback = false): string {
  return chapterMapSnapshotCache.get(key) ?? (allowLastFallback ? lastChapterMapSnapshotUrl : '') ?? '';
}

export function setCachedNativeMapSnapshot(key: string, dataUrl: string): void {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  lastChapterMapSnapshotUrl = dataUrl;
  if (chapterMapSnapshotCache.has(key)) {
    chapterMapSnapshotCache.delete(key);
  }
  chapterMapSnapshotCache.set(key, dataUrl);
  if (chapterMapSnapshotCache.size > MAX_SNAPSHOT_CACHE_SIZE) {
    const oldestKey = chapterMapSnapshotCache.keys().next().value;
    if (oldestKey !== undefined) {
      chapterMapSnapshotCache.delete(oldestKey);
    }
  }
}

export function clearNativeMapSnapshotsForTests(): void {
  chapterMapSnapshotCache.clear();
  lastChapterMapSnapshotUrl = '';
}

// Zero-page-rerender chapter slide bus: notifies CampusMapAdapter immediately when horizontal chapter swipe/slide runs.
let nativeMapChapterSliding = false;
const chapterSlideListeners = new Set<(sliding: boolean) => void>();

export function getNativeMapChapterSliding(): boolean {
  return nativeMapChapterSliding;
}

export function setNativeMapChapterSliding(sliding: boolean): void {
  const next = Boolean(sliding);
  if (nativeMapChapterSliding === next) return;
  nativeMapChapterSliding = next;
  for (const listener of chapterSlideListeners) {
    try {
      listener(next);
    } catch {
      // Never let a listener failure break chapter gesture tracking
    }
  }
}

export function subscribeNativeMapChapterSliding(listener: (sliding: boolean) => void): () => void {
  chapterSlideListeners.add(listener);
  return () => {
    chapterSlideListeners.delete(listener);
  };
}

export function waitForNativeChapterSlideIdle(
  maxWaitMs = 520,
  isCancelled?: () => boolean
): Promise<void> {
  if (!nativeMapChapterSliding) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      unsubscribe();
      if (timer !== null) globalThis.clearTimeout(timer);
      resolve();
    };
    unsubscribe = subscribeNativeMapChapterSliding((sliding) => {
      if (!sliding || isCancelled?.()) {
        finish();
      }
    });
    timer = globalThis.setTimeout(finish, maxWaitMs);
    if (!nativeMapChapterSliding || isCancelled?.()) {
      finish();
    }
  });
}

export type NativeMapTransparencyMode = 'chapter' | 'modal';

export interface NativeMapRuntimeEnv {
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?: string;
  NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY?: string;
  NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY?: string;
}

export interface NativeGoogleMapCreateConfig {
  center: { lat: number; lng: number };
  zoom: number;
  width: number;
  height: number;
  x?: number;
  y?: number;
  androidLiteMode: false;
}

export interface RenderedNativeMarkerIcon {
  dataUrl: string;
  assetFallbackUrl: string;
  width: number;
  height: number;
  anchor: { x: number; y: number };
}

const PLACEHOLDER_KEY_PATTERNS = [
  /^your[_-]/i,
  /^replace[_-]/i,
  /^insert[_-]/i,
  /^placeholder/i,
  /^example/i,
  /^changeme/i,
  /^todo/i,
  /^<.*>$/,
  /^x{4,}$/i,
];

export function isValidGoogleMapsApiKey(rawValue?: string | null): boolean {
  if (typeof rawValue !== 'string') return false;
  const trimmed = rawValue.trim();
  if (trimmed.length < 16) return false;
  if (/\s/.test(trimmed)) return false;
  for (const pattern of PLACEHOLDER_KEY_PATTERNS) {
    if (pattern.test(trimmed)) return false;
  }
  return true;
}

function readDefaultEnv(): NativeMapRuntimeEnv {
  // Static property access is required so Next.js inlines NEXT_PUBLIC_* into the static client bundle.
  return {
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
    NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY,
    NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY,
  };
}

export function resolveNativeGoogleMapsApiKey(
  platform?: string,
  envOverride?: NativeMapRuntimeEnv
): string {
  const env = envOverride ?? readDefaultEnv();
  const normalizedPlatform = (platform || (typeof window !== 'undefined' ? Capacitor.getPlatform() : 'web')).toLowerCase();

  const candidates =
    normalizedPlatform === 'android'
      ? [env.NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY, env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY]
      : normalizedPlatform === 'ios'
        ? [env.NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY, env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY]
        : [env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY];

  for (const candidate of candidates) {
    if (isValidGoogleMapsApiKey(candidate)) {
      return candidate!.trim();
    }
  }
  return '';
}

export function canUseNativeGoogleMaps(options?: {
  isNative?: boolean;
  platform?: string;
  env?: NativeMapRuntimeEnv;
}): boolean {
  const isNative =
    typeof options?.isNative === 'boolean'
      ? options.isNative
      : typeof window !== 'undefined' && Capacitor.isNativePlatform();
  if (!isNative) return false;
  const platform = options?.platform ?? (typeof window !== 'undefined' ? Capacitor.getPlatform() : 'web');
  return resolveNativeGoogleMapsApiKey(platform, options?.env).length > 0;
}

/**
 * Builds @capacitor/google-maps create config without Map ID so Android/iOS Maps SDK
 * stays on the unlimited free native tier.
 */
export function buildNativeGoogleMapCreateConfig(params: {
  center: [number, number];
  zoom: number;
  width: number;
  height: number;
  x?: number;
  y?: number;
}): NativeGoogleMapCreateConfig {
  const safeWidth = Math.max(1, Math.round(params.width));
  const safeHeight = Math.max(1, Math.round(params.height));
  const safeZoom = Number.isFinite(params.zoom) ? Math.min(20, Math.max(2, params.zoom)) : 16;
  const config: NativeGoogleMapCreateConfig = {
    center: {
      lat: Number.isFinite(params.center[0]) ? params.center[0] : 35.681236,
      lng: Number.isFinite(params.center[1]) ? params.center[1] : 139.767125,
    },
    zoom: safeZoom,
    width: safeWidth,
    height: safeHeight,
    androidLiteMode: false,
  };
  if (typeof params.x === 'number' && Number.isFinite(params.x)) {
    config.x = Math.round(params.x);
  }
  if (typeof params.y === 'number' && Number.isFinite(params.y)) {
    config.y = Math.round(params.y);
  }
  return config;
}

export interface ViewportRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Returns true when an element's bounding rect has non-trivial size and lies within the
 * current viewport. Prevents @capacitor/google-maps from mounting an off-screen native
 * MapView while a CSS transform transition (e.g. horizontal chapter slide) is mid-flight.
 */
export function isRectSettledOnScreen(
  rect: ViewportRectLike | null | undefined,
  viewportWidth: number,
  viewportHeight: number,
  tolerancePx = 2
): boolean {
  if (!rect) return false;
  if (
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.right) ||
    !Number.isFinite(rect.bottom) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height)
  ) {
    return false;
  }
  if (rect.width < 20 || rect.height < 20) return false;
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return false;
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return false;
  return (
    rect.left >= -tolerancePx &&
    rect.right <= viewportWidth + tolerancePx &&
    rect.top >= -tolerancePx &&
    rect.bottom <= viewportHeight + tolerancePx
  );
}

/**
 * Waits via requestAnimationFrame until the target element's bounding rect is on-screen
 * and stops moving for `stableFrames` consecutive frames (bounded by `maxWaitMs`).
 */
export function waitForStableOnScreenBounds(
  element: HTMLElement | null,
  options?: {
    maxWaitMs?: number;
    stableFrames?: number;
    isCancelled?: () => boolean;
  }
): Promise<DOMRect | null> {
  if (!element || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return Promise.resolve(element ? element.getBoundingClientRect() : null);
  }

  const maxWaitMs = options?.maxWaitMs ?? 650;
  const requiredStableFrames = Math.max(1, options?.stableFrames ?? 2);
  const isCancelled = options?.isCancelled ?? (() => false);
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return new Promise<DOMRect | null>((resolve) => {
    let prevRect: DOMRect | null = null;
    let stableCount = 0;

    const tick = () => {
      if (isCancelled() || !element.isConnected) {
        resolve(null);
        return;
      }

      const rect = element.getBoundingClientRect();
      const viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
      const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
      const onScreen = isRectSettledOnScreen(rect, viewportW, viewportH);

      if (onScreen && prevRect) {
        const delta =
          Math.abs(rect.left - prevRect.left) +
          Math.abs(rect.top - prevRect.top) +
          Math.abs(rect.width - prevRect.width) +
          Math.abs(rect.height - prevRect.height);
        if (delta < 0.5) {
          stableCount += 1;
        } else {
          stableCount = 0;
        }
      } else {
        stableCount = 0;
      }
      prevRect = rect;

      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
      if ((onScreen && stableCount >= requiredStableFrames) || elapsed >= maxWaitMs) {
        resolve(rect);
        return;
      }

      window.requestAnimationFrame(tick);
    };

    window.requestAnimationFrame(tick);
  });
}

// Reference-counted DOM transparency controller so WebView background becomes transparent
// ONLY while a native Google Map surface is actively mounted, and restores immediately on exit.
const activeTransparencyOwners = new Map<string, NativeMapTransparencyMode>();

function syncTransparencyDomState(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;
  if (activeTransparencyOwners.size === 0) {
    root.classList.remove('kn-native-map-active');
    body?.classList.remove('kn-native-map-active');
    root.removeAttribute('data-native-map-mode');
    return;
  }

  let hasModal = false;
  for (const mode of activeTransparencyOwners.values()) {
    if (mode === 'modal') {
      hasModal = true;
      break;
    }
  }
  const effectiveMode: NativeMapTransparencyMode = hasModal ? 'modal' : 'chapter';
  root.classList.add('kn-native-map-active');
  body?.classList.add('kn-native-map-active');
  root.setAttribute('data-native-map-mode', effectiveMode);
}

export function acquireNativeMapTransparency(
  ownerId: string,
  mode: NativeMapTransparencyMode = 'chapter'
): void {
  if (!ownerId) return;
  activeTransparencyOwners.set(ownerId, mode);
  syncTransparencyDomState();
}

export function releaseNativeMapTransparency(ownerId: string): void {
  if (!ownerId) return;
  if (activeTransparencyOwners.delete(ownerId)) {
    syncTransparencyDomState();
  }
}

export function getNativeMapTransparencyState(): {
  active: boolean;
  mode: NativeMapTransparencyMode | null;
  ownerCount: number;
} {
  if (activeTransparencyOwners.size === 0) {
    return { active: false, mode: null, ownerCount: 0 };
  }
  let hasModal = false;
  for (const mode of activeTransparencyOwners.values()) {
    if (mode === 'modal') {
      hasModal = true;
      break;
    }
  }
  return {
    active: true,
    mode: hasModal ? 'modal' : 'chapter',
    ownerCount: activeTransparencyOwners.size,
  };
}

export function clearNativeMapTransparencyForTests(): void {
  activeTransparencyOwners.clear();
  syncTransparencyDomState();
}

// In-memory LRU cache for Canvas-rendered marker PNG Data URLs.
const MAX_MARKER_CACHE_SIZE = 120;
const markerPngCache = new Map<string, RenderedNativeMarkerIcon>();
const loadedDoodleImageCache = new Map<string, Promise<HTMLImageElement | null>>();

function rememberCachedMarker(key: string, value: RenderedNativeMarkerIcon): void {
  if (markerPngCache.has(key)) {
    markerPngCache.delete(key);
  }
  markerPngCache.set(key, value);
  if (markerPngCache.size > MAX_MARKER_CACHE_SIZE) {
    const oldestKey = markerPngCache.keys().next().value;
    if (oldestKey !== undefined) {
      markerPngCache.delete(oldestKey);
    }
  }
}

function loadDoodleImage(assetUrl: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const existing = loadedDoodleImageCache.get(assetUrl);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = assetUrl.startsWith('/') ? assetUrl : `/${assetUrl}`;
  });
  loadedDoodleImageCache.set(assetUrl, promise);
  return promise;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncatePinNickname(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return '友だち';
  return clean.length > 8 ? `${clean.slice(0, 8)}…` : clean;
}

/**
 * Renders a crisp high-DPI friend doodle avatar + nickname pill marker to a PNG Data URL
 * using an offscreen Canvas, with safe asset path fallback for non-DOM environments.
 */
export async function renderFriendPinPngDataUrl(options: {
  doodleNo: string;
  name: string;
  selected?: boolean;
  pixelRatio?: number;
}): Promise<RenderedNativeMarkerIcon> {
  const doodleNo = options.doodleNo || '01';
  const label = truncatePinNickname(options.name);
  const selected = Boolean(options.selected);
  const dpr = Math.min(3, Math.max(2, options.pixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2)));
  const assetFallbackUrl = `assets/doodles/doodle_${doodleNo}.png`;
  const cacheKey = `friend:${doodleNo}:${label}:${selected ? '1' : '0'}:${dpr}`;

  const cached = markerPngCache.get(cacheKey);
  if (cached) return cached;

  const fallbackResult: RenderedNativeMarkerIcon = {
    dataUrl: '',
    assetFallbackUrl,
    width: 44,
    height: 44,
    anchor: { x: 22, y: 44 },
  };

  if (typeof document === 'undefined') {
    return fallbackResult;
  }

  try {
    const measureCanvas = document.createElement('canvas');
    const measureCtx = measureCanvas.getContext('2d');
    if (!measureCtx) return fallbackResult;

    const fontSpec = '700 11px "Noto Sans JP Variable", -apple-system, BlinkMacSystemFont, sans-serif';
    measureCtx.font = fontSpec;
    const textWidth = Math.ceil(measureCtx.measureText(label).width);

    const avatarSize = 36;
    const pillPadX = 9;
    const pillHeight = 20;
    const pillWidth = Math.max(44, Math.min(108, textWidth + pillPadX * 2));
    const pointerHeight = 6;
    const padX = 6;
    const padTop = 4;
    const gap = 4;
    const padBottom = 4;

    const logicalWidth = Math.max(avatarSize + padX * 2, pillWidth + padX * 2);
    const logicalHeight = padTop + avatarSize + gap + pillHeight + pointerHeight + padBottom;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalWidth * dpr);
    canvas.height = Math.round(logicalHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackResult;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, logicalWidth, logicalHeight);

    const centerX = logicalWidth / 2;
    const avatarRadius = avatarSize / 2;
    const avatarCenterY = padTop + avatarRadius;

    // Avatar badge with shadow
    ctx.save();
    ctx.shadowColor = 'rgba(25, 31, 40, 0.24)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(centerX, avatarCenterY, avatarRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    // Draw doodle inside circular clip
    const doodleImg = await loadDoodleImage(assetFallbackUrl);
    if (doodleImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, avatarCenterY, avatarRadius - 3, 0, Math.PI * 2);
      ctx.clip();
      const imgSize = avatarSize - 10;
      ctx.drawImage(doodleImg, centerX - imgSize / 2, avatarCenterY - imgSize / 2, imgSize, imgSize);
      ctx.restore();
    }

    // Avatar ring stroke
    ctx.beginPath();
    ctx.arc(centerX, avatarCenterY, avatarRadius - 1.2, 0, Math.PI * 2);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = selected ? '#191F28' : '#03B26C';
    ctx.stroke();

    // Nickname pill
    const pillX = centerX - pillWidth / 2;
    const pillY = padTop + avatarSize + gap;
    ctx.save();
    ctx.shadowColor = 'rgba(25, 31, 40, 0.16)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    drawRoundedRectPath(ctx, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
    ctx.fillStyle = selected ? '#191F28' : '#FFFFFF';
    ctx.fill();
    ctx.restore();

    drawRoundedRectPath(ctx, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = selected ? '#191F28' : '#D1D6DB';
    ctx.stroke();

    // Pointer triangle under pill
    const tipY = pillY + pillHeight + pointerHeight - 1;
    ctx.beginPath();
    ctx.moveTo(centerX - 4.5, pillY + pillHeight - 1);
    ctx.lineTo(centerX + 4.5, pillY + pillHeight - 1);
    ctx.lineTo(centerX, tipY);
    ctx.closePath();
    ctx.fillStyle = selected ? '#191F28' : '#FFFFFF';
    ctx.fill();

    // Nickname text
    ctx.font = fontSpec;
    ctx.fillStyle = selected ? '#FFFFFF' : '#191F28';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, centerX, pillY + pillHeight / 2 + 0.5, pillWidth - pillPadX);

    const dataUrl = canvas.toDataURL('image/png');
    const rendered: RenderedNativeMarkerIcon = {
      dataUrl,
      assetFallbackUrl,
      width: Math.round(logicalWidth),
      height: Math.round(logicalHeight),
      anchor: {
        x: Math.round(logicalWidth / 2),
        y: Math.round(tipY),
      },
    };
    rememberCachedMarker(cacheKey, rendered);
    return rendered;
  } catch {
    return fallbackResult;
  }
}

/**
 * Renders a crisp high-DPI meetup location teardrop pin to PNG Data URL via offscreen Canvas.
 */
export function renderSpotPinPngDataUrl(label?: string): RenderedNativeMarkerIcon {
  const cleanLabel = (label || '').trim().slice(0, 12);
  const cacheKey = `spot:${cleanLabel}`;
  const cached = markerPngCache.get(cacheKey);
  if (cached) return cached;

  const fallback: RenderedNativeMarkerIcon = {
    dataUrl: '',
    assetFallbackUrl: '',
    width: 36,
    height: 44,
    anchor: { x: 18, y: 42 },
  };

  if (typeof document === 'undefined') return fallback;

  try {
    const dpr = Math.min(3, Math.max(2, typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2));
    const logicalWidth = cleanLabel ? 104 : 40;
    const logicalHeight = cleanLabel ? 62 : 46;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalWidth * dpr);
    canvas.height = Math.round(logicalHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;

    ctx.scale(dpr, dpr);
    const cx = logicalWidth / 2;
    let pinTopY = 6;

    if (cleanLabel) {
      const pillW = Math.min(96, Math.max(58, cleanLabel.length * 10 + 18));
      const pillH = 20;
      const pillX = cx - pillW / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(25, 31, 40, 0.24)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      drawRoundedRectPath(ctx, pillX, 2, pillW, pillH, 10);
      ctx.fillStyle = '#191F28';
      ctx.fill();
      ctx.restore();

      ctx.font = '700 10px "Noto Sans JP Variable", -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cleanLabel, cx, 12.5, pillW - 10);
      pinTopY = 25;
    }

    const headR = 11;
    const headY = pinTopY + headR;
    const tipY = headY + 18;

    ctx.save();
    ctx.shadowColor = 'rgba(25, 31, 40, 0.28)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(cx, headY, headR, Math.PI * 0.82, Math.PI * 0.18, false);
    ctx.lineTo(cx, tipY);
    ctx.closePath();
    ctx.fillStyle = '#F04452';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, headY, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    const rendered: RenderedNativeMarkerIcon = {
      dataUrl: canvas.toDataURL('image/png'),
      assetFallbackUrl: '',
      width: logicalWidth,
      height: logicalHeight,
      anchor: { x: Math.round(cx), y: Math.round(tipY) },
    };
    rememberCachedMarker(cacheKey, rendered);
    return rendered;
  } catch {
    return fallback;
  }
}
