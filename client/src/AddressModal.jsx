import { useState } from 'react';
import { api } from './api.js';
import { Modal } from './components.jsx';
import { useToast } from './state.jsx';
import RegionPicker, { regionText } from './RegionPicker.jsx';

const idsOf = (r) => ({ countryId: r?.countryId || null, stateId: r?.stateId || null, cityId: r?.cityId || null });

// Every location has one shared address. The suggestion with the most agreeing voters is shown.
// Anyone can suggest a correction, and anyone can agree with one suggestion.
export default function AddressModal({ locationId, addresses, currentRegion, onChange, onClose }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState('');
  const [region, setRegion] = useState(() => idsOf(currentRegion));
  const [busy, setBusy] = useState(false);

  const suggest = async (e) => {
    e.preventDefault();
    const address = draft.trim();
    if (address.length < 5) {
      toast({ type: 'error', title: 'Address too short', message: 'Write the full street address.', icon: '📍' });
      return;
    }
    setBusy(true);
    try {
      const res = await api(`/locations/${locationId}/addresses`, { method: 'POST', body: { address, region: region.countryId ? region : null } });
      setDraft('');
      onChange(res.addresses);
      toast({ type: 'success', title: 'Correction suggested', message: 'Other visitors can agree with it.', icon: '📍' });
    } catch (err) {
      toast({ type: 'error', title: 'Could not suggest', message: err.message, icon: '⚠️' });
    } finally {
      setBusy(false);
    }
  };

  const agree = async (a) => {
    try {
      const res = await api(`/locations/${locationId}/addresses/${a.id}/agree`, { method: 'POST', body: { value: a.mine ? 0 : 1 } });
      onChange(res.addresses);
    } catch (err) {
      toast({ type: 'error', title: 'Could not save', message: err.message });
    }
  };

  return (
    <Modal open onClose={onClose} title="Address of this location" wide>
      <p className="muted small">
        One address is shown to everyone. The suggestion with the most agreeing devices wins. Agree with the one that is right,
        or suggest a correction.
      </p>
      <div className="address-list">
        {addresses.map((a, i) => (
          <div key={a.id} className={`address-item ${i === 0 ? 'top' : ''}`}>
            <div>
              <strong>{a.address}</strong>
              {regionText(a.region) && <small className="muted">📍 {regionText(a.region)}</small>}
              {i === 0 && <span className="chip ok">Shown</span>}
              <small className="muted">{a.votes} agree{a.votes === 1 ? 's' : ''}</small>
            </div>
            <button type="button" className={`btn small ${a.mine ? 'primary' : 'ghost'}`} onClick={() => agree(a)}>
              {a.mine ? '✓ You agree' : 'Agree'}
            </button>
          </div>
        ))}
        {addresses.length === 0 && <p className="muted">No address yet. Suggest the first one below.</p>}
      </div>
      <form className="form compact" onSubmit={suggest}>
        <label className="field">
          <span>Suggest a correction</span>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Street, number, city" maxLength={200} />
        </label>
        <div className="field">
          <span>Region</span>
          <RegionPicker value={region} onChange={setRegion} />
          <small className="muted">The address and region are suggested together.</small>
        </div>
        <div className="detail-actions">
          <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Suggest address'}</button>
        </div>
      </form>
    </Modal>
  );
}
