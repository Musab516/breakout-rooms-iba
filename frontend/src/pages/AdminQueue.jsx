import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import ReviewActions from '../components/ReviewActions';
import DateBlock from '../components/DateBlock';
import { formatDate, karachiToday } from '../time';

function overlaps(a, b) {
  return a.id !== b.id && a.room.id === b.room.id && a.date === b.date && a.startTime < b.endTime && a.endTime > b.startTime;
}

function submittedAt(iso) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' });
}

// SCRUM-27: Pending requests, soonest first, with approve/reject on each.
export default function AdminQueue() {
  const { authedRequest } = useAuth();
  const [state, setState] = useState({ loading: true, items: [], total: 0, error: '' });
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const res = await authedRequest(`/bookings?status=Pending&from=${karachiToday()}&sort=date&order=asc&limit=50`);
    if (res.ok) setState({ loading: false, items: res.data, total: res.pagination.total, error: '' });
    else if (res.status !== 401) setState({ loading: false, items: [], total: 0, error: res.error.message });
  }, [authedRequest]);

  useEffect(() => { load(); }, [load]);

  function done(booking, result) {
    const verb = result.status === 'Approved' ? 'Approved' : 'Rejected';
    setNotice(`${verb}: ${booking.student.name}, ${booking.room.name}, ${formatDate(booking.date)} ${booking.startTime}–${booking.endTime}.`);
    load();
  }

  const { loading, items, total, error } = state;

  return (
    <>
      <div className="page__head">
        <h1>Pending requests</h1>
        <p className="muted">Approving rechecks the room, hours, capacity, closures and clashes at that moment. Pending requests not reviewed before they start are rejected automatically.</p>
      </div>

      {notice && <div className="banner banner--success" role="status">{notice}</div>}
      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="loading" role="status">Loading requests…</p>}
      {!loading && !error && items.length === 0 && <div className="empty"><p>No pending requests. You&apos;re all caught up.</p></div>}
      {total > items.length && <p className="muted small">Showing the {items.length} soonest of {total} requests.</p>}

      <ul className="booking-list">
        {items.map(b => {
          const clashes = items.filter(o => overlaps(b, o)).length;
          return (
            <li key={b.id} className="booking">
              <DateBlock date={b.date} />
              <div className="booking__main">
                <div className="booking__title">
                  <strong>{b.room.name}</strong>
                  <span className="booking__when">{b.startTime}–{b.endTime}</span>
                </div>
                <div>{b.student.name} <span className="muted">({b.student.erp})</span> · {b.attendeeCount} attendee{b.attendeeCount > 1 ? 's' : ''}</div>
                <div className="booking__purpose">{b.purpose}</div>
                <div className="muted small">Submitted {submittedAt(b.createdAt)} · <Link to={`/bookings/${b.id}`}>Details</Link></div>
                {clashes > 0 && (
                  <div className="warn small">Overlaps {clashes} other pending request{clashes > 1 ? 's' : ''} for this room. Approving this one will block {clashes > 1 ? 'them' : 'it'}.</div>
                )}
              </div>
              <div className="booking__actions">
                <ReviewActions bookingId={b.id} onDone={result => done(b, result)} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
