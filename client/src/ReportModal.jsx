import { useState } from 'react';
import { api } from './api.js';
import { useToast } from './state.jsx';
import { Icon } from './icons.jsx';
import { useDialog } from './useDialog.js';
import Portal from './Portal.jsx';

export const REPORT_REASONS = ['Offensive or harmful', 'Spam or fake', 'Place should not be shared', 'Other'];
export const USER_REPORT_REASONS = ['Spam or scam', 'Harassment', 'Fake account', 'Shares private or harmful content', 'Other'];

// One dialog for reporting a password or a player. An admin reviews reports in the Admin panel.
export default function ReportModal({ endpoint, title, reasons, onClose }) {
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useDialog(true, onClose);

  const submit = async (e) => {
    e.preventDefault();
    if (!reason) {
      toast({ type: 'error', title: 'Choose a reason', message: 'Pick why this should be reviewed.' });
      return;
    }
    setBusy(true);
    try {
      await api(endpoint, { method: 'POST', body: { reason, note: note.trim() } });
      toast({ type: 'success', title: 'Thanks for the report', message: 'An admin will review it.', icon: 'flag' });
      onClose();
    } catch (err) {
      toast({ type: 'error', title: 'Report not sent', message: err.message });
      setBusy(false);
    }
  };

  return (
    <Portal>
      <div className="overlay" onClick={onClose}>
        <form ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="dialog pop-in report-dialog" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
          <span className="empty-icon"><Icon name="flag" size={30} /></span>
          <h2>{title}</h2>
          <p className="small muted">Why should an admin look at this?</p>
          <div className="report-reasons" role="radiogroup" aria-label="Reason">
            {reasons.map((r) => (
              <label key={r} className="report-option">
                <input type="radio" name="report-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                <span>{r}</span>
              </label>
            ))}
          </div>
          <label className="small report-note">
            Details (optional)
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} />
          </label>
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
          </div>
        </form>
      </div>
    </Portal>
  );
}
