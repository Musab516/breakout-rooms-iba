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
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [res, summary] = await Promise.all([
      authedRequest(`/bookings?status=Pending&from=${karachiToday()}&sort=date&order=asc&limit=50`),
      authedRequest('/admin/overview')
    ]);
    if (res.ok) setState({ loading: false, items: res.data, total: res.pagination.total, error: '' });
    else if (res.status !== 401) setState({ loading: false, items: [], total: 0, error: res.error.message });
    if (summary.ok) { setOverview(summary.data); setOverviewError(''); }
    else if (summary.status !== 401) setOverviewError(summary.error.message);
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

      <section className="admin-overview" aria-label="Room operations overview">
        <article className="admin-overview__stat">
          <span className="muted small">Active rooms</span>
          <strong>{overview?.activeRooms ?? '—'}</strong>
          <Link to="/rooms">Manage room inventory</Link>
        </article>
        <article className="admin-overview__stat">
          <span className="muted small">Pending requests</span>
          <strong>{overview?.pendingRequests ?? '—'}</strong>
          <span className="muted small">Awaiting a decision</span>
        </article>
        <article className="admin-overview__stat admin-overview__stat--closures">
          <span className="muted small">Upcoming closures · next 14 days</span>
          <strong>{overview?.upcomingClosures ?? '—'}</strong>
          {overview?.closures?.length > 0 ? <ul className="admin-overview__closures">
            {overview.closures.slice(0, 3).map(c => <li key={c.id}>
              <Link to={`/rooms/${c.roomId}/manage`}>{c.roomName}</Link>
              <span>{formatDate(c.date, { weekday: undefined })} · {c.startTime}–{c.endTime}</span>
            </li>)}
          </ul> : <span className="muted small">{overview ? 'No upcoming closures.' : overviewError || 'Loading overview…'}</span>}
        </article>
      </section>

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
                <div className="muted small">{b.room.location}</div>
                <div>{b.student.name} <span className="muted">({b.student.erp})</span> · {b.attendeeCount} of {b.room.capacity} seats</div>
                <div className="booking__purpose">{b.purpose}</div>
                <div className="muted small">Submitted {submittedAt(b.createdAt)} · <Link to={`/bookings/${b.id}`}>Review details and history</Link></div>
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
