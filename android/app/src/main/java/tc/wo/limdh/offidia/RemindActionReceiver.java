package tc.wo.limdh.offidia;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/** Done/Snooze actions from app-open reminder notifications. State lives in offidia_native_rules prefs; JS consumes pending_done on next app open. */
public class RemindActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            String action = intent.getStringExtra("action");
            String fp = intent.getStringExtra("fp");
            String key = intent.getStringExtra("key");
            if (fp == null || fp.isEmpty() || action == null) return;
            SharedPreferences prefs = context.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            long now = System.currentTimeMillis();
            SharedPreferences.Editor ed = prefs.edit();
            JSONObject entry = new JSONObject();
            entry.put("key", key == null ? "" : key);
            entry.put("fp", fp);
            entry.put("action", action);
            if ("done".equals(action)) {
                ed.putBoolean("done_" + fp, true);
                ed.remove("snooze_" + fp);
            } else if ("snooze".equals(action)) {
                long until = now + 600000L;
                ed.putLong("snooze_" + fp, until);
                entry.put("until", until);
            } else {
                return;
            }
            // Serialized read-modify-write so two taps cannot drop each other's entry
            synchronized (RemindActionReceiver.class) {
                JSONArray pending;
                try { pending = new JSONArray(prefs.getString("pending_done", "[]")); } catch (Exception e) { pending = new JSONArray(); }
                if (pending.length() > 100) pending = new JSONArray(); // Bounded: never grow without limit
                pending.put(entry);
                ed.putString("pending_done", pending.toString()).commit(); // Same editor: done_/snooze_ writes above persist with the handoff (they were built on ed but never committed)
            }
            if ("done".equals(action)) {
                try { RingService.stopIf(context, fp); RingService.stopIf(context, key == null ? "" : key); } catch (Exception ignored) { }
            }
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(fp.hashCode());
        } catch (Exception ignored) {
            // Action handling must never crash the receiver.
        }
    }
}
