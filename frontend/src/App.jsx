import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import Placeholder from './pages/Placeholder';
import VerifyEmail from './pages/VerifyEmail';

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<VerifyEmail />} />
      <Route path="/login" element={<Placeholder title="Sign in" story="SCRUM-14" />} />
      <Route path="*" element={<Navigate to="/register" replace />} />
    </Routes>
  );
}
