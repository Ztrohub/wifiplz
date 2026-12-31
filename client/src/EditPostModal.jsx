import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Modal } from './components.jsx';
import NetworkFields from './NetworkFields.jsx';
import { useToast } from './state.jsx';
import { networkBody, networkErrors } from './wifi.js';

// Edit your own post: the network details. The location stays the same.
export default function EditPostModal({ post, onClose, onSaved }) {
  const { toast } = useToast();
  const [network, setNetwork] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!post) return;
    setNetwork({
      ssid: post.ssid,
      security: post.security || 'wpa',
      password: post.password,
      usesUsername: !!post.usesUsername,
      username: post.username || '',
    });
    setErrors({});
    setError('');
  }, [post]);

  if (!post || !network) return null;

  const submit = async (e) => {
    e.preventDefault();
    const found = networkErrors(network);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setError('');
    try {
      const res = await api(`/posts/${post.id}`, { method: 'PATCH', body: networkBody(network) });
      toast({ type: 'success', title: 'Post updated', message: res.votesReset ? 'Votes start again for the new details.' : '', icon: 'edit' });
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
        <NetworkFields value={network} errors={errors} onChange={(patch) => setNetwork((n) => ({ ...n, ...patch }))} />
        <p className="small muted">Changing these details removes the votes, because they were about the old ones.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions end">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}
