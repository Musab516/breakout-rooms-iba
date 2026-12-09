import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { IconArrowRight, IconMapPin, IconPlus, IconUsers } from '@tabler/icons-react';
import StatusBadge from '../components/StatusBadge';
import { addDays, formatDate, hourLabel, karachiToday } from '../time';

const CAPACITIES = ['', '2', '4', '6', '8', '10', '12', '15', '20'];
const LIMIT = 12;

function readSavedFilters(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return { location: typeof saved.location === 'string' ? saved.location : '', minCapacity: typeof saved.minCapacity === 'string' ? saved.minCapacity : '' };
  } catch { return { location: '', minCapacity: '' }; }
}

export default function Rooms() {
  const { session, authedRequest } = useAuth();
  const isAdmin = session.user.role === 'Admin';
  const [params, setParams] = useSearchParams();
  const preferenceKey = `br:room-filters:${session.user.id}`;
  const [savedFilters, setSavedFilters] = useState(() => readSavedFilters(preferenceKey));
  const location = params.has('location') ? (params.get('location') || '') : (isAdmin ? '' : savedFilters.location);
  const minCapacity = params.has('minCapacity') ? (params.get('minCapacity') || '') : (isAdmin ? '' : savedFilters.minCapacity);
  const selectedFacilities = params.getAll('facility');
  const date = params.get('date') || '';
  const availableOnly = params.get('availableOnly') === 'true';
  const sort = params.get('sort') || 'name';
  const status = params.get('status') || 'Active';
  const page = Number(params.get('page') || '1');

  const [locationInput, setLocationInput] = useState(location);
  const [facilityOptions, setFacilityOptions] = useState(null);
  const [state, setState] = useState({ loading: true, rooms: [], pagination: null, error: '' });

  useEffect(() => { setLocationInput(location); }, [location]);

  useEffect(() => {
    let active = true;
    authedRequest('/rooms/facilities').then(res => { if (active && res.ok) setFacilityOptions(res.data); });
    return () => { active = false; };
  }, [authedRequest]);

  useEffect(() => {
    if (facilityOptions === null) return;
    const allowed = new Set(facilityOptions);
    const retained = selectedFacilities.filter(facility => allowed.has(facility));
    if (retained.length === selectedFacilities.length) return;
    const next = new URLSearchParams(params);
    next.delete('facility');
    retained.forEach(facility => next.append('facility', facility));
    next.delete('page');
    setParams(next, { replace: true });
  }, [facilityOptions, selectedFacilities.join('|'), params, setParams]);

  useEffect(() => {
    const q = new URLSearchParams({ page: String(page), limit: String(LIMIT), sort, order: sort === 'capacity' ? 'desc' : 'asc' });
    if (location) q.set('location', location);
    if (minCapacity) q.set('minCapacity', minCapacity);
    if (date) q.set('date', date);
    if (availableOnly) q.set('availableOnly', 'true');
    selectedFacilities.forEach(facility => q.append('facility', facility));
    if (isAdmin) q.set('status', status);
    let active = true;
    authedRequest(`/rooms?${q}`).then(res => {
      if (!active) return;
      if (res.ok) setState({ loading: false, rooms: res.data, pagination: res.pagination, error: '' });
      else if (res.status !== 401) setState({ loading: false, rooms: [], pagination: null, error: res.error.message });
    });
    return () => { active = false; };
  }, [authedRequest, location, minCapacity, date, availableOnly, selectedFacilities.join('|'), sort, status, page, isAdmin]);

  function update(changes) {
    if (!isAdmin && ('location' in changes || 'minCapacity' in changes)) {
      const nextSaved = {
        location: 'location' in changes ? changes.location : location,
        minCapacity: 'minCapacity' in changes ? changes.minCapacity : minCapacity
      };
      try { localStorage.setItem(preferenceKey, JSON.stringify(nextSaved)); } catch { /* storage unavailable */ }
      setSavedFilters(nextSaved);
    }
    const next = new URLSearchParams(params);
    Object.entries({ ...changes, page: changes.page ?? '1' }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (next.get('page') === '1') next.delete('page');
    setParams(next);
  }

  function search(event) {
    event.preventDefault();
    update({ location: locationInput.trim() });
  }

  function clearFilters() {
    try { localStorage.removeItem(preferenceKey); } catch { /* storage unavailable */ }
    setSavedFilters({ location: '', minCapacity: '' });
    setLocationInput('');
    setParams({});
  }

  function toggleFacility(facility, checked) {
    const next = new URLSearchParams(params);
    const selected = new Set(next.getAll('facility'));
    if (checked) selected.add(facility); else selected.delete(facility);
    next.delete('facility');
    selected.forEach(value => next.append('facility', value));
    next.delete('page');
    setParams(next);
  }

  function removeFilter(key, value) {
    if (key === 'facility') { toggleFacility(value, false); return; }
    if (key === 'date') { update({ date: '', availableOnly: '' }); return; }
    update({ [key]: '' });
  }

  const { loading, rooms, pagination, error } = state;
  const filtered = location || minCapacity || date || availableOnly || selectedFacilities.length || (isAdmin && status !== 'Active');
  const today = karachiToday();
  const filterChips = [
    ...(location ? [{ key: 'location', label: location }] : []),
    ...(minCapacity ? [{ key: 'minCapacity', label: `${minCapacity}+ people` }] : []),
    ...(date ? [{ key: 'date', label: formatDate(date, { weekday: undefined }) }] : []),
    ...(availableOnly ? [{ key: 'availableOnly', label: 'Available only' }] : []),
    ...selectedFacilities.map(facility => ({ key: 'facility', value: facility, label: facility })),
    ...(isAdmin && status !== 'Active' ? [{ key: 'status', label: `Status: ${status}` }] : [])
  ];

  return (
    <>
      <div className="page__head page__head--row">
        <div>
          <h1>{isAdmin ? 'Rooms' : 'Find a room'}</h1>
          <p className="muted">{isAdmin ? 'All breakout rooms. Open one to edit, close or deactivate it.' : 'Book up to 14 days ahead. Requests are reviewed by the admin.'}</p>
        </div>
        {isAdmin && <Link to="/rooms/new" className="btn btn--small"><IconPlus size={16} stroke={1.8} />Add room</Link>}
      </div>

      <form className="filters" onSubmit={search} role="search">
        <label className="filters__field filters__field--grow">
          <span>Search campus or building</span>
          <input type="search" placeholder="Main Campus or Adamjee" value={locationInput}
            onChange={e => setLocationInput(e.target.value)} maxLength={100} />
        </label>
        <label className="filters__field">
          <span>Group size</span>
          <select value={minCapacity} onChange={e => update({ minCapacity: e.target.value })}>
            {CAPACITIES.map(c => <option key={c} value={c}>{c ? `${c}+ people` : 'Any group size'}</option>)}
          </select>
        </label>
        <label className="filters__field">
          <span>Availability date</span>
          <input type="date" min={today} max={addDays(today, 14)} value={date}
            onChange={e => update({ date: e.target.value, availableOnly: e.target.value ? (availableOnly ? 'true' : '') : '' })}
            aria-label="Filter rooms by availability date" />
          <span className="field__hint">Pick a date to choose a time directly from a room card.</span>
        </label>
        <label className="filters__field">
          <span>Sort by</span>
          <select value={sort} onChange={e => update({ sort: e.target.value })}>
            <option value="name">Name</option>
            <option value="capacity">Largest first</option>
            <option value="location">Location</option>
          </select>
        </label>
        {isAdmin && (
          <label className="filters__field">
            <span>Status</span>
            <select value={status} onChange={e => update({ status: e.target.value === 'Active' ? '' : e.target.value })}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="All">All</option>
            </select>
          </label>
        )}
        <div className="filters__actions">
          <button type="submit" className="btn btn--secondary btn--small">Apply</button>
        </div>
      </form>

      {filterChips.length > 0 && <div className="active-filters" aria-label="Active filters">
        <span className="active-filters__label">Filters</span>
        {filterChips.map(chip => <button key={`${chip.key}-${chip.value || chip.label}`} type="button" className="filter-chip"
          onClick={() => removeFilter(chip.key, chip.value)} aria-label={`Remove ${chip.label} filter`}>
          {chip.label}<span aria-hidden="true">×</span>
        </button>)}
        <button type="button" className="link-btn small" onClick={clearFilters}>Clear all</button>
      </div>}

      {!isAdmin && <p className="saved-filter-note">Campus and group size are saved in this browser for your account.</p>}

      {facilityOptions?.length > 0 && <fieldset className="facility-filter">
        <legend>Room facilities</legend>
        <div className="facility-filter__options">
          {facilityOptions.map(facility => <label key={facility}>
            <input type="checkbox" checked={selectedFacilities.includes(facility)} onChange={e => toggleFacility(facility, e.target.checked)} />
            <span>{facility}</span>
          </label>)}
        </div>
      </fieldset>}

      {date && <label className="availability-filter">
        <input type="checkbox" checked={availableOnly} onChange={e => update({ availableOnly: e.target.checked ? 'true' : '' })} />
        <span>Only show rooms with a free time on {formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
      </label>}

      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="loading" role="status">Loading rooms…</p>}

      {!loading && !error && rooms.length === 0 && (
        <div className="empty">
          <p>{availableOnly ? `No rooms have free times on ${formatDate(date)} for this group size.` : 'No rooms match these filters.'}</p>
          <p className="muted small">Try removing a filter, choosing another date, or reducing the group size. Pending requests do not reserve a time.</p>
          {filtered && <button type="button" className="link-btn" onClick={clearFilters}>Clear filters</button>}
        </div>
      )}

      {!loading && !error && rooms.length > 0 && <p className="results-count" role="status">
        {pagination?.total ?? rooms.length} room{(pagination?.total ?? rooms.length) === 1 ? '' : 's'}{date ? ` · availability for ${formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}` : ''}
      </p>}
      <ul className="room-grid" aria-label="Breakout rooms">
        {rooms.map(room => (
          <li key={room.id}>
            <article className={`room-card${room.status !== 'Active' ? ' room-card--inactive' : ''}`}>
              <span className="room-card__top">
                <span className="room-card__name">{room.name}</span>
                {isAdmin && <StatusBadge status={room.status} />}
              </span>
              <span className="room-card__meta"><IconMapPin size={15} stroke={1.6} aria-hidden="true" /><span>{room.location.split(' · ')[0]}{room.location.includes(' · ') && <span className="room-card__building"> · {room.location.split(' · ').slice(1).join(' · ')}</span>}</span></span>
              <span className="room-card__meta"><IconUsers size={15} stroke={1.6} aria-hidden="true" /><span>Up to {room.capacity} people</span></span>
              {room.facilities?.length > 0 && <span className="room-card__facilities">{room.facilities.slice(0, 3).map(f => <span key={f}>{f}</span>)}</span>}
              {date && <span className={`room-card__availability${room.availableSlots === 0 ? ' room-card__availability--none' : ''}`}>
                {room.availableSlots === 0 ? 'No free times' : `${room.availableSlots} free ${room.availableSlots === 1 ? 'hour' : 'hours'}`}
              </span>}
              {!isAdmin && date && room.availableTimes?.length > 0 && <div className="room-card__quick-book">
                <span>Choose a start time</span>
                <div className="quick-times">
                  {room.availableTimes.slice(0, 4).map(time => <Link key={time} to={`/rooms/${room.id}?date=${date}&start=${time}`}
                    className="quick-time" aria-label={`Choose ${hourLabel(time)} for ${room.name}`}>
                    {hourLabel(time)}
                  </Link>)}
                  {room.availableTimes.length > 4 && <Link className="quick-time quick-time--more" to={`/rooms/${room.id}?date=${date}`}>
                    +{room.availableTimes.length - 4} more
                  </Link>}
                </div>
              </div>}
              <Link to={isAdmin ? `/rooms/${room.id}/manage` : `/rooms/${room.id}`} className="room-card__cta">
                {isAdmin ? 'View and manage' : date ? 'View full schedule' : 'See availability'}<IconArrowRight size={15} stroke={1.8} aria-hidden="true" />
              </Link>
            </article>
          </li>
        ))}
      </ul>

      {pagination && pagination.totalPages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="btn btn--secondary btn--small" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>Previous</button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <button type="button" className="btn btn--secondary btn--small" disabled={page >= pagination.totalPages} onClick={() => update({ page: String(page + 1) })}>Next</button>
        </nav>
      )}
    </>
  );
}
