import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { acceptTerms, adsEnabled, preloadInterstitial, TERMS_EVENT, termsAccepted } from './ads.js';
import { needsTermsAccept, TERMS_VERSION } from './adsRules.js';

// True once the terms are accepted (always true on the web). Tour and welcome popups wait for this.
export function useTermsReady() {
  const [ready, setReady] = useState(() => !adsEnabled() || termsAccepted());
  useEffect(() => {
    const update = () => setReady(!adsEnabled() || termsAccepted());
    window.addEventListener(TERMS_EVENT, update);
    return () => window.removeEventListener(TERMS_EVENT, update);
  }, []);
  return ready;
}

// First launch of the Android app: the player accepts the terms and privacy policy once.
// Until then, a panel covers the app. The terms and privacy pages stay readable from the panel.
export default function TermsGate() {
  const { pathname } = useLocation();
  const [, setDone] = useState(0);

  const blocked = needsTermsAccept({
    native: adsEnabled(),
    acceptedVersion: termsAccepted() ? TERMS_VERSION : null,
    path: pathname,
  });
  if (!blocked) return null;

  const agree = () => {
    acceptTerms();
    setDone((n) => n + 1);
    // Ads are only prepared now, after consent is known.
    preloadInterstitial();
  };

  return (
    <div className="terms-gate" role="dialog" aria-modal="true" aria-labelledby="terms-gate-title">
      <div className="terms-card pop-in">
        <h2 id="terms-gate-title">Before you start</h2>
        <p>
          WifiPlz lets you share Wi-Fi names and passwords with other players. By continuing you agree to the
          Terms of Use and the Privacy Policy. Passwords you share are visible to other players, and you can
          delete your account at any time from your profile.
        </p>
        <p className="terms-links">
          <Link to="/terms">Read the Terms</Link> · <Link to="/privacy">Read the Privacy Policy</Link>
        </p>
        <button type="button" className="btn primary big" onClick={agree}>I agree and continue</button>
      </div>
    </div>
  );
}
