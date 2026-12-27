import { useEffect, useRef, useState } from 'react';
import { NativeAdFeed, NativeAdTemplate } from '@capacitor-community/admob';
import { adsEnabled, gatherConsent, loadAdConfig } from './ads.js';

// A small native ad card between password cards (Android app only). The ad is drawn by the Google SDK above the
// web page, so it is hidden while a popup or dropdown is open, and while any part of its slot is under the top bar
// or the bottom menu. A partly covered ad is hidden rather than clipped, because a sliver of an ad fails AdMob's
// minimum size check. The ad is removed when the page closes.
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

// Anything that covers the page (modals, dialogs, the terms panel, dropdowns) hides the native ad.
const POPUP_SELECTOR = '.overlay, .terms-gate, .dropdown';

// True when the whole ad slot is between the top bar and the bottom menu (the parts of the screen not covered).
function slotFullyVisible(el) {
  if (!el) return true;
  const r = el.getBoundingClientRect();
  const top = document.querySelector('.navbar')?.getBoundingClientRect().bottom ?? 0;
  const bar = document.querySelector('.bottom-nav')?.getBoundingClientRect();
  const bottom = bar && bar.height > 0 ? Math.min(bar.top, window.innerHeight) : window.innerHeight;
  return r.top >= top - 0.5 && r.bottom <= bottom + 0.5;
}

export default function NativeAdCard({ slotKey }) {
  const [ready, setReady] = useState(false);
  const feedRef = useRef(null);
  const slotRef = useRef(null);
  const syncRef = useRef(() => {});

  useEffect(() => {
    if (!adsEnabled()) return undefined;
    let cancelled = false;
    let observer = null;
    let onScroll = null;

    (async () => {
      if (!(await loadAdConfig()).native) return;
      if (!(await gatherConsent())) return;
      try {
        const feed = await NativeAdFeed.create({
          feedId: FEED_ID,
          template: NativeAdTemplate.Small,
          isTesting: true,
          style: AD_STYLE,
        });
        if (cancelled) {
          await feed.destroy().catch(() => {});
          return;
        }
        feedRef.current = feed;
        // Start paused: the ad must not load and show until its whole slot fits above the bottom menu.
        await feed.pause().catch(() => {});

        let hidden = true; // last state sent to the plugin (true = paused), so the same call is not repeated on every scroll event
        const sync = () => {
          const covered = Boolean(document.querySelector(POPUP_SELECTOR)) || !slotFullyVisible(slotRef.current);
          if (covered === hidden) return;
          hidden = covered;
          if (covered) feed.pause().catch(() => {});
          else feed.resume();
        };
        syncRef.current = sync;
        observer = new MutationObserver(sync);
        observer.observe(document.body, { childList: true, subtree: true });
        onScroll = () => sync();
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
        window.addEventListener('resize', onScroll);
        setReady(true);
      } catch {
        // No ad this time; the page shows nothing in that place.
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (onScroll) {
        window.removeEventListener('scroll', onScroll, { capture: true });
        window.removeEventListener('resize', onScroll);
      }
      syncRef.current = () => {};
      const feed = feedRef.current;
      feedRef.current = null;
      feed?.destroy().catch(() => {});
    };
  }, []);

  // Once the slot is in the page, check its position right away (no scroll may have happened yet).
  useEffect(() => {
    if (ready) syncRef.current();
  }, [ready]);

  if (!adsEnabled() || !ready) return null;
  return <capacitor-admob-native ref={slotRef} feed-id={FEED_ID} slot-key={slotKey} />;
}
