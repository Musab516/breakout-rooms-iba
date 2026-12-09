import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconAlertTriangle, IconArrowLeft, IconPlus, IconTrash } from '@tabler/icons-react';
import { useAuth } from '../auth/AuthContext';
import Field from '../components/Field';
import StatusBadge from '../components/StatusBadge';
import { karachiToday } from '../time';

const HOURS = Array.from({ length: 19 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);
const LABELS = { name: 'Name', location: 'Location', capacity: 'Capacity', status: 'Status', facilities: 'Facilities' };

function when(iso) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' });
}

function describeChange(c) {
  if (c.action === 'DEACTIVATED') return 'Deactivated';
  if (c.action === 'REACTIVATED') return 'Reactivated';
  if (c.action === 'EDITED') {
    return Object.entries(c.changes).map(([k, v]) => `${LABELS[k] || k} ${v.from} → ${v.to}`).join(', ');
  }
  const parts = [];
  if (c.changes.bookableHours) {
    const { from, to } = c.changes.bookableHours;
    parts.push(`Hours ${from.start}–${from.end} → ${to.start}–${to.end}`);
  }
  if (c.changes.blocks) {
    const { added, edited, removed } = c.changes.blocks;
    const n = (count, word) => (count ? `${count} closure${count > 1 ? 's' : ''} ${word}` : null);
    parts.push([n(added, 'added'), n(edited, 'edited'), n(removed, 'removed')].filter(Boolean).join(', '));
  }
  return parts.join('; ') || 'Availability updated';
}

let tempId = 0;
const toRow = b => ({ key: b.id, id: b.id, date: b.date, startTime: b.startTime, endTime: b.endTime, reason: b.reason || '' });

// SCRUM-32, SCRUM-33, SCRUM-34: edit, deactivate/reactivate, hours and closures (D4 11.2-11.4).
export default function ManageRoom() {
  const { roomId } = useParams();
  const { authedRequest } = useAuth();
  const [room, setRoom] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [changes, setChanges] = useState([]);

  const [details, setDetails] = useState({ name: '', location: '', capacity: '', facilities: '' });
  const [detailErrors, setDetailErrors] = useState({});
  const [detailBanner, setDetailBanner] = useState(null);
  const [savingDetails, setSavingDetails] = useState(false);

  const [hours, setHours] = useState({ start: '09:00', end: '17:00' });
  const [rows, setRows] = useState([]);
  const [availErrors, setAvailErrors] = useState({});
  const [availBanner, setAvailBanner] = useState(null);
  const [savingAvail, setSavingAvail] = useState(false);

  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [statusBanner, setStatusBanner] = useState(null);
  const [savingStatus, setSavingStatus] = useState(false);

  const loadChanges = useCallback(async () => {
    const res = await authedRequest(`/rooms/${roomId}/changes`);
    if (res.ok) setChanges(res.data);
  }, [authedRequest, roomId]);

  const applyRoom = useCallback(data => {
    setRoom(data);
    setDetails({ name: data.name, location: data.location, capacity: String(data.capacity), facilities: (data.facilities || []).join(', ') });
    setHours(data.bookableHours);
    setRows((data.blocks || []).map(toRow));
  }, []);

  useEffect(() => {
    let active = true;
    authedRequest(`/rooms/${roomId}`).then(res => {
      if (!active) return;
      if (res.ok) applyRoom(res.data);
      else if (res.status !== 401) setLoadError(res.status === 404 ? 'Room not found.' : res.error.message);
    });
    loadChanges();
    return () => { active = false; };
  }, [authedRequest, roomId, applyRoom, loadChanges]);

  async function saveDetails(event) {
    event.preventDefault();
    setDetailBanner(null);
    const capacity = Number(details.capacity);
    const local = {};
    if (details.name.trim().length < 2) local.name = 'Name must be 2-100 characters.';
    if (details.location.trim().length < 2) local.location = 'Location must be 2-100 characters.';
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) local.capacity = 'Capacity must be a whole number from 1 to 50.';
    const facilities = details.facilities.split(',').map(f => f.trim()).filter(Boolean);
    if (facilities.length > 20 || facilities.some(f => f.length > 50)) local.facilities = 'List up to 20 facilities, each no longer than 50 characters.';
    if (new Set(facilities.map(f => f.toLowerCase())).size !== facilities.length) local.facilities = 'Remove duplicate facilities.';
    setDetailErrors(local);
    if (Object.keys(local).length) return;

    const body = {};
    if (details.name.trim() !== room.name) body.name = details.name.trim();
    if (details.location.trim() !== room.location) body.location = details.location.trim();
    if (capacity !== room.capacity) body.capacity = capacity;
    if (JSON.stringify(facilities) !== JSON.stringify(room.facilities || [])) body.facilities = facilities;
    if (!Object.keys(body).length) { setDetailBanner({ type: 'success', text: 'Nothing to save.' }); return; }

    setSavingDetails(true);
    const res = await authedRequest(`/rooms/${roomId}`, { method: 'PUT', body });
    setSavingDetails(false);
    if (res.ok) {
      applyRoom({ ...res.data, blocks: room.blocks });
      setDetailBanner({ type: 'success', text: 'Details saved.' });
      loadChanges();
      return;
    }
    if (res.error.fields) setDetailErrors(res.error.fields);
    else if (res.status !== 401) setDetailBanner({ type: 'error', text: res.error.message });
  }

  function setRow(key, field, value) {
    setRows(rs => rs.map(r => (r.key === key ? { ...r, [field]: value } : r)));
    setAvailErrors({});
  }

  function addRow() {
    tempId += 1;
    setRows(rs => [...rs, { key: `new-${tempId}`, date: karachiToday(), startTime: hours.start, endTime: hours.end, reason: '' }]);
    setAvailErrors({});
  }

  function removeRow(key) {
    setRows(rs => rs.filter(r => r.key !== key));
    setAvailErrors({});
  }

  async function saveAvailability() {
    setAvailBanner(null);
    if (hours.start >= hours.end) { setAvailErrors({ bookableHours: 'Closing time must be after opening time.' }); return; }
    setSavingAvail(true);
    const res = await authedRequest(`/rooms/${roomId}/availability`, {
      method: 'PUT',
      body: {
        bookableHours: hours,
        blocks: rows.map(r => ({ ...(r.id ? { id: r.id } : {}), date: r.date, startTime: r.startTime, endTime: r.endTime, reason: r.reason.trim() || null }))
      }
    });
    setSavingAvail(false);
    if (res.ok) {
      setRoom(r => ({ ...r, bookableHours: res.data.bookableHours, blocks: res.data.blocks }));
      setHours(res.data.bookableHours);
      setRows(res.data.blocks.map(toRow));
      setAvailErrors({});
      setAvailBanner({ type: 'success', text: 'Hours and closures saved.' });
      loadChanges();
      return;
    }
    if (res.error.fields) setAvailErrors(res.error.fields);
    else if (res.status !== 401) setAvailBanner({ type: 'error', text: res.error.message });
  }

  async function setActive(active) {
    setStatusBanner(null);
    setSavingStatus(true);
    const res = active
      ? await authedRequest(`/rooms/${roomId}`, { method: 'PUT', body: { status: 'Active' } })
      : await authedRequest(`/rooms/${roomId}/deactivate`, { method: 'PUT' });
    setSavingStatus(false);
    setConfirmDeactivate(false);
    if (res.ok) {
      setRoom(r => ({ ...r, status: active ? 'Active' : 'Inactive' }));
      setStatusBanner(res.warnings?.length
        ? { type: 'warn', text: res.warnings.join(' ') }
        : { type: 'success', text: active ? 'Room reactivated. Students can book it again.' : 'Room deactivated.' });
      loadChanges();
    } else if (res.status !== 401) {
      setStatusBanner({ type: 'error', text: res.error.message });
    }
  }

  if (loadError) return <div className="empty"><p>{loadError}</p><Link to="/rooms">Back to rooms</Link></div>;
  if (!room) return <p className="loading" role="status">Loading room…</p>;

  const active = room.status === 'Active';
  const rowError = i => availErrors[`blocks[${i}].date`] || availErrors[`blocks[${i}].time`] || availErrors[`blocks[${i}].reason`] || availErrors[`blocks[${i}]`];

  return (
    <>
      <p className="crumbs"><Link to={`/rooms/${room.id}`}><IconArrowLeft size={14} stroke={1.8} />{room.name}</Link></p>
      <div className="page__head page__head--row">
        <div>
          <h1>Manage room</h1>
          <p className="muted">Changes apply right away. Approved bookings are never moved or dropped.</p>
        </div>
        <StatusBadge status={room.status} />
      </div>

      <div className="manage-layout">
        <div>
          <form className="panel" onSubmit={saveDetails} noValidate>
            <h2>Details</h2>
            {detailBanner && <div className={`banner banner--${detailBanner.type}`} role={detailBanner.type === 'error' ? 'alert' : 'status'}>{detailBanner.text}</div>}
            <Field id="mr-name" label="Name" error={detailErrors.name}>
              {props => <input {...props} type="text" maxLength={100} value={details.name} onChange={e => { setDetails(d => ({ ...d, name: e.target.value })); setDetailErrors({}); }} />}
            </Field>
            <div className="grid2">
              <Field id="mr-location" label="Location" error={detailErrors.location}>
                {props => <input {...props} type="text" maxLength={100} value={details.location} onChange={e => { setDetails(d => ({ ...d, location: e.target.value })); setDetailErrors({}); }} />}
              </Field>
              <Field id="mr-capacity" label="Seats (1-50)" error={detailErrors.capacity} hint="Can't go below an upcoming approved booking.">
                {props => <input {...props} type="number" min={1} max={50} inputMode="numeric" value={details.capacity} onChange={e => { setDetails(d => ({ ...d, capacity: e.target.value })); setDetailErrors({}); }} />}
              </Field>
            </div>
            <Field id="mr-facilities" label="Facilities" error={detailErrors.facilities} hint="Separate features with commas, such as Whiteboard, Screen.">
              {props => <input {...props} type="text" maxLength={1000} value={details.facilities} onChange={e => { setDetails(d => ({ ...d, facilities: e.target.value })); setDetailErrors({}); }} />}
            </Field>
            <div className="panel__foot">
              <button type="submit" className="btn btn--small" disabled={savingDetails}>{savingDetails ? 'Saving…' : 'Save details'}</button>
            </div>
          </form>

          <section className="panel">
            <h2>Hours and closures</h2>
            {availBanner && <div className={`banner banner--${availBanner.type}`} role={availBanner.type === 'error' ? 'alert' : 'status'}>{availBanner.text}</div>}
            <div className={`field${availErrors.bookableHours ? ' field--error' : ''}`}>
              <span className="field__label">Bookable hours</span>
              <div className="inline-fields">
                <label>Opens <select aria-label="Opens" value={hours.start} onChange={e => { setHours(h => ({ ...h, start: e.target.value })); setAvailErrors({}); }}>{HOURS.map(h => <option key={h}>{h}</option>)}</select></label>
                <label>Closes <select aria-label="Closes" value={hours.end} onChange={e => { setHours(h => ({ ...h, end: e.target.value })); setAvailErrors({}); }}>{HOURS.map(h => <option key={h}>{h}</option>)}</select></label>
              </div>
              {availErrors.bookableHours && <div className="field__error" role="alert">{availErrors.bookableHours}</div>}
            </div>

            <div className="panel__head" style={{ marginBottom: 10 }}>
              <span className="field__label" style={{ margin: 0 }}>Closures (maintenance, exams, events)</span>
              <button type="button" className="btn btn--secondary btn--small" onClick={addRow}><IconPlus size={15} stroke={1.8} />Add closure</button>
            </div>
            {rows.length === 0 && <p className="muted small">No upcoming closures.</p>}
            {rows.length > 0 && (
              <div className="block-head" aria-hidden="true"><span>Date</span><span>From</span><span>To</span><span>Reason</span><span /></div>
            )}
            <div className="blocks">
              {rows.map((r, i) => {
                const err = rowError(i);
                return (
                  <div key={r.key} className="block-row" role="group" aria-label={`Closure ${i + 1}`}>
                    <input type="date" aria-label="Date" min={karachiToday()} value={r.date} className={availErrors[`blocks[${i}].date`] ? 'is-invalid' : ''} onChange={e => setRow(r.key, 'date', e.target.value)} />
                    <select aria-label="From" value={r.startTime} className={availErrors[`blocks[${i}].time`] ? 'is-invalid' : ''} onChange={e => setRow(r.key, 'startTime', e.target.value)}>{HOURS.map(h => <option key={h}>{h}</option>)}</select>
                    <select aria-label="To" value={r.endTime} className={availErrors[`blocks[${i}].time`] ? 'is-invalid' : ''} onChange={e => setRow(r.key, 'endTime', e.target.value)}>{HOURS.map(h => <option key={h}>{h}</option>)}</select>
                    <input type="text" aria-label="Reason" maxLength={200} placeholder="Maintenance" value={r.reason} onChange={e => setRow(r.key, 'reason', e.target.value)} />
                    <button type="button" className="icon-btn" aria-label="Remove closure" onClick={() => removeRow(r.key)}><IconTrash size={17} stroke={1.6} /></button>
                    {err && <div className="block-row__error" role="alert">{err}</div>}
                  </div>
                );
              })}
            </div>
            {availErrors.blocks && <div className="field__error" role="alert">{availErrors.blocks}</div>}
            <div className="panel__foot">
              <button type="button" className="btn btn--small" disabled={savingAvail} onClick={saveAvailability}>{savingAvail ? 'Saving…' : 'Save availability'}</button>
            </div>
          </section>
        </div>

        <div>
          <section className="panel">
            <h2>Availability</h2>
            {statusBanner && (
              <div className={`banner banner--${statusBanner.type}`} role={statusBanner.type === 'error' ? 'alert' : 'status'}>
                {statusBanner.type === 'warn' && <IconAlertTriangle size={17} stroke={1.7} style={{ flex: 'none', marginTop: 1 }} />}
                <span>{statusBanner.text}</span>
              </div>
            )}
            <p className="muted small" style={{ marginTop: 0 }}>
              {active ? 'Students can see and book this room.' : 'Hidden from students. Existing bookings are kept.'}
            </p>
            {active && !confirmDeactivate && (
              <button type="button" className="btn btn--ghost-danger btn--small" style={{ width: '100%' }} onClick={() => { setStatusBanner(null); setConfirmDeactivate(true); }}>Deactivate room</button>
            )}
            {active && confirmDeactivate && (
              <div className="confirm" role="group" aria-label="Confirm deactivation">
                <p>Students won&apos;t be able to find or book {room.name}. Approved bookings stay; you&apos;ll be told if any remain.</p>
                <div className="actions">
                  <button type="button" className="btn btn--danger btn--small" disabled={savingStatus} onClick={() => setActive(false)}>{savingStatus ? 'Deactivating…' : 'Deactivate'}</button>
                  <button type="button" className="btn btn--secondary btn--small" disabled={savingStatus} onClick={() => setConfirmDeactivate(false)}>Keep active</button>
                </div>
              </div>
            )}
            {!active && (
              <button type="button" className="btn btn--small" style={{ width: '100%' }} disabled={savingStatus} onClick={() => setActive(true)}>{savingStatus ? 'Reactivating…' : 'Reactivate room'}</button>
            )}
          </section>

          <section className="panel">
            <h2>Change log</h2>
            {changes.length === 0 ? <p className="muted small">No changes recorded yet.</p> : (
              <ol className="timeline">
                {changes.map((c, i) => (
                  <li key={`${c.createdAt}-${i}`} className={`timeline__item${c.action === 'DEACTIVATED' ? ' timeline__item--cancelled' : c.action === 'REACTIVATED' ? ' timeline__item--approved' : ''}`}>
                    <div className="timeline__head">
                      <strong>{describeChange(c)}</strong>
                      <span className="muted small">{c.changedBy.name} · {when(c.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
