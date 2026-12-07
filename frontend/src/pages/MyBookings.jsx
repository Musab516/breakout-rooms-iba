import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import StatusBadge from '../components/StatusBadge';
import { formatDate, karachiInstant, karachiToday } from '../time';

const TABS = ['Upcoming', 'Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed', 'All'];
const CUTOFF_MS = 60 * 60 * 1000;
const EVENT_LABELS = {
  BOOKING_SUBMITTED: 'Request submitted',
  BOOKING_APPROVED: 'Approved',
  BOOKING_REJECTED: 'Rejected',
  BOOKING_CANCELLED: 'Cancelled',
  BOOKING_COMPLETED: 'Completed'
};

function queryFor(tab) {
  if (tab === 'Upcoming') return `from=${karachiToday()}&sort=date&order=asc&limit=50`;
  const status = tab === 'All' ? '' : `status=${tab}&`;
  return `${status}sort=date&order=desc&limit=50`;
}

function History({ bookingId }) {
  const { authedRequest } = useAuth();
  const [events, setEvents] = useState(null);
  useEffect(() => {
    let active = true;
    authedRequest(`/bookings/${bookingId}/history`).then(res => { if (active && res.ok) setEvents(res.data); });
    return () => { active = false; };
  }, [authedRequest, bookingId]);
  if (!events) return <p className="muted small">Loading history…</p>;
  return (
    <ol className="history">
      {events.map(e => (
        <li key={`${e.type}-${e.createdAt}`}>
          <strong>{EVENT_LABELS[e.type] || e.type}</strong>{' '}
          <span className="muted">{new Date(e.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' })}</span>
          {e.reason && <div className="small">{e.reason}</div>}
        </li>
      ))}
    </ol>
  );
}

function BookingCard({ booking, isAdmin, onCancelled }) {
  const { authedRequest } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const startsIn = karachiInstant(booking.date, booking.startTime).getTime() - Date.now();
  const active = ['Pending', 'Approved'].includes(booking.status);
  const canCancel = active && (isAdmin ? startsIn > 0 : startsIn >= CUTOFF_MS);

  async function cancel() {
    setError('');
    if (isAdmin && !reason.trim()) { setError('Give a reason. The student will see it.'); return; }
    setBusy(true);
    const res = await authedRequest(`/bookings/${booking.id}/cancel`, {
      method: 'PUT',
      body: reason.trim() ? { reason: reason.trim() } : {}
    });
    setBusy(false);
    if (res.ok) { setConfirming(false); onCancelled(); return; }
    if (res.status !== 401) setError(res.error.fields?.reason || res.error.message);
  }

  return (
    <li className="booking">
      <div className="booking__main">
        <div className="booking__title">
          <strong>{booking.room.name}</strong>
          <StatusBadge status={booking.status} />
        </div>
        <div className="booking__when">{formatDate(booking.date, { year: 'numeric' })} · {booking.startTime}–{booking.endTime}</div>
        <div className="muted small">
          {booking.room.location} · {booking.attendeeCount} attendee{booking.attendeeCount > 1 ? 's' : ''}
          {isAdmin && <> · {booking.student.name} ({booking.student.erp})</>}
        </div>
        <div className="booking__purpose">{booking.purpose}</div>
        {booking.reviewReason && <div className="booking__reason">Reason: {booking.reviewReason}</div>}
        {booking.status === 'Pending' && <div className="muted small">Waiting for admin review. The time is not reserved yet.</div>}
      </div>

      <div className="booking__actions">
        {canCancel && !confirming && (
          <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirming(true)}>Cancel booking</button>
        )}
        {active && !canCancel && !isAdmin && startsIn > 0 && (
          <span className="muted small">Can&apos;t cancel within 1 hour of the start.</span>
        )}
        <button type="button" className="link-btn small" onClick={() => setShowHistory(v => !v)} aria-expanded={showHistory}>
          {showHistory ? 'Hide history' : 'History'}
        </button>
      </div>

      {confirming && (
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
      )}
      {showHistory && <History bookingId={booking.id} />}
    </li>
  );
}

export default function MyBookings() {
  const { session, authedRequest } = useAuth();
  const isAdmin = session.user.role === 'Admin';
  const [tab, setTab] = useState('Upcoming');
  const [state, setState] = useState({ loading: true, bookings: [], error: '' });
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const res = await authedRequest(`/bookings?${queryFor(tab)}`);
    if (res.ok) {
      const now = Date.now();
      const bookings = tab === 'Upcoming'
        ? res.data.filter(b => ['Pending', 'Approved'].includes(b.status) && karachiInstant(b.date, b.endTime).getTime() > now)
        : res.data;
      setState({ loading: false, bookings, error: '' });
    } else if (res.status !== 401) {
      setState({ loading: false, bookings: [], error: res.error.message });
    }
  }, [authedRequest, tab]);

  useEffect(() => {
    setState(s => ({ ...s, loading: true }));
    load();
  }, [load]);

  function cancelled() {
    setNotice('Booking cancelled.');
    load();
  }

  const { loading, bookings, error } = state;

  return (
    <>
      <div className="page__head">
        <h1>{isAdmin ? 'Bookings' : 'My bookings'}</h1>
        {!isAdmin && <p className="muted">Requests stay Pending until an admin approves or rejects them.</p>}
      </div>

      <div className="tabs" role="tablist" aria-label="Filter bookings">
        {TABS.map(t => (
          <button key={t} type="button" role="tab" aria-selected={t === tab}
            className={`tab${t === tab ? ' tab--active' : ''}`} onClick={() => { setNotice(''); setTab(t); }}>{t}</button>
        ))}
      </div>

      {notice && <div className="banner banner--success" role="status">{notice}</div>}
      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="muted" role="status">Loading bookings…</p>}

      {!loading && !error && bookings.length === 0 && (
        <div className="empty">
          <p>{tab === 'Upcoming' ? 'No upcoming bookings.' : `No ${tab === 'All' ? '' : `${tab.toLowerCase()} `}bookings.`}</p>
          {!isAdmin && <Link to="/rooms">Find a room</Link>}
        </div>
      )}

      <ul className="booking-list">
        {bookings.map(b => <BookingCard key={b.id} booking={b} isAdmin={isAdmin} onCancelled={cancelled} />)}
      </ul>
    </>
  );
}
