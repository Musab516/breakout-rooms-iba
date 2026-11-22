const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { useIntegrationServer } = require('./helpers/integration');

const ctx = useIntegrationServer();
const { skip } = ctx;
const login = body => ctx.request('POST', '/login', { body });

test('TC-06.1: verified student gets a 1-hour Bearer token with the Student role', { skip }, async () => {
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const res = await login({ email: a.email, password: a.password });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.tokenType, 'Bearer');
  assert.equal(res.body.data.expiresIn, 3600);
  assert.deepEqual(res.body.data.user, { id: a.id, name: 'Student A', role: 'Student' });

  const claims = jwt.verify(res.body.data.token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  assert.equal(claims.sub, a.id);
  assert.equal(claims.role, 'Student');
  assert.equal(claims.exp - claims.iat, 3600);
});

test('TC-06.3: unverified student gets 403 EMAIL_NOT_VERIFIED and no token', { skip }, async () => {
  const c = await ctx.createUser({ email: 'c@khi.iba.edu.pk', erp: '30003', verified: false });
  const res = await login({ email: c.email, password: c.password });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(res.body.data, undefined);
});

test('TC-06.4: wrong password and unknown email both give the same 401', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const wrong = await login({ email: a.email, password: 'Wr0ngPassword' });
  const unknown = await login({ email: 'ghost@khi.iba.edu.pk', password: 'Str0ngPass1' });
  for (const res of [wrong, unknown]) {
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(res.body.error.message, 'Email or password is incorrect.');
  }
});

test('unverified student with the wrong password gets 401, not 403 (no status leak)', { skip }, async () => {
  const c = await ctx.createUser({ email: 'c@khi.iba.edu.pk', erp: '30003', verified: false });
  const res = await login({ email: c.email, password: 'Wr0ngPassword' });
  assert.equal(res.status, 401);
});

test('email is matched case-insensitively and trimmed', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  assert.equal((await login({ email: '  A@KHI.iba.edu.pk ', password: a.password })).status, 200);
});

test('validation: missing or malformed fields give 400 with per-field errors', { skip }, async () => {
  const cases = [
    [{}, ['email', 'password']],
    [{ email: 'not-an-email', password: 'Str0ngPass1' }, ['email']],
    [{ email: 'a@khi.iba.edu.pk', password: 'short' }, ['password']],
    [{ email: 'a@khi.iba.edu.pk', password: 'A1' + 'a'.repeat(63) }, ['password']],
    [{ email: 'a@khi.iba.edu.pk', password: 12345678 }, ['password']]
  ];
  for (const [body, fields] of cases) {
    const res = await login(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), fields);
  }
});

test('full flow: register, verify, then log in', { skip }, async () => {
  const reg = await ctx.request('POST', '/register', { body: { name: 'New Student', email: 'new@khi.iba.edu.pk', erp: '30009', password: 'Str0ngPass1' } });
  assert.equal(reg.status, 201);
  assert.equal((await login({ email: 'new@khi.iba.edu.pk', password: 'Str0ngPass1' })).status, 403);
  const code = ctx.sent[0].code;
  assert.equal((await ctx.request('POST', '/verify-email', { body: { email: 'new@khi.iba.edu.pk', code } })).status, 200);
  assert.equal((await login({ email: 'new@khi.iba.edu.pk', password: 'Str0ngPass1' })).status, 200);
});
