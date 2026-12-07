import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { refreshCounts } from '../components/AppShell';

const LIMIT = 20;

function when(iso) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' });
}

// SCRUM-24: in-app notifications, newest first, with mark-read.
export default function Notifications() {
  const { authedRequest } = useAuth();
  const navigate = useNavigate();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, items: [], pagination: null, error: '' });

  const load = useCallback(async () => {
    const res = await authedRequest(`/notifications?unreadOnly=${unreadOnly}&page=${page}&limit=${LIMIT}`);
    if (res.ok) setState({ loading: false, items: res.data, pagination: res.pagination, error: '' });
    else if (res.status !== 401) setState({ loading: false, items: [], pagination: null, error: res.error.message });
  }, [authedRequest, unreadOnly, page]);

  useEffect(() => { load(); }, [load]);

  async function markRead(n) {
    if (n.read) return true;
    const res = await authedRequest(`/notifications/${n.id}/read`, { method: 'PUT' });
    return res.ok;
  }

  async function open(n) {
    await markRead(n);
    refreshCounts();
    navigate(`/bookings/${n.bookingId}`);
  }

  async function readOne(n) {
    if (await markRead(n)) { refreshCounts(); load(); }
  }

  async function readAll() {
    for (const n of state.items.filter(x => !x.read)) await markRead(n);
    refreshCounts();
    load();
  }

  const { loading, items, pagination, error } = state;
  const unreadHere = items.filter(n => !n.read).length;

  return (
    <>
      <div className="page__head">
        <h1>Notifications</h1>
        <p className="muted">Updates about your booking requests. Select one to see the booking.</p>
      </div>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Filter notifications">
          {[['All', false], ['Unread', true]].map(([label, value]) => (
            <button key={label} type="button" role="tab" aria-selected={unreadOnly === value}
              className={`tab${unreadOnly === value ? ' tab--active' : ''}`} onClick={() => { setPage(1); setUnreadOnly(value); }}>{label}</button>
          ))}
        </div>
        {unreadHere > 0 && <button type="button" className="link-btn" onClick={readAll}>Mark all as read</button>}
      </div>

      {error && <div className="banner banner--error" role="alert">{error}</div>}
      {loading && <p className="loading" role="status">Loading notifications…</p>}
      {!loading && !error && items.length === 0 && (
        <div className="empty"><p>{unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}</p></div>
      )}

      <ul className="notif-list">
        {items.map(n => (
          <li key={n.id} className={`notif${n.read ? '' : ' notif--unread'}`}>
            <button type="button" className="notif__body" onClick={() => open(n)}>
              {!n.read && <span className="notif__dot" aria-label="Unread" />}
              <span className="notif__message">{n.message}</span>
              <span className="muted small">{when(n.createdAt)}</span>
            </button>
            {!n.read && <button type="button" className="link-btn small" onClick={() => readOne(n)}>Mark as read</button>}
          </li>
        ))}
      </ul>

      {pagination && pagination.totalPages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="btn btn--secondary btn--small" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Newer</button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <button type="button" className="btn btn--secondary btn--small" disabled={page >= pagination.totalPages} onClick={() => setPage(p => p + 1)}>Older</button>
        </nav>
      )}
    </>
  );
}
