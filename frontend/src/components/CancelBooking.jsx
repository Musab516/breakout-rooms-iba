import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { karachiInstant } from '../time';
import { refreshCounts } from './AppShell';

const CUTOFF_MS = 60 * 60 * 1000;

// Cancel with an inline confirm. Students: up to 1 hour before start. Admins: any time before start, reason required.
export default function CancelBooking({ booking, isAdmin, onCancelled }) {
  const { authedRequest } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const startsIn = karachiInstant(booking.date, booking.startTime).getTime() - Date.now();
  const allowed = isAdmin ? startsIn > 0 : startsIn >= CUTOFF_MS;

  if (!allowed) {
    return !isAdmin && startsIn > 0 ? <p className="muted small">Can&apos;t cancel within 1 hour of the start.</p> : null;
  }

  async function cancel() {
    setError('');
    if (isAdmin && !reason.trim()) { setError('Give a reason. The student will see it.'); return; }
    setBusy(true);
    const res = await authedRequest(`/bookings/${booking.id}/cancel`, { method: 'PUT', body: reason.trim() ? { reason: reason.trim() } : {} });
    setBusy(false);
    if (res.ok) { setConfirming(false); refreshCounts(); onCancelled(res.data); return; }
    if (res.status !== 401) setError(res.error.fields?.reason || res.error.message);
  }

  if (!confirming) {
    return <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirming(true)}>Cancel booking</button>;
  }
  return (
    <div className="confirm" role="group" aria-label="Confirm cancellation">
      <p>Cancel this booking? This can&apos;t be undone.</p>
      {isAdmin && (
        <label className="field">
          <span>Reason for the student</span>
          <input type="text" maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
      )}
      {error && <div className="field__error" role="alert">{error}</div>}
      <div className="actions">
        <button type="button" className="btn btn--danger btn--small" disabled={busy} onClick={cancel}>{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>
        <button type="button" className="btn btn--secondary btn--small" disabled={busy} onClick={() => { setConfirming(false); setError(''); }}>Keep it</button>
      </div>
    </div>
  );
}
