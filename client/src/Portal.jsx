import { createPortal } from 'react-dom';

// Draws its children directly under <body>, so a popup covers the whole page
// instead of being trapped inside the card or section it was opened from.
export default function Portal({ children }) {
  return createPortal(children, document.body);
}
