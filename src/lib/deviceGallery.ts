import { Capacitor, registerPlugin } from '@capacitor/core';

export interface DeviceGalleryPhotoItem {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  modifiedMs: number;
  previewUrl: string;
  source: 'android_media' | 'pc_folder' | 'recent_cache';
  nativeUri?: string;
  webFile?: File;
}

interface NativeGalleryRow {
  id: string;
  uri: string;
  fileName: string;
  mimeType: string;
  size: number;
  modifiedMs: number;
  previewUrl: string;
}

interface DeviceGalleryPluginInterface {
  getRecentPhotos(opts?: { limit?: number }): Promise<{
    ok: boolean;
    permissionRequired?: boolean;
    photos?: NativeGalleryRow[];
  }>;
  readPhotoFile(opts: { uri: string }): Promise<{
    ok: boolean;
    mimeType: string;
    dataUrl: string;
  }>;
}

const DeviceGallery = registerPlugin<DeviceGalleryPluginInterface>('DeviceGallery');
const AppPermissions = registerPlugin<{
  requestPermission(opts: { permission: string }): Promise<{ storage?: string }>;
}>('AppPermissions');

interface DirectoryHandleLike {
  name: string;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  entries?: () => AsyncIterable<[string, FileSystemHandleLike]>;
}

interface FileSystemHandleLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
}

const DB_NAME = 'komanavi_device_gallery_v1';
const STORE_HANDLES = 'handles';
const STORE_CACHED = 'cached_photos';
const DIR_HANDLE_KEY = 'pc_gallery_dir';
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

function openGalleryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_HANDLES)) {
          db.createObjectStore(STORE_HANDLES);
        }
        if (!db.objectStoreNames.contains(STORE_CACHED)) {
          db.createObjectStore(STORE_CACHED, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openGalleryDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(storeName: string, val: unknown, key?: string): Promise<void> {
  const db = await openGalleryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (key !== undefined) store.put(val, key);
      else store.put(val);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function supportsPcGalleryDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    !Capacitor.isNativePlatform() &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

interface CachedBlobRow {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  modifiedMs: number;
  blob: Blob;
}

export async function cacheDeviceGalleryFile(file: File): Promise<void> {
  if (!file || !file.type.startsWith('image/')) return;
  const id = `cache_${file.name}_${file.size}_${file.lastModified}`;
  await idbPut(STORE_CACHED, {
    id,
    fileName: file.name,
    mimeType: file.type || 'image/jpeg',
    size: file.size,
    modifiedMs: file.lastModified || Date.now(),
    blob: file,
  } satisfies CachedBlobRow);
}

async function readCachedGalleryPhotos(limit = 30): Promise<DeviceGalleryPhotoItem[]> {
  const db = await openGalleryDb();
  if (!db) return [];
  const rows = await new Promise<CachedBlobRow[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHED, 'readonly');
      const req = tx.objectStore(STORE_CACHED).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as CachedBlobRow[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  return rows
    .sort((a, b) => (b.modifiedMs || 0) - (a.modifiedMs || 0))
    .slice(0, limit)
    .map((r) => {
      const webFile = new File([r.blob], r.fileName, {
        type: r.mimeType || 'image/jpeg',
        lastModified: r.modifiedMs || Date.now(),
      });
      return {
        id: r.id,
        fileName: r.fileName,
        mimeType: r.mimeType || 'image/jpeg',
        size: r.size,
        modifiedMs: r.modifiedMs || Date.now(),
        previewUrl: URL.createObjectURL(r.blob),
        source: 'recent_cache' as const,
        webFile,
      };
    });
}

async function readPcDirectoryPhotos(dir: DirectoryHandleLike, limit = 60): Promise<DeviceGalleryPhotoItem[]> {
  if (!dir.entries) return [];
  const files: File[] = [];
  try {
    for await (const [, handle] of dir.entries()) {
      if (handle.kind === 'file' && IMAGE_EXT_RE.test(handle.name) && handle.getFile) {
        const f = await handle.getFile().catch(() => null);
        if (f && f.size > 0) files.push(f);
      }
      if (files.length >= limit * 2) break;
    }
  } catch {
    return [];
  }
  return files
    .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
    .slice(0, limit)
    .map((file) => ({
      id: `pc_${file.name}_${file.size}_${file.lastModified}`,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      modifiedMs: file.lastModified || Date.now(),
      previewUrl: URL.createObjectURL(file),
      source: 'pc_folder' as const,
      webFile: file,
    }));
}

export async function connectPcGalleryFolder(): Promise<{
  ok: boolean;
  photos: DeviceGalleryPhotoItem[];
  folderName?: string;
}> {
  if (!supportsPcGalleryDirectoryPicker()) {
    return { ok: false, photos: [] };
  }
  try {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { id?: string; mode?: 'read'; startIn?: string }) => Promise<DirectoryHandleLike>;
    }).showDirectoryPicker;
    const dir = await picker({ id: 'komanavi-gallery', mode: 'read', startIn: 'downloads' });
    const perm = dir.requestPermission ? await dir.requestPermission({ mode: 'read' }) : 'granted';
    if (perm !== 'granted') return { ok: false, photos: [] };
    await idbPut(STORE_HANDLES, dir, DIR_HANDLE_KEY);
    const photos = await readPcDirectoryPhotos(dir, 60);
    return { ok: true, photos, folderName: dir.name };
  } catch {
    return { ok: false, photos: [] };
  }
}

export async function loadDeviceGalleryPhotos(limit = 60): Promise<{
  photos: DeviceGalleryPhotoItem[];
  hasFolderAccess: boolean;
  supportsPcPicker: boolean;
  permissionRequired: boolean;
}> {
  if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('DeviceGallery')
  ) {
    try {
      let res = await DeviceGallery.getRecentPhotos({ limit });
      if (res.permissionRequired && Capacitor.isPluginAvailable('AppPermissions')) {
        await AppPermissions.requestPermission({ permission: 'storage' }).catch(() => undefined);
        res = await DeviceGallery.getRecentPhotos({ limit });
      }
      const items: DeviceGalleryPhotoItem[] = (res.photos ?? []).map((row) => ({
        id: `android_${row.id}`,
        fileName: row.fileName,
        mimeType: row.mimeType || 'image/jpeg',
        size: row.size || 0,
        modifiedMs: row.modifiedMs || Date.now(),
        previewUrl: row.previewUrl,
        source: 'android_media',
        nativeUri: row.uri,
      }));
      return {
        photos: items,
        hasFolderAccess: !res.permissionRequired,
        supportsPcPicker: false,
        permissionRequired: Boolean(res.permissionRequired),
      };
    } catch {
      // fall through cleanly to cached photos
    }
  }

  let folderPhotos: DeviceGalleryPhotoItem[] = [];
  let hasFolderAccess = false;
  const savedHandle = await idbGet<DirectoryHandleLike>(STORE_HANDLES, DIR_HANDLE_KEY);
  if (savedHandle) {
    try {
      const perm = savedHandle.queryPermission
        ? await savedHandle.queryPermission({ mode: 'read' })
        : 'granted';
      if (perm === 'granted') {
        hasFolderAccess = true;
        folderPhotos = await readPcDirectoryPhotos(savedHandle, limit);
      }
    } catch {
      hasFolderAccess = false;
    }
  }

  const cached = await readCachedGalleryPhotos(30);
  const seenNames = new Set(folderPhotos.map((p) => `${p.fileName}:${p.size}`));
  const merged = [
    ...folderPhotos,
    ...cached.filter((c) => !seenNames.has(`${c.fileName}:${c.size}`)),
  ].slice(0, limit);

  return {
    photos: merged,
    hasFolderAccess,
    supportsPcPicker: supportsPcGalleryDirectoryPicker(),
    permissionRequired: false,
  };
}

export async function resolveDeviceGalleryFile(item: DeviceGalleryPhotoItem): Promise<File | null> {
  if (item.webFile) return item.webFile;
  if (item.nativeUri && Capacitor.isPluginAvailable('DeviceGallery')) {
    try {
      const res = await DeviceGallery.readPhotoFile({ uri: item.nativeUri });
      if (res.ok && res.dataUrl) {
        const fetched = await fetch(res.dataUrl);
        const blob = await fetched.blob();
        return new File([blob], item.fileName || 'photo.jpg', {
          type: res.mimeType || item.mimeType || 'image/jpeg',
          lastModified: item.modifiedMs || Date.now(),
        });
      }
    } catch {
      return null;
    }
  }
  if (item.previewUrl) {
    try {
      const resp = await fetch(item.previewUrl);
      const blob = await resp.blob();
      return new File([blob], item.fileName || 'photo.jpg', {
        type: item.mimeType || blob.type || 'image/jpeg',
        lastModified: item.modifiedMs || Date.now(),
      });
    } catch {
      return null;
    }
  }
  return null;
}
