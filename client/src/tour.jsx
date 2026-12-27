import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { Capacitor } from '@capacitor/core';
import { useAuth } from './state.jsx';
import { useTermsReady } from './TermsGate.jsx';

// The APK shows the guided tour once per device. This flag survives offline starts and failed saves.
const TOUR_SEEN_KEY = 'wifiplz.tourSeen';
const NATIVE = Capacitor.isNativePlatform();

// Each step points at a visible element on the home page. Missing elements show the card without a spotlight.
const STEPS = [
  { sel: '.search', title: 'Search any place', text: 'Type a cafe, library or park to find its Wi-Fi passwords.' },
  { sel: '.saved-strip', title: 'Your bookmarks', text: 'Passwords you save show up here first. Tap one to open it.' },
  { sel: '.player-card', title: 'Your player card', text: 'Guests get a random name. Share and vote to earn EXP and level up.' },
  { sel: '.tour-hot', title: 'Popular hotspots', text: 'Tap a spot to see its passwords. Sort them by Best rated or Latest.' },
  { sel: '.nav-links a[href="/share"], .bottom-nav a[href="/share"]', title: 'Share a password', text: 'Add the location, SID and password. Duplicate passwords are blocked.' },
  { sel: '.nav-links a[href="/bookmarks"], .bottom-nav a[href="/bookmarks"]', title: 'Saved passwords', text: 'Everything you bookmarked, with its own search bar.' },
  { sel: '.nav-links a[href="/me"], .bottom-nav a[href="/me"]', title: 'Profile and achievements', text: 'Track your level, achievements and posts. Replay this tour anytime from your profile.' },
];

const TourContext = createContext(null);
export const useTour = () => useContext(TourContext);

function findVisible(sel) {
  if (!sel) return null;
  return [...document.querySelectorAll(sel)].find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) || null;
}

export function TourProvider({ children }) {
  const { me, ready, refresh } = useAuth();
  const termsReady = useTermsReady();
  const location = useLocation();
  const navigate = useNavigate();
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  // Set as soon as the user finishes or skips, so the automatic first-visit start cannot reopen the tour
  // while the "tour done" save and the user refresh are still in flight (that race showed the tour twice).
  const dismissed = useRef(false);

  const finish = useCallback(async () => {
    dismissed.current = true;
    setActive(false);
    if (NATIVE) localStorage.setItem(TOUR_SEEN_KEY, '1');
    if (me && !me.user.tourDone) {
      try {
        await api('/me/tour-done', { method: 'POST' });
        await refresh();
      } catch {
        /* not critical: the tour may show once more */
      }
    }
  }, [me, refresh]);

  // Replay (or start) the tour from anywhere: it opens on the home page.
  const start = useCallback(() => {
    setStep(0);
    if (location.pathname !== '/') {
      navigate('/');
      setTimeout(() => setActive(true), 400);
    } else {
      setActive(true);
    }
  }, [location.pathname, navigate]);

  // First visit: users who never finished the tour see it once on the home page.
  // In the Android app the terms come first: the tour waits until they are accepted.
  useEffect(() => {
    if (!termsReady || !ready || !me || me.user.tourDone || active || dismissed.current || location.pathname !== '/') return undefined;
    if (NATIVE && localStorage.getItem(TOUR_SEEN_KEY)) return undefined;
    const t = setTimeout(() => setActive(true), 900);
    return () => clearTimeout(t);
  }, [termsReady, ready, me, active, location.pathname]);

  const next = () => {
    if (step >= STEPS.length - 1) finish();
    else setStep((s) => s + 1);
  };

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, step, finish]);

  return (
    <TourContext.Provider value={{ start, active }}>
      {children}
      {active && (
        <TourOverlay
          step={step}
          total={STEPS.length}
          data={STEPS[step]}
          onNext={next}
          onBack={() => setStep((s) => Math.max(0, s - 1))}
          onSkip={finish}
        />
      )}
    </TourContext.Provider>
  );
}

function TourOverlay({ step, total, data, onNext, onBack, onSkip }) {
  const targetRef = useRef(null);
  const [rect, setRect] = useState(null);

  useEffect(() => {
    const el = findVisible(data.sel);
    targetRef.current = el;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const t = setTimeout(() => setRect(el.getBoundingClientRect()), 420);
      return () => clearTimeout(t);
    }
    setRect(null);
    return undefined;
  }, [step, data.sel]);

  useEffect(() => {
    const update = () => {
      if (targetRef.current) setRect(targetRef.current.getBoundingClientRect());
    };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
    };
  }, []);

  const last = step === total - 1;
  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label="App tour">
      {rect ? (
        <div
          className="tour-spot"
          style={{ top: rect.top - 8, left: rect.left - 8, width: rect.width + 16, height: rect.height + 16 }}
        />
      ) : (
        <div className="tour-dim" />
      )}
      <div className="tour-card pop-in" key={step}>
        <div className="tour-progress">
          <span>Step {step + 1} of {total}</span>
          <div className="tour-dots">
            {Array.from({ length: total }, (_, i) => (
              <i key={i} className={i <= step ? 'on' : ''} />
            ))}
          </div>
        </div>
        <h3>{data.title}</h3>
        <p className="muted">{data.text}</p>
        <div className="tour-actions">
          <button className="btn ghost small" onClick={onSkip}>Skip tour</button>
          {step > 0 && <button className="btn ghost small" onClick={onBack}>Back</button>}
          <button className="btn primary small" onClick={onNext}>{last ? 'Finish' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
