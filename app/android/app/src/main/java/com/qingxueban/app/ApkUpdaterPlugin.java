package com.qingxueban.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final long MAX_APK_BYTES = 120L * 1024L * 1024L;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService checkExecutor = Executors.newCachedThreadPool();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private String pendingApkPath = null;

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
        checkExecutor.shutdownNow();
    }

    private String sanitizeFileName(String raw) {
        return raw.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    private void deleteQuietly(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private boolean isInsideUpdatesDir(Context ctx, File file) {
        try {
            File updateDir = new File(ctx.getCacheDir(), "updates");
            String baseCanonical = updateDir.getCanonicalPath() + File.separator;
            return file.getCanonicalPath().startsWith(baseCanonical);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void cleanupOldUpdates(File updateDir, File keepFile) {
        File[] files = updateDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isFile() && !f.getName().equals(keepFile.getName())) {
                deleteQuietly(f);
            }
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasInstallPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void checkCachedApk(PluginCall call) {
        String filePath = call.getString("filePath", "");
        boolean exists = false;
        long sizeBytes = 0L;
        if (filePath != null && !filePath.trim().isEmpty()) {
            File f = new File(filePath.trim());
            if (isInsideUpdatesDir(getContext(), f) && f.exists() && f.isFile() && f.length() >= 1024 * 1024) {
                exists = true;
                sizeBytes = f.length();
            }
        }
        JSObject ret = new JSObject();
        ret.put("exists", exists);
        ret.put("sizeBytes", sizeBytes);
        call.resolve(ret);
    }

    /**
     * 原生并发文本请求（绕过 WebView CORS 限制，支持多源并发检测更新清单）
     */
    @PluginMethod
    public void fetchText(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("缺少请求地址");
            return;
        }
        String trimmedUrl = urlStr.trim();
        if (!trimmedUrl.startsWith("https://") && !trimmedUrl.startsWith("http://")) {
            call.reject("仅支持 HTTP/HTTPS 地址");
            return;
        }
        int rawTimeout = call.getInt("timeoutMs", 5000);
        int timeoutMs = Math.max(1500, Math.min(12000, rawTimeout));

        checkExecutor.execute(() -> {
            try {
                String body = fetchSingleUrlText(trimmedUrl, timeoutMs);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("status", 200);
                ret.put("body", body);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            }
        });
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            startActivityForResult(call, intent, "onSettingsResult");
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean granted = hasInstallPermission(getContext());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        if (granted && pendingApkPath != null) {
            File f = new File(pendingApkPath);
            pendingApkPath = null;
            if (f.exists()) {
                try {
                    launchPackageInstaller(f);
                    ret.put("started", true);
                } catch (Exception e) {
                    ret.put("started", false);
                    ret.put("error", e.getMessage());
                }
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        JSArray urlsArray = call.getArray("urls");
        String fileName = call.getString("fileName", "QingXueBan-update.apk");
        String expectedSha256Raw = call.getString("expectedSha256", "");
        String expectedSha256 = expectedSha256Raw == null ? "" : expectedSha256Raw.trim().toLowerCase(Locale.US);
        if (urlsArray == null || urlsArray.length() == 0) {
            call.reject("未提供可用的更新下载地址");
            return;
        }

        List<String> urls = new ArrayList<>();
        for (int i = 0; i < urlsArray.length(); i++) {
            try {
                String u = urlsArray.getString(i);
                if (u != null) {
                    String trimmed = u.trim();
                    if (trimmed.startsWith("https://")) {
                        urls.add(trimmed);
                    }
                }
            } catch (JSONException ignored) {
            }
        }

        if (urls.isEmpty()) {
            call.reject("仅支持安全的 HTTPS 更新下载地址");
            return;
        }

        if (!downloading.compareAndSet(false, true)) {
            call.reject("正在下载更新包，请稍候");
            return;
        }

        String safeName = sanitizeFileName(fileName);

        executor.execute(() -> {
            File tempFile = null;
            try {
                Context ctx = getContext();
                File updateDir = new File(ctx.getCacheDir(), "updates");
                if (!updateDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    updateDir.mkdirs();
                }
                File targetFile = new File(updateDir, safeName);
                tempFile = new File(updateDir, safeName + ".part");

                String lastError = "无法连接更新节点";
                for (int idx = 0; idx < urls.size(); idx++) {
                    String urlStr = urls.get(idx);
                    try {
                        deleteQuietly(tempFile);
                        downloadSingleUrl(urlStr, tempFile, idx + 1, urls.size());
                        validateApkFile(ctx, tempFile, expectedSha256);

                        deleteQuietly(targetFile);
                        if (!tempFile.renameTo(targetFile)) {
                            copyFile(tempFile, targetFile);
                            deleteQuietly(tempFile);
                        }
                        cleanupOldUpdates(updateDir, targetFile);

                        Uri contentUri = FileProvider.getUriForFile(
                            ctx,
                            ctx.getPackageName() + ".fileprovider",
                            targetFile
                        );

                        JSObject progressDone = new JSObject();
                        progressDone.put("percent", 100);
                        progressDone.put("stage", "五重校验通过，准备调起安装");
                        notifyListeners("downloadProgress", progressDone);

                        JSObject res = new JSObject();
                        res.put("ok", true);
                        res.put("filePath", targetFile.getAbsolutePath());
                        res.put("contentUri", contentUri.toString());
                        res.put("sizeBytes", targetFile.length());
                        res.put("usedUrl", urlStr);
                        call.resolve(res);
                        return;
                    } catch (Exception e) {
                        lastError = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    }
                }

                deleteQuietly(tempFile);
                call.reject("更新包下载或校验失败：" + lastError);
            } finally {
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("缺少安装包路径");
            return;
        }
        Context ctx = getContext();
        File apkFile = new File(filePath);
        if (!isInsideUpdatesDir(ctx, apkFile)) {
            call.reject("非法的安装包路径");
            return;
        }
        if (!apkFile.exists()) {
            call.reject("本地安装包不存在，请重新点击下载更新");
            return;
        }

        if (!hasInstallPermission(ctx)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                pendingApkPath = apkFile.getAbsolutePath();
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                startActivityForResult(call, intent, "onSettingsResult");
                return;
            }
        }

        try {
            launchPackageInstaller(apkFile);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("granted", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("调起系统安装器失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void saveApkToDownloads(PluginCall call) {
        String filePath = call.getString("filePath");
        String fileName = call.getString("fileName", "轻学伴更新包.apk");
        if (filePath == null || filePath.isEmpty()) {
            call.reject("缺少源安装包路径");
            return;
        }
        Context ctx = getContext();
        File src = new File(filePath);
        if (!isInsideUpdatesDir(ctx, src)) {
            call.reject("非法的源安装包路径");
            return;
        }
        if (!src.exists()) {
            call.reject("安装包缓存不存在，请先下载");
            return;
        }

        executor.execute(() -> {
            try {
                String safeName = sanitizeFileName(fileName);
                String savedPath = "Download/" + safeName;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "application/vnd.android.package-archive");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (itemUri == null) {
                        throw new Exception("无法创建系统 Download 目录文件");
                    }
                    try {
                        try (InputStream in = new FileInputStream(src);
                             OutputStream out = resolver.openOutputStream(itemUri)) {
                            if (out == null) throw new Exception("无法写入 Download 输出流");
                            byte[] buf = new byte[32768];
                            int n;
                            while ((n = in.read(buf)) != -1) {
                                out.write(buf, 0, n);
                            }
                            out.flush();
                        }
                        ContentValues ready = new ContentValues();
                        ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
                        resolver.update(itemUri, ready, null, null);
                    } catch (Exception writeErr) {
                        resolver.delete(itemUri, null, null);
                        throw writeErr;
                    }
                } else {
                    try {
                        File dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (!dlDir.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            dlDir.mkdirs();
                        }
                        File dst = new File(dlDir, safeName);
                        copyFile(src, dst);
                    } catch (Exception pubErr) {
                        // Android 6~9 未授公共存储权限时回退至应用专属 Download 目录
                        File fallbackDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (fallbackDir == null) throw pubErr;
                        if (!fallbackDir.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            fallbackDir.mkdirs();
                        }
                        File dst = new File(fallbackDir, safeName);
                        copyFile(src, dst);
                        savedPath = "Android/data/" + ctx.getPackageName() + "/files/Download/" + safeName;
                    }
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("savedPath", savedPath);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("保存到手机下载目录失败：" + e.getMessage());
            }
        });
    }

    private boolean hasInstallPermission(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return ctx.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private void launchPackageInstaller(File apkFile) {
        Context ctx = getContext();
        Uri apkUri = FileProvider.getUriForFile(
            ctx,
            ctx.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    private HttpURLConnection openFollowingRedirects(
        String urlStr,
        boolean requireHttps,
        int maxRedirects,
        int connectTimeoutMs,
        int readTimeoutMs,
        String acceptHeader
    ) throws Exception {
        String currentUrl = urlStr;
        for (int redirects = 0; redirects < maxRedirects; redirects++) {
            URL url = new URL(currentUrl);
            if (requireHttps && !"https".equalsIgnoreCase(url.getProtocol())) {
                throw new Exception("拒绝不安全的非 HTTPS 协议跳转");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("User-Agent", "QingXueBan-Android-Updater/2.3");
            conn.setRequestProperty("Accept", acceptHeader);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("Pragma", "no-cache");

            boolean keepOpen = false;
            try {
                conn.connect();
                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) {
                        throw new Exception("重定向地址为空");
                    }
                    URL nextUrl = new URL(url, loc);
                    if ("https".equalsIgnoreCase(url.getProtocol()) && !"https".equalsIgnoreCase(nextUrl.getProtocol())) {
                        throw new Exception("拒绝 HTTPS 降级至 HTTP 重定向");
                    }
                    currentUrl = nextUrl.toString();
                    continue;
                }
                if (code != HttpURLConnection.HTTP_OK) {
                    throw new Exception("HTTP " + code);
                }
                keepOpen = true;
                return conn;
            } finally {
                if (!keepOpen) {
                    conn.disconnect();
                }
            }
        }
        throw new Exception("重定向次数过多");
    }

    private String fetchSingleUrlText(String urlStr, int timeoutMs) throws Exception {
        boolean startHttps = urlStr.toLowerCase(Locale.US).startsWith("https://");
        HttpURLConnection conn = openFollowingRedirects(
            urlStr,
            startHttps,
            5,
            timeoutMs,
            timeoutMs,
            "application/json,*/*"
        );
        final int maxBytes = 262144; // 256 KB
        try (InputStream in = conn.getInputStream();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) {
                    throw new Exception("响应体积超出上限");
                }
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            conn.disconnect();
        }
    }

    private void downloadSingleUrl(String urlStr, File outFile, int nodeIdx, int totalNodes) throws Exception {
        HttpURLConnection conn = openFollowingRedirects(
            urlStr,
            true,
            6,
            10000,
            20000,
            "application/octet-stream,*/*"
        );
        try {
            long totalLen = conn.getContentLengthLong();
            if (totalLen > MAX_APK_BYTES) {
                throw new Exception("更新包体积异常超出上限");
            }
            long downloaded = 0;
            long lastEmit = 0;

            JSObject startEvt = new JSObject();
            startEvt.put("percent", 2);
            startEvt.put("stage", "正在通过线路 " + nodeIdx + "/" + totalNodes + " 下载更新包...");
            notifyListeners("downloadProgress", startEvt);

            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(outFile)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    downloaded += n;
                    if (downloaded > MAX_APK_BYTES) {
                        throw new Exception("更新包流超出安全体积上限");
                    }
                    out.write(buf, 0, n);
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 120) {
                        lastEmit = now;
                        int pct = totalLen > 0
                            ? (int) Math.min(98, Math.max(3, (downloaded * 100L) / totalLen))
                            : (int) Math.min(95, 5 + (downloaded / 65536));
                        JSObject evt = new JSObject();
                        evt.put("percent", pct);
                        evt.put("downloadedBytes", downloaded);
                        evt.put("totalBytes", totalLen);
                        evt.put("stage", "正在下载更新包 (" + formatMb(downloaded) + (totalLen > 0 ? " / " + formatMb(totalLen) : "") + ")");
                        notifyListeners("downloadProgress", evt);
                    }
                }
                out.flush();
            }
            if (totalLen > 0 && downloaded != totalLen) {
                throw new Exception("安装包下载不完整（网络提前断开）");
            }
        } finally {
            conn.disconnect();
        }
    }

    private String formatMb(long bytes) {
        return String.format(Locale.US, "%.2fMB", bytes / 1048576.0);
    }

    private String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(data);
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private String fileSha256Hex(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private Set<String> extractCertFingerprints(PackageInfo info) throws Exception {
        Set<String> fps = new HashSet<>();
        if (info == null) return fps;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
            Signature[] sigs = info.signingInfo.hasMultipleSigners()
                ? info.signingInfo.getApkContentsSigners()
                : info.signingInfo.getSigningCertificateHistory();
            if (sigs != null) {
                for (Signature s : sigs) {
                    fps.add(sha256Hex(s.toByteArray()));
                }
            }
        } else {
            //noinspection deprecation
            Signature[] sigs = info.signatures;
            if (sigs != null) {
                for (Signature s : sigs) {
                    fps.add(sha256Hex(s.toByteArray()));
                }
            }
        }
        return fps;
    }

    @SuppressWarnings("deprecation")
    private long getPackageVersionCode(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.getLongVersionCode();
        }
        return info.versionCode;
    }

    private void validateApkFile(Context ctx, File file, String expectedSha256) throws Exception {
        if (!file.exists() || file.length() < 1024 * 1024) {
            throw new Exception("下载文件体积异常（不足 1MB，可能被网络节点拦截）");
        }
        byte[] magic = new byte[4];
        try (FileInputStream fis = new FileInputStream(file)) {
            if (fis.read(magic) != 4) {
                throw new Exception("无法读取安装包文件头");
            }
        }
        // 1. 标准 APK/ZIP 魔数 PK\x03\x04
        if (magic[0] != 0x50 || magic[1] != 0x4B || magic[2] != 0x03 || magic[3] != 0x04) {
            throw new Exception("下载内容不是有效的 APK 安装包格式");
        }
        // 2. 若版本清单携带 SHA-256，校验完整性哈希
        if (expectedSha256 != null && !expectedSha256.isEmpty()) {
            String actualHash = fileSha256Hex(file);
            if (!expectedSha256.equals(actualHash)) {
                throw new Exception("安装包 SHA-256 哈希校验不匹配，已阻止安装");
            }
        }
        PackageManager pm = ctx.getPackageManager();
        int sigFlag = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
        PackageInfo archiveInfo = pm.getPackageArchiveInfo(file.getAbsolutePath(), sigFlag);
        if (archiveInfo == null || archiveInfo.packageName == null) {
            throw new Exception("安卓系统无法解析该安装包");
        }
        // 3. 包名一致校验
        if (!ctx.getPackageName().equals(archiveInfo.packageName)) {
            throw new Exception("安装包应用包名不匹配");
        }
        // 4. 签名证书一致校验 & 5. 防降级校验
        PackageInfo currentInfo = pm.getPackageInfo(ctx.getPackageName(), sigFlag);
        long currentCode = getPackageVersionCode(currentInfo);
        long archiveCode = getPackageVersionCode(archiveInfo);
        if (archiveCode < currentCode) {
            throw new Exception("安装包版本号低于当前已安装版本，已拦截降级");
        }
        Set<String> currentSigs = extractCertFingerprints(currentInfo);
        Set<String> archiveSigs = extractCertFingerprints(archiveInfo);
        currentSigs.retainAll(archiveSigs);
        if (currentSigs.isEmpty()) {
            throw new Exception("安装包签名证书与当前应用不一致，已拦截安装");
        }
    }

    private void copyFile(File src, File dst) throws Exception {
        try (InputStream in = new FileInputStream(src);
             OutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }
}
