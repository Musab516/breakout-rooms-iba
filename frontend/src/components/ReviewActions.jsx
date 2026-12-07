import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { refreshCounts } from './AppShell';

// Approve / reject buttons for an admin looking at a Pending booking (D4 10.1, 10.2).
export default function ReviewActions({ bookingId, onDone }) {
  const { authedRequest } = useAuth();
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function act(action) {
    setError('');
    setBusy(true);
    const body = action === 'reject' && reason.trim() ? { reason: reason.trim() } : undefined;
    const res = await authedRequest(`/bookings/${bookingId}/${action}`, { method: 'PUT', body });
    setBusy(false);
    if (res.ok) { refreshCounts(); onDone(res.data); return; }
    if (res.status !== 401) setError(res.error.fields?.reason || res.error.message);
  }

  if (mode === 'reject') {
    return (
      <div className="confirm" role="group" aria-label="Reject request">
        <label className="field">
          <span>Reason for the student (optional)</span>
          <input type="text" maxLength={300} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Room needed for an exam" />
        </label>
        {error && <div className="field__error" role="alert">{error}</div>}
        <div className="actions">
          <button type="button" className="btn btn--danger btn--small" disabled={busy} onClick={() => act('reject')}>{busy ? 'Rejecting…' : 'Reject request'}</button>
          <button type="button" className="btn btn--secondary btn--small" disabled={busy} onClick={() => { setMode(null); setError(''); }}>Back</button>
        </div>
      </div>
    );
  }

  return (
    <div className="review-actions">
      <div className="actions">
        <button type="button" className="btn btn--approve btn--small" disabled={busy} onClick={() => act('approve')}>{busy ? 'Approving…' : 'Approve'}</button>
        <button type="button" className="btn btn--secondary btn--small" disabled={busy} onClick={() => setMode('reject')}>Reject</button>
      </div>
      {error && <div className="field__error" role="alert">{error}</div>}
    </div>
  );
}
