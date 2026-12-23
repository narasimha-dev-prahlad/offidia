package tc.wo.limdh.offidia;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Mobile OTA shell hosting. Downloaded shells live in files/ota/<build>/index.html and are served by
 * Capacitor's local server at the same https://localhost origin as the APK bundle (never file://, which
 * would break the API Bearer fetch and the Firebase auth domain). The pointer is Capacitor's own
 * CapWebViewSettings/serverBasePath pref, written with commit() before any reload.
 *
 * Lifecycle: install (verify + stage) -> activate (pointer swap, trial state) -> confirm (JS calls it
 * after the first successful render in ota-client.js) -> confirmed. MainActivity.bootGuard runs before
 * the Bridge loads the WebView: a trial shell that fails to confirm after 2 boots rolls back to the
 * last-good path (or the APK assets when none was recorded).
 */
@CapacitorPlugin(name = "OffidiaOta")
public class OffidiaOta extends Plugin {
    static final String PREFS = "offidia_ota_v2";
    private static final String CAP_PREFS = "CapWebViewSettings";
    private static final String CAP_PATH = "serverBasePath";
    private static final int MAX_TRIAL_BOOTS = 2;
    private volatile boolean installing = false;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String shortMsg(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m.length() > 120 ? m.substring(0, 120) : m;
    }

    private static File otaRoot(Context ctx) {
        return new File(ctx.getFilesDir(), "ota");
    }

    private static File buildDir(Context ctx, String build) {
        return new File(otaRoot(ctx), build);
    }

    private static String readPointer(Context ctx) {
        return ctx.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
    }

    private static void writePointer(Context ctx, String path) {
        SharedPreferences.Editor ed = ctx.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit();
        if (path == null || path.isEmpty()) ed.remove(CAP_PATH);
        else ed.putString(CAP_PATH, path);
        ed.commit();
    }

    private static String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest(data)) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static boolean validBuild(String build) {
        return build != null && build.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,63}");
    }

    /** A usable staged/active shell: directory with a non-empty index.html (Capacitor only checks that the directory exists). */
    private static boolean hasShell(String dir) {
        if (dir == null || dir.isEmpty()) return false;
        File shell = new File(dir, "index.html");
        return shell.isFile() && shell.length() > 0;
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursive(k);
        f.delete();
    }

    /** Roll the pointer back to the last-good shell (or APK assets) and clear trial/pending state. */
    private static void rollbackInternal(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String good = p.getString("last_good_path", "");
        writePointer(ctx, good.isEmpty() ? null : good);
        p.edit()
            .remove("trial_build").remove("trial_path").remove("trial_version")
            .remove("pending_build").remove("pending_path").remove("pending_version").remove("pending_sha256")
            .putInt("boot_count", 0).commit();
    }

    /**
     * Pre-Bridge guard (MainActivity, before super.onCreate): count boots of an unconfirmed trial shell.
     * Missing shell or more than MAX_TRIAL_BOOTS boots rolls back before the WebView ever loads it.
     */
    private static volatile String countedTrialBuild = "";

    private static String apkStamp(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long vc = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            return vc + ":" + pi.lastUpdateTime;
        } catch (Exception ignored) {
            return "";
        }
    }

    static void bootGuard(Context ctx) {
        try {
            SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            // A newly installed/updated APK must boot its own bundled web assets instead of a stale OTA shell from an earlier release.
            String stamp = apkStamp(ctx);
            if (!stamp.isEmpty() && !stamp.equals(p.getString("apk_stamp", ""))) {
                writePointer(ctx, null);
                deleteRecursive(otaRoot(ctx));
                p.edit()
                    .remove("trial_build").remove("trial_path").remove("trial_version")
                    .remove("pending_build").remove("pending_path").remove("pending_version").remove("pending_sha256")
                    .remove("confirmed_version").remove("confirmed_build").remove("active_build").remove("last_good_path")
                    .putInt("boot_count", 0).putString("apk_stamp", stamp).commit();
                return;
            }
            String ptr = readPointer(ctx), good = p.getString("last_good_path", "");
            if (!ptr.isEmpty() && !hasShell(ptr)) { writePointer(ctx, null); p.edit().remove("last_good_path").commit(); } // Stale or partial OTA dir: load the APK bundle instead of a WebView error page
            else if (!good.isEmpty() && !hasShell(good)) p.edit().remove("last_good_path").commit();
            String trial = p.getString("trial_build", "");
            if (trial.isEmpty()) return;
            if (!p.getString("trial_path", "").equals(readPointer(ctx))) { // Activate died before the pointer swap: stale trial, the running shell stays authoritative
                p.edit().remove("trial_build").remove("trial_path").remove("trial_version").putInt("boot_count", 0).commit();
                return;
            }
            if (trial.equals(countedTrialBuild)) return; // Same-process recreate (rotation etc.) is not a new boot
            File shell = new File(buildDir(ctx, trial), "index.html");
            if (!shell.exists()) { rollbackInternal(ctx); return; }
            int count = p.getInt("boot_count", 0) + 1;
            if (count > MAX_TRIAL_BOOTS) { rollbackInternal(ctx); return; }
            countedTrialBuild = trial;
            p.edit().putInt("boot_count", count).commit();
        } catch (Exception ignored) {
            try { rollbackInternal(ctx); } catch (Exception inner) { /* Launch must not block; a failed pointer write still leaves the APK bundle reachable */ }
        }
    }

    @PluginMethod
    public void init(PluginCall call) {
        SharedPreferences p = prefs();
        JSObject r = new JSObject();
        r.put("version", p.getString("confirmed_version", ""));
        r.put("build", p.getString("active_build", p.getString("trial_build", "")));
        r.put("pendingBuild", p.getString("pending_build", ""));
        r.put("bootCount", p.getInt("boot_count", 0));
        r.put("path", readPointer(getContext()));
        String nativeVersion = "";
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            nativeVersion = pi.versionName == null ? "" : pi.versionName;
        } catch (Exception ignored) {
        }
        r.put("nativeVersion", nativeVersion);
        call.resolve(r);
    }

    @PluginMethod
    public synchronized void install(PluginCall call) {
        if (installing) { call.reject("OTA install already in progress"); return; }
        installing = true;
        try {
            String html = call.getString("html", "");
            String sha = call.getString("sha256", "");
            String version = call.getString("version", "");
            String build = call.getString("build", "");
            if (html == null || html.isEmpty()) { call.reject("OTA shell is empty"); return; }
            if (!validBuild(build)) { call.reject("Invalid OTA build"); return; }
            if (sha == null || sha.isEmpty()) { call.reject("OTA sha256 required"); return; }
            byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
            if (!sha256Hex(bytes).equalsIgnoreCase(sha.trim())) { call.reject("OTA shell hash mismatch"); return; }
            File dir = buildDir(getContext(), build);
            dir.mkdirs();
            File tmp = new File(dir, "index.html.tmp");
            File target = new File(dir, "index.html");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(bytes);
                out.flush();
            }
            if (target.exists() && !target.delete()) { call.reject("OTA target busy"); return; }
            if (!tmp.renameTo(target)) { call.reject("OTA shell write failed"); return; }
            prefs().edit()
                .putString("pending_build", build)
                .putString("pending_version", version)
                .putString("pending_path", dir.getAbsolutePath()) // Directory: Capacitor serves basePath + "/index.html"
                .putString("pending_sha256", sha.trim().toLowerCase(Locale.US)).commit();
            JSObject r = new JSObject();
            r.put("ok", true);
            r.put("path", target.getAbsolutePath());
            call.resolve(r);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        } finally {
            installing = false;
        }
    }

    /** Swap the pointer to the staged shell and reload into it. JS must have its draft acknowledged before calling. */
    @PluginMethod
    public void activate(PluginCall call) {
        try {
            SharedPreferences p = prefs();
            String build = call.getString("build", "");
            if (build == null || build.isEmpty()) build = p.getString("pending_build", "");
            if (!validBuild(build) || !build.equals(p.getString("pending_build", ""))) { call.reject("No staged OTA build"); return; }
            String path = p.getString("pending_path", "");
            File dir = path.isEmpty() ? null : new File(path);
            File parent = dir == null ? null : dir.getParentFile();
            File shell = dir == null ? null : new File(dir, "index.html");
            if (dir == null || parent == null || !parent.equals(otaRoot(getContext())) || !build.equals(dir.getName()) || shell == null || !shell.exists()) { call.reject("Staged OTA shell missing"); return; }
            String wantSha = p.getString("pending_sha256", "");
            if (wantSha.isEmpty()) { call.reject("Staged OTA hash missing"); return; }
            if (!sha256Hex(Files.readAllBytes(shell.toPath())).equalsIgnoreCase(wantSha)) { call.reject("Staged OTA shell hash mismatch"); return; }
            p.edit()
                .putString("last_good_path", readPointer(getContext()))
                .putString("trial_build", build)
                .putString("trial_version", p.getString("pending_version", ""))
                .putString("trial_path", path)
                .putInt("boot_count", 0)
                .remove("pending_build").remove("pending_path").remove("pending_version").remove("pending_sha256").commit();
            writePointer(getContext(), path);
            JSObject r = new JSObject();
            r.put("applied", true);
            r.put("build", build);
            call.resolve(r);
            if (bridge != null) bridge.setServerBasePath(path);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    /** JS confirms after the first successful render: promote trial to confirmed and prune other shells. */
    @PluginMethod
    public void confirm(PluginCall call) {
        try {
            SharedPreferences p = prefs();
            String trial = p.getString("trial_build", "");
            if (!trial.isEmpty() && !p.getString("trial_path", "").equals(readPointer(getContext()))) { // Trial never became the pointer (activate interrupted): never promote it from the old shell
                p.edit().remove("trial_build").remove("trial_path").remove("trial_version").putInt("boot_count", 0).commit();
                call.resolve();
                return;
            }
            if (!trial.isEmpty()) {
                String good = p.getString("last_good_path", "");
                p.edit()
                    .putString("confirmed_version", p.getString("trial_version", ""))
                    .putString("confirmed_build", trial)
                    .putString("active_build", trial)
                    .remove("trial_build").remove("trial_path").remove("trial_version")
                    .putInt("boot_count", 0).commit();
                File goodFile = good.isEmpty() ? null : new File(good);
                File goodDir = goodFile == null ? null : (goodFile.isDirectory() ? goodFile : goodFile.getParentFile());
                String keepName = goodDir == null ? "" : goodDir.getName();
                File root = otaRoot(getContext());
                File[] dirs = root.listFiles();
                if (dirs != null) for (File d : dirs) {
                    if (!d.isDirectory()) continue;
                    if (d.getName().equals(trial) || d.getName().equals(keepName)) continue;
                    deleteRecursive(d);
                }
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    /** Manual rollback (JS/UI): restore last-good shell or APK assets and reload. */
    @PluginMethod
    public void rollback(PluginCall call) {
        try {
            String good = prefs().getString("last_good_path", "");
            rollbackInternal(getContext());
            call.resolve();
            if (bridge != null) {
                if (good != null && !good.isEmpty()) bridge.setServerBasePath(good);
                else bridge.setServerAssetPath("public");
            }
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }
}
