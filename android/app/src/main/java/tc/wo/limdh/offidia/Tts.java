package tc.wo.limdh.offidia;

import android.content.Context;
import android.speech.tts.TextToSpeech;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Shared Android TextToSpeech helper: speaks reminders without needing a WebView user gesture. */
public class Tts {
    private static TextToSpeech tts;
    private static boolean ready = false;
    private static boolean failed = false;
    private static final List<String> queue = new ArrayList<>();

    public static synchronized void speak(Context ctx, String text) {
        if (text == null) return;
        final String t = text.replaceAll("\\s+", " ").trim();
        if (t.isEmpty() || failed) return;
        if (tts == null) {
            Context app = ctx.getApplicationContext();
            tts = new TextToSpeech(app, status -> {
                synchronized (Tts.class) {
                    if (status != TextToSpeech.SUCCESS) { failed = true; return; }
                    ready = true;
                    for (String s : queue) sayLocked(s);
                    queue.clear();
                }
            });
        }
        if (!ready) { if (queue.size() < 4) queue.add(t); return; }
        sayLocked(t);
    }

    private static void sayLocked(String text) {
        try {
            Locale loc = Locale.getDefault();
            if (text.matches(".*[\\u0980-\\u09FF].*")) {
                Locale bn = new Locale("bn", "IN");
                if (tts.isLanguageAvailable(bn) >= TextToSpeech.LANG_AVAILABLE) loc = bn;
            }
            tts.setLanguage(loc);
            tts.setSpeechRate(1.0f);
            tts.speak(text, TextToSpeech.QUEUE_ADD, null, "offidia" + System.currentTimeMillis());
        } catch (Exception ignored) { }
    }
}
