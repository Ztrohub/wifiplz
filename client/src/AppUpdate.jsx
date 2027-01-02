import { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { gatherConsent } from './ads.js';
import { useTermsReady } from './TermsGate.jsx';
import { shouldOfferUpdate } from './updateRules.js';
import { useToast } from './state.jsx';

// Android app only (see android/.../AppUpdatePlugin.java).
const Updater = Capacitor.isNativePlatform() ? registerPlugin('AppUpdate') : null;
const DECLINED_KEY = 'wifiplz.updateDeclined';

function readDeclined() {
  try {
    return JSON.parse(localStorage.getItem(DECLINED_KEY));
  } catch {
    return null;
  }
}

// Once per app start: if Google Play has a newer version, Google's own dialog asks to update.
// The download runs in the background, then this banner offers the restart that installs it.
export default function AppUpdate({ ready }) {
  const termsReady = useTermsReady();
  const { toast } = useToast();
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!Updater || !ready || !termsReady) return undefined;
    let active = true;
    const listener = Updater.addListener('downloaded', () => setDownloaded(true));
    (async () => {
      try {
        // Never open two dialogs at once: the ad consent form, where it is needed, goes first.
        await gatherConsent();
        const info = await Updater.check();
        if (!active) return;
        if (info.downloaded) {
          setDownloaded(true);
        } else if (shouldOfferUpdate({ ...info, declined: readDeclined(), now: Date.now() })) {
          const { accepted } = await Updater.start();
          if (!accepted) localStorage.setItem(DECLINED_KEY, JSON.stringify({ versionCode: info.versionCode, at: Date.now() }));
        }
      } catch {
        // Not installed from Google Play, or no connection. The next start checks again.
      }
    })();
    return () => {
      active = false;
      listener.then((l) => l.remove());
    };
  }, [ready, termsReady]);

  if (!downloaded) return null;

  const restart = async () => {
    setBusy(true);
    try {
      await Updater.complete();
    } catch (err) {
      toast({ type: 'error', title: 'Update not installed', message: err.message });
      setDownloaded(false);
    }
    setBusy(false);
  };

  return (
    <div className="cookie-banner pop-in" role="status">
      <strong>Update ready</strong>
      <p>A new version of WifiPlz is downloaded. Restart the app to use it.</p>
      <div className="cookie-actions">
        <button type="button" className="btn ghost small" onClick={() => setDownloaded(false)}>Later</button>
        <button type="button" className="btn primary small" disabled={busy} onClick={restart}>{busy ? 'Restarting…' : 'Restart now'}</button>
      </div>
    </div>
  );
}
