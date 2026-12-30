import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, clearToken, getDeviceId, getToken, setToken } from './api.js';
import { nativeGoogleSignOut } from './nativeGoogle.js';
import Portal from './Portal.jsx';

/* ============================ AUTH ============================ */
const AuthContext = createContext(null);

// Last profile we saw, kept on this device so the app still opens offline. The email is not stored.
const ME_KEY = 'wifiplz.me';

// Rejects if the promise does not settle in time, so a stuck request cannot freeze a button.
function within(ms, promise) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out.")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}
function cachedMe() {
  try {
    return JSON.parse(localStorage.getItem(ME_KEY) || 'null');
  } catch {
    return null;
  }
}
function cacheMe(profile) {
  try {
    const { user, ...rest } = profile;
    localStorage.setItem(ME_KEY, JSON.stringify({ ...rest, user: user && { ...user, email: undefined } }));
  } catch {
    // Storage full or blocked: the app still works, it just cannot open offline.
  }
}

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);
  // Goes up on every logout. A request that started before a logout must not write the old account back.
  const sessionRef = useRef(0);

  const applyProfile = useCallback((data) => {
    const { token, newAchievements, ...profile } = data;
    if (token) setToken(token);
    setMe(profile);
    cacheMe(profile);
    return newAchievements || [];
  }, []);

  const createGuest = useCallback(async () => {
    const data = await api('/auth/guest', { method: 'POST', body: { deviceId: getDeviceId() }, auth: false });
    return applyProfile(data);
  }, [applyProfile]);

  // Only a real rejection from the server (401/403) ends the saved login. A failed request with no
  // answer (no internet, server down) keeps the login and shows the last profile we saw.
  const bootstrap = useCallback(async () => {
    const token = getToken();
    const session = sessionRef.current;
    try {
      if (token) {
        const profile = await api('/me');
        if (session !== sessionRef.current) return;
        setMe(profile);
        cacheMe(profile);
      } else {
        await createGuest();
      }
    } catch (err) {
      if (session !== sessionRef.current) return;
      if (err.status === 401 || err.status === 403) {
        clearToken();
        localStorage.removeItem(ME_KEY);
        await createGuest().catch(() => {});
      } else if (token) {
        const saved = cachedMe();
        if (saved) setMe(saved);
      }
    } finally {
      setReady(true);
    }
  }, [createGuest]);

  useEffect(() => {
    bootstrap();
    // When the connection comes back, check the account again.
    window.addEventListener('online', bootstrap);
    return () => window.removeEventListener('online', bootstrap);
  }, [bootstrap]);

  const refresh = useCallback(async () => {
    const session = sessionRef.current;
    const profile = await api('/me');
    if (session !== sessionRef.current) return profile;
    setMe(profile);
    return profile;
  }, []);

  const loginWithGoogle = useCallback(
    async (credential) => {
      const data = await api('/auth/google', { method: 'POST', body: { credential } });
      return applyProfile(data);
    },
    [applyProfile]
  );

  // Back to a fresh guest on this device. The account and its data stay on the server.
  const logout = useCallback(async () => {
    // Drop the login and the saved profile first, so the app never shows the old account while the rest runs.
    sessionRef.current += 1;
    clearToken();
    localStorage.removeItem(ME_KEY);
    setMe(null);
    // Forget the Google account on this device, so the next sign-in lets the person pick any account.
    // Google can leave this call hanging on some phones, so wait at most 4 seconds and carry on.
    await within(4000, nativeGoogleSignOut()).catch(() => {});
    window.google?.accounts?.id?.disableAutoSelect?.();
    try {
      await within(15000, createGuest());
    } catch {
      throw new Error("You are logged out on this phone. Connect to the internet to continue as a new guest.");
    }
  }, [createGuest]);

  return (
    <AuthContext.Provider value={{ me, ready, refresh, loginWithGoogle, logout }}>{children}</AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

/* ============================ TOASTS, DIALOGS, ACHIEVEMENTS, CONFETTI ============================ */
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [confetti, setConfetti] = useState(0);
  // One page-level QR popup (see QrLayer), so it is never clipped by a post card.
  const [qr, setQr] = useState(null);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback(
    ({ type = 'info', title, message = '', icon, duration = 3200 }) => {
      const id = ++idRef.current;
      setToasts((list) => [...list.slice(-3), { id, type, title, message, icon }]);
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss]
  );

  const burst = useCallback(() => setConfetti((n) => n + 1), []);

  const celebrate = useCallback(
    (achievements = []) => {
      achievements.forEach((a, i) => {
        setTimeout(() => {
          toast({ type: 'achievement', title: `Achievement unlocked: ${a.name}`, message: `${a.desc} · +${a.exp} EXP`, icon: a.icon, duration: 5000 });
        }, i * 700);
      });
      if (achievements.length) burst();
    },
    [toast, burst]
  );

  return (
    <ToastContext.Provider value={{ toast, dialog: setDialog, celebrate, burst, confetti, qr, openQr: setQr, closeQr: () => setQr(null) }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`} onClick={() => dismiss(t.id)}>
            <span className="toast-icon">{t.icon || (t.type === 'error' ? '⚠️' : t.type === 'success' ? '✅' : 'ℹ️')}</span>
            <div>
              <strong>{t.title}</strong>
              {t.message && <p>{t.message}</p>}
            </div>
          </div>
        ))}
      </div>
      {dialog && (
        <Portal>
        <div className="overlay" onClick={() => setDialog(null)}>
          <div className="dialog pop-in" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-icon bounce">{dialog.icon || '🎮'}</div>
            <h2>{dialog.title}</h2>
            {dialog.message && <p>{dialog.message}</p>}
            <div className="dialog-actions">
              {dialog.secondary && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    const cb = dialog.onSecondary;
                    setDialog(null);
                    if (cb) cb();
                  }}
                >
                  {dialog.secondary}
                </button>
              )}
              <button
                className="btn primary"
                onClick={() => {
                  const cb = dialog.onConfirm;
                  setDialog(null);
                  if (cb) cb();
                }}
              >
                {dialog.confirm || 'Let’s go!'}
              </button>
            </div>
          </div>
        </div>
        </Portal>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
