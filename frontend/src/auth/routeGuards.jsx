import { Navigate, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from './AuthContext';

export function RequireAuth({ roles, children }) {
  const { session, endNotice } = useAuth();
  const location = useLocation();
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname, notice: endNotice }} />;
  }
  if (roles && !roles.includes(session.user.role)) {
    return <Navigate to={homeFor(session.user.role)} replace />;
  }
  return children;
}

export function GuestOnly({ children }) {
  const { session } = useAuth();
  if (session) return <Navigate to={homeFor(session.user.role)} replace />;
  return children;
}
