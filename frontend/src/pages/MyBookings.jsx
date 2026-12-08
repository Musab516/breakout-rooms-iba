import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import StatusBadge from '../components/StatusBadge';
import CancelBooking from '../components/CancelBooking';
import DateBlock from '../components/DateBlock';
import BookingStatusHelp from '../components/BookingStatusHelp';
import { formatDate, karachiInstant, karachiToday } from '../time';

const TABS = ['Upcoming', 'Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed', 'All'];
function queryFor(tab) {
  if (tab === 'Upcoming') return `from=${karachiToday()}&sort=date&order=asc&limit=50`;
  const status = tab === 'All' ? '' : `status=${tab}&`;
  return `${status}sort=date&order=desc&limit=50`;
}

function BookingCard({ booking, isAdmin, onCancelled }) {
  return (
    <li className="booking">
      <DateBlock date={booking.date} />
      <div className="booking__main">
        <div className="booking__title">
          <strong>{booking.room.name}</strong>
          <StatusBadge status={booking.status} />
        </div>
        <div className="booking__when">{booking.startTime}–{booking.endTime} · {formatDate(booking.date, { year: 'numeric' })}</div>
        <div className="muted small">
          {booking.room.location} · {booking.attendeeCount} of {booking.room.capacity} seats
          {isAdmin && <> · {booking.student.name} ({booking.student.erp})</>}
        </div>
        <div className="booking__purpose">{booking.purpose}</div>
        {booking.reviewReason && <div className="booking__reason">Reason: {booking.reviewReason}</div>}
        {!isAdmin && <BookingStatusHelp status={booking.status} />}
      </div>
      <div className="booking__actions">
        <Link to={`/bookings/${booking.id}`} className="small">Details and history</Link>
        {['Pending', 'Approved'].includes(booking.status) && <CancelBooking booking={booking} isAdmin={isAdmin} onCancelled={onCancelled} />}
      </div>
    </li>
  );
}

export default function MyBookings() {
  const { session, authedRequest } = useAuth();
  const [searchParams] = useSearchParams();
  const isAdmin = session.user.role === 'Admin';
  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState(() => TABS.includes(requestedTab) ? requestedTab : 'Upcoming');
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
      {loading && <p className="loading" role="status">Loading bookings…</p>}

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
