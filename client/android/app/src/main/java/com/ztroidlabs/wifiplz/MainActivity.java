package com.ztroidlabs.wifiplz;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must run before super.onCreate so the launch screen (logo) is shown on every Android version.
        SplashScreen.installSplashScreen(this);
        registerPlugin(GoogleAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }

    // The physical back button goes back to the previous page of the app. It closes the app only from the first page.
    @Override
    public void onBackPressed() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            closeApp();
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        webView.evaluateJavascript(
            "(function(){ if (window.history.length > 1) { window.history.back(); return true; } return false; })()",
            (value) -> {
                if (!"true".equals(value)) closeApp();
            });
    }

    private void closeApp() {
        super.onBackPressed();
    }
}
