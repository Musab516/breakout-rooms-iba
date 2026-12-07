import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { IconArrowLeft } from '@tabler/icons-react';
import Field from '../components/Field';

const HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);

// SCRUM-31: admin adds a room (D4 11.1).
export default function AddRoom() {
  const { authedRequest } = useAuth();
  const navigate = useNavigate();
  const [v, setV] = useState({ name: '', location: '', capacity: '6', start: '09:00', end: '17:00', status: 'Active', facilities: '' });
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key, value) => { setV(x => ({ ...x, [key]: value })); setErrors(e => ({ ...e, [key]: undefined, bookableHours: undefined })); };

  async function submit(event) {
    event.preventDefault();
    setBanner('');
    const capacity = Number(v.capacity);
    const local = {};
    if (v.name.trim().length < 2) local.name = 'Name must be 2-100 characters.';
    if (v.location.trim().length < 2) local.location = 'Location must be 2-100 characters.';
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) local.capacity = 'Capacity must be a whole number from 1 to 50.';
    if (v.start >= v.end) local.bookableHours = 'Closing time must be after opening time.';
    setErrors(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    const res = await authedRequest('/rooms', {
      method: 'POST',
      body: {
        name: v.name.trim(), location: v.location.trim(), capacity, status: v.status,
        bookableHours: { start: v.start, end: v.end },
        facilities: v.facilities.split(',').map(f => f.trim()).filter(Boolean)
      }
    });
    setBusy(false);
    if (res.ok) { navigate(`/rooms/${res.data.id}`, { state: { notice: `${res.data.name} added.` } }); return; }
    if (res.error.fields) setErrors(res.error.fields);
    else if (res.status !== 401) setBanner(res.error.message);
  }

  return (
    <>
      <p className="crumbs"><Link to="/rooms"><IconArrowLeft size={14} stroke={1.8} />All rooms</Link></p>
      <div className="page__head"><h1>Add a room</h1><p className="muted">Students see it as soon as it&apos;s Active.</p></div>
      {banner && <div className="banner banner--error" role="alert">{banner}</div>}
      <form className="panel booking-form" onSubmit={submit} noValidate>
        <Field id="room-name" label="Name" error={errors.name}>
          {props => <input {...props} type="text" maxLength={100} placeholder="Breakout Room 4" value={v.name} onChange={e => set('name', e.target.value)} />}
        </Field>
        <Field id="room-location" label="Location" error={errors.location}>
          {props => <input {...props} type="text" maxLength={100} placeholder="Main Campus, Library level 2" value={v.location} onChange={e => set('location', e.target.value)} />}
        </Field>
        <Field id="room-capacity" label="Seats (1-50)" error={errors.capacity}>
          {props => <input {...props} type="number" min={1} max={50} inputMode="numeric" value={v.capacity} onChange={e => set('capacity', e.target.value)} />}
        </Field>
        <div className={`field${errors.bookableHours ? ' field--error' : ''}`}>
          <span className="field__label">Bookable hours</span>
          <div className="inline-fields">
            <label>Opens <select aria-label="Opens" value={v.start} onChange={e => set('start', e.target.value)}>{HOURS.map(h => <option key={h}>{h}</option>)}</select></label>
            <label>Closes <select aria-label="Closes" value={v.end} onChange={e => set('end', e.target.value)}>{HOURS.map(h => <option key={h}>{h}</option>)}</select></label>
          </div>
          {errors.bookableHours && <div className="field__error" role="alert">{errors.bookableHours}</div>}
        </div>
        <Field id="room-facilities" label="Facilities (optional)" hint="Separate with commas: Whiteboard, Screen" error={errors.facilities}>
          {props => <input {...props} type="text" value={v.facilities} onChange={e => set('facilities', e.target.value)} />}
        </Field>
        <Field id="room-status" label="Status" hint="Inactive rooms are hidden from students." error={errors.status}>
          {props => (
            <select {...props} value={v.status} onChange={e => set('status', e.target.value)}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          )}
        </Field>
        <div className="actions">
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Adding…' : 'Add room'}</button>
          <Link to="/rooms" className="btn btn--secondary">Cancel</Link>
        </div>
      </form>
    </>
  );
}
