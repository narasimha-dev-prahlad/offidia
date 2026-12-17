package tc.wo.limdh.offidia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        SharedPreferences prefs = context.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", false)) return;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, UsagePollService.class));
        } catch (Exception ignored) {
            // Boot FGS start can be refused by the OS; monitor restarts on next app open.
        }
    }
}
