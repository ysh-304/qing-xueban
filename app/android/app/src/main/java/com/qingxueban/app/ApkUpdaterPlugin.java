package com.qingxueban.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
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
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService checkExecutor = Executors.newCachedThreadPool();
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

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasInstallPermission(getContext()));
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
        if (urlsArray == null || urlsArray.length() == 0) {
            call.reject("未提供可用的更新下载地址");
            return;
        }

        List<String> urls = new ArrayList<>();
        for (int i = 0; i < urlsArray.length(); i++) {
            try {
                String u = urlsArray.getString(i);
                if (u != null && !u.trim().isEmpty()) {
                    urls.add(u.trim());
                }
            } catch (JSONException ignored) {
            }
        }

        if (urls.isEmpty()) {
            call.reject("下载地址列表为空");
            return;
        }

        String safeName = sanitizeFileName(fileName);

        executor.execute(() -> {
            Context ctx = getContext();
            File updateDir = new File(ctx.getCacheDir(), "updates");
            if (!updateDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                updateDir.mkdirs();
            }
            File targetFile = new File(updateDir, safeName);
            File tempFile = new File(updateDir, safeName + ".part");

            String lastError = "无法连接更新节点";
            for (int idx = 0; idx < urls.size(); idx++) {
                String urlStr = urls.get(idx);
                try {
                    deleteQuietly(tempFile);
                    downloadSingleUrl(urlStr, tempFile, idx + 1, urls.size());
                    validateApkFile(ctx, tempFile);

                    deleteQuietly(targetFile);
                    if (!tempFile.renameTo(targetFile)) {
                        copyFile(tempFile, targetFile);
                        deleteQuietly(tempFile);
                    }

                    Uri contentUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        targetFile
                    );

                    JSObject progressDone = new JSObject();
                    progressDone.put("percent", 100);
                    progressDone.put("stage", "校验通过，准备调起安装");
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
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("缺少安装包路径");
            return;
        }
        File apkFile = new File(filePath);
        if (!apkFile.exists()) {
            call.reject("本地安装包不存在，请重新点击下载更新");
            return;
        }

        Context ctx = getContext();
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
        File src = new File(filePath);
        if (!src.exists()) {
            call.reject("安装包缓存不存在，请先下载");
            return;
        }

        executor.execute(() -> {
            try {
                Context ctx = getContext();
                String safeName = sanitizeFileName(fileName);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "application/vnd.android.package-archive");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (itemUri == null) {
                        throw new Exception("无法创建系统 Download 目录文件");
                    }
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
                } else {
                    File dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dlDir.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        dlDir.mkdirs();
                    }
                    File dst = new File(dlDir, safeName);
                    copyFile(src, dst);
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("savedPath", "Download/" + safeName);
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

    private String fetchSingleUrlText(String urlStr, int timeoutMs) throws Exception {
        String currentUrl = urlStr;
        HttpURLConnection conn = null;
        int redirects = 0;

        while (redirects < 5) {
            URL url = new URL(currentUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestProperty("User-Agent", "QingXueBan-Android-Updater/1.9");
            conn.setRequestProperty("Accept", "application/json,*/*");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("Pragma", "no-cache");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new Exception("重定向地址为空");
                }
                currentUrl = new URL(url, loc).toString();
                redirects++;
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                throw new Exception("HTTP " + code);
            }
            break;
        }

        if (redirects >= 5) {
            throw new Exception("重定向次数过多");
        }
        if (conn == null) {
            throw new Exception("网络连接未能建立");
        }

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
        String currentUrl = urlStr;
        HttpURLConnection conn = null;
        int redirects = 0;

        while (redirects < 6) {
            URL url = new URL(currentUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("User-Agent", "QingXueBan-Android-Updater/1.9");
            conn.setRequestProperty("Accept", "application/octet-stream,*/*");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new Exception("重定向地址为空");
                }
                currentUrl = new URL(url, loc).toString();
                redirects++;
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                throw new Exception("HTTP " + code);
            }
            break;
        }

        if (redirects >= 6) {
            throw new Exception("重定向次数过多");
        }
        if (conn == null) {
            throw new Exception("网络连接未能建立");
        }

        try {
            long totalLen = conn.getContentLengthLong();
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
                    out.write(buf, 0, n);
                    downloaded += n;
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
        } finally {
            conn.disconnect();
        }
    }

    private String formatMb(long bytes) {
        return String.format(java.util.Locale.US, "%.2fMB", bytes / 1048576.0);
    }

    private void validateApkFile(Context ctx, File file) throws Exception {
        if (!file.exists() || file.length() < 1024 * 1024) {
            throw new Exception("下载文件体积异常（不足 1MB，可能被网络节点拦截）");
        }
        byte[] magic = new byte[4];
        try (FileInputStream fis = new FileInputStream(file)) {
            if (fis.read(magic) != 4) {
                throw new Exception("无法读取安装包文件头");
            }
        }
        // 标准 APK/ZIP 魔数 PK\x03\x04
        if (magic[0] != 0x50 || magic[1] != 0x4B || magic[2] != 0x03 || magic[3] != 0x04) {
            throw new Exception("下载内容不是有效的 APK 安装包格式");
        }
        PackageManager pm = ctx.getPackageManager();
        PackageInfo info = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
        if (info == null || info.packageName == null) {
            throw new Exception("安卓系统无法解析该安装包");
        }
        if (!ctx.getPackageName().equals(info.packageName)) {
            throw new Exception("安装包应用包名不匹配");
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
