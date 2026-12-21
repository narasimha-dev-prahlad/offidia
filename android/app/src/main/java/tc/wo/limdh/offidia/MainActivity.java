package tc.wo.limdh.offidia;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "OffidiaWeb";
    private static final long STUCK_MS = 12000; // Show Retry + diagnostics when the page never commits
    private static final int MIN_WEBVIEW_MAJOR = 93; // Object.hasOwn (src/js) needs Chromium 93+
    private final Handler bootHandler = new Handler(Looper.getMainLooper());
    private LinearLayout bootOverlay;
    private TextView bootMsg, bootInfo;
    private Button bootRetry;
    private boolean pageLoaded = false;
    private boolean rendererGone = false;
    private long bootAt = 0;
    private int webViewMajor = -1;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        OffidiaOta.bootGuard(this); // OTA trial-shell rollback must run before the Bridge loads the WebView
        registerPlugin(OffidiaAuth.class); // OffidiaCredentials (WebDAV vault) removed: mobile is Mongo-only, no JS caller remains
        registerPlugin(OffidiaNative.class);
        registerPlugin(OffidiaOta.class);
        super.onCreate(savedInstanceState);
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null) {
            try { wv.setBackgroundColor(ContextCompat.getColor(this, R.color.splash_bg)); } catch (Exception ignored) { } // Match the splash color: an unset WebView background is pure black before the HTML paints
            setupBootOverlay(wv);
        }
        if (getIntent() != null) OffidiaNative.noteLaunch(getIntent().getStringExtra("pageId"));
    }

    @Override
    public void onDestroy() {
        bootHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private String webViewLabel() {
        String pkg = "", ver = "";
        try {
            PackageInfo pi = WebView.getCurrentWebViewPackage();
            if (pi != null) { pkg = pi.packageName; ver = pi.versionName == null ? "" : pi.versionName; }
        } catch (Exception ignored) { }
        try { if (!ver.isEmpty()) webViewMajor = Integer.parseInt(ver.split("\\.")[0].replaceAll("[^0-9]", "")); } catch (Exception ignored) { }
        return (pkg.isEmpty() ? "WebView" : pkg) + (ver.isEmpty() ? "" : " " + ver);
    }

    /** Create (or re-create) the native boot status overlay on top of the WebView. */
    private boolean ensureBootOverlay(WebView wv) {
        if (bootOverlay != null) return true;
        ViewGroup parent = wv != null && wv.getParent() instanceof ViewGroup ? (ViewGroup) wv.getParent() : null;
        if (parent == null) return false;
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int fg = dark ? Color.parseColor("#E3E2E0") : Color.parseColor("#37352F");
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        bootOverlay = new LinearLayout(this);
        bootOverlay.setOrientation(LinearLayout.VERTICAL);
        bootOverlay.setGravity(Gravity.CENTER);
        bootOverlay.setBackgroundColor(ContextCompat.getColor(this, R.color.splash_bg));
        bootOverlay.setClickable(false);
        bootOverlay.setPadding(pad, pad, pad, pad);
        TextView title = new TextView(this);
        title.setText("Offidia");
        title.setTextColor(fg);
        title.setTextSize(26);
        title.setGravity(Gravity.CENTER);
        bootOverlay.addView(title);
        bootMsg = new TextView(this);
        bootMsg.setText("Starting…");
        bootMsg.setTextColor(fg);
        bootMsg.setTextSize(16);
        bootMsg.setGravity(Gravity.CENTER);
        bootMsg.setPadding(0, pad / 3, 0, 0);
        bootOverlay.addView(bootMsg);
        bootInfo = new TextView(this);
        bootInfo.setTextColor(fg);
        bootInfo.setTextSize(12);
        bootInfo.setAlpha(0.75f);
        bootInfo.setGravity(Gravity.CENTER);
        bootInfo.setPadding(0, pad / 2, 0, 0);
        bootInfo.setText("Android " + Build.VERSION.RELEASE + " · " + webViewLabel());
        bootOverlay.addView(bootInfo);
        bootRetry = new Button(this);
        bootRetry.setText("Retry");
        bootRetry.setVisibility(Button.GONE);
        bootRetry.setOnClickListener(v -> retryBoot());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = pad / 2;
        bootOverlay.addView(bootRetry, lp);
        parent.addView(bootOverlay, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        return true;
    }

    /** Native boot status over the WebView: visible until the page commits, and shows Retry + device/WebView info when it never loads. */
    private void setupBootOverlay(WebView wv) {
        if (!ensureBootOverlay(wv)) return;
        bootAt = System.currentTimeMillis();
        Log.i(TAG, "boot: android=" + Build.VERSION.RELEASE + " " + webViewLabel() + " url=" + wv.getUrl());
        if (webViewMajor > 0 && webViewMajor < MIN_WEBVIEW_MAJOR) {
            bootMsg.setText("Android System WebView " + webViewMajor + " is too old.\nUpdate Android System WebView from the Play Store.");
            bootRetry.setText("Update WebView");
            bootRetry.setVisibility(Button.VISIBLE);
            bootRetry.setOnClickListener(v -> openWebViewStore());
            return;
        }
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                Log.i(TAG, "commit visible " + url);
                pageLoaded = true;
                runOnUiThread(() -> hideBootOverlay());
            }

            @Override
            public void onPageLoaded(WebView view) {
                Log.i(TAG, "page loaded " + view.getUrl());
                pageLoaded = true;
                runOnUiThread(() -> hideBootOverlay());
            }

            @Override
            public void onReceivedError(WebView view) {
                Log.e(TAG, "page error " + view.getUrl() + " progress=" + view.getProgress());
                if (!pageLoaded) runOnUiThread(() -> showBootError("Load error"));
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e(TAG, "renderer gone crashed=" + detail.didCrash());
                rendererGone = true;
                pageLoaded = false;
                runOnUiThread(() -> showBootError("WebView renderer stopped"));
                return true;
            }
        });
        bootHandler.post(tick);
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (pageLoaded || bootOverlay == null) return;
            WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv == null) return;
            long elapsed = System.currentTimeMillis() - bootAt;
            int progress = wv.getProgress();
            if (elapsed > STUCK_MS) {
                bootMsg.setText("Still loading… " + progress + "%");
                bootRetry.setText("Retry");
                bootRetry.setVisibility(Button.VISIBLE);
                String url = wv.getUrl() == null ? "" : wv.getUrl();
                bootInfo.setText("Android " + Build.VERSION.RELEASE + " · " + webViewLabel() + (url.isEmpty() ? "" : "\n" + url));
            } else {
                bootMsg.setText(progress > 0 ? "Loading… " + progress + "%" : "Starting…");
            }
            bootHandler.postDelayed(this, 500);
        }
    };

    private void hideBootOverlay() {
        bootHandler.removeCallbacks(tick);
        if (bootOverlay != null) {
            ViewGroup p = bootOverlay.getParent() instanceof ViewGroup ? (ViewGroup) bootOverlay.getParent() : null;
            if (p != null) p.removeView(bootOverlay);
            bootOverlay = null;
        }
    }

    private void showBootError(String msg) {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (!ensureBootOverlay(wv)) return;
        bootHandler.removeCallbacks(tick);
        bootMsg.setText(msg);
        bootRetry.setText(rendererGone ? "Reload" : "Retry");
        bootRetry.setVisibility(Button.VISIBLE);
        String url = wv != null && wv.getUrl() != null ? wv.getUrl() : "";
        bootInfo.setText("Android " + Build.VERSION.RELEASE + " · " + webViewLabel() + (url.isEmpty() ? "" : "\n" + url));
    }

    private void retryBoot() {
        if (rendererGone) { recreate(); return; }
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) { recreate(); return; }
        pageLoaded = false;
        bootAt = System.currentTimeMillis();
        bootMsg.setText("Loading…");
        bootRetry.setVisibility(Button.GONE);
        wv.reload();
        bootHandler.postDelayed(tick, 500);
    }

    private void openWebViewStore() {
        try {
            String pkg = "";
            PackageInfo pi = WebView.getCurrentWebViewPackage();
            if (pi != null) pkg = pi.packageName;
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + (pkg.isEmpty() ? "com.google.android.webview" : pkg))));
        } catch (Exception e) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))); } catch (Exception ignored) { }
        }
    }
}
