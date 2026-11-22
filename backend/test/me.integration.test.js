const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { useIntegrationServer } = require('./helpers/integration');

const ctx = useIntegrationServer();
const { skip } = ctx;
const me = (token, headers) => ctx.request('GET', '/me', { token, headers });
const sign = (claims, opts) => jwt.sign(claims, process.env.JWT_SECRET, { algorithm: 'HS256', ...opts });

test('TC-07.1: valid token returns the full profile with a +05:00 timestamp', { skip }, async () => {
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const res = await me(await ctx.login(a.email));
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body.data).sort(), ['createdAt', 'email', 'emailVerified', 'erp', 'id', 'name', 'role']);
  assert.equal(res.body.data.id, a.id);
  assert.equal(res.body.data.erp, '30001');
  assert.equal(res.body.data.emailVerified, true);
  assert.match(res.body.data.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:00$/);
  assert.equal(res.body.data.password_hash, undefined);
});

test('TC-07.2: no token or a non-Bearer header gives 401 TOKEN_MISSING', { skip }, async () => {
  for (const headers of [{}, { Authorization: 'Basic abc' }, { Authorization: 'Bearer' }]) {
    const res = await me(undefined, headers);
    assert.equal(res.status, 401, JSON.stringify(headers));
    assert.equal(res.body.error.code, 'TOKEN_MISSING');
  }
});

test('TC-07.3: tampered, wrongly signed or unsigned tokens give 401 INVALID_TOKEN', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const good = await ctx.login(a.email);
  const [h, , s] = good.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: a.id, role: 'Admin', exp: 9999999999 })).toString('base64url');
  const tokens = [
    `${h}.${forgedPayload}.${s}`,
    jwt.sign({ sub: a.id, role: 'Student' }, 'some-other-secret-that-is-long-enough-123', { expiresIn: 3600 }),
    `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: a.id })).toString('base64url')}.`,
    'not.a.jwt'
  ];
  for (const token of tokens) {
    const res = await me(token);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'INVALID_TOKEN');
  }
});

test('TC-07.4: expired token gives 401 TOKEN_EXPIRED', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const past = Math.floor(Date.now() / 1000) - 7200;
  const res = await me(sign({ sub: a.id, role: 'Student', iat: past, exp: past + 3600 }));
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
});

test('token for a deleted account gives 401 INVALID_TOKEN', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const token = await ctx.login(a.email);
  await ctx.pool.query('DELETE FROM users WHERE id=$1', [a.id]);
  const res = await me(token);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
});

test('the role comes from the database, not the token claim', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const res = await me(sign({ sub: a.id, role: 'Admin' }, { expiresIn: 3600 }));
  assert.equal(res.status, 200);
  assert.equal(res.body.data.role, 'Student');
});
