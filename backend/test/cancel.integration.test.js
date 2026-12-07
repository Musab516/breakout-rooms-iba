const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';

async function setup() {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const b = await ctx.createUser({ name: 'Student B', email: 'b@khi.iba.edu.pk', erp: '30002' });
  const a1 = await ctx.createUser({ role: 'Admin', name: 'Admin A1', email: 'a1@iba.edu.pk' });
  return { a, b, a1, tokenA: await ctx.login(a.email), tokenB: await ctx.login(b.email), admin: await ctx.login(a1.email) };
}
const cancel = (id, token, body) => ctx.request('PUT', `/bookings/${id}/cancel`, { token, body });
const bookingRow = async id => (await ctx.pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
const at = (start, end, extra) => ({ roomId: 'room_01', date: TODAY, start, end, ...extra });

test('TC-19: student cancellation, 1-hour cutoff, final states and unknown ids', { skip }, async () => {
  const { a, tokenA } = await setup();
  const pending = await ctx.insertBooking({ ...at('16:00', '17:00'), studentId: a.id, date: '2026-10-08' });
  const farApproved = await ctx.insertBooking({ ...at('10:00', '11:00'), studentId: a.id, date: '2026-10-09', status: 'Approved' });
  const soon = await ctx.insertBooking({ ...at('14:00', '15:00'), studentId: a.id, status: 'Approved' });
  const rejected = await ctx.insertBooking({ ...at('16:00', '17:00'), studentId: a.id, date: '2026-10-10', status: 'Rejected' });

  ctx.setKarachiNow(TODAY, '10:00');
  for (const id of [pending, farApproved]) {
    const res = await cancel(id, tokenA);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'Cancelled');
    assert.equal(res.body.data.reviewedBy, null, 'student cancellation is not an admin review');
    const history = await ctx.request('GET', `/bookings/${id}/history`, { token: tokenA });
    assert.deepEqual(history.body.data.map(e => [e.type, e.status, e.performedBy]), [['BOOKING_CANCELLED', 'Cancelled', a.id]]);
  }
  assert.equal(Number((await ctx.pool.query(`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND type='BOOKING_CANCELLED'`, [a.id])).rows[0].count), 2);
  assert.deepEqual(ctx.bookingEmails.map(e => e.type), ['BOOKING_CANCELLED', 'BOOKING_CANCELLED']);

  ctx.clock.setNow('2026-10-05T12:59:00+05:00');
  const ok61 = await cancel(soon, tokenA);
  assert.equal(ok61.status, 200, '61 minutes before start is allowed');

  const soon2 = await ctx.insertBooking({ ...at('15:00', '16:00'), studentId: a.id, status: 'Approved' });
  ctx.clock.setNow('2026-10-05T14:01:00+05:00');
  const late = await cancel(soon2, tokenA);
  assert.equal(late.status, 422, '59 minutes before start is too late');
  assert.equal(late.body.error.code, 'CANCELLATION_CUTOFF_PASSED');
  assert.equal((await bookingRow(soon2)).status, 'Approved');

  const final = await cancel(rejected, tokenA);
  assert.equal(final.status, 422);
  assert.equal(final.body.error.code, 'INVALID_STATUS_TRANSITION');
  assert.equal((await cancel(pending, tokenA)).body.error.code, 'INVALID_STATUS_TRANSITION', 'cannot cancel twice');

  const unknown = await cancel('bk_does_not_exist', tokenA);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'BOOKING_NOT_FOUND');
});

test('exactly 60 minutes before start is still allowed', { skip }, async () => {
  const { a, tokenA } = await setup();
  const id = await ctx.insertBooking({ ...at('14:00', '15:00'), studentId: a.id, status: 'Approved' });
  ctx.setKarachiNow(TODAY, '13:00');
  assert.equal((await cancel(id, tokenA)).status, 200);
});

test('students cannot cancel another student\'s booking', { skip }, async () => {
  const { a, tokenB } = await setup();
  const id = await ctx.insertBooking({ ...at('16:00', '17:00'), studentId: a.id, date: '2026-10-08' });
  ctx.setKarachiNow(TODAY, '10:00');
  const res = await cancel(id, tokenB);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'NOT_RESOURCE_OWNER');
  assert.equal((await bookingRow(id)).status, 'Pending');
});

test('TC-20: admin cancels 30 minutes before start but must give a reason', { skip }, async () => {
  const { a, a1, admin } = await setup();
  const id = await ctx.insertBooking({ ...at('14:00', '15:00'), studentId: a.id, status: 'Approved' });
  ctx.setKarachiNow(TODAY, '13:30');

  for (const body of [undefined, {}, { reason: '   ' }]) {
    const res = await cancel(id, admin, body);
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.fields.reason);
  }
  assert.equal((await cancel(id, admin, { reason: 'x'.repeat(301) })).status, 400);

  const res = await cancel(id, admin, { reason: 'Room closed for maintenance.' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'Cancelled');
  assert.equal(res.body.data.reviewReason, 'Room closed for maintenance.');
  assert.equal(res.body.data.reviewedBy, a1.id);
  assert.equal(res.body.data.reviewedAt, '2026-10-05T13:30:00+05:00');

  const row = await bookingRow(id);
  assert.equal(row.reviewed_by, a1.id);
  const note = (await ctx.pool.query('SELECT * FROM notifications WHERE booking_id=$1', [id])).rows[0];
  assert.equal(note.user_id, a.id, 'the student is notified');
  assert.match(note.message, /cancelled by an admin\. Reason: Room closed for maintenance\./);
  assert.deepEqual(ctx.bookingEmails.map(e => [e.to, e.type]), [[a.email, 'BOOKING_CANCELLED']]);
});

test('admin cannot cancel a booking that has already started', { skip }, async () => {
  const { a, admin } = await setup();
  const id = await ctx.insertBooking({ ...at('10:00', '12:00'), studentId: a.id, status: 'Approved' });
  ctx.setKarachiNow(TODAY, '11:00');
  const res = await cancel(id, admin, { reason: 'Too late' });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, 'INVALID_STATUS_TRANSITION');
});

test('a failed email never undoes the cancellation (BR12)', { skip }, async () => {
  const { a, tokenA } = await setup();
  const id = await ctx.insertBooking({ ...at('16:00', '17:00'), studentId: a.id, date: '2026-10-08' });
  ctx.setKarachiNow(TODAY, '10:00');
  ctx.emailShouldFail = true;
  const res = await cancel(id, tokenA);
  assert.equal(res.status, 200);
  assert.equal((await bookingRow(id)).status, 'Cancelled');
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM booking_events WHERE booking_id=$1', [id])).rows[0].count), 1);
});
