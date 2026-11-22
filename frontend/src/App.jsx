import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import Login from './pages/Login';
import Home from './pages/Home';
import { GuestOnly, RequireAuth } from './auth/routeGuards';

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/verify" element={<GuestOnly><VerifyEmail /></GuestOnly>} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/student" element={
        <RequireAuth roles={['Student']}>
          <Home title="Student dashboard" next="Room search and booking arrive in Sprint 2." />
        </RequireAuth>
      } />
      <Route path="/admin" element={
        <RequireAuth roles={['Admin']}>
          <Home title="Admin dashboard" next="The booking queue and room management arrive in Sprint 4." />
        </RequireAuth>
      } />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
