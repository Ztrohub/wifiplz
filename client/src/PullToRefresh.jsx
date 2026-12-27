import { useEffect, useRef, useState } from 'react';

// Pull down from the top of any page to reload its data (useful after the connection comes back).
// Ignored while a popup, the terms panel, or a text field is in use, so it never fights with them.
const TRIGGER_PX = 70;
const MAX_PULL_PX = 110;
const BLOCKING = '.overlay, .terms-gate, .dialog, input:focus, textarea:focus, select:focus';

export default function PullToRefresh({ onRefresh }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const startY = useRef(null);
  const fired = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    const onStart = (e) => {
      if (busyRef.current || window.scrollY > 0 || document.querySelector(BLOCKING)) {
        startY.current = null;
        return;
      }
      startY.current = e.touches[0].clientY;
      fired.current = false;
    };
    const onMove = (e) => {
      if (startY.current == null) return;
      const dy = e.touches[0].clientY - startY.current;
      if (dy <= 0) {
        setPull(0);
        return;
      }
      setPull(Math.min(dy, MAX_PULL_PX));
      if (dy >= TRIGGER_PX && !fired.current) {
        fired.current = true;
        busyRef.current = true;
        setBusy(true);
        onRefreshRef.current();
        // Keep the indicator visible briefly so the reload is noticeable, then hide it.
        setTimeout(() => {
          busyRef.current = false;
          setBusy(false);
        }, 900);
      }
    };
    const onEnd = () => {
      startY.current = null;
      setPull(0);
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  if (!busy && pull === 0) return null;
  return (
    <div className="ptr" role="status" aria-live="polite" style={{ opacity: busy ? 1 : Math.min(1, pull / TRIGGER_PX) }}>
      {busy ? '↻ Refreshing…' : pull >= TRIGGER_PX ? '↑ Release to refresh' : '↓ Pull to refresh'}
    </div>
  );
}
