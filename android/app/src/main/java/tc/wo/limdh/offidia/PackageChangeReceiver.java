package tc.wo.limdh.offidia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/** Marks the installed-app list dirty when packages are added, removed or replaced. */
public class PackageChangeReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(OffidiaNative.PREFS, Context.MODE_PRIVATE);
            prefs.edit().putBoolean("apps_dirty", true).apply();
        } catch (Exception ignored) { }
    }
}
