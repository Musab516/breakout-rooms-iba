import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export default function Home({ title, next }) {
  const navigate = useNavigate();
  const { session, signOut } = useAuth();
  const user = session?.user;

  function handleSignOut() {
    signOut();
    navigate('/login', { replace: true, state: { notice: 'You have signed out.' } });
  }

  return (
    <main className="auth">
      <div className="card">
        <h1>{title}</h1>
        {user && <p className="card__lead">Signed in as <strong>{user.name}</strong> ({user.role}).</p>}
        <p className="card__lead">{next}</p>
        <button type="button" className="btn btn--secondary" onClick={handleSignOut}>Sign out</button>
      </div>
    </main>
  );
}
