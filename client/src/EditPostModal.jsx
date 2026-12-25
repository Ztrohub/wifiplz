import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Modal } from './components.jsx';
import { useToast } from './state.jsx';

// Edit your own post: SSID and password. The location stays the same.
export default function EditPostModal({ post, onClose, onSaved }) {
  const { toast } = useToast();
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (post) {
      setSsid(post.ssid);
      setPassword(post.password);
      setError('');
    }
  }, [post]);

  if (!post) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (!ssid.trim() || !password) {
      setError('SID and password are required.');
      return;
    }
    setSaving(true);
    try {
      await api(`/posts/${post.id}`, { method: 'PATCH', body: { ssid: ssid.trim(), password } });
      toast({ type: 'success', title: 'Post updated', message: 'Your changes are live.', icon: '✏️' });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Edit · ${post.location.name}`}>
      <form className="form compact" onSubmit={submit} noValidate>
        <label className="field">
          <span>SID (network name)</span>
          <input value={ssid} maxLength={32} onChange={(e) => setSsid(e.target.value)} />
        </label>
        <label className="field">
          <span>Wi-Fi password</span>
          <input value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="detail-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}
