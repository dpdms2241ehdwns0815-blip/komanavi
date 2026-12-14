package jp.komanavi.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android file & PNG saver + FileProvider Share bridge.
 * Fixes silent <a download> / blob: / data: URL failures inside Capacitor Android WebView
 * by persisting images to Pictures/KomaNavi (MediaStore) and documents to Download/KomaNavi.
 */
@CapacitorPlugin(
    name = "FileSaver",
    permissions = {
        @Permission(
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE },
            alias = "legacyWrite"
        )
    }
)
public class FileSaverPlugin extends Plugin {

    private static final int MAX_REMOTE_BYTES = 50 * 1024 * 1024; // 50 MB
    private static final ExecutorService IO_EXECUTOR = Executors.newFixedThreadPool(2);

    public static final class SaveResult {
        public final String uri;
        public final String displayPath;
        public final String filename;

        SaveResult(String uri, String displayPath, String filename) {
            this.uri = uri;
            this.displayPath = displayPath;
            this.filename = filename;
        }
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            boolean granted =
                ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
            if (!granted && getPermissionState("legacyWrite") != PermissionState.GRANTED) {
                requestPermissionForAlias("legacyWrite", call, "handleLegacyWritePermission");
                return;
            }
        }
        executeSaveFile(call);
    }

    @PermissionCallback
    private void handleLegacyWritePermission(PluginCall call) {
        if (getPermissionState("legacyWrite") == PermissionState.GRANTED) {
            executeSaveFile(call);
        } else {
            // Fallback to native Share / document picker when user declines legacy API<=28 write permission
            executeShareFallback(call);
        }
    }

    private void executeSaveFile(PluginCall call) {
        final String rawFilename = call.getString("filename", "komanavi-file");
        final String rawMime = call.getString("mimeType", "");
        final String dataUrlOrBase64 = call.getString("dataUrlOrBase64", null);
        final String utf8Text = call.getString("utf8Text", null);
        final String remoteUrl = call.getString("remoteUrl", null);
        final boolean showNativeToast = Boolean.TRUE.equals(call.getBoolean("showNativeToast", true));
        final Context appContext = getContext().getApplicationContext();

        IO_EXECUTOR.execute(() -> {
            try {
                ResolvedPayload payload = resolvePayload(rawFilename, rawMime, dataUrlOrBase64, utf8Text, remoteUrl);
                if (payload == null || payload.bytes.length == 0) {
                    call.reject("保存するファイルデータを読み込めませんでした。");
                    return;
                }
                SaveResult saved = writeBytesToPublicStorage(appContext, payload.filename, payload.mimeType, payload.bytes);
                if (showNativeToast) {
                    showUiToast(getActivity(), appContext, "保存しました: " + saved.displayPath);
                }
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("uri", saved.uri);
                ret.put("displayPath", saved.displayPath);
                ret.put("filename", saved.filename);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("ファイル保存に失敗しました: " + (e.getMessage() != null ? e.getMessage() : "unknown error"), e);
            }
        });
    }

    private void executeShareFallback(PluginCall call) {
        call.setKeepAlive(false);
        shareFile(call);
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        final String rawFilename = call.getString("filename", "komanavi-share.png");
        final String rawMime = call.getString("mimeType", "");
        final String dataUrlOrBase64 = call.getString("dataUrlOrBase64", null);
        final String utf8Text = call.getString("utf8Text", null);
        final String remoteUrl = call.getString("remoteUrl", null);
        final String title = call.getString("title", "コマナビ");
        final String text = call.getString("text", "");
        final Context appContext = getContext().getApplicationContext();

        IO_EXECUTOR.execute(() -> {
            try {
                ResolvedPayload payload = resolvePayload(rawFilename, rawMime, dataUrlOrBase64, utf8Text, remoteUrl);
                if (payload == null || payload.bytes.length == 0) {
                    call.reject("共有するファイルを準備できませんでした。");
                    return;
                }
                File shareDir = new File(appContext.getCacheDir(), "shared");
                if (!shareDir.exists() && !shareDir.mkdirs()) {
                    call.reject("一時共有ディレクトリを作成できませんでした。");
                    return;
                }
                File target = new File(shareDir, payload.filename);
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(payload.bytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                    appContext,
                    appContext.getPackageName() + ".fileprovider",
                    target
                );

                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType(payload.mimeType);
                sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                if (!TextUtils.isEmpty(title)) {
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                }
                if (!TextUtils.isEmpty(text)) {
                    sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                }
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(sendIntent, !TextUtils.isEmpty(title) ? title : "共有");
                Activity activity = getActivity();
                if (activity != null) {
                    activity.runOnUiThread(() -> {
                        try {
                            activity.startActivity(chooser);
                            JSObject ret = new JSObject();
                            ret.put("shared", true);
                            ret.put("filename", payload.filename);
                            call.resolve(ret);
                        } catch (Exception ex) {
                            call.reject("共有シートを開けませんでした。", ex);
                        }
                    });
                } else {
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    appContext.startActivity(chooser);
                    JSObject ret = new JSObject();
                    ret.put("shared", true);
                    ret.put("filename", payload.filename);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("ファイル共有に失敗しました: " + (e.getMessage() != null ? e.getMessage() : "unknown error"), e);
            }
        });
    }

    /**
     * Helper invoked from MainActivity WebView DownloadListener for data: URLs.
     */
    public static void saveDataUrlFromWebView(Activity activity, Context appContext, String dataUrl, String filename, String mimeType) {
        IO_EXECUTOR.execute(() -> {
            try {
                ResolvedPayload payload = resolvePayload(filename, mimeType, dataUrl, null, null);
                if (payload == null || payload.bytes.length == 0) {
                    showUiToast(activity, appContext, "ファイルを読み込めませんでした");
                    return;
                }
                SaveResult saved = writeBytesToPublicStorage(appContext, payload.filename, payload.mimeType, payload.bytes);
                showUiToast(activity, appContext, "保存しました: " + saved.displayPath);
            } catch (Exception ignored) {
                showUiToast(activity, appContext, "ファイルの保存に失敗しました");
            }
        });
    }

    private static void showUiToast(Activity activity, Context appContext, String message) {
        if (activity != null) {
            activity.runOnUiThread(() -> Toast.makeText(appContext, message, Toast.LENGTH_SHORT).show());
        }
    }

    private static final class ResolvedPayload {
        final String filename;
        final String mimeType;
        final byte[] bytes;

        ResolvedPayload(String filename, String mimeType, byte[] bytes) {
            this.filename = filename;
            this.mimeType = mimeType;
            this.bytes = bytes;
        }
    }

    private static ResolvedPayload resolvePayload(
        String rawFilename,
        String rawMime,
        String dataUrlOrBase64,
        String utf8Text,
        String remoteUrl
    ) throws Exception {
        String detectedMime = rawMime != null ? rawMime.trim() : "";
        byte[] bytes = null;

        if (!TextUtils.isEmpty(dataUrlOrBase64)) {
            String trimmed = dataUrlOrBase64.trim();
            if (trimmed.startsWith("data:")) {
                int commaIdx = trimmed.indexOf(',');
                if (commaIdx <= 0) return null;
                String header = trimmed.substring(5, commaIdx);
                String body = trimmed.substring(commaIdx + 1);
                boolean isBase64 = header.contains(";base64");
                String headerMime = header.split(";")[0].trim();
                if (TextUtils.isEmpty(detectedMime) && !TextUtils.isEmpty(headerMime)) {
                    detectedMime = headerMime;
                }
                if (isBase64) {
                    bytes = Base64.decode(body.replaceAll("\\s+", ""), Base64.DEFAULT);
                } else {
                    bytes = Uri.decode(body).getBytes(StandardCharsets.UTF_8);
                }
            } else {
                bytes = Base64.decode(trimmed.replaceAll("\\s+", ""), Base64.DEFAULT);
            }
        } else if (utf8Text != null) {
            bytes = utf8Text.getBytes(StandardCharsets.UTF_8);
            if (TextUtils.isEmpty(detectedMime)) {
                detectedMime = "text/plain;charset=utf-8";
            }
        } else if (!TextUtils.isEmpty(remoteUrl) && (remoteUrl.startsWith("https://") || remoteUrl.startsWith("http://"))) {
            HttpURLConnection conn = (HttpURLConnection) new URL(remoteUrl).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setInstanceFollowRedirects(true);
            try {
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("HTTP " + code);
                }
                String serverMime = conn.getContentType();
                if (TextUtils.isEmpty(detectedMime) && !TextUtils.isEmpty(serverMime)) {
                    detectedMime = serverMime.split(";")[0].trim();
                }
                try (InputStream is = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192];
                    int total = 0;
                    int read;
                    while ((read = is.read(buf)) != -1) {
                        total += read;
                        if (total > MAX_REMOTE_BYTES) {
                            throw new IllegalStateException("File too large");
                        }
                        out.write(buf, 0, read);
                    }
                    bytes = out.toByteArray();
                }
            } finally {
                conn.disconnect();
            }
        }

        if (bytes == null || bytes.length == 0) return null;
        String cleanMime = inferMimeType(rawFilename, detectedMime);
        String cleanName = ensureExtension(sanitizeFilename(rawFilename), cleanMime);
        return new ResolvedPayload(cleanName, cleanMime, bytes);
    }

    private static String sanitizeFilename(String raw) {
        String base = TextUtils.isEmpty(raw) ? "komanavi-file" : raw.trim();
        base = base.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", "_");
        if (base.isEmpty() || ".".equals(base) || "..".equals(base)) {
            base = "komanavi-file";
        }
        return base.length() > 120 ? base.substring(0, 120) : base;
    }

    private static String inferMimeType(String filename, String rawMime) {
        if (!TextUtils.isEmpty(rawMime)) {
            String clean = rawMime.split(";")[0].trim().toLowerCase(Locale.ROOT);
            if (!"application/octet-stream".equals(clean)) return clean;
        }
        String lower = filename != null ? filename.toLowerCase(Locale.ROOT) : "";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".ics")) return "text/calendar";
        if (lower.endsWith(".csv")) return "text/csv";
        if (lower.endsWith(".txt")) return "text/plain";
        return !TextUtils.isEmpty(rawMime) ? rawMime.split(";")[0].trim() : "application/octet-stream";
    }

    private static String ensureExtension(String filename, String mimeType) {
        if (filename.contains(".")) return filename;
        String m = mimeType.toLowerCase(Locale.ROOT);
        if ("image/png".equals(m)) return filename + ".png";
        if ("image/jpeg".equals(m)) return filename + ".jpg";
        if ("image/webp".equals(m)) return filename + ".webp";
        if ("video/mp4".equals(m)) return filename + ".mp4";
        if ("application/pdf".equals(m)) return filename + ".pdf";
        if ("application/json".equals(m)) return filename + ".json";
        if ("text/calendar".equals(m)) return filename + ".ics";
        if ("text/csv".equals(m)) return filename + ".csv";
        return filename;
    }

    public static SaveResult writeBytesToPublicStorage(
        Context context,
        String filename,
        String mimeType,
        byte[] bytes
    ) throws Exception {
        String lowerMime = mimeType.toLowerCase(Locale.ROOT);
        boolean isImage = lowerMime.startsWith("image/");
        boolean isVideo = lowerMime.startsWith("video/");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = context.getContentResolver();
            Uri collection;
            String relativeDir;
            String folderLabel;

            if (isImage) {
                collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relativeDir = Environment.DIRECTORY_PICTURES + "/KomaNavi";
                folderLabel = "Pictures/KomaNavi";
            } else if (isVideo) {
                collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relativeDir = Environment.DIRECTORY_MOVIES + "/KomaNavi";
                folderLabel = "Movies/KomaNavi";
            } else {
                collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relativeDir = Environment.DIRECTORY_DOWNLOADS + "/KomaNavi";
                folderLabel = "Download/KomaNavi";
            }

            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri itemUri = resolver.insert(collection, values);
            if (itemUri == null) {
                throw new IllegalStateException("MediaStore insert returned null");
            }

            try {
                try (OutputStream os = resolver.openOutputStream(itemUri)) {
                    if (os == null) throw new IllegalStateException("Cannot open MediaStore output stream");
                    os.write(bytes);
                    os.flush();
                }
                ContentValues clearPending = new ContentValues();
                clearPending.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, clearPending, null, null);
                return new SaveResult(itemUri.toString(), folderLabel + "/" + filename, filename);
            } catch (Exception err) {
                resolver.delete(itemUri, null, null);
                throw err;
            }
        }

        // Legacy API 22..28 path
        String legacyType = isImage
            ? Environment.DIRECTORY_PICTURES
            : (isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_DOWNLOADS);
        File baseDir = Environment.getExternalStoragePublicDirectory(legacyType);
        File targetDir = new File(baseDir, "KomaNavi");
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw new IllegalStateException("Cannot create destination directory");
        }
        File targetFile = resolveUniqueFile(targetDir, filename);
        try (FileOutputStream fos = new FileOutputStream(targetFile, false)) {
            fos.write(bytes);
            fos.flush();
        }
        MediaScannerConnection.scanFile(context, new String[] { targetFile.getAbsolutePath() }, new String[] { mimeType }, null);
        return new SaveResult(Uri.fromFile(targetFile).toString(), targetDir.getName() + "/" + targetFile.getName(), targetFile.getName());
    }

    private static File resolveUniqueFile(File dir, String filename) {
        File candidate = new File(dir, filename);
        if (!candidate.exists()) return candidate;
        int dot = filename.lastIndexOf('.');
        String stem = dot > 0 ? filename.substring(0, dot) : filename;
        String ext = dot > 0 ? filename.substring(dot) : "";
        for (int i = 1; i < 100; i++) {
            File alt = new File(dir, stem + "-" + i + ext);
            if (!alt.exists()) return alt;
        }
        return new File(dir, stem + "-" + System.currentTimeMillis() + ext);
    }
}
