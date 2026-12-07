import AuthLayout from '../components/AuthLayout';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Field from '../components/Field';
import { apiRequest } from '../api';
import { validateRegistration, passwordChecks } from '../validation';
import { setResendAt } from '../resendCooldown';

const EMPTY = { name: '', email: '', erp: '', password: '' };

export default function Register() {
  const navigate = useNavigate();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function update(field, value) {
    const next = { ...values, [field]: value };
    setValues(next);
    if (touched[field]) setErrors(prev => ({ ...prev, [field]: validateRegistration(next)[field] }));
  }

  function blur(field) {
    setTouched(prev => ({ ...prev, [field]: true }));
    setErrors(prev => ({ ...prev, [field]: validateRegistration(values)[field] }));
  }

  async function submit(event) {
    event.preventDefault();
    setFormError('');
    const clientErrors = validateRegistration(values);
    setTouched({ name: true, email: true, erp: true, password: true });
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length) {
      document.getElementById(`reg-${Object.keys(clientErrors)[0]}`)?.focus();
      return;
    }

    setSubmitting(true);
    const res = await apiRequest('/register', {
      method: 'POST',
      body: { name: values.name.trim(), email: values.email.trim().toLowerCase(), erp: values.erp, password: values.password }
    });
    setSubmitting(false);

    if (res.ok) {
      setResendAt(res.data.email, 60);
      navigate(`/verify?email=${encodeURIComponent(res.data.email)}`);
      return;
    }
    if (res.error.fields) {
      setErrors(res.error.fields);
      document.getElementById(`reg-${Object.keys(res.error.fields)[0]}`)?.focus();
    } else if (res.error.code === 'EMAIL_PROVIDER_UNAVAILABLE') {
      setFormError('We could not send your verification email, so your account was not created. Please try again in a few minutes.');
    } else if (res.status === 429) {
      setFormError('Too many attempts. Please wait a minute and try again.');
    } else {
      setFormError(res.error.message);
    }
  }

  return (
    <AuthLayout>
      <div className="card">
        <h1>Create your account</h1>
        <p className="card__lead">Register with your IBA email to request breakout rooms.</p>

        {formError && <div className="banner banner--error" role="alert">{formError}</div>}

        <form onSubmit={submit} noValidate>
          <Field id="reg-name" label="Full name" error={errors.name}>
            {props => (
              <input {...props} type="text" autoComplete="name" value={values.name}
                onChange={e => update('name', e.target.value)} onBlur={() => blur('name')} />
            )}
          </Field>

          <Field id="reg-email" label="IBA email" error={errors.email}>
            {props => (
              <input {...props} type="email" autoComplete="email" inputMode="email" placeholder="you@khi.iba.edu.pk"
                value={values.email} onChange={e => update('email', e.target.value)} onBlur={() => blur('email')} />
            )}
          </Field>

          <Field id="reg-erp" label="ERP" error={errors.erp}>
            {props => (
              <input {...props} type="text" inputMode="numeric" placeholder="5 digits"
                value={values.erp} onChange={e => update('erp', e.target.value.replace(/\D/g, '').slice(0, 5))} onBlur={() => blur('erp')} />
            )}
          </Field>

          <Field id="reg-password" label="Password" error={errors.password}>
            {props => (
              <>
                <input {...props} type="password" autoComplete="new-password" maxLength={64}
                  value={values.password} onChange={e => update('password', e.target.value)} onBlur={() => blur('password')} />
                <ul className="checks" aria-label="Password requirements">
                  {passwordChecks(values.password).map(c => (
                    <li key={c.label} className={c.met ? 'checks__item checks__item--met' : 'checks__item'}>{c.label}</li>
                  ))}
                </ul>
              </>
            )}
          </Field>

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="card__foot">Already registered? <Link to="/login">Sign in</Link></p>
      </div>
    </AuthLayout>
  );
}
