import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IconArrowRight, IconBell, IconCalendarEvent, IconClock, IconSearch } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';
import StatusBadge from '../components/StatusBadge';
import { refreshCounts } from '../components/AppShell';
import { addDays, formatDate, karachiInstant, karachiToday } from '../time';

function formatWhen(iso) {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi'
  });
}

export default function Dashboard() {
  const { session, authedRequest } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, upcoming: [], pending: 0, unread: 0, notifications: [], errors: [] });

  const load = useCallback(async () => {
    const today = karachiToday();
    const [bookingsRes, pendingRes, unreadRes, notificationsRes] = await Promise.all([
      authedRequest(`/bookings?from=${today}&to=${addDays(today, 14)}&sort=date&order=asc&limit=50`),
      authedRequest('/bookings?status=Pending&limit=1'),
      authedRequest('/notifications?unreadOnly=true&limit=1'),
      authedRequest('/notifications?page=1&limit=5')
    ]);
    const now = Date.now();
    const errors = [bookingsRes, pendingRes, unreadRes, notificationsRes]
      .filter(res => !res.ok && res.status !== 401)
      .map(res => res.error.message);
    setState({
      loading: false,
      upcoming: bookingsRes.ok ? bookingsRes.data.filter(b =>
        ['Pending', 'Approved'].includes(b.status) && karachiInstant(b.date, b.endTime).getTime() > now
      ) : [],
      pending: pendingRes.ok ? pendingRes.pagination.total : 0,
      unread: unreadRes.ok ? unreadRes.pagination.total : 0,
      notifications: notificationsRes.ok ? notificationsRes.data : [],
      errors
    });
  }, [authedRequest]);

  useEffect(() => { load(); }, [load]);

  async function openNotification(item) {
    if (!item.read) await authedRequest(`/notifications/${item.id}/read`, { method: 'PUT' });
    refreshCounts();
    navigate(`/bookings/${item.bookingId}`);
  }

  const firstName = session.user.name.trim().split(/\s+/)[0];
  const nextBooking = state.upcoming[0];

  return (
    <>
      <div className="page__head dashboard-head">
        <p className="eyebrow">BREAKOUT ROOMS IBA</p>
        <h1>Good to see you, {firstName}</h1>
        <p className="muted">Your room bookings and updates, together in one place.</p>
      </div>

      {state.errors.length > 0 && <div className="banner banner--error" role="alert">Some dashboard details could not be loaded. {state.errors[0]}</div>}

      <div className="dashboard-stats" aria-label="Your activity">
        <Link to="/bookings" className="dashboard-stat">
          <span className="dashboard-stat__label"><IconCalendarEvent size={17} />Upcoming bookings</span>
          <strong>{state.loading ? '—' : state.upcoming.length}</strong>
          <span className="muted small">Next 14 days</span>
        </Link>
        <Link to="/bookings?tab=Pending" className="dashboard-stat">
          <span className="dashboard-stat__label"><IconClock size={17} />Pending requests</span>
          <strong>{state.loading ? '—' : state.pending}</strong>
          <span className="muted small">Awaiting admin review</span>
        </Link>
        <Link to="/notifications" className="dashboard-stat">
          <span className="dashboard-stat__label"><IconBell size={17} />Unread notifications</span>
          <strong>{state.loading ? '—' : state.unread}</strong>
          <span className="muted small">Booking updates and reminders</span>
        </Link>
      </div>

      <div className="dashboard-grid">
        <section className="panel dashboard-panel" aria-labelledby="next-booking-heading">
          <div className="dashboard-panel__head">
            <div><h2 id="next-booking-heading">Next booking</h2><p className="muted small">Your nearest upcoming request or reservation.</p></div>
            <Link to="/bookings" className="text-link">All bookings <IconArrowRight size={15} /></Link>
          </div>
          {state.loading ? <p className="loading" role="status">Loading bookings…</p> : nextBooking ? (
            <article className="dashboard-booking">
              <div className="dashboard-booking__date">
                <span>{formatDate(nextBooking.date, { weekday: 'short', day: undefined, month: undefined })}</span>
                <strong>{formatDate(nextBooking.date, { weekday: undefined, day: 'numeric', month: undefined })}</strong>
                <span>{formatDate(nextBooking.date, { weekday: undefined, day: undefined, month: 'short' })}</span>
              </div>
              <div className="dashboard-booking__main">
                <div className="dashboard-booking__title"><strong>{nextBooking.room.name}</strong><StatusBadge status={nextBooking.status} /></div>
                <p>{formatDate(nextBooking.date, { weekday: 'long', year: 'numeric', month: 'long' })} · {nextBooking.startTime}–{nextBooking.endTime}</p>
                <span className="muted small">{nextBooking.room.location}</span>
                {nextBooking.status === 'Pending' && <p className="booking__status-help booking__status-help--pending">Pending requests do not reserve a time. The room is reserved only after approval.</p>}
                <Link to={`/bookings/${nextBooking.id}`} className="small">View request details</Link>
              </div>
            </article>
          ) : (
            <div className="dashboard-empty"><p>No upcoming bookings yet.</p><Link className="btn btn--small" to="/rooms"><IconSearch size={16} />Find a room</Link></div>
          )}
        </section>

        <section className="panel dashboard-panel" aria-labelledby="recent-notifications-heading">
          <div className="dashboard-panel__head">
            <div><h2 id="recent-notifications-heading">Recent notifications</h2><p className="muted small">The latest updates on your bookings.</p></div>
            <Link to="/notifications" className="text-link">View all <IconArrowRight size={15} /></Link>
          </div>
          {state.loading ? <p className="loading" role="status">Loading notifications…</p> : state.notifications.length > 0 ? (
            <ul className="dashboard-notifications">
              {state.notifications.map(item => <li key={item.id} className={!item.read ? 'dashboard-notification--unread' : ''}>
                <span className="dashboard-notification__dot" aria-hidden="true" />
                <div><button type="button" className="dashboard-notification__message" onClick={() => openNotification(item)}>{item.message}</button><span className="muted small">{formatWhen(item.createdAt)}</span></div>
              </li>)}
            </ul>
          ) : <div className="dashboard-empty"><p>No notifications yet. Booking updates will appear here.</p></div>}
        </section>
      </div>

      <section className="dashboard-help-link" aria-label="Help">
        <div><strong>Need help with a booking?</strong><span className="muted small">See how booking requests, approval, and cancellations work.</span></div>
        <Link to="/help" className="text-link">Help &amp; Support <IconArrowRight size={15} /></Link>
      </section>
    </>
  );
}
