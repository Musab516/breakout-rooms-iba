const test = require('node:test');
const assert = require('node:assert/strict');
const { useIntegrationServer } = require('./helpers/integration');
const { seedRooms } = require('../scripts/seed-rooms');

const ctx = useIntegrationServer();
const { skip } = ctx;
const TODAY = '2026-10-05';
const D = '2026-10-12';

async function setup() {
  await seedRooms(ctx.pool);
  const a = await ctx.createUser({ name: 'Student A', email: 'a@khi.iba.edu.pk', erp: '30001' });
  const b = await ctx.createUser({ name: 'Student B', email: 'b@khi.iba.edu.pk', erp: '30002' });
  const a1 = await ctx.createUser({ role: 'Admin', name: 'Admin A1', email: 'a1@iba.edu.pk' });
  const a2 = await ctx.createUser({ role: 'Admin', name: 'Admin A2', email: 'a2@iba.edu.pk' });
  ctx.setKarachiNow(TODAY, '10:30');
  return {
    a, b, a1, a2,
    tokenA: await ctx.login(a.email), admin: await ctx.login(a1.email), admin2: await ctx.login(a2.email)
  };
}
const approve = (id, token) => ctx.request('PUT', `/bookings/${id}/approve`, { token });
const reject = (id, token, body) => ctx.request('PUT', `/bookings/${id}/reject`, { token, body });
const row = async id => (await ctx.pool.query('SELECT * FROM bookings WHERE id=$1', [id])).rows[0];
const history = async id => (await ctx.pool.query('SELECT type, status, performed_by, reason FROM booking_events WHERE booking_id=$1 ORDER BY created_at', [id])).rows;
const notes = async id => (await ctx.pool.query('SELECT type, user_id, message FROM notifications WHERE booking_id=$1', [id])).rows;
const pending = (studentId, extra) => ({ studentId, roomId: 'room_01', date: D, start: '14:00', end: '15:00', ...extra });

test('TC-21: queue shows student and ERP; approval records reviewer, history, notification and email', { skip }, async () => {
  const { a, a1, admin } = await setup();
  const id = await ctx.insertBooking(pending(a.id));

  const queue = await ctx.request('GET', '/bookings?status=Pending', { token: admin });
  assert.equal(queue.status, 200);
  assert.deepEqual(queue.body.data[0].student, { id: a.id, name: 'Student A', erp: '30001' });

  const res = await approve(id, admin);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { id, status: 'Approved', reviewedBy: a1.id, reviewedAt: '2026-10-05T10:30:00+05:00', reviewReason: null });
  assert.deepEqual(await history(id), [{ type: 'BOOKING_APPROVED', status: 'Approved', performed_by: a1.id, reason: null }]);
  const [note] = await notes(id);
  assert.equal(note.type, 'BOOKING_APPROVED');
  assert.equal(note.user_id, a.id);
  assert.match(note.message, /Breakout Room 1 on 2026-10-12, 14:00-15:00 was approved/);
  assert.deepEqual(ctx.bookingEmails.map(e => [e.to, e.type]), [[a.email, 'BOOKING_APPROVED']]);

  const slot = (await ctx.request('GET', `/rooms/room_01/availability?date=${D}`, { token: admin })).body.data.slots.find(s => s.start === '14:00');
  assert.equal(slot.status, 'Booked', 'an approved booking now blocks the slot');
});

test('TC-22: reject with and without a reason; repeat actions give INVALID_STATUS_TRANSITION', { skip }, async () => {
  const { a, a1, admin } = await setup();
  const first = await ctx.insertBooking(pending(a.id));
  const second = await ctx.insertBooking(pending(a.id, { start: '16:00', end: '17:00' }));
  const approved = await ctx.insertBooking(pending(a.id, { start: '10:00', end: '11:00', status: 'Approved' }));

  const r1 = await reject(first, admin, { reason: '  Room required for an academic session.  ' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.data.status, 'Rejected');
  assert.equal(r1.body.data.reviewReason, 'Room required for an academic session.');
  assert.equal(r1.body.data.reviewedBy, a1.id);
  assert.match((await notes(first))[0].message, /was rejected\. Reason: Room required for an academic session\.$/);

  const r2 = await reject(second, admin);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.data.reviewReason, null);
  assert.match((await notes(second))[0].message, /was rejected\.$/);
  assert.deepEqual((await history(second)).map(e => e.type), ['BOOKING_REJECTED']);

  for (const res of [await reject(first, admin), await approve(approved, admin), await approve(first, admin)]) {
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'INVALID_STATUS_TRANSITION');
  }
  assert.equal((await reject(second, admin, { reason: 'x'.repeat(301) })).status, 400);
  assert.deepEqual(ctx.bookingEmails.map(e => e.type), ['BOOKING_REJECTED', 'BOOKING_REJECTED']);
});

test('only admins can approve or reject; unknown ids give 404', { skip }, async () => {
  const { a, tokenA, admin } = await setup();
  const id = await ctx.insertBooking(pending(a.id));
  for (const res of [await approve(id, tokenA), await reject(id, tokenA)]) {
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN_ROLE');
  }
  assert.equal((await row(id)).status, 'Pending');
  assert.equal((await approve('bk_missing', admin)).body.error.code, 'BOOKING_NOT_FOUND');
  assert.equal((await reject('bk_missing', admin)).body.error.code, 'BOOKING_NOT_FOUND');
});

test('TC-23: approval rechecks current rules and leaves the booking Pending', { skip }, async () => {
  const { a, b, admin } = await setup();
  const inactive = await ctx.insertBooking(pending(a.id, { roomId: 'room_02', start: '10:00', end: '11:00' }));
  const capacity = await ctx.insertBooking(pending(a.id, { attendeeCount: 6 }));
  const blocked = await ctx.insertBooking(pending(a.id, { start: '17:00', end: '18:00' }));
  const hours = await ctx.insertBooking(pending(a.id, { start: '18:00', end: '19:00' }));
  const started = await ctx.insertBooking(pending(a.id, { date: TODAY, start: '10:00', end: '11:00' }));
  const conflict = await ctx.insertBooking(pending(b.id, { start: '15:00', end: '16:00' }));
  await ctx.insertBooking(pending(a.id, { start: '15:00', end: '16:00', status: 'Approved' }));

  const hoursCheck = await ctx.insertBooking(pending(a.id, { roomId: 'room_02', date: '2026-10-13', start: '15:00', end: '16:00', attendeeCount: 2 }));
  await ctx.pool.query("UPDATE rooms SET bookable_end='15:00' WHERE id='room_02'");
  assert.equal((await approve(hoursCheck, admin)).body.error.code, 'OUTSIDE_BOOKABLE_HOURS');

  await ctx.pool.query("UPDATE rooms SET status='Inactive' WHERE id='room_02'");
  await ctx.pool.query("UPDATE rooms SET capacity=4, bookable_end='18:00' WHERE id='room_01'");
  await ctx.createBlock('room_01', D, '17:00', '18:00');

  const cases = [
    [inactive, 422, 'ROOM_INACTIVE'],
    [capacity, 422, 'CAPACITY_EXCEEDED'],
    [blocked, 422, 'ROOM_BLOCKED'],
    [hours, 422, 'OUTSIDE_BOOKABLE_HOURS'],
    [started, 422, 'PAST_DATE'],
    [conflict, 409, 'BOOKING_CONFLICT']
  ];
  for (const [id, status, code] of cases) {
    const res = await approve(id, admin);
    assert.equal(res.status, status, code);
    assert.equal(res.body.error.code, code);
    assert.equal((await row(id)).status, 'Pending', `${code}: still Pending`);
    assert.deepEqual(await history(id), [], `${code}: nothing recorded`);
  }
  assert.equal(ctx.bookingEmails.length, 0);
});

test('a booking may be approved right next to an approved one (touching edges)', { skip }, async () => {
  const { a, b, admin } = await setup();
  await ctx.insertBooking(pending(a.id, { start: '15:00', end: '16:00', status: 'Approved' }));
  const before = await ctx.insertBooking(pending(b.id, { start: '14:00', end: '15:00' }));
  const after = await ctx.insertBooking(pending(b.id, { start: '16:00', end: '17:00' }));
  assert.equal((await approve(before, admin)).status, 200);
  assert.equal((await approve(after, admin)).status, 200);
});

test('TC-24: two admins approving overlapping requests at the same instant: exactly one wins', { skip }, async () => {
  for (let round = 0; round < 5; round++) {
    await ctx.pool.query('TRUNCATE users, rooms, room_blocks, bookings, booking_events, notifications CASCADE');
    const { a, b, admin, admin2 } = await setup();
    const one = await ctx.insertBooking(pending(a.id, { start: '14:00', end: '16:00' }));
    const two = await ctx.insertBooking(pending(b.id, { start: '15:00', end: '17:00' }));

    const results = await Promise.all([approve(one, admin), approve(two, admin2)]);
    const statuses = results.map(r => r.status).sort();
    assert.deepEqual(statuses, [200, 409], `round ${round}`);
    assert.equal(results.find(r => r.status === 409).body.error.code, 'BOOKING_CONFLICT');

    const overlapping = await ctx.pool.query(`
      SELECT COUNT(*)::int AS n FROM bookings x JOIN bookings y
        ON x.id < y.id AND x.room_id = y.room_id AND x.date = y.date
       AND x.start_time < y.end_time AND x.end_time > y.start_time
      WHERE x.status='Approved' AND y.status='Approved'`);
    assert.equal(overlapping.rows[0].n, 0, 'no overlapping Approved bookings');
  }
});

test('TC-29: email helper runs after commit for submit, approve, reject and cancel, never for completion', { skip }, async () => {
  const { a, tokenA, admin } = await setup();
  const submit = body => ctx.request('POST', '/bookings', {
    token: tokenA, body: { roomId: 'room_01', date: D, startTime: '10:00', endTime: '11:00', purpose: 'Study', ...body }
  });
  const s1 = (await submit()).body.data.id;
  const s2 = (await submit({ startTime: '12:00', endTime: '13:00' })).body.data.id;
  const s3 = (await submit({ startTime: '16:00', endTime: '17:00' })).body.data.id;
  await approve(s1, admin);
  await reject(s2, admin, { reason: 'Exam in progress' });
  await ctx.request('PUT', `/bookings/${s3}/cancel`, { token: tokenA });
  assert.deepEqual(ctx.bookingEmails.map(e => e.type), [
    'BOOKING_SUBMITTED', 'BOOKING_SUBMITTED', 'BOOKING_SUBMITTED', 'BOOKING_APPROVED', 'BOOKING_REJECTED', 'BOOKING_CANCELLED'
  ]);
  assert.ok(ctx.bookingEmails.every(e => e.to === a.email), 'only the owning student is emailed');
});

test('TC-29 step 2: a failing email still leaves the approval, history and notification saved', { skip }, async () => {
  const { a, admin } = await setup();
  const id = await ctx.insertBooking(pending(a.id));
  ctx.emailShouldFail = true;
  const res = await approve(id, admin);
  assert.equal(res.status, 200);
  assert.equal((await row(id)).status, 'Approved');
  assert.equal((await history(id)).length, 1);
  assert.equal((await notes(id)).length, 1);
});
