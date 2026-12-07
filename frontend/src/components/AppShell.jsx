import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export default function AppShell({ children }) {
  const { session, signOut } = useAuth();
  const isAdmin = session?.user.role === 'Admin';
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar__inner">
          <span className="topbar__brand">Breakout Rooms IBA</span>
          <nav className="topbar__nav" aria-label="Main">
            {isAdmin && <NavLink to="/admin" end>Dashboard</NavLink>}
            <NavLink to="/rooms">Rooms</NavLink>
            <NavLink to="/bookings">{isAdmin ? 'Bookings' : 'My bookings'}</NavLink>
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
