import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';

const LABELS = {
  BOOKING_SUBMITTED: 'Request submitted',
  BOOKING_APPROVED: 'Approved',
  BOOKING_REJECTED: 'Rejected',
  BOOKING_CANCELLED: 'Cancelled',
  BOOKING_COMPLETED: 'Completed'
};

function when(iso) {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' });
}

// D4 12.3: status events in time order. `refreshKey` reloads after an action on the page.
export default function BookingTimeline({ bookingId, studentId, refreshKey }) {
  const { authedRequest } = useAuth();
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    authedRequest(`/bookings/${bookingId}/history`).then(res => {
      if (!active) return;
      if (res.ok) setEvents(res.data);
      else if (res.status !== 401) setError(res.error.message);
    });
    return () => { active = false; };
  }, [authedRequest, bookingId, refreshKey]);

  if (error) return <div className="banner banner--error" role="alert">{error}</div>;
  if (!events) return <p className="loading small" role="status">Loading history…</p>;
  if (!events.length) return <p className="muted small">No history recorded.</p>;

  const who = e => {
    if (!e.performedBy) return 'System';
    if (e.performedBy === studentId) return 'Student';
    return 'Admin';
  };

  return (
    <ol className="timeline">
      {events.map(e => (
        <li key={`${e.type}-${e.createdAt}`} className={`timeline__item timeline__item--${e.status.toLowerCase()}`}>
          <div className="timeline__head">
            <strong>{LABELS[e.type] || e.type}</strong>
            <span className="muted small">{when(e.createdAt)} · {who(e)}</span>
          </div>
          {e.reason && <div className="small">{e.reason}</div>}
        </li>
      ))}
    </ol>
  );
}
