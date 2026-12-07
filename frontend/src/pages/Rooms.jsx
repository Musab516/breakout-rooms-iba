import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { IconArrowRight, IconMapPin, IconPlus, IconUsers } from '@tabler/icons-react';
import StatusBadge from '../components/StatusBadge';

const CAPACITIES = ['', '2', '4', '6', '8', '10', '15', '20'];
const LIMIT = 12;

export default function Rooms() {
  const { session, authedRequest } = useAuth();
  const isAdmin = session.user.role === 'Admin';
  const [params, setParams] = useSearchParams();
  const location = params.get('location') || '';
  const minCapacity = params.get('minCapacity') || '';
  const sort = params.get('sort') || 'name';
  const status = params.get('status') || 'Active';
  const page = Number(params.get('page') || '1');

  const [locationInput, setLocationInput] = useState(location);
  const [state, setState] = useState({ loading: true, rooms: [], pagination: null, error: '' });

  useEffect(() => {
    const q = new URLSearchParams({ page: String(page), limit: String(LIMIT), sort, order: sort === 'capacity' ? 'desc' : 'asc' });
    if (location) q.set('location', location);
    if (minCapacity) q.set('minCapacity', minCapacity);
    if (isAdmin) q.set('status', status);
    let active = true;
    authedRequest(`/rooms?${q}`).then(res => {
      if (!active) return;
      if (res.ok) setState({ loading: false, rooms: res.data, pagination: res.pagination, error: '' });
      else if (res.status !== 401) setState({ loading: false, rooms: [], pagination: null, error: res.error.message });
    });
    return () => { active = false; };
  }, [authedRequest, location, minCapacity, sort, status, page, isAdmin]);

  function update(changes) {
    const next = new URLSearchParams(params);
    Object.entries({ ...changes, page: changes.page ?? '1' }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (next.get('page') === '1') next.delete('page');
    setParams(next);
  }

  function search(event) {
    event.preventDefault();
    update({ location: locationInput.trim() });
  }

  const { loading, rooms, pagination, error } = state;
  const filtered = location || minCapacity || (isAdmin && status !== 'Active');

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
          <span>Location</span>
          <input type="search" placeholder="Main Campus" value={locationInput}
            onChange={e => setLocationInput(e.target.value)} maxLength={100} />
        </label>
        <label className="filters__field">
          <span>Seats needed</span>
          <select value={minCapacity} onChange={e => update({ minCapacity: e.target.value })}>
            {CAPACITIES.map(c => <option key={c} value={c}>{c ? `${c}+` : 'Any'}</option>)}
          </select>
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
        <button type="submit" className="btn btn--secondary btn--small">Search</button>
      </form>

      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="loading" role="status">Loading rooms…</p>}

      {!loading && !error && rooms.length === 0 && (
        <div className="empty">
          <p>No rooms match these filters.</p>
          {filtered && <button type="button" className="link-btn" onClick={() => { setLocationInput(''); setParams({}); }}>Clear filters</button>}
        </div>
      )}

      <ul className="room-grid">
        {rooms.map(room => (
          <li key={room.id}>
            <Link to={`/rooms/${room.id}`} className={`room-card${room.status !== 'Active' ? ' room-card--inactive' : ''}`}>
              <span className="room-card__top">
                <span className="room-card__name">{room.name}</span>
                {isAdmin && <StatusBadge status={room.status} />}
              </span>
              <span className="room-card__meta"><IconMapPin size={15} stroke={1.6} aria-hidden="true" />{room.location}</span>
              <span className="room-card__meta"><IconUsers size={15} stroke={1.6} aria-hidden="true" />{room.capacity} seats</span>
              <span className="room-card__cta">{isAdmin ? 'View and manage' : 'See availability'}<IconArrowRight size={15} stroke={1.8} aria-hidden="true" /></span>
            </Link>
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
