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
  ctx.setKarachiNow(TODAY, '10:30');
  return {
    a, b, a1,
    tokenA: await ctx.login(a.email), tokenB: await ctx.login(b.email), admin: await ctx.login(a1.email)
  };
}
const book = (token, body) => ctx.request('POST', '/bookings', {
  token, body: { roomId: 'room_01', date: D, startTime: '14:00', endTime: '15:00', purpose: 'Group project meeting', attendeeCount: 5, ...body }
});
const count = async (table, where = 'TRUE') => Number((await ctx.pool.query(`SELECT COUNT(*) FROM ${table} WHERE ${where}`)).rows[0].count);

test('TC-13: valid request creates a Pending booking owned by the token user, with history, notification and email', { skip }, async () => {
  const { a, tokenA } = await setup();
  const res = await book(tokenA, { studentId: 'usr_someone_else' });
  assert.equal(res.status, 201);
  const data = res.body.data;
  assert.equal(data.status, 'Pending');
  assert.equal(data.studentId, a.id, 'studentId comes from the token, not the body');
  assert.deepEqual(
    { roomId: data.roomId, date: data.date, startTime: data.startTime, endTime: data.endTime, attendeeCount: data.attendeeCount, reviewedBy: data.reviewedBy },
    { roomId: 'room_01', date: D, startTime: '14:00', endTime: '15:00', attendeeCount: 5, reviewedBy: null }
  );
  assert.match(data.id, /^bk_/);
  assert.match(data.createdAt, /\+05:00$/);
  assert.equal(res.body.warnings.length, 1);

  const slot = (await ctx.request('GET', `/rooms/room_01/availability?date=${D}`, { token: tokenA })).body.data.slots.find(s => s.start === '14:00');
  assert.deepEqual(slot, { start: '14:00', end: '15:00', status: 'Available', pendingRequests: 1 }, 'Pending does not reserve the slot');

  const history = await ctx.request('GET', `/bookings/${data.id}/history`, { token: tokenA });
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.data.map(e => [e.type, e.status, e.performedBy]), [['BOOKING_SUBMITTED', 'Pending', a.id]]);
  assert.equal(await count('notifications', `user_id='${a.id}' AND type='BOOKING_SUBMITTED'`), 1);
  assert.deepEqual(ctx.bookingEmails.map(e => [e.to, e.type]), [[a.email, 'BOOKING_SUBMITTED']]);
  assert.match(ctx.bookingEmails[0].details.message, /Breakout Room 1 on 2026-10-12, 14:00-15:00/);
});

test('attendeeCount defaults to 1 and purpose is trimmed', { skip }, async () => {
  const { tokenA } = await setup();
  const res = await book(tokenA, { attendeeCount: undefined, purpose: '   Revision   ' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.attendeeCount, 1);
  assert.equal(res.body.data.purpose, 'Revision');
});

test('TC-14: time and duration rules', { skip }, async () => {
  const { tokenA } = await setup();
  for (const [startTime, endTime] of [['14:30', '15:30'], ['15:00', '14:00'], ['14:00', '18:00'], ['14:00', '14:00']]) {
    const res = await book(tokenA, { startTime, endTime });
    assert.equal(res.status, 422, `${startTime}-${endTime}`);
    assert.equal(res.body.error.code, 'INVALID_TIME_RANGE');
  }
  assert.equal((await book(tokenA, { startTime: '14:00', endTime: '17:00' })).status, 201);
  assert.equal(await count('bookings'), 1);
});

test('TC-15: date rules with the clock fixed at 10:30 today', { skip }, async () => {
  const { tokenA } = await setup();
  const past = await book(tokenA, { date: TODAY, startTime: '09:00', endTime: '10:00' });
  assert.equal(past.status, 422);
  assert.equal(past.body.error.code, 'PAST_DATE');
  assert.equal((await book(tokenA, { date: TODAY, startTime: '10:00', endTime: '11:00' })).body.error.code, 'PAST_DATE', 'already started');
  assert.equal((await book(tokenA, { date: TODAY, startTime: '11:00', endTime: '12:00' })).status, 201, 'later today is fine');
  assert.equal((await book(tokenA, { date: '2026-10-19', startTime: '10:00', endTime: '11:00' })).status, 201, '10:00 exactly 14 days ahead');
  const far = await book(tokenA, { date: '2026-10-20', startTime: '10:00', endTime: '11:00' });
  assert.equal(far.status, 422);
  assert.equal(far.body.error.code, 'BOOKING_WINDOW_EXCEEDED');
});

test('TC-16A-E: inactive room, outside hours, blocked slot, capacity and missing purpose save nothing', { skip }, async () => {
  const { tokenA } = await setup();
  await ctx.createBlock('room_01', D, '17:00', '19:00');
  const cases = [
    [{ roomId: 'room_03' }, 422, 'ROOM_INACTIVE'],
    [{ roomId: 'room_02', startTime: '17:00', endTime: '18:00', attendeeCount: 2 }, 422, 'OUTSIDE_BOOKABLE_HOURS'],
    [{ roomId: 'room_02', startTime: '08:00', endTime: '09:00', attendeeCount: 2 }, 422, 'OUTSIDE_BOOKABLE_HOURS'],
    [{ startTime: '17:00', endTime: '18:00' }, 422, 'ROOM_BLOCKED'],
    [{ startTime: '16:00', endTime: '18:00' }, 422, 'ROOM_BLOCKED'],
    [{ roomId: 'room_02', attendeeCount: 6 }, 422, 'CAPACITY_EXCEEDED'],
    [{ purpose: undefined }, 400, 'VALIDATION_ERROR'],
    [{ roomId: 'room_nope' }, 404, 'ROOM_NOT_FOUND']
  ];
  for (const [body, status, code] of cases) {
    const res = await book(tokenA, body);
    assert.equal(res.status, status, JSON.stringify(body));
    assert.equal(res.body.error.code, code, JSON.stringify(body));
  }
  assert.equal(await count('bookings'), 0);
  assert.equal(await count('booking_events'), 0);
  assert.equal(ctx.bookingEmails.length, 0);
});

test('validation: every bad field is reported at once', { skip }, async () => {
  const { tokenA } = await setup();
  const res = await ctx.request('POST', '/bookings', { token: tokenA, body: { date: '2026-13-01', startTime: '2pm', endTime: 15, purpose: 'ab', attendeeCount: 0 } });
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['attendeeCount', 'date', 'endTime', 'purpose', 'roomId', 'startTime']);
  assert.equal((await book(tokenA, { attendeeCount: '5' })).status, 400, 'attendeeCount must be a number');
});

test('TC-17: only Approved bookings conflict; touching edges and overlapping Pending requests are allowed', { skip }, async () => {
  const { a, tokenA, tokenB } = await setup();
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '15:00', end: '16:00', status: 'Approved' });
  for (const [startTime, endTime] of [['15:00', '16:00'], ['14:00', '16:00'], ['15:00', '18:00']]) {
    const res = await book(tokenB, { startTime, endTime });
    assert.equal(res.status, 409, `${startTime}-${endTime}`);
    assert.equal(res.body.error.code, 'BOOKING_CONFLICT');
  }
  assert.equal((await book(tokenB, { startTime: '14:00', endTime: '15:00' })).status, 201);
  assert.equal((await book(tokenB, { startTime: '16:00', endTime: '17:00' })).status, 201);
  assert.equal((await book(tokenA, { startTime: '10:00', endTime: '11:00' })).status, 201);
  assert.equal((await book(tokenB, { startTime: '10:00', endTime: '11:00' })).status, 201);
});

test('admins cannot create bookings', { skip }, async () => {
  const { admin } = await setup();
  const res = await book(admin, {});
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN_ROLE');
});

test('TC-18: students see only their own bookings; admins see all', { skip }, async () => {
  const { a, b, tokenA, admin } = await setup();
  const mine = await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date: D, start: '10:00', end: '11:00' });
  await ctx.insertBooking({ studentId: a.id, roomId: 'room_02', date: '2026-10-08', start: '10:00', end: '11:00', status: 'Approved' });
  const theirs = await ctx.insertBooking({ studentId: b.id, roomId: 'room_01', date: D, start: '12:00', end: '13:00' });

  const list = await ctx.request('GET', '/bookings', { token: tokenA });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 2);
  assert.ok(list.body.data.every(x => x.student.id === a.id));
  assert.deepEqual(list.body.data.map(x => x.date), ['2026-10-08', D], 'sorted by date ascending');
  assert.deepEqual(list.body.data[1].room, { id: 'room_01', name: 'Breakout Room 1', location: 'Main Campus', capacity: 8 });
  assert.deepEqual(list.body.data[1].student, { id: a.id, name: 'Student A', erp: '30001' });

  const pending = await ctx.request('GET', '/bookings?status=Pending', { token: tokenA });
  assert.deepEqual(pending.body.data.map(x => x.id), [mine]);

  const other = await ctx.request('GET', `/bookings/${theirs}`, { token: tokenA });
  assert.equal(other.status, 403);
  assert.equal(other.body.error.code, 'NOT_RESOURCE_OWNER');
  assert.equal((await ctx.request('GET', `/bookings/${theirs}/history`, { token: tokenA })).body.error.code, 'NOT_RESOURCE_OWNER');
  assert.equal((await ctx.request('GET', '/bookings/bk_missing', { token: tokenA })).body.error.code, 'BOOKING_NOT_FOUND');

  const detail = await ctx.request('GET', `/bookings/${mine}`, { token: tokenA });
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.data.room, { name: 'Breakout Room 1', location: 'Main Campus', capacity: 8 });
  assert.deepEqual(detail.body.data.student, { name: 'Student A', erp: '30001' });

  const all = await ctx.request('GET', '/bookings', { token: admin });
  assert.equal(all.body.data.length, 3);
  assert.equal((await ctx.request('GET', '/bookings?roomId=room_02', { token: admin })).body.data.length, 1);
  assert.equal((await ctx.request('GET', '/bookings?roomId=room_02', { token: tokenA })).status, 403, 'roomId filter is admin only');
});

test('list filters: date range, sorting, paging and bad parameters', { skip }, async () => {
  const { a, tokenA } = await setup();
  for (const date of ['2026-10-06', '2026-10-07', '2026-10-08']) {
    await ctx.insertBooking({ studentId: a.id, roomId: 'room_01', date, start: '10:00', end: '11:00' });
  }
  const ranged = await ctx.request('GET', '/bookings?from=2026-10-07&to=2026-10-08&order=desc', { token: tokenA });
  assert.deepEqual(ranged.body.data.map(x => x.date), ['2026-10-08', '2026-10-07']);
  const paged = await ctx.request('GET', '/bookings?limit=2&page=2', { token: tokenA });
  assert.deepEqual(paged.body.pagination, { total: 3, page: 2, limit: 2, totalPages: 2 });
  const bad = await ctx.request('GET', '/bookings?status=Done&from=yesterday&sort=room', { token: tokenA });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['from', 'sort', 'status']);
});
