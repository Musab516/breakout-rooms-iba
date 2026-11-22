const test = require('node:test');
const assert = require('node:assert/strict');
const { requireRole } = require('../src/middleware/auth');
const { toKarachiIso } = require('../src/utils/time');

function run(middleware, user) {
  let nextCalled = false;
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  middleware({ user }, res, () => { nextCalled = true; });
  return { nextCalled, res };
}

test('requireRole lets the listed role through', () => {
  assert.equal(run(requireRole('Admin'), { role: 'Admin' }).nextCalled, true);
  assert.equal(run(requireRole('Student', 'Admin'), { role: 'Student' }).nextCalled, true);
});

test('requireRole blocks other roles and missing users with 403 FORBIDDEN_ROLE', () => {
  for (const user of [{ role: 'Student' }, undefined, {}]) {
    const { nextCalled, res } = run(requireRole('Admin'), user);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN_ROLE');
  }
});

test('timestamps are returned in Asia/Karachi (+05:00)', () => {
  assert.equal(toKarachiIso('2026-10-06T09:30:00Z'), '2026-10-06T14:30:00+05:00');
  assert.equal(toKarachiIso(new Date('2026-12-31T20:15:45.123Z')), '2027-01-01T01:15:45+05:00');
  assert.equal(toKarachiIso(null), null);
});
