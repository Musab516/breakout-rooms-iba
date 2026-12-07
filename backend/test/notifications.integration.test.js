const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const D = '2026-10-12';

// Student A gets submitted, approved, rejected and cancelled notifications through the real API.
async function setup() {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const b = await ctx.createUser({ name: 'Student B', email: 'b@khi.iba.edu.pk', erp: '30002' });
  await ctx.createUser({ role: 'Admin', name: 'Admin A1', email: 'a1@iba.edu.pk' });
  ctx.setKarachiNow('2026-10-05', '10:30');
  const tokenA = await ctx.login(a.email);
  const tokenB = await ctx.login(b.email);
  const admin = await ctx.login('a1@iba.edu.pk');
  const submit = (token, startTime, endTime) => ctx.request('POST', '/bookings', {
    token, body: { roomId: 'room_01', date: D, startTime, endTime, purpose: 'Study group' }
  }).then(r => r.body.data.id);

  const b1 = await submit(tokenA, '10:00', '11:00');
  await ctx.request('PUT', `/bookings/${b1}/approve`, { token: admin });
  const b2 = await submit(tokenA, '12:00', '13:00');
  await ctx.request('PUT', `/bookings/${b2}/reject`, { token: admin, body: { reason: 'Exam' } });
  const b3 = await submit(tokenA, '14:00', '15:00');
  await ctx.request('PUT', `/bookings/${b3}/cancel`, { token: tokenA });
  const bOwn = await submit(tokenB, '16:00', '17:00');
  return { a, b, tokenA, tokenB, admin, b1, bOwn };
}
const list = (token, qs = '') => ctx.request('GET', `/notifications${qs}`, { token });

test('TC-28A: own notifications, newest first, paginated', { skip }, async () => {
  const { a, tokenA, b1 } = await setup();
  const res = await list(tokenA);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(n => n.type), [
    'BOOKING_CANCELLED', 'BOOKING_SUBMITTED', 'BOOKING_REJECTED', 'BOOKING_SUBMITTED', 'BOOKING_APPROVED', 'BOOKING_SUBMITTED'
  ]);
  assert.deepEqual(res.body.pagination, { total: 6, page: 1, limit: 20, totalPages: 1 });
  const approved = res.body.data.find(n => n.type === 'BOOKING_APPROVED');
  assert.deepEqual(Object.keys(approved).sort(), ['bookingId', 'createdAt', 'id', 'message', 'read', 'type']);
  assert.equal(approved.bookingId, b1);
  assert.equal(approved.read, false);
  assert.match(approved.createdAt, /\+05:00$/);
  const owners = await ctx.pool.query('SELECT DISTINCT user_id FROM notifications WHERE id = ANY($1)', [res.body.data.map(n => n.id)]);
  assert.deepEqual(owners.rows.map(r => r.user_id), [a.id]);

  const page2 = await list(tokenA, '?limit=4&page=2');
  assert.equal(page2.body.data.length, 2);
  assert.deepEqual(page2.body.pagination, { total: 6, page: 2, limit: 4, totalPages: 2 });
});

test('TC-28B/C: mark read saves to the database; unreadOnly returns only unread', { skip }, async () => {
  const { tokenA } = await setup();
  const [first, second] = (await list(tokenA)).body.data;
  const res = await ctx.request('PUT', `/notifications/${first.id}/read`, { token: tokenA });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { id: first.id, read: true });
  assert.equal((await ctx.pool.query('SELECT read FROM notifications WHERE id=$1', [first.id])).rows[0].read, true);
  assert.equal((await ctx.request('PUT', `/notifications/${first.id}/read`, { token: tokenA })).status, 200, 'marking again is harmless');

  const unread = await list(tokenA, '?unreadOnly=true');
  assert.equal(unread.body.pagination.total, 5);
  assert.ok(unread.body.data.every(n => !n.read));
  assert.ok(!unread.body.data.some(n => n.id === first.id));
  assert.ok(unread.body.data.some(n => n.id === second.id));
  assert.equal((await list(tokenA, '?unreadOnly=false')).body.pagination.total, 6);
  assert.equal((await list(tokenA, '?unreadOnly=yes')).status, 400);
});

test('TC-28D: cannot mark another user\'s notification; unknown id is 404', { skip }, async () => {
  const { tokenA, tokenB } = await setup();
  const theirs = (await list(tokenB)).body.data[0];
  const res = await ctx.request('PUT', `/notifications/${theirs.id}/read`, { token: tokenA });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'NOT_RESOURCE_OWNER');
  assert.equal((await ctx.pool.query('SELECT read FROM notifications WHERE id=$1', [theirs.id])).rows[0].read, false);
  const missing = await ctx.request('PUT', '/notifications/ntf_missing/read', { token: tokenA });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOTIFICATION_NOT_FOUND');
});

test('TC-28E/F/G: history in time order for the owner and admins, 403 for other students', { skip }, async () => {
  const { a, tokenA, tokenB, admin, b1 } = await setup();
  const own = await ctx.request('GET', `/bookings/${b1}/history`, { token: tokenA });
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.data.map(e => e.type), ['BOOKING_SUBMITTED', 'BOOKING_APPROVED']);
  assert.equal(own.body.data[0].performedBy, a.id);
  assert.match(own.body.data[1].performedBy, /^adm_/);

  const other = await ctx.request('GET', `/bookings/${b1}/history`, { token: tokenB });
  assert.equal(other.status, 403);
  assert.equal(other.body.error.code, 'NOT_RESOURCE_OWNER');
  assert.equal(other.body.data, undefined, 'no history disclosed');

  const asAdmin = await ctx.request('GET', `/bookings/${b1}/history`, { token: admin });
  assert.equal(asAdmin.status, 200);
  assert.deepEqual(asAdmin.body.data, own.body.data);
});

test('admins have no booking notifications (D4 12: they use the queue instead)', { skip }, async () => {
  const { admin } = await setup();
  const res = await list(admin);
  assert.equal(res.status, 200);
  assert.equal(res.body.pagination.total, 0);
});
