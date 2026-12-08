import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import StatusBadge from '../components/StatusBadge';
import BookingTimeline from '../components/BookingTimeline';
import ReviewActions from '../components/ReviewActions';
import CancelBooking from '../components/CancelBooking';
import BookingStatusHelp from '../components/BookingStatusHelp';
import { IconArrowLeft } from '@tabler/icons-react';
import { formatDate } from '../time';

// SCRUM-25: one booking with its full history.
export default function BookingDetail() {
  const { bookingId } = useParams();
  const { session, authedRequest } = useAuth();
  const isAdmin = session.user.role === 'Admin';
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const res = await authedRequest(`/bookings/${bookingId}`);
    if (res.ok) setBooking(res.data);
    else if (res.status !== 401) {
      setError(res.status === 403 ? 'This booking belongs to another student.' : res.status === 404 ? 'Booking not found.' : res.error.message);
    }
  }, [authedRequest, bookingId]);

  useEffect(() => { load(); }, [load, version]);

  if (error) {
    return <div className="empty"><p>{error}</p><Link to="/bookings">Back to bookings</Link></div>;
  }
  if (!booking) return <p className="loading" role="status">Loading booking…</p>;

  const changed = () => setVersion(v => v + 1);

  return (
    <>
      <p className="crumbs"><Link to={isAdmin && booking.status === 'Pending' ? '/admin' : '/bookings'}><IconArrowLeft size={14} stroke={1.8} />Back</Link></p>
      <div className="page__head">
        <h1>{booking.room.name} <StatusBadge status={booking.status} /></h1>
        <p className="booking__when">{formatDate(booking.date, { year: 'numeric', weekday: 'long', month: 'long' })} · {booking.startTime}–{booking.endTime}</p>
      </div>

      <div className="detail-grid">
        <section className="panel">
          <h2>Request</h2>
          <dl className="profile">
            <dt>Room</dt><dd><Link to={`/rooms/${booking.roomId}`}>{booking.room.name}</Link>, {booking.room.location}</dd>
            {isAdmin && <><dt>Student</dt><dd>{booking.student.name} ({booking.student.erp})</dd></>}
            <dt>Group size</dt><dd>{booking.attendeeCount} of {booking.room.capacity} seats</dd>
            <dt>Purpose</dt><dd>{booking.purpose}</dd>
            {booking.reviewReason && <><dt>Reason</dt><dd>{booking.reviewReason}</dd></>}
          </dl>
          {!isAdmin && <BookingStatusHelp status={booking.status} />}
          {isAdmin && booking.status === 'Pending' && <ReviewActions bookingId={booking.id} onDone={changed} />}
          {['Pending', 'Approved'].includes(booking.status) && (
            <CancelBooking booking={booking} isAdmin={isAdmin} onCancelled={changed} />
          )}
        </section>

        <section className="panel">
          <h2>History</h2>
          <BookingTimeline bookingId={booking.id} studentId={booking.studentId} refreshKey={version} />
        </section>
      </div>
    </>
  );
}
