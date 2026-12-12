import { Capacitor, registerPlugin } from '@capacitor/core';

interface DeviceFontInfoResult {
  ok?: boolean;
  available?: boolean;
  sdkInt?: number;
  flipName?: string;
  flipPath?: string;
  flipFontName?: string;
  sansLoc?: string;
  resolvedPath?: string;
  source?: string;
  reason?: string;
  jpRegularPath?: string;
  jpBoldPath?: string;
  latinRegularPath?: string;
  latinBoldPath?: string;
}

interface DeviceFontDataUrlResult {
  dataUrl?: string;
}

interface DeviceFontPluginInterface {
  getDeviceFontInfo(): Promise<DeviceFontInfoResult>;
  getDeviceFontDataUrl(options: { path: string }): Promise<DeviceFontDataUrlResult>;
}

const DeviceFont = registerPlugin<DeviceFontPluginInterface>('DeviceFont');

export const DEVICE_WEB_SANS_STACK =
  '"Noto Sans JP Variable", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export const ANDROID_SANS_FIRST_STACK =
  '"Noto Sans JP Variable", sans-serif';

const DEVICE_FONT_PRIMARY_FAMILY = 'KomaNaviDeviceFont';
const DEVICE_FONT_LATIN_FAMILY = 'KomaNaviDeviceFontLatin';

const GLOBAL_DEVICE_FONT_OVERRIDE_CSS = `
html, body, body *:not(.kn-logo-title):not(.kn-logo-title *) {
  font-family: "Noto Sans JP Variable", sans-serif !important;
}
html body .kn-logo-title,
html body .kn-logo-title * {
  font-family: "Noto Sans JP Variable", sans-serif !important;
}`;

const STYLE_ELEMENT_ID = 'komanavi-device-font-style';
const LATIN_UNICODE_RANGE =
  'U+0000-024F, U+1E00-1EFF, U+2000-206F, U+20A0-20CF, U+2100-214F';

interface FontFaceSpec {
  family: string;
  filePath: string;
  weight: string;
  unicodeRange?: string;
}

const resolvedDataUrlCache = new Map<string, string>();

const MAX_EMPTY_RESULT_RETRIES = 3;
let emptyResultRetries = 0;

/** Lightweight diagnostics (visible via chrome://inspect → Console on an APK build). */
function logDeviceFont(message: string, detail?: unknown): void {
  if (typeof console === 'undefined') return;
  try {
    const stage = /failed/i.test(message) ? 'failed' : /retry/i.test(message) ? 'fallback' : 'complete';
    const safeDetail = detail && typeof detail === 'object'
      ? Object.fromEntries(Object.entries(detail).filter(([key]) => [
          'available', 'source', 'flipFontName', 'sansLoc', 'resolvedPath', 'reason',
          'fontFaceLoaded', 'fontFaceLoads', 'sdkInt', 'ok',
        ].includes(key)))
      : {};
    console.info(JSON.stringify({ event: '[KomaNaviDeviceFont]', stage, ...safeDetail }));
  } catch {
    // Ignore console failures
  }
}

const DEVICE_FONT_BRIDGE_PREFIX = '/_koma_device_font_/';

function inferFontFormat(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.woff')) return 'woff';
  if (lower.endsWith('.otf')) return 'opentype';
  return 'truetype';
}

function buildDeviceFontSrcUrl(filePath: string): string {
  const cached = resolvedDataUrlCache.get(filePath);
  if (cached) return cached;
  const normalizedPath = filePath.replace(/^file:\/\//, '').replace(/\\/g, '/');
  const marker = '/device-font/';
  const idx = normalizedPath.lastIndexOf(marker);
  if (idx >= 0) {
    const fileName = normalizedPath.slice(idx + marker.length);
    if (fileName && !fileName.includes('/')) {
      return `${DEVICE_FONT_BRIDGE_PREFIX}${encodeURIComponent(fileName)}`;
    }
  }
  return Capacitor.convertFileSrc(filePath);
}

function buildFontFaceRuleFromSrc(
  spec: FontFaceSpec,
  srcUrl: string
): string {
  const fmt = inferFontFormat(spec.filePath);
  return `@font-face {
  font-family: "${spec.family}";
  src: url("${srcUrl}") format("${fmt}");
  font-weight: ${spec.weight};
  font-style: normal;
  font-display: swap;${spec.unicodeRange ? `\n  unicode-range: ${spec.unicodeRange};` : ''}
}`;
}

export function applyDeviceFontStackImmediate(): void {
  if (typeof document === 'undefined') return;
  const isAndroidNative =
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const stack = isAndroidNative ? ANDROID_SANS_FIRST_STACK : DEVICE_WEB_SANS_STACK;
  document.documentElement.dataset.nativePlatform = isAndroidNative
    ? 'android'
    : Capacitor.getPlatform();
  document.documentElement.style.setProperty('--kn-device-font', stack);
  document.documentElement.style.setProperty('--font-sans', stack);
  document.documentElement.style.fontFamily = stack;
  document.body.style.fontFamily = stack;
  if (isAndroidNative && !document.getElementById(STYLE_ELEMENT_ID)) {
    const styleEl = document.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = GLOBAL_DEVICE_FONT_OVERRIDE_CSS;
    document.head.appendChild(styleEl);
  }
}

function isManagedDeviceFontFamily(family: string): boolean {
  const cleanFamily = family.replace(/^["']|["']$/g, '');
  return (
    cleanFamily === DEVICE_FONT_PRIMARY_FAMILY ||
    cleanFamily === DEVICE_FONT_LATIN_FAMILY
  );
}

async function verifyAndFallbackIfNeeded(
  specs: FontFaceSpec[],
  styleEl: HTMLStyleElement
): Promise<void> {
  if (specs.length === 0 || typeof document === 'undefined' || !document.fonts) return;

  const matchingFaces: FontFace[] = [];
  document.fonts.forEach((face) => {
    if (isManagedDeviceFontFamily(face.family)) {
      matchingFaces.push(face);
    }
  });

  if (matchingFaces.length > 0) {
    await Promise.allSettled(matchingFaces.map((face) => face.load()));
  }

  const loadedFamilies = new Set<string>();
  document.fonts.forEach((face) => {
    if (face.status === 'loaded') {
      loadedFamilies.add(face.family.replace(/^["']|["']$/g, ''));
    }
  });

  const allFamiliesRequested = new Set(specs.map((s) => s.family));
  const missingAnyFamily = Array.from(allFamiliesRequested).some(
    (fam) => !loadedFamilies.has(fam)
  );
  if (!missingAnyFamily) return;

  // Fallback to inline data URLs if local bridge / `_capacitor_file_` failed in WebView
  logDeviceFont('bridge font load incomplete; retrying with data URLs', {
    loaded: Array.from(loadedFamilies),
    requested: Array.from(allFamiliesRequested),
  });
  const rebuiltRules: string[] = [];
  let swappedAny = false;
  for (const spec of specs) {
    let dataUrl = resolvedDataUrlCache.get(spec.filePath);
    if (!dataUrl) {
      try {
        const res = await DeviceFont.getDeviceFontDataUrl({ path: spec.filePath });
        if (res?.dataUrl) {
          dataUrl = res.dataUrl;
          resolvedDataUrlCache.set(spec.filePath, dataUrl);
        }
      } catch {
        // Fonts above the data-URL limit (e.g. large CJK fonts) keep using the local bridge URL
      }
    }
    if (dataUrl) {
      rebuiltRules.push(buildFontFaceRuleFromSrc(spec, dataUrl));
      swappedAny = true;
    } else {
      // Keep the same-origin bridge URL (never drop the font family entirely)
      rebuiltRules.push(buildFontFaceRuleFromSrc(spec, buildDeviceFontSrcUrl(spec.filePath)));
    }
  }

  if (swappedAny) {
    styleEl.textContent = `${rebuiltRules.join('\n')}\n${GLOBAL_DEVICE_FONT_OVERRIDE_CSS}`;
    const retryFaces: FontFace[] = [];
    document.fonts.forEach((face) => {
      if (isManagedDeviceFontFamily(face.family)) {
        retryFaces.push(face);
      }
    });
    if (retryFaces.length > 0) {
      await Promise.allSettled(retryFaces.map((face) => face.load()));
    }
  }
}

let inFlightFontSync: Promise<void> | null = null;

/**
 * Queries Android's resolved active UI font files via `DeviceFontPlugin` and mounts
 * `@font-face` rules served cleanly over Capacitor's local HTTPS bridge (with automatic
 * data-URL fallback if WebView rejects local file font responses) so custom Samsung /
 * FlipFont / OEM system fonts render faithfully inside the APK.
 */
export async function syncAndroidDeviceSystemFont(): Promise<void> {
  if (typeof window === 'undefined') return;
  applyDeviceFontStackImmediate();

  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  if (!Capacitor.isPluginAvailable('DeviceFont')) return;
  if (inFlightFontSync) return inFlightFontSync;

  inFlightFontSync = (async () => {
    try {
      const info = await DeviceFont.getDeviceFontInfo();
      const specs: FontFaceSpec[] = [];

      if (info?.jpRegularPath) {
        specs.push({
          family: DEVICE_FONT_PRIMARY_FAMILY,
          filePath: info.jpRegularPath,
          weight: info.jpBoldPath ? '100 599' : '100 900',
        });
      }
      if (info?.jpBoldPath) {
        specs.push({
          family: DEVICE_FONT_PRIMARY_FAMILY,
          filePath: info.jpBoldPath,
          weight: '600 900',
        });
      }

      if (info?.latinRegularPath) {
        specs.push({
          family: DEVICE_FONT_LATIN_FAMILY,
          filePath: info.latinRegularPath,
          weight: info.latinBoldPath ? '100 599' : '100 900',
          unicodeRange: LATIN_UNICODE_RANGE,
        });
      }
      if (info?.latinBoldPath) {
        specs.push({
          family: DEVICE_FONT_LATIN_FAMILY,
          filePath: info.latinBoldPath,
          weight: '600 900',
          unicodeRange: LATIN_UNICODE_RANGE,
        });
      }

      const diagnostics = {
        available: info?.available ?? Boolean(specs.length),
        source: info?.source,
        flipFontName: info?.flipFontName ?? info?.flipName,
        sansLoc: info?.sansLoc,
        resolvedPath: info?.resolvedPath ?? info?.jpRegularPath,
        reason: info?.reason ?? (specs.length ? 'font_resolved' : 'no_font_paths_returned'),
        ok: info?.ok,
        sdkInt: info?.sdkInt,
      };

      // The native probe can run before the UI typeface is ready at cold start; retry a few times
      // instead of silently staying on the WebView default sans-serif.
      if (specs.length === 0 && emptyResultRetries < MAX_EMPTY_RESULT_RETRIES) {
        emptyResultRetries += 1;
        window.setTimeout(() => {
          void syncAndroidDeviceSystemFont();
        }, 1500 * emptyResultRetries);
      } else if (specs.length > 0) {
        emptyResultRetries = 0;
      }

      let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
      if (specs.length > 0) {
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = STYLE_ELEMENT_ID;
          document.head.appendChild(styleEl);
        }
        const cssText = `${specs
          .map((spec) =>
            buildFontFaceRuleFromSrc(spec, buildDeviceFontSrcUrl(spec.filePath))
          )
          .join('\n')}\n${GLOBAL_DEVICE_FONT_OVERRIDE_CSS}`;
        if (styleEl.textContent !== cssText) {
          styleEl.textContent = cssText;
        }
        await verifyAndFallbackIfNeeded(specs, styleEl);
      } else if (styleEl) {
        styleEl.remove();
      }

      applyDeviceFontStackImmediate();
      const fontFaceLoads = Object.fromEntries(specs.map((spec) => {
        const loaded = Boolean(document.fonts?.check(`16px "${spec.family}"`));
        return [spec.family + ':' + spec.weight, loaded];
      }));
      logDeviceFont('device font sync complete', {
        ...diagnostics,
        fontFaceLoads,
        fontFaceLoaded: Object.values(fontFaceLoads).some(Boolean),
      });
    } catch (error) {
      logDeviceFont('device font sync failed', String(error));
    } finally {
      inFlightFontSync = null;
    }
  })();

  return inFlightFontSync;
}
