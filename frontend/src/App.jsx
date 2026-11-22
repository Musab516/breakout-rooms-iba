import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import Login from './pages/Login';
import Home from './pages/Home';

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<VerifyEmail />} />
      <Route path="/login" element={<Login />} />
      <Route path="/student" element={<Home title="Student dashboard" next="Room search and booking arrive in Sprint 2." />} />
      <Route path="/admin" element={<Home title="Admin dashboard" next="The booking queue and room management arrive in Sprint 4." />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
