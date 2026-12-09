const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');
// Loaded lazily: the DB pool must be created after the helper sets DATABASE_URL.
const jobs = () => require('../src/services/bookingJobs');
const runBookingTransitions = (...args) => jobs().runBookingTransitions(...args);
const EXPIRED_REASON = 'Request expired before approval';

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';
const row = async id => (await ctx.pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
const events = async id => (await ctx.pool.query('SELECT type, status, reason, performed_by FROM booking_events WHERE booking_id=$1 ORDER BY created_at', [id])).rows;
const notes = async id => (await ctx.pool.query('SELECT type, user_id FROM notifications WHERE booking_id=$1', [id])).rows;

test('TC-31: expired Pending -> Rejected, finished Approved -> Completed, future untouched, rerun changes nothing', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const room = { studentId: a.id, roomId: 'room_01', date: TODAY };
  const expiredPending = await ctx.insertBooking({ ...room, start: '10:00', end: '11:00', status: 'Pending' });
  const startingNow = await ctx.insertBooking({ ...room, roomId: 'room_02', start: '12:00', end: '13:00', status: 'Pending' });
  const finished = await ctx.insertBooking({ ...room, start: '09:00', end: '10:00', status: 'Approved' });
  const inProgress = await ctx.insertBooking({ ...room, start: '11:00', end: '13:00', status: 'Approved' });
  const futurePending = await ctx.insertBooking({ ...room, start: '14:00', end: '15:00', status: 'Pending' });
  const futureApproved = await ctx.insertBooking({ ...room, start: '15:00', end: '16:00', status: 'Approved' });
  const cancelled = await ctx.insertBooking({ ...room, start: '09:00', end: '10:00', status: 'Cancelled' });

  ctx.setKarachiNow(TODAY, '12:00');
  assert.deepEqual(await runBookingTransitions(), { expired: 2, completed: 1, reminders: 0 });

  const exp = await row(expiredPending);
  assert.equal(exp.status, 'Rejected');
  assert.equal(exp.review_reason, EXPIRED_REASON);
  assert.equal(exp.reviewed_by, null, 'no admin reviewed it');
  assert.deepEqual(await events(expiredPending), [{ type: 'BOOKING_REJECTED', status: 'Rejected', reason: EXPIRED_REASON, performed_by: null }]);
  assert.deepEqual(await notes(expiredPending), [{ type: 'BOOKING_REJECTED', user_id: a.id }]);
  assert.equal((await row(startingNow)).status, 'Rejected', 'a request whose start is exactly now has expired');

  assert.equal((await row(finished)).status, 'Completed');
  assert.deepEqual((await events(finished)).map(e => e.type), ['BOOKING_COMPLETED']);
  assert.deepEqual(await notes(finished), [], 'completion is history only');

  for (const id of [inProgress, futurePending, futureApproved]) assert.deepEqual(await events(id), [], 'future/in-progress untouched');
  assert.equal((await row(inProgress)).status, 'Approved');
  assert.equal((await row(futurePending)).status, 'Pending');
  assert.equal((await row(cancelled)).status, 'Cancelled');

  assert.deepEqual(ctx.bookingEmails.map(e => [e.to, e.type]), [[a.email, 'BOOKING_REJECTED'], [a.email, 'BOOKING_REJECTED']], 'emails for expiry only, none for completion');

  assert.deepEqual(await runBookingTransitions(), { expired: 0, completed: 0, reminders: 0 }, 'rerun is a no-op');
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM booking_events')).rows[0].count), 3);
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM notifications')).rows[0].count), 2);
  assert.equal(ctx.bookingEmails.length, 2);

  ctx.setKarachiNow(TODAY, '16:00');
  assert.deepEqual(await runBookingTransitions(), { expired: 1, completed: 2, reminders: 0 }, 'later run picks up the rest');
});

test('job uses Karachi time: 23:30 UTC on the 4th is already 04:30 on the 5th in Karachi', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const id = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '01:00', end: '02:00', status: 'Approved' });
  ctx.clock.setNow('2026-10-04T23:30:00Z');
  assert.deepEqual(await runBookingTransitions(), { expired: 0, completed: 1, reminders: 0 });
  assert.equal((await row(id)).status, 'Completed');
});

test('expired requests show up in the student\'s list and history as Rejected with the reason', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const id = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '10:00', end: '11:00' });
  ctx.setKarachiNow(TODAY, '10:15');
  await runBookingTransitions();
  const token = await ctx.login(a.email);
  const list = await ctx.request('GET', '/bookings', { token });
  assert.equal(list.body.data[0].status, 'Rejected');
  assert.equal(list.body.data[0].reviewReason, EXPIRED_REASON);
  const history = await ctx.request('GET', `/bookings/${id}/history`, { token });
  assert.deepEqual(history.body.data.map(e => e.type), ['BOOKING_REJECTED']);
});

test('two job runs at the same moment do not double-record (room-row lock)', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  for (const start of ['09:00', '10:00', '11:00']) {
    await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start, end: `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}:00` });
  }
  ctx.setKarachiNow(TODAY, '12:00');
  const results = await Promise.all([runBookingTransitions(), runBookingTransitions()]);
  assert.equal(results[0].expired + results[1].expired, 3);
  assert.equal(Number((await ctx.pool.query('SELECT COUNT(*) FROM booking_events')).rows[0].count), 3);
  assert.equal(ctx.bookingEmails.length, 3);
});
