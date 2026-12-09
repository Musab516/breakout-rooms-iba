import AuthLayout from '../components/AuthLayout';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Field from '../components/Field';
import { apiRequest } from '../api';
import { homeFor, useAuth } from '../auth/AuthContext';

function validate({ email, password }) {
  const errors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.';
  if (password.length < 8 || password.length > 64) errors.password = 'Password must be 8-64 characters.';
  return errors;
}

export default function Login() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { signIn } = useAuth();
  const [email, setEmail] = useState(state?.email || '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(state?.notice ? { type: 'success', text: state.notice } : null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBanner(null);
    const clean = { email: email.trim().toLowerCase(), password };
    const clientErrors = validate(clean);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length) {
      document.getElementById(clientErrors.email ? 'login-email' : 'login-password')?.focus();
      return;
    }

    setSubmitting(true);
    const res = await apiRequest('/login', { method: 'POST', body: clean });
    setSubmitting(false);

    if (res.ok) {
      signIn(res.data);
      navigate(state?.from || homeFor(res.data.user.role), { replace: true });
      return;
    }
    if (res.error.code === 'EMAIL_NOT_VERIFIED') {
      setBanner({
        type: 'error',
        text: 'Your email is not verified yet.',
        link: { to: `/verify?email=${encodeURIComponent(clean.email)}`, label: 'Verify it now' }
      });
    } else if (res.error.code === 'INVALID_CREDENTIALS') {
      setBanner({ type: 'error', text: 'Email or password is incorrect.' });
      setPassword('');
      document.getElementById('login-password')?.focus();
    } else if (res.error.fields) {
      setErrors(res.error.fields);
    } else if (res.status === 429) {
      setBanner({ type: 'error', text: 'Too many attempts. Please wait a minute and try again.' });
    } else {
      setBanner({ type: 'error', text: res.error.message });
    }
  }

  return (
    <AuthLayout>
      <div className="card">
        <h1>Welcome back</h1>
        <p className="card__lead">Sign in with your registered IBA email account.</p>

        {banner && (
          <div className={`banner banner--${banner.type}`} role={banner.type === 'error' ? 'alert' : 'status'}>
            {banner.text}{banner.link && <> <Link to={banner.link.to}>{banner.link.label}</Link></>}
          </div>
        )}

        <form onSubmit={submit} noValidate>
          <Field id="login-email" label="Email" error={errors.email}>
            {props => (
              <input {...props} type="email" autoComplete="username" inputMode="email" placeholder="name@khi.iba.edu.pk"
                autoFocus={!state?.email} value={email} onChange={e => setEmail(e.target.value)} />
            )}
          </Field>

          <Field id="login-password" label="Password" error={errors.password}>
            {props => (
              <input {...props} type="password" autoComplete="current-password" maxLength={64}
                autoFocus={Boolean(state?.email)} value={password} onChange={e => setPassword(e.target.value)} />
            )}
          </Field>

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="card__foot">New to Breakout Rooms? <Link to="/register">Create account</Link></p>

        <p className="note">Only verified IBA student accounts can request rooms.</p>
      </div>
    </AuthLayout>
  );
}
