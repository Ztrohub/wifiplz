import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth, useToast } from '../state.jsx';
import { timeAgo } from '../components.jsx';

const STATUS_LABEL = { pending: 'Pending', accepted: 'Taken down', rejected: 'Rejected' };

export default function Admin() {
  const { me } = useAuth();
  const { toast, dialog } = useToast();
  const [tab, setTab] = useState('takedowns');
  const [takedowns, setTakedowns] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const loadTakedowns = useCallback(() => {
    api('/admin/takedowns').then((d) => setTakedowns(d.takedowns)).catch((e) => setError(e.message));
  }, []);

  const loadFeedback = useCallback(() => {
    api('/admin/feedback').then((d) => setFeedback(d.feedback)).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!me?.user?.isAdmin) return;
    if (tab === 'takedowns') loadTakedowns();
    else loadFeedback();
  }, [me, tab, loadTakedowns, loadFeedback]);

  if (!me) return <div className="page"><div className="card skeleton tall" /></div>;

  if (!me.user.isAdmin) {
    return (
      <div className="page">
        <div className="card empty">
          <div className="big-emoji">🔒</div>
          <h3>Admins only</h3>
          <p className="muted">This page is for WifiPlz admins.</p>
          <Link className="btn primary" to="/">Back to home</Link>
        </div>
      </div>
    );
  }

  const decide = async (item, action) => {
    setBusy(item.id);
    try {
      const d = await api(`/admin/takedowns/${item.id}/${action}`, { method: 'POST' });
      setTakedowns(d.takedowns);
      toast({
        type: 'success',
        title: action === 'accept' ? 'Location taken down' : 'Takedown rejected',
        message: action === 'accept' ? `${item.location.name} is hidden from everyone.` : 'The location stays online.',
        icon: action === 'accept' ? '🚫' : '✅',
      });
    } catch (err) {
      toast({ type: 'error', title: 'Could not update', message: err.message });
    } finally {
      setBusy(null);
    }
  };

  const askAccept = (item) => {
    dialog({
      icon: '🚫',
      title: `Take down ${item.location.name}?`,
      message: 'Every password here, including ones people bookmarked, will be hidden. Nobody can add new passwords to this location.',
      confirm: 'Accept takedown',
      secondary: 'Cancel',
      onConfirm: () => decide(item, 'accept'),
    });
  };

  return (
    <div className="page admin">
      <h1 className="page-title">Admin</h1>
      <div className="toolbar">
        <div className="segmented" role="tablist">
          <span className="seg-indicator" style={{ transform: `translateX(${tab === 'takedowns' ? 0 : 100}%)` }} />
          <button className={tab === 'takedowns' ? 'on' : ''} onClick={() => setTab('takedowns')}>🚫 Takedowns</button>
          <button className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>💌 Feedback</button>
        </div>
      </div>

      {error && <div className="card empty"><p className="error">{error}</p></div>}

      {tab === 'takedowns' && (
        <div className="post-list">
          {takedowns === null && !error && <div className="card skeleton tall" />}
          {takedowns && takedowns.length === 0 && (
            <div className="card empty"><div className="big-emoji">🎉</div><h3>No takedown requests</h3></div>
          )}
          {takedowns?.map((t) => (
            <article key={t.id} className="card admin-item">
              <header className="admin-item-head">
                <div>
                  <Link className="location-name-link" to={`/location/${t.location.id}`}>{t.location.name}</Link>
                  <p className="small muted">Requested by {t.requester} · {timeAgo(t.createdAt)}</p>
                </div>
                <span className={`verdict ${t.status === 'accepted' ? 'bad' : t.status === 'rejected' ? 'good' : ''}`}>
                  {STATUS_LABEL[t.status]}
                </span>
              </header>
              <p className="small muted">{t.ownerConfirmed ? '✔ Requester confirmed ownership' : '⚠ Ownership not confirmed'}</p>
              <blockquote className="takedown-note">{t.note}</blockquote>
              {t.status === 'pending' && (
                <div className="manage-row">
                  <button className="btn ghost small" disabled={busy === t.id} onClick={() => decide(t, 'reject')}>Reject takedown</button>
                  <button className="btn danger small" disabled={busy === t.id} onClick={() => askAccept(t)}>Accept takedown</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {tab === 'feedback' && (
        <div className="post-list">
          {feedback === null && !error && <div className="card skeleton tall" />}
          {feedback && feedback.length === 0 && (
            <div className="card empty"><div className="big-emoji">📭</div><h3>No feedback yet</h3></div>
          )}
          {feedback?.map((f) => (
            <article key={f.id} className="card admin-item">
              <header className="admin-item-head">
                <strong>{f.from}</strong>
                <span className="small muted">{timeAgo(f.createdAt)}</span>
              </header>
              <p className="feedback-text">{f.message}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
