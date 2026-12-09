const test = require('node:test');
const assert = require('node:assert/strict');
const { assertSafeTestDatabase } = require('./helpers/databaseSafety');

const DB = process.env.TEST_DATABASE_URL;
assertSafeTestDatabase(DB);
const skip = DB ? false : 'TEST_DATABASE_URL not set (use a disposable database, never the shared Supabase one)';

let base, server, pool, sent, emailShouldFail;

test.before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = DB;
  process.env.OTP_PEPPER = 'test_only_pepper_value_that_is_long_enough_123456';
  process.env.JWT_SECRET = 'test_only_jwt_secret_value_that_is_long_enough_1234';
  process.env.EMAIL_MODE = 'console';
  const email = require('../src/services/email');
  email.sendVerificationCode = async (to, code) => {
    if (emailShouldFail) throw new Error('mock mail failure');
    sent.push({ to, code });
  };
  ({ pool } = require('../src/config/db'));
  const app = require('../src/app');
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

test.after(async () => {
  if (skip) return;
  server.close();
  await pool.end();
});

test.beforeEach(async () => {
  if (skip) return;
  sent = [];
  emailShouldFail = false;
  await pool.query('TRUNCATE users, email_verification_codes CASCADE');
});

const C = { name: 'Student C', email: 'student.c@khi.iba.edu.pk', erp: '30003', password: 'Str0ngPass1' };
const post = (path, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then(async r => ({ status: r.status, headers: r.headers, body: await r.json() }));
const verify = (code, email = C.email) => post('/verify-email', { email, code });
const resend = (email = C.email) => post('/resend-verification', { email });
const lastCode = () => sent[sent.length - 1].code;
const wrongCode = code => String((Number(code) + 1) % 1000000).padStart(6, '0');
const ageCodes = seconds => pool.query(
  `UPDATE email_verification_codes SET created_at = created_at - make_interval(secs => $1),
   expires_at = expires_at - make_interval(secs => $1)`, [seconds]
);

async function registerC() {
  const res = await post('/register', C);
  assert.equal(res.status, 201);
  return lastCode();
}

test('TC-03: correct code verifies the account, login then succeeds, code cannot be reused', { skip }, async () => {
  const code = await registerC();
  assert.equal((await post('/login', { email: C.email, password: C.password })).status, 403);

  const res = await verify(code);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { emailVerified: true });

  const login = await post('/login', { email: C.email, password: C.password });
  assert.equal(login.status, 200);
  assert.ok(login.body.data.token);

  const reuse = await verify(code);
  assert.equal(reuse.status, 400);
  assert.equal(reuse.body.error.code, 'INVALID_VERIFICATION_CODE');
});

test('TC-04: wrong, expired and reused codes give 400; unknown email gives 404', { skip }, async () => {
  const code = await registerC();

  const wrong = await verify(wrongCode(code));
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'INVALID_VERIFICATION_CODE');
  assert.ok(wrong.body.error.fields.code);

  await ageCodes(15 * 60 + 1);
  const expired = await verify(code);
  assert.equal(expired.status, 400);
  assert.equal(expired.body.error.code, 'INVALID_VERIFICATION_CODE');

  const unknown = await verify('123456', 'nobody@khi.iba.edu.pk');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'USER_NOT_FOUND');

  const { rows } = await pool.query('SELECT email_verified FROM users');
  assert.equal(rows[0].email_verified, false);
});

test('code is still accepted just before the 15-minute expiry', { skip }, async () => {
  const code = await registerC();
  await ageCodes(15 * 60 - 5);
  assert.equal((await verify(code)).status, 200);
});

test('validation: bad email or code format returns per-field errors', { skip }, async () => {
  const res = await post('/verify-email', { email: 'x@gmail.com', code: '12ab' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['code', 'email']);

  const numeric = await post('/verify-email', { email: C.email, code: 123456 });
  assert.equal(numeric.status, 400);
  assert.deepEqual(Object.keys(numeric.body.error.fields), ['code']);

  const r = await post('/resend-verification', { email: 'x@gmail.com' });
  assert.equal(r.status, 400);
  assert.deepEqual(Object.keys(r.body.error.fields), ['email']);
});

test('lockout: the code dies after 5 wrong guesses, even the correct one is then refused', { skip }, async () => {
  const code = await registerC();
  for (let i = 1; i <= 4; i++) {
    const res = await verify(wrongCode(code));
    assert.equal(res.body.error.message, 'Incorrect, expired or used verification code.', `attempt ${i}`);
  }
  const fifth = await verify(wrongCode(code));
  assert.equal(fifth.status, 400);
  assert.equal(fifth.body.error.message, 'Too many incorrect attempts. Request a new code.');

  const correct = await verify(code);
  assert.equal(correct.status, 400);
  assert.equal(correct.body.error.message, 'Too many incorrect attempts. Request a new code.');

  await ageCodes(61);
  assert.equal((await resend()).status, 200);
  assert.equal((await verify(lastCode())).status, 200, 'a fresh code works after lockout');
});

test('lockout counter does not carry over to a new code', { skip }, async () => {
  const code = await registerC();
  for (let i = 0; i < 4; i++) await verify(wrongCode(code));
  await ageCodes(61);
  await resend();
  const fresh = lastCode();
  for (let i = 0; i < 4; i++) await verify(wrongCode(fresh));
  assert.equal((await verify(fresh)).status, 200);
});

test('TC-05: resend replaces the code; old code fails, new code works; verified account gets 422', { skip }, async () => {
  const oldCode = await registerC();
  await ageCodes(61);

  const r = await resend();
  assert.equal(r.status, 200);
  assert.equal(r.body.data.verificationCodeSent, true);
  assert.equal(sent.length, 2);
  const newCode = lastCode();

  if (newCode !== oldCode) {
    const old = await verify(oldCode);
    assert.equal(old.status, 400);
    assert.equal(old.body.error.code, 'INVALID_VERIFICATION_CODE');
  }

  assert.equal((await verify(newCode)).status, 200);

  const again = await resend();
  assert.equal(again.status, 422);
  assert.equal(again.body.error.code, 'INVALID_STATUS_TRANSITION');
});

test('resend cooldown: 429 with Retry-After inside 60 seconds of the last code', { skip }, async () => {
  await registerC();
  const res = await resend();
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
  const wait = Number(res.headers.get('retry-after'));
  assert.ok(wait > 55 && wait <= 60, `Retry-After was ${wait}`);
  assert.equal(sent.length, 1);

  await ageCodes(45);
  const later = await resend();
  assert.equal(later.status, 429);
  assert.ok(Number(later.headers.get('retry-after')) <= 15);
});

test('resend for an unknown email gives 404', { skip }, async () => {
  const res = await resend('nobody@khi.iba.edu.pk');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'USER_NOT_FOUND');
});

test('resend email failure returns 503 and leaves the previous code valid', { skip }, async () => {
  const code = await registerC();
  await ageCodes(61);
  emailShouldFail = true;
  const res = await resend();
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'EMAIL_PROVIDER_UNAVAILABLE');
  assert.equal(await pool.query('SELECT COUNT(*)::int AS n FROM email_verification_codes').then(r => r.rows[0].n), 1);
  emailShouldFail = false;
  assert.equal((await verify(code)).status, 200);
});
