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
  const [reports, setReports] = useState(null);
  const [userReports, setUserReports] = useState(null);
  const [reportKind, setReportKind] = useState('posts');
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
    else if (tab === 'reports') {
      api('/admin/reports').then((d) => setReports(d.reports)).catch((e) => setError(e.message));
      api('/admin/user-reports').then((d) => setUserReports(d.reports)).catch((e) => setError(e.message));
    } else loadFeedback();
  }, [me, tab, loadTakedowns, loadFeedback]);

  const decideReport = async (r, action) => {
    setBusy(r.id);
    try {
      const d = await api(`/admin/reports/${r.id}/${action}`, { method: 'POST' });
      setReports(d.reports);
    } catch (err) {
      toast({ type: 'error', title: 'Could not update the report', message: err.message });
    } finally {
      setBusy(null);
    }
  };

  const askDeleteReport = (r) =>
    dialog({
      icon: '🗑️',
      title: 'Delete this password?',
      message: 'The password and all its reports are removed. This cannot be undone.',
      confirm: 'Delete password',
      secondary: 'Cancel',
      onConfirm: () => decideReport(r, 'delete-post'),
    });

  const decideUserReport = async (r, action) => {
    setBusy(r.id);
    try {
      const d = await api(`/admin/user-reports/${r.id}/${action}`, { method: 'POST' });
      setUserReports(d.reports);
    } catch (err) {
      toast({ type: 'error', title: 'Could not update the report', message: err.message });
    } finally {
      setBusy(null);
    }
  };

  const askBanUser = (r) =>
    dialog({
      icon: '⛔',
      title: 'Ban this player?',
      message: 'Their passwords, votes and bookmarks disappear for everyone else. They still see everything themselves.',
      confirm: 'Ban player',
      secondary: 'Cancel',
      onConfirm: () => decideUserReport(r, 'ban'),
    });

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
        <div className="segmented three" role="tablist">
          <span className="seg-indicator" style={{ transform: `translateX(${{ takedowns: 0, feedback: 100, reports: 200 }[tab]}%)` }} />
          <button className={tab === 'takedowns' ? 'on' : ''} onClick={() => setTab('takedowns')}>🚫 Takedowns</button>
          <button className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>💌 Feedback</button>
          <button className={tab === 'reports' ? 'on' : ''} onClick={() => setTab('reports')}>🚩 Reports</button>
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

      {tab === 'reports' && (
        <div className="post-list">
          <div className="segmented" role="tablist">
            <span className="seg-indicator" style={{ transform: `translateX(${reportKind === 'posts' ? 0 : 100}%)` }} />
            <button className={reportKind === 'posts' ? 'on' : ''} onClick={() => setReportKind('posts')}>📝 Passwords</button>
            <button className={reportKind === 'accounts' ? 'on' : ''} onClick={() => setReportKind('accounts')}>👤 Accounts</button>
          </div>
          {reportKind === 'posts' && (
            <>
              {reports === null && !error && <div className="card skeleton tall" />}
              {reports && reports.length === 0 && (
                <div className="card empty"><div className="big-emoji">✅</div><h3>No password reports</h3></div>
              )}
              {reports?.map((r) => (
                <article key={r.id} className="card takedown-card">
                  <div className="row-between wrap">
                    <strong>{r.reason}</strong>
                    <span className="muted small">{timeAgo(r.createdAt)}</span>
                  </div>
                  <p className="small"><strong>{r.ssid}</strong> at {r.location}</p>
                  <p className="small">
                    Reported player: <strong>{r.author}</strong> · Reported by: <strong>{r.reporter}</strong>
                    {r.pendingForPost > 1 ? ` · ${r.pendingForPost} reports on this password` : ''}
                  </p>
                  {r.note && <blockquote className="takedown-note">{r.note}</blockquote>}
                  <div className="takedown-actions">
                    <button className="btn ghost small" disabled={busy === r.id} onClick={() => decideReport(r, 'dismiss')}>Dismiss</button>
                    <button className="btn danger small" disabled={busy === r.id} onClick={() => askDeleteReport(r)}>Delete password</button>
                  </div>
                </article>
              ))}
            </>
          )}
          {reportKind === 'accounts' && (
            <>
              {userReports === null && !error && <div className="card skeleton tall" />}
              {userReports && userReports.length === 0 && (
                <div className="card empty"><div className="big-emoji">✅</div><h3>No account reports</h3></div>
              )}
              {userReports?.map((r) => (
                <article key={r.id} className="card takedown-card">
                  <div className="row-between wrap">
                    <strong>{r.reason}</strong>
                    <span className="muted small">{timeAgo(r.createdAt)}</span>
                  </div>
                  <p className="small">
                    Reported player: <strong>{r.reported}</strong>{r.banned ? ' (banned)' : ''} · Reported by: <strong>{r.reporter}</strong>
                    {r.pendingForUser > 1 ? ` · ${r.pendingForUser} reports on this player` : ''}
                  </p>
                  {r.note && <blockquote className="takedown-note">{r.note}</blockquote>}
                  <div className="takedown-actions">
                    <button className="btn ghost small" disabled={busy === r.id} onClick={() => decideUserReport(r, 'dismiss')}>Dismiss</button>
                    {!r.banned && <button className="btn danger small" disabled={busy === r.id} onClick={() => askBanUser(r)}>Ban player</button>}
                  </div>
                </article>
              ))}
            </>
          )}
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
