// When to show Google's update dialog (see AppUpdate.jsx). Kept apart from the app code so it can be tested.
export const ASK_AGAIN_MS = 3 * 24 * 60 * 60 * 1000;

// A player who said "no thanks" is asked again after 3 days, or at once when an even newer version is out.
export function shouldOfferUpdate({ available, versionCode, declined, now }) {
  if (!available) return false;
  if (!declined || declined.versionCode !== versionCode) return true;
  return now - declined.at >= ASK_AGAIN_MS || now < declined.at;
}
