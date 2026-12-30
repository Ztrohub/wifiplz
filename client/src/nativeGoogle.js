// Native Google sign-in for the APK (see android/app/src/main/java/com/ztroidlabs/wifiplz/GoogleAuthPlugin.java).
// Only used inside the APK; in the browser the normal Google button is used instead.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { GOOGLE_CLIENT_ID } from './api.js';

const GoogleAuth = Capacitor.isNativePlatform() ? registerPlugin('GoogleAuth') : null;

export const useNativeGoogle = () => Capacitor.isNativePlatform();

// Signs out of the Google account on this phone (no-op in the browser).
export async function nativeGoogleSignOut() {
  if (!GoogleAuth) return;
  try {
    await GoogleAuth.signOut();
  } catch {
    // Nothing to sign out of: the app still returns to guest mode.
  }
}

// Returns a Google ID token, the same kind of credential the web button gives.
export async function nativeGoogleCredential() {
  if (!GoogleAuth) throw new Error('Native Google sign-in only works in the app.');
  const result = await GoogleAuth.signIn({ webClientId: GOOGLE_CLIENT_ID });
  return result.idToken;
}
