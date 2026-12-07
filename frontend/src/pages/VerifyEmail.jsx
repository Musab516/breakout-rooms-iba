import AuthLayout from '../components/AuthLayout';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Field from '../components/Field';
import { apiRequest } from '../api';
import { IBA_EMAIL_SUFFIX } from '../validation';
import { getResendAt, setResendAt } from '../resendCooldown';

function validEmail(email) {
  return email.endsWith(IBA_EMAIL_SUFFIX) && email.length > IBA_EMAIL_SUFFIX.length;
}

export default function VerifyEmail() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialEmail = (params.get('email') || '').trim().toLowerCase();

  const [email, setEmail] = useState(initialEmail);
  const [editingEmail, setEditingEmail] = useState(!initialEmail);
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendAt, setResendAtState] = useState(() => getResendAt(initialEmail));
  const [now, setNow] = useState(() => Date.now());

  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  function startCooldown(seconds) {
    setResendAtState(setResendAt(email, seconds));
    setNow(Date.now());
  }

  function handleCommonError(res) {
    if (res.error.code === 'USER_NOT_FOUND') {
      setEditingEmail(true);
      setErrors({ email: 'No account found for this email.' });
      setBanner({ type: 'error', text: 'Check the email address, or register first.', link: { to: '/register', label: 'Go to registration' } });
    } else if (res.status === 429 && !res.retryAfter) {
      setBanner({ type: 'error', text: 'Too many attempts. Please wait a minute and try again.' });
    } else {
      setBanner({ type: 'error', text: res.error.message });
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBanner(null);
    const clientErrors = {};
    if (!validEmail(email)) clientErrors.email = 'Use your IBA email ending in @khi.iba.edu.pk.';
    if (!/^\d{6}$/.test(code)) clientErrors.code = 'Enter the 6-digit code from your email.';
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length) {
      document.getElementById(clientErrors.email ? 'verify-email' : 'verify-code')?.focus();
      return;
    }

    setSubmitting(true);
    const res = await apiRequest('/verify-email', { method: 'POST', body: { email, code } });
    setSubmitting(false);

    if (res.ok) {
      navigate('/login', { replace: true, state: { email, notice: 'Email verified. You can sign in now.' } });
      return;
    }
    if (res.error.code === 'INVALID_VERIFICATION_CODE') {
      setErrors({ code: res.error.message });
      setCode('');
      document.getElementById('verify-code')?.focus();
    } else if (res.error.fields) {
      setErrors(res.error.fields);
    } else {
      handleCommonError(res);
    }
  }

  async function resend() {
    setBanner(null);
    if (!validEmail(email)) {
      setErrors({ email: 'Use your IBA email ending in @khi.iba.edu.pk.' });
      return;
    }
    setResending(true);
    const res = await apiRequest('/resend-verification', { method: 'POST', body: { email } });
    setResending(false);

    if (res.ok) {
      startCooldown(res.data.resendAvailableInSeconds || 60);
      setErrors({});
      setCode('');
      setBanner({ type: 'success', text: `A new code was sent to ${email}. Your previous code no longer works.` });
    } else if (res.error.code === 'INVALID_STATUS_TRANSITION') {
      navigate('/login', { replace: true, state: { email, notice: 'This account is already verified. You can sign in.' } });
    } else if (res.status === 429 && res.retryAfter) {
      startCooldown(res.retryAfter);
    } else if (res.error.code === 'EMAIL_PROVIDER_UNAVAILABLE') {
      setBanner({ type: 'error', text: 'We could not send a new code right now. Your previous code still works if it has not expired.' });
    } else if (res.error.fields) {
      setErrors(res.error.fields);
    } else {
      handleCommonError(res);
    }
  }

  return (
    <AuthLayout>
      <div className="card">
        <h1>Verify your email</h1>
        {editingEmail ? (
          <p className="card__lead">Enter your IBA email and the 6-digit code we sent you.</p>
        ) : (
          <p className="card__lead">
            We sent a 6-digit code to <strong>{email}</strong>. It expires in 15 minutes.{' '}
            <button type="button" className="link-btn" onClick={() => setEditingEmail(true)}>Change</button>
          </p>
        )}

        {banner && (
          <div className={`banner banner--${banner.type}`} role={banner.type === 'error' ? 'alert' : 'status'}>
            {banner.text}{banner.link && <> <Link to={banner.link.to}>{banner.link.label}</Link></>}
          </div>
        )}

        <form onSubmit={submit} noValidate>
          {editingEmail && (
            <Field id="verify-email" label="IBA email" error={errors.email}>
              {props => (
                <input {...props} type="email" autoComplete="email" inputMode="email" placeholder="you@khi.iba.edu.pk"
                  value={email} onChange={e => { setEmail(e.target.value.trim().toLowerCase()); setResendAtState(0); }} />
              )}
            </Field>
          )}

          <Field id="verify-code" label="Verification code" error={errors.code}>
            {props => (
              <input {...props} className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code"
                placeholder="••••••" autoFocus={!editingEmail}
                value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            )}
          </Field>

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? 'Verifying…' : 'Verify email'}
          </button>
        </form>

        <div className="resend">
          <span>Didn&apos;t get it? Check spam, or</span>{' '}
          <button type="button" className="link-btn" onClick={resend} disabled={resending || cooldown > 0}>
            {resending ? 'sending…' : cooldown > 0 ? `resend in ${cooldown}s` : 'resend code'}
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
