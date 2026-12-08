import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Field from '../components/Field';
import { IconArrowLeft, IconClock, IconMapPin, IconSettings, IconUsers } from '@tabler/icons-react';
import StatusBadge from '../components/StatusBadge';
import { BOOKING_WINDOW_DAYS, addDays, formatDate, hourLabel, karachiInstant, karachiToday } from '../time';

const MAX_HOURS = 3;

function slotState(slot, date, now) {
  if (karachiInstant(date, slot.start) <= now) return 'Past';
  return slot.status;
}

export default function RoomDetail() {
  const { roomId } = useParams();
  const { state: navState } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, authedRequest } = useAuth();
  const isStudent = session.user.role === 'Student';
  const today = karachiToday();
  const dates = useMemo(() => Array.from({ length: BOOKING_WINDOW_DAYS + 1 }, (_, i) => addDays(today, i)), [today]);

  const [room, setRoom] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [date, setDate] = useState(() => dates.includes(searchParams.get('date')) ? searchParams.get('date') : today);
  const [calendar, setCalendar] = useState(null);
  const [calendarError, setCalendarError] = useState('');
  const [slots, setSlots] = useState(null);
  const [slotsError, setSlotsError] = useState('');
  const [start, setStart] = useState(null);
  const [hours, setHours] = useState(1);
  const [purpose, setPurpose] = useState('');
  const [attendees, setAttendees] = useState('1');
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const requestedStart = searchParams.get('start');

  useEffect(() => {
    let active = true;
    authedRequest(`/rooms/${roomId}`).then(res => {
      if (!active) return;
      if (res.ok) setRoom(res.data);
      else if (res.status !== 401) setRoomError(res.status === 404 ? 'This room does not exist or is not available.' : res.error.message);
    });
    return () => { active = false; };
  }, [authedRequest, roomId]);

  useEffect(() => {
    if (!room) return undefined;
    let active = true;
    authedRequest(`/rooms/${roomId}/calendar?from=${today}`).then(res => {
      if (!active) return;
      if (res.ok) { setCalendar(res.data.days); setCalendarError(''); }
      else if (res.status !== 401) setCalendarError(res.error.message);
    });
    return () => { active = false; };
  }, [authedRequest, room, roomId, today]);

  const loadSlots = useCallback(async () => {
    setSlotsError('');
    const res = await authedRequest(`/rooms/${roomId}/availability?date=${date}`);
    if (res.ok) setSlots(res.data.slots);
    else if (res.status !== 401) { setSlots([]); setSlotsError(res.error.message); }
  }, [authedRequest, roomId, date]);

  useEffect(() => {
    setSlots(null);
    setStart(null);
    if (room) loadSlots();
  }, [loadSlots, room]);

  useEffect(() => {
    if (!requestedStart || slots === null) return;
    const index = slots.findIndex(slot => slot.start === requestedStart && slot.status === 'Available' && karachiInstant(date, slot.start) > new Date());
    const next = new URLSearchParams(searchParams);
    next.delete('start');
    setSearchParams(next, { replace: true });
    if (index >= 0) {
      setStart(index);
      setHours(1);
      setReviewing(false);
      if (window.matchMedia('(max-width: 860px)').matches) {
        window.requestAnimationFrame(() => document.getElementById('booking-request')?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'start'
        }));
      }
    } else {
      setBanner({ type: 'warn', text: 'That start time is no longer available. Choose another free time.' });
    }
  }, [requestedStart, slots, date, searchParams, setSearchParams]);

  const now = new Date();
  const states = (slots || []).map(s => slotState(s, date, now));
  const freeSlotCount = states.filter(s => s === 'Available').length;

  // How many consecutive free hours follow the chosen start (max 3).
  let maxHours = 0;
  if (start !== null) {
    for (let i = start; i < states.length && maxHours < MAX_HOURS && states[i] === 'Available'; i++) maxHours++;
  }

  function pick(index) {
    setBanner(null);
    setErrors({});
    setReviewing(false);
    setStart(index);
    setHours(1);
    if (window.matchMedia('(max-width: 860px)').matches) {
      window.requestAnimationFrame(() => document.getElementById('booking-request')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start'
      }));
    }
  }

  function chooseDate(nextDate) {
    setBanner(null);
    setReviewing(false);
    setDate(nextDate);
    const next = new URLSearchParams(searchParams);
    next.set('date', nextDate);
    next.delete('start');
    setSearchParams(next, { replace: true });
  }

  async function submit(event) {
    event.preventDefault();
    setBanner(null);
    const clientErrors = {};
    const trimmed = purpose.trim();
    const count = Number(attendees);
    if (trimmed.length < 3 || trimmed.length > 200) clientErrors.purpose = 'Purpose must be 3-200 characters.';
    if (!Number.isInteger(count) || count < 1 || count > room.capacity) clientErrors.attendeeCount = `Enter a number from 1 to ${room.capacity}.`;
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length) return;

    setReviewing(true);
  }

  async function confirmSubmit() {
    if (start === null || !slots?.[start]) return;
    setBanner(null);
    const trimmed = purpose.trim();
    const count = Number(attendees);
    const startTime = slots[start].start;
    const endTime = slots[start + hours - 1].end;
    setSubmitting(true);
    const res = await authedRequest('/bookings', {
      method: 'POST',
      body: { roomId, date, startTime, endTime, purpose: trimmed, attendeeCount: count }
    });
    setSubmitting(false);

    if (res.ok) {
      setBanner({
        type: 'success',
        text: `Request sent for ${startTime}-${endTime} on ${formatDate(date)}. It is Pending: the slot is only reserved once an admin approves it.`,
        link: true
      });
      setStart(null);
      setPurpose('');
      setAttendees('1');
      setReviewing(false);
      loadSlots();
      return;
    }
    if (res.error.fields) {
      setErrors(res.error.fields);
      setReviewing(false);
      return;
    }
    setReviewing(false);
    setBanner({ type: 'error', text: res.error.message });
    if (['BOOKING_CONFLICT', 'ROOM_BLOCKED', 'PAST_DATE'].includes(res.error.code)) {
      setStart(null);
      loadSlots();
    }
  }

  if (roomError) {
    return (
      <div className="empty">
        <p>{roomError}</p>
        <Link to="/rooms">Back to rooms</Link>
      </div>
    );
  }
  if (!room) return <p className="loading" role="status">Loading room…</p>;

  const selected = start !== null ? { from: slots[start].start, to: slots[start + hours - 1].end } : null;
  const inRange = i => start !== null && i >= start && i < start + hours;

  return (
    <>
      <p className="crumbs"><Link to="/rooms"><IconArrowLeft size={14} stroke={1.8} />All rooms</Link></p>
      {navState?.notice && <div className="banner banner--success" role="status">{navState.notice}</div>}
      <div className="page__head page__head--row">
        <div>
          <h1>{room.name} {room.status !== 'Active' && <StatusBadge status={room.status} />}</h1>
          <dl className="facts">
            <div><dt aria-label="Location"><IconMapPin size={16} stroke={1.6} /></dt><dd>{room.location}</dd></div>
            <div><dt aria-label="Seats"><IconUsers size={16} stroke={1.6} /></dt><dd>{room.capacity} seats</dd></div>
            <div><dt aria-label="Open"><IconClock size={16} stroke={1.6} /></dt><dd>{room.bookableHours.start}–{room.bookableHours.end}</dd></div>
            {room.facilities.length > 0 && <div><dt>Facilities</dt><dd>{room.facilities.join(', ')}</dd></div>}
          </dl>
        </div>
        {!isStudent && <Link to={`/rooms/${room.id}/manage`} className="btn btn--secondary btn--small"><IconSettings size={16} stroke={1.6} />Manage room</Link>}
      </div>

      <div className="room-layout">
        <section className="panel" aria-label="Availability">
          <div className="panel__head">
            <div><h2>Availability</h2><p className="muted small">The next 14 days. Choose a day to see its time slots.</p></div>
          </div>
          {calendarError && <div className="banner banner--error" role="alert">Daily availability is unavailable. You can still check a date by selecting it.</div>}
          <div className="availability-calendar" role="group" aria-label="Choose a date in the next 14 days">
            {dates.map(d => {
              const day = calendar?.find(item => item.date === d);
              const availabilityClass = day ? (day.availableSlots > 0 ? 'calendar-day--open' : 'calendar-day--none') : '';
              const availabilityText = day ? `${day.availableSlots} free ${day.availableSlots === 1 ? 'hour' : 'hours'}` : 'Checking';
              return <button key={d} type="button" aria-pressed={d === date}
                aria-label={`${formatDate(d, { weekday: 'long', year: 'numeric' })}, ${availabilityText}`}
                className={`calendar-day${d === date ? ' calendar-day--active' : ''} ${availabilityClass}`}
                onClick={() => chooseDate(d)}>
                <span className="date-chip__day">{d === today ? 'Today' : formatDate(d, { day: undefined, month: undefined })}</span>
                <span className="date-chip__date">{formatDate(d, { weekday: undefined })}</span>
                <span className="calendar-day__availability">{availabilityText}</span>
              </button>;
            })}
          </div>
          <ul className="legend calendar-legend" aria-label="Daily availability legend">
            <li><span className="swatch swatch--available" />At least one free hour</li>
            <li><span className="swatch swatch--booked" />No free hours</li>
          </ul>

          <div className="slots-head">
            <span>{formatDate(date, { weekday: 'long', month: 'long' })}</span>
            {isStudent && <span>Pick a free start time</span>}
          </div>

          {slotsError && <div className="banner banner--error" role="alert">{slotsError}</div>}
          {slots === null && (
            <div className="slots" aria-hidden="true">
              {Array.from({ length: 8 }, (_, i) => <span key={i} className="slot slot--skeleton" />)}
            </div>
          )}
          {slots === null && <span className="sr-only" role="status">Loading times…</span>}
          {slots && slots.length === 0 && !slotsError && <p className="muted">No bookable hours on this date.</p>}
          {slots && slots.length > 0 && (
            <div className="slots" key={date}>
              {slots.map((slot, i) => {
                const state = states[i];
                const free = state === 'Available' && isStudent;
                return (
                  <button key={slot.start} type="button"
                    className={`slot slot--${state.toLowerCase()}${inRange(i) ? ' slot--selected' : ''}`}
                    disabled={!free} aria-pressed={inRange(i)} onClick={() => pick(i)}
                    aria-label={`${slot.start} to ${slot.end}, ${state === 'Blocked' ? 'Closed' : state}${slot.pendingRequests ? `, ${slot.pendingRequests} pending` : ''}`}>
                    <span className="slot__time">{hourLabel(slot.start)}</span>
                    <span className="slot__state">{state === 'Blocked' ? 'Closed' : state === 'Available' ? 'Free' : state}</span>
                    {slot.pendingRequests > 0 && state === 'Available' && <span className="slot__pending">{slot.pendingRequests} pending</span>}
                  </button>
                );
              })}
            </div>
          )}
          {isStudent && slots?.length > 0 && freeSlotCount === 0 && <div className="availability-notice" role="status">
            No free times remain on this date. Choose another date above. Pending requests do not reserve a time; approved bookings and room closures do.
          </div>}

          <ul className="legend" aria-label="Legend">
            <li><span className="swatch swatch--available" />Free</li>
            {isStudent && <li><span className="swatch swatch--selected" />Your pick</li>}
            <li><span className="swatch swatch--booked" />Booked</li>
            <li><span className="swatch swatch--blocked" />Closed</li>
          </ul>
        </section>

        <aside id="booking-request" className="panel request" aria-labelledby="request-heading">
          {isStudent ? (
            <form onSubmit={submit} noValidate>
              <h2 id="request-heading">Your request</h2>
              {banner && (
                <div className={`banner banner--${banner.type}`} role={banner.type === 'error' ? 'alert' : 'status'}>
                  <span>{banner.text}{banner.link && <> <Link to="/bookings">View my bookings</Link></>}</span>
                </div>
              )}
              {!selected && !banner && (
                <p className="muted small request__summary">Choose a free start time on the left. Pending requests don&apos;t block a time; only approved bookings do.</p>
              )}
              {selected && !reviewing && (
                <>
                  <div className="request__summary" key={`${date}-${start}-${hours}`}>
                    <div className="request__time">{selected.from} – {selected.to}</div>
                    <div className="muted small">{formatDate(date, { weekday: 'long', month: 'long' })} · {hours} hour{hours > 1 ? 's' : ''}</div>
                  </div>
                  <div className="field">
                    <label htmlFor="bk-hours">Duration</label>
                    <select id="bk-hours" value={hours} onChange={e => { setHours(Number(e.target.value)); setReviewing(false); }}>
                      {Array.from({ length: maxHours }, (_, i) => i + 1).map(h => (
                        <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''} (until {slots[start + h - 1].end})</option>
                      ))}
                    </select>
                    {maxHours < MAX_HOURS && <div className="field__hint">Longer bookings aren&apos;t possible from this start time.</div>}
                  </div>
                  <Field id="bk-attendees" label={`Attendees (max ${room.capacity})`} error={errors.attendeeCount}>
                    {props => (
                      <input {...props} type="number" inputMode="numeric" min={1} max={room.capacity}
                        value={attendees} onChange={e => { setAttendees(e.target.value); setReviewing(false); setErrors(x => ({ ...x, attendeeCount: undefined })); }} />
                    )}
                  </Field>
                  <Field id="bk-purpose" label="Purpose" error={errors.purpose} hint={`${purpose.trim().length}/200`}>
                    {props => (
                      <textarea {...props} rows={3} maxLength={200} placeholder="Group project meeting"
                        value={purpose} onChange={e => { setPurpose(e.target.value); setReviewing(false); setErrors(x => ({ ...x, purpose: undefined })); }} />
                    )}
                  </Field>
                  <button type="submit" className="btn">Review booking</button>
                  <p className="muted small" style={{ textAlign: 'center', margin: '10px 0 0' }}>You&apos;ll get an email when it&apos;s reviewed.</p>
                </>
              )}
              {selected && reviewing && <section className="booking-confirm" aria-labelledby="confirm-booking-heading">
                <h3 id="confirm-booking-heading">Confirm your request</h3>
                <dl className="booking-confirm__details">
                  <dt>Room</dt><dd>{room.name}</dd>
                  <dt>Date</dt><dd>{formatDate(date, { weekday: 'long', year: 'numeric', month: 'long' })}</dd>
                  <dt>Time</dt><dd>{selected.from}–{selected.to} · {hours} hour{hours > 1 ? 's' : ''}</dd>
                  <dt>Group</dt><dd>{attendees} of {room.capacity} people</dd>
                  <dt>Purpose</dt><dd>{purpose.trim()}</dd>
                </dl>
                <p className="booking-confirm__note">This request stays Pending until an admin approves it. The room is not reserved before approval.</p>
                <div className="booking-confirm__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => setReviewing(false)}>Edit request</button>
                  <button type="button" className="btn" disabled={submitting} onClick={confirmSubmit}>{submitting ? 'Sending…' : 'Send request'}</button>
                </div>
              </section>}
            </form>
          ) : (
            <>
              <h2>Closures</h2>
              {room.blocks && room.blocks.length > 0 ? (
                <ol className="timeline">
                  {room.blocks.map(b => (
                    <li key={b.id} className="timeline__item">
                      <div className="timeline__head"><strong>{formatDate(b.date)}, {b.startTime}–{b.endTime}</strong>{b.reason && <span className="muted small">{b.reason}</span>}</div>
                    </li>
                  ))}
                </ol>
              ) : <p className="muted small">No upcoming closures.</p>}
              <p className="note">Admins can view availability but can&apos;t request bookings.</p>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
