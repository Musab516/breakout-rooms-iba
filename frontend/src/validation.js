// Mirrors backend/src/utils/validators.js. The server stays the source of truth.
export const IBA_EMAIL_SUFFIX = '@khi.iba.edu.pk';

export function validateRegistration({ name, email, erp, password }) {
  const errors = {};
  const n = name.trim();
  const e = email.trim().toLowerCase();
  const local = e.slice(0, -IBA_EMAIL_SUFFIX.length);

  if (n.length < 2 || n.length > 100) errors.name = 'Enter your full name (2-100 characters).';
  if (!e.endsWith(IBA_EMAIL_SUFFIX) || !/^[a-z0-9][a-z0-9._%+-]*$/.test(local) || e.length > 254) {
    errors.email = 'Use your IBA email ending in @khi.iba.edu.pk.';
  }
  if (!/^\d{5}$/.test(erp)) errors.erp = 'ERP must be exactly 5 digits.';
  if (password.length < 8 || password.length > 64 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    errors.password = 'Password must be 8-64 characters with an uppercase letter, a lowercase letter and a digit.';
  }
  return errors;
}

export function passwordChecks(password) {
  return [
    { label: '8-64 characters', met: password.length >= 8 && password.length <= 64 },
    { label: 'Uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'Lowercase letter', met: /[a-z]/.test(password) },
    { label: 'Digit', met: /\d/.test(password) }
  ];
}
