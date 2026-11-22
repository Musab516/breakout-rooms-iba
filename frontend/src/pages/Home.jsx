import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';

export default function Home({ title, next }) {
  const { session, signOut, authedRequest } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    authedRequest('/me').then(res => {
      if (!active) return;
      if (res.ok) setProfile(res.data);
      else if (res.status !== 401) setError(res.error.message);
    });
    return () => { active = false; };
  }, [authedRequest]);

  const user = profile || session?.user;

  return (
    <main className="auth">
      <div className="card">
        <h1>{title}</h1>
        {error && <div className="banner banner--error" role="alert">{error}</div>}
        {user && <p className="card__lead">Signed in as <strong>{user.name}</strong> ({user.role}).</p>}
        {profile && (
          <dl className="profile">
            <dt>Email</dt><dd>{profile.email}</dd>
            {profile.erp && <><dt>ERP</dt><dd>{profile.erp}</dd></>}
            <dt>Member since</dt><dd>{new Date(profile.createdAt).toLocaleDateString('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' })}</dd>
          </dl>
        )}
        <p className="card__lead">{next}</p>
        <button type="button" className="btn btn--secondary" onClick={() => signOut('You have signed out.')}>Sign out</button>
      </div>
    </main>
  );
}
