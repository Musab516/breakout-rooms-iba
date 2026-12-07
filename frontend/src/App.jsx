import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import Login from './pages/Login';
import Home from './pages/Home';
import Rooms from './pages/Rooms';
import RoomDetail from './pages/RoomDetail';
import MyBookings from './pages/MyBookings';
import AppShell from './components/AppShell';
import { GuestOnly, RequireAuth } from './auth/routeGuards';

const signedIn = (page, roles) => <RequireAuth roles={roles}><AppShell>{page}</AppShell></RequireAuth>;

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/verify" element={<GuestOnly><VerifyEmail /></GuestOnly>} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/rooms" element={signedIn(<Rooms />)} />
      <Route path="/rooms/:roomId" element={signedIn(<RoomDetail />)} />
      <Route path="/bookings" element={signedIn(<MyBookings />)} />
      <Route path="/student" element={<Navigate to="/rooms" replace />} />
      <Route path="/admin" element={signedIn(
        <Home title="Admin dashboard" next="Approving requests and managing rooms arrive in Sprint 4. Use Rooms and Bookings above to browse." />,
        ['Admin']
      )} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
