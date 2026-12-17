package tc.wo.limdh.offidia;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Process;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public class UsagePollService extends Service {
    static volatile boolean running = false;
    private static final String CHANNEL = "offidia_triggers";
    private static final String CHANNEL_HIGH = "offidia_triggers_loud";
    private static final long REPEAT_MS = 600000L;
    private static final int FGS_ID = 7411;

    static String fpOf(JSONObject r) {
        if (r == null) return "";
        String fp = r.optString("fp", "");
        if (!fp.isEmpty()) return fp;
        return r.optString("pkg", "") + "|" + r.optString("pageId", "") + "|" + r.optString("txt", "");
    }

    private Handler handler;
    private HandlerThread thread;
    private final Runnable loop = new Runnable() {
        @Override
        public void run() {
            poll();
            if (handler != null) handler.postDelayed(this, 5000);
        }
    };
    private volatile long lastFetchAt = 0;

    private int smallIcon() {
        int icon = 0;
        try { icon = getApplicationInfo().icon; } catch (Exception ignored) { }
        return icon != 0 ? icon : android.R.drawable.ic_dialog_info;
    }

    private boolean usageGranted() {
        try {
            AppOpsManager ops = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            String op = Build.VERSION.SDK_INT >= 29 ? AppOpsManager.OPSTR_GET_USAGE_STATS : "android:get_usage_stats";
            return ops.checkOpNoThrow(op, Process.myUid(), getPackageName()) == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(new NotificationChannel(CHANNEL, "App reminders", NotificationManager.IMPORTANCE_LOW));
                NotificationChannel high = new NotificationChannel(CHANNEL_HIGH, "App reminders (loud)", NotificationManager.IMPORTANCE_HIGH);
                high.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, null);
                high.enableVibration(true);
                nm.createNotificationChannel(high);
            }
        }
        Notification notif = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(smallIcon())
            .setContentTitle("Offidia")
            .setOngoing(true)
            .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(FGS_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(FGS_ID, notif);
        }
        running = true;
        thread = new HandlerThread("offidia-poll");
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.postDelayed(loop, 2000);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        if (handler != null) handler.removeCallbacks(loop);
        if (thread != null) thread.quitSafely();
        running = false;
        super.onDestroy();
    }

    private void poll() {
        try {
            SharedPreferences prefs = getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            maybeFetch(prefs);
            if (!prefs.getBoolean("enabled", false)) return;
            if (!usageGranted()) return;
            JSONArray rules = new JSONArray(prefs.getString("rules_json", "[]"));
            long now = System.currentTimeMillis();
            UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return;
            UsageEvents events = usm.queryEvents(now - 70000, now);
            if (events == null) return;
            String latest = null;
            UsageEvents.Event ev = new UsageEvents.Event();
            while (events.hasNextEvent()) {
                events.getNextEvent(ev);
                if (ev.getEventType() == UsageEvents.Event.ACTIVITY_RESUMED) latest = ev.getPackageName();
            }
            if (latest == null || latest.isEmpty()) return;
            java.util.List<JSONObject> matches = new java.util.ArrayList<>();
            for (int i = 0; i < rules.length(); i++) {
                JSONObject r = rules.optJSONObject(i);
                if (r != null && latest.equals(r.optString("pkg"))) matches.add(r);
            }
            boolean own = latest.equals(getPackageName());
            if (matches.isEmpty() || own) return;
            for (JSONObject m : matches) {
                String fp = fpOf(m);
                if (prefs.getBoolean("done_" + fp, false)) continue;
                if (prefs.getLong("snooze_" + fp, 0) > now) continue;
                if (now - prefs.getLong("last_" + fp, 0) < REPEAT_MS) continue;
                if (now < m.optLong("notBefore", 0)) continue;
                if (!fire(m, fp)) continue; // Only remember a fire that actually reached the notification manager
                prefs.edit().putLong("last_" + fp, now).apply();
            }
        } catch (Exception ignored) {
            // Poll loop must survive bad prefs/rules/events.
        }
    }

    /** Background rules refresh without opening Offidia: fetch the doc (Bearer token set by JS via setSyncInfo), re-derive app-open rules, replace stored rules only when the fingerprint set changes. Any failure keeps the previous rules. Runs on the poller thread, throttled to 60s. */
    private void maybeFetch(SharedPreferences prefs) {
        long now = System.currentTimeMillis();
        if (now - lastFetchAt < 60000) return;
        lastFetchAt = now;
        String base = prefs.getString("sync_base", "");
        String docId = prefs.getString("sync_doc", "");
        String token = prefs.getString("sync_token", "");
        if (base.isEmpty() || docId.isEmpty() || token.isEmpty()) return;
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(base + "/api/docs/" + docId).openConnection();
            con.setConnectTimeout(8000);
            con.setReadTimeout(8000);
            con.setRequestMethod("GET");
            con.setRequestProperty("Authorization", "Bearer " + token);
            int code = con.getResponseCode();
            if (code == 401 || code == 403) { prefs.edit().remove("sync_token").apply(); return; } // Expired token: stop retrying until the app re-sends one
            if (code != 200) return;
            InputStream in = con.getInputStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n, total = 0;
            while ((n = in.read(buf)) > 0) { total += n; if (total > 20 * 1024 * 1024) return; bos.write(buf, 0, n); }
            JSONObject doc = new JSONObject(bos.toString("UTF-8")).optJSONObject("doc");
            if (doc == null) return;
            notifyDueTimed(prefs, doc);
            JSONArray fresh = extractRules(doc);
            Set<String> oldFps = new HashSet<>();
            JSONArray old = new JSONArray(prefs.getString("rules_json", "[]"));
            for (int i = 0; i < old.length(); i++) { JSONObject o = old.optJSONObject(i); if (o != null) oldFps.add(fpOf(o)); }
            Set<String> newFps = new HashSet<>();
            for (int i = 0; i < fresh.length(); i++) newFps.add(fpOf(fresh.optJSONObject(i)));
            if (oldFps.equals(newFps)) return;
            prefs.edit().putString("rules_json", fresh.toString()).putBoolean("enabled", fresh.length() > 0).apply();
        } catch (Exception ignored) {
            // Offline, expired token, or parse failure: keep previous rules.
        } finally {
            if (con != null) con.disconnect();
        }
    }

    /** Timed reminders that came due while offline: the background fetch is the only channel when the app was never opened, so announce any due in the last 40 minutes (once per key+time, prefs-remembered). */
    private void notifyDueTimed(SharedPreferences prefs, JSONObject doc) {
        try {
            long now = System.currentTimeMillis();
            Set<String> announced = new HashSet<>();
            JSONArray prev = new JSONArray(prefs.getString("announced", "[]"));
            for (int i = 0; i < prev.length(); i++) announced.add(prev.optString(i));
            Set<String> keep = new HashSet<>(announced);
            List<JSONObject> due = new ArrayList<>();
            JSONArray pages = doc.optJSONArray("pages");
            if (pages != null) for (int i = 0; i < pages.length(); i++) {
                JSONObject p = pages.optJSONObject(i);
                if (p == null || p.optBoolean("tpl", false) || p.optBoolean("archived", false)) continue;
                String pid = p.optString("id", ""), title = p.optString("title", "");
                addDue(due, keep, announced, p.optJSONObject("remind"), pid, "", title, "", now);
                JSONArray blocks = p.optJSONArray("blocks");
                if (blocks == null) continue;
                for (int j = 0; j < blocks.length(); j++) {
                    JSONObject b = blocks.optJSONObject(j);
                    if (b == null) continue;
                    if ("todo".equals(b.optString("type", "")) && b.optBoolean("checked", false)) continue;
                    String bid = b.optString("id", "");
                    addDue(due, keep, announced, b.optJSONObject("remind"), pid, bid, title, stripHtml(b.optString("html", "")), now);
                }
            }
            List<String> sent = new ArrayList<>();
            for (JSONObject r : due) if (fireTimed(r)) sent.add(r.optString("fp", ""));
            Set<String> bounded = new HashSet<>();
            for (String k : keep) if (bounded.size() < 300) bounded.add(k);
            for (JSONObject r : due) if (!sent.contains(r.optString("fp", ""))) bounded.remove(r.optString("fp", ""));
            prefs.edit().putString("announced", new JSONArray(bounded).toString()).apply();
        } catch (Exception ignored) {
            // Never break the poll loop over a notification.
        }
    }

    private void addDue(List<JSONObject> due, Set<String> keep, Set<String> announced, JSONObject rm, String pid, String bid, String title, String html, long now) throws Exception {
        if (rm == null || rm.optJSONObject("trigger") != null) return;
        String iso = rm.optString("date", "");
        if (iso.isEmpty()) return;
        long at = remindAtMs(iso, rm.optString("rm", "0"));
        if (at <= 0 || at > now || now - at > 40 * 60000L) return;
        String key = (bid.isEmpty() ? "page:" + pid : bid) + "|" + iso + "|" + rm.optString("rm", "0") + "|due";
        keep.add(key);
        if (announced.contains(key)) return;
        // Respect Done/Snooze pressed on an earlier notification for this reminder
        String base = key.substring(0, key.length() - 4);
        SharedPreferences p = getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
        if (p.getBoolean("done_" + base, false) || p.getLong("snooze_" + base, 0) > now) return;
        JSONObject r = new JSONObject();
        String txt = rm.optString("txt", "");
        r.put("key", key);
        r.put("title", title.isEmpty() ? "Offidia" : title);
        r.put("txt", clip60(!txt.isEmpty() ? txt : html));
        r.put("pageId", pid);
        r.put("fp", key);
        due.add(r);
    }

    private boolean fireTimed(JSONObject r) {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            intent.putExtra("pageId", r.optString("pageId", ""));
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, r.optString("fp", "").hashCode(), intent, piFlags);
            Notification n = new NotificationCompat.Builder(this, CHANNEL_HIGH)
                .setSmallIcon(smallIcon())
                .setContentTitle("🔔 " + r.optString("title", "Offidia"))
                .setContentText(r.optString("txt", ""))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
                .setContentIntent(pi)
                .addAction(0, "Done", actionPi(r.optString("fp", ""), "done", r))
                .addAction(0, "Snooze", actionPi(r.optString("fp", ""), "snooze", r))
                .setAutoCancel(true)
                .build();
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || !nm.areNotificationsEnabled()) return false; // Denied permission: do not mark as announced
            nm.notify(r.optString("fp", "").hashCode(), n);
            return true;
        } catch (Exception ignored) { return false; }
    }

    private static String clip60(String s) {
        String t = s == null ? "" : s.replaceAll("\\s+", " ").trim();
        return t.length() > 60 ? t.substring(0, 60) + "\u2026" : t;
    }

    private static String stripHtml(String s) {
        if (s == null) return "";
        return s.replaceAll("<[^>]+>", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'");
    }

    private static long remindAtMs(String iso, String rm) {
        try {
            String dt = iso.contains("T") ? iso : iso + "T09:00";
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US);
            f.setLenient(false);
            long mins;
            switch (rm) {
                case "5m": mins = 5; break;
                case "10m": mins = 10; break;
                case "15m": mins = 15; break;
                case "30m": mins = 30; break;
                case "1h": mins = 60; break;
                case "2h": mins = 120; break;
                case "1d": mins = 1440; break;
                case "2d": mins = 2880; break;
                case "1w": mins = 10080; break;
                default: mins = 0; break;
            }
            Date d = f.parse(dt);
            return d == null ? 0 : d.getTime() - mins * 60000L;
        } catch (Exception e) { return 0; }
    }

    private static void addRule(JSONArray out, JSONObject rm, String pageId, String blockId, String title, String htmlText) throws Exception {
        if (rm == null) return;
        JSONObject trig = rm.optJSONObject("trigger");
        if (trig == null || !"open".equals(trig.optString("when", ""))) return;
        String pkg = trig.optString("pkg", "");
        if (pkg.isEmpty()) return;
        String txt = rm.optString("txt", "");
        String text = clip60(!txt.isEmpty() ? txt : htmlText);
        String date = rm.optString("date", "");
        long notBefore = date.isEmpty() ? 0 : remindAtMs(date, rm.optString("rm", "0"));
        String key = (blockId == null || blockId.isEmpty()) ? "page:" + pageId + "|trig:" + pkg : "block:" + blockId + "|trig:" + pkg;
        JSONObject r = new JSONObject();
        r.put("pkg", pkg);
        r.put("txt", txt);
        r.put("text", text);
        r.put("pageId", pageId);
        r.put("blockId", blockId == null ? "" : blockId);
        r.put("key", key);
        r.put("title", title);
        r.put("notBefore", notBefore);
        r.put("fp", key + "|" + (!txt.isEmpty() ? txt : text) + "|" + notBefore);
        out.put(r);
    }

    private static void addChipRules(JSONArray out, String pageId, String blockId, String title, String html) throws Exception {
        if (html == null || !html.contains("data-trigger")) return;
        Matcher m = Pattern.compile("<time[^>]*data-trigger=\"([^\"]+)\"[^>]*>").matcher(html);
        Pattern pDate = Pattern.compile("data-date=\"([^\"]+)\"");
        Pattern pTxt = Pattern.compile("data-txt=\"([^\"]+)\"");
        Pattern pRm = Pattern.compile("data-remind=\"([^\"]+)\"");
        while (m.find()) {
            String tag = m.group(0), pkg = m.group(1);
            Matcher md = pDate.matcher(tag);
            if (!md.find()) continue;
            String iso = md.group(1);
            Matcher mt = pTxt.matcher(tag);
            String txt = mt.find() ? mt.group(1) : "";
            Matcher mr = pRm.matcher(tag);
            String rm = mr.find() ? mr.group(1) : "0";
            long notBefore = remindAtMs(iso, rm);
            String text = clip60(!txt.isEmpty() ? stripHtml(txt) : stripHtml(html));
            String strippedTxt = stripHtml(txt);
            String key = "chip:" + pageId + "|" + iso + "|trig:" + pkg;
            JSONObject r = new JSONObject();
            r.put("pkg", pkg);
            r.put("txt", strippedTxt);
            r.put("text", text);
            r.put("pageId", pageId);
            r.put("blockId", blockId);
            r.put("key", key);
            r.put("title", title);
            r.put("notBefore", notBefore);
            r.put("fp", key + "|" + (!strippedTxt.isEmpty() ? strippedTxt : text) + "|" + notBefore);
            out.put(r);
        }
    }

    private static JSONArray extractRules(JSONObject doc) throws Exception {
        JSONArray out = new JSONArray();
        JSONArray pages = doc.optJSONArray("pages");
        if (pages == null) return out;
        Set<String> arch = new HashSet<>();
        for (int i = 0; i < pages.length(); i++) { JSONObject p = pages.optJSONObject(i); if (p != null && p.optBoolean("archived", false)) arch.add(p.optString("id", "")); }
        boolean changed = true;
        while (changed) {
            changed = false;
            for (int i = 0; i < pages.length(); i++) {
                JSONObject p = pages.optJSONObject(i);
                if (p == null) continue;
                String id = p.optString("id", "");
                if (!arch.contains(id) && arch.contains(p.optString("parent", ""))) { arch.add(id); changed = true; }
            }
        }
        for (int i = 0; i < pages.length(); i++) {
            JSONObject p = pages.optJSONObject(i);
            if (p == null || p.optBoolean("tpl", false)) continue;
            String pid = p.optString("id", "");
            if (arch.contains(pid)) continue;
            String title = p.optString("title", "");
            addRule(out, p.optJSONObject("remind"), pid, "", title, "");
            JSONArray blocks = p.optJSONArray("blocks");
            if (blocks == null) continue;
            for (int j = 0; j < blocks.length(); j++) {
                JSONObject b = blocks.optJSONObject(j);
                if (b == null) continue;
                if ("todo".equals(b.optString("type", "")) && b.optBoolean("checked", false)) continue;
                String bid = b.optString("id", "");
                String html = b.optString("html", "");
                addRule(out, b.optJSONObject("remind"), pid, bid, title, stripHtml(html));
                addChipRules(out, pid, bid, title, html);
                addChipRules(out, pid, bid, title, b.optString("caption", ""));
            }
        }
        return out;
    }

    private boolean fire(JSONObject rule, String fp) {
        try {
            String pkg = rule.optString("pkg");
            String title = rule.optString("title", "");
            if (title.isEmpty()) title = "Offidia";
            String txt = rule.optString("txt", "");
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            intent.putExtra("pageId", rule.optString("pageId", ""));
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, (pkg + "|" + rule.optString("pageId", "")).hashCode(), intent, piFlags);
            PendingIntent donePi = actionPi(fp, "done", rule);
            PendingIntent snoozePi = actionPi(fp, "snooze", rule);
            Notification n = new NotificationCompat.Builder(this, CHANNEL_HIGH)
                .setSmallIcon(smallIcon())
                .setContentTitle(title)
                .setContentText(txt)
                .setStyle(new NotificationCompat.BigPictureStyle().bigPicture(drawTextBitmap(title, txt)).setSummaryText(txt))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
                .setContentIntent(pi)
                .addAction(0, "Done", donePi)
                .addAction(0, "Snooze", snoozePi)
                .setAutoCancel(true)
                .build();
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || !nm.areNotificationsEnabled()) return false; // Denied permission: do not record a fire
            nm.notify(fp.hashCode(), n);
            return true;
        } catch (Exception ignored) { return false; }
    }

    private PendingIntent actionPi(String fp, String action, JSONObject rule) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent i = new Intent(this, RemindActionReceiver.class);
        i.setAction("tc.wo.limdh.offidia." + action.toUpperCase() + "." + fp);
        i.putExtra("action", action);
        i.putExtra("fp", fp);
        i.putExtra("key", rule.optString("key", ""));
        i.putExtra("pkg", rule.optString("pkg", ""));
        i.putExtra("pageId", rule.optString("pageId", ""));
        return PendingIntent.getBroadcast(this, fp.hashCode(), i, piFlags);
    }

    private static List<String> wrapChars(String text, int maxChars) {
        List<String> lines = new ArrayList<>();
        String t = text == null ? "" : text;
        for (int i = 0; i < t.length() && lines.size() < 4; i += maxChars) {
            int end = Math.min(t.length(), i + maxChars);
            if (end == t.length() || lines.size() == 3) lines.add(t.substring(i, end));
            else lines.add(t.substring(i, end));
        }
        return lines;
    }

    private static Bitmap drawTextBitmap(String title, String txt) {
        Bitmap bmp = Bitmap.createBitmap(512, 256, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        canvas.drawColor(Color.parseColor("#191919"));
        Paint titlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        titlePaint.setColor(Color.parseColor("#E8751A"));
        titlePaint.setTextSize(36);
        titlePaint.setFakeBoldText(true);
        String t = title == null || title.isEmpty() ? "Offidia" : title;
        canvas.drawText(t.length() > 22 ? t.substring(0, 22) : t, 24, 52, titlePaint);
        Paint bodyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bodyPaint.setColor(Color.WHITE);
        bodyPaint.setTextSize(28);
        bodyPaint.setFakeBoldText(true);
        List<String> lines = wrapChars(txt, 18);
        float y = 108;
        for (String line : lines) {
            canvas.drawText(line, 24, y, bodyPaint);
            y += 36;
        }
        return bmp;
    }
}
