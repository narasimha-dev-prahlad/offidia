package tc.wo.limdh.offidia;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OffidiaCredentials.class);
        registerPlugin(OffidiaAuth.class);
        registerPlugin(OffidiaNative.class);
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
