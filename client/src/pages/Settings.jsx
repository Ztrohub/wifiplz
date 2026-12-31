import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adPrivacyChoicesRequired, adsEnabled, openAdPrivacyChoices } from '../ads.js';
import { api } from '../api.js';
import { AccountNotice, GoogleSignInButton, Modal, useGoogleLogin } from '../components.jsx';
import { Icon } from '../icons.jsx';
import RegionPicker, { regionText } from '../RegionPicker.jsx';
import { useAuth, useToast } from '../state.jsx';
import { getTheme, setTheme } from '../theme.js';
import { useTour } from '../tour.jsx';
import UseMyLocation from '../UseMyLocation.jsx';

const THEMES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];

function Row({ icon, title, text, children }) {
  return (
    <div className="setting-row">
      <Icon name={icon} size={20} />
      <div className="setting-text">
        <strong>{title}</strong>
        {text && <span className="muted small">{text}</span>}
      </div>
      {children}
    </div>
  );
}

function LinkRow({ icon, title, to, onClick }) {
  const inner = <><Icon name={icon} size={20} /><strong className="setting-text">{title}</strong><Icon name="next" /></>;
  return to ? <Link className="setting-row" to={to}>{inner}</Link> : <button type="button" className="setting-row" onClick={onClick}>{inner}</button>;
}

function NameModal({ name: current, onClose }) {
  const { refresh } = useAuth();
  const { toast } = useToast();
  const [name, setName] = useState(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api('/me', { method: 'PATCH', body: { displayName: name } });
      await refresh();
      toast({ type: 'success', title: 'Name updated', message: `You are now ${name.trim()}.`, icon: 'edit' });
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Change your name">
      <form className="form compact" onSubmit={save} noValidate>
        <label className="field">
          <span>Display name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus />
          <small className="muted">2 to 24 characters. Everyone can see it.</small>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save name'}</button>
        </div>
      </form>
    </Modal>
  );
}

function RegionModal({ region, onClose }) {
  const { refresh } = useAuth();
  const { toast } = useToast();
  const [draft, setDraft] = useState(region || {});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api('/me/region', { method: 'PUT', body: { region: draft } });
      await refresh();
      toast({ type: 'success', title: 'Region saved', message: regionText(draft), icon: 'pin' });
      onClose();
    } catch (err) {
      toast({ type: 'error', title: 'Could not save region', message: err.message });
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Your region">
      <p className="muted small">Search and popular hotspots start with this area.</p>
      <UseMyLocation onFound={setDraft} />
      <RegionPicker value={draft} onChange={setDraft} />
      <div className="dialog-actions end">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={!draft.countryId || saving} onClick={save}>{saving ? 'Saving…' : 'Save region'}</button>
      </div>
    </Modal>
  );
}

export default function Settings() {
  const { me, logout } = useAuth();
  const { toast, dialog } = useToast();
  const { start: startTour } = useTour();
  const navigate = useNavigate();
  const googleLogin = useGoogleLogin();
  const [popup, setPopup] = useState(null);
  const [theme, setThemeState] = useState(getTheme);
  // The ad choices row only appears where Google requires it (EEA, UK, Switzerland).
  const [adChoices, setAdChoices] = useState(false);
  useEffect(() => {
    adPrivacyChoicesRequired().then(setAdChoices).catch(() => setAdChoices(false));
  }, []);

  if (!me) return <AccountNotice />;
  const { user } = me;
  const isGoogle = user.authType === 'google';

  const askLogout = () =>
    dialog({
      icon: 'logout',
      title: 'Log out of this account?',
      message: 'Your history will be hidden on this device until you sign in with Google again. Nothing is deleted.',
      confirm: 'Log out',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await logout();
          toast({ type: 'success', title: 'Logged out', message: 'You are a guest again.', icon: 'logout' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not log out', message: err.message });
        }
      },
    });

  // Deletes the account and all its data on the server, then starts again as a new guest on this device.
  const askDelete = () =>
    dialog({
      icon: 'delete',
      title: 'Delete your account?',
      message: 'Your posts, saved passwords and achievements are deleted for good. This cannot be undone.',
      confirm: 'Delete account',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api('/me', { method: 'DELETE' });
          await logout();
          toast({ type: 'success', title: 'Account deleted', message: 'You are a new guest now.', icon: 'success' });
          navigate('/');
        } catch (err) {
          toast({ type: 'error', title: 'Could not delete the account', message: err.message });
        }
      },
    });

  return (
    <div className="page narrow">
      <Link to="/me" className="back"><Icon name="back" size={16} /> Profile</Link>
      <h1 className="page-title">Settings</h1>

      <h2 className="setting-title">Account</h2>
      <section className="card setting-list">
        <Row icon="user" title={user.displayName} text={isGoogle ? 'Google account' : 'Guest. Sign in to keep your history and choose a name.'}>
          {isGoogle && <button type="button" className="btn ghost small" onClick={() => setPopup('name')}>Change name</button>}
        </Row>
        {!isGoogle && <div className="setting-google"><GoogleSignInButton onCredential={googleLogin} /></div>}
        <Row icon="pin" title="Region" text={regionText(user.region) || 'Not set'}>
          <button type="button" className="btn ghost small" onClick={() => setPopup('region')}>Change</button>
        </Row>
      </section>

      <h2 className="setting-title">App</h2>
      <section className="card setting-list">
        <Row icon="moon" title="Appearance" />
        <div className="tabs setting-tabs" role="radiogroup" aria-label="Appearance">
          {THEMES.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={theme === id} className={theme === id ? 'on' : ''} onClick={() => { setTheme(id); setThemeState(id); }}>{label}</button>
          ))}
        </div>
        <LinkRow icon="compass" title="Take the tour again" onClick={startTour} />
        {adsEnabled() && adChoices && (
          <LinkRow icon="ads" title="Ad privacy choices" onClick={() => openAdPrivacyChoices().catch((err) => toast({ type: 'error', title: 'Could not open ad choices', message: err.message }))} />
        )}
        <LinkRow icon="feedback" title="Send feedback" to="/feedback" />
        {user.isAdmin && <LinkRow icon="admin" title="Admin panel" to="/admin" />}
      </section>

      <section className="card setting-list danger-list">
        {isGoogle && <LinkRow icon="logout" title="Log out" onClick={askLogout} />}
        <LinkRow icon="delete" title="Delete account" onClick={askDelete} />
      </section>

      {popup === 'name' && <NameModal name={user.displayName} onClose={() => setPopup(null)} />}
      {popup === 'region' && <RegionModal region={user.region} onClose={() => setPopup(null)} />}
    </div>
  );
}
