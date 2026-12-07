import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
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
        <h1>Rooms</h1>
        {isAdmin && <Link to="/rooms/new" className="btn btn--small">Add room</Link>}
        <p className="muted">{isAdmin ? 'All breakout rooms.' : 'Pick a room to see free times and request a booking.'}</p>
      </div>

      <form className="filters" onSubmit={search} role="search">
        <label className="filters__field">
          <span>Location</span>
          <input type="search" placeholder="e.g. Main Campus" value={locationInput}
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
        <button type="submit" className="btn btn--small">Search</button>
      </form>

      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="muted" role="status">Loading rooms…</p>}

      {!loading && !error && rooms.length === 0 && (
        <div className="empty">
          <p>No rooms match these filters.</p>
          {filtered && <button type="button" className="link-btn" onClick={() => { setLocationInput(''); setParams({}); }}>Clear filters</button>}
        </div>
      )}

      <ul className="room-grid">
        {rooms.map(room => (
          <li key={room.id}>
            <Link to={`/rooms/${room.id}`} className="room-card">
              <span className="room-card__name">{room.name}</span>
              <span className="room-card__meta">{room.location}</span>
              <span className="room-card__meta">Seats {room.capacity}</span>
              {isAdmin && room.status !== 'Active' && <StatusBadge status={room.status} />}
              <span className="room-card__cta">{isAdmin ? 'View details' : 'See availability'} →</span>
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
