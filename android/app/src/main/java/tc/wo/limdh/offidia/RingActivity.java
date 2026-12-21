package tc.wo.limdh.offidia;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Full-screen forceful reminder: big reminder text, optional action button, Done. */
public class RingActivity extends Activity {
    private String key = "", fp = "", pageId = "", blockId = "", actionKind = "", actionValue = "", actionLabel = "";

    private String str(Intent i, String k) { if (i == null) return ""; String v = i.getStringExtra(k); return v == null ? "" : v; }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent i = getIntent();
        key = str(i, "key"); fp = str(i, "fp"); if (fp.isEmpty()) fp = key;
        pageId = str(i, "pageId"); blockId = str(i, "blockId");
        actionKind = str(i, "actionKind"); actionValue = str(i, "actionValue"); actionLabel = str(i, "actionLabel");
        String title = str(i, "title"); if (title.isEmpty()) title = "Offidia";
        String txt = str(i, "txt");
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else { getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON); }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int pad = (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24, getResources().getDisplayMetrics());
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#191919"));
        root.setPadding(pad, pad, pad, pad);
        TextView k = new TextView(this); k.setText("⏰ Forceful reminder"); k.setTextColor(Color.parseColor("#E8751A")); k.setTextSize(15); root.addView(k);
        TextView tv = new TextView(this); tv.setText(title); tv.setTextColor(Color.WHITE); tv.setTextSize(24); tv.setPadding(0, pad / 2, 0, pad / 2); root.addView(tv);
        if (!txt.isEmpty()) { TextView b = new TextView(this); b.setText(txt); b.setTextColor(Color.WHITE); b.setTextSize(19); b.setPadding(0, 0, 0, pad); root.addView(b); }
        if (!actionKind.isEmpty() && !actionValue.isEmpty()) {
            Button act = new Button(this);
            act.setText(actionLabel.isEmpty() ? ("call".equals(actionKind) ? "Call" : "email".equals(actionKind) ? "Email" : "Open") : actionLabel);
            act.setTextSize(18);
            act.setOnClickListener(v -> {
                try { RingService.stopIf(RingActivity.this, fp); } catch (Exception ignored) { }
                try { startActivity(UsagePollService.actionIntent(RingActivity.this, actionKind, actionValue, actionLabel, pageId, blockId)); } catch (Exception ignored) { }
                finish();
            });
            root.addView(act);
        }
        Button done = new Button(this);
        done.setText("Done");
        done.setTextSize(20);
        done.setOnClickListener(v -> {
            Intent br = new Intent(RingActivity.this, RemindActionReceiver.class);
            br.setAction("tc.wo.limdh.offidia.DONE." + fp);
            br.putExtra("action", "done"); br.putExtra("fp", fp); br.putExtra("key", key); br.putExtra("pageId", pageId);
            sendBroadcast(br);
            finish();
        });
        root.addView(done);
        setContentView(root);
    }
}
