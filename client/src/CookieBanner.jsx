import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';

export const COOKIE_KEY = 'wifiplz.cookieConsent';

// Shown until the visitor answers once. The answer is remembered in this browser.
// The APK (native app) never shows it.
export default function CookieBanner() {
  const [answer, setAnswer] = useState(() => localStorage.getItem(COOKIE_KEY));
  if (answer || Capacitor.isNativePlatform()) return null;

  const choose = (value) => {
    localStorage.setItem(COOKIE_KEY, value);
    setAnswer(value);
  };

  return (
    <div className="cookie-banner pop-in" role="dialog" aria-label="Cookie notice">
      <p>
        WifiPlz uses cookies and browser storage to keep you signed in and to remember your guest device. These are needed for
        the app to work. We do not use advertising or tracking cookies at the moment.{' '}
        <Link to="/privacy">Privacy Policy</Link>
      </p>
      <div className="cookie-actions">
        <button className="btn ghost small" onClick={() => choose('essential')}>Only essential</button>
        <button className="btn primary small" onClick={() => choose('accepted')}>Accept</button>
      </div>
    </div>
  );
}
