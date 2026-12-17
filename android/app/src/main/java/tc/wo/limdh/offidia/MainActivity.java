package tc.wo.limdh.offidia;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OffidiaCredentials.class);
        registerPlugin(OffidiaAuth.class);
        registerPlugin(OffidiaNative.class);
        super.onCreate(savedInstanceState);
    }
}
