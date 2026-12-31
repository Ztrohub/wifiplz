import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { GOOGLE_CLIENT_ID, isConnectionError } from './api.js';
import { Icon } from './icons.jsx';
import { useNativeGoogle, nativeGoogleCredential } from './nativeGoogle.js';
import Portal from './Portal.jsx';
import { useAuth, useToast } from './state.jsx';
import { isDark } from './theme.js';
import { useDialog } from './useDialog.js';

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

// Copies text and says so. `what` is the name shown in the message, for example "Password".
export function useCopy() {
  const { toast } = useToast();
  return async (text, what) => {
    const ok = await copyText(text);
    toast(
      ok
        ? { type: 'success', title: `${what} copied`, icon: 'copy', duration: 2200 }
        : { type: 'error', title: 'Copy failed', message: 'Select the text and copy it manually.' }
    );
  };
}

export function Modal({ open, onClose, title, children, wide }) {
  const ref = useDialog(open, onClose);
  if (!open) return null;
  return (
    <Portal>
      <div className="overlay" onClick={onClose}>
        <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal pop-in ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
          <div className="modal-head">
            <h3>{title}</h3>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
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
      window.google.accounts.id.renderButton(ref.current, { locale: 'en', theme: isDark() ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text });
    };
    if (window.google?.accounts?.id) {
      init();
    } else {
      let script = document.querySelector('script[data-gis]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client?hl=en';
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
          icon: 'key',
          title: 'Welcome!',
          message: 'Your posts, votes and saved passwords now belong to your Google account, so they follow you to any device.',
          confirm: 'Got it',
          secondary: null,
        });
      } else {
        toast({ type: 'success', title: 'Signed in with Google', icon: 'key' });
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

// Loads a list page by page. `load(offset)` returns { posts, total } from the API.
export const PAGE_SIZE = 20;
export function ShowMore({ shown, total, load, onLoaded }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (shown >= total) return null;
  const run = async () => {
    setBusy(true);
    try {
      onLoaded(await load(shown));
    } catch (err) {
      toast({ type: 'error', title: 'Could not load more', message: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn ghost full" onClick={run} disabled={busy}>
      {busy ? 'Loading…' : `Show more (${total - shown} left)`}
    </button>
  );
}
// Adds the next page. Votes can move a post between pages, so one that is already shown is skipped.
export const addPage = (posts, next) => [...posts, ...next.filter((p) => !posts.some((q) => q.id === p.id))];

/* ============================ NAVIGATION ============================ */
export function Navbar() {
  const { me } = useAuth();
  return (
    <header className="navbar">
      <Link to="/" className="logo logo-word" aria-label="WifiPlz home">WIFI<span className="glow">PLZ</span></Link>
      <nav className="nav-links" aria-label="Main">
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/share">Share Wi-Fi</NavLink>
        <NavLink to="/bookmarks">Saved</NavLink>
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
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end><Icon name="home" size={21} />Home</NavLink>
      <NavLink to="/share"><Icon name="add" size={21} />Share</NavLink>
      <NavLink to="/bookmarks"><Icon name="bookmark" size={21} />Saved</NavLink>
      <NavLink to="/me"><Icon name="user" size={21} />Profile</NavLink>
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

// Shown instead of an empty list when a page could not load. A lost connection is worded differently from other
// errors, and both differ from "no data yet".
export function ConnectionNotice({ error, onRetry, compact = false }) {
  const offline = !error || isConnectionError(error);
  return (
    <div className={`card empty${compact ? ' compact' : ''}`} role="alert">
      {!compact && <span className="empty-icon"><Icon name={offline ? 'offline' : 'alert'} size={30} /></span>}
      <h3>{offline ? 'No connection' : 'Could not load this'}</h3>
      <p className="muted">{error?.message || 'Check your Wi-Fi or mobile data and try again.'}</p>
      {onRetry && <button type="button" className="btn ghost small" onClick={onRetry}><Icon name="refresh" size={16} /> Try again</button>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, label, className = '', boxRef, onFocus, children }) {
  return (
    <div className={`search ${className}`} ref={boxRef}>
      <Icon name="search" className="search-icon" />
      <input type="search" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} />
      {value && <button type="button" className="icon-btn" onClick={() => onChange('')} aria-label="Clear search"><Icon name="close" /></button>}
      {children}
    </div>
  );
}

// For pages that need the player account: a placeholder while it loads, or the reason why it did not.
export function AccountNotice() {
  const { ready, error, retry } = useAuth();
  return <div className="page">{ready ? <ConnectionNotice error={error} onRetry={retry} /> : <div className="card skeleton tall" />}</div>;
}

// One look for every "nothing here" card.
export function EmptyCard({ icon, title, children, action }) {
  return (
    <div className="card empty">
      <span className="empty-icon"><Icon name={icon} size={30} /></span>
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}
