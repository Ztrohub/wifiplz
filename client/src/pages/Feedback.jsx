import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../state.jsx';

export default function Feedback() {
  const { toast } = useToast();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    const text = message.trim();
    if (text.length < 5) {
      setError('Please write at least 5 characters.');
      return;
    }
    setSending(true);
    setError('');
    try {
      await api('/feedback', { method: 'POST', body: { message: text } });
      setMessage('');
      setSent(true);
      toast({ type: 'success', title: 'Thank you!', message: 'Your feedback reached the WifiPlz team.', icon: 'feedback' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="page feedback">
      <h1 className="page-title">Send feedback</h1>
      <p className="muted">Found a bug, have an idea, or something should be removed? Tell us here. Only the WifiPlz admins can read it.</p>

      <form className="card form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Your feedback</span>
          <textarea
            rows={6}
            maxLength={1000}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setSent(false);
            }}
            placeholder="What would make WifiPlz better?"
          />
          <small className="muted">{message.length}/1000</small>
        </label>
        {error && <p className="error">{error}</p>}
        {sent && <p className="success">Sent. You can write more anytime.</p>}
        <div className="detail-actions">
          <Link className="btn ghost" to="/settings">Back to settings</Link>
          <button className="btn primary" disabled={sending}>{sending ? 'Sending…' : 'Send feedback'}</button>
        </div>
      </form>
    </div>
  );
}
