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
 * Saves a data: URI (e.g. PNG/WebP/JPEG canvas export) to Android MediaStore (Pictures/KomaNavi)
 * or triggers synchronous browser <a download> on Web/iOS.
 */
export async function saveDataUrlFile(params: {
  dataUrl: string;
  filename: string;
  mimeType?: string;
  showNativeToast?: boolean;
}): Promise<boolean> {
  const { dataUrl, filename, mimeType = 'image/png', showNativeToast = true } = params;
  if (!dataUrl) return false;

  if (isAndroidNativeApp()) {
    try {
      const res = await FileSaver.saveFile({
        filename,
        mimeType,
        dataUrlOrBase64: dataUrl,
        showNativeToast,
      });
      return Boolean(res?.saved);
    } catch {
      return false;
    }
  }

  return triggerWebAnchorDownload(dataUrl, filename);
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
  showNativeToast?: boolean;
}): Promise<boolean> {
  const { content, blob, filename, mimeType, showNativeToast = true } = params;

  if (isAndroidNativeApp()) {
    try {
      if (typeof content === 'string') {
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          utf8Text: content,
          showNativeToast,
        });
        return Boolean(res?.saved);
      }
      if (blob) {
        const dataUrl = await blobToDataUrl(blob);
        const res = await FileSaver.saveFile({
          filename,
          mimeType: blob.type || mimeType,
          dataUrlOrBase64: dataUrl,
          showNativeToast,
        });
        return Boolean(res?.saved);
      }
      return false;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined' || typeof URL === 'undefined') return false;
  const targetBlob = blob ?? (typeof content === 'string' ? new Blob([content], { type: mimeType }) : null);
  if (!targetBlob) return false;
  const url = URL.createObjectURL(targetBlob);
  const ok = triggerWebAnchorDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return ok;
}

/**
 * Saves a remote HTTP(S), data:, or blob: media/attachment URL cleanly on Android & Web.
 */
export async function saveMediaUrlFile(params: {
  url: string;
  filename: string;
  mimeType?: string;
  showNativeToast?: boolean;
}): Promise<boolean> {
  const { url, filename, mimeType, showNativeToast = true } = params;
  if (!url) return false;

  if (isAndroidNativeApp()) {
    try {
      if (url.startsWith('data:')) {
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          dataUrlOrBase64: url,
          showNativeToast,
        });
        return Boolean(res?.saved);
      }
      if (url.startsWith('blob:')) {
        const dataUrl = await resolveBlobUrlToDataUrl(url);
        const res = await FileSaver.saveFile({
          filename,
          mimeType,
          dataUrlOrBase64: dataUrl,
          showNativeToast,
        });
        return Boolean(res?.saved);
      }
      const res = await FileSaver.saveFile({
        filename,
        mimeType,
        remoteUrl: url,
        showNativeToast,
      });
      return Boolean(res?.saved);
    } catch {
      return false;
    }
  }

  return triggerWebAnchorDownload(url, filename);
}

/**
 * Opens the native Android Share Sheet (FileProvider URI) for a data URL image/file.
 */
export async function shareDataUrlNative(params: {
  dataUrl: string;
  filename: string;
  mimeType?: string;
  title?: string;
  text?: string;
}): Promise<boolean> {
  if (!params.dataUrl || !isAndroidNativeApp()) return false;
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
