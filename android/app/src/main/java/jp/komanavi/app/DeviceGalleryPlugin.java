package jp.komanavi.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.LruCache;
import android.util.Size;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

@CapacitorPlugin(name = "DeviceGallery")
public class DeviceGalleryPlugin extends Plugin {
    private static final ExecutorService IO_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final int THUMB_THREADS = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors()));
    private static final ExecutorService THUMB_EXECUTOR = Executors.newFixedThreadPool(THUMB_THREADS);
    private static final int THUMB_CACHE_MAX_BYTES = 8 * 1024 * 1024;
    private static final LruCache<String, String> THUMB_CACHE = new LruCache<String, String>(THUMB_CACHE_MAX_BYTES) {
        @Override
        protected int sizeOf(String key, String value) {
            return value != null ? value.length() : 0;
        }
    };

    private static final class MediaRowMeta {
        final long mediaId;
        final Uri contentUri;
        final String fileName;
        final String mimeType;
        final long size;
        final long modifiedMs;

        MediaRowMeta(long mediaId, Uri contentUri, String fileName, String mimeType, long size, long modifiedMs) {
            this.mediaId = mediaId;
            this.contentUri = contentUri;
            this.fileName = fileName;
            this.mimeType = mimeType;
            this.size = size;
            this.modifiedMs = modifiedMs;
        }
    }

    private boolean isPartialMediaAccess() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return false;
        }
        boolean fullImages =
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_IMAGES) ==
            PackageManager.PERMISSION_GRANTED;
        boolean partialSelected =
            ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            ) == PackageManager.PERMISSION_GRANTED;
        return !fullImages && partialSelected;
    }

    private boolean hasMediaReadPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean images =
                ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_IMAGES) ==
                PackageManager.PERMISSION_GRANTED;
            boolean partial = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                ContextCompat.checkSelfPermission(
                    getContext(),
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
                ) == PackageManager.PERMISSION_GRANTED;
            return images || partial;
        }
        return (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE) ==
            PackageManager.PERMISSION_GRANTED
        );
    }

    @PluginMethod
    public void getRecentPhotos(PluginCall call) {
        if (!hasMediaReadPermission()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("permissionRequired", true);
            out.put("partialAccess", false);
            out.put("hasMore", false);
            out.put("totalCount", 0);
            out.put("nextOffset", 0);
            out.put("photos", new JSArray());
            call.resolve(out);
            return;
        }

        final int limit = Math.max(1, Math.min(120, call.getInt("limit", 36)));
        final int offset = Math.max(0, call.getInt("offset", 0));
        final boolean partialAccess = isPartialMediaAccess();
        IO_EXECUTOR.execute(() -> {
            JSArray items = new JSArray();
            int totalCount = 0;
            int nextOffset = offset;
            ContentResolver resolver = getContext().getContentResolver();
            String[] projection = new String[] {
                MediaStore.Images.Media._ID,
                MediaStore.Images.Media.DISPLAY_NAME,
                MediaStore.Images.Media.MIME_TYPE,
                MediaStore.Images.Media.SIZE,
                MediaStore.Images.Media.DATE_MODIFIED,
            };
            String sortOrder =
                MediaStore.Images.Media.DATE_ADDED + " DESC, " +
                MediaStore.Images.Media.DATE_MODIFIED + " DESC, " +
                MediaStore.Images.Media._ID + " DESC";
            String selection = MediaStore.Images.Media.SIZE + " > 0";
            try (Cursor cursor = resolver.query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )) {
                if (cursor != null) {
                    totalCount = cursor.getCount();
                    if (offset < totalCount) {
                        int idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                        int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
                        int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE);
                        int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE);
                        int dateCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_MODIFIED);

                        boolean positioned = offset == 0 ? cursor.moveToFirst() : cursor.moveToPosition(offset);
                        int cursorIndex = offset;

                        while (positioned && items.length() < limit) {
                            int remainingNeeded = limit - items.length();
                            List<MediaRowMeta> batch = new ArrayList<>(remainingNeeded);
                            while (positioned && batch.size() < remainingNeeded) {
                                long mediaId = cursor.getLong(idCol);
                                Uri contentUri = ContentUris.withAppendedId(
                                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                                    mediaId
                                );
                                String fileName = cursor.getString(nameCol);
                                String mimeType = cursor.getString(mimeCol);
                                long size = cursor.getLong(sizeCol);
                                long modifiedMs = cursor.getLong(dateCol) * 1000L;
                                batch.add(new MediaRowMeta(mediaId, contentUri, fileName, mimeType, size, modifiedMs));
                                cursorIndex += 1;
                                positioned = cursor.moveToNext();
                            }

                            List<Future<String>> thumbFutures = new ArrayList<>(batch.size());
                            for (MediaRowMeta meta : batch) {
                                String cacheKey = meta.mediaId + ":" + meta.modifiedMs;
                                String cached = THUMB_CACHE.get(cacheKey);
                                if (cached != null) {
                                    thumbFutures.add(null);
                                } else {
                                    thumbFutures.add(THUMB_EXECUTOR.submit(() -> {
                                        String encoded = encodeThumbnailDataUrl(resolver, meta.mediaId, meta.contentUri);
                                        if (encoded != null) {
                                            THUMB_CACHE.put(cacheKey, encoded);
                                        }
                                        return encoded;
                                    }));
                                }
                            }

                            for (int i = 0; i < batch.size(); i += 1) {
                                MediaRowMeta meta = batch.get(i);
                                String cacheKey = meta.mediaId + ":" + meta.modifiedMs;
                                String thumbDataUrl = THUMB_CACHE.get(cacheKey);
                                Future<String> future = thumbFutures.get(i);
                                if (future != null) {
                                    try {
                                        thumbDataUrl = future.get();
                                    } catch (Exception ignored) {
                                        thumbDataUrl = null;
                                    }
                                }
                                if (thumbDataUrl == null) continue;

                                JSObject row = new JSObject();
                                row.put("id", String.valueOf(meta.mediaId));
                                row.put("uri", meta.contentUri.toString());
                                row.put("fileName", meta.fileName != null ? meta.fileName : "photo_" + meta.mediaId + ".jpg");
                                row.put("mimeType", meta.mimeType != null ? meta.mimeType : "image/jpeg");
                                row.put("size", meta.size);
                                row.put("modifiedMs", meta.modifiedMs);
                                row.put("previewUrl", thumbDataUrl);
                                items.put(row);
                            }
                        }
                        nextOffset = cursorIndex;
                    }
                }
            } catch (Exception ignored) {
                // Return partial list safely
            }

            boolean hasMore = nextOffset < totalCount;
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("permissionRequired", false);
            res.put("partialAccess", partialAccess);
            res.put("hasMore", hasMore);
            res.put("totalCount", totalCount);
            res.put("nextOffset", nextOffset);
            res.put("photos", items);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void readPhotoFile(PluginCall call) {
        String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("uri is required");
            return;
        }
        IO_EXECUTOR.execute(() -> {
            try {
                Uri uri = Uri.parse(uriStr);
                ContentResolver resolver = getContext().getContentResolver();
                String mimeType = resolver.getType(uri);
                if (mimeType == null || mimeType.isEmpty()) mimeType = "image/jpeg";
                String lowerMime = mimeType.toLowerCase();
                String lowerPath = uri.toString().toLowerCase();
                boolean isHeicLike =
                    lowerMime.contains("heic") ||
                    lowerMime.contains("heif") ||
                    lowerPath.endsWith(".heic") ||
                    lowerPath.endsWith(".heif");
                if (isHeicLike && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try {
                        ImageDecoder.Source src = ImageDecoder.createSource(resolver, uri);
                        Bitmap decoded = ImageDecoder.decodeBitmap(src, (decoder, info, source) -> {
                            int w = info.getSize().getWidth();
                            int h = info.getSize().getHeight();
                            int maxSide = Math.max(w, h);
                            if (maxSide > 2560 && maxSide > 0) {
                                float scale = 2560f / (float) maxSide;
                                decoder.setTargetSize(
                                    Math.max(1, Math.round(w * scale)),
                                    Math.max(1, Math.round(h * scale))
                                );
                            }
                            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                        });
                        ByteArrayOutputStream jpegOut = new ByteArrayOutputStream();
                        decoded.compress(Bitmap.CompressFormat.JPEG, 92, jpegOut);
                        decoded.recycle();
                        String b64 = Base64.encodeToString(jpegOut.toByteArray(), Base64.NO_WRAP);
                        JSObject res = new JSObject();
                        res.put("ok", true);
                        res.put("mimeType", "image/jpeg");
                        res.put("dataUrl", "data:image/jpeg;base64," + b64);
                        call.resolve(res);
                        return;
                    } catch (Exception ignored) {
                        // Fall back to raw bytes + JS heic2any conversion if hardware ImageDecoder fails
                    }
                }
                try (InputStream in = resolver.openInputStream(uri)) {
                    if (in == null) {
                        call.reject("Unable to read image stream");
                        return;
                    }
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n;
                    int total = 0;
                    final int maxBytes = 24 * 1024 * 1024;
                    while ((n = in.read(buf)) > 0 && total < maxBytes) {
                        out.write(buf, 0, n);
                        total += n;
                    }
                    String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                    JSObject res = new JSObject();
                    res.put("ok", true);
                    res.put("mimeType", mimeType);
                    res.put("dataUrl", "data:" + mimeType + ";base64," + b64);
                    call.resolve(res);
                }
            } catch (Exception err) {
                call.reject(err.getMessage() != null ? err.getMessage() : "read error");
            }
        });
    }

    private String encodeThumbnailDataUrl(ContentResolver resolver, long mediaId, Uri contentUri) {
        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    bmp = resolver.loadThumbnail(contentUri, new Size(512, 512), null);
                } catch (Exception ignored) {
                    bmp = null;
                }
            }
            if (bmp == null) {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream probe = resolver.openInputStream(contentUri)) {
                    if (probe != null) BitmapFactory.decodeStream(probe, null, bounds);
                }
                int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                int sample = 1;
                while (maxDim / sample > 512) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = Math.max(1, sample);
                try (InputStream imgStream = resolver.openInputStream(contentUri)) {
                    if (imgStream != null) bmp = BitmapFactory.decodeStream(imgStream, null, opts);
                }
            }
            if (bmp == null && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                bmp = MediaStore.Images.Thumbnails.getThumbnail(
                    resolver,
                    mediaId,
                    MediaStore.Images.Thumbnails.MINI_KIND,
                    null
                );
            }
            if (bmp == null) return null;
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 85, baos);
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (bmp != null && !bmp.isRecycled()) {
                bmp.recycle();
            }
        }
    }
}
