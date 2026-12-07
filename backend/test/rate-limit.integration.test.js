const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');

const ctx = useIntegrationServer({ rateLimit: 100 });
const { skip } = ctx;

// The limiter keeps its counters in memory for this test process, so the order of these tests matters.
test('TC-32.3: the 101st request in a minute with one token gets 429 RATE_LIMITED in the JSON envelope', { skip }, async () => {
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const b = await ctx.createUser({ email: 'b@khi.iba.edu.pk', erp: '30002' });
  const tokenA = await ctx.login(a.email);
  const tokenB = await ctx.login(b.email);

  for (let i = 1; i <= 100; i++) {
    const res = await ctx.request('GET', '/me', { token: tokenA });
    assert.equal(res.status, 200, `request ${i}`);
  }
  const blocked = await ctx.request('GET', '/me', { token: tokenA });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('content-type').split(';')[0], 'application/json');
  assert.deepEqual(blocked.body, { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute and try again.' } });
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);

  const other = await ctx.request('GET', '/me', { token: tokenB });
  assert.equal(other.status, 200, 'a different signed-in user has their own limit');
});

test('public auth routes are limited per IP', { skip }, async () => {
  let res;
  for (let i = 0; i < 100; i++) res = await ctx.request('POST', '/login', { body: { email: 'x@khi.iba.edu.pk', password: 'Str0ngPass1' } });
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
});
