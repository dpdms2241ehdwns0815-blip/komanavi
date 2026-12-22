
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
  getRecentPhotos(opts?: { limit?: number; offset?: number }): Promise<{
    ok: boolean;
    permissionRequired?: boolean;
    partialAccess?: boolean;
    hasMore?: boolean;
    totalCount?: number;
    nextOffset?: number;
    photos?: NativeGalleryRow[];
  }>;
  readPhotoFile(opts: { uri: string }): Promise<{
    ok: boolean;
    mimeType: string;
    dataUrl: string;
  }>;
}

const DeviceGallery = registerPlugin<DeviceGalleryPluginInterface>('DeviceGallery');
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

let galleryDbPromise: Promise<IDBDatabase | null> | null = null;

function openGalleryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (galleryDbPromise) return galleryDbPromise;
  galleryDbPromise = new Promise((resolve) => {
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
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          galleryDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        galleryDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        galleryDbPromise = null;
        resolve(null);
      };
    } catch {
      galleryDbPromise = null;
      resolve(null);
    }
  });
  return galleryDbPromise;
}

/**
 * Closes any open `komanavi_device_gallery_v1` IndexedDB handle before logout/account-deletion
 * `indexedDB.deleteDatabase(...)` so database deletion never stalls in `onblocked`.
 */
export async function closeDeviceGalleryDb(): Promise<void> {
  const pending = galleryDbPromise;
  galleryDbPromise = null;
  if (!pending) return;
  try {
    const db = await pending;
    db?.close();
  } catch {
    // Ignore close errors during teardown
  }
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
  scope: string;
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  modifiedMs: number;
  blob: Blob;
}

const MAX_CACHED_GALLERY_PER_SCOPE = 40;

async function pruneCachedGalleryScope(scope: string): Promise<void> {
  const db = await openGalleryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHED, 'readwrite');
      const store = tx.objectStore(STORE_CACHED);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as CachedBlobRow[]) : [];
        const scoped = rows
          .filter((r) => r.scope === scope)
          .sort((a, b) => (b.modifiedMs || 0) - (a.modifiedMs || 0));
        if (scoped.length > MAX_CACHED_GALLERY_PER_SCOPE) {
          for (const stale of scoped.slice(MAX_CACHED_GALLERY_PER_SCOPE)) {
            store.delete(stale.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheDeviceGalleryFile(file: File, scope = 'local'): Promise<void> {
  if (!file || !file.type.startsWith('image/')) return;
  const id = `cache_${scope}_${file.name}_${file.size}_${file.lastModified}`;
  await idbPut(STORE_CACHED, {
    scope,
    id,
    fileName: file.name,
    mimeType: file.type || 'image/jpeg',
    size: file.size,
    modifiedMs: file.lastModified || Date.now(),
    blob: file,
  } satisfies CachedBlobRow);
  await pruneCachedGalleryScope(scope);
}

async function readCachedGalleryPhotos(limit: number, scope: string): Promise<DeviceGalleryPhotoItem[]> {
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
    .filter(row => row.scope === scope)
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

let cachedPcDirSnapshot: { dirName: string; fetchedAt: number; files: File[] } | null = null;
const PC_DIR_CACHE_TTL_MS = 30_000;

async function readPcDirectoryPhotosPage(
  dir: DirectoryHandleLike,
  limit = 36,
  offset = 0
): Promise<{ photos: DeviceGalleryPhotoItem[]; hasMore: boolean; totalCount: number; nextOffset: number }> {
  if (!dir.entries) return { photos: [], hasMore: false, totalCount: 0, nextOffset: offset };
  let sortedFiles: File[];
  if (
    offset > 0 &&
    cachedPcDirSnapshot &&
    cachedPcDirSnapshot.dirName === dir.name &&
    Date.now() - cachedPcDirSnapshot.fetchedAt < PC_DIR_CACHE_TTL_MS
  ) {
    sortedFiles = cachedPcDirSnapshot.files;
  } else {
    const files: File[] = [];
    try {
      for await (const [, handle] of dir.entries()) {
        if (handle.kind === 'file' && IMAGE_EXT_RE.test(handle.name) && handle.getFile) {
          const f = await handle.getFile().catch(() => null);
          if (f && f.size > 0) files.push(f);
        }
      }
    } catch {
      return { photos: [], hasMore: false, totalCount: 0, nextOffset: offset };
    }
    sortedFiles = files.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
    cachedPcDirSnapshot = { dirName: dir.name, fetchedAt: Date.now(), files: sortedFiles };
  }

  const totalCount = sortedFiles.length;
  const pageFiles = sortedFiles.slice(offset, offset + limit);
  const nextOffset = Math.min(totalCount, offset + pageFiles.length);
  return {
    photos: pageFiles.map((file) => ({
      id: `pc_${file.name}_${file.size}_${file.lastModified}`,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      modifiedMs: file.lastModified || Date.now(),
      previewUrl: URL.createObjectURL(file),
      source: 'pc_folder' as const,
      webFile: file,
    })),
    hasMore: nextOffset < totalCount,
    totalCount,
    nextOffset,
  };
}

export interface DeviceGalleryPageResult {
  photos: DeviceGalleryPhotoItem[];
  hasMore: boolean;
  totalCount: number;
  nextOffset: number;
  partialAccess: boolean;
  hasFolderAccess: boolean;
  supportsPcPicker: boolean;
  permissionRequired: boolean;
}

export async function loadDeviceGalleryPhotos(
  limit = 36,
  scope = 'local',
  offset = 0
): Promise<DeviceGalleryPageResult> {
  const safeOffset = Math.max(0, Math.floor(offset));
  const safeLimit = Math.max(1, Math.min(120, Math.floor(limit)));
  if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('DeviceGallery')
  ) {
    try {
      const res = await DeviceGallery.getRecentPhotos({ limit: safeLimit, offset: safeOffset });
      if (res.permissionRequired || (safeOffset === 0 && !res.photos?.length)) {
        const fallbackCached = safeOffset === 0 ? await readCachedGalleryPhotos(safeLimit, scope) : [];
        return {
          photos: fallbackCached,
          hasMore: false,
          totalCount: fallbackCached.length,
          nextOffset: fallbackCached.length,
          partialAccess: Boolean(res.partialAccess),
          hasFolderAccess: false,
          supportsPcPicker: false,
          permissionRequired: Boolean(res.permissionRequired),
        };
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
      const nextOffset =
        typeof res.nextOffset === 'number' && Number.isFinite(res.nextOffset)
          ? res.nextOffset
          : safeOffset + items.length;
      const totalCount =
        typeof res.totalCount === 'number' && Number.isFinite(res.totalCount)
          ? res.totalCount
          : nextOffset;
      const hasMore =
        typeof res.hasMore === 'boolean'
          ? res.hasMore
          : items.length >= safeLimit && nextOffset < totalCount;
      return {
        photos: items,
        hasMore,
        totalCount,
        nextOffset,
        partialAccess: Boolean(res.partialAccess),
        hasFolderAccess: !res.permissionRequired,
        supportsPcPicker: false,
        permissionRequired: Boolean(res.permissionRequired),
      };
    } catch {
      // fall through cleanly to cached photos
    }
  }

  let folderPhotos: DeviceGalleryPhotoItem[] = [];
  let folderHasMore = false;
  let folderTotalCount = 0;
  let folderNextOffset = safeOffset;
  let hasFolderAccess = false;
  const savedHandle = await idbGet<DirectoryHandleLike>(STORE_HANDLES, DIR_HANDLE_KEY);
  if (savedHandle) {
    try {
      const perm = savedHandle.queryPermission
        ? await savedHandle.queryPermission({ mode: 'read' })
        : 'granted';
      if (perm === 'granted') {
        hasFolderAccess = true;
        const page = await readPcDirectoryPhotosPage(savedHandle, safeLimit, safeOffset);
        folderPhotos = page.photos;
        folderHasMore = page.hasMore;
        folderTotalCount = page.totalCount;
        folderNextOffset = page.nextOffset;
      }
    } catch {
      hasFolderAccess = false;
    }
  }

  if (safeOffset > 0) {
    return {
      photos: folderPhotos,
      hasMore: folderHasMore,
      totalCount: folderTotalCount,
      nextOffset: folderNextOffset,
      partialAccess: false,
      hasFolderAccess,
      supportsPcPicker: supportsPcGalleryDirectoryPicker(),
      permissionRequired: false,
    };
  }

  const cached = await readCachedGalleryPhotos(30, scope);
  const seenNames = new Set(folderPhotos.map((p) => `${p.fileName}:${p.size}`));
  const uniqueCached: DeviceGalleryPhotoItem[] = [];
  for (const item of cached) {
    if (seenNames.has(`${item.fileName}:${item.size}`)) {
      if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
    } else {
      uniqueCached.push(item);
    }
  }
  const combined = [...folderPhotos, ...uniqueCached];
  const merged = combined.slice(0, safeLimit);
  for (const dropped of combined.slice(safeLimit)) {
    if (dropped.previewUrl.startsWith('blob:')) URL.revokeObjectURL(dropped.previewUrl);
  }

  return {
    photos: merged,
    hasMore: folderHasMore,
    totalCount: Math.max(folderTotalCount, merged.length),
    nextOffset: hasFolderAccess ? folderNextOffset : merged.length,
    partialAccess: false,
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
        const resolvedMime = res.mimeType || item.mimeType || 'image/jpeg';
        const resolvedName =
          resolvedMime === 'image/jpeg' && /\.(heic|heif|hif)$/i.test(item.fileName || '')
            ? (item.fileName || 'photo.jpg').replace(/\.[^.]+$/, '.jpg')
            : item.fileName || 'photo.jpg';
        return new File([blob], resolvedName, {
          type: resolvedMime,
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
