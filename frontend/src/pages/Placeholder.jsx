import { Link, useLocation } from 'react-router-dom';

export default function Placeholder({ title, story }) {
  const { state } = useLocation();
  return (
    <main className="auth">
      <div className="card">
        <h1>{title}</h1>
        {state?.notice && <div className="banner banner--success" role="status">{state.notice}</div>}
        <p className="card__lead">This screen is built in {story}.</p>
        <p className="card__foot"><Link to="/register">Back to registration</Link></p>
      </div>
    </main>
  );
}
