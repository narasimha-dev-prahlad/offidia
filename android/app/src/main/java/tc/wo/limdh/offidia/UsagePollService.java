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
import android.net.Uri;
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
import java.util.Arrays;
import java.util.Calendar;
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
        return R.drawable.ic_launcher_notification; // Monochrome notification drawable; the adaptive launcher icon renders as a blank square on some OEMs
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
        if (Build.VERSION.SDK_INT >= 34) { // FOREGROUND_SERVICE_TYPE_SPECIAL_USE exists only from API 34; passing it on 29-33 throws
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
            evaluateTimed(prefs); // Timed reminders fire from the locally stored list between fetches, even with app-open triggers disabled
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

    private volatile long fetchIntervalMs = 60000;

    /** Fresh ID token from the signed-in Firebase session in this APK (the stored Bearer pass expires in ~1h, the session does not). Poller thread only: blocking await. */
    private String freshToken(SharedPreferences prefs) {
        try {
            com.google.firebase.auth.FirebaseUser user = com.google.firebase.auth.FirebaseAuth.getInstance().getCurrentUser();
            if (user == null) return null;
            String t = com.google.android.gms.tasks.Tasks.await(user.getIdToken(false), 10, java.util.concurrent.TimeUnit.SECONDS).getToken();
            if (t != null && !t.isEmpty()) { prefs.edit().putString("sync_token", t).commit(); return t; }
        } catch (Exception ignored) { }
        return null;
    }

    private static String readBody(HttpURLConnection con) throws Exception {
        InputStream in = con.getInputStream();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n, total = 0;
        while ((n = in.read(buf)) > 0) { total += n; if (total > 20 * 1024 * 1024) throw new Exception("too large"); bos.write(buf, 0, n); }
        return bos.toString("UTF-8");
    }

    /** Background refresh without opening Offidia. Cheap meta-rev probe first (304 = headers only, backs off 60s->15m); full doc fetch only when the revision changed, with native token refresh on 401. Any failure keeps previous rules/timed list. */
    private void maybeFetch(SharedPreferences prefs) {
        long now = System.currentTimeMillis();
        if (now - lastFetchAt < fetchIntervalMs) return;
        lastFetchAt = now;
        String base = prefs.getString("sync_base", "");
        String docId = prefs.getString("sync_doc", "");
        String token = prefs.getString("sync_token", "");
        if (base.isEmpty() || docId.isEmpty()) return;
        if (token.isEmpty()) { token = freshToken(prefs); if (token == null || token.isEmpty()) return; }
        String knownRev = prefs.getString("sync_rev", "");
        String pendingRev = ""; // Committed only after the full doc parses: a commit-then-fail would 304 forever
        HttpURLConnection pc = null;
        try {
            pc = (HttpURLConnection) new URL(base + "/api/docs/" + docId + "/meta-rev").openConnection();
            pc.setConnectTimeout(8000); pc.setReadTimeout(8000); pc.setRequestMethod("GET");
            pc.setRequestProperty("Authorization", "Bearer " + token);
            if (!knownRev.isEmpty()) pc.setRequestProperty("If-None-Match", "\"" + knownRev + "\"");
            int code = pc.getResponseCode();
            if (code == 304) { fetchIntervalMs = Math.min(900000L, fetchIntervalMs * 2); return; }
            if (code == 401 || code == 403) { String nt = freshToken(prefs); if (nt == null || nt.isEmpty()) { prefs.edit().remove("sync_token").apply(); return; } token = nt; }
            else if (code != 200) return;
            else { JSONObject meta = new JSONObject(readBody(pc)); String nr = meta.optString("rev", ""); if (!nr.isEmpty()) pendingRev = nr; }
        } catch (Exception ignored) { return; } finally { if (pc != null) pc.disconnect(); }
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(base + "/api/docs/" + docId).openConnection();
            con.setConnectTimeout(8000); con.setReadTimeout(8000); con.setRequestMethod("GET");
            con.setRequestProperty("Authorization", "Bearer " + token);
            int code = con.getResponseCode();
            if (code == 401 || code == 403) {
                String nt = freshToken(prefs);
                if (nt == null || nt.isEmpty() || nt.equals(token)) { prefs.edit().remove("sync_token").apply(); return; }
                token = nt;
                con.disconnect();
                con = (HttpURLConnection) new URL(base + "/api/docs/" + docId).openConnection();
                con.setConnectTimeout(8000); con.setReadTimeout(8000); con.setRequestMethod("GET");
                con.setRequestProperty("Authorization", "Bearer " + token);
                code = con.getResponseCode();
                if (code == 401 || code == 403) { prefs.edit().remove("sync_token").apply(); return; }
            }
            if (code != 200) return;
            JSONObject doc = new JSONObject(readBody(con)).optJSONObject("doc");
            if (doc == null) return;
            fetchIntervalMs = 60000;
            if (!pendingRev.isEmpty() && !pendingRev.equals(knownRev)) prefs.edit().putString("sync_rev", pendingRev).commit();
            prefs.edit().putString("timed_json", extractTimed(doc, now).toString()).commit();
            JSONArray fresh = extractRules(doc);
            Set<String> oldFps = new HashSet<>();
            JSONArray old = new JSONArray(prefs.getString("rules_json", "[]"));
            for (int i = 0; i < old.length(); i++) { JSONObject o = old.optJSONObject(i); if (o != null) oldFps.add(fpOf(o)); }
            Set<String> newFps = new HashSet<>();
            for (int i = 0; i < fresh.length(); i++) newFps.add(fpOf(fresh.optJSONObject(i)));
            if (oldFps.equals(newFps)) return;
            synchronized (RemindActionReceiver.class) { // Single writer with OffidiaNative.setRules: the poller must never clobber a fresher JS write
                prefs.edit().putString("rules_json", fresh.toString()).putBoolean("enabled", fresh.length() > 0).commit();
            }
        } catch (Exception ignored) {
            // Offline, expired token, or parse failure: keep previous rules.
        } finally {
            if (con != null) con.disconnect();
        }
    }

    /** All timed reminders (structured page/block, not triggers) with times still relevant: stored locally so due checks run between fetches without network. */
    private static JSONArray extractTimed(JSONObject doc, long now) throws Exception {
        JSONArray out = new JSONArray();
        Set<String> timedKeys = new HashSet<>();
        JSONArray pages = doc.optJSONArray("pages");
        if (pages == null) return out;
        Set<String> arch = new HashSet<>();
        for (int i = 0; i < pages.length(); i++) { JSONObject p = pages.optJSONObject(i); if (p != null && p.optBoolean("archived", false)) arch.add(p.optString("id", "")); }
        boolean changed = true;
        while (changed) { changed = false; for (int i = 0; i < pages.length(); i++) { JSONObject p = pages.optJSONObject(i); if (p == null) continue; String id = p.optString("id", ""); if (!arch.contains(id) && arch.contains(p.optString("parent", ""))) { arch.add(id); changed = true; } } }
        for (int i = 0; i < pages.length(); i++) {
            JSONObject p = pages.optJSONObject(i);
            if (p == null || p.optBoolean("tpl", false) || p.optBoolean("tplEdit", false)) continue;
            String pid = p.optString("id", "");
            if (arch.contains(pid)) continue;
            String title = p.optString("title", "");
            addTimed(out, p.optJSONObject("remind"), pid, "", title, "", now, timedKeys);
            JSONArray blocks = p.optJSONArray("blocks");
            if (blocks == null) continue;
            for (int j = 0; j < blocks.length(); j++) {
                JSONObject b = blocks.optJSONObject(j);
                if (b == null) continue;
                if ("calendar".equals(b.optString("type", ""))) { addCalendarTimed(out, pid, b, title, now, timedKeys); continue; }
                if ("todo".equals(b.optString("type", "")) && b.optBoolean("checked", false)) continue;
                addTimed(out, b.optJSONObject("remind"), pid, b.optString("id", ""), title, stripHtml(b.optString("html", "")), now, timedKeys);
                addChipTimed(out, pid, b.optString("id", ""), title, b.optString("html", ""), now, timedKeys);
                addChipTimed(out, pid, b.optString("id", ""), title, b.optString("caption", ""), now, timedKeys);
                JSONArray rows = b.optJSONArray("rows");
                if (rows != null) for (int ri = 0; ri < rows.length(); ri++) { JSONArray row = rows.optJSONArray(ri); if (row == null) continue; for (int ci = 0; ci < row.length(); ci++) { Object cell = row.opt(ci); if (cell instanceof String) addChipTimed(out, pid, b.optString("id", ""), title, (String) cell, now, timedKeys); } }
            }
        }
        return out;
    }

    private static void addTimed(JSONArray out, JSONObject rm, String pid, String bid, String title, String html, long now, Set<String> seenKeys) throws Exception {
        addTimedOccurrences(out, rm, pid, bid, title, html, now, seenKeys);
    }

    /** Structured timed reminder: latest past occurrence (inside the announce window) + next future one, so repeating reminders fire in background too. */
    private static void addTimedOccurrences(JSONArray out, JSONObject rm, String pid, String bid, String title, String html, long now, Set<String> seenKeys) throws Exception {
        if (rm == null || rm.optJSONObject("trigger") != null) return;
        String iso = rm.optString("date", ""), rmStr = rm.optString("rm", "0");
        if (iso.isEmpty()) return;
        long baseAt = remindAtMs(iso, rmStr);
        if (baseAt <= 0) return;
        String repeat = rm.optString("repeat", ""), until = rm.optString("repeatUntil", "");
        List<String> occs = new ArrayList<>();
        if (repeat.isEmpty()) occs.add(iso);
        else {
            if (!until.isEmpty() && iso.substring(0, 10).compareTo(until) > 0) return;
            int y = Integer.parseInt(iso.substring(0, 4)), mo = Integer.parseInt(iso.substring(5, 7)), d = Integer.parseInt(iso.substring(8, 10));
            boolean hasT = iso.length() > 10;
            int hh = hasT ? Integer.parseInt(iso.substring(11, 13)) : 9, mi = hasT ? Integer.parseInt(iso.substring(14, 16)) : 0;
            Calendar base = Calendar.getInstance();
            base.set(y, mo - 1, d, hh, mi, 0); base.set(Calendar.MILLISECOND, 0);
            long diffD = (now - baseAt) / 86400000L;
            Calendar nowCal = Calendar.getInstance(); nowCal.setTimeInMillis(now);
            long k = "daily".equals(repeat) ? diffD : "weekly".equals(repeat) ? diffD / 7 : (nowCal.get(Calendar.YEAR) - y) * 12L + (nowCal.get(Calendar.MONTH) + 1 - mo);
            k = Math.max(0, k - 2);
            for (int i = 0; i < 12; i++, k++) {
                Calendar c = (Calendar) base.clone();
                if ("daily".equals(repeat)) c.add(Calendar.DAY_OF_YEAR, (int) k);
                else if ("weekly".equals(repeat)) c.add(Calendar.WEEK_OF_YEAR, (int) k);
                else c.add(Calendar.MONTH, (int) k); // From the anchor each time: Jan 31 -> Feb 28 -> Mar 31, no drift
                String occIso = String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH)) + (hasT ? String.format(Locale.US, "T%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)) : "");
                if (!until.isEmpty() && occIso.substring(0, 10).compareTo(until) > 0) break;
                long at = remindAtMs(occIso, rmStr);
                if (at <= now) { occs.clear(); if (now - at <= 40 * 60000L) occs.add(occIso); }
                else { occs.add(occIso); break; }
            }
        }
        for (String occIso : occs) {
            long at = remindAtMs(occIso, rmStr);
            if (at <= 0 || now - at > 40 * 60000L) continue;
            String key = (bid.isEmpty() ? "page:" + pid : bid) + "|" + occIso + "|" + rmStr + "|due";
            if (seenKeys != null && !seenKeys.add(key)) continue;
            JSONObject r = new JSONObject();
            String txt = rm.optString("txt", "");
            r.put("key", key); r.put("fp", key); r.put("at", at);
            r.put("title", title.isEmpty() ? "Offidia" : title);
            r.put("txt", clip60(!txt.isEmpty() ? txt : html));
            r.put("pageId", pid); r.put("blockId", bid);
            out.put(r);
        }
    }

    /** Task calendar block items: skip dates ticked done, emit due items inside the 40-min background announce window. */
    private static void addCalendarTimed(JSONArray out, String pid, JSONObject b, String pageTitle, long now, Set<String> seenKeys) throws Exception {
        JSONArray items = b.optJSONArray("items");
        if (items == null) return;
        String bid = b.optString("id", "");
        String calTitle = b.optString("title", "").trim();
        String title = !calTitle.isEmpty() ? calTitle : (pageTitle.isEmpty() ? "Offidia" : pageTitle);
        Calendar calNow = Calendar.getInstance();
        calNow.setTimeInMillis(now);
        // Cover lead-time offsets up to 1w (rm:'1w') plus timezone drift
        String[] days = new String[10];
        for (int i = -1; i <= 8; i++) {
            Calendar c = (Calendar) calNow.clone();
            c.add(Calendar.DAY_OF_YEAR, i);
            days[i + 1] = String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
        }
        Set<String> validRms = new HashSet<>(java.util.Arrays.asList("0", "5m", "10m", "15m", "30m", "1h", "2h", "1d", "2d", "1w"));
        for (int idx = 0; idx < items.length(); idx++) {
            JSONObject it = items.optJSONObject(idx);
            if (it == null) continue;
            String iid = it.isNull("id") ? "" : it.optString("id", "");
            String itTitle = it.isNull("title") ? "" : it.optString("title", "").trim();
            String start = it.isNull("start") ? "" : it.optString("start", "");
            if (iid.isEmpty() || itTitle.isEmpty() || !start.matches("^\\d{4}-\\d{2}-\\d{2}$")) continue;
            String time = it.isNull("time") ? "" : it.optString("time", "");
            if (time.length() > 0 && !time.matches("^\\d{2}:\\d{2}$")) time = "";
            String until = it.isNull("until") ? "" : it.optString("until", "");
            String repeat = it.isNull("repeat") ? "once" : it.optString("repeat", "once");
            String rmRaw = it.isNull("rm") ? "0" : it.optString("rm", "0");
            String rmStr = validRms.contains(rmRaw) ? rmRaw : "0";
            String note = it.isNull("note") ? "" : it.optString("note", "").trim();
            JSONObject done = it.optJSONObject("done");
            JSONArray wd = it.optJSONArray("days");
            int sDow;
            int sd;
            try {
                int sy = Integer.parseInt(start.substring(0, 4)), smo = Integer.parseInt(start.substring(5, 7));
                sd = Integer.parseInt(start.substring(8, 10));
                Calendar sCal = Calendar.getInstance();
                sCal.setLenient(false);
                sCal.set(sy, smo - 1, sd, 0, 0, 0);
                sCal.set(Calendar.MILLISECOND, 0);
                sDow = sCal.get(Calendar.DAY_OF_WEEK) - 1;
            } catch (Exception ignored) { continue; }
            for (String ds : days) {
                if (ds.compareTo(start.substring(0, 10)) < 0) continue;
                if (done != null && done.optBoolean(ds, false)) continue;
                boolean match = false;
                if ("once".equals(repeat) || repeat.isEmpty()) match = ds.equals(start.substring(0, 10));
                else if (until.isEmpty() || ds.compareTo(until) <= 0) {
                    int y = Integer.parseInt(ds.substring(0, 4)), mo = Integer.parseInt(ds.substring(5, 7)), d = Integer.parseInt(ds.substring(8, 10));
                    Calendar dc = Calendar.getInstance(); dc.set(y, mo - 1, d, 0, 0, 0); dc.set(Calendar.MILLISECOND, 0);
                    if ("daily".equals(repeat)) match = true;
                    else if ("weekly".equals(repeat)) {
                        int dow = dc.get(Calendar.DAY_OF_WEEK) - 1;
                        if (wd != null && wd.length() > 0) { for (int w = 0; w < wd.length(); w++) if (wd.optInt(w, -1) == dow) { match = true; break; } }
                        else match = dow == sDow;
                    } else if ("monthly".equals(repeat)) {
                        int maxD = dc.getActualMaximum(Calendar.DAY_OF_MONTH);
                        match = d == Math.min(sd, maxD);
                    }
                }
                if (!match) continue;
                String iso = time.length() == 5 ? ds + "T" + time : ds;
                long at = remindAtMs(iso, rmStr);
                if (at <= 0 || now - at > 40 * 60000L) continue;
                String key = "cal:" + bid + "|" + iid + "|" + ds + "|" + rmStr + "|due";
                if (seenKeys != null && !seenKeys.add(key)) continue;
                JSONObject r = new JSONObject();
                String txt = note.isEmpty() ? itTitle : itTitle + " — " + note;
                r.put("key", key); r.put("fp", key); r.put("at", at);
                r.put("title", title);
                r.put("txt", clip60(txt));
                r.put("pageId", pid); r.put("blockId", bid);
                out.put(r);
            }
        }
    }

    /** Timed date chips (data-remind without data-trigger) in block html/caption/table cells: same sources as JS collectReminders. */
    private static void addChipTimed(JSONArray out, String pid, String bid, String title, String html, long now, Set<String> seenKeys) throws Exception {
        if (html == null || !html.contains("data-remind")) return;
        Matcher m = Pattern.compile("<time[^>]*data-date=\"([^\"]+)\"[^>]*>").matcher(html);
        Pattern pRm = Pattern.compile("data-remind=\"([^\"]*)\"");
        Pattern pTxt = Pattern.compile("data-txt=\"([^\"]*)\"");
        while (m.find()) {
            String tag = m.group(0);
            if (tag.contains("data-trigger")) continue;
            Matcher mr = pRm.matcher(tag);
            if (!mr.find()) continue;
            String rmStr = mr.group(1);
            if (!Arrays.asList("0", "5m", "10m", "15m", "30m", "1h", "2h", "1d", "2d", "1w").contains(rmStr)) continue;
            String iso = m.group(1);
            if (remindAtMs(iso, rmStr) <= 0) continue;
            Matcher mt = pTxt.matcher(tag);
            JSONObject rm = new JSONObject();
            rm.put("date", iso); rm.put("rm", rmStr); rm.put("txt", mt.find() ? mt.group(1) : "");
            addTimedOccurrences(out, rm, pid, bid, title, stripHtml(html), now, seenKeys);
        }
    }

    /** Fire timed reminders that came due since the last fetch, from the locally stored list (no network). Once per key (announced), Done/Snooze respected in both key forms. */
    private void evaluateTimed(SharedPreferences prefs) {
        try {
            String raw = prefs.getString("timed_json", "");
            if (raw.isEmpty()) return;
            long now = System.currentTimeMillis();
            Set<String> announced = new HashSet<>();
            JSONArray prev = new JSONArray(prefs.getString("announced", "[]"));
            for (int i = 0; i < prev.length(); i++) announced.add(prev.optString(i));
            JSONArray list = new JSONArray(raw);
            boolean dirtyAnn = false;
            for (int i = 0; i < list.length(); i++) {
                JSONObject r = list.optJSONObject(i);
                if (r == null) continue;
                long at = r.optLong("at", 0);
                if (at <= 0 || at > now || now - at > 40 * 60000L) continue;
                String key = r.optString("key", "");
                if (key.isEmpty() || announced.contains(key)) continue;
                String base = key.endsWith("|due") ? key.substring(0, key.length() - 4) : key;
                if (prefs.getBoolean("done_" + key, false) || prefs.getBoolean("done_" + base, false)) continue;
                if (prefs.getLong("snooze_" + key, 0) > now || prefs.getLong("snooze_" + base, 0) > now) continue;
                if (fireTimed(r)) { announced.add(key); dirtyAnn = true; }
            }
            if (dirtyAnn) {
                Set<String> bounded = new HashSet<>();
                for (String k : announced) { if (bounded.size() >= 300) break; bounded.add(k); }
                prefs.edit().putString("announced", new JSONArray(bounded).toString()).commit();
            }
        } catch (Exception ignored) { }
    }

    private boolean fireTimed(JSONObject r) {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            intent.putExtra("pageId", r.optString("pageId", ""));
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
            intent.setData(Uri.parse("offidia://note/" + r.optString("pageId", "") + "/" + r.optString("blockId", "")));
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

    private static boolean validPkg(String s) { // Mirror of JS validPkg (todo-remind.js)
        return s != null && s.length() >= 3 && s.length() <= 128 && s.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+");
    }

    private static void addRule(JSONArray out, JSONObject rm, String pageId, String blockId, String title, String htmlText) throws Exception {
        if (rm == null) return;
        JSONObject trig = rm.optJSONObject("trigger");
        if (trig == null || !"open".equals(trig.optString("when", ""))) return;
        String pkg = trig.optString("pkg", "");
        if (!validPkg(pkg)) return;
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

    private static void addChipRules(JSONArray out, String pageId, String blockId, String title, String html, Set<String> seenSigs) throws Exception {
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
            if (!validPkg(pkg)) continue;
            String text = clip60(!txt.isEmpty() ? stripHtml(txt) : stripHtml(html));
            String strippedTxt = stripHtml(txt);
            String sig = iso + "|" + pkg + "|" + (!strippedTxt.isEmpty() ? strippedTxt : text); // Synced copies repeat the same chip: first copy wins (JS collectAppTriggers mirrors this)
            if (seenSigs != null && !seenSigs.add(sig)) continue;
            String key = "chip:" + blockId + "|" + iso + "|trig:" + pkg;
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
        Set<String> chipSigs = new HashSet<>();
        for (int i = 0; i < pages.length(); i++) {
            JSONObject p = pages.optJSONObject(i);
            if (p == null || p.optBoolean("tpl", false) || p.optBoolean("tplEdit", false)) continue; // Template-edit working copies never fire (JS tplEditIds)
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
                addChipRules(out, pid, bid, title, html, chipSigs);
                addChipRules(out, pid, bid, title, b.optString("caption", ""), chipSigs);
                JSONArray rows = b.optJSONArray("rows"); // Table-cell chips (JS blockHtmls includes rows)
                if (rows != null) for (int ri = 0; ri < rows.length(); ri++) { JSONArray row = rows.optJSONArray(ri); if (row == null) continue; for (int ci = 0; ci < row.length(); ci++) { Object cell = row.opt(ci); if (cell instanceof String) addChipRules(out, pid, bid, title, (String) cell, chipSigs); } }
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
            intent.setData(Uri.parse("offidia://note/" + rule.optString("pageId", "") + "/" + rule.optString("blockId", ""))); // Unique data per block: tap intents for two reminders on one page must not collide
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, fp.hashCode(), intent, piFlags);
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
        for (int i = 0; i < t.length() && lines.size() < 4; i += maxChars) lines.add(t.substring(i, Math.min(t.length(), i + maxChars)));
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
