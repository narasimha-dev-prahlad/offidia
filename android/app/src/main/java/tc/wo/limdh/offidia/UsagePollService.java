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
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class UsagePollService extends Service {
    static volatile boolean running = false;
    private static final String CHANNEL = "offidia_triggers";
    private static final String CHANNEL_HIGH = "offidia_triggers_loud";
    private static final long REPEAT_MS = 600000L;
    private static final int FGS_ID = 7411;

    static String fpOf(JSONObject r) {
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
    private String currentForeground = "";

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
            currentForeground = latest;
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
                prefs.edit().putLong("last_" + fp, now).apply();
                fire(m, fp);
            }
        } catch (Exception ignored) {
            // Poll loop must survive bad prefs/rules/events.
        }
    }

    private void fire(JSONObject rule, String fp) {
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
            if (nm != null) nm.notify(fp.hashCode(), n);
        } catch (Exception ignored) { }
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
