package tc.wo.limdh.offidia;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import org.json.JSONObject;

/** Microphone foreground service for audio notes: recording must survive screen-off and WebView pause, which a WebView MediaRecorder cannot. Result hand-off: pending_recording prefs JSON, consumed by OffidiaNative.consumeAudioRecord. */
public class AudioRecordService extends Service {
    static final String CHANNEL = "offidia_recording";
    static final int NOTIF_ID = 7413;
    static final String ACTION_STOP = "tc.wo.limdh.offidia.AUDIO_STOP";
    private static final String MIME = "audio/mp4";

    static volatile boolean running = false;
    static volatile boolean cancelled = false;
    static volatile File outFile = null;
    private static MediaRecorder recorder = null;
    private static String pageId = "";
    private static String anchorId = "";
    private static long startedAt = 0;

    private SharedPreferences prefs() {
        return getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Audio recording", NotificationManager.IMPORTANCE_LOW));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopAndSave();
            return START_NOT_STICKY;
        }
        pageId = intent == null ? "" : intent.getStringExtra("pageId");
        anchorId = intent == null ? "" : intent.getStringExtra("anchorId");
        if (pageId == null) pageId = "";
        if (anchorId == null) anchorId = "";
        cancelled = false;
        try {
            startRecording();
        } catch (Exception e) {
            running = false;
            releaseRecorder();
            writePending(errorJson(e.getMessage() == null ? "" : e.getMessage()));
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void startRecording() throws Exception {
        outFile = new File(getCacheDir(), "audio-" + System.currentTimeMillis() + ".m4a");
        recorder = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
        recorder.setAudioSamplingRate(44100);
        recorder.setAudioEncodingBitRate(64000);
        recorder.setOutputFile(outFile.getAbsolutePath());
        recorder.prepare();
        startedAt = SystemClock.elapsedRealtime();
        Notification n = buildNotification();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIF_ID, n);
        }
        recorder.start();
        running = true;
    }

    private Notification buildNotification() {
        Intent stop = new Intent(this, AudioRecordService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, NOTIF_ID, stop, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, NOTIF_ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_notification)
            .setContentTitle("Recording audio")
            .setContentText("Offidia is recording in \"Audio notes\"")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setWhen(System.currentTimeMillis() - (SystemClock.elapsedRealtime() - startedAt))
            .setUsesChronometer(true)
            .setContentIntent(openPi)
            .addAction(0, "Stop", stopPi)
            .build();
    }

    private void stopAndSave() {
        releaseRecorder();
        boolean wasCancelled = cancelled;
        running = false;
        final File f = outFile;
        if (wasCancelled || f == null || !f.exists()) {
            if (f != null && wasCancelled) f.delete();
            stopSelf();
            return;
        }
        new Thread(() -> {
            uploadAndFinish(f);
            try { stopForeground(STOP_FOREGROUND_REMOVE); } catch (Exception ignored) { }
            stopSelf();
        }).start();
    }

    @Override
    public void onDestroy() {
        boolean wasRunning = running;
        boolean wasCancelled = cancelled;
        releaseRecorder();
        running = false;
        if (wasRunning && !wasCancelled && outFile != null && outFile.exists()) {
            try { // Process going away mid-recording: keep the file reachable for JS, no upload attempt
                JSONObject r = baseJson(null);
                r.put("path", outFile.getAbsolutePath());
                writePending(r);
            } catch (Exception ignored) { }
        }
        super.onDestroy();
    }

    private void releaseRecorder() {
        if (recorder != null) {
            try { recorder.stop(); } catch (Exception ignored) { }
            try { recorder.release(); } catch (Exception ignored) { }
            recorder = null;
        }
    }

    private JSONObject baseJson(String hash) throws Exception {
        JSONObject r = new JSONObject();
        if (hash != null) r.put("hash", hash);
        r.put("mime", MIME);
        r.put("pageId", pageId);
        r.put("anchorId", anchorId);
        return r;
    }

    private JSONObject errorJson(String msg) {
        try { JSONObject r = baseJson(null); r.put("error", msg); return r; } catch (Exception e) { return new JSONObject(); }
    }

    private void writePending(JSONObject r) {
        synchronized (RemindActionReceiver.class) { // Same lock as pending_done: one prefs writer at a time
            prefs().edit().putString("pending_recording", r.toString()).commit();
        }
    }

    /** Upload to the app server (R2-backed asset route) with the stored Bearer token; on success the file is deleted. Any failure keeps the file for the JS base64 fallback. */
    private void uploadAndFinish(File f) {
        try {
            String hash = sha256Hex(f);
            SharedPreferences pr = prefs();
            String base = pr.getString("sync_base", "");
            String token = pr.getString("sync_token", "");
            JSONObject r = baseJson(hash);
            r.put("size", f.length());
            r.put("name", "Audio recording.m4a");
            r.put("path", f.getAbsolutePath());
            boolean uploaded = false;
            if (!base.isEmpty() && hash != null) {
                if (token.isEmpty()) token = freshToken(pr);
                int code = !token.isEmpty() ? putAsset(base, token, hash, f) : -1;
                if (code == 401 || code == 403) {
                    String nt = freshToken(pr);
                    if (nt != null && !nt.isEmpty() && !nt.equals(token)) code = putAsset(base, nt, hash, f);
                }
                uploaded = code >= 200 && code < 300;
            }
            if (uploaded) {
                r.remove("path");
                f.delete();
            }
            writePending(r);
        } catch (Exception e) {
            try {
                JSONObject r = baseJson(null);
                r.put("path", f.getAbsolutePath());
                r.put("size", f.length());
                r.put("name", "Audio recording.m4a");
                writePending(r);
            } catch (Exception ignored) { }
        }
    }

    /** Fresh ID token from the signed-in Firebase session (same pattern as UsagePollService.freshToken). Poller thread only: blocking await. */
    private String freshToken(SharedPreferences pr) {
        try {
            com.google.firebase.auth.FirebaseUser user = com.google.firebase.auth.FirebaseAuth.getInstance().getCurrentUser();
            if (user == null) return null;
            String t = com.google.android.gms.tasks.Tasks.await(user.getIdToken(false), 10, java.util.concurrent.TimeUnit.SECONDS).getToken();
            if (t != null && !t.isEmpty()) { pr.edit().putString("sync_token", t).commit(); return t; }
        } catch (Exception ignored) { }
        return null;
    }

    private int putAsset(String base, String token, String hash, File f) throws Exception {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(base + "/api/assets/" + hash + "?mime=" + URLEncoder.encode(MIME, "UTF-8")).openConnection();
            con.setConnectTimeout(15000);
            con.setReadTimeout(120000);
            con.setRequestMethod("PUT");
            con.setDoOutput(true);
            con.setRequestProperty("Authorization", "Bearer " + token);
            con.setRequestProperty("Content-Type", MIME);
            con.setFixedLengthStreamingMode(f.length());
            try (InputStream in = new FileInputStream(f); OutputStream out = con.getOutputStream()) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return con.getResponseCode();
        } finally {
            if (con != null) con.disconnect();
        }
    }

    private static String sha256Hex(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /** JS fallback reads the kept file as base64 (upload failed/offline). Cache-dir confined. */
    static String readFileBase64(File cacheDir, String path) throws Exception {
        File f = new File(path);
        String root = cacheDir.getCanonicalPath();
        String full = f.getCanonicalPath();
        if (!full.startsWith(root + File.separator)) throw new Exception("outside cache");
        if (!f.exists()) throw new Exception("not found");
        if (f.length() > 32L * 1024 * 1024) throw new Exception("too large");
        try (InputStream in = new FileInputStream(f); java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream()) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        }
    }
}
