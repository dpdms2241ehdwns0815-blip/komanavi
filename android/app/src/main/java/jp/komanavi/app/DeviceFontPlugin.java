package jp.komanavi.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.fonts.Font;
import android.graphics.text.PositionedGlyphs;
import android.graphics.text.TextRunShaper;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.widget.TextView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Collections;
import java.util.Set;
import java.util.HashSet;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Resolves the smartphone's active OS / OEM UI fonts (including Samsung One UI & FlipFont
 * asset/buffer-backed fonts) via Android TextRunShaper (API 31+) and Settings/FlipFont fallback,
 * extracting standalone TTF/OTF binaries (unwrapping TTC collections when needed) into app storage
 * for Capacitor WebView `_capacitor_file_` (and fallback data-URL) serving.
 */
@CapacitorPlugin(name = "DeviceFont")
public class DeviceFontPlugin extends Plugin {
    private static final long MAX_FONT_BYTES = 24L * 1024L * 1024L;
    private static final long MAX_DATA_URL_BYTES = 8L * 1024L * 1024L;
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private static final String[] SAMSUNG_FLIPFONT_PACKAGES = new String[] {
        "com.monotype.android.font.samsungone",
        "com.monotype.android.font.samsungsans",
        "com.monotype.android.font.foundation",
        "com.monotype.android.font.chococooky",
        "com.monotype.android.font.cooljazz",
        "com.monotype.android.font.rosemary",
        "com.monotype.android.font.gothicbold",
        "com.monotype.android.font.applemint",
        "com.monotype.android.font.tinkerbell",
        "com.monotype.android.font.nanumsquare",
        "com.monotype.android.font.bareundotum",
        "com.monotype.android.font.samsungneogothic",
        "com.monotype.android.font.nanummyeongjo",
        "com.monotype.android.font.myeongjo",
        "com.monotype.android.font.myungjo",
        "com.monotype.android.font.maruburi",
        "com.monotype.android.font.ridibatang",
        "com.monotype.android.font.serif",
        "com.monotype.android.font.mincho",
    };

    private static final class ResolvedFont {
        final String stableKey;
        final String ext;
        final byte[] bytes;

        ResolvedFont(String stableKey, String ext, byte[] bytes) {
            this.stableKey = stableKey;
            this.ext = ext;
            this.bytes = bytes;
        }
    }

    private static final class TypefacePair {
        final Typeface uiRegular;
        final Typeface uiBold;

        TypefacePair(Typeface uiRegular, Typeface uiBold) {
            this.uiRegular = uiRegular;
            this.uiBold = uiBold;
        }
    }

    @PluginMethod
    public void getDeviceFontInfo(PluginCall call) {
        final Context appContext = getContext().getApplicationContext();
        final TypefacePair uiPair = captureUiTypefaces();
        EXECUTOR.execute(() -> {
            try {
                JSObject result = buildDeviceFontPayload(appContext, uiPair);
                call.resolve(result);
            } catch (Exception e) {
                JSObject fallback = new JSObject();
                fallback.put("ok", false);
                fallback.put("available", false);
                fallback.put("source", "none");
                fallback.put("flipFontName", "");
                fallback.put("sansLoc", "");
                fallback.put("resolvedPath", "");
                fallback.put("reason", "probe_exception");
                call.resolve(fallback);
            }
        });
    }

    @PluginMethod
    public void getDeviceFontDataUrl(PluginCall call) {
        final String requestedPath = call.getString("path");
        final Context appContext = getContext().getApplicationContext();
        if (requestedPath == null || requestedPath.isEmpty()) {
            call.reject("Missing font path");
            return;
        }
        EXECUTOR.execute(() -> {
            try {
                File cacheDir = new File(appContext.getCacheDir(), "device-font").getCanonicalFile();
                String rawPath = requestedPath.startsWith("file://")
                    ? android.net.Uri.parse(requestedPath).getPath()
                    : requestedPath;
                File target = new File(rawPath).getCanonicalFile();
                String cachePrefix = cacheDir.getPath() + File.separator;
                if (!target.getPath().startsWith(cachePrefix) || !target.isFile() || !target.canRead()) {
                    call.reject("Invalid font path");
                    return;
                }
                long len = target.length();
                if (len <= 0 || len > MAX_DATA_URL_BYTES) {
                    call.reject("Font exceeds data URL limit");
                    return;
                }
                byte[] bytes = readAllBytes(new FileInputStream(target), (int) len);
                String lower = target.getName().toLowerCase(Locale.ROOT);
                String mime = lower.endsWith(".otf")
                    ? "font/otf"
                    : lower.endsWith(".woff2")
                      ? "font/woff2"
                      : lower.endsWith(".woff")
                        ? "font/woff"
                        : "font/ttf";
                String encoded = Base64.encodeToString(bytes, Base64.NO_WRAP);
                JSObject out = new JSObject();
                out.put("dataUrl", "data:" + mime + ";base64," + encoded);
                call.resolve(out);
            } catch (Exception e) {
                call.reject("Unable to read staged font");
            }
        });
    }

    private TypefacePair captureUiTypefaces() {
        Activity activity = getActivity();
        final Context probeContext = activity != null ? activity : getContext();
        if (probeContext == null) {
            return new TypefacePair(null, null);
        }
        final Typeface[] holder = new Typeface[2];
        if (Looper.myLooper() == Looper.getMainLooper()) {
            try {
                TextView tv = new TextView(probeContext);
                holder[0] = tv.getTypeface();
                holder[1] = holder[0] != null ? Typeface.create(holder[0], Typeface.BOLD) : null;
            } catch (Throwable ignored) {}
            return new TypefacePair(holder[0], holder[1]);
        }

        final CountDownLatch latch = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                TextView tv = new TextView(probeContext);
                holder[0] = tv.getTypeface();
                holder[1] = holder[0] != null ? Typeface.create(holder[0], Typeface.BOLD) : null;
            } catch (Throwable ignored) {
                // Keep null fallback
            } finally {
                latch.countDown();
            }
        });
        try {
            latch.await(600, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return new TypefacePair(holder[0], holder[1]);
    }

    private static JSObject buildDeviceFontPayload(Context context, TypefacePair uiPair) {
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("sdkInt", Build.VERSION.SDK_INT);

        ContentResolver cr = context.getContentResolver();
        String flipName = readFirstNonEmptySetting(cr, new String[] {
            "flip_font_fontname", "sans_font", "Font_Style", "theme_font_type", "font_name"
        });
        File sansLoc = new File("/data/app_fonts/0/sans.loc");
        String sansLocValue = readFirstLine(sansLoc);
        ResolvedFont activeFont = resolveSansLocFont(context, sansLocValue);
        String source = activeFont == null ? "" : "sans.loc";
        if (activeFont == null && flipName != null && !isDefaultFontName(flipName)) {
            activeFont = resolveFlipFontPackage(context, flipName);
            if (activeFont != null) source = "flipfont_package";
        }

        List<Typeface> regularTypefaces = buildCandidateTypefaces(uiPair != null ? uiPair.uiRegular : null, false);
        List<Typeface> boldTypefaces = buildCandidateTypefaces(uiPair != null ? uiPair.uiBold : null, true);

        ResolvedFont jpRegularSrc = null;
        ResolvedFont jpBoldSrc = null;
        ResolvedFont latinRegularSrc = null;
        ResolvedFont latinBoldSrc = null;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            String[] jpSamples = new String[] { "あ漢ア", "あいうえお", "가나다라마" };
            String[] latinSamples = new String[] { "Aa12" };

            jpRegularSrc = shapeFirstCustomFont(regularTypefaces, jpSamples);
            jpBoldSrc = shapeFirstCustomFont(boldTypefaces, jpSamples);
            latinRegularSrc = shapeFirstCustomFont(regularTypefaces, latinSamples);
            latinBoldSrc = shapeFirstCustomFont(boldTypefaces, latinSamples);
        }

        if (activeFont == null) {
            String debugFlipPath = readFirstNonEmptySetting(cr, new String[] { "flip_font_fontpath", "theme_font_path" });
            ResolvedFont flipFont = tryResolveSamsungFlipFont(context, debugFlipPath, flipName);
            if (flipFont != null) {
                activeFont = flipFont;
                source = "flipfont_legacy";
            }
        }
        if (activeFont != null) {
            if (jpRegularSrc == null) jpRegularSrc = activeFont;
            if (latinRegularSrc == null) latinRegularSrc = activeFont;
        }

        boolean sameJpAndLatinReg =
            jpRegularSrc != null &&
            latinRegularSrc != null &&
            jpRegularSrc.stableKey.equals(latinRegularSrc.stableKey);

        if (jpRegularSrc == null && latinRegularSrc != null) {
            jpRegularSrc = latinRegularSrc;
            sameJpAndLatinReg = true;
        }
        if (jpBoldSrc == null && latinBoldSrc != null && sameJpAndLatinReg) {
            jpBoldSrc = latinBoldSrc;
        }

        Map<String, String> stagedByKey = new HashMap<>();
        String resolvedPath = null;

        if (jpRegularSrc != null) {
            String staged = stageFontUnique(context, jpRegularSrc, "koma_dev_jp_reg", stagedByKey);
            if (staged != null) { out.put("jpRegularPath", staged); resolvedPath = staged; }
        }
        if (jpBoldSrc != null && (jpRegularSrc == null || !jpBoldSrc.stableKey.equals(jpRegularSrc.stableKey))) {
            String staged = stageFontUnique(context, jpBoldSrc, "koma_dev_jp_bold", stagedByKey);
            if (staged != null) out.put("jpBoldPath", staged);
        }
        if (latinRegularSrc != null && (jpRegularSrc == null || !latinRegularSrc.stableKey.equals(jpRegularSrc.stableKey))) {
            String staged = stageFontUnique(context, latinRegularSrc, "koma_dev_lat_reg", stagedByKey);
            if (staged != null) out.put("latinRegularPath", staged);
        }
        if (latinBoldSrc != null && (latinRegularSrc == null || !latinBoldSrc.stableKey.equals(latinRegularSrc.stableKey))) {
            if (jpBoldSrc == null || !latinBoldSrc.stableKey.equals(jpBoldSrc.stableKey) || !sameJpAndLatinReg) {
                String staged = stageFontUnique(context, latinBoldSrc, "koma_dev_lat_bold", stagedByKey);
                if (staged != null) out.put("latinBoldPath", staged);
            }
        }

        if (resolvedPath == null) {
            for (String key : new String[] { "latinRegularPath", "jpBoldPath", "latinBoldPath" }) {
                if (out.has(key)) { resolvedPath = out.optString(key); break; }
            }
        }
        boolean available = resolvedPath != null;
        out.put("available", available);
        out.put("source", source.isEmpty() ? (available ? "text_shaper" : "none") : source);
        if (flipName != null) out.put("flipFontName", flipName);
        out.put("sansLoc", sansLocValue == null ? "" : sansLocValue);
        if (resolvedPath != null) out.put("resolvedPath", resolvedPath);
        out.put("reason", available ? "font_resolved" : sansLoc.canRead() ? "no_matching_active_font" : "font_source_not_readable_or_default");

        return out;
    }

    private static String readFirstLine(File file) {
        if (file == null || !file.isFile() || !file.canRead()) return null;
        try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.FileReader(file))) {
            String line = reader.readLine();
            return line == null ? null : line.trim();
        } catch (IOException ignored) { return null; }
    }

    private static boolean isDefaultFontName(String value) {
        String n = normalizeFontToken(value);
        return n.isEmpty() || n.equals("default") || n.equals("기본글꼴") || n.equals("기본") || n.equals("デフォルト");
    }

    private static String normalizeFontToken(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    private static ResolvedFont resolveSansLocFont(Context context, String sansLocValue) {
        if (sansLocValue == null || sansLocValue.isEmpty()) return null;
        String candidate = sansLocValue;
        int split = Math.max(candidate.lastIndexOf('|'), candidate.lastIndexOf(','));
        if (split >= 0 && split + 1 < candidate.length()) candidate = candidate.substring(split + 1).trim();
        File file = new File(candidate);
        if (file.isFile() && file.canRead() && isFontFile(file.getName())) {
            try (InputStream in = new FileInputStream(file)) {
                return wrapFontBytesIfCustom(readAllBytes(in, (int) Math.min(file.length(), Integer.MAX_VALUE)), 0, file);
            } catch (Exception ignored) { }
        }
        String packageName = candidate.startsWith("com.") ? candidate : null;
        if (packageName != null) return resolvePackageFont(context, packageName, candidate);
        return null;
    }

    private static ResolvedFont resolveFlipFontPackage(Context context, String activeName) {
        String active = normalizeFontToken(activeName);
        PackageManager pm = context.getPackageManager();
        Set<String> packages = new HashSet<>(java.util.Arrays.asList(SAMSUNG_FLIPFONT_PACKAGES));
        try {
            for (ApplicationInfo app : pm.getInstalledApplications(0)) {
                if (app.packageName != null && app.packageName.startsWith("com.monotype.android.font.")) packages.add(app.packageName);
            }
        } catch (Throwable ignored) { }
        List<String> sorted = new ArrayList<>(packages);
        Collections.sort(sorted);
        List<String> matches = new ArrayList<>();
        for (String pkg : sorted) {
            String label = "";
            try { label = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))); } catch (Exception ignored) { }
            String token = normalizeFontToken(pkg.substring(pkg.lastIndexOf('.') + 1));
            if ((!active.isEmpty() && (token.contains(active) || active.contains(token))) ||
                (!active.isEmpty() && normalizeFontToken(label).contains(active))) matches.add(pkg);
        }
        if (matches.size() == 1) return resolvePackageFont(context, matches.get(0), activeName);
        if (matches.isEmpty() && sorted.size() == 1) return resolvePackageFont(context, sorted.get(0), activeName);
        if (matches.isEmpty() && sorted.size() > 1) {
            List<String> assetMatches = new ArrayList<>();
            for (String pkg : sorted) {
                try {
                    Context pkgContext = context.createPackageContext(pkg, 0);
                    String[] assets = pkgContext.getAssets().list("fonts");
                    if (assets == null) continue;
                    for (String asset : assets) if (isFontFile(asset) && normalizeFontToken(asset).contains(active)) assetMatches.add(pkg + "|" + asset);
                } catch (Exception ignored) { }
            }
            if (assetMatches.size() == 1) {
                String[] pair = assetMatches.get(0).split("\\|", 2);
                return resolvePackageFont(context, pair[0], activeName);
            }
        }
        return null;
    }

    private static ResolvedFont resolvePackageFont(Context context, String packageName, String activeName) {
        try {
            Context pkgContext = context.createPackageContext(packageName, 0);
            String[] assets = pkgContext.getAssets().list("fonts");
            if (assets == null || assets.length == 0) return null;
            String active = normalizeFontToken(activeName);
            List<String> candidates = new ArrayList<>();
            for (String asset : assets) if (isFontFile(asset) && (active.isEmpty() || normalizeFontToken(asset).contains(active))) candidates.add(asset);
            if (candidates.isEmpty()) for (String asset : assets) if (isFontFile(asset)) candidates.add(asset);
            Collections.sort(candidates);
            for (String asset : candidates) {
                try (InputStream in = pkgContext.getAssets().open("fonts/" + asset)) {
                    byte[] bytes = readAllBytes(in, -1);
                    ResolvedFont font = wrapFontBytesIfCustom(bytes, 0, null);
                    if (font != null) return font;
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
        return null;
    }

    private static boolean isFontFile(String name) {
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".ttf") || lower.endsWith(".otf") || lower.endsWith(".ttc");
    }

    private static List<Typeface> buildCandidateTypefaces(Typeface preferred, boolean bold) {
        List<Typeface> list = new ArrayList<>(5);
        if (preferred != null) {
            list.add(preferred);
            try {
                Typeface normalized = Typeface.create(preferred, bold ? Typeface.BOLD : Typeface.NORMAL);
                if (normalized != null && !list.contains(normalized)) {
                    list.add(normalized);
                }
            } catch (Throwable ignored) {}
        }
        Typeface baseDefault = bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT;
        if (baseDefault != null && !list.contains(baseDefault)) {
            list.add(baseDefault);
        }
        try {
            Typeface sans = bold
                ? Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                : Typeface.SANS_SERIF;
            if (sans != null && !list.contains(sans)) {
                list.add(sans);
            }
        } catch (Throwable ignored) {}
        try {
            Typeface created = Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL);
            if (created != null && !list.contains(created)) {
                list.add(created);
            }
        } catch (Throwable ignored) {}
        return list;
    }

    private static ResolvedFont shapeFirstCustomFont(List<Typeface> typefaces, String[] samples) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        for (String sample : samples) {
            for (Typeface tf : typefaces) {
                ResolvedFont resolved = shapeSingleRun(sample, tf);
                if (resolved != null) {
                    return resolved;
                }
            }
        }
        return null;
    }

    private static ResolvedFont shapeSingleRun(String sample, Typeface typeface) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        try {
            Paint paint = new Paint();
            paint.setTextSize(40f);
            paint.setTypeface(typeface != null ? typeface : Typeface.DEFAULT);
            PositionedGlyphs glyphs = TextRunShaper.shapeTextRun(
                sample,
                0,
                sample.length(),
                0,
                sample.length(),
                0f,
                0f,
                false,
                paint
            );
            int count = glyphs.glyphCount();
            for (int i = 0; i < count; i++) {
                Font font = glyphs.getFont(i);
                if (font == null) continue;
                ResolvedFont candidate = inspectAndExtractFont(font);
                if (candidate != null) {
                    return candidate;
                }
            }
        } catch (Throwable ignored) {
            // Keep graceful fallback
        }
        return null;
    }

    private static ResolvedFont inspectAndExtractFont(Font font) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
        File file = font.getFile();
        int ttcIndex = Math.max(0, font.getTtcIndex());

        // Fast reject on known AOSP /system/fonts/* defaults before allocating buffers
        if (isObviouslyStockAospFile(file)) {
            return null;
        }

        byte[] rawBytes = null;
        if (file != null && file.exists() && file.isFile() && file.canRead()) {
            long len = file.length();
            if (len > 12 && len <= MAX_FONT_BYTES) {
                try (InputStream in = new FileInputStream(file)) {
                    rawBytes = readAllBytes(in, (int) len);
                } catch (Throwable ignored) {
                    rawBytes = null;
                }
            }
        }

        // Critical for Samsung FlipFont / APK asset-backed / SELinux-restricted fonts:
        // Android maps the font into process memory even when Font.getFile() is null or unreadable.
        if (rawBytes == null) {
            try {
                ByteBuffer buffer = font.getBuffer();
                if (buffer != null) {
                    ByteBuffer dup = buffer.duplicate();
                    dup.rewind();
                    int remaining = dup.remaining();
                    if (remaining > 12 && remaining <= MAX_FONT_BYTES) {
                        rawBytes = new byte[remaining];
                        dup.get(rawBytes);
                    }
                }
            } catch (Throwable ignored) {
                rawBytes = null;
            }
        }

        if (rawBytes == null || rawBytes.length < 12) {
            return null;
        }

        return wrapFontBytesIfCustom(rawBytes, ttcIndex, file);
    }

    private static ResolvedFont wrapFontBytesIfCustom(byte[] rawBytes, int ttcIndex, File sourceFile) {
        long magic = readU32(rawBytes, 0);
        byte[] finalBytes = rawBytes;
        String ext;

        if (magic == 0x74746366L) { // 'ttcf' TrueType Collection
            finalBytes = extractStandaloneFromTtc(rawBytes, ttcIndex);
            if (finalBytes == null || finalBytes.length < 12) {
                return null;
            }
            long innerMagic = readU32(finalBytes, 0);
            ext = innerMagic == 0x4F54544FL ? "otf" : "ttf";
        } else if (magic == 0x4F54544FL) { // 'OTTO'
            ext = "otf";
        } else if (magic == 0x00010000L || magic == 0x74727565L) { // TTF / 'true'
            ext = "ttf";
        } else if (magic == 0x774F4632L) { // 'wOF2'
            ext = "woff2";
        } else if (magic == 0x774F4646L) { // 'wOFF'
            ext = "woff";
        } else {
            return null;
        }

        if (!isDynamicOrCustomFontPath(sourceFile)) {
            String familyName = ("ttf".equals(ext) || "otf".equals(ext))
                ? extractSfntFamilyName(finalBytes)
                : null;
            if (isStockAospFamilyName(familyName)) {
                return null;
            }
        }

        long hash = fnv1a64(finalBytes);
        String stableKey = finalBytes.length + "_" + Long.toHexString(hash);
        return new ResolvedFont(stableKey, ext, finalBytes);
    }

    private static boolean isDynamicOrCustomFontPath(File file) {
        if (file == null) return false;
        String lowerPath = file.getAbsolutePath().toLowerCase(Locale.ROOT);
        return lowerPath.contains("/data/fonts") ||
            lowerPath.contains("/data/system") ||
            lowerPath.contains("/data/misc") ||
            lowerPath.contains("/data/overlays") ||
            lowerPath.contains("/data/user") ||
            lowerPath.contains("flipfont");
    }

    private static boolean isObviouslyStockAospFile(File file) {
        if (file == null) return false;
        if (isDynamicOrCustomFontPath(file)) return false;
        String lowerName = file.getName().toLowerCase(Locale.ROOT);
        // Only the stock *sans* UI defaults are skipped. Serif/Mincho families (e.g. Noto Serif CJK)
        // are never the factory default, so a user who picked one must have it embedded.
        return lowerName.startsWith("roboto") ||
            lowerName.startsWith("droidsans") ||
            lowerName.startsWith("notosans") ||
            lowerName.startsWith("notonaskh") ||
            lowerName.startsWith("notocoloremoji");
    }

    private static boolean isStockAospFamilyName(String familyName) {
        if (familyName == null || familyName.isEmpty()) return false;
        String lower = familyName.toLowerCase(Locale.ROOT).trim();
        return lower.startsWith("roboto") ||
            lower.startsWith("droid sans") ||
            lower.startsWith("droidsans") ||
            lower.startsWith("noto sans") ||
            lower.startsWith("notosans") ||
            lower.startsWith("noto naskh") ||
            lower.startsWith("noto color emoji") ||
            lower.startsWith("android emoji");
    }

    /**
     * Unwraps one face from a `.ttc` (`ttcf`) collection into a standalone TTF/OTF byte array
     * so Chromium WebView `@font-face` loads OEM CJK / Samsung fonts cleanly.
     */
    private static byte[] extractStandaloneFromTtc(byte[] ttc, int ttcIndex) {
        if (ttc.length < 16) return null;
        long numFonts = readU32(ttc, 8);
        if (numFonts <= 0 || ttcIndex < 0 || ttcIndex >= numFonts) return null;
        if (12L + 4L * numFonts > ttc.length) return null;

        long fontOffsetLong = readU32(ttc, 12 + ttcIndex * 4);
        if (fontOffsetLong < 12 || fontOffsetLong + 12 > ttc.length) return null;
        int fontOffset = (int) fontOffsetLong;

        long sfntVersion = readU32(ttc, fontOffset);
        if (sfntVersion != 0x00010000L && sfntVersion != 0x4F54544FL && sfntVersion != 0x74727565L) {
            return null;
        }
        int numTables = readU16(ttc, fontOffset + 4);
        if (numTables <= 0 || numTables > 256) return null;
        if (fontOffset + 12L + (long) numTables * 16L > ttc.length) return null;

        int headerAndDirSize = 12 + numTables * 16;
        long totalOutSize = headerAndDirSize;

        for (int i = 0; i < numTables; i++) {
            int recOff = fontOffset + 12 + i * 16;
            long tableOff = readU32(ttc, recOff + 8);
            long tableLen = readU32(ttc, recOff + 12);
            if (tableOff < 0 || tableLen < 0 || tableOff + tableLen > ttc.length) {
                return null;
            }
            long paddedLen = (tableLen + 3L) & ~3L;
            totalOutSize += paddedLen;
            if (totalOutSize > MAX_FONT_BYTES) {
                return null;
            }
        }

        byte[] out = new byte[(int) totalOutSize];
        System.arraycopy(ttc, fontOffset, out, 0, 12);

        int writeCursor = headerAndDirSize;
        for (int i = 0; i < numTables; i++) {
            int srcRec = fontOffset + 12 + i * 16;
            int dstRec = 12 + i * 16;
            long tableOff = readU32(ttc, srcRec + 8);
            long tableLen = readU32(ttc, srcRec + 12);

            // tag + checkSum
            System.arraycopy(ttc, srcRec, out, dstRec, 8);
            // updated offset + original length
            writeU32(out, dstRec + 8, writeCursor);
            writeU32(out, dstRec + 12, tableLen);

            if (tableLen > 0) {
                System.arraycopy(ttc, (int) tableOff, out, writeCursor, (int) tableLen);
            }
            int paddedLen = (int) ((tableLen + 3L) & ~3L);
            writeCursor += paddedLen;
        }
        return out;
    }

    private static String extractSfntFamilyName(byte[] sfnt) {
        if (sfnt.length < 12) return null;
        int numTables = readU16(sfnt, 4);
        if (numTables <= 0 || numTables > 256 || 12 + numTables * 16 > sfnt.length) {
            return null;
        }
        int nameOff = -1;
        int nameLen = 0;
        for (int i = 0; i < numTables; i++) {
            int rec = 12 + i * 16;
            long tag = readU32(sfnt, rec);
            if (tag == 0x6E616D65L) { // 'name'
                long off = readU32(sfnt, rec + 8);
                long len = readU32(sfnt, rec + 12);
                if (off >= 12 && len >= 6 && off + len <= sfnt.length) {
                    nameOff = (int) off;
                    nameLen = (int) len;
                }
                break;
            }
        }
        if (nameOff < 0) return null;

        int count = readU16(sfnt, nameOff + 2);
        int stringOffset = readU16(sfnt, nameOff + 4);
        int storageStart = nameOff + stringOffset;
        if (storageStart > nameOff + nameLen || 6 + count * 12 > nameLen) {
            return null;
        }

        String preferredTypographic = null;
        String fallbackFamily = null;
        String fallbackFull = null;

        for (int i = 0; i < count; i++) {
            int rec = nameOff + 6 + i * 12;
            int platformId = readU16(sfnt, rec);
            int encodingId = readU16(sfnt, rec + 2);
            int nameId = readU16(sfnt, rec + 6);
            int strLen = readU16(sfnt, rec + 8);
            int strOff = readU16(sfnt, rec + 10);

            if (nameId != 1 && nameId != 4 && nameId != 16) continue;
            if (strLen <= 0 || strOff < 0 || storageStart + strOff + strLen > nameOff + nameLen) {
                continue;
            }

            String decoded;
            if (platformId == 3 || platformId == 0) {
                decoded = new String(sfnt, storageStart + strOff, strLen, StandardCharsets.UTF_16BE).trim();
            } else if (platformId == 1 && encodingId == 0) {
                decoded = new String(sfnt, storageStart + strOff, strLen, StandardCharsets.ISO_8859_1).trim();
            } else {
                continue;
            }
            if (decoded.isEmpty()) continue;

            if (nameId == 16 && preferredTypographic == null) {
                preferredTypographic = decoded;
            } else if (nameId == 1 && fallbackFamily == null) {
                fallbackFamily = decoded;
            } else if (nameId == 4 && fallbackFull == null) {
                fallbackFull = decoded;
            }
        }

        if (preferredTypographic != null) return preferredTypographic;
        if (fallbackFamily != null) return fallbackFamily;
        return fallbackFull;
    }

    private static ResolvedFont tryResolveSamsungFlipFont(
        Context context,
        String directPath,
        String flipName
    ) {
        try {
            if (directPath != null) {
                String cleanPath = directPath.trim();
                File directFile = new File(cleanPath);
                if (directFile.isFile() && directFile.canRead() && directFile.length() > 12 && directFile.length() <= MAX_FONT_BYTES) {
                    try (InputStream in = new FileInputStream(directFile)) {
                        byte[] bytes = readAllBytes(in, (int) directFile.length());
                        ResolvedFont wrapped = wrapFontBytesIfCustom(bytes, 0, directFile);
                        if (wrapped != null) {
                            return wrapped;
                        }
                    } catch (Throwable ignored) {}
                }
            }

            if (flipName == null) return null;
            String normalized = flipName.toLowerCase(Locale.ROOT).trim();
            if (
                normalized.isEmpty() ||
                "default".equals(normalized) ||
                "デフォルト".equals(normalized) ||
                "基本フォント".equals(normalized) ||
                "기본 글꼴".equals(normalized) ||
                normalized.startsWith("roboto")
            ) {
                return null;
            }

            String condensed = normalized.replaceAll("[^a-z0-9]", "");
            PackageManager pm = context.getPackageManager();

            List<String> candidatePackages = new ArrayList<>();
            if (flipName.contains(".") && !flipName.endsWith(".ttf") && !flipName.endsWith(".otf")) {
                candidatePackages.add(flipName.trim());
            }
            if (!condensed.isEmpty()) {
                candidatePackages.add("com.monotype.android.font." + condensed);
            }
            for (String knownPkg : SAMSUNG_FLIPFONT_PACKAGES) {
                if (!candidatePackages.contains(knownPkg)) {
                    candidatePackages.add(knownPkg);
                }
            }
            try {
                List<ApplicationInfo> apps = pm.getInstalledApplications(0);
                if (apps != null) {
                    for (ApplicationInfo app : apps) {
                        if (app == null || app.packageName == null) continue;
                        String pkgLow = app.packageName.toLowerCase(Locale.ROOT);
                        if ((pkgLow.startsWith("com.monotype.android.font.") || pkgLow.contains("flipfont")) &&
                            !candidatePackages.contains(app.packageName)) {
                            candidatePackages.add(app.packageName);
                        }
                    }
                }
            } catch (Throwable ignored) {}

            for (String pkg : candidatePackages) {
                try {
                    String suffix = pkg.substring(pkg.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
                    if (!condensed.isEmpty() && !pkg.equalsIgnoreCase(flipName.trim()) &&
                        !condensed.contains(suffix) && !suffix.contains(condensed)) {
                        continue;
                    }
                    Context pkgCtx = context.createPackageContext(pkg, 0);
                    AssetManager am = pkgCtx.getAssets();
                    String[] fontAssets = am.list("fonts");
                    if (fontAssets == null || fontAssets.length == 0) continue;
                    for (String assetName : fontAssets) {
                        String lowerAsset = assetName.toLowerCase(Locale.ROOT);
                        if (!(lowerAsset.endsWith(".ttf") || lowerAsset.endsWith(".otf"))) continue;
                        try (InputStream in = am.open("fonts/" + assetName)) {
                            byte[] bytes = readAllBytes(in, -1);
                            if (bytes.length > 12 && bytes.length <= MAX_FONT_BYTES) {
                                ResolvedFont wrapped = wrapFontBytesIfCustom(bytes, 0, null);
                                if (wrapped != null) {
                                    return wrapped;
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                } catch (PackageManager.NameNotFoundException | SecurityException ignored) {
                    // Package not installed or restricted; keep scanning
                } catch (Throwable ignored) {}
            }

            // If user selected a Mincho / Serif / Myeongjo style and no FlipFont APK was resolved,
            // extract the device's built-in Serif/Mincho typeface directly via TextRunShaper.
            if (isSerifOrMinchoStyleName(normalized) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                List<Typeface> serifCandidates = new ArrayList<>(2);
                if (Typeface.SERIF != null) serifCandidates.add(Typeface.SERIF);
                try {
                    Typeface namedSerif = Typeface.create("serif", Typeface.NORMAL);
                    if (namedSerif != null && !serifCandidates.contains(namedSerif)) {
                        serifCandidates.add(namedSerif);
                    }
                } catch (Throwable ignored) {}
                ResolvedFont serifResolved = shapeFirstCustomFont(
                    serifCandidates,
                    new String[] { "あ漢ア", "Aa12", "가나다" }
                );
                if (serifResolved != null) {
                    return serifResolved;
                }
            }
        } catch (Throwable ignored) {
            // Keep resilient fallback
        }
        return null;
    }

    private static boolean isSerifOrMinchoStyleName(String lowerName) {
        return lowerName.contains("명조") ||
            lowerName.contains("明朝") ||
            lowerName.contains("myeongjo") ||
            lowerName.contains("myungjo") ||
            lowerName.contains("mincho") ||
            lowerName.contains("serif") ||
            lowerName.contains("batang") ||
            lowerName.contains("바탕") ||
            lowerName.contains("maruburi");
    }

    private static String readFirstNonEmptySetting(ContentResolver cr, String[] keys) {
        for (String key : keys) {
            try {
                String v = Settings.System.getString(cr, key);
                if (v != null && !v.trim().isEmpty()) return v.trim();
            } catch (Throwable ignored) {}
            try {
                String v = Settings.Global.getString(cr, key);
                if (v != null && !v.trim().isEmpty()) return v.trim();
            } catch (Throwable ignored) {}
            try {
                String v = Settings.Secure.getString(cr, key);
                if (v != null && !v.trim().isEmpty()) return v.trim();
            } catch (Throwable ignored) {}
        }
        return null;
    }

    private static String stageFontUnique(
        Context context,
        ResolvedFont font,
        String rolePrefix,
        Map<String, String> stagedByKey
    ) {
        String existingPath = stagedByKey.get(font.stableKey);
        if (existingPath != null) {
            return existingPath;
        }
        String path = stageFontBytes(context, font, rolePrefix);
        if (path != null) {
            stagedByKey.put(font.stableKey, path);
        }
        return path;
    }

    private static String stageFontBytes(Context context, ResolvedFont font, String rolePrefix) {
        File cacheDir = new File(context.getCacheDir(), "device-font");
        if (!cacheDir.exists() && !cacheDir.mkdirs()) return null;

        File dest = new File(cacheDir, rolePrefix + "_" + font.stableKey + "." + font.ext);
        if (dest.exists() && dest.length() == font.bytes.length) {
            return "file://" + dest.getAbsolutePath();
        }

        File[] existing = cacheDir.listFiles();
        if (existing != null) {
            for (File f : existing) {
                if (f.getName().startsWith(rolePrefix + "_")) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        }

        try (OutputStream out = new FileOutputStream(dest)) {
            out.write(font.bytes);
            out.flush();
            return "file://" + dest.getAbsolutePath();
        } catch (IOException ignored) {
            return null;
        }
    }

    private static byte[] readAllBytes(InputStream in, int sizeHint) throws IOException {
        try (InputStream stream = in) {
            int cap = sizeHint > 0 ? Math.min(sizeHint, 1024 * 1024) : 32768;
            ByteArrayOutputStream baos = new ByteArrayOutputStream(cap);
            byte[] buf = new byte[16384];
            long total = 0;
            int n;
            while ((n = stream.read(buf)) >= 0) {
                if (n > 0) {
                    total += n;
                    if (total > MAX_FONT_BYTES) {
                        throw new IOException("Font file exceeds max bytes");
                    }
                    baos.write(buf, 0, n);
                }
            }
            return baos.toByteArray();
        }
    }

    private static long fnv1a64(byte[] bytes) {
        long hash = 0xcbf29ce484222325L;
        for (byte b : bytes) {
            hash ^= (b & 0xFFL);
            hash *= 0x100000001b3L;
        }
        return hash;
    }

    private static int readU16(byte[] data, int off) {
        return ((data[off] & 0xFF) << 8) | (data[off + 1] & 0xFF);
    }

    private static long readU32(byte[] data, int off) {
        return ((long) (data[off] & 0xFF) << 24)
            | ((long) (data[off + 1] & 0xFF) << 16)
            | ((long) (data[off + 2] & 0xFF) << 8)
            | (long) (data[off + 3] & 0xFF);
    }

    private static void writeU32(byte[] data, int off, long val) {
        data[off] = (byte) ((val >>> 24) & 0xFF);
        data[off + 1] = (byte) ((val >>> 16) & 0xFF);
        data[off + 2] = (byte) ((val >>> 8) & 0xFF);
        data[off + 3] = (byte) (val & 0xFF);
    }
}
