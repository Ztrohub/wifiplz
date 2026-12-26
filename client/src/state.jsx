import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, clearToken, getDeviceId, getToken, setToken } from './api.js';
import { nativeGoogleSignOut } from './nativeGoogle.js';
import Portal from './Portal.jsx';

/* ============================ AUTH ============================ */
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);

  const applyProfile = useCallback((data) => {
    const { token, newAchievements, ...profile } = data;
    if (token) setToken(token);
    setMe(profile);
    return newAchievements || [];
  }, []);

  const createGuest = useCallback(async () => {
    const data = await api('/auth/guest', { method: 'POST', body: { deviceId: getDeviceId() }, auth: false });
    return applyProfile(data);
  }, [applyProfile]);

  useEffect(() => {
    (async () => {
      try {
        if (getToken()) {
          const profile = await api('/me');
          setMe(profile);
        } else {
          await createGuest();
        }
      } catch {
        clearToken();
        await createGuest().catch(() => {});
      } finally {
        setReady(true);
      }
    })();
  }, [createGuest]);

  const refresh = useCallback(async () => {
    const profile = await api('/me');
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
    clearToken();
    // Forget the Google account on this device, so the next sign-in lets the person pick any account.
    await nativeGoogleSignOut();
    window.google?.accounts?.id?.disableAutoSelect?.();
    await createGuest();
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
