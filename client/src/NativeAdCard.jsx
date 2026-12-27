import { useEffect, useRef, useState } from 'react';
import { NativeAdFeed, NativeAdTemplate } from '@capacitor-community/admob';
import { adsEnabled, gatherConsent, loadAdConfig } from './ads.js';

// A small native ad card between password cards (Android app only). The ad is drawn by the Google SDK above the
// web page, so it is paused while a popup is open, and it is removed when the page closes.
// Trial: test ads until the real AdMob native unit is set up (isTesting: true).

const FEED_ID = 'location-feed';

// Colours follow the app (white card, ink headline, green button). The SDK only supports these few tokens.
const AD_STYLE = {
  backgroundColor: '#ffffff',
  borderColor: '#e7e2d7',
  borderWidth: 1,
  cornerRadius: 16,
  headlineColor: '#1f2a2e',
  bodyColor: '#6b7478',
  callToActionBackgroundColor: '#2f6f5e',
  callToActionTextColor: '#ffffff',
};

// Anything that covers the page (modals, dialogs, the terms panel) pauses the native ad.
const POPUP_SELECTOR = '.overlay, .terms-gate, .dropdown';

// The ad is drawn above the web page, so it must not cover the top bar or the bottom menu. The plugin clips the ad
// to the area between them (in CSS pixels, read on each update). A bar that is hidden (for example the bottom menu
// on a computer) does not limit the area.
function adArea() {
  const top = document.querySelector('.navbar')?.getBoundingClientRect().bottom ?? 0;
  const bar = document.querySelector('.bottom-nav')?.getBoundingClientRect();
  const bottom = bar && bar.height > 0 ? Math.min(bar.top, window.innerHeight) : window.innerHeight;
  return { x: 0, y: top, width: window.innerWidth, height: Math.max(0, bottom - top) };
}

export default function NativeAdCard({ slotKey }) {
  const [ready, setReady] = useState(false);
  const feedRef = useRef(null);

  useEffect(() => {
    if (!adsEnabled()) return undefined;
    let cancelled = false;
    let observer = null;

    (async () => {
      if (!(await loadAdConfig()).native) return;
      if (!(await gatherConsent())) return;
      try {
        const feed = await NativeAdFeed.create({
          feedId: FEED_ID,
          template: NativeAdTemplate.Small,
          isTesting: true,
          style: AD_STYLE,
          visibleArea: adArea,
        });
        if (cancelled) {
          await feed.destroy().catch(() => {});
          return;
        }
        feedRef.current = feed;
        const sync = () => {
          const covered = Boolean(document.querySelector(POPUP_SELECTOR));
          (covered ? feed.pause() : Promise.resolve(feed.resume())).catch(() => {});
        };
        observer = new MutationObserver(sync);
        observer.observe(document.body, { childList: true, subtree: true });
        sync();
        setReady(true);
      } catch {
        // No ad this time; the page shows nothing in that place.
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      const feed = feedRef.current;
      feedRef.current = null;
      feed?.destroy().catch(() => {});
    };
  }, []);

  if (!adsEnabled() || !ready) return null;
  return <capacitor-admob-native feed-id={FEED_ID} slot-key={slotKey} />;
}
