import type { CapacitorConfig } from '@capacitor/cli';

// The APK is only the app screens. The API and database stay on the server.
// The web build for the APK goes to dist-native (see the npm script build:apk).
const config: CapacitorConfig = {
  appId: 'com.wifiplz.app',
  appName: 'WifiPlz',
  webDir: 'dist-native',
};

export default config;
