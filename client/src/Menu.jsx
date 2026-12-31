import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

// A "more" button with a short list of actions. items: { icon, label, onClick, danger, disabled }, empty ones are skipped.
export default function Menu({ label, items }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  const shown = items.filter(Boolean);

  useEffect(() => {
    if (!open) return undefined;
    boxRef.current?.querySelector('[role="menuitem"]')?.focus();
    const onDown = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const onKeyDown = (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const all = [...boxRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
      const step = e.key === 'ArrowDown' ? 1 : -1;
      all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };

  if (!shown.length) return null;
  return (
    <div className="menu" ref={boxRef} onKeyDown={onKeyDown}>
      <button ref={buttonRef} type="button" className="icon-btn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="menu-list pop-in" role="menu">
          {shown.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? 'danger' : ''}
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
                item.onClick();
              }}
            >
              <Icon name={item.icon} /> {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
