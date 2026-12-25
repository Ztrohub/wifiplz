import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';

// Passwords are hidden in the Android app until the player watches a short rewarded ad.
// One ad unlocks every password for one hour. The web app is never affected.

export const UNLOCK_MS = 60 * 60 * 1000;
const UNLOCK_KEY = 'wifiplz.adUnlockUntil';

// Google's public test IDs. They are safe to use while developing.
// Before a release, replace them with the real AdMob IDs and set the test flag to false.
export const ADMOB_TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
export const REWARDED_AD_ID = ADMOB_TEST_REWARDED_ID;

export const adsEnabled = () => Capacitor.isNativePlatform();

export function unlockedUntil() {
  return Number(localStorage.getItem(UNLOCK_KEY)) || 0;
}

export function isPasswordUnlocked() {
  return !adsEnabled() || unlockedUntil() > Date.now();
}

let initPromise = null;
function initAds() {
  if (!initPromise) initPromise = AdMob.initialize({ initializeForTesting: true });
  return initPromise;
}

// Shows one rewarded ad. Resolves true only when the reward was earned.
export async function watchAdToUnlock() {
  await initAds();
  await AdMob.prepareRewardVideoAd({ adId: REWARDED_AD_ID, isTesting: true });
  const reward = await AdMob.showRewardVideoAd();
  if (!reward) return false;
  localStorage.setItem(UNLOCK_KEY, String(Date.now() + UNLOCK_MS));
  return true;
}
