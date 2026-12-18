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
        if (getIntent() != null) OffidiaNative.noteLaunch(getIntent().getStringExtra("pageId"));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) OffidiaNative.noteLaunch(intent.getStringExtra("pageId"));
    }
}
