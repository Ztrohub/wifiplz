import { useState } from 'react';
import { Icon } from './icons.jsx';

// Meaning of each label, shown when a label is tapped or hovered.
export const LABEL_INFO = {
  new: { icon: 'sparkles', name: 'New', text: 'This location was added in the last 7 days.' },
  changing: { icon: 'refresh', name: 'Changes often', text: 'At least 3 new passwords were shared here in the last 30 days.' },
  stable: { icon: 'hourglass', name: 'Long-lasting', text: 'The newest password is at least 90 days old and people still vote it up.' },
};

// Small icon chips for a location. Tap a chip to read what it means.
export default function LocationLabels({ labels }) {
  const [open, setOpen] = useState(null);
  if (!labels || labels.length === 0) return null;
  const active = open && labels.includes(open) ? LABEL_INFO[open] : null;
  return (
    <div className="location-labels">
      {labels.map((key) => (
        <button
          key={key}
          type="button"
          className={`label-chip label-${key}`}
          title={LABEL_INFO[key].text}
          aria-label={`${LABEL_INFO[key].name}: ${LABEL_INFO[key].text}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(open === key ? null : key);
          }}
        >
          <Icon name={LABEL_INFO[key].icon} size={13} /> {LABEL_INFO[key].name}
        </button>
      ))}
      {active && <small className="label-explain">{active.text}</small>}
    </div>
  );
}
