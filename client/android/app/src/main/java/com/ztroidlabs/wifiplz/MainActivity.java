package com.ztroidlabs.wifiplz;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // React Router numbers its pages in history.state.idx. The first page is 0, so there is nothing to go back to.
    private static final String GO_BACK_IN_APP =
        "(function(){ var s = window.history.state; if (!s || typeof s.idx !== 'number') return 'unknown';"
            + " if (s.idx > 0) { window.history.back(); return 'back'; } return 'first'; })()";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must run before super.onCreate so the launch screen (logo) is shown on every Android version.
        SplashScreen.installSplashScreen(this);
        registerPlugin(GoogleAuthPlugin.class);
        super.onCreate(savedInstanceState);
        // Draws behind the clock and the gesture bar on every Android version. Android 15+ always does this.
        // Capacitor's SystemBars then gives the free space to the page (--safe-area-inset-* in styles.css).
        EdgeToEdge.enable(this);

        // The back button or gesture goes to the previous page of the app, and closes the app only from the first page.
        // Android 16 no longer calls onBackPressed(), so this uses the callback that works on every version.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    closeApp(this);
                    return;
                }
                webView.evaluateJavascript(GO_BACK_IN_APP, (result) -> {
                    if ("\"back\"".equals(result)) return;
                    if (!"\"first\"".equals(result) && webView.canGoBack()) webView.goBack();
                    else closeApp(this);
                });
            }
        });
    }

    // Lets Android do its normal back action. The callback is turned on again for when the app is reopened from recents.
    private void closeApp(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        callback.setEnabled(true);
    }
}
