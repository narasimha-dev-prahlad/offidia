package tc.wo.limdh.offidia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/** Exact-alarm wake for a forceful timed reminder: opens the full-screen alarm or starts the ring service. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            if (intent == null) return;
            String key = intent.getStringExtra("key"), fp = intent.getStringExtra("fp");
            if (key == null || key.isEmpty()) return;
            if (fp == null || fp.isEmpty()) fp = key;
            SharedPreferences prefs = context.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            if (prefs.getBoolean("done_" + fp, false) || prefs.getBoolean("done_" + key, false)) return;
            long now = System.currentTimeMillis();
            if (prefs.getLong("snooze_" + fp, 0) > now || prefs.getLong("snooze_" + key, 0) > now) return;
            String title = intent.getStringExtra("title"), txt = intent.getStringExtra("txt"), pageId = intent.getStringExtra("pageId"), blockId = intent.getStringExtra("blockId");
            String actionKind = intent.getStringExtra("actionKind"), actionValue = intent.getStringExtra("actionValue"), actionLabel = intent.getStringExtra("actionLabel");
            try {
                Intent act = UsagePollService.ringActivityIntent(context, key, fp, title == null ? "" : title, txt == null ? "" : txt, pageId == null ? "" : pageId, blockId == null ? "" : blockId, actionKind == null ? "" : actionKind, actionValue == null ? "" : actionValue, actionLabel == null ? "" : actionLabel);
                context.startActivity(act);
            } catch (Exception e) {
                RingService.start(context, key, fp, title == null ? "" : title, txt == null ? "" : txt, pageId == null ? "" : pageId, blockId == null ? "" : blockId, actionKind == null ? "" : actionKind, actionValue == null ? "" : actionValue, actionLabel == null ? "" : actionLabel);
            }
        } catch (Exception ignored) { }
    }
}
