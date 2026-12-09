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

const valid = { name: 'Ali Khan', email: 'ali.khan@khi.iba.edu.pk', erp: '30001', password: 'Str0ngPass1' };
const register = body => fetch(`${base}/register`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then(async r => ({ status: r.status, body: await r.json() }));
const count = async table => Number((await pool.query(`SELECT COUNT(*) FROM ${table}`)).rows[0].count);

test('AC1: rejects invalid email, ERP and password with 400 and saves nothing', { skip }, async () => {
  const cases = [
    [{ email: 'ali@gmail.com' }, 'email'],
    [{ email: 'ali@fakekhi.iba.edu.pk' }, 'email'],
    [{ email: '@khi.iba.edu.pk' }, 'email'],
    [{ erp: '3000' }, 'erp'],
    [{ erp: '300011' }, 'erp'],
    [{ erp: '3000a' }, 'erp'],
    [{ erp: 30001 }, 'erp'],
    [{ password: 'Short1A' }, 'password'],
    [{ password: 'A1' + 'a'.repeat(63) }, 'password'],
    [{ password: 'alllower123' }, 'password'],
    [{ password: 'ALLUPPER123' }, 'password'],
    [{ password: 'NoDigitsHere' }, 'password'],
    [{ name: 'A' }, 'name'],
    [{ name: undefined }, 'name']
  ];
  for (const [override, field] of cases) {
    const res = await register({ ...valid, ...override });
    assert.equal(res.status, 400, JSON.stringify(override));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(Object.keys(res.body.error.fields), [field], JSON.stringify(override));
  }
  assert.equal(await count('users'), 0);
  assert.equal(sent.length, 0);
});

test('AC1: reports every invalid field at once', { skip }, async () => {
  const res = await register({ name: '', email: 'x@gmail.com', erp: '1', password: 'weak' });
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['email', 'erp', 'name', 'password']);
});

test('AC1: accepts boundary passwords (8 and 64 chars) and ERP with leading zero', { skip }, async () => {
  assert.equal((await register({ ...valid, password: 'Abcdefg1' })).status, 201);
  assert.equal((await register({ ...valid, email: 'b@khi.iba.edu.pk', erp: '00001', password: 'A1' + 'a'.repeat(62) })).status, 201);
});

test('AC2: valid registration creates an unverified student and sends a 6-digit code expiring in 15 minutes', { skip }, async () => {
  const res = await register(valid);
  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.role, 'Student');
  assert.equal(res.body.data.emailVerified, false);
  assert.equal(res.body.data.email, valid.email);
  assert.equal(res.body.data.password_hash, undefined);

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, valid.email);
  assert.match(sent[0].code, /^\d{6}$/);

  const { rows } = await pool.query(
    `SELECT EXTRACT(EPOCH FROM (expires_at - created_at)) AS ttl, consumed_at FROM email_verification_codes`
  );
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].ttl), 900);
  assert.equal(rows[0].consumed_at, null);
});

test('AC2: email is normalised (trimmed, lowercased)', { skip }, async () => {
  const res = await register({ ...valid, email: '  Ali.Khan@KHI.IBA.EDU.PK ' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.email, valid.email);
});

test('AC3: duplicate email returns 409 EMAIL_ALREADY_REGISTERED and saves nothing', { skip }, async () => {
  await register(valid);
  const res = await register({ ...valid, email: 'ALI.KHAN@khi.iba.edu.pk', erp: '30002' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'EMAIL_ALREADY_REGISTERED');
  assert.ok(res.body.error.fields.email);
  assert.equal(await count('users'), 1);
  assert.equal(await count('email_verification_codes'), 1);
  assert.equal(sent.length, 1);
});

test('AC3: duplicate ERP returns 409 ERP_ALREADY_REGISTERED and saves nothing', { skip }, async () => {
  await register(valid);
  const res = await register({ ...valid, email: 'other@khi.iba.edu.pk' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'ERP_ALREADY_REGISTERED');
  assert.ok(res.body.error.fields.erp);
  assert.equal(await count('users'), 1);
  assert.equal(sent.length, 1);
});

test('AC4: password and code are stored only as hashes', { skip }, async () => {
  await register(valid);
  const user = (await pool.query('SELECT id, password_hash FROM users')).rows[0];
  assert.notEqual(user.password_hash, valid.password);
  assert.match(user.password_hash, /^\$2[aby]\$12\$/);

  const { codeDigest } = require('../src/services/verification');
  const code = (await pool.query('SELECT code_hash FROM email_verification_codes')).rows[0].code_hash;
  assert.notEqual(code, sent[0].code);
  assert.equal(code, codeDigest(user.id, sent[0].code));

  const dump = JSON.stringify((await pool.query('SELECT * FROM users, email_verification_codes')).rows);
  assert.ok(!dump.includes(valid.password));
  assert.ok(!dump.includes(`"${sent[0].code}"`));
});

test('AC5: if the email cannot be sent, returns 503 and no account is saved', { skip }, async () => {
  emailShouldFail = true;
  const res = await register(valid);
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'EMAIL_PROVIDER_UNAVAILABLE');
  assert.equal(await count('users'), 0);
  assert.equal(await count('email_verification_codes'), 0);

  emailShouldFail = false;
  assert.equal((await register(valid)).status, 201, 'same email/ERP can register once mail works');
});

test('malformed JSON returns 400 VALIDATION_ERROR', { skip }, async () => {
  const r = await fetch(`${base}/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error.code, 'VALIDATION_ERROR');
});
