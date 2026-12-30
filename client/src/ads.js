import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';
import { canShowInterstitial, isAdFresh, TERMS_VERSION } from './adsRules.js';
import { api } from './api.js';

// Interstitial ads in the Android app only. The web app never shows ads.
// An ad is loaded quietly in the background (from the home page) and shown when the player taps through to
// a location or to bookmarks, just before that page opens. Rules live in adsRules.js (tested).
// Before any ad is requested, the EU consent form is shown when required (Google UMP, via AdMob).

const SHOW_TIMEOUT_MS = 15000;
const TERMS_KEY = 'wifiplz.termsVersion';

// Ad IDs and test mode come from the build's env file: client/.env.apk (development) or client/.env.apkprod (production).
// VITE_ADMOB_TESTING=false turns test mode off. Without a configured ID, development uses Google's public test ID,
// and production shows no interstitial at all (no ID means no ad, never a test ad in production).
export const ADS_TESTING = import.meta.env.VITE_ADMOB_TESTING !== 'false';
export const ADMOB_TEST_INTERSTITIAL_ID = 'ca-app-pub-3940256099942544/1033173712';
export const INTERSTITIAL_AD_ID =
  import.meta.env.VITE_ADMOB_INTERSTITIAL_ID || (ADS_TESTING ? ADMOB_TEST_INTERSTITIAL_ID : '');

export const adsEnabled = () => Capacitor.isNativePlatform();

// Which ad types are on. Set by admins on the server (no new APK needed). Defaults to interstitial on, native off.
// The last value is kept on the phone, so an offline start keeps the same choice.
const AD_CONFIG_KEY = 'wifiplz.adConfig';
const AD_CONFIG_MAX_AGE_MS = 5 * 60 * 1000;
const AD_CONFIG_DEFAULT = { native: false, interstitial: true };
let adConfig = readStoredAdConfig();
let adConfigAt = 0;
let adConfigPromise = null;

function readStoredAdConfig() {
  try {
    return { ...AD_CONFIG_DEFAULT, ...JSON.parse(localStorage.getItem(AD_CONFIG_KEY) || '{}') };
  } catch {
    return { ...AD_CONFIG_DEFAULT };
  }
}

// Fetches the settings when they are older than five minutes. If the server cannot be reached, the stored value stays.
export function loadAdConfig() {
  if (!adsEnabled()) return Promise.resolve(adConfig);
  if (Date.now() - adConfigAt < AD_CONFIG_MAX_AGE_MS) return Promise.resolve(adConfig);
  if (!adConfigPromise) {
    adConfigPromise = api('/ads/config', { auth: false })
      .then((cfg) => {
        adConfig = { ...AD_CONFIG_DEFAULT, native: cfg.native === true, interstitial: cfg.interstitial === true };
        adConfigAt = Date.now();
        localStorage.setItem(AD_CONFIG_KEY, JSON.stringify(adConfig));
      })
      .catch(() => {
        adConfigAt = Date.now() - AD_CONFIG_MAX_AGE_MS + 60_000; // try again in a minute
      })
      .finally(() => {
        adConfigPromise = null;
      })
      .then(() => adConfig);
  }
  return adConfigPromise;
}

export const termsAccepted = () => localStorage.getItem(TERMS_KEY) === TERMS_VERSION;
export const TERMS_EVENT = 'wifiplz:terms-accepted';
export function acceptTerms() {
  localStorage.setItem(TERMS_KEY, TERMS_VERSION);
  window.dispatchEvent(new Event(TERMS_EVENT));
}

let initPromise = null;
function initAds() {
  if (!initPromise) initPromise = AdMob.initialize({ initializeForTesting: ADS_TESTING });
  return initPromise;
}

// Asks for consent once per app start (shows the EU form when the law requires it).
// Resolves true only when ads may be requested. If the check fails, no ads are shown until the next start.
// Nothing is asked before the player has accepted the terms.
let consentPromise = null;
let consentOk = false;
let privacyChoicesRequired = false;
export function gatherConsent() {
  if (!adsEnabled() || !termsAccepted()) return Promise.resolve(false);
  if (!consentPromise) {
    consentPromise = (async () => {
      try {
        await initAds();
        let info = await AdMob.requestConsentInfo({ tagForUnderAgeOfConsent: false });
        if (info.isConsentFormAvailable && info.status === 'REQUIRED') {
          info = await AdMob.showConsentForm();
        }
        consentOk = info.canRequestAds === true;
        privacyChoicesRequired = info.privacyOptionsRequirementStatus === 'REQUIRED';
      } catch {
        consentOk = false;
      }
      return consentOk;
    })();
  }
  return consentPromise;
}

// True only where Google requires an in-app way to change ad choices (EEA, UK, Switzerland). Elsewhere the button is hidden.
export async function adPrivacyChoicesRequired() {
  if (!adsEnabled() || !termsAccepted()) return false;
  await gatherConsent();
  return privacyChoicesRequired;
}

// Lets the player change their ad choices later. Only called when adPrivacyChoicesRequired() is true.
export async function openAdPrivacyChoices() {
  if (!adsEnabled()) return;
  await gatherConsent();
  await AdMob.showPrivacyOptionsForm();
}

let loadedAt = 0;
let loading = null;
let lastShownAt = 0;

// Every tap is counted (capture phase, so it is counted before the page reacts to it).
let tapCount = 0;
let tapsAtLastShown = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('click', () => { tapCount += 1; }, { capture: true });
}

// Loads the next interstitial in the background. Safe to call often.
export function preloadInterstitial() {
  if (!adsEnabled() || !termsAccepted()) return Promise.resolve();
  if (isAdFresh(loadedAt, Date.now())) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      try {
        if (!(await loadAdConfig()).interstitial) return;
        if (!INTERSTITIAL_AD_ID) return;
        if (!(await gatherConsent())) return;
        await AdMob.prepareInterstitial({ adId: INTERSTITIAL_AD_ID, isTesting: ADS_TESTING });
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

// How long the location waits for an ad that is still loading before it opens without one.
const AD_READY_WAIT_MS = 4000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One ad flow per tap on a location or bookmarks link. It waits (briefly) for the ad to be ready, shows it when the
// rules allow, and resolves when the ad is closed (or skipped). It never rejects.
async function runInterstitialFlow(actionsBefore) {
  try {
    if (!adConfig.interstitial) return;
    // Give a loading ad a moment; if it is not ready in time, the page opens without an ad.
    await Promise.race([preloadInterstitial(), wait(AD_READY_WAIT_MS)]);
    const now = Date.now();
    const allowed = canShowInterstitial({ now, loadedAt, lastShownAt, consentOk, actionsBefore });
    if (!allowed) return;
    loadedAt = 0; // this ad is used up; the next one loads below
    lastShownAt = now;
    tapsAtLastShown = tapCount;
    await Promise.race([
      AdMob.showInterstitial({ adId: INTERSTITIAL_AD_ID }),
      wait(SHOW_TIMEOUT_MS),
    ]);
  } catch {
    // The ad could not be shown; the page still opens.
  } finally {
    preloadInterstitial();
  }
}

// Taps by the player before the tap that opened the next page (set at click time, used by startAdFlow).
let pendingActions = null;

// For a link: returns a click handler that starts the ad flow and opens the page. The page keeps its loading screen
// until the ad flow is finished, so no content shows before the ad. On the web it returns undefined, so the normal
// link behaviour (including opening in a new tab) is kept.
export function withAd(navigate, to) {
  if (!adsEnabled()) return undefined;
  return (e) => {
    e?.preventDefault();
    // The tap that opens this page is already counted; it is left out of the tap rule.
    pendingActions = lastShownAt === 0 ? Infinity : tapCount - tapsAtLastShown - 1;
    navigate(to, { state: { adFlow: true } });
  };
}

// The location page calls this once its loading card is on screen. It starts the ad flow of the tap that opened
// the page (if there is one) and returns it, so the page waits for it. Returns null for any other visit.
export function startAdFlow(state) {
  if (!state?.adFlow || pendingActions === null) return null;
  const actionsBefore = pendingActions;
  pendingActions = null;
  return runInterstitialFlow(actionsBefore);
}
