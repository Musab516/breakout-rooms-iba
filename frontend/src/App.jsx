import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import Login from './pages/Login';
import Rooms from './pages/Rooms';
import RoomDetail from './pages/RoomDetail';
import MyBookings from './pages/MyBookings';
import BookingDetail from './pages/BookingDetail';
import Notifications from './pages/Notifications';
import Dashboard from './pages/Dashboard';
import HelpSupport from './pages/HelpSupport';
import MyProfile from './pages/MyProfile';
import AdminQueue from './pages/AdminQueue';
import AddRoom from './pages/AddRoom';
import ManageRoom from './pages/ManageRoom';
import AppShell from './components/AppShell';
import { GuestOnly, RequireAuth } from './auth/routeGuards';

const signedIn = (page, roles) => <RequireAuth roles={roles}><AppShell>{page}</AppShell></RequireAuth>;

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/verify" element={<GuestOnly><VerifyEmail /></GuestOnly>} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/dashboard" element={signedIn(<Dashboard />, ['Student'])} />
      <Route path="/help" element={signedIn(<HelpSupport />)} />
      <Route path="/profile" element={signedIn(<MyProfile />)} />
      <Route path="/rooms" element={signedIn(<Rooms />)} />
      <Route path="/rooms/new" element={signedIn(<AddRoom />, ['Admin'])} />
      <Route path="/rooms/:roomId" element={signedIn(<RoomDetail />)} />
      <Route path="/rooms/:roomId/manage" element={signedIn(<ManageRoom />, ['Admin'])} />
      <Route path="/bookings" element={signedIn(<MyBookings />)} />
      <Route path="/bookings/:bookingId" element={signedIn(<BookingDetail />)} />
      <Route path="/notifications" element={signedIn(<Notifications />, ['Student'])} />
      <Route path="/student" element={<Navigate to="/dashboard" replace />} />
      <Route path="/admin" element={signedIn(<AdminQueue />, ['Admin'])} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
