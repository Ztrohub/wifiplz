import { useState } from 'react';
import { api } from './api.js';
import { Modal } from './components.jsx';
import { useToast } from './state.jsx';

// Lets a signed-in user ask an admin to take a location down. The note explains why.
export default function TakedownModal({ locationId, locationName, onDone, onClose }) {
  const { toast } = useToast();
  const [note, setNote] = useState('');
  const [owner, setOwner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!owner) {
      setError('Only the owner of this location can request a takedown. Tick the box to confirm.');
      return;
    }
    if (note.trim().length < 10) {
      setError('Please explain the reason in at least 10 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/locations/${locationId}/takedown`, { method: 'POST', body: { note: note.trim(), ownerConfirmed: owner } });
      toast({ type: 'success', title: 'Takedown requested', message: `An admin will review the request for ${locationName}.`, icon: 'success' });
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Request takedown · ${locationName}`}>
      <form className="form compact" onSubmit={submit} noValidate>
        <p className="muted small">Only the owner or an authorised manager of this location can request a takedown. Admins review every request, and false requests may be rejected.</p>
        <label className="check-row">
          <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} />
          <span>I confirm that I am the owner (or an authorised manager) of this location.</span>
        </label>
        <label className="field">
          <span>Reason</span>
          <textarea
            rows={4}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Your name or business name, your role here, how admins can reach you, and why this Wi-Fi should be taken down"
          />
          <small className="muted">{note.length}/500 · Include your name or business name and your role, so admins can verify you.</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="detail-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn danger" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
        </div>
      </form>
    </Modal>
  );
}
