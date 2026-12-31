import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Modal } from './components.jsx';
import { Icon } from './icons.jsx';
import { NetworkSecret } from './PostCard.jsx';
import { useToast } from './state.jsx';

// Popup opened from a saved tile on Home: network, password, QR code and a button to stop saving it.
export default function SavedPostModal({ post, onClose }) {
  const { toast } = useToast();
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    setSaved(true);
  }, [post]);

  if (!post) return null;

  const toggle = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await api(`/posts/${post.id}/bookmark`, { method: next ? 'POST' : 'DELETE' });
      toast({ type: 'success', title: next ? 'Saved' : 'Removed from Saved', icon: 'bookmark', duration: 2000 });
    } catch (err) {
      setSaved(!next);
      toast({ type: 'error', title: 'Could not save', message: err.message });
    }
  };

  return (
    <Modal open onClose={onClose} title={post.location.name}>
      <div className="saved-detail">
        <div>
          <span className="field-label">Network</span>
          <strong className="saved-ssid">{post.ssid}</strong>
        </div>
        <NetworkSecret post={post} />
        <button type="button" className="btn ghost" aria-pressed={saved} onClick={toggle}>
          <Icon name="bookmark" filled={saved} /> {saved ? 'Saved' : 'Save again'}
        </button>
      </div>
    </Modal>
  );
}
