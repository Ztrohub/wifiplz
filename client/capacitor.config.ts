import type { CapacitorConfig } from '@capacitor/cli';

// The APK is only the app screens. The API and database stay on the server.
// The web build for the APK goes to dist-native (see the npm script build:apk).
const config: CapacitorConfig = {
  appId: 'com.ztroidlabs.wifiplz',
  appName: 'WifiPlz',
  webDir: 'dist-native',
  server: {
    // The WebView loads the app screens from this host, so Cloudflare Turnstile accepts it as a site.
    // Only the app screens use this host. The API is a different domain (VITE_API_URL). Do not point the API here.
    hostname: 'app.wifiplz.lukasbudi.my.id',
  },
  android: {
    // Chrome DevTools can inspect the WebView only in debug builds. Keep it off for anything shared.
    webContentsDebuggingEnabled: false,
    allowMixedContent: false,
  },
};

export default config;
