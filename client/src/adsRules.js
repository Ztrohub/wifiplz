// Pure rules for ads and the first-launch terms prompt. No imports, so they can be tested without the phone runtime.

export const MIN_GAP_MS = 3 * 60 * 1000; // at most one interstitial every 3 minutes
export const AD_TTL_MS = 60 * 60 * 1000; // a loaded ad is used within an hour, then loaded again
export const MIN_ACTIONS = 2; // at least two taps by the player between two interstitials
export const TERMS_VERSION = '1'; // bump this to ask everyone to accept the terms again

// A loaded ad can still be shown.
export function isAdFresh(loadedAt, now) {
  return loadedAt > 0 && now - loadedAt < AD_TTL_MS;
}

// Whether an interstitial may be shown right now.
// actionsBefore: taps by the player since the last interstitial, not counting the tap that opens the page.
export function canShowInterstitial({ now, loadedAt, lastShownAt, consentOk, actionsBefore }) {
  return Boolean(consentOk) && isAdFresh(loadedAt, now) && now - lastShownAt >= MIN_GAP_MS && actionsBefore >= MIN_ACTIONS;
}

// The terms prompt blocks the Android app until accepted. The terms and privacy pages stay readable.
export function needsTermsAccept({ native, acceptedVersion, path }) {
  if (!native) return false;
  if (acceptedVersion === TERMS_VERSION) return false;
  return path !== '/terms' && path !== '/privacy';
}
