import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../state.jsx';

// Admin switches for the ad types in the Android app. The app reads them from the server (within five minutes),
// so no new APK is needed. The web app never shows ads.
export default function AdSettings() {
  const { toast } = useToast();
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api('/ads/config', { auth: false })
      .then(setCfg)
      .catch(() => setCfg({ native: false, interstitial: true }));
  }, []);

  if (!cfg) return <p className="muted">Loading ad settings…</p>;

  const save = async (next) => {
    setSaving(true);
    try {
      await api('/admin/ads', { method: 'PUT', body: next });
      setCfg(next);
      toast({ type: 'success', title: 'Ad settings saved', message: 'The app picks this up within five minutes.', icon: '📢' });
    } catch (err) {
      toast({ type: 'error', title: 'Could not save', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card admin-item">
      <h3>📢 Ads in the Android app</h3>
      <p className="muted small">Changes reach the app within five minutes. The web app never shows ads.</p>
      <label className="switch-row">
        <input
          type="checkbox"
          role="switch"
          checked={cfg.native}
          disabled={saving}
          onChange={(e) => save({ ...cfg, native: e.target.checked })}
        />
        <span>
          <strong>Native ad cards</strong>
          <span className="muted small"> A small "Ad" card under the first password on location pages.</span>
        </span>
      </label>
      <label className="switch-row">
        <input
          type="checkbox"
          role="switch"
          checked={cfg.interstitial}
          disabled={saving}
          onChange={(e) => save({ ...cfg, interstitial: e.target.checked })}
        />
        <span>
          <strong>Full-screen ads</strong>
          <span className="muted small"> Shown before a location or bookmarks opens (at most one every 3 minutes).</span>
        </span>
      </label>
    </section>
  );
}
