const EMAIL_SUFFIX = '@khi.iba.edu.pk';
function cleanEmail(email) { return typeof email === 'string' ? email.trim().toLowerCase() : ''; }
function isIbaEmail(email) {
  const e = cleanEmail(email);
  const local = e.slice(0, -EMAIL_SUFFIX.length);
  return e.endsWith(EMAIL_SUFFIX) && /^[a-z0-9][a-z0-9._%+\-]*$/i.test(local) && e.length <= 254;
}
function validPassword(s) { return typeof s === 'string' && s.length >= 8 && s.length <= 64 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s); }
function validName(s) { return typeof s === 'string' && s.trim().length >= 2 && s.trim().length <= 100; }
function validErp(s) { return typeof s === 'string' && /^\d{5}$/.test(s); }
function validCode(s) { return typeof s === 'string' && /^\d{6}$/.test(s); }
function isEmail(email) {
  const e = cleanEmail(email);
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}
function loginErrors({ email, password } = {}) {
  const fields = {};
  if (!isEmail(email)) fields.email = 'Enter a valid email address.';
  if (typeof password !== 'string' || password.length < 8 || password.length > 64) fields.password = 'Password must be 8-64 characters.';
  return fields;
}
function registrationErrors({ name, email, erp, password } = {}) {
  const fields = {};
  if (!validName(name)) fields.name = 'Enter your full name (2-100 characters).';
  if (!isIbaEmail(email)) fields.email = 'Use your IBA email ending in @khi.iba.edu.pk.';
  if (!validErp(erp)) fields.erp = 'ERP must be exactly 5 digits.';
  if (!validPassword(password)) fields.password = 'Password must be 8-64 characters with an uppercase letter, a lowercase letter and a digit.';
  return fields;
}
module.exports = { cleanEmail, isIbaEmail, isEmail, validPassword, validName, validErp, validCode, registrationErrors, loginErrors };
