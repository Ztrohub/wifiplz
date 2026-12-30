import type { CapacitorConfig } from '@capacitor/cli';

// The APK is only the app screens. The API and database stay on the server.
// The web build for the APK goes to dist-native (see the npm script build:apk).
const config: CapacitorConfig = {
  appId: 'com.ztroidlabs.wifiplz',
  appName: 'WifiPlz',
  webDir: 'dist-native',
  android: {
    // Chrome DevTools can inspect the WebView only in debug builds. Keep it off for anything shared.
    webContentsDebuggingEnabled: false,
    allowMixedContent: false,
  },
};

export default config;
