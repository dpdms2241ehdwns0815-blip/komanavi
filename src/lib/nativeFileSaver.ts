
import { showAppToast } from '@/lib/appToast';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface FileSaverNativePlugin {
  saveFile(options: {
    filename: string;
    mimeType?: string;
    dataUrlOrBase64?: string;
    utf8Text?: string;
    remoteUrl?: string;
    showNativeToast?: boolean;
  }): Promise<{ saved: boolean; uri?: string; displayPath?: string; filename?: string }>;
  shareFile(options: {
    filename: string;
    mimeType?: string;
    dataUrlOrBase64?: string;
    utf8Text?: string;
    remoteUrl?: string;
    title?: string;
    text?: string;
  }): Promise<{ shared: boolean; filename?: string }>;
}

const FileSaver = registerPlugin<FileSaverNativePlugin>('FileSaver');

export function isAndroidNativeApp(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('FileSaver')
    );
  } catch {
    return false;
  }
}

export function isNativeFileSaverAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FileSaver');
  } catch {
    return false;
  }
}

function isIosNativeWebView(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
  } catch {
    return false;
  }
}

function triggerWebAnchorDownload(href: string, filename: string): boolean {
  if (typeof document === 'undefined' || !href) return false;
  try {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode blob'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function resolveBlobUrlToDataUrl(blobUrl: string): Promise<string> {
  const resp = await fetch(blobUrl);
  if (!resp.ok) throw new Error('Blob fetch failed');
  const blob = await resp.blob();
  return blobToDataUrl(blob);
}

/**
 * Saves UTF-8 text or a Blob (.json, .ics, .csv, etc.) to Android Download/KomaNavi
 * or via ObjectURL anchor click on Web.
 */
export async function saveTextOrBlobFile(params: {
  content?: string;
  blob?: Blob;
  filename: string;
  mimeType: string;
}): Promise<boolean> {
  const { content, blob, filename, mimeType } = params;

  if (isNativeFileSaverAvailable()) {
    try {
      if (typeof content === 'string') {
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          utf8Text: content,
          showNativeToast: false,
        });
        return Boolean(res?.saved);
      }
      if (blob) {
        const dataUrl = await blobToDataUrl(blob);
        const res = await FileSaver.saveFile({
          filename,
          mimeType: blob.type || mimeType,
          dataUrlOrBase64: dataUrl,
          showNativeToast: false,
        });
        return Boolean(res?.saved);
      }
      return false;
    } catch {
      return false;
    }
  }

  // WKWebView ignores <a download> silently; never return a fake true on iOS when native FileSaver is unavailable.
  if (isIosNativeWebView()) return false;

  if (typeof window === 'undefined' || typeof URL === 'undefined') return false;
  const targetBlob = blob ?? (typeof content === 'string' ? new Blob([content], { type: mimeType }) : null);
  if (!targetBlob) return false;
  const url = URL.createObjectURL(targetBlob);
  const ok = triggerWebAnchorDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return ok;
}

/**
 * Saves a remote HTTP(S), data:, or blob: media/attachment URL cleanly on Android, iOS & Web.
 */
type MediaSaveParams = {
  url: string;
  filename: string;
  mimeType?: string;
  feedback?: 'image' | 'file';
};

export async function saveMediaUrlFile(params: MediaSaveParams): Promise<boolean> {
  const saved = await saveMediaUrl(params);
  if (params.feedback) {
    const label = params.feedback === 'image' ? '画像' : 'ファイル';
    showAppToast(`${label}を保存${saved ? 'しました' : 'できませんでした'}`, saved ? 'success' : 'error');
  }
  return saved;
}

async function saveMediaUrl({ url, filename, mimeType }: MediaSaveParams): Promise<boolean> {
  if (!url) return false;

  if (isNativeFileSaverAvailable()) {
    try {
      if (url.startsWith('data:')) {
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          dataUrlOrBase64: url,
          showNativeToast: false,
        });
        return Boolean(res?.saved);
      }
      if (url.startsWith('blob:')) {
        const dataUrl = await resolveBlobUrlToDataUrl(url);
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          dataUrlOrBase64: dataUrl,
          showNativeToast: false,
        });
        return Boolean(res?.saved);
      }
      const res = await FileSaver.saveFile({
        filename,
        mimeType,
        remoteUrl: url,
        showNativeToast: false,
      });
      return Boolean(res?.saved);
    } catch {
      return false;
    }
  }

  // WKWebView silently drops <a download>; fail explicitly instead of showing a false "saved" toast.
  if (isIosNativeWebView()) return false;

  // On Web, cross-origin <a download> is ignored by browsers; fetch -> Blob -> ObjectURL guarantees download
  if (/^https?:\/\//i.test(url) && typeof fetch === 'function' && typeof URL !== 'undefined') {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        const ok = triggerWebAnchorDownload(objUrl, filename);
        window.setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
        if (ok) return true;
      }
    } catch {
      // Fall through to direct anchor download if CORS blocks fetch
    }
  }

  return triggerWebAnchorDownload(url, filename);
}

/**
 * Opens the native Android/iOS Share Sheet for a data URL image/file.
 */
export async function shareDataUrlNative(params: {
  dataUrl: string;
  filename: string;
  mimeType?: string;
  title?: string;
  text?: string;
}): Promise<boolean> {
  if (!params.dataUrl || !isNativeFileSaverAvailable()) return false;
  try {
    const res = await FileSaver.shareFile({
      filename: params.filename,
      mimeType: params.mimeType ?? 'image/png',
      dataUrlOrBase64: params.dataUrl,
      title: params.title,
      text: params.text,
    });
    return Boolean(res?.shared);
  } catch {
    return false;
  }
}
