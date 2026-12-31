import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]';
// Open popups, newest last. Only the newest one reacts to Escape and Tab.
const stack = [];

// Makes a popup usable with a keyboard and a screen reader: focus moves in, stays inside, and returns when it closes.
// Escape closes it, and the page behind does not scroll. Put the returned ref on the popup box (with tabIndex -1).
export function useDialog(open, onClose) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const box = ref.current;
    const before = document.activeElement;
    stack.push(box);
    document.body.classList.add('dialog-open');
    if (box && !box.contains(document.activeElement)) box.focus({ preventScroll: true });

    const onKey = (e) => {
      if (stack[stack.length - 1] !== box) return;
      if (e.key === 'Escape') {
        closeRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const [first, last] = [items[0], items[items.length - 1]];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(box), 1);
      if (!stack.length) document.body.classList.remove('dialog-open');
      if (before?.isConnected) before.focus?.({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
