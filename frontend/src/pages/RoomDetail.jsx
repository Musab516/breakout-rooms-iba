import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Field from '../components/Field';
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
  const { session, authedRequest } = useAuth();
  const isStudent = session.user.role === 'Student';
  const today = karachiToday();
  const dates = useMemo(() => Array.from({ length: BOOKING_WINDOW_DAYS + 1 }, (_, i) => addDays(today, i)), [today]);

  const [room, setRoom] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState(null);
  const [slotsError, setSlotsError] = useState('');
  const [start, setStart] = useState(null);
  const [hours, setHours] = useState(1);
  const [purpose, setPurpose] = useState('');
  const [attendees, setAttendees] = useState('1');
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    authedRequest(`/rooms/${roomId}`).then(res => {
      if (!active) return;
      if (res.ok) setRoom(res.data);
      else if (res.status !== 401) setRoomError(res.status === 404 ? 'This room does not exist or is not available.' : res.error.message);
    });
    return () => { active = false; };
  }, [authedRequest, roomId]);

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

  const now = new Date();
  const states = (slots || []).map(s => slotState(s, date, now));

  // How many consecutive free hours follow the chosen start (max 3).
  let maxHours = 0;
  if (start !== null) {
    for (let i = start; i < states.length && maxHours < MAX_HOURS && states[i] === 'Available'; i++) maxHours++;
  }

  function pick(index) {
    setBanner(null);
    setErrors({});
    setStart(index);
    setHours(1);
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
      loadSlots();
      return;
    }
    if (res.error.fields) {
      setErrors(res.error.fields);
      return;
    }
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
  if (!room) return <p className="muted" role="status">Loading room…</p>;

  const selected = start !== null ? { from: slots[start].start, to: slots[start + hours - 1].end } : null;
  const inRange = i => start !== null && i >= start && i < start + hours;

  return (
    <>
      <p className="crumbs"><Link to="/rooms">← All rooms</Link></p>
      {navState?.notice && <div className="banner banner--success" role="status">{navState.notice}</div>}
      <div className="page__head">
        <h1>{room.name} {room.status !== 'Active' && <StatusBadge status={room.status} />}</h1>
        <dl className="facts">
          <div><dt>Location</dt><dd>{room.location}</dd></div>
          <div><dt>Seats</dt><dd>{room.capacity}</dd></div>
          <div><dt>Open</dt><dd>{room.bookableHours.start}–{room.bookableHours.end}</dd></div>
          {room.facilities.length > 0 && <div><dt>Facilities</dt><dd>{room.facilities.join(', ')}</dd></div>}
        </dl>
      </div>

      {room.blocks && room.blocks.length > 0 && (
        <section className="panel">
          <h2>Upcoming closures</h2>
          <ul className="plain-list">
            {room.blocks.map(b => <li key={b.id}>{formatDate(b.date)}, {b.startTime}–{b.endTime}{b.reason ? ` · ${b.reason}` : ''}</li>)}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Availability</h2>
        <div className="date-strip" role="tablist" aria-label="Choose a date">
          {dates.map(d => (
            <button key={d} type="button" role="tab" aria-selected={d === date}
              className={`date-chip${d === date ? ' date-chip--active' : ''}`} onClick={() => { setBanner(null); setDate(d); }}>
              <span className="date-chip__day">{d === today ? 'Today' : formatDate(d, { day: undefined, month: undefined })}</span>
              <span className="date-chip__date">{formatDate(d, { weekday: undefined })}</span>
            </button>
          ))}
        </div>

        <ul className="legend" aria-label="Legend">
          <li><span className="swatch swatch--available" />Available</li>
          <li><span className="swatch swatch--booked" />Booked</li>
          <li><span className="swatch swatch--blocked" />Closed</li>
          <li><span className="swatch swatch--past" />Past</li>
        </ul>

        {slotsError && <div className="banner banner--error" role="alert">{slotsError}</div>}
        {slots === null && <p className="muted" role="status">Loading times…</p>}
        {slots && slots.length === 0 && !slotsError && <p className="muted">No bookable hours on this date.</p>}
        {slots && slots.length > 0 && (
          <div className="slots">
            {slots.map((slot, i) => {
              const state = states[i];
              const free = state === 'Available' && isStudent;
              return (
                <button key={slot.start} type="button"
                  className={`slot slot--${state.toLowerCase()}${inRange(i) ? ' slot--selected' : ''}`}
                  disabled={!free} aria-pressed={inRange(i)} onClick={() => pick(i)}
                  aria-label={`${slot.start} to ${slot.end}, ${state === 'Blocked' ? 'Closed' : state}${slot.pendingRequests ? `, ${slot.pendingRequests} pending` : ''}`}>
                  <span className="slot__time">{hourLabel(slot.start)}</span>
                  <span className="slot__state">{state === 'Blocked' ? 'Closed' : state}</span>
                  {slot.pendingRequests > 0 && state === 'Available' && <span className="slot__pending">{slot.pendingRequests} pending</span>}
                </button>
              );
            })}
          </div>
        )}
        {isStudent && slots && slots.length > 0 && start === null && !banner && (
          <p className="muted small">Choose a free start time to request this room. Pending requests don&apos;t block a time; only approved bookings do.</p>
        )}
      </section>

      {banner && (
        <div className={`banner banner--${banner.type}`} role={banner.type === 'error' ? 'alert' : 'status'}>
          {banner.text}{banner.link && <> <Link to="/bookings">View my bookings</Link></>}
        </div>
      )}

      {!isStudent && <p className="note">Admins can view availability but cannot request bookings.</p>}

      {isStudent && selected && (
        <form className="panel booking-form" onSubmit={submit} noValidate>
          <h2>Request {formatDate(date)}, {selected.from}–{selected.to}</h2>
          <div className="field">
            <label htmlFor="bk-hours">Duration</label>
            <select id="bk-hours" value={hours} onChange={e => setHours(Number(e.target.value))}>
              {Array.from({ length: maxHours }, (_, i) => i + 1).map(h => (
                <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''} (until {slots[start + h - 1].end})</option>
              ))}
            </select>
            {maxHours < MAX_HOURS && <div className="field__hint">Longer bookings aren&apos;t possible from this start time.</div>}
          </div>
          <Field id="bk-attendees" label={`Attendees (max ${room.capacity})`} error={errors.attendeeCount}>
            {props => (
              <input {...props} type="number" inputMode="numeric" min={1} max={room.capacity}
                value={attendees} onChange={e => { setAttendees(e.target.value); setErrors(x => ({ ...x, attendeeCount: undefined })); }} />
            )}
          </Field>
          <Field id="bk-purpose" label="Purpose" error={errors.purpose} hint={`${purpose.trim().length}/200`}>
            {props => (
              <textarea {...props} rows={3} maxLength={200} placeholder="e.g. Group project meeting"
                value={purpose} onChange={e => { setPurpose(e.target.value); setErrors(x => ({ ...x, purpose: undefined })); }} />
            )}
          </Field>
          <div className="actions">
            <button type="submit" className="btn" disabled={submitting}>{submitting ? 'Sending…' : 'Send request'}</button>
            <button type="button" className="btn btn--secondary" onClick={() => setStart(null)}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}
