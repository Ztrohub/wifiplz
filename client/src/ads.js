import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';

// Interstitial ads in the Android app only. The web app never shows ads.
// An ad is loaded quietly in the background (from the home page) and shown when the player taps through to
// a location or to bookmarks, just before that page opens. Rules:
//  - at most one ad every MIN_GAP_MS;
//  - a loaded ad that is older than AD_TTL_MS is discarded and loaded again;
//  - if no ad is ready, the page simply opens without one;
//  - ads are never shown on app start, while typing, or when the app closes.

const MIN_GAP_MS = 3 * 60 * 1000;
const AD_TTL_MS = 60 * 60 * 1000;
const SHOW_TIMEOUT_MS = 15000;

// Google's public test ID. Before a release, replace it with the real AdMob interstitial ID and set isTesting to false.
export const ADMOB_TEST_INTERSTITIAL_ID = 'ca-app-pub-3940256099942544/1033173712';
export const INTERSTITIAL_AD_ID = ADMOB_TEST_INTERSTITIAL_ID;

export const adsEnabled = () => Capacitor.isNativePlatform();

let initPromise = null;
function initAds() {
  // Before a release, set initializeForTesting to false.
  if (!initPromise) initPromise = AdMob.initialize({ initializeForTesting: true });
  return initPromise;
}

let loadedAt = 0;
let loading = null;
let lastShownAt = 0;

const isReady = () => loadedAt > 0 && Date.now() - loadedAt < AD_TTL_MS;

// Loads the next interstitial in the background. Safe to call often.
export function preloadInterstitial() {
  if (!adsEnabled() || isReady()) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      try {
        await initAds();
        await AdMob.prepareInterstitial({ adId: INTERSTITIAL_AD_ID, isTesting: true });
        loadedAt = Date.now();
      } catch {
        loadedAt = 0;
      } finally {
        loading = null;
      }
    })();
  }
  return loading;
}

// Shows the ready interstitial, if the rules allow it. Resolves when the ad is closed (or after a timeout).
async function showInterstitialIfAllowed() {
  if (!adsEnabled()) return false;
  if (Date.now() - lastShownAt < MIN_GAP_MS || !isReady()) {
    preloadInterstitial();
    return false;
  }
  loadedAt = 0; // this ad is used up; the next one loads below
  lastShownAt = Date.now();
  try {
    await Promise.race([
      AdMob.showInterstitial({ adId: INTERSTITIAL_AD_ID }),
      new Promise((resolve) => setTimeout(resolve, SHOW_TIMEOUT_MS)),
    ]);
  } catch {
    // The ad could not be shown; the page still opens.
  }
  preloadInterstitial();
  return true;
}

// For a link: returns a click handler that shows the ad first and then navigates. On the web it returns undefined,
// so the normal link behaviour (including opening in a new tab) is kept.
export function withAd(navigate, to) {
  if (!adsEnabled()) return undefined;
  return (e) => {
    e?.preventDefault();
    showInterstitialIfAllowed().finally(() => navigate(to));
  };
}
