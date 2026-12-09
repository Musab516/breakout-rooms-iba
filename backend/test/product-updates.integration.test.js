const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');
// Loaded lazily: the DB pool must be created after the helper sets DATABASE_URL.
const runReminders = (...args) => require('../src/services/bookingJobs').runBookingReminders(...args);

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';
const TOMORROW = '2026-10-06';
const reminderNotes = async id => (await ctx.pool.query("SELECT user_id FROM notifications WHERE booking_id=$1 AND type='BOOKING_REMINDER'", [id])).rows;
const outbox = async id => (await ctx.pool.query('SELECT email_sent_at, email_attempts, last_email_error FROM booking_reminders WHERE booking_id=$1', [id])).rows[0];

async function studentWithBooking(extra = {}) {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const id = await ctx.insertBooking({
    studentId: a.id, roomId: 'room_01', date: TOMORROW, start: '10:00', end: '11:00',
    status: 'Approved', reviewedAt: '2026-10-01T12:00:00+05:00', ...extra
  });
  return { a, id };
}

test('reminder: one in-app note and one email within a day of the start, never repeated', { skip }, async () => {
  const { a, id } = await studentWithBooking();

  ctx.setKarachiNow(TODAY, '09:00');
  assert.equal(await runReminders(), 0, '25 hours ahead is too early');

  ctx.setKarachiNow(TODAY, '11:00');
  assert.equal(await runReminders(), 1);
  assert.deepEqual(await reminderNotes(id), [{ user_id: a.id }]);
  assert.deepEqual(ctx.bookingEmails.map(e => [e.to, e.type]), [[a.email, 'BOOKING_REMINDER']]);
  assert.match(ctx.bookingEmails[0].details.message, /Breakout Room 1/);
  assert.ok((await outbox(id)).email_sent_at);

  ctx.setKarachiNow(TODAY, '18:00');
  assert.equal(await runReminders(), 0, 'rerun sends nothing');
  assert.equal((await reminderNotes(id)).length, 1);
  assert.equal(ctx.bookingEmails.length, 1);
});

test('reminder: skipped when the booking was approved inside the last day (approval email covers it)', { skip }, async () => {
  const { id } = await studentWithBooking({ reviewedAt: '2026-10-05T15:00:00+05:00' });
  ctx.setKarachiNow(TODAY, '15:05');
  assert.equal(await runReminders(), 0);
  assert.deepEqual(await reminderNotes(id), []);
  assert.equal(ctx.bookingEmails.length, 0);
});

test('reminder: only Approved bookings that have not started', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const base = { studentId: a.id, roomId: 'room_01', reviewedAt: '2026-10-01T12:00:00+05:00' };
  await ctx.insertBooking({ ...base, date: TOMORROW, start: '10:00', end: '11:00', status: 'Pending' });
  await ctx.insertBooking({ ...base, date: TOMORROW, start: '12:00', end: '13:00', status: 'Cancelled' });
  await ctx.insertBooking({ ...base, date: TODAY, start: '09:00', end: '10:00', status: 'Approved' });
  ctx.setKarachiNow(TODAY, '11:00');
  assert.equal(await runReminders(), 0);
});

test('reminder: a failed email keeps the in-app note, retries up to 3 times, then stops', { skip }, async () => {
  const { id } = await studentWithBooking();
  ctx.emailShouldFail = true;
  for (const time of ['11:00', '11:10', '11:20', '11:30']) {
    ctx.setKarachiNow(TODAY, time);
    await runReminders();
  }
  const row = await outbox(id);
  assert.equal(row.email_attempts, 3);
  assert.equal(row.email_sent_at, null);
  assert.match(row.last_email_error, /mock mail failure/);
  assert.equal((await reminderNotes(id)).length, 1, 'in-app reminder is created once');
});

test('room list by date: free hours per room, availableOnly, facility filter and validation', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const token = await ctx.login(a.email);
  ctx.setKarachiNow(TODAY, '08:00');
  await ctx.createBlock('room_02', TOMORROW, '09:00', '17:00');
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TOMORROW, start: '10:00', end: '12:00', status: 'Approved' });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TOMORROW, start: '14:00', end: '15:00', status: 'Pending' });

  const res = await ctx.request('GET', `/rooms?date=${TOMORROW}`, { token });
  assert.equal(res.status, 200);
  const byId = Object.fromEntries(res.body.data.map(r => [r.id, r]));
  assert.equal(byId.room_01.availableSlots, 9, '11 hours minus 2 approved; pending does not block');
  assert.ok(!byId.room_01.availableTimes.includes('10:00') && byId.room_01.availableTimes.includes('14:00'));
  assert.equal(byId.room_02.availableSlots, 0);

  const open = await ctx.request('GET', `/rooms?date=${TOMORROW}&availableOnly=true`, { token });
  assert.deepEqual(open.body.data.map(r => r.id), ['room_01']);
  assert.equal(open.body.pagination.total, 1);

  const screen = await ctx.request('GET', '/rooms?facility=Screen', { token });
  assert.deepEqual(screen.body.data.map(r => r.id), ['room_01']);
  assert.equal(screen.body.data[0].availableSlots, undefined, 'no availability fields without a date');

  const bad = await ctx.request('GET', '/rooms?date=2026-11-30&availableOnly=yes', { token });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['availableOnly', 'date']);
  const noDate = await ctx.request('GET', '/rooms?availableOnly=true', { token });
  assert.equal(noDate.status, 400);
});

test('facilities list: students see facilities of Active rooms only', { skip }, async () => {
  await seedRooms(ctx.pool);
  await ctx.createRoom({ name: 'Hidden', status: 'Inactive', facilities: ['Projector'] });
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const admin = await ctx.createUser({ role: 'Admin', email: 'admin@iba.edu.pk' });
  assert.deepEqual((await ctx.request('GET', '/rooms/facilities', { token: await ctx.login(a.email) })).body.data, ['Screen', 'Whiteboard']);
  assert.deepEqual((await ctx.request('GET', '/rooms/facilities', { token: await ctx.login(admin.email) })).body.data, ['Projector', 'Screen', 'Whiteboard']);
});

test('room calendar: 15 days with free-hour counts; past hours and closures excluded; window enforced', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const token = await ctx.login(a.email);
  ctx.setKarachiNow(TODAY, '18:30');
  await ctx.createBlock('room_01', TOMORROW, '09:00', '20:00');

  const res = await ctx.request('GET', '/rooms/room_01/calendar', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.days.length, 15);
  assert.equal(res.body.data.days[0].availableSlots, 1, 'only 19:00 is left today');
  assert.equal(res.body.data.days[1].availableSlots, 0, 'closed all day');
  assert.equal(res.body.data.days[2].availableSlots, 11);

  assert.equal((await ctx.request('GET', '/rooms/room_01/calendar?from=2026-10-01', { token })).status, 422);
  assert.equal((await ctx.request('GET', '/rooms/room_03/calendar', { token })).status, 404, 'inactive room is hidden from students');
});

test('admin overview: counts and the next closures; students are refused', { skip }, async () => {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ email: 'a@khi.iba.edu.pk', erp: '30001' });
  const admin = await ctx.createUser({ role: 'Admin', email: 'admin@iba.edu.pk' });
  ctx.setKarachiNow(TODAY, '12:00');
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TOMORROW, start: '10:00', end: '11:00' });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: TODAY, start: '10:00', end: '11:00' });
  await ctx.createBlock('room_02', TOMORROW, '09:00', '12:00', 'Exam');
  await ctx.createBlock('room_02', '2026-10-04', '09:00', '12:00', 'Past');

  const res = await ctx.request('GET', '/admin/overview', { token: await ctx.login(admin.email) });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.activeRooms, 2);
  assert.equal(res.body.data.pendingRequests, 1, 'a request that already started is not counted');
  assert.equal(res.body.data.upcomingClosures, 1);
  assert.equal(res.body.data.closures[0].reason, 'Exam');
  assert.equal((await ctx.request('GET', '/admin/overview', { token: await ctx.login(a.email) })).status, 403);
});

test('admin can set facilities; changes are logged and validated', { skip }, async () => {
  await seedRooms(ctx.pool);
  const admin = await ctx.createUser({ role: 'Admin', email: 'admin@iba.edu.pk' });
  const token = await ctx.login(admin.email);
  const res = await ctx.request('PUT', '/rooms/room_02', { token, body: { facilities: [' Whiteboard ', 'Screen', 'Screen'] } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.facilities, ['Whiteboard', 'Screen']);
  const log = await ctx.request('GET', '/rooms/room_02/changes', { token });
  assert.deepEqual(log.body.data[0].changes.facilities, { from: ['Whiteboard'], to: ['Whiteboard', 'Screen'] });
  assert.equal((await ctx.request('PUT', '/rooms/room_02', { token, body: { facilities: 'Screen' } })).status, 400);
});
