// Hides the splash drawn in index.html (Android app only). It stays long enough to be read, and never blinks.
const MIN_MS = 1000;

export function hideSplash() {
  const splash = document.getElementById('splash');
  if (!splash) return;
  const shown = performance.now() - (window.splashStart ?? performance.now());
  setTimeout(() => {
    splash.classList.add('out');
    setTimeout(() => splash.remove(), 320);
  }, Math.max(0, MIN_MS - shown));
}
