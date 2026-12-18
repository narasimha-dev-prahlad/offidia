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
import java.util.UUID;
import org.json.JSONObject;

/** Microphone foreground service for audio notes: recording must survive screen-off and WebView pause, which a WebView MediaRecorder cannot. Result hand-off: pending_recording prefs JSON, consumed by OffidiaNative.consumeAudioRecord. */
public class AudioRecordService extends Service {
    static final String CHANNEL = "offidia_recording";
    static final int NOTIF_ID = 7413;
    static final String ACTION_STOP = "tc.wo.limdh.offidia.AUDIO_STOP";
    static final String ACTION_PAUSE = "tc.wo.limdh.offidia.AUDIO_PAUSE";
    static final String ACTION_RESUME = "tc.wo.limdh.offidia.AUDIO_RESUME";
    static final String ACTION_DISCARD = "tc.wo.limdh.offidia.AUDIO_DISCARD";
    private static final String MIME = "audio/mp4";

    static volatile boolean running = false;
    static volatile boolean cancelled = false;
    static volatile boolean paused = false;
    static volatile boolean starting = false;
    static final java.util.concurrent.atomic.AtomicBoolean uploading = new java.util.concurrent.atomic.AtomicBoolean(false);
    static volatile File outFile = null;
    private static MediaRecorder recorder = null;
    private static String pageId = "";
    private static String anchorId = "";
    private static String recId = "";
    private static String nameBase = "";
    private static long segStartElapsed = 0;
    private static long elapsedBaseMs = 0;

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
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopAndSave();
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) { pauseRecording(); return START_NOT_STICKY; }
        if (ACTION_RESUME.equals(action)) { resumeRecording(); return START_NOT_STICKY; }
        if (ACTION_DISCARD.equals(action)) { discardRecording(); return START_NOT_STICKY; }
        pageId = intent == null ? "" : intent.getStringExtra("pageId");
        anchorId = intent == null ? "" : intent.getStringExtra("anchorId");
        nameBase = cleanBase(intent == null ? null : intent.getStringExtra("nameBase"));
        if (pageId == null) pageId = "";
        if (anchorId == null) anchorId = "";
        cancelled = false;
        paused = false;
        elapsedBaseMs = 0;
        starting = true;
        try {
            startRecording();
            starting = false;
        } catch (Exception e) {
            starting = false;
            running = false;
            releaseRecorder();
            writePending(errorJson(e.getMessage() == null ? "" : e.getMessage()));
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void startRecording() throws Exception {
        recId = UUID.randomUUID().toString();
        outFile = new File(getCacheDir(), "audio-" + System.currentTimeMillis() + ".m4a");
        recorder = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
        recorder.setAudioSamplingRate(44100);
        recorder.setAudioEncodingBitRate(64000);
        recorder.setOutputFile(outFile.getAbsolutePath());
        recorder.prepare();
        segStartElapsed = SystemClock.elapsedRealtime();
        applyForeground(buildNotification());
        recorder.start();
        running = true;
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, NOTIF_ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_notification)
            .setContentTitle(paused ? "Recording paused" : "Recording audio")
            .setContentText("Offidia is recording in \"Audio notes\"")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setWhen(System.currentTimeMillis() - elapsedMs())
            .setUsesChronometer(!paused)
            .setContentIntent(openPi);
        b.addAction(0, paused ? "Resume" : "Pause", servicePi(paused ? ACTION_RESUME : ACTION_PAUSE, NOTIF_ID + 1));
        b.addAction(0, "Stop", servicePi(ACTION_STOP, NOTIF_ID));
        b.addAction(0, "Discard", servicePi(ACTION_DISCARD, NOTIF_ID + 2));
        return b.build();
    }

    private PendingIntent servicePi(String action, int code) {
        Intent i = new Intent(this, AudioRecordService.class).setAction(action);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void applyForeground(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIF_ID, n);
        }
    }

    private static long elapsedMs() {
        return elapsedBaseMs + (paused ? 0 : SystemClock.elapsedRealtime() - segStartElapsed);
    }

    private void pauseRecording() {
        if (!running || paused || recorder == null) return;
        try { recorder.pause(); } catch (Exception ignored) { return; }
        elapsedBaseMs = elapsedMs();
        paused = true;
        applyForeground(buildNotification());
    }

    private void resumeRecording() {
        if (!running || !paused || recorder == null) return;
        segStartElapsed = SystemClock.elapsedRealtime();
        try { recorder.resume(); } catch (Exception ignored) { paused = true; return; }
        paused = false;
        applyForeground(buildNotification());
    }

    private void discardRecording() {
        cancelled = true;
        releaseRecorder();
        running = false;
        paused = false;
        if (uploading.get()) { stopSelf(); return; } // Upload in flight: it checks `cancelled` before writing; deleting its file mid-PUT would corrupt it
        if (outFile != null) outFile.delete();
        synchronized (RemindActionReceiver.class) { // Clear pending only if it names this recording; a stranded earlier recording keeps its retry chance
            try {
                String have = new org.json.JSONObject(prefs().getString("pending_recording", "")).optString("id", "");
                if (have.isEmpty() || have.equals(recId)) prefs().edit().remove("pending_recording").commit();
            } catch (Exception ignored) { }
        }
        try { stopForeground(STOP_FOREGROUND_REMOVE); } catch (Exception ignored) { }
        stopSelf();
    }

    static String cleanBase(String s) {
        if (s == null) return "";
        String t = s.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").replaceAll("\\s+", " ").trim();
        return t.length() > 60 ? t.substring(0, 60).trim() : t;
    }

    static String resultName() {
        return (nameBase == null || nameBase.isEmpty() ? "Audio recording" : nameBase) + ".m4a";
    }

    private void stopAndSave() {
        releaseRecorder();
        boolean wasCancelled = cancelled;
        running = false;
        paused = false;
        final File f = outFile;
        if (wasCancelled || f == null || !f.exists()) {
            if (f != null && wasCancelled) f.delete();
            stopSelf();
            return;
        }
        try { // Saving state first: if the process dies mid-upload, JS finds the file path here and can embed or retry
            JSONObject saving = baseJson();
            saving.put("state", "saving");
            saving.put("path", f.getAbsolutePath());
            saving.put("size", f.length());
            writePending(saving);
        } catch (Exception ignored) { }
        final String uploadId = recId, uploadName = resultName(), uploadPage = pageId, uploadAnchor = anchorId;
        new Thread(() -> {
            while (!uploading.compareAndSet(false, true)) {
                try { Thread.sleep(250); } catch (InterruptedException e) { break; }
            }
            try { uploadAndFinish(getApplicationContext(), f, uploadId, uploadName, uploadPage, uploadAnchor); } catch (Exception ignored) { } finally { uploading.set(false); }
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
        paused = false;
        if (wasRunning && !wasCancelled && outFile != null && outFile.exists()) {
            try { // Process going away mid-recording: keep the file reachable for JS, no upload attempt
                JSONObject r = baseJson();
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

    private static JSONObject baseJson() throws Exception {
        JSONObject r = new JSONObject();
        r.put("id", recId == null ? "" : recId);
        r.put("mime", MIME);
        r.put("name", resultName());
        r.put("pageId", pageId == null ? "" : pageId);
        r.put("anchorId", anchorId == null ? "" : anchorId);
        return r;
    }

    private static JSONObject errorJson(String msg) {
        try { JSONObject r = baseJson(); r.put("error", msg); return r; } catch (Exception e) { return new JSONObject(); }
    }

    private void writePending(JSONObject r) {
        writePending(getApplicationContext(), r);
    }

    private static void writePending(Context ctx, JSONObject r) {
        synchronized (RemindActionReceiver.class) { // Same lock as pending_done: one prefs writer at a time
            ctx.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE).edit().putString("pending_recording", r.toString()).commit();
        }
    }

    /** Re-upload a stranded recording (pending has a path but no hash). No-op while an upload runs or nothing is stranded. Fields are read from prefs into locals only: never shared statics, so a concurrent recording cannot cross-attribute the result. */
    static void retryPendingUpload(Context ctx) {
        if (!uploading.compareAndSet(false, true)) return;
        boolean launched = false;
        try {
            SharedPreferences pr = ctx.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            String raw = pr.getString("pending_recording", "");
            if (raw != null && !raw.isEmpty()) {
                JSONObject o = new JSONObject(raw);
                String path = o.optString("path", "");
                if (o.optString("hash", "").isEmpty() && !path.isEmpty()) {
                    File f = new File(path);
                    String root = ctx.getCacheDir().getCanonicalPath();
                    if (f.exists() && f.getCanonicalPath().startsWith(root + File.separator)) {
                        final String id = o.optString("id", ""), name = o.optString("name", ""), pid = o.optString("pageId", ""), aid = o.optString("anchorId", "");
                        new Thread(() -> {
                            try { uploadAndFinish(ctx, f, id, name, pid, aid); } catch (Exception ignored) { } finally { uploading.set(false); }
                        }).start();
                        launched = true;
                    }
                }
            }
        } catch (Exception ignored) { }
        if (!launched) uploading.set(false);
    }

    private void uploadAndFinish(File f) {
        uploadAndFinish(getApplicationContext(), f, recId, resultName(), pageId, anchorId);
    }

    private static JSONObject baseJsonFor(String id, String name, String pid, String aid) throws Exception {
        JSONObject r = new JSONObject();
        r.put("id", id == null ? "" : id);
        r.put("mime", MIME);
        r.put("name", name == null || name.isEmpty() ? "Audio recording.m4a" : name);
        r.put("pageId", pid == null ? "" : pid);
        r.put("anchorId", aid == null ? "" : aid);
        return r;
    }

    /** Upload to the app server (R2-backed asset route) with the stored Bearer token; on success the file is deleted. Any failure keeps the file for the JS base64 fallback. The hash enters the result only after a 2xx PUT. All attribution fields are caller snapshots, never shared statics. */
    private static void uploadAndFinish(Context ctx, File f, String id, String name, String pid, String aid) {
        boolean suppress = cancelled && recId != null && recId.equals(id); // Discarded/cancelled while uploading: do not resurrect pending
        try {
            String hash = sha256Hex(f);
            SharedPreferences pr = ctx.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            String base = pr.getString("sync_base", "");
            String token = pr.getString("sync_token", "");
            JSONObject r = baseJsonFor(id, name, pid, aid);
            r.put("size", f.length());
            r.put("path", f.getAbsolutePath());
            boolean uploaded = false;
            if (!base.isEmpty() && hash != null) {
                if (token.isEmpty()) token = freshToken(pr);
                int code = token != null && !token.isEmpty() ? putAsset(base, token, hash, f) : -1;
                if (code == 401 || code == 403) {
                    String nt = freshToken(pr);
                    if (nt != null && !nt.isEmpty() && !nt.equals(token)) code = putAsset(base, nt, hash, f);
                }
                uploaded = code >= 200 && code < 300;
            }
            if (uploaded) {
                r.put("hash", hash);
                r.remove("path");
                if (!suppress) writePending(ctx, r); // Durable before delete: death here keeps the hash reachable
                f.delete();
            } else if (!suppress) {
                writePending(ctx, r);
            }
        } catch (Exception e) {
            try {
                JSONObject r = baseJsonFor(id, name, pid, aid);
                r.put("path", f.getAbsolutePath());
                r.put("size", f.length());
                if (!suppress) writePending(ctx, r);
            } catch (Exception ignored) { }
        }
    }

    /** Fresh ID token from the signed-in Firebase session (same pattern as UsagePollService.freshToken). Poller thread only: blocking await. */
    private static String freshToken(SharedPreferences pr) {
        try {
            com.google.firebase.auth.FirebaseUser user = com.google.firebase.auth.FirebaseAuth.getInstance().getCurrentUser();
            if (user == null) return null;
            String t = com.google.android.gms.tasks.Tasks.await(user.getIdToken(false), 10, java.util.concurrent.TimeUnit.SECONDS).getToken();
            if (t != null && !t.isEmpty()) { pr.edit().putString("sync_token", t).commit(); return t; }
        } catch (Exception ignored) { }
        return null;
    }

    private static int putAsset(String base, String token, String hash, File f) throws Exception {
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
        String fn = f.getName();
        if (!fn.startsWith("audio-") || !fn.endsWith(".m4a")) throw new Exception("not a recording");
        if (f.length() > 32L * 1024 * 1024) throw new Exception("too large");
        try (InputStream in = new FileInputStream(f); java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream()) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        }
    }
}
