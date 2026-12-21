package tc.wo.limdh.offidia;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Forceful reminder alarm: loops the alarm ringtone and vibration in a foreground service until Done. */
public class RingService extends Service {
    static final String CHANNEL_RING = "offidia_ring";
    private static final int FGS_ID = 7412;
    static volatile boolean running = false;
    static volatile String activeKey = "";
    static volatile String activeFp = "";

    private MediaPlayer player;
    private Ringtone ringtone;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;

    static void start(Context ctx, String key, String fp, String title, String txt, String pageId, String blockId, String actionKind, String actionValue, String actionLabel) {
        Intent i = new Intent(ctx, RingService.class);
        i.putExtra("key", key == null ? "" : key);
        i.putExtra("fp", fp == null ? "" : fp);
        i.putExtra("title", title == null ? "" : title);
        i.putExtra("txt", txt == null ? "" : txt);
        i.putExtra("pageId", pageId == null ? "" : pageId);
        i.putExtra("blockId", blockId == null ? "" : blockId);
        i.putExtra("actionKind", actionKind == null ? "" : actionKind);
        i.putExtra("actionValue", actionValue == null ? "" : actionValue);
        i.putExtra("actionLabel", actionLabel == null ? "" : actionLabel);
        try { ContextCompat.startForegroundService(ctx, i); } catch (Exception ignored) { }
    }

    /** Stop the ring only when the key/fp matches the alarm currently ringing. */
    static void stopIf(Context ctx, String keyOrFp) {
        if (keyOrFp == null || keyOrFp.isEmpty()) return;
        String k = keyOrFp.replaceAll("\\|(due|todo)$", "");
        String ak = activeKey == null ? "" : activeKey.replaceAll("\\|(due|todo)$", "");
        String af = activeFp == null ? "" : activeFp;
        if (k.equals(ak) || keyOrFp.equals(af) || k.equals(af) || (!af.isEmpty() && af.startsWith(k + "|"))) {
            try { ctx.stopService(new Intent(ctx, RingService.class)); } catch (Exception ignored) { }
        }
    }

    private static String str(Intent i, String k) { String v = i.getStringExtra(k); return v == null ? "" : v; }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(); return START_NOT_STICKY; }
        String key = str(intent, "key");
        if (key.isEmpty()) { stopSelf(); return START_NOT_STICKY; }
        String fp = str(intent, "fp"); if (fp.isEmpty()) fp = key;
        String title = str(intent, "title"); if (title.isEmpty()) title = "Offidia";
        String txt = str(intent, "txt");
        String pageId = str(intent, "pageId");
        String blockId = str(intent, "blockId");
        String actionKind = str(intent, "actionKind");
        String actionValue = str(intent, "actionValue");
        String actionLabel = str(intent, "actionLabel");
        activeKey = key; activeFp = fp; running = true;
        createChannel();
        Notification notif = buildNotification(key, fp, title, txt, pageId, blockId, actionKind, actionValue, actionLabel);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(FGS_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(FGS_ID, notif);
        } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        startSound();
        return START_NOT_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_RING, "Forceful alarm", NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(null, null); // Sound is looped by this service, not by the channel
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification(String key, String fp, String title, String txt, String pageId, String blockId, String actionKind, String actionValue, String actionLabel) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent actIntent = UsagePollService.actionIntent(this, actionKind, actionValue, actionLabel, pageId, blockId);
        PendingIntent contentPi = PendingIntent.getActivity(this, fp.hashCode(), actIntent, piFlags);
        Intent full = UsagePollService.ringActivityIntent(this, key, fp, title, txt, pageId, blockId, actionKind, actionValue, actionLabel);
        PendingIntent fullPi = PendingIntent.getActivity(this, fp.hashCode() ^ 0x5f5f5f5f, full, piFlags);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_RING)
            .setSmallIcon(R.drawable.ic_launcher_notification)
            .setContentTitle("⏰ " + title)
            .setContentText(txt.isEmpty() ? "Forceful reminder" : txt)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(txt))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(contentPi)
            .setFullScreenIntent(fullPi, true)
            .addAction(0, "Done", UsagePollService.actionPi(this, fp, "done", key, "", pageId, blockId));
        if (!actionKind.isEmpty() && !actionValue.isEmpty()) {
            String lbl = actionLabel.isEmpty() ? ("call".equals(actionKind) ? "Call" : "email".equals(actionKind) ? "Email" : "Open") : actionLabel;
            b.addAction(0, lbl, contentPi);
        }
        return b.build();
    }

    private void startSound() {
        stopSound();
        try {
            AudioAttributes attrs = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (uri != null) {
                player = new MediaPlayer();
                player.setAudioAttributes(attrs);
                player.setDataSource(this, uri);
                player.setLooping(true);
                player.prepare();
                player.start();
            }
        } catch (Exception e) {
            player = null;
            try {
                Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                ringtone = RingtoneManager.getRingtone(this, uri);
                if (ringtone != null) { if (Build.VERSION.SDK_INT >= 28) ringtone.setLooping(true); ringtone.play(); }
            } catch (Exception ignored) { }
        }
        try {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = {0, 800, 400};
                if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                else vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) { }
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) { wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "offidia:ring"); wakeLock.acquire(2 * 60 * 60 * 1000L); }
        } catch (Exception ignored) { }
    }

    private void stopSound() {
        try { if (player != null) { if (player.isPlaying()) player.stop(); player.release(); } } catch (Exception ignored) { }
        player = null;
        try { if (ringtone != null) { ringtone.stop(); } } catch (Exception ignored) { }
        ringtone = null;
        try { if (vibrator != null) vibrator.cancel(); } catch (Exception ignored) { }
        vibrator = null;
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) { }
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        stopSound();
        running = false; activeKey = ""; activeFp = "";
        super.onDestroy();
    }
}
