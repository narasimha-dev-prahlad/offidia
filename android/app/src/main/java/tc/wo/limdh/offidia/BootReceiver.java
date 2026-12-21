package tc.wo.limdh.offidia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String act = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(act) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(act)) return;
        SharedPreferences prefs = context.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
        String timed = prefs.getString("timed_json", "");
        UsagePollService.scheduleForceAlarms(context, timed);
        boolean hasTimed = timed != null && !timed.isEmpty() && !timed.equals("[]");
        if (!prefs.getBoolean("enabled", false) && !hasTimed) return;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, UsagePollService.class));
        } catch (Exception ignored) {
            // Boot FGS start can be refused by the OS; monitor restarts on next app open.
        }
    }
}
