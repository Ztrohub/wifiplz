import { useState } from 'react';
import { canUseLocation, findMyRegion } from './locate.js';
import { Icon } from './icons.jsx';
import { useToast } from './state.jsx';

// Fills the region picker from the device location. Shown only in the Android app.
export default function UseMyLocation({ onFound }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  if (!canUseLocation()) return null;

  const run = async () => {
    setBusy(true);
    try {
      const region = await findMyRegion();
      onFound(region);
      toast({ type: 'success', title: 'Region found', message: `${region.city}, ${region.state}, ${region.country}. You can change it below.`, icon: 'pin' });
    } catch (err) {
      // Each failure keeps its own message, so the user knows what to fix (permission, GPS, or server).
      const message = err.code ? err.message : 'Could not find your location. Choose your region manually.';
      toast({ type: 'error', title: 'Location unavailable', message, icon: 'pin' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn ghost small use-location" onClick={run} disabled={busy}>
      {busy ? 'Finding your city…' : <><Icon name="pin" size={16} /> Use my location</>}
    </button>
  );
}
