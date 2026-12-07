import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

const POLL_MS = 60 * 1000;

function useCount(path, enabled) {
  const { authedRequest } = useAuth();
  const { pathname } = useLocation();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    const load = () => authedRequest(path).then(res => { if (active && res.ok) setCount(res.pagination.total); });
    load();
    const timer = setInterval(load, POLL_MS);
    const refresh = () => load();
    window.addEventListener('br:counts-changed', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('br:counts-changed', refresh); };
  }, [authedRequest, path, enabled, pathname]);
  return count;
}

export function refreshCounts() {
  window.dispatchEvent(new Event('br:counts-changed'));
}

export default function AppShell({ children }) {
  const { session, signOut } = useAuth();
  const isAdmin = session?.user.role === 'Admin';
  const unread = useCount('/notifications?unreadOnly=true&limit=1', !isAdmin);
  const pending = useCount('/bookings?status=Pending&limit=1', isAdmin);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar__inner">
          <span className="topbar__brand">Breakout Rooms IBA</span>
          <nav className="topbar__nav" aria-label="Main">
            {isAdmin && (
              <NavLink to="/admin" end>
                Pending queue{pending > 0 && <span className="count" aria-label={`${pending} pending`}>{pending}</span>}
              </NavLink>
            )}
            <NavLink to="/rooms">Rooms</NavLink>
            <NavLink to="/bookings">{isAdmin ? 'All bookings' : 'My bookings'}</NavLink>
            {!isAdmin && (
              <NavLink to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                Notifications{unread > 0 && <span className="count">{unread}</span>}
              </NavLink>
            )}
          </nav>
          <div className="topbar__user">
            <span className="topbar__name">{session?.user.name}</span>
            <button type="button" className="link-btn" onClick={() => signOut('You have signed out.')}>Sign out</button>
          </div>
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
