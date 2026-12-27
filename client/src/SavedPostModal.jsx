import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from './api.js';
import { Modal, copyText, wifiString } from './components.jsx';
import { useToast } from './state.jsx';
import PasswordGate from './PasswordGate.jsx';

// Popup opened from a bookmark tile on Home: location, SID, password, copy, QR and bookmark toggle.
export default function SavedPostModal({ post, onClose }) {
  const { toast } = useToast();
  const [saved, setSaved] = useState(true);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    setSaved(true);
    setShowQr(false);
  }, [post]);

  if (!post) return null;

  const handleCopy = async () => {
    const ok = await copyText(post.password);
    toast(
      ok
        ? { type: 'success', title: 'Copied', message: 'Password is on your clipboard.', icon: '📋' }
        : { type: 'error', title: 'Copy failed', message: 'Select the text and copy it manually.' }
    );
  };

  const toggle = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await api(`/posts/${post.id}/bookmark`, { method: next ? 'POST' : 'DELETE' });
      toast({ type: 'success', title: next ? 'Bookmarked' : 'Removed from bookmarks', icon: next ? '🔖' : '🗑️', duration: 2000 });
    } catch (err) {
      setSaved(!next);
      toast({ type: 'error', title: 'Bookmark not saved', message: err.message });
    }
  };

  return (
    <Modal open onClose={onClose} title={post.location.name}>
      <div className="saved-detail">
        <div className="detail-row">
          <span className="detail-label">SID</span>
          <strong>{post.ssid}</strong>
        </div>
        {/* The password and everything that reveals it stay behind the ad gate. */}
        <PasswordGate>
          {post.usesUsername && (
            <div className="detail-row">
              <span className="detail-label">Username</span>
              <code className="pw big">{post.username}</code>
            </div>
          )}
          <div className="detail-row">
            <span className="detail-label">Password</span>
            <code className="pw big">{post.password}</code>
          </div>
          <div className="detail-actions">
            <button className="btn primary" onClick={handleCopy}>📋 Copy password</button>
            <button className="btn ghost" onClick={() => setShowQr((v) => !v)}>
              🔳 {showQr ? 'Hide QR code' : 'Show QR code'}
            </button>
            <button className={`btn ghost bookmark-btn ${saved ? 'on' : ''}`} onClick={toggle}>
              {saved ? '🔖 Bookmarked' : '🏷️ Bookmark'}
            </button>
          </div>
        </PasswordGate>
        {showQr && (
          <div className="qr-box pop-in">
            <QRCodeSVG value={wifiString(post.ssid, post.password)} size={200} level="M" bgColor="#ffffff" fgColor="#1f2a2e" />
          </div>
        )}
      </div>
    </Modal>
  );
}
