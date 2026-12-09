import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from '../auth/AuthContext';
import ThemeToggle from './ThemeToggle';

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

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

export default function AppShell({ children }) {
  const { session, signOut } = useAuth();
  const { pathname } = useLocation();
  const isAdmin = session?.user.role === 'Admin';
  const unread = useCount('/notifications?unreadOnly=true&limit=1', !isAdmin);
  const pending = useCount('/bookings?status=Pending&limit=1', isAdmin);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar__inner">
          <Link to={homeFor(session?.user.role)} className="brand">
            <img className="brand__mark" src="/iba-logo.png" alt="" width="30" height="30" />
            <span className="brand__name">Breakout Rooms IBA</span>
            {isAdmin && <span className="brand__tag">Admin</span>}
          </Link>
          <nav className="topbar__nav" aria-label="Main">
            {!isAdmin && <NavLink to="/dashboard">Dashboard</NavLink>}
            {isAdmin && (
              <NavLink to="/admin" end>
                Queue{pending > 0 && <span className="count" aria-label={`${pending} pending`}>{pending}</span>}
              </NavLink>
            )}
            <NavLink to="/rooms">Rooms</NavLink>
            <NavLink to="/bookings">{isAdmin ? 'All bookings' : 'My bookings'}</NavLink>
            {!isAdmin && (
              <NavLink to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                Notifications{unread > 0 && <span className="count">{unread}</span>}
              </NavLink>
            )}
            <NavLink to="/profile">My profile</NavLink>
            <NavLink to="/help">Help &amp; Support</NavLink>
          </nav>
          <div className="topbar__user">
            <ThemeToggle />
            <span className="avatar" title={session?.user.name} aria-hidden="true">{initials(session?.user.name)}</span>
            <button type="button" className="link-btn" onClick={() => signOut('You have signed out.')}>Sign out</button>
          </div>
        </div>
      </header>
      <main className="page" key={pathname}>{children}</main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <span className="site-footer__brand">Breakout Rooms IBA</span>
          <span className="site-footer__caption">Room booking workspace</span>
          <Link to="/help">Help &amp; Support</Link>
        </div>
      </footer>
    </div>
  );
}
