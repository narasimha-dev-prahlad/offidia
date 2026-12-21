package tc.wo.limdh.offidia;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        OffidiaOta.bootGuard(this); // OTA trial-shell rollback must run before the Bridge loads the WebView
        registerPlugin(OffidiaAuth.class); // OffidiaCredentials (WebDAV vault) removed: mobile is Mongo-only, no JS caller remains
        registerPlugin(OffidiaNative.class);
        registerPlugin(OffidiaOta.class);
        super.onCreate(savedInstanceState);
        try { // Match the splash color: an unset WebView background is pure black before the HTML paints (dark theme looks like a dead screen)
            if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().setBackgroundColor(androidx.core.content.ContextCompat.getColor(this, R.color.splash_bg));
        } catch (Exception ignored) { }
        if (getIntent() != null) OffidiaNative.noteLaunch(getIntent().getStringExtra("pageId"));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) OffidiaNative.noteLaunch(intent.getStringExtra("pageId"));
    }
}
