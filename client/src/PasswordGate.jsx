import { useState } from 'react';
import { adsEnabled, isPasswordUnlocked, UNLOCK_MS, watchAdToUnlock } from './ads.js';
import { useToast } from './state.jsx';

// Shows children (the password) once unlocked. In the Android app, locked passwords show a button
// that plays one rewarded ad. On the web, children are always shown.
export default function PasswordGate({ children }) {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  if (isPasswordUnlocked()) return children;

  const unlock = async () => {
    setBusy(true);
    try {
      const ok = await watchAdToUnlock();
      if (ok) {
        toast({ type: 'success', title: 'Passwords unlocked', message: `Thanks for watching. Passwords stay open for ${UNLOCK_MS / 60000} minutes.`, icon: '🔓' });
        setTick((t) => t + 1);
      } else {
        toast({ type: 'info', title: 'No reward yet', message: 'Watch the whole ad to unlock passwords.', icon: '🎬' });
      }
    } catch (err) {
      toast({ type: 'error', title: 'Ad not available', message: err?.message || 'Please try again in a moment.', icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pw-locked">
      <p className="muted small">{adsEnabled() ? 'Watch a short ad to see passwords for one hour.' : ''}</p>
      <button type="button" className="btn primary small" onClick={unlock} disabled={busy}>
        {busy ? 'Loading ad…' : '🎬 Watch ad to unlock'}
      </button>
    </div>
  );
}
