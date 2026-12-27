import { useEffect, useRef, useState } from 'react';
import { useNativeGoogle, nativeGoogleCredential } from './nativeGoogle.js';


// SID and Username lines: the labels share one column and the values start in a second column,
// so long values wrap underneath their own value column.
function SidGrid({ post, compact = false }) {
  const lines = [['SID:', post.ssid]];
  if (post.usesUsername) lines.push(['Username:', post.username]);
  return (
    <div className={`sid-grid ${compact ? 'is-compact' : ''}`}>
      {lines.map(([label, value]) => (
        <div className="sid-row" key={label}>
          <span className="field-label">{label}</span>
          <span className="sid-value">{value}</span>
        </div>
      ))}
    </div>
  );
}
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { withAd } from './ads.js';
import ReportModal, { REPORT_REASONS } from './ReportModal.jsx';
import Portal from './Portal.jsx';
import { QRCodeSVG } from 'qrcode.react';
import { api, GOOGLE_CLIENT_ID } from './api.js';
import { useAuth, useToast } from './state.jsx';

// Cut a long address on cards to ADDRESS_MAX characters followed by "..."
export const ADDRESS_MAX = 36;
export function shortAddress(text) {
  if (!text) return text;
  return text.length > ADDRESS_MAX ? text.slice(0, ADDRESS_MAX).trimEnd() + "..." : text;
}

export function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

// Wi-Fi QR format: WIFI:T:WPA;S:<ssid>;P:<password>;;  (special characters must be escaped)
export const wifiString = (ssid, password) => {
  const esc = (s) => s.replace(/([\\;,":])/g, '\\$1');
  return `WIFI:T:WPA;S:${esc(ssid)};P:${esc(password)};;`;
};

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <Portal>
      <div className="overlay" onClick={onClose}>
        <div className={`modal pop-in ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
          <div className="modal-head">
            <h3>{title}</h3>
            <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
          {children}
        </div>
      </div>
    </Portal>
  );
}

export function LevelBadge({ level, size = 'sm' }) {
  return <span className={`level-badge lvl-${size}`} title={`Level ${level}`}>Lv {level}</span>;
}

export function XPBar({ progress, exp }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setPct(Math.round((progress?.pct || 0) * 100)), 120);
    return () => clearTimeout(t);
  }, [progress]);
  return (
    <div className="xp-block">
      <div className="xp" title={`${exp} EXP total`}>
        <div className="xp-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="muted small">
        {progress ? `${progress.current} / ${progress.needed} EXP to next level` : ''}
      </span>
    </div>
  );
}

export function Avatar({ name = '?', url, size = 40 }) {
  const initials = name.split(/[\s]+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return url ? (
    <img className="avatar" src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials}</span>
  );
}

// Loads Google Identity Services once and renders the official sign-in button.
export function GoogleSignInButton({ onCredential, text = 'signin_with' }) {
  const ref = useRef(null);
  const { toast } = useToast();
  const native = useNativeGoogle();

  useEffect(() => {
    if (native || !GOOGLE_CLIENT_ID || !ref.current) return;
    let cancelled = false;
    const init = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (resp) => onCredential(resp.credential),
      });
      ref.current.innerHTML = '';
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', shape: 'pill', text });
    };
    if (window.google?.accounts?.id) {
      init();
    } else {
      let script = document.querySelector('script[data-gis]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.dataset.gis = '1';
        document.head.appendChild(script);
      }
      script.addEventListener('load', init);
      script.addEventListener('error', () => toast({ type: 'error', title: 'Could not load Google', message: 'Check your connection and try again.' }));
    }
    return () => {
      cancelled = true;
    };
  }, [onCredential, text, toast, native]);

  if (!GOOGLE_CLIENT_ID) {
    return <button className="btn ghost small" disabled title="Set VITE_GOOGLE_CLIENT_ID to enable">Google login not configured</button>;
  }
  if (native) {
    // Inside the APK the Google account picker is the native Android one.
    return (
      <button
        className="btn primary google-native"
        onClick={async () => {
          try {
            onCredential(await nativeGoogleCredential());
          } catch (err) {
            toast({ type: 'error', title: 'Google sign-in', message: err.message });
          }
        }}
      >
        Continue with Google
      </button>
    );
  }
  return <div ref={ref} className="google-btn" />;
}

export function useGoogleLogin() {
  const { loginWithGoogle } = useAuth();
  const { toast, celebrate, burst, dialog } = useToast();
  return async (credential) => {
    try {
      const achievements = await loginWithGoogle(credential);
      // The welcome message is shown once per device; later sign-ins only get a short confirmation.
      if (!localStorage.getItem('wifiplz.welcomedGoogle')) {
        localStorage.setItem('wifiplz.welcomedGoogle', '1');
        dialog({
          icon: '🔐',
          title: 'Welcome!',
          message: 'Your passwords, votes and bookmarks are saved to your Google account, so they follow you to any device.',
          confirm: 'Got it',
          secondary: null,
        });
      } else {
        toast({ type: 'success', title: 'Signed in with Google', message: '', icon: '🔐' });
      }
      celebrate(achievements);
      burst();
    } catch (err) {
      toast({ type: 'error', title: 'Sign-in failed', message: err.message });
    }
  };
}

// Soft confetti burst; triggered by ToastProvider.burst()
export function ConfettiLayer() {
  const { confetti } = useToast();
  const [pieces, setPieces] = useState([]);
  useEffect(() => {
    if (!confetti) return;
    const colors = ['#2f6f5e', '#c9a46a', '#e8b4a0', '#8fb8a8', '#f2d7a2', '#7c8fb8'];
    const next = Array.from({ length: 60 }, (_, i) => ({
      id: `${confetti}-${i}`,
      left: Math.random() * 100,
      delay: Math.random() * 0.4,
      dur: 2 + Math.random() * 1.4,
      color: colors[i % colors.length],
      rot: Math.random() * 540 - 270,
      w: 6 + Math.random() * 5,
    }));
    setPieces(next);
    const t = setTimeout(() => setPieces([]), 4000);
    return () => clearTimeout(t);
  }, [confetti]);
  if (!pieces.length) return null;
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p) => (
        <span
          key={p.id}
          style={{
            left: `${p.left}%`,
            background: p.color,
            width: p.w,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.dur}s`,
            '--rot': `${p.rot}deg`,
          }}
        />
      ))}
    </div>
  );
}

/* ============================ POST CARD ============================ */
// manage: show Edit / Delete (your own posts). The parent handles both, via onEdit / onDelete.
export function PostCard({ post: initial, showLocation = false, index = 0, manage = false, onEdit, onDelete }) {
  const navigate = useNavigate();
  const { me, refresh } = useAuth();
  const { toast, celebrate, openQr, dialog } = useToast();
  const [gone, setGone] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [post, setPost] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const [saved, setSaved] = useState(!!initial.bookmarked);

  useEffect(() => {
    setPost(initial);
    setSaved(!!initial.bookmarked);
  }, [initial]);

  const isOwn = me?.user?.id === post.author.id;
  const total = post.up + post.down;
  const upPct = total ? (post.up / total) * 100 : 0;
  const downPct = total ? (post.down / total) * 100 : 0;
  const confidence = total ? Math.round(upPct) : null;
  const verdict =
    total >= 2 && post.down > post.up
      ? { cls: 'bad', text: 'Reported not working' }
      : post.up >= 3 && post.up > post.down
        ? { cls: 'good', text: 'Confirmed working' }
        : null;

  const handleCopy = async () => {
    const ok = await copyText(post.password);
    toast(ok ? { type: 'success', title: 'Copied', message: `Password for ${post.ssid} is on your clipboard.`, icon: '📋' } : { type: 'error', title: 'Copy failed', message: 'Select the text and copy it manually.' });
  };

  // Clicking the vote you already gave cancels it. Clicking the other one changes it.
  const vote = async (value) => {
    if (isOwn) {
      setShake(true);
      setTimeout(() => setShake(false), 500);
      toast({ type: 'info', title: 'This is your password', message: 'Your own posts always start with a thumbs up.', icon: '🙃' });
      return;
    }
    if (busy) return;
    const next = post.myVote === value ? 0 : value;
    setBusy(true);
    try {
      const res = await api(`/posts/${post.id}/vote`, { method: 'POST', body: { value: next } });
      setPost((p) => ({ ...p, myVote: res.myVote, up: res.up, down: res.down }));
      const title = next === 0 ? 'Vote removed' : next === 1 ? 'Marked as working' : 'Marked as not working';
      toast({ type: next === -1 ? 'info' : 'success', title, message: next === 0 ? 'You can vote again at any time.' : 'Thanks for helping others get online.', icon: next === 1 ? '👍' : next === -1 ? '👎' : '↩️' });
      celebrate(res.newAchievements);
      refresh().catch(() => {});
    } catch (err) {
      toast({ type: 'error', title: 'Vote not saved', message: err.message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  // Bookmarks are private to the person who saved them. The count is public and updates straight away.
  const toggleBookmark = async () => {
    const next = !saved;
    const before = post.bookmarks || 0;
    setSaved(next);
    setPost((p) => ({ ...p, bookmarks: Math.max(0, before + (next ? 1 : -1)) }));
    try {
      await api(`/posts/${post.id}/bookmark`, { method: next ? 'POST' : 'DELETE' });
      toast({ type: 'success', title: next ? 'Bookmarked' : 'Removed from bookmarks', message: next ? 'Find it under Saved and on your profile.' : '', icon: next ? '🔖' : '🗑️', duration: 2200 });
    } catch (err) {
      setSaved(!next);
      setPost((p) => ({ ...p, bookmarks: before }));
      toast({ type: 'error', title: 'Bookmark not saved', message: err.message });
    }
  };

  const upActive = isOwn || post.myVote === 1;
  const downActive = post.myVote === -1;

  if (gone) return null;

  const adminDelete = () =>
    dialog({
      icon: '🗑️',
      title: 'Delete this password?',
      message: 'As admin you are removing another player’s password. This cannot be undone.',
      confirm: 'Delete',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/posts/${post.id}`, { method: 'DELETE' });
          setGone(true);
          toast({ type: 'success', title: 'Password deleted', message: '', icon: '🗑️' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not delete', message: err.message });
        }
      },
    });

  return (
    <article className={`card post ${shake ? 'shake' : ''} ${saved ? 'is-saved' : ''}`} style={{ animationDelay: `${index * 60}ms` }}>
      <header className="post-head">
        <div className="post-ssid">
          <div className="post-title">
            {showLocation ? (
              <>
                <h4 className="post-location-title"><Link className="location-name-link" to={`/location/${post.location.id}`} onClick={withAd(navigate, `/location/${post.location.id}`)}>{post.location.name}</Link></h4>
                {post.location.address && <p className="muted small location-address" title={post.location.address}>{shortAddress(post.location.address)}</p>}
                <SidGrid compact post={post} />
              </>
            ) : (
              <SidGrid post={post} />
            )}
          </div>
        </div>
        <div className="post-badges">
          {saved && <span className="saved-ribbon">🔖 Bookmarked</span>}
          {verdict && <span className={`verdict ${verdict.cls}`}>{verdict.text}</span>}
        </div>
      </header>

      <div className="pw-row">
        <span className="field-label">Password:</span>
        <button type="button" className="pw-copy" onClick={handleCopy} title="Click to copy">
          <code className="pw">{post.password}</code>
          <span className="copy-hint">Click to copy!</span>
        </button>
        <button type="button" className="btn ghost small qr-btn" onClick={() => openQr({ ssid: post.ssid, password: post.password })}>
          🔳 Show QR Code
        </button>
      </div>

      <div className="meter-block">
        <div className="meter" role="img" aria-label={total ? `${post.up} voters say it works, ${post.down} say it does not` : 'No votes yet'}>
          {total > 0 && <div className="meter-up" style={{ width: `${upPct}%` }} />}
          {total > 0 && <div className="meter-down" style={{ width: `${downPct}%` }} />}
        </div>
        <div className="meter-legend">
          <span className="ok">👍 {post.up} works</span>
          <span className="meter-summary">
            {confidence == null ? 'No votes yet' : `${confidence}% of ${total} voter${total === 1 ? '' : 's'} say it works`}
          </span>
          <span className="bad">{post.down} not working 👎</span>
        </div>
      </div>

      <footer className="post-foot">
        <div className="votes">
          <button
            className={`vote up ${upActive ? 'active' : ''}`}
            onClick={() => vote(1)}
            disabled={busy}
            aria-pressed={upActive}
            title={isOwn ? 'Your post starts with a thumbs up' : post.myVote === 1 ? 'Click again to remove your vote' : 'Works'}
          >
            👍 Works
          </button>
          <button
            className={`vote down ${downActive ? 'active' : ''}`}
            onClick={() => vote(-1)}
            disabled={busy || isOwn}
            aria-pressed={downActive}
            title={isOwn ? 'You cannot mark your own password as not working' : post.myVote === -1 ? 'Click again to remove your vote' : "Doesn't work"}
          >
            👎 Doesn't work
          </button>
          <button
            className={`bookmark-btn ${saved ? 'on' : ''}`}
            onClick={toggleBookmark}
            aria-pressed={saved}
            title={saved ? 'Remove from your bookmarks' : 'Bookmark this password'}
          >
            {saved ? '🔖 Bookmarked' : '🏷️ Bookmark'}
          </button>
          {!isOwn && (
            <button type="button" className="btn ghost small" onClick={() => setReportOpen(true)} title="Report this password">🚩 Report</button>
          )}
          {me?.user?.isAdmin && !isOwn && (
            <button type="button" className="btn ghost small danger" onClick={adminDelete}>🗑️ Delete (admin)</button>
          )}
          <small className="bookmark-count muted" title="How many people bookmarked this password">
            {(post.bookmarks || 0) === 1 ? '1 bookmark' : `${post.bookmarks || 0} bookmarks`}
          </small>
        </div>
        <div className="author-row">
          <Avatar name={post.author.displayName} url={post.author.avatarUrl} size={26} />
          <Link to={`/user/${post.author.id}`} className="author link">{post.author.displayName}</Link>
          <LevelBadge level={post.author.level} />
          <span className="muted small">· {timeAgo(post.createdAt)}</span>
        </div>
        {manage && (
          <div className="manage-row">
            <button type="button" className="btn ghost small" onClick={() => onEdit?.(post)}>✏️ Edit</button>
            <button type="button" className="btn ghost small danger" onClick={() => onDelete?.(post)}>🗑️ Delete</button>
          </div>
        )}
      </footer>
      {reportOpen && <ReportModal endpoint={`/posts/${post.id}/report`} title="Report this password" reasons={REPORT_REASONS} onClose={() => setReportOpen(false)} />}
    </article>
  );
}

/* ============================ NAVIGATION ============================ */
export function Navbar() {
  const { me } = useAuth();
  return (
    <header className="navbar">
      <Link to="/" className="logo logo-word" aria-label="WifiPlz home">WIFI<span className="glow">PLZ</span></Link>
      <nav className="nav-links">
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/share">Share Wi-Fi</NavLink>
        <NavLink to="/bookmarks">Saved</NavLink>
        <NavLink to="/feedback">Feedback</NavLink>
        {me?.user?.isAdmin && <NavLink to="/admin">Admin</NavLink>}
        <NavLink to="/me">Profile</NavLink>
      </nav>
      {me && (
        <Link to="/me" className="nav-player" title="Your profile">
          <Avatar name={me.user.displayName} url={me.user.avatarUrl} size={30} />
          <span className="nav-name">{me.user.displayName}</span>
          <LevelBadge level={me.level} />
        </Link>
      )}
    </header>
  );
}

export function BottomNav() {
  return (
    <nav className="bottom-nav">
      <NavLink to="/" end><span>🏠</span>Home</NavLink>
      <NavLink to="/share"><span>➕</span>Share</NavLink>
      <NavLink to="/bookmarks"><span>🔖</span>Saved</NavLink>
      <NavLink to="/me"><span>👤</span>Profile</NavLink>
    </nav>
  );
}

// Shown while a page's data is loading, so the player sees progress instead of an empty page.
export function LoadingScreen({ label = 'Loading…' }) {
  return (
    <div className="card loading-screen" role="status" aria-live="polite">
      <div className="spinner" aria-hidden />
      <p className="muted">{label}</p>
    </div>
  );
}

// Shown instead of an empty list when the page could not reach the server (offline or server down).
// It is different from "no data yet", so people know to check their connection.
export function ConnectionNotice({ message, onRetry, compact = false }) {
  return (
    <div className={`card empty connection-notice${compact ? ' compact' : ''}`} role="alert">
      {!compact && <div className="big-emoji">📡</div>}
      <h3>No connection</h3>
      <p className="muted">{message || 'Check your Wi-Fi or mobile data and try again.'}</p>
      {onRetry && <button type="button" className="btn ghost small" onClick={onRetry}>Try again</button>}
    </div>
  );
}
