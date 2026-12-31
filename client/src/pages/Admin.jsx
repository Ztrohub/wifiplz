import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth, useToast } from '../state.jsx';
import { AccountNotice, EmptyCard, timeAgo } from '../components.jsx';
import AdSettings from './AdSettings.jsx';

const STATUS_LABEL = { pending: 'Pending', accepted: 'Taken down', rejected: 'Rejected' };

// Unread items first, oldest first. Read items go below, newest first, and are greyed out.
// The same rule is used in every section.
function sortInbox(items) {
  if (!items) return items;
  const unread = items.filter((i) => !i.readAt).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const read = items.filter((i) => i.readAt).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return [...unread, ...read];
}

const unreadOf = (items) => (items || []).filter((i) => !i.readAt).length;

// Links from the admin panel carry state.back, so the target page can offer a Back button.
const fromAdmin = { back: true };

// A small clickable pill that opens a player's profile.
function UserPill({ id, role, name }) {
  const label = (
    <>
      {role}: <strong>{name}</strong>
    </>
  );
  return id ? (
    <Link className="admin-pill" to={`/user/${id}`} state={fromAdmin}>{label}</Link>
  ) : (
    <span className="admin-pill">{label}</span>
  );
}

// One card layout for every admin list: title, details, pills, note, and actions.
function InboxCard({ item, title, titleTo, details, pills, note, actions, onRead }) {
  return (
    <article className={`card admin-item${item.readAt ? ' inbox-read' : ''}`}>
      <header className="admin-item-head">
        <div className="inbox-title">
          {titleTo ? (
            <Link className="location-name-link" to={titleTo} state={fromAdmin}>{title}</Link>
          ) : (
            <strong>{title}</strong>
          )}
          <span className="small muted">{timeAgo(item.createdAt)}</span>
        </div>
        {item.readAt && <span className="read-badge">Read</span>}
      </header>
      {details}
      <div className="pill-row">{pills}</div>
      {note && <blockquote className="takedown-note">{note}</blockquote>}
      <div className="manage-row">
        {actions}
        {!item.readAt && (
          <button className="btn ghost small" onClick={onRead}>Mark as read</button>
        )}
      </div>
    </article>
  );
}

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

  // Marks one item as read (the server keeps the flag; the list is updated here straight away).
  const markRead = async (kind, id, setList) => {
    try {
      await api(`/admin/read/${kind}/${id}`, { method: 'POST' });
      const now = new Date().toISOString();
      setList((list) => list?.map((i) => (i.id === id ? { ...i, readAt: now } : i)));
    } catch (err) {
      toast({ type: 'error', title: 'Could not mark as read', message: err.message });
    }
  };

  const markAllRead = async (kind, setList) => {
    try {
      await api(`/admin/read-all/${kind}`, { method: 'POST' });
      const now = new Date().toISOString();
      setList((list) => list?.map((i) => (i.readAt ? i : { ...i, readAt: now })));
    } catch (err) {
      toast({ type: 'error', title: 'Could not mark as read', message: err.message });
    }
  };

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
      icon: 'delete',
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
      icon: 'ban',
      title: 'Ban this player?',
      message: 'Their passwords and votes disappear for everyone else. They still see everything themselves.',
      confirm: 'Ban player',
      secondary: 'Cancel',
      onConfirm: () => decideUserReport(r, 'ban'),
    });

  if (!me) return <AccountNotice />;

  if (!me.user.isAdmin) {
    return (
      <div className="page">
        <EmptyCard icon="lock" title="Admins only" action={<Link className="btn primary" to="/">Back to home</Link>}>This page is for WifiPlz admins.</EmptyCard>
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
        icon: action === 'accept' ? 'ban' : 'success',
      });
    } catch (err) {
      toast({ type: 'error', title: 'Could not update', message: err.message });
    } finally {
      setBusy(null);
    }
  };

  const askAccept = (item) => {
    dialog({
      icon: 'ban',
      title: `Take down ${item.location.name}?`,
      message: 'Every password here, including ones people saved, will be hidden. Nobody can add new passwords to this location.',
      confirm: 'Accept takedown',
      secondary: 'Cancel',
      onConfirm: () => decide(item, 'accept'),
    });
  };

  const markAllButton = (count, onClick) => (
    <div className="inbox-bar">
      <button className="btn ghost small" disabled={!count} onClick={onClick}>Mark all as read ({count})</button>
    </div>
  );

  const takedownSorted = sortInbox(takedowns);
  const feedbackSorted = sortInbox(feedback);
  const reportsSorted = sortInbox(reports);
  const userReportsSorted = sortInbox(userReports);

  return (
    <div className="page admin">
      <h1 className="page-title">Admin</h1>
      <div className="admin-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'takedowns'} className={tab === 'takedowns' ? 'on' : ''} onClick={() => setTab('takedowns')}>Takedowns</button>
        <button type="button" role="tab" aria-selected={tab === 'feedback'} className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>Feedback</button>
        <button type="button" role="tab" aria-selected={tab === 'reports'} className={tab === 'reports' ? 'on' : ''} onClick={() => setTab('reports')}>Reports</button>
        <button type="button" role="tab" aria-selected={tab === 'ads'} className={tab === 'ads' ? 'on' : ''} onClick={() => setTab('ads')}>Ads</button>
      </div>

      {error && <div className="card empty"><p className="error">{error}</p></div>}

      {tab === 'takedowns' && (
        <div className="post-list">
          {markAllButton(unreadOf(takedowns), () => markAllRead('takedowns', setTakedowns))}
          {takedowns === null && !error && <div className="card skeleton tall" />}
          {takedowns && takedowns.length === 0 && (
            <EmptyCard icon="success" title="No takedown requests" />
          )}
          {takedownSorted?.map((t) => (
            <InboxCard
              key={t.id}
              item={t}
              title={t.location.name}
              titleTo={`/location/${t.location.id}`}
              details={
                <p className="small muted">
                  {STATUS_LABEL[t.status]} · {t.ownerConfirmed ? 'Requester confirmed ownership' : 'Ownership not confirmed'}
                </p>
              }
              pills={<UserPill id={t.requesterId} role="Requested by" name={t.requester} />}
              note={t.note}
              onRead={() => markRead('takedowns', t.id, setTakedowns)}
              actions={
                t.status === 'pending' && (
                  <>
                    <button className="btn ghost small" disabled={busy === t.id} onClick={() => decide(t, 'reject')}>Reject takedown</button>
                    <button className="btn danger small" disabled={busy === t.id} onClick={() => askAccept(t)}>Accept takedown</button>
                  </>
                )
              }
            />
          ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="post-list">
          <div className="admin-tabs sub-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={reportKind === 'posts'} className={reportKind === 'posts' ? 'on' : ''} onClick={() => setReportKind('posts')}>Passwords</button>
            <button type="button" role="tab" aria-selected={reportKind === 'accounts'} className={reportKind === 'accounts' ? 'on' : ''} onClick={() => setReportKind('accounts')}>Accounts</button>
          </div>
          {reportKind === 'posts' && (
            <>
              {markAllButton(unreadOf(reports), () => markAllRead('post-reports', setReports))}
              {reports === null && !error && <div className="card skeleton tall" />}
              {reports && reports.length === 0 && (
                <EmptyCard icon="success" title="No password reports" />
              )}
              {reportsSorted?.map((r) => (
                <InboxCard
                  key={r.id}
                  item={r}
                  title={r.reason}
                  titleTo={r.postId && r.locationId ? `/location/${r.locationId}` : null}
                  details={
                    <div className="report-facts small">
                      <p><strong>Location:</strong> {r.location || '—'}</p>
                      <p><strong>SSID:</strong> {r.ssid || '—'}</p>
                      {r.username && <p><strong>Username:</strong> <code>{r.username}</code></p>}
                      <p><strong>Password:</strong> {r.password ? <code>{r.password}</code> : <span className="muted">not kept (post deleted before this was saved)</span>}</p>
                      {!r.postId && <p className="muted">The password has been deleted.</p>}
                      {r.pendingForPost > 1 && <p className="muted">{r.pendingForPost} reports on this password</p>}
                    </div>
                  }
                  pills={
                    <>
                      <UserPill id={r.authorId} role="Reported player" name={r.author} />
                      <UserPill id={r.reporterId} role="Reported by" name={r.reporter} />
                    </>
                  }
                  note={r.note}
                  onRead={() => markRead('post-reports', r.id, setReports)}
                  actions={
                    r.status === 'pending' && (
                      <>
                        <button className="btn ghost small" disabled={busy === r.id} onClick={() => decideReport(r, 'dismiss')}>Dismiss</button>
                        <button className="btn danger small" disabled={busy === r.id} onClick={() => askDeleteReport(r)}>Delete password</button>
                      </>
                    )
                  }
                />
              ))}
            </>
          )}
          {reportKind === 'accounts' && (
            <>
              {markAllButton(unreadOf(userReports), () => markAllRead('user-reports', setUserReports))}
              {userReports === null && !error && <div className="card skeleton tall" />}
              {userReports && userReports.length === 0 && (
                <EmptyCard icon="success" title="No account reports" />
              )}
              {userReportsSorted?.map((r) => (
                <InboxCard
                  key={r.id}
                  item={r}
                  title={r.reason}
                  details={
                    <p className="small muted">
                      {r.banned ? 'Player is banned' : 'Player is active'}
                      {r.pendingForUser > 1 ? ` · ${r.pendingForUser} reports on this player` : ''}
                    </p>
                  }
                  pills={
                    <>
                      <UserPill id={r.userId} role="Reported player" name={r.reported} />
                      <UserPill id={r.reporterId} role="Reported by" name={r.reporter} />
                    </>
                  }
                  note={r.note}
                  onRead={() => markRead('user-reports', r.id, setUserReports)}
                  actions={
                    r.status === 'pending' && (
                      <>
                        <button className="btn ghost small" disabled={busy === r.id} onClick={() => decideUserReport(r, 'dismiss')}>Dismiss</button>
                        {!r.banned && <button className="btn danger small" disabled={busy === r.id} onClick={() => askBanUser(r)}>Ban player</button>}
                      </>
                    )
                  }
                />
              ))}
            </>
          )}
        </div>
      )}

      {tab === 'ads' && <AdSettings />}

      {tab === 'feedback' && (
        <div className="post-list">
          {markAllButton(unreadOf(feedback), () => markAllRead('feedback', setFeedback))}
          {feedback === null && !error && <div className="card skeleton tall" />}
          {feedback && feedback.length === 0 && (
            <EmptyCard icon="inbox" title="No feedback yet" />
          )}
          {feedbackSorted?.map((f) => (
            <InboxCard
              key={f.id}
              item={f}
              title="Feedback"
              pills={<UserPill id={f.fromId} role="From" name={f.from} />}
              note={f.message}
              onRead={() => markRead('feedback', f.id, setFeedback)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
