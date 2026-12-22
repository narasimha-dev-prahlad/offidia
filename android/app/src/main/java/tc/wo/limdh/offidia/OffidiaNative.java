package tc.wo.limdh.offidia;

import android.app.AlarmManager;
import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "OffidiaNative", permissions = {
    @Permission(strings = {android.Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications"),
    @Permission(strings = {android.Manifest.permission.RECORD_AUDIO, android.Manifest.permission.MODIFY_AUDIO_SETTINGS}, alias = "microphone"),
    @Permission(strings = {android.Manifest.permission.CAMERA}, alias = "camera"),
    @Permission(strings = {android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION}, alias = "location"),
    @Permission(strings = {android.Manifest.permission.READ_CONTACTS}, alias = "contacts"),
    @Permission(strings = {android.Manifest.permission.READ_CALL_LOG}, alias = "calllog"),
    @Permission(strings = {android.Manifest.permission.READ_CALENDAR}, alias = "calendar")
})
public class OffidiaNative extends Plugin {
    static final String PREFS = "offidia_native_rules";
    static volatile String launchPageId = null;

    static void noteLaunch(String pageId) {
        if (pageId != null && !pageId.isEmpty()) launchPageId = pageId;
    }

    @PluginMethod
    public void consumeLaunchPageId(PluginCall call) {
        String v = launchPageId;
        launchPageId = null;
        JSObject r = new JSObject();
        r.put("pageId", v == null ? "" : v);
        call.resolve(r);
    }

    static boolean usageGranted(Context ctx) {
        try {
            AppOpsManager ops = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            String op = Build.VERSION.SDK_INT >= 29 ? AppOpsManager.OPSTR_GET_USAGE_STATS : "android:get_usage_stats";
            return ops.checkOpNoThrow(op, Process.myUid(), ctx.getPackageName()) == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String shortMsg(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m.length() > 120 ? m.substring(0, 120) : m;
    }

    @PluginMethod
    public void setRules(PluginCall call) {
        try {
            JSONArray rules = call.getArray("rules");
            boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
            JSONArray accepted = new JSONArray();
            JSONArray rejected = new JSONArray();
            Set<String> fps = new HashSet<>();
            if (rules != null) for (int i = 0; i < rules.length(); i++) {
                JSONObject r = rules.optJSONObject(i);
                if (r == null) continue;
                String pkg = r.optString("pkg", "");
                boolean installed = false;
                for (String p : pkg.split(",")) {
                    String one = p.trim();
                    if (one.isEmpty()) continue;
                    try { getContext().getPackageManager().getPackageInfo(one, 0); installed = true; break; } catch (Exception e) { }
                }
                if (installed) {
                    accepted.put(r);
                    String fp = r.optString("fp", "");
                    if (!fp.isEmpty()) fps.add(fp);
                } else rejected.put(pkg);
            }
            synchronized (RemindActionReceiver.class) { // Single writer with the poller (UsagePollService.maybeFetch): no clobber, durable commit
                Set<String> timedTargets = new HashSet<>(); // Timed keys live in timed_json, not in rule fingerprints: keep their done/snooze state while listed there (not forever)
                try { JSONArray tj = new JSONArray(prefs().getString("timed_json", "[]")); for (int i = 0; i < tj.length(); i++) { JSONObject t = tj.optJSONObject(i); if (t != null) { timedTargets.add(t.optString("key", "")); timedTargets.add(t.optString("key", "").replaceAll("\\|due$", "")); } } } catch (Exception ignored) { }
                SharedPreferences.Editor ed = prefs().edit();
                for (Map.Entry<String, ?> en : prefs().getAll().entrySet()) {
                    String k = en.getKey();
                    if (k.startsWith("done_") || k.startsWith("snooze_") || k.startsWith("last_")) {
                        String target = k.substring(k.indexOf('_') + 1);
                        if (!fps.contains(target) && !timedTargets.contains(target)) ed.remove(k);
                    }
                }
                ed.putString("rules_json", accepted.toString())
                    .putBoolean("enabled", enabled && accepted.length() > 0)
                    .commit();
            }
            JSObject res = new JSObject();
            JSArray rej = new JSArray();
            for (int i = 0; i < rejected.length(); i++) rej.put(rejected.optString(i));
            res.put("rejected", rej);
            call.resolve(res);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    /** Background rules refresh info from JS (viewer.js): server base + doc id + fresh ID token. Stored in app-private prefs; token expires ~1h and is refreshed on next app open. */
    @PluginMethod
    public void setSyncInfo(PluginCall call) {
        try {
            String base = call.getString("base", "");
            String docId = call.getString("docId", "");
            String token = call.getString("token", "");
            if (base == null || base.isEmpty() || docId == null || docId.isEmpty() || token == null || token.isEmpty()) { call.resolve(); return; }
            String deviceId = call.getString("deviceId", "");
            String deviceName = call.getString("deviceName", "");
            String appVersion = call.getString("appVersion", "");
            String appBuild = call.getString("appBuild", "");
            SharedPreferences.Editor ed = prefs().edit()
                .putString("sync_base", base)
                .putString("sync_doc", docId)
                .putString("sync_token", token);
            if (deviceId != null && !deviceId.isEmpty()) ed.putString("sync_device_id", deviceId);
            if (deviceName != null && !deviceName.isEmpty()) ed.putString("sync_device_name", deviceName);
            if (appVersion != null && !appVersion.isEmpty()) ed.putString("sync_app_version", appVersion);
            if (appBuild != null && !appBuild.isEmpty()) ed.putString("sync_app_build", appBuild);
            ed.apply();
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void consumeDone(PluginCall call) {
        String raw;
        synchronized (RemindActionReceiver.class) { raw = prefs().getString("pending_done", "[]"); prefs().edit().remove("pending_done").commit(); }
        JSArray out = new JSArray();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject a = arr.optJSONObject(i);
                if (a == null) continue;
                JSObject o = new JSObject();
                o.put("key", a.optString("key", ""));
                o.put("fp", a.optString("fp", ""));
                o.put("action", a.optString("action", ""));
                o.put("until", a.optLong("until", 0));
                out.put(o);
            }
        } catch (Exception ignored) { }
        JSObject r = new JSObject();
        r.put("actions", out);
        call.resolve(r);
    }

    @PluginMethod
    public void getRules(PluginCall call) {
        JSObject out = new JSObject();
        JSONArray rules;
        try {
            rules = new JSONArray(prefs().getString("rules_json", "[]"));
        } catch (Exception e) {
            rules = new JSONArray();
        }
        out.put("rules", rules);
        out.put("enabled", prefs().getBoolean("enabled", false));
        call.resolve(out);
    }

    @PluginMethod
    public void startMonitor(PluginCall call) {
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), UsagePollService.class));
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void stopMonitor(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), UsagePollService.class));
        } catch (Exception e) {
            call.reject(shortMsg(e));
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context ctx = getContext();
        JSObject out = new JSObject();
        out.put("usageAccess", usageGranted(ctx));
        boolean exact = true;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
                exact = am != null && am.canScheduleExactAlarms();
            }
        } catch (Exception e) {
            exact = false;
        }
        out.put("exactAlarm", exact);
        boolean battIgnored = false;
        try { PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE); battIgnored = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()); } catch (Exception ignored) { }
        out.put("batteryIgnored", battIgnored);
        out.put("serviceRunning", UsagePollService.running);
        out.put("contacts", ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED);
        out.put("callLog", ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED);
        boolean fsi = true;
        try { if (Build.VERSION.SDK_INT >= 34) { NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE); fsi = nm != null && nm.canUseFullScreenIntent(); } } catch (Exception e) { fsi = false; }
        out.put("fullScreenIntent", fsi);
        String dn = ((Build.MANUFACTURER == null ? "" : Build.MANUFACTURER) + " " + (Build.MODEL == null ? "" : Build.MODEL)).trim();
        out.put("deviceName", dn);
        call.resolve(out);
    }

    /** JS pressed Done in-app: set native done_ flags (base and |due forms) and clear snooze, so the background poller cannot refire. Trigger rules are pruned by setRules once JS stops listing them. */
    @PluginMethod
    public void markRemindDone(PluginCall call) {
        try {
            JSArray keys = call.getArray("keys");
            if (keys != null) synchronized (RemindActionReceiver.class) {
                SharedPreferences.Editor ed = prefs().edit();
                for (int i = 0; i < keys.length(); i++) {
                    String k = keys.optString(i);
                    if (k == null || k.isEmpty()) continue;
                    String base = k.replaceAll("\\|(due|todo)$", "");
                    ed.putBoolean("done_" + k, true); ed.putBoolean("done_" + base, true);
                    ed.putBoolean("done_" + base + "|due", true);
                    ed.remove("snooze_" + k); ed.remove("snooze_" + base); ed.remove("snooze_" + base + "|due");
                }
                ed.commit();
            }
            if (keys != null) for (int i = 0; i < keys.length(); i++) { String k = keys.optString(i); if (k != null && !k.isEmpty()) RingService.stopIf(getContext(), k); }
            call.resolve();
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    /** Audio notes: start the microphone foreground service. Prompts for the microphone alias first when not granted (RECORD_AUDIO is declared in the manifest; without a prompt the service could never start). Resolves {ok:false,error} on denial so JS can fall back to the browser recorder. */
    @PluginMethod
    public void startAudioRecord(PluginCall call) {
        try {
            if (ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("microphone", call, "audioPermCallback");
                return;
            }
            startAudioRecordNow(call);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PermissionCallback
    public void audioPermCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startAudioRecordNow(call);
        } else {
            JSObject r = new JSObject(); r.put("ok", false); r.put("error", "Microphone permission not granted"); call.resolve(r);
        }
    }

    private void startAudioRecordNow(PluginCall call) {
        try {
            if (AudioRecordService.running || AudioRecordService.starting) {
                JSObject r = new JSObject(); r.put("ok", false); r.put("error", "Already recording"); call.resolve(r); return;
            }
            Intent i = new Intent(getContext(), AudioRecordService.class);
            i.putExtra("pageId", call.getString("pageId", ""));
            i.putExtra("anchorId", call.getString("anchorId", ""));
            i.putExtra("nameBase", call.getString("nameBase", ""));
            ContextCompat.startForegroundService(getContext(), i);
            JSObject r = new JSObject(); r.put("ok", true); call.resolve(r);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void stopAudioRecord(PluginCall call) {
        try {
            Intent i = new Intent(getContext(), AudioRecordService.class).setAction(AudioRecordService.ACTION_STOP);
            getContext().startService(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void cancelAudioRecord(PluginCall call) {
        try {
            AudioRecordService.cancelled = true;
            getContext().stopService(new Intent(getContext(), AudioRecordService.class));
            java.io.File f = AudioRecordService.outFile;
            if (f != null) f.delete();
            synchronized (RemindActionReceiver.class) { prefs().edit().remove("pending_recording").commit(); }
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    private static void putAudioResult(JSObject r, String raw) {
        try {
            JSONObject o = new JSONObject(raw);
            r.put("id", o.optString("id", ""));
            r.put("state", o.optString("state", ""));
            r.put("hash", o.optString("hash", ""));
            r.put("path", o.optString("path", ""));
            r.put("mime", o.optString("mime", ""));
            r.put("name", o.optString("name", ""));
            r.put("pageId", o.optString("pageId", ""));
            r.put("anchorId", o.optString("anchorId", ""));
            r.put("error", o.optString("error", ""));
            r.put("size", o.optLong("size", 0));
        } catch (Exception ignored) { }
    }

    /** Atomically take the finished-recording result (notification stop, in-app stop, or leftover from a dead process). Empty object when none. */
    @PluginMethod
    public void consumeAudioRecord(PluginCall call) {
        String raw;
        synchronized (RemindActionReceiver.class) { raw = prefs().getString("pending_recording", ""); prefs().edit().remove("pending_recording").commit(); }
        JSObject r = new JSObject();
        putAudioResult(r, raw);
        call.resolve(r);
    }

    /** Like consumeAudioRecord but leaves the result in prefs: JS acks after successful insert, so a crash mid-handle cannot lose it. */
    @PluginMethod
    public void peekAudioRecord(PluginCall call) {
        String raw;
        synchronized (RemindActionReceiver.class) { raw = prefs().getString("pending_recording", ""); }
        JSObject r = new JSObject();
        putAudioResult(r, raw);
        call.resolve(r);
    }

    /** Clear the pending recording after JS inserted it. Clears only the matching recording id (legacy results without id always clear). */
    @PluginMethod
    public void ackAudioRecord(PluginCall call) {
        try {
            String want = call.getString("id", "");
            synchronized (RemindActionReceiver.class) {
                String have = "";
                try { have = new JSONObject(prefs().getString("pending_recording", "")).optString("id", ""); } catch (Exception ignored) { }
                if (have.isEmpty() || have.equals(want)) prefs().edit().remove("pending_recording").commit();
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    /** Retry the R2 upload for a stranded on-device recording (offline or too large for the bridge embed). */
    @PluginMethod
    public void retryAudioRecord(PluginCall call) {
        try {
            AudioRecordService.retryPendingUpload(getContext());
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void readAudioFile(PluginCall call) {
        try {
            String b64 = AudioRecordService.readFileBase64(getContext().getCacheDir(), call.getString("path", ""));
            JSObject r = new JSObject(); r.put("base64", b64); call.resolve(r);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    /** Heads-up notification + spoken text for the open briefing (works without a WebView gesture). */
    @PluginMethod
    public void announce(PluginCall call) {
        try {
            String title = call.getString("title", "Offidia");
            String body = call.getString("body", "");
            boolean speak = !Boolean.FALSE.equals(call.getBoolean("speak", true));
            String id = call.getString("id", "");
            String pageId = call.getString("pageId", "");
            Context ctx = getContext();
            if (title == null || title.isEmpty()) title = "Offidia";
            if (body == null) body = "";
            if (speak) Tts.speak(ctx, body.isEmpty() ? title : body);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || !nm.areNotificationsEnabled()) { call.resolve(); return; }
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel high = new NotificationChannel("offidia_triggers_loud", "App reminders (loud)", NotificationManager.IMPORTANCE_HIGH);
                high.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, null);
                high.enableVibration(true);
                nm.createNotificationChannel(high);
            }
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (pageId != null && !pageId.isEmpty()) intent.putExtra("pageId", pageId);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
            String nid = (id == null || id.isEmpty()) ? "brief" : id;
            PendingIntent pi = PendingIntent.getActivity(ctx, nid.hashCode(), intent, piFlags);
            NotificationCompat.Builder nb = new NotificationCompat.Builder(ctx, "offidia_triggers_loud")
                .setSmallIcon(R.drawable.ic_launcher_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
                .setContentIntent(pi)
                .setAutoCancel(true);
            nm.notify(nid.hashCode(), nb.build());
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void listApps(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            Intent intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> found = pm.queryIntentActivities(intent, 0);
            java.util.LinkedHashMap<String, JSObject> byPkg = new java.util.LinkedHashMap<>(); // One row per package: multi-activity launchers must not eat the 300 cap with duplicates
            for (ResolveInfo ri : found) {
                if (ri.activityInfo == null) continue;
                String pkgName = ri.activityInfo.packageName;
                if (byPkg.containsKey(pkgName)) continue;
                JSObject o = new JSObject();
                o.put("pkg", pkgName);
                CharSequence label = ri.loadLabel(pm);
                o.put("label", label == null ? pkgName : label.toString());
                byPkg.put(pkgName, o);
            }
            List<JSObject> apps = new ArrayList<>(byPkg.values());
            Collections.sort(apps, (a, b) -> String.valueOf(a.optString("label")).compareToIgnoreCase(String.valueOf(b.optString("label"))));
            JSArray out = new JSArray();
            for (int i = 0; i < apps.size() && i < 500; i++) out.put(apps.get(i));
            JSObject res = new JSObject();
            res.put("apps", out);
            call.resolve(res);
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    private static String cleanPhone(String s) {
        if (s == null) return "";
        return s.replaceAll("[\\s()-]", "").trim();
    }

    @PluginMethod
    public void listContacts(PluginCall call) {
        try {
            if (ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsPermCallback");
                return;
            }
            listContactsNow(call);
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    @PermissionCallback
    public void contactsPermCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) listContactsNow(call);
        else call.reject("Contacts permission not granted");
    }

    private void listContactsNow(PluginCall call) {
        try {
            Integer li = call.getInt("limit", 200);
            int limit = Math.max(1, Math.min(500, li == null ? 200 : li));
            String q = call.getString("query", "");
            if (q == null) q = "";
            q = q.trim().toLowerCase();
            java.util.LinkedHashMap<String, JSONObject> byId = new java.util.LinkedHashMap<>();
            Cursor c = null;
            try {
                c = getContext().getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.CONTACT_ID, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER}, null, null, null);
                if (c != null) while (c.moveToNext() && byId.size() < 5000) {
                    String id = c.getString(0); String name = c.getString(1); String num = cleanPhone(c.getString(2));
                    if (id == null || id.isEmpty()) continue;
                    JSONObject o = byId.get(id);
                    if (o == null) { o = new JSONObject(); o.put("id", id); o.put("name", name == null ? "" : name); o.put("phones", new JSONArray()); o.put("emails", new JSONArray()); byId.put(id, o); }
                    JSONArray ph = o.optJSONArray("phones");
                    if (!num.isEmpty() && ph != null && ph.length() < 5) { boolean dup = false; for (int i = 0; i < ph.length(); i++) if (num.equals(ph.optString(i))) { dup = true; break; } if (!dup) ph.put(num); }
                }
            } catch (Exception ignored) { } finally { if (c != null) try { c.close(); } catch (Exception ignored) { } }
            Cursor ce = null;
            try {
                ce = getContext().getContentResolver().query(ContactsContract.CommonDataKinds.Email.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Email.CONTACT_ID, ContactsContract.CommonDataKinds.Email.ADDRESS}, null, null, null);
                if (ce != null) while (ce.moveToNext() && byId.size() < 5000) {
                    String id = ce.getString(0); String em = ce.getString(1);
                    if (id == null || em == null || em.trim().isEmpty()) continue;
                    em = em.trim();
                    JSONObject o = byId.get(id);
                    if (o == null) { o = new JSONObject(); o.put("id", id); o.put("name", ""); o.put("phones", new JSONArray()); o.put("emails", new JSONArray()); byId.put(id, o); }
                    JSONArray ea = o.optJSONArray("emails");
                    if (ea != null && ea.length() < 5) { boolean dup = false; for (int i = 0; i < ea.length(); i++) if (em.equalsIgnoreCase(ea.optString(i))) { dup = true; break; } if (!dup) ea.put(em); }
                }
            } catch (Exception ignored) { } finally { if (ce != null) try { ce.close(); } catch (Exception ignored) { } }
            List<JSONObject> list = new ArrayList<>();
            for (JSONObject o : byId.values()) {
                JSONArray ph = o.optJSONArray("phones"), ea = o.optJSONArray("emails");
                String name = o.optString("name", "");
                if (name.isEmpty() && ph != null && ph.length() > 0) { name = ph.optString(0); o.put("name", name); }
                if (!q.isEmpty()) {
                    boolean hit = name.toLowerCase().contains(q);
                    if (!hit && ph != null) for (int i = 0; i < ph.length(); i++) if (ph.optString(i).toLowerCase().contains(q)) { hit = true; break; }
                    if (!hit && ea != null) for (int i = 0; i < ea.length(); i++) if (ea.optString(i).toLowerCase().contains(q)) { hit = true; break; }
                    if (!hit) continue;
                }
                list.add(o);
            }
            Collections.sort(list, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
            JSONArray arr = new JSONArray();
            for (int i = 0; i < list.size() && i < limit; i++) arr.put(list.get(i));
            JSObject res = new JSObject(); res.put("contacts", arr); call.resolve(res);
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    @PluginMethod
    public void listCallLog(PluginCall call) {
        try {
            if (ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("calllog", call, "callLogPermCallback");
                return;
            }
            listCallLogNow(call);
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    @PermissionCallback
    public void callLogPermCallback(PluginCall call) {
        if (getPermissionState("calllog") == PermissionState.GRANTED) listCallLogNow(call);
        else call.reject("Call log permission not granted");
    }

    private void listCallLogNow(PluginCall call) {
        try {
            Integer li = call.getInt("limit", 100);
            int limit = Math.max(1, Math.min(200, li == null ? 100 : li));
            JSONArray arr = new JSONArray();
            Cursor c = null;
            try {
                c = getContext().getContentResolver().query(CallLog.Calls.CONTENT_URI,
                    new String[]{CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION}, null, null, CallLog.Calls.DATE + " DESC");
                if (c != null) while (c.moveToNext() && arr.length() < limit) {
                    JSONObject o = new JSONObject();
                    o.put("number", c.getString(0) == null ? "" : c.getString(0));
                    o.put("name", c.getString(1) == null ? "" : c.getString(1));
                    o.put("type", c.getInt(2));
                    o.put("date", c.getLong(3));
                    o.put("duration", c.getLong(4));
                    arr.put(o);
                }
            } finally { if (c != null) try { c.close(); } catch (Exception ignored) { } }
            JSObject res = new JSObject(); res.put("calls", arr); call.resolve(res);
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    @PluginMethod
    public void openDialer(PluginCall call) {
        try {
            String num = cleanPhone(call.getString("number", ""));
            if (!num.matches("\\+?\\d{3,20}")) { call.reject("Invalid phone number"); return; }
            Intent intent = new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", num, null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) { call.reject("No dialer app available"); }
    }

    @PluginMethod
    public void openEmail(PluginCall call) {
        try {
            String to = call.getString("to", "");
            if (to == null) to = "";
            to = to.trim();
            if (to.length() > 200 || !to.matches("^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]{2,}$")) { call.reject("Invalid email address"); return; }
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.fromParts("mailto", to, null));
            String subject = call.getString("subject", ""); String body = call.getString("body", "");
            if (subject != null && !subject.isEmpty()) intent.putExtra(Intent.EXTRA_SUBJECT, subject);
            if (body != null && !body.isEmpty()) intent.putExtra(Intent.EXTRA_TEXT, body);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) { call.reject("No email app available"); }
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        try {
            String pkg = call.getString("pkg", "");
            if (pkg == null || !pkg.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")) { call.reject("Invalid package name"); return; }
            Intent intent = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            if (intent == null) { call.reject("App not installed"); return; }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) { call.reject(shortMsg(e)); }
    }

    private void openIntent(PluginCall call, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PluginMethod
    public void openUsageAccessSettings(PluginCall call) {
        openIntent(call, new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        openIntent(call, intent);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        openIntent(call, intent);
    }

    /** Generic runtime-permission prompt for OTA JS: {alias} -> permission-states object (one alias per call; Capacitor resolves the single saved call). Declared aliases: notifications, microphone, camera, location, contacts, calendar. */
    @PluginMethod
    public void requestPerms(PluginCall call) {
        try {
            String alias = call.getString("alias", "");
            if (alias == null || alias.isEmpty()) { call.reject("alias required"); return; }
            if (!alias.equals("notifications") && !alias.equals("microphone") && !alias.equals("camera") && !alias.equals("location") && !alias.equals("contacts") && !alias.equals("calllog") && !alias.equals("calendar")) { call.reject("unknown alias"); return; }
            if ("notifications".equals(alias) && Build.VERSION.SDK_INT < 33) { JSObject r = new JSObject(); r.put("notifications", "granted"); call.resolve(r); return; }
            requestPermissionForAlias(alias, call, "permsCallback");
        } catch (Exception e) {
            call.reject(shortMsg(e));
        }
    }

    @PermissionCallback
    public void permsCallback(PluginCall call) {
        checkPermissions(call);
    }

    /** Special-access settings screens for OTA JS by kind; unknown kinds fall back to app details. */
    @PluginMethod
    public void openSpecialSettings(PluginCall call) {
        String kind = call.getString("kind", "");
        Intent intent;
        if ("usage".equals(kind)) {
            intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        } else if ("battery".equals(kind)) {
            intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        } else if ("exactAlarm".equals(kind) && Build.VERSION.SDK_INT >= 31) {
            intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        } else if ("fullScreen".equals(kind) && Build.VERSION.SDK_INT >= 34) {
            intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        } else if ("notifications".equals(kind)) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        }
        openIntent(call, intent);
    }
}
