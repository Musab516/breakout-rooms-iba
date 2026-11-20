import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/Register';
import Placeholder from './pages/Placeholder';

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<Placeholder title="Verify your email" story="SCRUM-12" />} />
      <Route path="/login" element={<Placeholder title="Sign in" story="SCRUM-14" />} />
      <Route path="*" element={<Navigate to="/register" replace />} />
    </Routes>
  );
}
